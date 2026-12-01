import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  DoorOpen,
  Flame,
  Gauge,
  RefreshCw,
  Send,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Thermometer,
  Vibrate,
  Zap,
} from "lucide-react";
import { socket } from "@/services/socket";

const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

interface ShipmentOption {
  shipmentId: string;
  cargoType?: string;
  origin?: string;
  destination?: string;
  currentTemp?: number;
  status?: string;
}

interface RecommendationItem {
  _id: string;
  shipmentId: string;
  cargoType: string;
  triggerType: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  riskScore: number;
  spoilageRiskPct: number;
  confidence: number;
  modelSource: string;
  headline: string;
  recommendationMessage: string;
  reasoning: string;
  tempDrift: string;
  humidityStatus: string;
  motionStatus: string;
  status: "ACTIVE" | "ACKNOWLEDGED" | "IN_PROGRESS" | "RESOLVED";
  actionPlan?: Array<{
    step: number;
    title: string;
    description: string;
    urgency: string;
    status: string;
  }>;
  rootCauses?: Array<{
    factor: string;
    contributionPct: number;
    impact: string;
    trend: string;
    description: string;
  }>;
  predictiveRisk?: Array<{
    time: string;
    risk: number;
    level: string;
  }>;
  alertDispatch?: {
    readyForDispatch: boolean;
    formattedAlertText: string;
    dispatched: boolean;
    dispatchedAt?: string;
  };
  createdAt?: string;
}

interface MotionEventItem {
  _id: string;
  shipmentId: string;
  deviceId: string;
  temperature: number;
  humidity: number;
  healthIndex?: number;
  motion?: {
    detected: boolean;
    motionType: string;
    magnitudeG: number;
    vibrationLevel: number;
    tiltAngleDeg: number;
    doorOpen?: boolean;
    shockDetected?: boolean;
  };
  timestamp: string;
}

const DEFAULT_SHIPMENTS: ShipmentOption[] = [
  { shipmentId: "CG-10500", cargoType: "Milk", origin: "Anand", destination: "Ahmedabad" },
  { shipmentId: "CG-10490", cargoType: "Seafood", origin: "Mumbai", destination: "Pune" },
  { shipmentId: "CG-10458", cargoType: "Fruits", origin: "Indore", destination: "Bhopal" },
  { shipmentId: "CG-10431", cargoType: "Vegetables", origin: "Bhopal", destination: "Jaipur" },
];

function severityBadge(severity?: string) {
  const s = (severity || "").toUpperCase();
  if (s === "CRITICAL") return "bg-red-500/15 text-red-600 border-red-500/30";
  if (s === "HIGH") return "bg-orange-500/15 text-orange-600 border-orange-500/30";
  if (s === "MEDIUM") return "bg-amber-500/15 text-amber-600 border-amber-500/30";
  return "bg-emerald-500/15 text-emerald-600 border-emerald-500/30";
}

