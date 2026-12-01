import mongoose, { Schema, Document } from 'mongoose';

export interface IShipmentThresholds {
  minTemp: number;
  maxTemp: number;
  maxHumidity: number;
  maxShockG?: number;
  maxVibration?: number;
  maxTiltDeg?: number;
}

export interface IShipment extends Document {
  shipmentId: string;
  sensorDeviceId?: string;
  cargo?: string;
  cargoType?: string;
  origin: string;
  destination: string;
  routeProgress?: number;
  tempLimit?: string;
  humidityLimit?: string;
  currentTemp: number;
  currentHumidity: number;
  healthIndex: number;
  eta?: Date;
  status: string;
  aiRiskLevel: string;
  aiRecommendation?: string;
  isDelayed?: boolean;
  thresholds: IShipmentThresholds;
  currentLocation?: {
    type: 'Point';
    coordinates: [number, number];
  };
  motionStatus: 'STATIONARY' | 'IN_MOTION' | 'SHOCK_ALERT' | 'TILT_ALERT' | 'VIBRATION_ALERT';
  lastMotionEvent?: {
    motionType: string;
    magnitudeG: number;
    vibrationLevel: number;
    tiltAngleDeg: number;
    detected: boolean;
    timestamp: Date;
  };
  lastTelemetryAt?: Date;
}

const ShipmentSchema: Schema = new Schema(
  {
    shipmentId: { type: String, required: true, unique: true, index: true },
    sensorDeviceId: { type: String, index: true },
    cargo: { type: String },
    cargoType: { type: String },
    origin: { type: String, required: true },
    destination: { type: String, required: true },
    routeProgress: { type: Number, default: 0 },
    tempLimit: { type: String },
    humidityLimit: { type: String },
    currentTemp: { type: Number, default: 4.5 },
    currentHumidity: { type: Number, default: 65.0 },
    healthIndex: { type: Number, default: 100 },
    eta: { type: Date },
    status: { type: String, default: 'HEALTHY' },
    aiRiskLevel: { type: String, default: 'LOW' },
    aiRecommendation: {
      type: String,
      default: 'Conditions are within the optimal range. No action required.',
    },
    isDelayed: { type: Boolean, default: false },
    thresholds: {
      minTemp: { type: Number, default: 2.0 },
      maxTemp: { type: Number, default: 8.0 },
      maxHumidity: { type: Number, default: 85.0 },
      maxShockG: { type: Number, default: 2.5 },
      maxVibration: { type: Number, default: 1.2 },
      maxTiltDeg: { type: Number, default: 25.0 },
    },
    currentLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point',
      },
      coordinates: {
        type: [Number],
        default: [73.8567, 18.5204],
      },
    },
    motionStatus: {
      type: String,
      enum: ['STATIONARY', 'IN_MOTION', 'SHOCK_ALERT', 'TILT_ALERT', 'VIBRATION_ALERT'],
      default: 'STATIONARY',
    },
    lastMotionEvent: {
      motionType: { type: String, default: 'NONE' },
      magnitudeG: { type: Number, default: 1.0 },
      vibrationLevel: { type: Number, default: 0 },
      tiltAngleDeg: { type: Number, default: 0 },
      detected: { type: Boolean, default: false },
      timestamp: { type: Date },
    },
    lastTelemetryAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.models.Shipment || mongoose.model<IShipment>('Shipment', ShipmentSchema);
