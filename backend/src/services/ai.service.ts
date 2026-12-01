import { GoogleGenAI } from '@google/genai';
import axios from 'axios';
import Shipment, { IShipmentThresholds } from '../models/Shipment.js';
import { IMotionTelemetry, Telemetry } from '../models/Telemetry.js';
import {
  IActionPlanStep,
  IDispatchRecord,
  IPredictivePoint,
  IRecommendation,
  IRootCauseItem,
  Recommendation,
  RecommendationTriggerType,
} from '../models/Recommendation.js';
import { Alert, AlertType } from '../models/Alert.js';
import { socketService } from './socket.service.js';

export interface CargoProfile {
  name: string;
  minTemp: number;
  maxTemp: number;
  maxHumidity: number;
  maxShockG: number;
  maxVibration: number;
  maxTiltDeg: number;
  toleranceMinutes: number;
  spoilageNote: string;
}

const CARGO_PROFILES: Record<string, CargoProfile> = {
  milk: {
    name: 'Milk',
    minTemp: 1.0,
    maxTemp: 6.0,
    maxHumidity: 85,
    maxShockG: 2.2,
    maxVibration: 1.0,
    maxTiltDeg: 20,
    toleranceMinutes: 30,
    spoilageNote: 'Raw/pasteurized milk accelerates bacterial souring above 6°C and risks protein separation below 1°C.',
  },
  dairy: {
    name: 'Dairy Products',
    minTemp: 2.0,
    maxTemp: 6.0,
    maxHumidity: 80,
    maxShockG: 2.2,
    maxVibration: 1.0,
    maxTiltDeg: 20,
    toleranceMinutes: 30,
    spoilageNote: 'Dairy products require tight 2–6°C thermal control to prevent microbial growth.',
  },
  icecream: {
    name: 'Ice Cream',
    minTemp: -22.0,
    maxTemp: -12.0,
    maxHumidity: 75,
    maxShockG: 2.5,
    maxVibration: 1.2,
    maxTiltDeg: 25,
    toleranceMinutes: 15,
    spoilageNote: 'Ice cream suffers irreversible texture crystallization above -12°C.',
  },
  frozen: {
    name: 'Frozen Food',
    minTemp: -22.0,
    maxTemp: -15.0,
    maxHumidity: 75,
    maxShockG: 2.8,
    maxVibration: 1.3,
    maxTiltDeg: 25,
    toleranceMinutes: 20,
    spoilageNote: 'Frozen cargo begins thawing and drip-loss degradation above -15°C.',
  },
  seafood: {
    name: 'Seafood',
    minTemp: 0.0,
    maxTemp: 4.0,
    maxHumidity: 90,
    maxShockG: 2.0,
    maxVibration: 0.9,
    maxTiltDeg: 20,
    toleranceMinutes: 20,
    spoilageNote: 'Seafood spoils rapidly above 4°C due to enzymatic and histamine buildup.',
  },
  meat: {
    name: 'Meat & Poultry',
    minTemp: 0.0,
    maxTemp: 4.0,
    maxHumidity: 85,
    maxShockG: 2.2,
    maxVibration: 1.0,
    maxTiltDeg: 20,
    toleranceMinutes: 25,
    spoilageNote: 'Chilled meat must remain below 4°C to prevent pathogen proliferation.',
  },
  fruits: {
    name: 'Fresh Fruits',
    minTemp: 2.0,
    maxTemp: 10.0,
    maxHumidity: 90,
    maxShockG: 1.8,
    maxVibration: 0.85,
    maxTiltDeg: 18,
    toleranceMinutes: 45,
    spoilageNote: 'Fresh fruits bruise under shock/vibration and ripen prematurely in warm/humid conditions.',
  },
  vegetables: {
    name: 'Fresh Vegetables',
    minTemp: 4.0,
    maxTemp: 8.0,
    maxHumidity: 88,
    maxShockG: 2.0,
    maxVibration: 0.9,
    maxTiltDeg: 20,
    toleranceMinutes: 45,
    spoilageNote: 'Leafy and fresh vegetables wilt or chill-injure outside 4–8°C.',
  },
  pharmaceuticals: {
    name: 'Pharmaceuticals',
    minTemp: 2.0,
    maxTemp: 8.0,
    maxHumidity: 65,
    maxShockG: 1.6,
    maxVibration: 0.7,
    maxTiltDeg: 15,
    toleranceMinutes: 15,
    spoilageNote: 'Biologics/vaccines lose efficacy immediately on freeze (<2°C) or heat (>8°C) excursions.',
  },
  flowers: {
    name: 'Cut Flowers',
    minTemp: 1.0,
    maxTemp: 5.0,
    maxHumidity: 92,
    maxShockG: 1.7,
    maxVibration: 0.8,
    maxTiltDeg: 15,
    toleranceMinutes: 30,
    spoilageNote: 'Flowers wilt rapidly with heat spikes or physical shock.',
  },
};

export function getCargoProfile(cargoType?: string): CargoProfile {
  const key = (cargoType || '').toLowerCase().replace(/[^a-z]/g, '');
  for (const [profileKey, profile] of Object.entries(CARGO_PROFILES)) {
    if (key.includes(profileKey)) {
      return profile;
    }
  }
  return {
    name: cargoType || 'Cold-Chain Cargo',
    minTemp: 2.0,
    maxTemp: 8.0,
    maxHumidity: 85,
    maxShockG: 2.5,
    maxVibration: 1.2,
    maxTiltDeg: 25,
    toleranceMinutes: 30,
    spoilageNote: 'Perishable cold-chain cargo requires stable temperature, humidity, and shock protection.',
  };
}