export function LiveAIConsole({
  onInsightsLoaded,
}: {
  onInsightsLoaded?: (insightsData: any) => void;
}) {
  const [shipments, setShipments] = useState<ShipmentOption[]>(DEFAULT_SHIPMENTS);
  const [selectedShipment, setSelectedShipment] = useState<string>("CG-10500");

  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [motionSummary, setMotionSummary] = useState<any>(null);
  const [motionEvents, setMotionEvents] = useState<MotionEventItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState<string | null>(null);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [dispatchResult, setDispatchResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Custom telemetry test inputs
  const [customTemp, setCustomTemp] = useState("11.8");
  const [customHumidity, setCustomHumidity] = useState("82");
  const [customCargo, setCustomCargo] = useState("Milk");
  const [customTilt, setCustomTilt] = useState("0");
  const [customShock, setCustomShock] = useState(false);
  const [customDoorOpen, setCustomDoorOpen] = useState(false);

  const fetchAllLive = useCallback(async () => {
    try {
      setErrorMsg(null);
      const [insightsRes, recsRes, motionRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/v1/ai-insights?shipmentId=${selectedShipment}`),
        fetch(`${API_BASE_URL}/api/v1/ai/recommendations/${selectedShipment}?limit=10`),
        fetch(`${API_BASE_URL}/api/v1/motion/${selectedShipment}?limit=12`),
      ]);

      const [insightsJson, recsJson, motionJson] = await Promise.all([
        insightsRes.json(),
        recsRes.json(),
        motionRes.json(),
      ]);

      if (insightsJson.success && insightsJson.data && onInsightsLoaded) {
        onInsightsLoaded(insightsJson.data);
      }
      if (recsJson.success && Array.isArray(recsJson.data)) {
        setRecommendations(recsJson.data);
      }
      if (motionJson.success && motionJson.data) {
        setMotionSummary(motionJson.data.summary);
        setMotionEvents(motionJson.data.events || []);
      }
    } catch (err: any) {
      setErrorMsg(
        `Could not reach backend at ${API_BASE_URL}. Make sure backend is running on this port.`
      );
      console.error("Live AI fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedShipment, onInsightsLoaded]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/v1/shipments`)
      .then((res) => res.json())
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.data;
        if (Array.isArray(list) && list.length > 0) {
          setShipments(list);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchAllLive();
  }, [fetchAllLive]);

  useEffect(() => {
    if (!socket.connected) {
      socket.connect();
    }
    const refresh = () => {
      fetchAllLive();
    };
    socket.on("ai_recommendation", refresh);
    socket.on("motion_event", refresh);
    socket.on("alert_triggered", refresh);
    socket.on("telemetry_update", refresh);

    return () => {
      socket.off("ai_recommendation", refresh);
      socket.off("motion_event", refresh);
      socket.off("alert_triggered", refresh);
      socket.off("telemetry_update", refresh);
    };
  }, [fetchAllLive]);

  const activeShipmentObj = shipments.find((s) => s.shipmentId === selectedShipment);

  const runScenario = async (scenario: string) => {
    setSimulating(scenario);
    setDispatchResult(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/telemetry/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario,
          shipmentId: selectedShipment,
          cargoType: activeShipmentObj?.cargoType || customCargo,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setErrorMsg(data.message || "Simulation failed");
      } else {
        await fetchAllLive();
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Network error during simulation");
    } finally {
      setSimulating(null);
    }
  };

  const runCustomIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimulating("custom");
    setDispatchResult(null);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/telemetry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shipmentId: selectedShipment,
          deviceId: "DEV-1004",
          cargoType: customCargo,
          temperature: Number(customTemp),
          humidity: Number(customHumidity),
          tiltAngleDeg: Number(customTilt),
          shock: customShock,
          doorOpen: customDoorOpen,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setErrorMsg(data.message || "Telemetry ingest failed");
      } else {
        await fetchAllLive();
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Network error");
    } finally {
      setSimulating(null);
    }
  };

  const handleTriggerAlert = async (rec: RecommendationItem) => {
    setDispatchingId(rec._id);
    setDispatchResult(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/ai/recommendations/${rec._id}/trigger-alert`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channels: ["IN_APP", "SMS", "WHATSAPP", "EMAIL"],
            triggeredBy: "Web Dashboard Operator",
          }),
        }
      );
      const json = await res.json();
      if (json.success) {
        setDispatchResult(
          `Alert dispatched for ${rec.shipmentId} across IN_APP, SMS, WHATSAPP, EMAIL: "${json.data?.formattedAlertText || rec.recommendationMessage}"`
        );
        await fetchAllLive();
      } else {
        setErrorMsg(json.message || "Failed to dispatch alert");
      }
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setDispatchingId(null);
    }
  };

  const handleUpdateRecStatus = async (id: string, status: "ACKNOWLEDGED" | "RESOLVED") => {
    try {
      await fetch(`${API_BASE_URL}/api/v1/ai/recommendations/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, acknowledgedBy: "Operator" }),
      });
      await fetchAllLive();
    } catch (err) {
      console.error(err);
    }
  };

  const latestRec = recommendations[0] || null;
  const latestMotion = motionEvents[0]?.motion;

  return (
    <section className="border-b border-border bg-muted/20">
      <div className="mx-auto max-w-7xl px-6 py-12 lg:px-8">
        {/* Top Bar: Shipment Selector + Refresh */}
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <Sparkles className="h-3.5 w-3.5" />
              Live Backend Prevention & Motion Console
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
              Live AI Recommendations & Motion Sensor Feed
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Connected to <code className="rounded bg-muted px-1.5 py-0.5">{API_BASE_URL}</code> · Trigger dummy anomalies or watch live IoT sensor events in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedShipment}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedShipment(nextId);
                const found = shipments.find((s) => s.shipmentId === nextId);
                if (found?.cargoType) setCustomCargo(found.cargoType);
              }}
              className="rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-sm"
            >
              {shipments.map((s) => (
                <option key={s.shipmentId} value={s.shipmentId}>
                  {s.shipmentId} · {s.cargoType || "Cargo"} ({s.origin || "Origin"} → {s.destination || "Dest"})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={fetchAllLive}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mb-6 rounded-2xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-600">
            <strong>Backend Notice:</strong> {errorMsg}
          </div>
        )}

        {dispatchResult && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-4 text-sm text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-semibold">Alert Triggered & Formatted for Automation</p>
              <p className="mt-1 opacity-90">{dispatchResult}</p>
            </div>
          </div>
        )}

        {/* Quick Dummy Data & Motion Sensor Simulator */}
        <div className="mb-8 rounded-3xl border border-border bg-card p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-foreground">
                Test With Dummy Sensor & Motion Scenarios
              </h3>
              <p className="text-xs text-muted-foreground">
                Click any button to send a real telemetry/motion packet to the backend, trigger alerts, and generate an AI recommendation immediately.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("milk_overheat")}
              className="inline-flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-500/20 disabled:opacity-50"
            >
              <Flame className="h-4 w-4" />
              {simulating === "milk_overheat" ? "Running..." : "Milk Overheat (12.4°C)"}
            </button>

            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("milk_freeze")}
              className="inline-flex items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/10 px-3.5 py-2 text-xs font-semibold text-blue-600 hover:bg-blue-500/20 disabled:opacity-50"
            >
              <Snowflake className="h-4 w-4" />
              {simulating === "milk_freeze" ? "Running..." : "Freeze Risk (-1.8°C)"}
            </button>

            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("shock_impact")}
              className="inline-flex items-center gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 px-3.5 py-2 text-xs font-semibold text-orange-600 hover:bg-orange-500/20 disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              {simulating === "shock_impact" ? "Running..." : "Shock Impact (LIS3DH)"}
            </button>

            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("door_open")}
              className="inline-flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-600 hover:bg-amber-500/20 disabled:opacity-50"
            >
              <DoorOpen className="h-4 w-4" />
              {simulating === "door_open" ? "Running..." : "Door Open + Motion"}
            </button>

            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("tilt_anomaly")}
              className="inline-flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3.5 py-2 text-xs font-semibold text-violet-600 hover:bg-violet-500/20 disabled:opacity-50"
            >
              <Vibrate className="h-4 w-4" />
              {simulating === "tilt_anomaly" ? "Running..." : "Tilt Anomaly (38°)"}
            </button>

            <button
              type="button"
              disabled={simulating !== null}
              onClick={() => runScenario("healthy")}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/20 disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4" />
              {simulating === "healthy" ? "Running..." : "Restore Healthy (3.8°C)"}
            </button>
          </div>

          {/* Custom Sensor Packet Form */}
          <form
            onSubmit={runCustomIngest}
            className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 sm:grid-cols-6"
          >
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                Cargo Type
              </label>
              <select
                value={customCargo}
                onChange={(e) => setCustomCargo(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              >
                <option value="Milk">Milk (1–6°C)</option>
                <option value="Seafood">Seafood (0–4°C)</option>
                <option value="Ice Cream">Ice Cream (-22 to -12°C)</option>
                <option value="Fruits">Fruits (2–10°C)</option>
                <option value="Vegetables">Vegetables (4–8°C)</option>
                <option value="Pharmaceuticals">Pharmaceuticals (2–8°C)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                Temp (°C)
              </label>
              <input
                type="number"
                step="0.1"
                value={customTemp}
                onChange={(e) => setCustomTemp(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                Humidity (%)
              </label>
              <input
                type="number"
                value={customHumidity}
                onChange={(e) => setCustomHumidity(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                Tilt Angle (°)
              </label>
              <input
                type="number"
                value={customTilt}
                onChange={(e) => setCustomTilt(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5 pb-1">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={customShock}
                  onChange={(e) => setCustomShock(e.target.checked)}
                />
                Shock (3g+)
              </label>
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={customDoorOpen}
                  onChange={(e) => setCustomDoorOpen(e.target.checked)}
                />
                Door Open
              </label>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={simulating !== null}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-xs font-semibold text-background hover:opacity-90 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Send Reading
              </button>
            </div>
          </form>
        </div>

        {/* Main Live Grid: Left = Latest AI Recommendations + Trigger Alert, Right = Motion Sensor Telemetry */}
        <div className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
          {/* AI Recommendations Feed */}
          <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  AI Prevention Recommendations ({recommendations.length})
                </h3>
                <p className="text-xs text-muted-foreground">
                  Auto-generated whenever temperature, humidity, or motion sensors breach thresholds.
                </p>
              </div>
              {latestRec && (
                <span
                  className={`rounded-full border px-3 py-1 text-xs font-bold uppercase ${severityBadge(latestRec.severity)}`}
                >
                  {latestRec.severity} · {latestRec.riskScore}/100
                </span>
              )}
            </div>

            {recommendations.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-border bg-background p-8 text-center">
                <Sparkles className="mx-auto h-8 w-8 text-emerald-500" />
                <p className="mt-3 font-semibold text-foreground">
                  No AI recommendations generated for {selectedShipment} yet
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Click one of the dummy scenarios above (e.g. &quot;Milk Overheat&quot; or &quot;Shock Impact&quot;) to see live recommendations appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {recommendations.slice(0, 4).map((rec) => (
                  <div
                    key={rec._id}
                    className="rounded-2xl border border-border bg-background p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="mb-1.5 flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${severityBadge(rec.severity)}`}
                          >
                            {rec.severity}
                          </span>
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {rec.triggerType}
                          </span>
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {rec.cargoType}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            Status: <strong>{rec.status}</strong>
                          </span>
                        </div>
                        <h4 className="text-base font-bold text-foreground">
                          {rec.headline}
                        </h4>
                      </div>

                      <div className="text-right">
                        <p className="text-xs text-muted-foreground">Spoilage Risk</p>
                        <p className="text-lg font-bold text-foreground">
                          {rec.spoilageRiskPct}%
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-sm leading-relaxed text-foreground">
                      <strong>AI Recommendation:</strong> {rec.recommendationMessage}
                    </p>

                    <p className="mt-2 text-xs text-muted-foreground">
                      {rec.reasoning} · Temp Drift: {rec.tempDrift} · Motion: {rec.motionStatus} · Confidence: {rec.confidence}% ({rec.modelSource})
                    </p>

                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={dispatchingId === rec._id}
                        onClick={() => handleTriggerAlert(rec)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        <BellRing className="h-3.5 w-3.5" />
                        {dispatchingId === rec._id
                          ? "Triggering..."
                          : rec.alertDispatch?.dispatched
                            ? "Re-Trigger Alert (SMS/WhatsApp/Email)"
                            : "Trigger Alert (SMS/WhatsApp/Email)"}
                      </button>

                      {rec.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => handleUpdateRecStatus(rec._id, "ACKNOWLEDGED")}
                          className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                        >
                          Acknowledge
                        </button>
                      )}

                      {rec.status !== "RESOLVED" && (
                        <button
                          type="button"
                          onClick={() => handleUpdateRecStatus(rec._id, "RESOLVED")}
                          className="rounded-xl border border-border px-3 py-2 text-xs font-semibold text-emerald-600 hover:bg-emerald-500/10"
                        >
                          Mark Resolved
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Motion Sensor Live Panel */}
          <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-foreground">
                  Motion Sensor (LIS3DH)
                </h3>
                <p className="text-xs text-muted-foreground">
                  Shock, vibration, tilt & door monitor
                </p>
              </div>
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-500">
                <Activity className="h-5 w-5" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-[11px] text-muted-foreground">Latest State</p>
                <p className="mt-1 text-sm font-bold text-foreground">
                  {latestMotion?.motionType || "NONE"}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-[11px] text-muted-foreground">Peak G-Force</p>
                <p className="mt-1 flex items-center gap-1 text-sm font-bold text-foreground">
                  <Gauge className="h-4 w-4 text-violet-500" />
                  {motionSummary?.peakMagnitudeG ?? 1.0}g
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-[11px] text-muted-foreground">Shock Events</p>
                <p className="mt-1 flex items-center gap-1 text-sm font-bold text-red-500">
                  <ShieldAlert className="h-4 w-4" />
                  {motionSummary?.shockEvents ?? 0}
                </p>
              </div>
              <div className="rounded-2xl border border-border bg-background p-3.5">
                <p className="text-[11px] text-muted-foreground">Tilt / Door</p>
                <p className="mt-1 flex items-center gap-1 text-sm font-bold text-amber-600">
                  <AlertTriangle className="h-4 w-4" />
                  {(motionSummary?.tiltEvents ?? 0) + (motionSummary?.doorOpenEvents ?? 0)}
                </p>
              </div>
            </div>

            <div className="mt-5">
              <p className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent Sensor Readings ({motionEvents.length})
              </p>

              {motionEvents.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No telemetry events logged yet for {selectedShipment}.
                </p>
              ) : (
                <div className="max-h-[340px] space-y-2 overflow-y-auto pr-1">
                  {motionEvents.slice(0, 8).map((ev) => (
                    <div
                      key={ev._id}
                      className="flex items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-foreground">
                          {ev.motion?.motionType || "NONE"} · {ev.motion?.magnitudeG ?? 1}g
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          <Thermometer className="mr-1 inline h-3 w-3" />
                          {ev.temperature}°C · Vib {ev.motion?.vibrationLevel ?? 0}g · Tilt{" "}
                          {ev.motion?.tiltAngleDeg ?? 0}°
                        </p>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(ev.timestamp).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                          second: "2-digit",
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
