import { Router } from 'express';
import { getMotionOverview, ingestMotionEvent } from '../controllers/motion.controller.js';

const router = Router();

// POST /api/v1/motion/event - Ingest LIS3DH / MPU6050 / Door motion telemetry
router.post('/event', ingestMotionEvent);

// GET /api/v1/motion - Fleet motion sensor summary & history
router.get('/', getMotionOverview);

// GET /api/v1/motion/:shipmentId - Single shipment motion sensor summary & history
router.get('/:shipmentId', getMotionOverview);

export default router;