let cachedGenAI: GoogleGenAI | null | undefined;
function getGenAIClient(): GoogleGenAI | null {
  if (cachedGenAI !== undefined) return cachedGenAI;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    cachedGenAI = null;
    return null;
  }
  try {
    cachedGenAI = new GoogleGenAI({ apiKey });
  } catch {
    cachedGenAI = null;
  }
  return cachedGenAI;
}

export interface RecommendationInput {
  shipmentId: string;
  deviceId?: string;
  cargoType?: string;
  origin?: string;
  destination?: string;
  temperature: number;
  humidity: number;
  thresholds?: Partial<IShipmentThresholds>;
  motion?: Partial<IMotionTelemetry>;
  forceTriggerType?: RecommendationTriggerType;
  persist?: boolean;
  emitSocket?: boolean;
}

function resolveThresholds(
  cargoType?: string,
  shipmentThresholds?: Partial<IShipmentThresholds>
): Required<IShipmentThresholds> {
  const profile = getCargoProfile(cargoType);
  return {
    minTemp: shipmentThresholds?.minTemp ?? profile.minTemp,
    maxTemp: shipmentThresholds?.maxTemp ?? profile.maxTemp,
    maxHumidity: shipmentThresholds?.maxHumidity ?? profile.maxHumidity,
    maxShockG: shipmentThresholds?.maxShockG ?? profile.maxShockG,
    maxVibration: shipmentThresholds?.maxVibration ?? profile.maxVibration,
    maxTiltDeg: shipmentThresholds?.maxTiltDeg ?? profile.maxTiltDeg,
  };
}

