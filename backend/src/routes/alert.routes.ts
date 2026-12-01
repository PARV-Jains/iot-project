import { Router, Request, Response } from 'express';
import { Alert } from '../models/Alert.js';
import { dispatchRecommendationAlert } from '../services/ai.service.js';

const router = Router();

// GET /api/v1/alerts - Fetch alerts (defaults to ACTIVE, supports ?status=ALL&shipmentId=...)
router.get('/', async (req: Request, res: Response): Promise<void> => {
  try {
    const status = (req.query.status as string) || 'ACTIVE';
    const shipmentId = req.query.shipmentId as string | undefined;

    const query: Record<string, any> = {};
    if (status.toUpperCase() !== 'ALL') {
      query.status = status.toUpperCase();
    }
    if (shipmentId && shipmentId !== 'ALL') {
      query.shipmentId = shipmentId;
    }

    const alerts = await Alert.find(query).sort({ timestamp: -1 });
    res.status(200).json({ success: true, count: alerts.length, data: alerts });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// POST /api/v1/alerts/dispatch - Alert button endpoint (creates/broadcasts alert + formats SMS/WhatsApp/Email)
router.post('/dispatch', async (req: Request, res: Response): Promise<void> => {
  try {
    const { recommendationId, shipmentId, channels, recipient, customMessage, triggeredBy } =
      req.body || {};
    const result = await dispatchRecommendationAlert({
      recommendationId,
      shipmentId,
      channels,
      recipient,
      customMessage,
      triggeredBy,
    });
    res.status(201).json({ success: true, data: result });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// PATCH /api/v1/alerts/:id/resolve - Resolve an alert
router.patch('/:id/resolve', async (req: Request, res: Response): Promise<void> => {
  try {
    const alert = await Alert.findByIdAndUpdate(
      req.params.id,
      { status: 'RESOLVED', resolvedAt: new Date(), resolvedBy: req.body?.resolvedBy || 'Operator' },
      { new: true }
    );
    res.status(200).json({ success: true, data: alert });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
