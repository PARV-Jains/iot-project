import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { socket } from "@/services/socket";

const API_BASE_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

interface AlertRecord {
  _id: string;
  shipmentId: string;
  deviceId: string;
  alertType: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  message: string;
  aiRecommendation?: string;
  readingValue: number;
  thresholdLimit: number;
  status: "ACTIVE" | "RESOLVED";
  dispatched?: boolean;
  dispatchedChannels?: string[];
  timestamp: string;
}

export function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [filterStatus, setFilterStatus] = useState<"ALL" | "ACTIVE" | "RESOLVED">("ALL");
  const [loading, setLoading] = useState(true);
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);

  const fetchAlerts = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/alerts?status=${filterStatus}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setAlerts(json.data);
      }
    } catch (err) {
      console.error("Failed to load alerts:", err);
    } finally {
      setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    setLoading(true);
    fetchAlerts();
  }, [fetchAlerts]);

  useEffect(() => {
    if (!socket.connected) socket.connect();
    const onAlert = () => fetchAlerts();
    socket.on("alert_triggered", onAlert);
    return () => {
      socket.off("alert_triggered", onAlert);
    };
  }, [fetchAlerts]);

  const handleResolve = async (id: string) => {
    try {
      await fetch(`${API_BASE_URL}/api/v1/alerts/${id}/resolve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolvedBy: "Web Operator" }),
      });
      await fetchAlerts();
    } catch (err) {
      console.error(err);
    }
  };

  const handleDispatch = async (alertItem: AlertRecord) => {
    setDispatchMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/alerts/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shipmentId: alertItem.shipmentId,
          channels: ["IN_APP", "SMS", "WHATSAPP", "EMAIL"],
          customMessage: alertItem.aiRecommendation
            ? `${alertItem.message} | AI Action: ${alertItem.aiRecommendation}`
            : alertItem.message,
          triggeredBy: "Alerts Page Operator",
        }),
      });
      const json = await res.json();
      if (json.success) {
        setDispatchMsg(
          `Alert broadcast for ${alertItem.shipmentId}: "${json.data?.formattedAlertText}"`
        );
        await fetchAlerts();
      }
    } catch (err) {
      console.error(err);
    }
  };

  const activeCount = alerts.filter((a) => a.status === "ACTIVE").length;
  const criticalCount = alerts.filter(
    (a) => a.status === "ACTIVE" && a.severity === "CRITICAL"
  ).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Cold-Chain & Motion Alert Center
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Live temperature, humidity, shock, tilt, and door-open alerts with AI prevention recommendations.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(["ALL", "ACTIVE", "RESOLVED"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                filterStatus === status
                  ? "bg-foreground text-background"
                  : "border border-border bg-card text-foreground hover:bg-muted"
              }`}
            >
              {status}
            </button>
          ))}
          <button
            type="button"
            onClick={fetchAlerts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {dispatchMsg && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-700 dark:text-emerald-300">
          {dispatchMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Total Listed</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{alerts.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Active Alerts</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-amber-600">{activeCount}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">Critical Active</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold text-red-600">{criticalCount}</p>
          </CardContent>
        </Card>
      </div>

      {alerts.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
            <p className="mt-3 font-semibold text-foreground">No alerts in this view</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Trigger a dummy scenario on the AI Insights page to generate live thermal or motion alerts.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const isCritical = alert.severity === "CRITICAL";
            return (
              <Card
                key={alert._id}
                className={
                  alert.status === "RESOLVED"
                    ? "opacity-70"
                    : isCritical
                      ? "border-red-500/40"
                      : "border-amber-500/40"
                }
              >
                <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {isCritical ? (
                        <ShieldAlert className="h-4 w-4 text-red-500" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-500" />
                      )}
                      <span className="text-sm font-bold text-foreground">
                        {alert.alertType}
                      </span>
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold">
                        {alert.shipmentId} · {alert.deviceId}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          alert.status === "RESOLVED"
                            ? "bg-emerald-500/15 text-emerald-600"
                            : isCritical
                              ? "bg-red-500/15 text-red-600"
                              : "bg-amber-500/15 text-amber-600"
                        }`}
                      >
                        {alert.severity} · {alert.status}
                      </span>
                    </div>

                    <p className="text-sm text-foreground">{alert.message}</p>

                    {alert.aiRecommendation && (
                      <p className="flex items-start gap-1.5 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>AI Prevention:</strong> {alert.aiRecommendation}
                        </span>
                      </p>
                    )}

                    <p className="text-[11px] text-muted-foreground">
                      Reading: {alert.readingValue} (Limit: {alert.thresholdLimit}) ·{" "}
                      {new Date(alert.timestamp).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleDispatch(alert)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      Trigger Alert
                    </button>
                    {alert.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => handleResolve(alert._id)}
                        className="rounded-xl border border-border px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