function buildDeterministicAssessment(
  input: RecommendationInput,
  thresholds: Required<IShipmentThresholds>,
  tempSlopePerSample: number
) {
  const profile = getCargoProfile(input.cargoType);
  const { temperature, humidity, motion } = input;
  const midTemp = (thresholds.minTemp + thresholds.maxTemp) / 2;

  const tempHighExcess = Math.max(0, temperature - thresholds.maxTemp);
  const tempLowExcess = Math.max(0, thresholds.minTemp - temperature);
  const humidityExcess = Math.max(0, humidity - thresholds.maxHumidity);

  const magnitudeG = motion?.magnitudeG ?? 1.0;
  const vibrationLevel = motion?.vibrationLevel ?? 0;
  const tiltAngleDeg = motion?.tiltAngleDeg ?? 0;
  const doorOpen = Boolean(motion?.doorOpen);
  const shockDetected = Boolean(motion?.shockDetected || magnitudeG >= thresholds.maxShockG);
  const motionType = motion?.motionType || 'NONE';

  // Risk score calculation (0 - 100)
  let riskScore = 10;
  if (tempHighExcess > 0) riskScore += Math.min(60, tempHighExcess * 11 + 18);
  if (tempLowExcess > 0) riskScore += Math.min(60, tempLowExcess * 13 + 18);
  if (humidityExcess > 0) riskScore += Math.min(20, humidityExcess * 1.8 + 8);
  if (tempSlopePerSample > 0.4 && tempHighExcess === 0) riskScore += 16;
  if (doorOpen) riskScore += 28;
  if (shockDetected) riskScore += Math.min(35, (magnitudeG - thresholds.maxShockG + 1) * 18);
  if (vibrationLevel >= thresholds.maxVibration) {
    riskScore += Math.min(25, (vibrationLevel - thresholds.maxVibration + 0.4) * 15);
  }
  if (tiltAngleDeg >= thresholds.maxTiltDeg) {
    riskScore += Math.min(25, (tiltAngleDeg - thresholds.maxTiltDeg) * 0.8 + 12);
  }
  riskScore = Math.max(5, Math.min(99, Math.round(riskScore)));

  const spoilageRiskPct = Math.min(
    99,
    Math.round(
      riskScore * (tempHighExcess > 0 || tempLowExcess > 0 ? 1.02 : 0.78)
    )
  );

  // Determine primary trigger type
  let triggerType: RecommendationTriggerType = input.forceTriggerType || 'MANUAL_ANALYSIS';
  if (!input.forceTriggerType) {
    if (tempHighExcess > 0) triggerType = 'TEMP_EXCEEDED';
    else if (tempLowExcess > 0) triggerType = 'TEMP_TOO_LOW';
    else if (doorOpen) triggerType = 'DOOR_OPEN';
    else if (shockDetected) triggerType = 'SHOCK_IMPACT';
    else if (tiltAngleDeg >= thresholds.maxTiltDeg) triggerType = 'TILT_ANOMALY';
    else if (vibrationLevel >= thresholds.maxVibration) triggerType = 'EXCESSIVE_VIBRATION';
    else if (humidityExcess > 0) triggerType = 'HUMIDITY_BREACH';
    else if (motion?.detected && motionType !== 'NONE') triggerType = 'MOTION_DETECTED';
    else if (tempSlopePerSample > 0.4) triggerType = 'PREDICTIVE_DRIFT';
  }

  let severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' = 'LOW';
  if (riskScore >= 75) severity = 'CRITICAL';
  else if (riskScore >= 55) severity = 'HIGH';
  else if (riskScore >= 32) severity = 'MEDIUM';

  const riskLevel =
    severity === 'CRITICAL'
      ? 'CRITICAL'
      : severity === 'HIGH' || severity === 'MEDIUM'
        ? 'AT_RISK'
        : 'HEALTHY';

  const driftPct =
    midTemp !== 0
      ? Math.round(((temperature - midTemp) / Math.max(1, Math.abs(midTemp))) * 100)
      : Math.round((temperature - thresholds.maxTemp) * 10);
  const tempDrift = `${driftPct >= 0 ? '+' : ''}${driftPct}% drift`;
  const humidityStatus =
    humidityExcess > 0 ? 'Unstable' : humidity > thresholds.maxHumidity - 5 ? 'Elevated' : 'Stable';
  const motionStatus = doorOpen
    ? 'Door Open Alert'
    : shockDetected
      ? `Shock (${magnitudeG}g)`
      : tiltAngleDeg >= thresholds.maxTiltDeg
        ? `Tilt (${tiltAngleDeg}°)`
        : vibrationLevel >= thresholds.maxVibration
          ? `High Vibration (${vibrationLevel}g)`
          : motion?.detected
            ? 'Transit Motion'
            : 'Stationary';

  // Tailored headline, message, reasoning, and actionPlan
  let headline = `${profile.name} cold-chain conditions optimal`;
  let recommendationMessage = `Continue standard monitoring for ${profile.name} (${temperature}°C, ${humidity}% RH). No corrective intervention required.`;
  let reasoning = `${profile.name} telemetry is inside the ${thresholds.minTemp}°C to ${thresholds.maxTemp}°C safe envelope with normal motion stability.`;
  const actionPlan: IActionPlanStep[] = [];
  const rootCauses: IRootCauseItem[] = [];

  if (triggerType === 'TEMP_EXCEEDED') {
    headline = `${profile.name} temperature exceeded safe limit (${temperature}°C > ${thresholds.maxTemp}°C)`;
    recommendationMessage =
      `URGENT: ${profile.name} in ${input.shipmentId} reached ${temperature}°C (limit ${thresholds.maxTemp}°C). ` +
      `Verify refrigeration compressor power, check door seal immediately, and route to nearest cold-storage node if cooling fails within ${profile.toleranceMinutes} mins.`;
    reasoning = `${temperature}°C is ${tempHighExcess.toFixed(1)}°C above the ${thresholds.maxTemp}°C threshold for ${profile.name}. ${profile.spoilageNote}`;
    actionPlan.push(
      {
        step: 1,
        title: `Restore ${profile.name} cooling below ${thresholds.maxTemp}°C`,
        description: `Instruct driver to inspect compressor duty cycle, thermostat setpoint (${thresholds.minTemp}–${thresholds.maxTemp}°C), and rear cargo door seal.`,
        urgency: 'Immediate',
        status: 'PENDING',
      },
      {
        step: 2,
        title: 'Dispatch cold-chain alert & verify backup thermal packs',
        description: `Trigger driver/operator SMS & WhatsApp alert and activate auxiliary cooling or gel packs if temp stays above ${thresholds.maxTemp}°C.`,
        urgency: 'High',
        status: 'PENDING',
      },
      {
        step: 3,
        title: 'Reroute to nearest cold-storage hub if unresolved',
        description: `Divert shipment ${input.shipmentId} within ${profile.toleranceMinutes} minutes to prevent total ${profile.name.toLowerCase()} spoilage.`,
        urgency: 'Conditional',
        status: 'SCHEDULED',
      }
    );
    rootCauses.push(
      {
        factor: 'Thermal Excursion Above Upper Limit',
        contributionPct: 58,
        impact: 'High impact',
        trend: tempSlopePerSample >= 0 ? 'up' : 'steady',
        description: `Cargo temperature rose ${tempHighExcess.toFixed(1)}°C above safe threshold (${thresholds.maxTemp}°C).`,
      },
      {
        factor: 'Refrigeration Unit Cooling Deficit',
        contributionPct: 27,
        impact: 'Medium impact',
        trend: 'up',
        description: 'Cooling recovery is insufficient to offset ambient heat load.',
      },
      {
        factor: doorOpen ? 'Cargo Door Seal Breach' : 'Ambient & Transit Exposure',
        contributionPct: 15,
        impact: 'Supporting signal',
        trend: 'steady',
        description: doorOpen
          ? 'Door-open motion sensor reported heat ingress.'
          : 'External route temperature and transit duration amplify thermal drift.',
      }
    );
  } else if (triggerType === 'TEMP_TOO_LOW') {
    headline = `${profile.name} freeze/over-cooling risk (${temperature}°C < ${thresholds.minTemp}°C)`;
    recommendationMessage =
      `ALERT: ${profile.name} in ${input.shipmentId} dropped to ${temperature}°C (below ${thresholds.minTemp}°C min). ` +
      `Raise thermostat setpoint immediately and check evaporator airflow baffle to avoid freeze damage.`;
    reasoning = `${temperature}°C is ${tempLowExcess.toFixed(1)}°C below the ${thresholds.minTemp}°C minimum for ${profile.name}. ${profile.spoilageNote}`;
    actionPlan.push(
      {
        step: 1,
        title: `Raise cooling setpoint above ${thresholds.minTemp}°C`,
        description: `Adjust refrigeration controller to target ${midTemp.toFixed(1)}°C and prevent irreversible freeze injury to ${profile.name.toLowerCase()}.`,
        urgency: 'Immediate',
        status: 'PENDING',
      },
      {
        step: 2,
        title: 'Inspect evaporator vent & cargo spacing',
        description: 'Ensure crates are not directly blocking cold-air discharge ducts.',
        urgency: 'High',
        status: 'PENDING',
      },
      {
        step: 3,
        title: 'Log freeze excursion for QA inspection',
        description: 'Flag batch for receiving quality check upon arrival.',
        urgency: 'Post-Delivery',
        status: 'PLANNED',
      }
    );
    rootCauses.push(
      {
        factor: 'Over-Cooling Below Minimum Threshold',
        contributionPct: 65,
        impact: 'High impact',
        trend: 'up',
        description: `Temperature dropped ${tempLowExcess.toFixed(1)}°C below minimum safe limit (${thresholds.minTemp}°C).`,
      },
      {
        factor: 'Thermostat / Evaporator Airflow Imbalance',
        contributionPct: 25,
        impact: 'Medium impact',
        trend: 'steady',
        description: 'Direct cold-air blast or miscalibrated thermostat setpoint.',
      },
      {
        factor: 'Cargo Sensitivity Profile',
        contributionPct: 10,
        impact: 'Supporting signal',
        trend: 'steady',
        description: profile.spoilageNote,
      }
    );
  } else if (
    triggerType === 'SHOCK_IMPACT' ||
    triggerType === 'DOOR_OPEN' ||
    triggerType === 'TILT_ANOMALY' ||
    triggerType === 'EXCESSIVE_VIBRATION' ||
    triggerType === 'MOTION_DETECTED'
  ) {
    headline =
      triggerType === 'DOOR_OPEN'
        ? `Unauthorized door-open motion detected on ${input.shipmentId}`
        : triggerType === 'SHOCK_IMPACT'
          ? `High-G impact shock (${magnitudeG}g) detected on ${profile.name}`
          : triggerType === 'TILT_ANOMALY'
            ? `Container tilt anomaly (${tiltAngleDeg}°) detected on ${input.shipmentId}`
            : `Abnormal vibration/motion (${vibrationLevel}g) on ${profile.name}`;

    recommendationMessage =
      triggerType === 'DOOR_OPEN'
        ? `SECURITY & THERMAL ALERT: Cargo door opened on ${input.shipmentId} (${profile.name}). Confirm authorized stop with driver immediately and verify cold-chain reseal.`
        : `MOTION ALERT: ${motionStatus} detected on ${input.shipmentId} (${profile.name}). Instruct driver to reduce speed on rough road, inspect load bracing/pallet straps, and verify container integrity.`;

    reasoning = `Motion sensor (LIS3DH/MPU6050) flagged ${motionStatus} (G=${magnitudeG}g, vib=${vibrationLevel}g, tilt=${tiltAngleDeg}°), threatening physical damage or seal loss for ${profile.name}.`;
    actionPlan.push(
      {
        step: 1,
        title:
          triggerType === 'DOOR_OPEN'
            ? 'Verify stop authorization and seal door'
            : 'Contact driver to inspect cargo bracing and container stability',
        description: `Confirm ${profile.name} packaging is intact and refrigeration seal was not compromised by the ${motionStatus} event.`,
        urgency: 'Immediate',
        status: 'PENDING',
      },
      {
        step: 2,
        title: 'Monitor post-impact temperature drift',
        description: 'Watch next 15 minutes of SHT40 readings for cooling loss after physical shock or door opening.',
        urgency: 'High',
        status: 'PENDING',
      },
      {
        step: 3,
        title: 'Attach motion event to QA audit log',
        description: 'Record shock/tilt coordinates for carrier compliance and damage prevention.',
        urgency: 'Post-Delivery',
        status: 'PLANNED',
      }
    );
    rootCauses.push(
      {
        factor: `Motion Sensor Event: ${motionStatus}`,
        contributionPct: 62,
        impact: 'High impact',
        trend: 'up',
        description: `Accelerometer recorded ${magnitudeG}g total acceleration, ${vibrationLevel}g vibration, ${tiltAngleDeg}° tilt.`,
      },
      {
        factor: 'Road Condition / Load Securing Risk',
        contributionPct: 26,
        impact: 'Medium impact',
        trend: 'steady',
        description: 'Sudden braking, rough terrain, or unbraced pallets.',
      },
      {
        factor: 'Thermal Seal Vulnerability',
        contributionPct: 12,
        impact: 'Supporting signal',
        trend: 'steady',
        description: 'Physical shock or door motion often precedes thermal leaks.',
      }
    );
  } else if (triggerType === 'HUMIDITY_BREACH') {
    headline = `${profile.name} humidity above threshold (${humidity}% > ${thresholds.maxHumidity}%)`;
    recommendationMessage =
      `HUMIDITY WARNING: ${profile.name} in ${input.shipmentId} reached ${humidity}% RH (limit ${thresholds.maxHumidity}%). ` +
      `Increase dehumidification/air circulation and check for condensation buildup.`;
    reasoning = `Relative humidity (${humidity}%) exceeds ${thresholds.maxHumidity}%, increasing condensation and mold risk for ${profile.name}.`;
    actionPlan.push(
      {
        step: 1,
        title: 'Activate dehumidification & evaporator fans',
        description: `Lower container RH below ${thresholds.maxHumidity}% to prevent moisture condensation.`,
        urgency: 'High',
        status: 'PENDING',
      },
      {
        step: 2,
        title: 'Verify door gasket integrity',
        description: 'Warm humid air infiltration often indicates a worn door gasket.',
        urgency: 'Recommended',
        status: 'SCHEDULED',
      }
    );
    rootCauses.push(
      {
        factor: 'Humidity Above Safe Envelope',
        contributionPct: 60,
        impact: 'High impact',
        trend: 'up',
        description: `Humidity reached ${humidity}% vs ${thresholds.maxHumidity}% ceiling.`,
      },
      {
        factor: 'Airflow / Moisture Ingress',
        contributionPct: 40,
        impact: 'Medium impact',
        trend: 'steady',
        description: 'Insufficient air circulation or external humid air leak.',
      }
    );
  } else if (triggerType === 'PREDICTIVE_DRIFT') {
    headline = `Upward temperature drift detected on ${profile.name} (${temperature}°C)`;
    recommendationMessage =
      `PREVENTIVE ALERT: ${profile.name} temperature is rising (+${tempSlopePerSample.toFixed(2)}°C/reading) toward ${thresholds.maxTemp}°C limit. Pre-cool unit now to prevent an excursion.`;
    reasoning = `Although ${temperature}°C is currently within ${thresholds.minTemp}–${thresholds.maxTemp}°C, consecutive readings show an upward slope.`;
    actionPlan.push(
      {
        step: 1,
        title: 'Pre-emptively boost cooling capacity',
        description: `Drop target setpoint toward ${midTemp.toFixed(1)}°C before breaching ${thresholds.maxTemp}°C.`,
        urgency: 'Recommended',
        status: 'PENDING',
      },
      {
        step: 2,
        title: 'Increase telemetry polling frequency',
        description: 'Monitor SHT40 readings closely over the next 20 minutes.',
        urgency: 'Recommended',
        status: 'SCHEDULED',
      }
    );
    rootCauses.push(
      {
        factor: 'Positive Temperature Trend Slope',
        contributionPct: 70,
        impact: 'Medium impact',
        trend: 'up',
        description: `Recent samples climbed at +${tempSlopePerSample.toFixed(2)}°C per interval.`,
      },
      {
        factor: 'Ambient Heat Load',
        contributionPct: 30,
        impact: 'Supporting signal',
        trend: 'steady',
        description: 'Gradual thermal gain during transit.',
      }
    );
  } else {
    actionPlan.push(
      {
        step: 1,
        title: 'Maintain current refrigeration setpoint',
        description: `Keep ${profile.name} between ${thresholds.minTemp}°C and ${thresholds.maxTemp}°C.`,
        urgency: 'Post-Delivery',
        status: 'PLANNED',
      }
    );
    rootCauses.push(
      {
        factor: 'Thermal Stability Within Safe Envelope',
        contributionPct: 80,
        impact: 'Healthy',
        trend: 'steady',
        description: `Temperature (${temperature}°C) and humidity (${humidity}%) remain nominal.`,
      },
      {
        factor: 'Motion & Shock Stability',
        contributionPct: 20,
        impact: 'Healthy',
        trend: 'steady',
        description: `Accelerometer confirms stable transit (${magnitudeG}g).`,
      }
    );
  }

  const predictiveRisk: IPredictivePoint[] = [
    {
      time: 'Now',
      risk: riskScore,
      level: riskScore >= 75 ? 'Critical' : riskScore >= 55 ? 'High Risk' : riskScore >= 32 ? 'Moderate' : 'Healthy',
    },
    {
      time: '+30 min',
      risk: Math.min(99, Math.max(5, riskScore + (severity === 'LOW' ? 0 : 7))),
      level: riskScore + 7 >= 75 ? 'Critical' : riskScore + 7 >= 55 ? 'High Risk' : 'Moderate',
    },
    {
      time: '+1 hour',
      risk: Math.min(99, Math.max(5, riskScore + (severity === 'LOW' ? 2 : 13))),
      level: riskScore + 13 >= 75 ? 'Critical' : riskScore + 13 >= 55 ? 'High Risk' : 'Moderate',
    },
    {
      time: '+2 hours',
      risk: Math.min(99, Math.max(5, riskScore + (severity === 'LOW' ? 3 : 18))),
      level: riskScore + 18 >= 75 ? 'Critical' : riskScore + 18 >= 55 ? 'High Risk' : 'Moderate',
    },
  ];

  const routeLabel =
    input.origin && input.destination ? ` (${input.origin} -> ${input.destination})` : '';
  const formattedAlertText =
    `[ChillChain AI Alert - ${severity}] Shipment ${input.shipmentId}${routeLabel} | Cargo: ${profile.name} | ` +
    `Temp: ${temperature}°C (Safe: ${thresholds.minTemp}..${thresholds.maxTemp}°C) | Humidity: ${humidity}% | ` +
    `Motion: ${motionStatus}. Action: ${recommendationMessage}`;

  return {
    triggerType,
    severity,
    riskScore,
    riskLevel,
    spoilageRiskPct,
    confidence: 92,
    tempDrift,
    humidityStatus,
    motionStatus,
    headline,
    recommendationMessage,
    reasoning,
    actionPlan,
    rootCauses,
    predictiveRisk,
    formattedAlertText,
  };
}

