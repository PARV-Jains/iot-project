import { Schema, model, Document } from 'mongoose';

export type AlertType =
  | 'TEMP_EXCEEDED'
  | 'TEMP_TOO_LOW'
  | 'HUMIDITY_BREACH'
  | 'AI_HAZARD'
  | 'MOTION_DETECTED'
  | 'SHOCK_IMPACT'
  | 'EXCESSIVE_VIBRATION'
  | 'TILT_ANOMALY'
  | 'DOOR_OPEN';

export interface IAlert extends Document {
  shipmentId: string;
  deviceId: string;
  alertType: AlertType;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  message: string;
  aiRecommendation?: string;
  readingValue: number;
  thresholdLimit: number;
  status: 'ACTIVE' | 'RESOLVED';
  dispatched?: boolean;
  dispatchedChannels?: string[];
  lastDispatchedAt?: Date;
  resolvedAt?: Date;
  resolvedBy?: string;
  timestamp: Date;
}

const AlertSchema = new Schema<IAlert>(
  {
    shipmentId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true },
    alertType: {
      type: String,
      enum: [
        'TEMP_EXCEEDED',
        'TEMP_TOO_LOW',
        'HUMIDITY_BREACH',
        'AI_HAZARD',
        'MOTION_DETECTED',
        'SHOCK_IMPACT',
        'EXCESSIVE_VIBRATION',
        'TILT_ANOMALY',
        'DOOR_OPEN',
      ],
      required: true,
    },
    severity: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'HIGH',
    },
    message: { type: String, required: true },
    aiRecommendation: { type: String },
    readingValue: { type: Number, required: true },
    thresholdLimit: { type: Number, required: true },
    status: { type: String, enum: ['ACTIVE', 'RESOLVED'], default: 'ACTIVE' },
    dispatched: { type: Boolean, default: false },
    dispatchedChannels: { type: [String], default: [] },
    lastDispatchedAt: { type: Date },
    resolvedAt: { type: Date },
    resolvedBy: { type: String },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const Alert = model<IAlert>('Alert', AlertSchema);
