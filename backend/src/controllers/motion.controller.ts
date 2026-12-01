import { Request, Response } from 'express';
import Shipment from '../models/Shipment.js';
import { Telemetry } from '../models/Telemetry.js';
import { analyzeMotionPayload } from '../services/motion.service.js';
import { calculateCargoHealth } from '../utils/healthCalculator.js';
import { evaluateAllTelemetryAlerts } from '../services/alert.service.js';
import { generateAndStoreRecommendation } from '../services/ai.service.js';
import { socketService } from '../services/socket.service.js';

export const ingestMotionEvent = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      deviceId = 'DEV-1001',
      shipmentId,
      temperature,
      humidity,
      latitude,
      longitude,
      location,
    } = req.body;

    let shipment = shipmentId
      ? await Shipment.findOne({ shipmentId })
      : await Shipment.findOne({ sensorDeviceId: deviceId });

    const activeShipmentId = shipment?.shipmentId || shipmentId || 'CG-10490';
    if (!shipment) {
      shipment = await Shipment.findOne({ shipmentId: activeShipmentId });
    }

    const thresholds = shipment?.thresholds || {
      minTemp: 2.0,
      maxTemp: 8.0,
      maxHumidity: 85.0,
      maxShockG: 2.5,
      maxVibration: 1.2,
      maxTiltDeg: 25.0,
    };

    const effectiveTemp =
      temperature !== undefined ? Number(temperature) : shipment?.currentTemp ?? 4.5;
    const effectiveHumidity =
      humidity !== undefined ? Number(humidity) : shipment?.currentHumidity ?? 65;

    const motionAnalysis = analyzeMotionPayload(req.body, thresholds);

    const { healthIndex, status, aiRiskLevel } = calculateCargoHealth(
      effectiveTemp,
      effectiveHumidity,
      thresholds,
      motionAnalysis.telemetry
    );

    const coords: [number, number] =
      location?.coordinates ?? [
        longitude ?? shipment?.currentLocation?.coordinates?.[0] ?? 73.8567,
        latitude ?? shipment?.currentLocation?.coordinates?.[1] ?? 18.5204,
      ];

    const telemetry = await Telemetry.create({
      deviceId,
      shipmentId: activeShipmentId,
      temperature: effectiveTemp,
      humidity: effectiveHumidity,
      healthIndex,
      motion: motionAnalysis.telemetry,
      location: { type: 'Point', coordinates: coords },
      timestamp: new Date(),
    });

    if (shipment) {
      shipment.currentTemp = effectiveTemp;
      shipment.currentHumidity = effectiveHumidity;
      shipment.healthIndex = healthIndex;
      shipment.status = motionAnalysis.isAnomaly && status === 'HEALTHY' ? 'AT_RISK' : status;
      shipment.aiRiskLevel =
        motionAnalysis.isAnomaly && aiRiskLevel === 'LOW' ? 'MEDIUM' : aiRiskLevel;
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
      await shipment.save();
    }

    const alerts = await evaluateAllTelemetryAlerts(
      deviceId,
      activeShipmentId,
      effectiveTemp,
      effectiveHumidity,
      motionAnalysis
    );

    for (const alert of alerts) {
      socketService.emitAlert(activeShipmentId, alert);
    }

    let recommendation: any = null;
    if (motionAnalysis.isAnomaly || alerts.length > 0 || status !== 'HEALTHY') {
      const triggerMap: Record<string, any> = {
        SHOCK_IMPACT: 'SHOCK_IMPACT',
        TILT_ANOMALY: 'TILT_ANOMALY',
        EXCESSIVE_VIBRATION: 'EXCESSIVE_VIBRATION',
        DOOR_OPEN: 'DOOR_OPEN',
        MOTION_DETECTED: 'MOTION_DETECTED',
      };
      recommendation = await generateAndStoreRecommendation({
        shipmentId: activeShipmentId,
        deviceId,
        cargoType: shipment?.cargoType || shipment?.cargo,
        temperature: effectiveTemp,
        humidity: effectiveHumidity,
        thresholds,
        motion: motionAnalysis.telemetry,
        forceTriggerType: triggerMap[motionAnalysis.anomalyType],
        persist: true,
        emitSocket: true,
      });
    }

    const motionPayload = {
      shipmentId: activeShipmentId,
      deviceId,
      motion: motionAnalysis.telemetry,
      motionStatus: motionAnalysis.shipmentMotionStatus,
      isAnomaly: motionAnalysis.isAnomaly,
      anomalyType: motionAnalysis.anomalyType,
      summary: motionAnalysis.summary,
      healthIndex,
      timestamp: telemetry.timestamp,
    };

    socketService.emitMotionEvent(activeShipmentId, motionPayload);
    socketService.emitTelemetryUpdate(activeShipmentId, {
      shipmentId: activeShipmentId,
      temperature: effectiveTemp,
      humidity: effectiveHumidity,
      healthIndex,
      status: shipment?.status || status,
      aiRiskLevel: shipment?.aiRiskLevel || aiRiskLevel,
      motion: motionAnalysis.telemetry,
      motionStatus: motionAnalysis.shipmentMotionStatus,
      location: coords,
      timestamp: telemetry.timestamp,
      alert: alerts[0] || null,
      recommendation,
    });

    res.status(201).json({
      success: true,
      data: {
        telemetry,
        motionAnalysis,
        alerts,
        recommendation,
      },
    });
  } catch (error: any) {
    console.error('[Motion Ingest Error]', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMotionOverview = async (req: Request, res: Response): Promise<void> => {
  try {
    const shipmentId = (req.params.shipmentId || req.query.shipmentId) as string | undefined;
    const anomaliesOnly = req.query.anomaliesOnly === 'true';
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));

    const query: Record<string, any> = {};
    if (shipmentId && shipmentId !== 'ALL') {
      query.shipmentId = shipmentId;
    }
    if (anomaliesOnly) {
      query['motion.motionType'] = { $in: ['SHOCK', 'TILT', 'VIBRATION', 'FREE_FALL', 'DOOR_OPEN'] };
    }

    const records = await Telemetry.find(query).sort({ timestamp: -1 }).limit(limit);

    const summary = {
      totalSamples: records.length,
      motionDetectedCount: records.filter((r) => r.motion?.detected).length,
      shockEvents: records.filter((r) => r.motion?.shockDetected || r.motion?.motionType === 'SHOCK').length,
      tiltEvents: records.filter((r) => r.motion?.motionType === 'TILT').length,
      vibrationEvents: records.filter((r) => r.motion?.motionType === 'VIBRATION').length,
      doorOpenEvents: records.filter((r) => r.motion?.doorOpen || r.motion?.motionType === 'DOOR_OPEN').length,
      peakMagnitudeG: records.reduce((max, r) => Math.max(max, r.motion?.magnitudeG ?? 1.0), 1.0),
      peakVibration: records.reduce((max, r) => Math.max(max, r.motion?.vibrationLevel ?? 0), 0),
    };

    const shipments = await Shipment.find(
      shipmentId && shipmentId !== 'ALL' ? { shipmentId } : {}
    ).select('shipmentId sensorDeviceId cargoType motionStatus lastMotionEvent status');

    res.status(200).json({
      success: true,
      data: {
        summary,
        shipments,
        events: records.map((r) => ({
          _id: r._id,
          shipmentId: r.shipmentId,
          deviceId: r.deviceId,
          temperature: r.temperature,
          humidity: r.humidity,
          healthIndex: r.healthIndex,
          motion: r.motion,
          timestamp: r.timestamp,
        })),
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
