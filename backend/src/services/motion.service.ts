import { IMotionTelemetry, MotionType } from '../models/Telemetry.js';
import { IShipmentThresholds } from '../models/Shipment.js';

export interface RawMotionInput {
  motion?: Partial<IMotionTelemetry> | boolean;
  motionDetected?: boolean;
  motionType?: string;
  shock?: boolean;
  shockDetected?: boolean;
  doorOpen?: boolean;
  ax?: number;
  ay?: number;
  az?: number;
  acceleration?: { x?: number; y?: number; z?: number };
  magnitudeG?: number;
  vibration?: number;
  vibration_g?: number;
  vibrationLevel?: number;
  tilt?: number;
  tiltAngle?: number;
  tiltAngleDeg?: number;
}

export interface MotionAnalysisResult {
  telemetry: IMotionTelemetry;
  shipmentMotionStatus:
    | 'STATIONARY'
    | 'IN_MOTION'
    | 'SHOCK_ALERT'
    | 'TILT_ALERT'
    | 'VIBRATION_ALERT';
  isAnomaly: boolean;
  anomalyType:
    | 'NONE'
    | 'SHOCK_IMPACT'
    | 'TILT_ANOMALY'
    | 'EXCESSIVE_VIBRATION'
    | 'DOOR_OPEN'
    | 'MOTION_DETECTED';
  readingValue: number;
  thresholdLimit: number;
  summary: string;
}

function toFiniteNumber(val: unknown): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Normalizes raw LIS3DH / MPU6050 / PIR / door-sensor payloads into a uniform
 * IMotionTelemetry object and evaluates whether a motion anomaly occurred.
 */
