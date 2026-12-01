import { Request, Response } from 'express';
import { Telemetry } from '../models/Telemetry.js';
import Shipment from '../models/Shipment.js';
import { calculateCargoHealth } from '../utils/healthCalculator.js';
import { socketService } from '../services/socket.service.js';
import { analyzeMotionPayload } from '../services/motion.service.js';
import { evaluateAllTelemetryAlerts } from '../services/alert.service.js';
import { generateAndStoreRecommendation, getCargoProfile } from '../services/ai.service.js';

export interface TelemetryIngestResult {
  telemetry: any;
  motionAnalysis: ReturnType<typeof analyzeMotionPayload>;
  alerts: any[];
  recommendation: any;
  livePayload: Record<string, unknown>;
}

/**
 * Shared telemetry + motion + alert + AI recommendation pipeline
 * used by POST /api/v1/telemetry, /ingest, and /simulate.
 */
export async function processTelemetryPacket(
  body: Record<string, any>
): Promise<TelemetryIngestResult> {
  const {
    deviceId = 'DEV-1001',
    shipmentId,
    temperature,
    humidity = 65,
    location,
    latitude,
    longitude,
    cargoType,
  } = body;

  let shipment = shipmentId
    ? await Shipment.findOne({ shipmentId })
    : await Shipment.findOne({ sensorDeviceId: deviceId });

  const activeShipmentId = shipment?.shipmentId || shipmentId || 'CG-10490';
  if (!shipment) {
    shipment = await Shipment.findOne({ shipmentId: activeShipmentId });
  }

  const effectiveCargo = cargoType || shipment?.cargoType || shipment?.cargo || 'General';
  const profile = getCargoProfile(effectiveCargo);
  const thresholds = shipment?.thresholds || {
    minTemp: profile.minTemp,
    maxTemp: profile.maxTemp,
    maxHumidity: profile.maxHumidity,
    maxShockG: profile.maxShockG,
    maxVibration: profile.maxVibration,
    maxTiltDeg: profile.maxTiltDeg,
  };

  const tempNum = Number(temperature ?? shipment?.currentTemp ?? 4.5);
  const humidityNum = Number(humidity ?? shipment?.currentHumidity ?? 65);

  // 1. Analyze motion sensor payload (LIS3DH / MPU6050 / Door)
  const motionAnalysis = analyzeMotionPayload(body, thresholds);

  // 2. Calculate unified cargo health (temp + humidity + motion)
  const { healthIndex, status, aiRiskLevel } = calculateCargoHealth(
    tempNum,
    humidityNum,
    thresholds,
    motionAnalysis.telemetry
  );

  // 3. Resolve GPS coordinates
  const coords: [number, number] =
    location?.coordinates ?? [
      longitude ?? shipment?.currentLocation?.coordinates?.[0] ?? 73.8567,
      latitude ?? shipment?.currentLocation?.coordinates?.[1] ?? 18.5204,
    ];

  // 4. Persist telemetry point
  const telemetry = await Telemetry.create({
    deviceId,
    shipmentId: activeShipmentId,
    temperature: tempNum,
    humidity: humidityNum,
    healthIndex,
    motion: motionAnalysis.telemetry,
    location: { type: 'Point', coordinates: coords },
    timestamp: new Date(),
  });

  // 5. Evaluate temperature, humidity & motion alerts
  const alerts = await evaluateAllTelemetryAlerts(
    deviceId,
    activeShipmentId,
    tempNum,
    humidityNum,
    motionAnalysis
  );

  const hasCriticalAlert = alerts.some((a) => a.severity === 'CRITICAL');
  const finalStatus = hasCriticalAlert
    ? 'CRITICAL'
    : alerts.length > 0 && status === 'HEALTHY'
      ? 'AT_RISK'
      : status;

  const finalRiskLevel =
    finalStatus === 'CRITICAL' ? 'HIGH' : finalStatus === 'AT_RISK' ? 'MEDIUM' : aiRiskLevel;

  // 6. Trigger AI Recommendation Engine automatically on any anomaly/error
  let recommendation: any = null;
  if (finalStatus !== 'HEALTHY' || alerts.length > 0 || motionAnalysis.isAnomaly) {
    recommendation = await generateAndStoreRecommendation({
      shipmentId: activeShipmentId,
      deviceId,
      cargoType: effectiveCargo,
      origin: shipment?.origin,
      destination: shipment?.destination,
      temperature: tempNum,
      humidity: humidityNum,
      thresholds,
      motion: motionAnalysis.telemetry,
      persist: true,
      emitSocket: true,
    });
  }

  // 7. Update Shipment document
  if (shipment) {
    shipment.currentTemp = tempNum;
    shipment.currentHumidity = humidityNum;
    shipment.healthIndex = healthIndex;
    shipment.status = finalStatus;
    shipment.aiRiskLevel = finalRiskLevel;
    shipment.motionStatus = motionAnalysis.shipmentMotionStatus;
    shipment.lastMotionEvent = {
      motionType: motionAnalysis.telemetry.motionType,
      magnitudeG: motionAnalysis.telemetry.magnitudeG,
      vibrationLevel: motionAnalysis.telemetry.vibrationLevel,
      tiltAngleDeg: motionAnalysis.telemetry.tiltAngleDeg,
      detected: motionAnalysis.telemetry.detected,
      timestamp: telemetry.timestamp,
    };
    shipment.lastTelemetryAt = telemetry.timestamp;
    shipment.currentLocation = { type: 'Point', coordinates: coords };
    if (recommendation?.recommendationMessage) {
      shipment.aiRecommendation = recommendation.recommendationMessage;
    } else if (finalStatus === 'HEALTHY') {
      shipment.aiRecommendation = 'Conditions are within the optimal range. No action required.';
    }
    await shipment.save();
  }

  // 8. Emit real-time Socket.IO events
  for (const alert of alerts) {
    socketService.emitAlert(activeShipmentId, alert);
  }
  if (motionAnalysis.telemetry.detected || motionAnalysis.isAnomaly) {
    socketService.emitMotionEvent(activeShipmentId, {
      shipmentId: activeShipmentId,
      deviceId,
      motion: motionAnalysis.telemetry,
      motionStatus: motionAnalysis.shipmentMotionStatus,
      isAnomaly: motionAnalysis.isAnomaly,
      anomalyType: motionAnalysis.anomalyType,
      summary: motionAnalysis.summary,
      timestamp: telemetry.timestamp,
    });
  }

  const livePayload = {
    shipmentId: activeShipmentId,
    deviceId,
    temperature: tempNum,
    humidity: humidityNum,
    healthIndex,
    status: finalStatus,
    aiRiskLevel: finalRiskLevel,
    motion: motionAnalysis.telemetry,
    motionStatus: motionAnalysis.shipmentMotionStatus,
    location: coords,
    timestamp: telemetry.timestamp,
    alert: alerts[0] || null,
    alerts,
    recommendation,
  };

  socketService.emitTelemetryUpdate(activeShipmentId, livePayload);

  return {
    telemetry,
    motionAnalysis,
    alerts,
    recommendation,
    livePayload,
  };
}