export async function generateAndStoreRecommendation(
  input: RecommendationInput
): Promise<IRecommendation | Record<string, any>> {
  const shipment = await Shipment.findOne({ shipmentId: input.shipmentId });
  const cargoType = input.cargoType || shipment?.cargoType || shipment?.cargo || 'General Perishable';
  const origin = input.origin || shipment?.origin;
  const destination = input.destination || shipment?.destination;
  const deviceId = input.deviceId || shipment?.sensorDeviceId || 'DEV-1001';
  const thresholds = resolveThresholds(cargoType, input.thresholds || shipment?.thresholds);

  // Inspect recent telemetry to calculate temperature slope
  const recentRecords = await Telemetry.find({ shipmentId: input.shipmentId })
    .sort({ timestamp: -1 })
    .limit(5);

  let tempSlopePerSample = 0;
  if (recentRecords.length >= 2) {
    const oldest = recentRecords[recentRecords.length - 1]!.temperature;
    tempSlopePerSample = (input.temperature - oldest) / recentRecords.length;
  }

  const base = buildDeterministicAssessment(
    { ...input, cargoType, origin, destination, deviceId },
    thresholds,
    tempSlopePerSample
  );

  let modelSource: 'gemini-2.5-flash' | 'deterministic-ai-engine' = 'deterministic-ai-engine';
  let headline = base.headline;
  let recommendationMessage = base.recommendationMessage;
  let reasoning = base.reasoning;
  let confidence = base.confidence;

  // Enhance recommendation message with Gemini if API key is configured
  const aiClient = getGenAIClient();
  if (aiClient) {
    try {
      const prompt = `
You are ChillChain AI Prevention Assistant for cold-chain IoT logistics.
Analyze this telemetry anomaly and return ONLY valid JSON matching:
{
  "headline": "concise <= 12 word headline",
  "recommendationMessage": "clear 1-2 sentence prevention recommendation suitable for operator UI and SMS/WhatsApp alert",
  "reasoning": "1 short technical sentence explaining spoilage or mechanical risk",
  "confidence": number (80 to 99)
}
Context:
- Shipment: ${input.shipmentId} (${origin || 'Origin'} -> ${destination || 'Destination'})
- Cargo: ${cargoType}
- Safe Temp Range: ${thresholds.minTemp}°C to ${thresholds.maxTemp}°C
- Current Temp: ${input.temperature}°C (${base.tempDrift})
- Current Humidity: ${input.humidity}% (Max: ${thresholds.maxHumidity}%)
- Motion Sensor (LIS3DH): ${base.motionStatus}, Magnitude: ${input.motion?.magnitudeG ?? 1.0}g, Vibration: ${input.motion?.vibrationLevel ?? 0}g, Tilt: ${input.motion?.tiltAngleDeg ?? 0}°, DoorOpen: ${Boolean(input.motion?.doorOpen)}
- Trigger Type: ${base.triggerType}
- Computed Risk Score: ${base.riskScore}/100 (${base.severity})
`;
      const response = await aiClient.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      const cleanJson = (response.text || '').replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleanJson);
      if (parsed.recommendationMessage) {
        headline = parsed.headline || headline;
        recommendationMessage = parsed.recommendationMessage;
        reasoning = parsed.reasoning || reasoning;
        confidence = Number(parsed.confidence) || confidence;
        modelSource = 'gemini-2.5-flash';
      }
    } catch (err) {
      console.warn('[AI Service] Gemini fallback to deterministic engine:', (err as Error).message);
    }
  }

  const formattedAlertText =
    `[ChillChain AI Alert - ${base.severity}] Shipment ${input.shipmentId} | Cargo: ${cargoType} | ` +
    `Temp: ${input.temperature}°C (Safe: ${thresholds.minTemp}..${thresholds.maxTemp}°C) | ` +
    `Motion: ${base.motionStatus}. Action: ${recommendationMessage}`;

  const docPayload = {
    shipmentId: input.shipmentId,
    deviceId,
    cargoType,
    triggerType: base.triggerType,
    severity: base.severity,
    riskScore: base.riskScore,
    spoilageRiskPct: base.spoilageRiskPct,
    confidence,
    modelSource,
    headline,
    recommendationMessage,
    reasoning,
    tempDrift: base.tempDrift,
    humidityStatus: base.humidityStatus,
    motionStatus: base.motionStatus,
    actionPlan: base.actionPlan,
    rootCauses: base.rootCauses,
    predictiveRisk: base.predictiveRisk,
    telemetrySnapshot: {
      temperature: input.temperature,
      humidity: input.humidity,
      minTemp: thresholds.minTemp,
      maxTemp: thresholds.maxTemp,
      maxHumidity: thresholds.maxHumidity,
      motionType: input.motion?.motionType || 'NONE',
      magnitudeG: input.motion?.magnitudeG ?? 1.0,
      vibrationLevel: input.motion?.vibrationLevel ?? 0,
      tiltAngleDeg: input.motion?.tiltAngleDeg ?? 0,
      doorOpen: Boolean(input.motion?.doorOpen),
    },
    alertDispatch: {
      readyForDispatch: base.severity !== 'LOW',
      formattedAlertText,
      dispatched: false,
      history: [],
    },
    status: 'ACTIVE' as const,
  };

  if (input.persist === false) {
    return {
      ...docPayload,
      riskLevel: base.riskLevel,
      action: recommendationMessage,
    };
  }

  // Deduplicate if an identical active recommendation was generated in the last 90 seconds
  const ninetySecondsAgo = new Date(Date.now() - 90 * 1000);
  const existingRecent = await Recommendation.findOne({
    shipmentId: input.shipmentId,
    triggerType: base.triggerType,
    status: 'ACTIVE',
    createdAt: { $gte: ninetySecondsAgo },
  }).sort({ createdAt: -1 });

  let savedRec: IRecommendation;
  if (existingRecent) {
    existingRecent.severity = docPayload.severity;
    existingRecent.riskScore = docPayload.riskScore;
    existingRecent.spoilageRiskPct = docPayload.spoilageRiskPct;
    existingRecent.confidence = docPayload.confidence;
    existingRecent.modelSource = docPayload.modelSource;
    existingRecent.headline = docPayload.headline;
    existingRecent.recommendationMessage = docPayload.recommendationMessage;
    existingRecent.reasoning = docPayload.reasoning;
    existingRecent.tempDrift = docPayload.tempDrift;
    existingRecent.humidityStatus = docPayload.humidityStatus;
    existingRecent.motionStatus = docPayload.motionStatus;
    existingRecent.actionPlan = docPayload.actionPlan;
    existingRecent.rootCauses = docPayload.rootCauses;
    existingRecent.predictiveRisk = docPayload.predictiveRisk;
    existingRecent.telemetrySnapshot = docPayload.telemetrySnapshot;
    existingRecent.alertDispatch.formattedAlertText = formattedAlertText;
    savedRec = await existingRecent.save();
  } else {
    savedRec = await Recommendation.create(docPayload);
  }

  if (shipment) {
    shipment.aiRecommendation = recommendationMessage;
    shipment.aiRiskLevel =
      base.severity === 'CRITICAL' || base.severity === 'HIGH'
        ? 'HIGH'
        : base.severity === 'MEDIUM'
          ? 'MEDIUM'
          : 'LOW';
    await shipment.save();
  }

  if (input.emitSocket !== false) {
    socketService.emitAIRecommendation(input.shipmentId, savedRec);
  }

  return savedRec;
}

