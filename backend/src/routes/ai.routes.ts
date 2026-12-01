import { Router } from 'express';
import {
  analyzeSingleShipment,
  generateRecommendationOnDemand,
  getAIInsightsData,
  handlePredictRouteHazards,
  listRecommendations,
  triggerAlertFromRecommendation,
  updateRecommendationStatus,
} from '../controllers/ai.controller.js';

const router = Router();

// GET /api/v1/ai-insights or /api/v1/ai (Powers AIInsightsPage.tsx)
router.get('/', getAIInsightsData);

// GET /api/v1/ai/analyze/:shipmentId (Single shipment AI + motion risk analysis)
router.get('/analyze/:shipmentId', analyzeSingleShipment);

// POST /api/v1/ai/recommend (On-demand AI recommendation engine for any cargo/telemetry)
router.post('/recommend', generateRecommendationOnDemand);

// GET /api/v1/ai/recommendations (List stored AI recommendations)
router.get('/recommendations', listRecommendations);
router.get('/recommendations/:shipmentId', listRecommendations);

// PATCH /api/v1/ai/recommendations/:id/status (Acknowledge / start plan / resolve)
router.patch('/recommendations/:id/status', updateRecommendationStatus);

// POST /api/v1/ai/recommendations/:id/trigger-alert (Alert button -> creates Alert + SMS/WhatsApp/Email dispatch)
router.post('/recommendations/:id/trigger-alert', triggerAlertFromRecommendation);

// POST /api/v1/ai/trigger-alert (Trigger alert for latest recommendation of a shipment)
router.post('/trigger-alert', triggerAlertFromRecommendation);

// POST /api/v1/ai/predict-route-hazards (Used by DriverMapDashboard.tsx)
router.post('/predict-route-hazards', handlePredictRouteHazards);

export default router;