export function analyzeMotionPayload(
  raw: RawMotionInput,
  thresholds?: Partial<IShipmentThresholds>
): MotionAnalysisResult {
  const nested = typeof raw.motion === 'object' && raw.motion !== null ? raw.motion : {};

  const maxShockG = thresholds?.maxShockG ?? 2.5;
  const maxVibration = thresholds?.maxVibration ?? 1.2;
  const maxTiltDeg = thresholds?.maxTiltDeg ?? 25.0;

  const hasExplicitAccel =
    toFiniteNumber(raw.ax) !== undefined ||
    toFiniteNumber(raw.ay) !== undefined ||
    toFiniteNumber(raw.az) !== undefined ||
    toFiniteNumber(raw.acceleration?.x) !== undefined ||
    toFiniteNumber(raw.acceleration?.y) !== undefined ||
    toFiniteNumber(raw.acceleration?.z) !== undefined ||
    toFiniteNumber(nested.acceleration?.x) !== undefined ||
    toFiniteNumber(nested.acceleration?.y) !== undefined ||
    toFiniteNumber(nested.acceleration?.z) !== undefined;

  const x =
    toFiniteNumber(nested.acceleration?.x) ??
    toFiniteNumber(raw.acceleration?.x) ??
    toFiniteNumber(raw.ax) ??
    0;
  const y =
    toFiniteNumber(nested.acceleration?.y) ??
    toFiniteNumber(raw.acceleration?.y) ??
    toFiniteNumber(raw.ay) ??
    0;
  const z =
    toFiniteNumber(nested.acceleration?.z) ??
    toFiniteNumber(raw.acceleration?.z) ??
    toFiniteNumber(raw.az) ??
    (hasExplicitAccel ? 0 : 1.0);

  const computedMagnitude = Number(Math.sqrt(x * x + y * y + z * z).toFixed(3));
  const magnitudeG =
    toFiniteNumber(nested.magnitudeG) ??
    toFiniteNumber(raw.magnitudeG) ??
    computedMagnitude;

  const vibrationLevel =
    toFiniteNumber(nested.vibrationLevel) ??
    toFiniteNumber(raw.vibrationLevel) ??
    toFiniteNumber(raw.vibration_g) ??
    toFiniteNumber(raw.vibration) ??
    (hasExplicitAccel ? Number(Math.abs(magnitudeG - 1.0).toFixed(3)) : 0);

  let tiltAngleDeg =
    toFiniteNumber(nested.tiltAngleDeg) ??
    toFiniteNumber(raw.tiltAngleDeg) ??
    toFiniteNumber(raw.tiltAngle) ??
    toFiniteNumber(raw.tilt);

  if (tiltAngleDeg === undefined) {
    if (hasExplicitAccel && magnitudeG > 0.05) {
      const cosTheta = Math.min(1, Math.max(0, Math.abs(z) / magnitudeG));
      tiltAngleDeg = Number(((Math.acos(cosTheta) * 180) / Math.PI).toFixed(1));
    } else {
      tiltAngleDeg = 0;
    }
  }

  const doorOpen = Boolean(nested.doorOpen ?? raw.doorOpen ?? false);
  const freeFall = hasExplicitAccel && magnitudeG < 0.25;
  const shockDetected = Boolean(
    nested.shockDetected ??
      raw.shockDetected ??
      raw.shock ??
      magnitudeG >= maxShockG
  );
  const tiltExceeded = tiltAngleDeg >= maxTiltDeg;
  const vibrationExceeded = vibrationLevel >= maxVibration;

  const explicitMotionFlag =
    typeof raw.motion === 'boolean'
      ? raw.motion
      : nested.detected ?? raw.motionDetected;

  const detected = Boolean(
    explicitMotionFlag ??
      (doorOpen ||
        freeFall ||
        shockDetected ||
        tiltExceeded ||
        vibrationExceeded ||
        vibrationLevel > 0.15)
  );

  const rawRequestedType = (nested.motionType ?? raw.motionType)?.toUpperCase();
  const VALID_MOTION_TYPES: MotionType[] = [
    'NONE',
    'TRANSIT_MOTION',
    'VIBRATION',
    'SHOCK',
    'TILT',
    'FREE_FALL',
    'DOOR_OPEN',
  ];
  const requestedType = VALID_MOTION_TYPES.includes(rawRequestedType as MotionType)
    ? (rawRequestedType as MotionType)
    : undefined;

  let motionType: MotionType = 'NONE';
  if (requestedType && requestedType !== 'NONE') {
    motionType = requestedType;
  } else if (doorOpen) {
    motionType = 'DOOR_OPEN';
  } else if (freeFall) {
    motionType = 'FREE_FALL';
  } else if (shockDetected) {
    motionType = 'SHOCK';
  } else if (tiltExceeded) {
    motionType = 'TILT';
  } else if (vibrationExceeded) {
    motionType = 'VIBRATION';
  } else if (detected) {
    motionType = 'TRANSIT_MOTION';
  }

  let shipmentMotionStatus: MotionAnalysisResult['shipmentMotionStatus'] = detected
    ? 'IN_MOTION'
    : 'STATIONARY';
  let isAnomaly = false;
  let anomalyType: MotionAnalysisResult['anomalyType'] = 'NONE';
  let readingValue = vibrationLevel;
  let thresholdLimit = maxVibration;
  let summary = detected
    ? `Normal transit motion (${vibrationLevel.toFixed(2)}g vibration, ${tiltAngleDeg}° tilt)`
    : 'Container stationary — no abnormal motion detected';

  if (doorOpen || motionType === 'DOOR_OPEN') {
    isAnomaly = true;
    anomalyType = 'DOOR_OPEN';
    shipmentMotionStatus = 'SHOCK_ALERT';
    readingValue = 1;
    thresholdLimit = 0;
    summary = 'Cargo container door open / unauthorized access motion detected';
  } else if (shockDetected || freeFall || motionType === 'SHOCK' || motionType === 'FREE_FALL') {
    isAnomaly = true;
    anomalyType = 'SHOCK_IMPACT';
    shipmentMotionStatus = 'SHOCK_ALERT';
    readingValue = magnitudeG;
    thresholdLimit = maxShockG;
    summary = freeFall
      ? `Free-fall / drop event detected (${magnitudeG}g)`
      : `High-G shock impact detected (${magnitudeG}g vs ${maxShockG}g max)`;
  } else if (tiltExceeded || motionType === 'TILT') {
    isAnomaly = true;
    anomalyType = 'TILT_ANOMALY';
    shipmentMotionStatus = 'TILT_ALERT';
    readingValue = tiltAngleDeg;
    thresholdLimit = maxTiltDeg;
    summary = `Excessive cargo tilt detected (${tiltAngleDeg}° vs ${maxTiltDeg}° max)`;
  } else if (vibrationExceeded || motionType === 'VIBRATION') {
    isAnomaly = true;
    anomalyType = 'EXCESSIVE_VIBRATION';
    shipmentMotionStatus = 'VIBRATION_ALERT';
    readingValue = vibrationLevel;
    thresholdLimit = maxVibration;
    summary = `Sustained high vibration detected (${vibrationLevel}g vs ${maxVibration}g max)`;
  } else if (explicitMotionFlag === true && rawRequestedType === 'MOTION_DETECTED') {
    isAnomaly = true;
    anomalyType = 'MOTION_DETECTED';
    shipmentMotionStatus = 'IN_MOTION';
    readingValue = Math.max(vibrationLevel, 1);
    thresholdLimit = 0;
    summary = 'Unexpected motion detected while cargo should remain undisturbed';
  }

  return {
    telemetry: {
      detected,
      motionType,
      acceleration: { x, y, z },
      magnitudeG,
      vibrationLevel,
      tiltAngleDeg,
      doorOpen,
      shockDetected,
    },
    shipmentMotionStatus,
    isAnomaly,
    anomalyType,
    readingValue,
    thresholdLimit,
    summary,
  };
}
