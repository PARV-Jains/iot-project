import { Alert, AlertType, IAlert } from '../models/Alert.js';
import Shipment from '../models/Shipment.js';
import { MotionAnalysisResult } from './motion.service.js';

interface AlertCandidate {
  alertType: AlertType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  message: string;
  readingValue: number;
  thresholdLimit: number;
}

async function upsertActiveAlert(
  shipmentId: string,
  deviceId: string,
  candidate: AlertCandidate,
  aiRecommendation?: string
): Promise<IAlert> {
  const existingAlert = await Alert.findOne({
    shipmentId,
    deviceId,
    alertType: candidate.alertType,
    status: 'ACTIVE',
  }).sort({ createdAt: -1 });

  if (existingAlert) {
    existingAlert.readingValue = candidate.readingValue;
    existingAlert.thresholdLimit = candidate.thresholdLimit;
    existingAlert.severity = candidate.severity;
    existingAlert.message = candidate.message;
    if (aiRecommendation) {
      existingAlert.aiRecommendation = aiRecommendation;
    }
    await existingAlert.save();
    return existingAlert;
  }

  const newAlert = await Alert.create({
    shipmentId,
    deviceId,
    alertType: candidate.alertType,
    severity: candidate.severity,
    message: candidate.message,
    aiRecommendation,
    readingValue: candidate.readingValue,
    thresholdLimit: candidate.thresholdLimit,
    status: 'ACTIVE',
  });

  console.log(
    `[Alert] ${candidate.severity} ${candidate.alertType} alert created for shipment: ${shipmentId}`
  );
  return newAlert;
}

export const evaluateTelemetryAlerts = async (
  deviceId: string,
  shipmentId: string,
  temperature: number,
  humidity?: number,
  motionAnalysis?: MotionAnalysisResult
): Promise<IAlert | null> => {
  const allAlerts = await evaluateAllTelemetryAlerts(
    deviceId,
    shipmentId,
    temperature,
    humidity,
    motionAnalysis
  );
  return allAlerts[0] || null;
};

export const evaluateAllTelemetryAlerts = async (
  deviceId: string,
  shipmentId: string,
  temperature: number,
  humidity?: number,
  motionAnalysis?: MotionAnalysisResult
): Promise<IAlert[]> => {
  try {
    const shipment = await Shipment.findOne({ shipmentId });

    const {
      minTemp = 2.0,
      maxTemp = 8.0,
      maxHumidity = 85.0,
    } = shipment?.thresholds || {};

    const cargoLabel = shipment?.cargoType || shipment?.cargo || 'Cold-Chain Cargo';
    const candidates: AlertCandidate[] = [];

    if (temperature > maxTemp) {
      const severity = temperature > maxTemp + 5 ? 'CRITICAL' : 'HIGH';
      candidates.push({
        alertType: 'TEMP_EXCEEDED',
        severity,
        message: `${cargoLabel} temperature exceeded safe limit! Current: ${temperature}°C (Allowed: ${minTemp}°C - ${maxTemp}°C)`,
        readingValue: temperature,
        thresholdLimit: maxTemp,
      });
    } else if (temperature < minTemp) {
      const severity = temperature < minTemp - 3 ? 'CRITICAL' : 'HIGH';
      candidates.push({
        alertType: 'TEMP_TOO_LOW',
        severity,
        message: `${cargoLabel} temperature dropped below safe limit! Current: ${temperature}°C (Allowed: ${minTemp}°C - ${maxTemp}°C)`,
        readingValue: temperature,
        thresholdLimit: minTemp,
      });
    }

    if (humidity !== undefined && humidity > maxHumidity) {
      candidates.push({
        alertType: 'HUMIDITY_BREACH',
        severity: humidity > maxHumidity + 10 ? 'CRITICAL' : 'HIGH',
        message: `${cargoLabel} humidity breach! Current: ${humidity}% (Max allowed: ${maxHumidity}%)`,
        readingValue: humidity,
        thresholdLimit: maxHumidity,
      });
    }

    if (motionAnalysis?.isAnomaly && motionAnalysis.anomalyType !== 'NONE') {
      const isCriticalMotion =
        motionAnalysis.anomalyType === 'SHOCK_IMPACT' ||
        motionAnalysis.anomalyType === 'DOOR_OPEN';
      candidates.push({
        alertType: motionAnalysis.anomalyType,
        severity: isCriticalMotion ? 'CRITICAL' : 'HIGH',
        message: `${cargoLabel} motion alert: ${motionAnalysis.summary}`,
        readingValue: motionAnalysis.readingValue,
        thresholdLimit: motionAnalysis.thresholdLimit,
      });
    }

    if (candidates.length === 0) {
      return [];
    }

    const savedAlerts: IAlert[] = [];
    for (const candidate of candidates) {
      const alertDoc = await upsertActiveAlert(
        shipmentId,
        deviceId,
        candidate,
        shipment?.aiRecommendation
      );
      savedAlerts.push(alertDoc);
    }

    if (shipment && savedAlerts.some((a) => a.severity === 'CRITICAL')) {
      shipment.status = 'CRITICAL';
      await shipment.save();
    }

    return savedAlerts;
  } catch (error) {
    console.error('[Alert Service Error]', error);
    return [];
  }
};