export const ingestTelemetry = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await processTelemetryPacket(req.body);
    res.status(201).json({
      success: true,
      data: result.telemetry,
      motionAnalysis: result.motionAnalysis,
      alert: result.alerts[0] || null,
      alerts: result.alerts,
      recommendation: result.recommendation,
    });
  } catch (error: any) {
    console.error('[Telemetry Ingest Error]', error);
    res.status(400).json({ success: false, message: error.message });
  }
};

export const simulateDummyTelemetry = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      scenario = 'milk_overheat',
      shipmentId = 'CG-10500',
      deviceId = 'DEV-1004',
      cargoType = 'Milk',
    } = req.body || {};

    const scenarios: Record<string, Record<string, any>> = {
      milk_overheat: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: 12.4,
        humidity: 82,
        ax: 0.05,
        ay: 0.04,
        az: 1.0,
        vibration_g: 0.35,
      },
      milk_freeze: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: -1.8,
        humidity: 70,
        ax: 0.02,
        ay: 0.01,
        az: 1.0,
      },
      shock_impact: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: 4.4,
        humidity: 72,
        ax: 2.1,
        ay: 1.8,
        az: 2.4,
        shock: true,
      },
      door_open: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: 9.1,
        humidity: 86,
        doorOpen: true,
        motionDetected: true,
      },
      tilt_anomaly: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: 5.2,
        humidity: 74,
        tiltAngleDeg: 38,
        vibration_g: 1.5,
      },
      healthy: {
        shipmentId,
        deviceId,
        cargoType,
        temperature: 3.8,
        humidity: 68,
        ax: 0.01,
        ay: 0.02,
        az: 1.0,
        vibration_g: 0.12,
      },
    };

    const payload = scenarios[scenario] || scenarios.milk_overheat;
    const result = await processTelemetryPacket(payload);

    res.status(201).json({
      success: true,
      scenario,
      simulatedInput: payload,
      data: result.telemetry,
      motionAnalysis: result.motionAnalysis,
      alerts: result.alerts,
      recommendation: result.recommendation,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