/**
 * Backwards-compatible helper used by GET /api/v1/ai/analyze/:shipmentId
 * and AIRiskSnapshot.tsx.
 */
export async function analyzeShipmentRisk(telemetry: {
  shipmentId: string;
  temperature: number;
  humidity: number;
  maxTemp: number;
  minTemp?: number;
  cargoType?: string;
  motion?: Partial<IMotionTelemetry>;
}) {
  const result = await generateAndStoreRecommendation({
    shipmentId: telemetry.shipmentId,
    cargoType: telemetry.cargoType,
    temperature: telemetry.temperature,
    humidity: telemetry.humidity,
    thresholds: {
      minTemp: telemetry.minTemp,
      maxTemp: telemetry.maxTemp,
    },
    motion: telemetry.motion,
    persist: true,
    emitSocket: false,
  });

  const riskScore = result.riskScore ?? 50;
  const riskLevel =
    riskScore >= 70 ? 'CRITICAL' : riskScore >= 40 ? 'AT_RISK' : 'HEALTHY';

  return {
    recommendationId: (result as any)._id,
    riskScore,
    riskLevel,
    severity: result.severity,
    spoilageRiskPct: result.spoilageRiskPct,
    tempDrift: result.tempDrift,
    tempDetail: `${telemetry.temperature}°C (limit ${telemetry.maxTemp}°C)`,
    humidityStatus: result.humidityStatus,
    motionStatus: result.motionStatus,
    headline: result.headline,
    action: result.recommendationMessage,
    reasoning: result.reasoning,
    confidence: result.confidence,
    actionPlan: result.actionPlan,
    rootCauses: result.rootCauses,
    predictiveRisk: result.predictiveRisk,
    formattedAlertText: result.alertDispatch?.formattedAlertText,
    modelSource: result.modelSource,
  };
}

