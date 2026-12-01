import { Schema, model, Document } from "mongoose";

export type MotionType =
  | "NONE"
  | "TRANSIT_MOTION"
  | "VIBRATION"
  | "SHOCK"
  | "TILT"
  | "FREE_FALL"
  | "DOOR_OPEN";

export interface IMotionTelemetry {
  detected: boolean;
  motionType: MotionType;
  acceleration: {
    x: number;
    y: number;
    z: number;
  };
  magnitudeG: number;
  vibrationLevel: number;
  tiltAngleDeg: number;
  doorOpen?: boolean;
  shockDetected?: boolean;
}

export interface ITelemetry extends Document {
  deviceId: string;
  shipmentId: string;
  temperature: number;
  humidity: number;
  healthIndex?: number;
  motion?: IMotionTelemetry;

  location?: {
    type: "Point";
    coordinates: [number, number];
  };

  timestamp: Date;
}

const MotionSchema = new Schema<IMotionTelemetry>(
  {
    detected: { type: Boolean, default: false },
    motionType: {
      type: String,
      enum: [
        "NONE",
        "TRANSIT_MOTION",
        "VIBRATION",
        "SHOCK",
        "TILT",
        "FREE_FALL",
        "DOOR_OPEN",
      ],
      default: "NONE",
    },
    acceleration: {
      x: { type: Number, default: 0 },
      y: { type: Number, default: 0 },
      z: { type: Number, default: 1.0 },
    },
    magnitudeG: { type: Number, default: 1.0 },
    vibrationLevel: { type: Number, default: 0 },
    tiltAngleDeg: { type: Number, default: 0 },
    doorOpen: { type: Boolean, default: false },
    shockDetected: { type: Boolean, default: false },
  },
  { _id: false }
);

const TelemetrySchema = new Schema<ITelemetry>(
  {
    deviceId: {
      type: String,
      required: true,
      index: true,
    },

    shipmentId: {
      type: String,
      required: true,
      index: true,
    },

    temperature: {
      type: Number,
      required: true,
    },

    humidity: {
      type: Number,
      required: true,
    },

    healthIndex: {
      type: Number,
      default: 100,
    },

    motion: {
      type: MotionSchema,
      default: () => ({
        detected: false,
        motionType: "NONE",
        acceleration: { x: 0, y: 0, z: 1.0 },
        magnitudeG: 1.0,
        vibrationLevel: 0,
        tiltAngleDeg: 0,
        doorOpen: false,
        shockDetected: false,
      }),
    },

    location: {
      type: {
        type: String,
        enum: ["Point"],
        default: "Point",
      },
      coordinates: {
        type: [Number],
      },
    },

    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

TelemetrySchema.index({ shipmentId: 1, timestamp: -1 });
TelemetrySchema.index({ "motion.detected": 1, timestamp: -1 });

export const Telemetry = model<ITelemetry>("Telemetry", TelemetrySchema);
