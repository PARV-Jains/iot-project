import { IMotionTelemetry } from '../models/Telemetry.js';
import { IShipmentThresholds } from '../models/Shipment.js';

export interface HealthResult {
  healthIndex: number;
  status: 'HEALTHY' | 'AT_RISK' | 'CRITICAL';
  aiRiskLevel: 'LOW' | 'MEDIUM' | 'HIGH';
}

export const calculateCargoHealth = (
  temp: number,
  humidity: number,
  thresholds: IShipmentThresholds,
  motion?: Partial<IMotionTelemetry>
): HealthResult => {
  let penalty = 0;

  if (temp > thresholds.maxTemp) {
    penalty += (temp - thresholds.maxTemp) * 15;
  } else if (temp < thresholds.minTemp) {
    penalty += (thresholds.minTemp - temp) * 15;
  }

  if (humidity > thresholds.maxHumidity) {
    penalty += (humidity - thresholds.maxHumidity) * 2;
  }

  if (motion) {
    const maxShockG = thresholds.maxShockG ?? 2.5;
    const maxVibration = thresholds.maxVibration ?? 1.2;
    const maxTiltDeg = thresholds.maxTiltDeg ?? 25.0;

    if (motion.doorOpen) {
      penalty += 30;
    }
    if (motion.shockDetected || (motion.magnitudeG !== undefined && motion.magnitudeG >= maxShockG)) {
      const excessG = Math.max(0.5, (motion.magnitudeG ?? maxShockG) - maxShockG + 1);
      penalty += excessG * 25;
    }
    if (motion.vibrationLevel !== undefined && motion.vibrationLevel >= maxVibration) {
      penalty += (motion.vibrationLevel - maxVibration + 0.5) * 18;
    }
    if (motion.tiltAngleDeg !== undefined && motion.tiltAngleDeg >= maxTiltDeg) {
      penalty += Math.min(35, (motion.tiltAngleDeg - maxTiltDeg) * 1.2 + 12);
    }
  }

  const healthIndex = Math.max(0, Math.min(100, Math.round(100 - penalty)));

  let status: 'HEALTHY' | 'AT_RISK' | 'CRITICAL' = 'HEALTHY';
  let aiRiskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';

  if (healthIndex < 50) {
    status = 'CRITICAL';
    aiRiskLevel = 'HIGH';
  } else if (healthIndex < 80) {
    status = 'AT_RISK';
    aiRiskLevel = 'MEDIUM';
  }

  return { healthIndex, status, aiRiskLevel };
};