/**
 * Triggers/dispatches an alert from a Recommendation or direct alert request
 * (supports Twilio SMS/WhatsApp webhook if configured, plus Socket.IO broadcast).
 */
export async function dispatchRecommendationAlert(options: {
  recommendationId?: string;
  shipmentId?: string;
  channels?: Array<'SMS' | 'WHATSAPP' | 'EMAIL' | 'WEBHOOK' | 'IN_APP'>;
  recipient?: string;
  customMessage?: string;
  triggeredBy?: string;
}) {
  const channels = options.channels?.length
    ? options.channels
    : (['IN_APP', 'SMS', 'WHATSAPP', 'EMAIL'] as const);

  let rec: IRecommendation | null = null;
  if (options.recommendationId) {
    rec = await Recommendation.findById(options.recommendationId);
  } else if (options.shipmentId) {
    rec = await Recommendation.findOne({ shipmentId: options.shipmentId }).sort({
      createdAt: -1,
    });
  }

  const shipmentId = rec?.shipmentId || options.shipmentId || 'CG-10490';
  const shipment = await Shipment.findOne({ shipmentId });
  const deviceId = rec?.deviceId || shipment?.sensorDeviceId || 'DEV-1001';

  const message =
    options.customMessage ||
    rec?.alertDispatch?.formattedAlertText ||
    rec?.recommendationMessage ||
    shipment?.aiRecommendation ||
    `Cold-chain alert triggered for shipment ${shipmentId}`;

  const triggerToAlertMap: Record<string, AlertType> = {
    TEMP_EXCEEDED: 'TEMP_EXCEEDED',
    TEMP_TOO_LOW: 'TEMP_TOO_LOW',
    HUMIDITY_BREACH: 'HUMIDITY_BREACH',
    SHOCK_IMPACT: 'SHOCK_IMPACT',
    EXCESSIVE_VIBRATION: 'EXCESSIVE_VIBRATION',
    TILT_ANOMALY: 'TILT_ANOMALY',
    MOTION_DETECTED: 'MOTION_DETECTED',
    DOOR_OPEN: 'DOOR_OPEN',
  };

  const alertType: AlertType =
    (rec?.triggerType && triggerToAlertMap[rec.triggerType]) || 'AI_HAZARD';
  const severity = rec?.severity || 'HIGH';

  const alertDoc = await Alert.create({
    shipmentId,
    deviceId,
    alertType,
    severity,
    message,
    aiRecommendation: rec?.recommendationMessage || message,
    readingValue: rec?.telemetrySnapshot?.temperature ?? shipment?.currentTemp ?? 0,
    thresholdLimit:
      rec?.telemetrySnapshot?.maxTemp ?? shipment?.thresholds?.maxTemp ?? 8.0,
    status: 'ACTIVE',
    dispatched: true,
    dispatchedChannels: [...channels],
    lastDispatchedAt: new Date(),
  });

  const dispatchRecords: IDispatchRecord[] = [];
  const twilioSid = process.env.TWILIO_ACCOUNT_SID;
  const twilioToken = process.env.TWILIO_AUTH_TOKEN;
  const twilioFrom = process.env.TWILIO_FROM_NUMBER;

  for (const channel of channels) {
    let status: IDispatchRecord['status'] = 'SIMULATED';
    let providerResponse = 'Ready for external automation (Twilio/Gmail/WhatsApp)';

    if (
      (channel === 'SMS' || channel === 'WHATSAPP') &&
      twilioSid &&
      twilioToken &&
      twilioFrom &&
      options.recipient
    ) {
      try {
        const to =
          channel === 'WHATSAPP' && !options.recipient.startsWith('whatsapp:')
            ? `whatsapp:${options.recipient}`
            : options.recipient;
        const from =
          channel === 'WHATSAPP' && !twilioFrom.startsWith('whatsapp:')
            ? `whatsapp:${twilioFrom}`
            : twilioFrom;

        const params = new URLSearchParams({ To: to, From: from, Body: message });
        const auth = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
        const twRes = await axios.post(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
          params.toString(),
          {
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          }
        );
        status = 'SENT';
        providerResponse = `Twilio SID: ${twRes.data?.sid || 'ok'}`;
      } catch (err: any) {
        status = 'FAILED';
        providerResponse = err.message;
      }
    } else if (channel === 'IN_APP') {
      status = 'SENT';
      providerResponse = 'Broadcast via Socket.IO alert_triggered';
    }

    dispatchRecords.push({
      channel,
      recipient: options.recipient || process.env.ALERT_DEFAULT_RECIPIENT || 'operator',
      status,
      message,
      timestamp: new Date(),
      providerResponse,
    });
  }

  if (rec) {
    rec.alertDispatch.dispatched = true;
    rec.alertDispatch.dispatchedAt = new Date();
    rec.alertDispatch.history.push(...dispatchRecords);
    if (rec.status === 'ACTIVE') {
      rec.status = 'ACKNOWLEDGED';
      rec.acknowledgedBy = options.triggeredBy || 'Operator';
    }
    await rec.save();
  }

  socketService.emitAlert(shipmentId, alertDoc);

  return {
    alert: alertDoc,
    recommendation: rec,
    dispatches: dispatchRecords,
    formattedAlertText: message,
  };
}

