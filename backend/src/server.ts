import dotenv from 'dotenv';
import path from 'path';

// Load backend/.env first, then fallback to project root .env
dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

import express, { Request, Response } from 'express';
import http from 'http';
import cors from 'cors';

import { connectDB } from './config/db.js';
import { socketService } from './services/socket.service.js';
import Shipment from './models/Shipment.js';

// Route imports
import telemetryRoutes from './routes/telemetry.routes.js';
import authRoutes from './routes/auth.routes.js';
import mapRoutes from './routes/map.routes.js';
import alertRoutes from './routes/alert.routes.js';
import shipmentRoutes from './routes/shipment.routes.js';
import aiRoutes from './routes/ai.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import motionRoutes from './routes/motion.routes.js';

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 5000;

/* =========================================
   MIDDLEWARE
========================================= */

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(express.json());

/* =========================================
   SOCKET.IO INITIALIZATION
========================================= */

socketService.init(server);

/* =========================================
   ROUTES
========================================= */

app.use('/api/v1/shipments', shipmentRoutes);
app.use('/api/v1/telemetry', telemetryRoutes);
app.use('/api/v1/motion', motionRoutes);
app.use('/api/v1/ai', aiRoutes);
app.use('/api/v1/ai-insights', aiRoutes);
app.use('/api/v1/recommendations', aiRoutes);
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/map', mapRoutes);
app.use('/api/v1/alerts', alertRoutes);
app.use('/api/v1/analytics', analyticsRoutes);

/* =========================================
   HEALTH CHECK
========================================= */

app.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    status: 'OK',
    system: 'ChillChain API',
    socket: 'enabled',
    features: ['telemetry', 'motion-sensor', 'ai-recommendation-engine', 'alerts'],
  });
});

/* =========================================
   DEFAULT SHIPMENT DATA
========================================= */

const defaultShipments = [
  {
    shipmentId: 'CG-10490',
    sensorDeviceId: 'DEV-1001',
    cargoType: 'Seafood',
    origin: 'Mumbai',
    destination: 'Pune',
    routeProgress: 55,
    currentTemp: 14.6,
    currentHumidity: 84,
    healthIndex: 41,
    eta: new Date(Date.now() + 75 * 60 * 1000),
    status: 'CRITICAL',
    aiRiskLevel: 'HIGH',
    aiRecommendation: 'Inspect refrigeration system and prioritize delivery.',
    isDelayed: false,
    thresholds: {
      minTemp: 2.0,
      maxTemp: 8.0,
      maxHumidity: 85.0,
      maxShockG: 2.0,
      maxVibration: 0.9,
      maxTiltDeg: 20.0,
    },
    currentLocation: {
      type: 'Point',
      coordinates: [72.8777, 19.076],
    },
    motionStatus: 'STATIONARY',
  },
  {
    shipmentId: 'CG-10458',
    sensorDeviceId: 'DEV-1002',
    cargoType: 'Fruits',
    origin: 'Indore',
    destination: 'Bhopal',
    routeProgress: 64,
    currentTemp: 6.9,
    currentHumidity: 72,
    healthIndex: 92,
    eta: new Date(Date.now() + 160 * 60 * 1000),
    status: 'HEALTHY',
    aiRiskLevel: 'LOW',
    aiRecommendation: 'Conditions are within the optimal range. No action required.',
    isDelayed: false,
    thresholds: {
      minTemp: 2.0,
      maxTemp: 10.0,
      maxHumidity: 80.0,
      maxShockG: 1.8,
      maxVibration: 0.85,
      maxTiltDeg: 18.0,
    },
    currentLocation: {
      type: 'Point',
      coordinates: [75.8577, 22.7196],
    },
    motionStatus: 'IN_MOTION',
  },
  {
    shipmentId: 'CG-10431',
    sensorDeviceId: 'DEV-1003',
    cargoType: 'Vegetables',
    origin: 'Bhopal',
    destination: 'Jaipur',
    routeProgress: 38,
    currentTemp: 9.2,
    currentHumidity: 68,
    healthIndex: 68,
    eta: new Date(Date.now() + 185 * 60 * 1000),
    status: 'AT_RISK',
    aiRiskLevel: 'MEDIUM',
    aiRecommendation: 'Monitor ambient temperature closely.',
    isDelayed: false,
    thresholds: {
      minTemp: 4.0,
      maxTemp: 8.0,
      maxHumidity: 75.0,
      maxShockG: 2.0,
      maxVibration: 0.9,
      maxTiltDeg: 20.0,
    },
    currentLocation: {
      type: 'Point',
      coordinates: [77.4126, 23.2599],
    },
    motionStatus: 'STATIONARY',
  },
  {
    shipmentId: 'CG-10500',
    sensorDeviceId: 'DEV-1004',
    cargoType: 'Milk',
    origin: 'Anand',
    destination: 'Ahmedabad',
    routeProgress: 42,
    currentTemp: 4.2,
    currentHumidity: 70,
    healthIndex: 96,
    eta: new Date(Date.now() + 95 * 60 * 1000),
    status: 'HEALTHY',
    aiRiskLevel: 'LOW',
    aiRecommendation: 'Milk cold-chain conditions are optimal (1.0°C - 6.0°C).',
    isDelayed: false,
    thresholds: {
      minTemp: 1.0,
      maxTemp: 6.0,
      maxHumidity: 85.0,
      maxShockG: 2.2,
      maxVibration: 1.0,
      maxTiltDeg: 20.0,
    },
    currentLocation: {
      type: 'Point',
      coordinates: [72.9289, 22.5645],
    },
    motionStatus: 'IN_MOTION',
  },
];

/* =========================================
   DATABASE SEED
========================================= */

const seedIfEmpty = async () => {
  try {
    const count = await Shipment.countDocuments();

    if (count === 0) {
      await Shipment.insertMany(defaultShipments);
      console.log('MongoDB was empty. Initial shipment data seeded successfully.');
    } else {
      console.log(`MongoDB already contains ${count} shipment(s).`);
    }
  } catch (error) {
    console.error('[Database Seed Error]:', error);
  }
};

/* =========================================
   START SERVER
========================================= */

const startServer = async () => {
  try {
    await connectDB();
    await seedIfEmpty();

    server.listen(PORT, () => {
      console.log('=================================');
      console.log('ChillChain Backend Started');
      console.log(`Server: http://localhost:${PORT}`);
      console.log(`Health: http://localhost:${PORT}/health`);
      console.log('Socket.IO: Enabled');
      console.log('=================================');
    });
  } catch (error) {
    console.error('[Server Startup Failed]:', error);
    process.exit(1);
  }
};

startServer();
