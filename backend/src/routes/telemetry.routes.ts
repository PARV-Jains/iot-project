import { Router, Request, Response } from 'express';
import { Telemetry } from '../models/Telemetry.js';
import {
  ingestTelemetry,
  simulateDummyTelemetry,
} from '../controllers/telemetry.controller.js';

const router = Router();

// Support both routes for telemetry ingestion (including motion sensor data)
router.post('/', ingestTelemetry);
router.post('/ingest', ingestTelemetry);

// Dummy data simulation endpoint for testing anomalies, motion, and AI recommendations
router.post('/simulate', simulateDummyTelemetry);

// GET historical temperature & motion trajectory for Analytics graph
router.get('/history/:shipmentId', async (req: Request, res: Response): Promise<void> => {
  try {
    const { shipmentId } = req.params;

    const records = await Telemetry.find({ shipmentId })
      .sort({ timestamp: -1 })
      .limit(30);

    const chronological = records.reverse();

    const formattedData = chronological.map((t) => ({
      time: new Date(t.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      temperature: t.temperature,
      humidity: t.humidity,
      healthIndex: t.healthIndex,
      motion: t.motion,
    }));

    res.status(200).json({ success: true, data: formattedData });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