export async function predictRouteHazards(params: {
  origin: string;
  destination: string;
  distanceText?: string;
  durationText?: string;
  waypoints?: string[];
}) {
  const aiClient = getGenAIClient();
  if (aiClient) {
    try {
      const prompt = `
Analyze a cold-chain truck route from "${params.origin}" to "${params.destination}" (${params.distanceText || ''}, ${params.durationText || ''}).
Waypoints: ${(params.waypoints || []).slice(0, 6).join(' | ')}
Return ONLY a JSON array of 2-3 hazards matching:
[
  {
    "hazardType": "string",
    "severity": "MEDIUM" | "HIGH" | "CRITICAL",
    "description": "short string",
    "recommendedAction": "short cold-chain preventive action",
    "coordinates": { "lat": number, "lng": number }
  }
]
`;
      const response = await aiClient.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      const cleanJson = (response.text || '').replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleanJson);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Fallback below
    }
  }

  return [
    {
      hazardType: 'Ambient Heat & Congestion Zone',
      severity: 'HIGH',
      description: `Elevated daytime thermal load along ${params.origin} -> ${params.destination} corridor.`,
      recommendedAction: 'Pre-cool cargo bay 1.5°C lower before urban congestion segments.',
      coordinates: { lat: 19.076, lng: 72.8777 },
    },
    {
      hazardType: 'Rough Highway Segment (Motion/Vibration Risk)',
      severity: 'MEDIUM',
      description: 'High accelerometer vibration risk on highway transition.',
      recommendedAction: 'Monitor LIS3DH vibration alerts and keep speed steady under 65 km/h.',
      coordinates: { lat: 18.7557, lng: 73.4091 },
    },
  ];
}
