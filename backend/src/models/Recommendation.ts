import { Schema, model, Document } from 'mongoose';

export type RecommendationTriggerType =
  | 'TEMP_EXCEEDED'
  | 'TEMP_TOO_LOW'
  | 'HUMIDITY_BREACH'
  | 'SHOCK_IMPACT'
  | 'EXCESSIVE_VIBRATION'
  | 'TILT_ANOMALY'
  | 'MOTION_DETECTED'
  | 'DOOR_OPEN'
  | 'PREDICTIVE_DRIFT'
  | 'MANUAL_ANALYSIS';

export interface IActionPlanStep {
  step: number;
  title: string;
  description: string;
  urgency: 'Immediate' | 'High' | 'Recommended' | 'Conditional' | 'Post-Delivery';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SCHEDULED' | 'PLANNED';
}

export interface IRootCauseItem {
  factor: string;
  contributionPct: number;
  impact: string;
  trend: 'up' | 'down' | 'steady';
  description: string;
}

export interface IPredictivePoint {
  time: string;
  risk: number;
  level: string;
}

export interface IDispatchRecord {
  channel: 'SMS' | 'WHATSAPP' | 'EMAIL' | 'WEBHOOK' | 'IN_APP';
  recipient?: string;
  status: 'QUEUED' | 'SENT' | 'SIMULATED' | 'FAILED';
  message: string;
  timestamp: Date;
  providerResponse?: string;
}

export interface IRecommendation extends Document {
  shipmentId: string;
  deviceId: string;
  cargoType: string;
  triggerType: RecommendationTriggerType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  riskScore: number;
  spoilageRiskPct: number;
  confidence: number;
  modelSource: 'gemini-2.5-flash' | 'deterministic-ai-engine';
  headline: string;
  recommendationMessage: string;
  reasoning: string;
  tempDrift: string;
  humidityStatus: string;
  motionStatus: string;
  actionPlan: IActionPlanStep[];
  rootCauses: IRootCauseItem[];
  predictiveRisk: IPredictivePoint[];
  telemetrySnapshot: {
    temperature: number;
    humidity: number;
    minTemp: number;
    maxTemp: number;
    maxHumidity: number;
    motionType: string;
    magnitudeG: number;
    vibrationLevel: number;
    tiltAngleDeg: number;
    doorOpen: boolean;
  };
  alertDispatch: {
    readyForDispatch: boolean;
    formattedAlertText: string;
    dispatched: boolean;
    dispatchedAt?: Date;
    history: IDispatchRecord[];
  };
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'IN_PROGRESS' | 'RESOLVED';
  acknowledgedBy?: string;
  resolvedAt?: Date;
}

const RecommendationSchema = new Schema<IRecommendation>(
  {
    shipmentId: { type: String, required: true, index: true },
    deviceId: { type: String, default: 'DEV-UNKNOWN' },
    cargoType: { type: String, default: 'General Perishable' },
    triggerType: {
      type: String,
      enum: [
        'TEMP_EXCEEDED',
        'TEMP_TOO_LOW',
        'HUMIDITY_BREACH',
        'SHOCK_IMPACT',
        'EXCESSIVE_VIBRATION',
        'TILT_ANOMALY',
        'MOTION_DETECTED',
        'DOOR_OPEN',
        'PREDICTIVE_DRIFT',
        'MANUAL_ANALYSIS',
      ],
      default: 'MANUAL_ANALYSIS',
    },
    severity: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'LOW',
    },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    spoilageRiskPct: { type: Number, required: true, min: 0, max: 100 },
    confidence: { type: Number, default: 90, min: 0, max: 100 },
    modelSource: {
      type: String,
      enum: ['gemini-2.5-flash', 'deterministic-ai-engine'],
      default: 'deterministic-ai-engine',
    },
    headline: { type: String, required: true },
    recommendationMessage: { type: String, required: true },
    reasoning: { type: String, required: true },
    tempDrift: { type: String, default: '+0%' },
    humidityStatus: { type: String, default: 'Stable' },
    motionStatus: { type: String, default: 'Stationary' },
    actionPlan: [
      {
        step: Number,
        title: String,
        description: String,
        urgency: {
          type: String,
          enum: ['Immediate', 'High', 'Recommended', 'Conditional', 'Post-Delivery'],
        },
        status: {
          type: String,
          enum: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'SCHEDULED', 'PLANNED'],
          default: 'PENDING',
        },
      },
    ],
    rootCauses: [
      {
        factor: String,
        contributionPct: Number,
        impact: String,
        trend: { type: String, enum: ['up', 'down', 'steady'], default: 'steady' },
        description: String,
      },
    ],
    predictiveRisk: [
      {
        time: String,
        risk: Number,
        level: String,
      },
    ],
    telemetrySnapshot: {
      temperature: Number,
      humidity: Number,
      minTemp: Number,
      maxTemp: Number,
      maxHumidity: Number,
      motionType: String,
      magnitudeG: Number,
      vibrationLevel: Number,
      tiltAngleDeg: Number,
      doorOpen: Boolean,
    },
    alertDispatch: {
      readyForDispatch: { type: Boolean, default: true },
      formattedAlertText: { type: String, default: '' },
      dispatched: { type: Boolean, default: false },
      dispatchedAt: { type: Date },
      history: [
        {
          channel: {
            type: String,
            enum: ['SMS', 'WHATSAPP', 'EMAIL', 'WEBHOOK', 'IN_APP'],
          },
          recipient: String,
          status: {
            type: String,
            enum: ['QUEUED', 'SENT', 'SIMULATED', 'FAILED'],
          },
          message: String,
          timestamp: { type: Date, default: Date.now },
          providerResponse: String,
        },
      ],
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'ACKNOWLEDGED', 'IN_PROGRESS', 'RESOLVED'],
      default: 'ACTIVE',
      index: true,
    },
    acknowledgedBy: String,
    resolvedAt: Date,
  },
  { timestamps: true }
);

RecommendationSchema.index({ shipmentId: 1, createdAt: -1 });

export const Recommendation = model<IRecommendation>('Recommendation', RecommendationSchema);
