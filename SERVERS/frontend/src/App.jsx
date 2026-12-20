import { Compartments } from "./Compartments";
import { useEffect, useState, useRef } from "react";
import {
  Trash2,
  Wifi,
  WifiOff,
  Gauge,
  Activity,
  Database,
  AlertTriangle,
  Clock3,
  RefreshCw,
  X,
  LoaderCircle,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";
const API = (
  import.meta.env.VITE_API_BASE_URL ||
  "https://smartwastebinmanagebackend.onrender.com"
).replace(/\/$/, "");
const ML = (import.meta.env.VITE_ML_API_BASE_URL || "/ml").replace(/\/$/, "");
const BIN = "BIN-01";
const defaults = {
  alertThreshold: 90,
  predictionHorizonMinutes: 5,
  autoTrainIntervalMinutes: 60,
};
async function request(url, options = {}) {
  const r = await fetch(url, {
    cache: "no-store",
    ...options,
    signal: options.signal || AbortSignal.timeout(45000),
  });
  const b = await r.json();
  if (!r.ok || b.success === false)
    throw Error(
      typeof b.detail === "string" ? b.detail : b.message || `HTTP ${r.status}`,
    );
  return b;
}
const fmt = (v, d = 2) => (v == null ? "—" : Number(v).toFixed(d));
const date = (v) => (v ? new Date(v).toLocaleString() : "—");
function usePoll(fn, ms, deps) {
  useEffect(() => {
    let active = true,
      busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        await fn(() => active);
      } finally {
        busy = false;
      }
    };
    tick();
    const id = setInterval(tick, ms);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, deps);
}
function ReadingStatus({ fill, threshold }) {
  const v = Number(fill),
    t = Number(threshold);
  const [label, style] =
    fill == null || !Number.isFinite(v)
      ? ["Unknown", ""]
      : v === 100
        ? ["Full", "critical"]
        : v >= t
          ? ["Critical", "critical"]
          : v >= 75
            ? ["Almost Full", "warning"]
            : v >= 50
              ? ["Moderate", "moderate"]
              : ["Normal", "good"];
  return <span className={"table-badge " + style}>{label}</span>;
}
function CardLoading({ text }) {
  return (
    <span className="card-loading" role="status">
      <LoaderCircle size={18} className="refresh-spin" aria-hidden="true" />
      {text}
    </span>
  );
}
function Metric({ label, value, note }) {
  return (
    <div className="ml-metric">
      <span className="label">{label}</span>
      <strong>{value}</strong>
      {note && <small>{note}</small>}
    </div>
  );
}
export default function App() {
  const [side, setSide] = useState("dry"),
    [history, setHistory] = useState("all");
  const [series, setSeries] = useState({ dry: [], wet: [] });
  const recent = series[side];
  const [rows, setRows] = useState([]),
    [page, setPage] = useState(1),
    [pages, setPages] = useState(0),
    [total, setTotal] = useState(0),
    [online, setOnline] = useState(null),
    [db, setDb] = useState(""),
    [error, setError] = useState(""),
    [tableError, setTableError] = useState(""),
    [updated, setUpdated] = useState(null);
  const [settings, setSettings] = useState(defaults),
    [draft, setDraft] = useState(defaults),
    [settingsError, setSettingsError] = useState(""),
    [saving, setSaving] = useState(false),
    [saved, setSaved] = useState(""),
    [settingsReady, setSettingsReady] = useState(false);
  const [pred, setPred] = useState(null),
    [info, setInfo] = useState(null),
    [mlError, setMlError] = useState(""),
    [mlBusy, setMlBusy] = useState(true),
    [custom, setCustom] = useState(""),
    [customPred, setCustomPred] = useState(null),
    [customError, setCustomError] = useState(""),
    [customBusy, setCustomBusy] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(""), 3000);
    return () => clearTimeout(id);
  }, [saved]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [action, setAction] = useState("");
  const [initialLoading, setInitialLoading] = useState(true);
  const lock = useRef(false);
  const busy = initialLoading || Boolean(action);
  async function runAction(name, fn) {
    if (lock.current) return;
    lock.current = true;
    setAction(name);
    try {
      await fn();
    } finally {
      lock.current = false;
      setAction("");
    }
  }
  const enabled = settingsReady && settings.systemEnabled !== false;
  const query = `binId=${encodeURIComponent(BIN)}&sort=desc`;
  const filter = history === "all" ? "" : "&type=" + history;
  const backendReady = useRef(false);
  const startupDeadline = useRef(0);
  const backendBusy = useRef(false);
  async function syncBackend(
    live = () => true,
    target = page,
    timeout = 10000,
  ) {
    if (backendBusy.current) return false;
    backendBusy.current = true;
    const signal = AbortSignal.timeout(timeout);
    try {
      const [h, d, w, t, c] = await Promise.all([
        request(API + "/health", { signal }),
        ...["dry", "wet"].map((type) =>
          request(API + `/api/readings?${query}&type=${type}&page=1&limit=50`, {
            signal,
          }),
        ),
        request(
          API + `/api/readings?${query}${filter}&page=${target}&limit=10`,
          { signal },
        ),
        request(API + "/api/settings", { signal }),
      ]);
      if (!live()) return false;
      backendReady.current = true;
      setOnline(true);
      setDb(h.database);
      setSeries({
        dry: d.data.filter((x) => x.type === "dry"),
        wet: w.data.filter((x) => x.type === "wet"),
      });
      setTotal(t.pagination.total);
      setUpdated(new Date());
      setRows(t.data);
      setPages(t.pagination.totalPages);
      setSettings(c.data);
      if (!settingsReady) setDraft(c.data);
      setSettingsReady(true);
      setError("");
      setTableError("");
      setSettingsError("");
      setInitialLoading(false);
      return true;
    } catch (e) {
      if (
        live() &&
        (backendReady.current || Date.now() >= startupDeadline.current)
      ) {
        setOnline(false);
        setError("Connection unavailable. Retrying automatically");
        setInitialLoading(false);
      }
      return false;
    } finally {
      backendBusy.current = false;
    }
  }
  useEffect(() => {
    if (!startupDeadline.current) startupDeadline.current = Date.now() + 90000;
    const timer = setTimeout(
      () => {
        if (!backendReady.current) {
          setOnline(false);
          setError("Connection unavailable. Retrying automatically");
          setInitialLoading(false);
        }
      },
      Math.max(0, startupDeadline.current - Date.now()),
    );
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    let active = true,
      timer;
    async function tick() {
      if (!lock.current) {
        const remaining = startupDeadline.current - Date.now();
        await syncBackend(
          () => active && !lock.current,
          page,
          initialLoading ? Math.max(1, Math.min(10000, remaining)) : 10000,
        );
      }
      if (active) timer = setTimeout(tick, online === true ? 3000 : 10000);
    }
    tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [
    history,
    page,
    online,
    initialLoading,
    settingsReady,
    action,
    refreshKey,
  ]);
  usePoll(
    async (live) => {
      if (lock.current) return;
      if (online !== true) {
        setMlBusy(false);
        return;
      }
      if (!enabled) {
        setPred(null);
        setMlBusy(false);
        setMlError("");
        return;
      }
      if (live() && !lock.current) setMlBusy(true);
      try {
        const p = await request(ML + "/predict?type=" + side);
        if (p.type !== side)
          throw Error("Waiting for a compartment-aware ML service");
        if (p.binId !== BIN) throw Error("ML bin does not match dashboard bin");
        if (live() && !lock.current) {
          setPred(p);
          setMlError("");
        }
      } catch (e) {
        if (live() && !lock.current) {
          setPred(null);
          setMlError(
            "Forecast unavailable for " +
              side +
              " waste. Check the compartment ML service.",
          );
        }
      } finally {
        if (live() && !lock.current) setMlBusy(false);
      }
    },
    15000,
    [
      settings.predictionHorizonMinutes,
      enabled,
      online,
      refreshKey,
      action,
      side,
    ],
  );
  usePoll(
    async (live) => {
      if (lock.current || online !== true) return;
      try {
        const m = await request(ML + "/model-info?type=" + side);
        if (live() && !lock.current) setInfo(m.type === side ? m : null);
      } catch {
        if (live() && !lock.current) setInfo(null);
      }
    },
    15000,
    [online, refreshKey, action, side],
  );
  async function refresh() {
    await runAction("refresh", async () => {
      const ok = await syncBackend();
      if (ok) setRefreshKey((k) => k + 1);
    });
  }
  async function loadPage(target) {
    try {
      const r = await request(
        API + `/api/readings?${query}${filter}&page=${target}&limit=10`,
      );
      setRows(r.data);
      setPages(r.pagination.totalPages);
      setPage(target);
      setTableError("");
    } catch (e) {
      setTableError(e.message);
    }
  }
  const customRequest = useRef(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  function clearCustom(value = "") {
    customRequest.current?.abort();
    customRequest.current = null;
    setCustom(value);
    setCustomPred(null);
    setCustomError("");
    setCustomBusy(false);
  }
  useEffect(() => {
    if (!enabled) clearCustom();
    return () => customRequest.current?.abort();
  }, [enabled]);
  async function predictCustom(e) {
    e.preventDefault();
    const h = Number(custom);
    if (!enabled || !Number.isInteger(h) || h < 1 || h > 1440) return;
    customRequest.current?.abort();
    const controller = new AbortController();
    customRequest.current = controller;
    setCustomBusy(true);
    setCustomPred(null);
    setCustomError("");
    try {
      const p = await request(
        ML + `/predict?horizon_minutes=${h}&type=${side}`,
        {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(45000),
          ]),
        },
      );
      if (p.type !== side)
        throw Error("Waiting for a compartment-aware ML service");
      if (p.binId !== BIN) throw Error("ML bin does not match dashboard bin");
      if (!controller.signal.aborted) setCustomPred(p);
    } catch (e) {
      if (!controller.signal.aborted) setCustomError(e.message);
    } finally {
      if (!controller.signal.aborted) setCustomBusy(false);
    }
  }
  const training = info?.last_auto_train_status === "training";
  const awaitingPrediction = mlBusy || (!pred && training);
  const eta = pred?.estimated_full_time
    ? Date.parse(pred.estimated_full_time)
    : NaN;
  const seconds = Math.max(0, Math.ceil((eta - now) / 1000));
  const countdown = Number.isFinite(eta)
    ? `${Math.floor(seconds / 3600)} hr ${Math.floor((seconds % 3600) / 60)} min ${seconds % 60} sec`
    : "Unavailable";
  async function save(e) {
    e.preventDefault();
    setSaving(true);
    setSaved("");
    try {
      const body = Object.fromEntries(
        Object.keys(defaults).map((k) => [k, Number(draft[k])]),
      );
      const r = await request(API + "/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setSettings(r.data);
      setDraft(r.data);
      setSettingsReady(true);
      setSettingsError("");
      setSaved("Settings saved successfully");
    } catch (e) {
      setSettingsError(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function toggle() {
    setSaving(true);
    try {
      const r = await request(API + "/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemEnabled: !enabled }),
      });
      setSettings(r.data);
      setSettingsError("");
      setPred(null);
      setCustomPred(null);
    } catch (e) {
      setSettingsError(e.message);
    } finally {
      setSaving(false);
    }
  }
  function select(type) {
    if (type === side) return;
    clearCustom();
    setPred(null);
    setInfo(null);
    setMlError("");
    setSide(type);
  }
  const latest = recent[0],
    fill = latest?.fillLevel,
    alert = enabled && fill != null && fill >= settings.alertThreshold,
    chart = [...recent]
      .reverse()
      .map((r) => ({ ...r, time: new Date(r.createdAt).toLocaleTimeString() }));
  return (
    <>
      <div
        className={
          "shell" + (initialLoading ? " initial-pending" : " entrance-ready")
        }
        inert={busy ? "" : undefined}
        aria-busy={busy}
      >
        <header>
          <div className="brand">
            <div className="logo">
              <Trash2 />
            </div>
            <div>
              <b>EcoSense</b>
              <small>SMART WASTE MANAGEMENT</small>
            </div>
          </div>
          <div className="actions">
            <button
              className="system-toggle"
              role="switch"
              aria-checked={enabled}
              disabled={saving || !settingsReady || online !== true}
              onClick={() => runAction("toggle", toggle)}
              aria-label="System control"
            >
              <span>
                System {settingsReady ? (enabled ? "ON" : "OFF") : "Checking…"}
              </span>
              <span className="switch-track" aria-hidden="true">
                <span className="switch-thumb"></span>
              </span>
            </button>
            <button
              className="central-refresh"
              aria-label="Refresh dashboard"
              title="Refresh dashboard"
              onClick={refresh}
              disabled={busy}
            >
              <RefreshCw size={16} /> Refresh
            </button>
            <span
              className={
                "connection " +
                (online === null ? "checking" : online ? "online" : "offline")
              }
            >
              {online === null ? (
                <LoaderCircle size={16} />
              ) : online ? (
                <Wifi size={16} />
              ) : (
                <WifiOff size={16} />
              )}{" "}
              {online === null
                ? "Checking backend"
                : online
                  ? "Backend online"
                  : "Backend offline"}
            </span>
          </div>
        </header>
        <main>
          <section className="intro">
            <div>
              <p className="eyebrow">LIVE MONITORING / {BIN}</p>
              <h1>
                Smart Waste Bin <em>Dashboard</em>
              </h1>
              <p className="muted">
                Select a compartment to see its trend and forecast.
              </p>
            </div>
            <div className="intro-controls">
              <span className="updated">
                <Clock3 size={14} /> Updated{" "}
                {updated?.toLocaleTimeString() || "—"}
              </span>
            </div>
          </section>
          {error && (
            <div className="error" role="status">
              Backend offline · {error}.{" "}
              {updated
                ? "Showing last recorded data; readings and forecasts may be stale."
                : "Waiting for first successful connection."}
            </div>
          )}
          {online && db !== "connected" && (
            <div className="error">Database: {db}</div>
          )}{" "}
          <Compartments
            bin={BIN}
            series={series}
            enabled={enabled}
            online={online}
            threshold={settings.alertThreshold}
            side={side}
            select={select}
          />
          {settingsReady && !enabled && (
            <div className="paused-notice" role="status">
              System OFF · Showing last recorded data
            </div>
          )}
          <p className="eyebrow">{side.toUpperCase()} WASTE · DETAILS</p>
          <section className="columns analytics-columns">
            <article className="panel capacity-premium">
              <div className="panel-head">
                <div>
                  <h2>{side.toUpperCase()} capacity</h2>
                  <p className="analytics-sub">Real-time fill level</p>
                </div>
                <Gauge size={21} className="analytics-icon" />
              </div>
              <div className="premium-ring">
                <svg
                  viewBox="0 0 220 220"
                  role="img"
                  aria-label={
                    fill == null
                      ? "No fill reading"
                      : `${fmt(fill)} percent filled`
                  }
                >
                  <defs>
                    <linearGradient
                      id="capacityGradient"
                      x1="0%"
                      y1="100%"
                      x2="100%"
                      y2="0%"
                    >
                      <stop stopColor="#635bdf" />
                      <stop offset="100%" stopColor="#b3a2ff" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="110"
                    cy="110"
                    r="91"
                    fill="none"
                    stroke="#29344b"
                    strokeWidth="13"
                  />
                  <circle
                    className="premium-ring-progress"
                    cx="110"
                    cy="110"
                    r="91"
                    pathLength="100"
                    fill="none"
                    stroke="url(#capacityGradient)"
                    strokeWidth="13"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.max(0, Math.min(100, Number(fill) || 0))} 100`}
                    strokeOpacity={Number(fill) > 0 ? 1 : 0}
                    transform="rotate(-90 110 110)"
                  />
                </svg>
                <div className="premium-ring-label">
                  <b>{fill == null ? "—" : fmt(fill) + "%"}</b>
                  <small>FILLED</small>
                </div>
              </div>
              <div className="capacity-details">
                <div>
                  <span>Available capacity</span>
                  <strong>{fill == null ? "—" : fmt(100 - fill) + "%"}</strong>
                </div>
                <div>
                  <span>Alert threshold</span>
                  <strong>
                    {settingsReady
                      ? fmt(settings.alertThreshold, 0) + "%"
                      : "—"}
                  </strong>
                </div>
              </div>
              <div className={"message " + (alert ? "critical" : "good")}>
                {fill == null
                  ? "Waiting for sensor data"
                  : !enabled
                    ? "Monitoring paused"
                    : alert
                      ? "Collection required"
                      : "Below alert threshold"}
              </div>
            </article>
            <article className="panel activity-premium">
              <div className="panel-head">
                <div>
                  <h2>Recent sensor activity</h2>
                  <p className="analytics-sub">Last 50 {side} readings</p>
                </div>
                <span className="analytics-state">
                  <span
                    className={
                      "activity-dot " + (enabled && online ? "active" : "")
                    }
                  />
                  {!enabled ? "Paused" : online ? "Live" : "Offline"}
                </span>
              </div>
              <div className="activity-value">
                {fill == null ? "—" : fmt(fill) + "%"} <span>Current fill</span>
              </div>
              <div className="chart premium-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chart}
                    margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
                  >
                    <defs>
                      <linearGradient
                        id="activityGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="0%"
                          stopColor="#9681ff"
                          stopOpacity={0.35}
                        />
                        <stop
                          offset="100%"
                          stopColor="#9681ff"
                          stopOpacity={0.015}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke="#29354b"
                      strokeDasharray="3 5"
                    />
                    <XAxis
                      dataKey="time"
                      tick={{ fontSize: 10, fill: "#8997ad" }}
                      minTickGap={36}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: "#8997ad" }}
                      width={45}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(v) => [fmt(v) + "%", "Fill level"]}
                      contentStyle={{
                        background: "#151f31",
                        border: "1px solid #39445b",
                        borderRadius: 10,
                        color: "#edf1fa",
                      }}
                      labelStyle={{ color: "#aab6ca" }}
                      itemStyle={{ color: "#b3a2ff" }}
                    />
                    {settingsReady && (
                      <ReferenceLine
                        y={Number(settings.alertThreshold)}
                        stroke="#e9a65a"
                        strokeDasharray="5 5"
                      />
                    )}
                    <Area
                      type="linear"
                      dataKey="fillLevel"
                      stroke="#a694ff"
                      strokeWidth={2.5}
                      fill="url(#activityGradient)"
                      isAnimationActive={false}
                      activeDot={{ r: 5, stroke: "#151f31", strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="analytics-legend">
                <span>
                  <i /> Fill level
                </span>
                <span>
                  <i /> Alert threshold
                </span>
              </div>
            </article>
          </section>
          {!enabled ? (
            <section className="panel ml-panel">
              <h2>{side.toUpperCase()} prediction</h2>
              <p className="muted">
                {settingsReady
                  ? "System OFF — predictions paused. Readings shown are historical."
                  : "Waiting for system status."}
              </p>
            </section>
          ) : (
            <section className="panel ml-panel">
              <div className="panel-head">
                <div>
                  <p className="eyebrow">MACHINE LEARNING</p>
                  <h2>{side.toUpperCase()} prediction</h2>
                </div>
                <span className="auto-refresh-indicator">
                  <i aria-hidden="true" />
                  Auto-refresh every 15 seconds
                </span>
              </div>
              <div className="ml-grid">
                <Metric
                  label={`FILL AFTER ${pred?.prediction_horizon_minutes ?? settings.predictionHorizonMinutes} MIN`}
                  value={
                    awaitingPrediction ? (
                      <CardLoading text="Predicting..." />
                    ) : pred ? (
                      fmt(pred.predicted_fill_level) + "%"
                    ) : (
                      "—"
                    )
                  }
                  note={
                    awaitingPrediction ? null : "Estimated from latest reading"
                  }
                />
                <Metric
                  label={
                    pred?.eta_method === "last_valid_eta"
                      ? "LAST ESTIMATED FULL TIME"
                      : "ESTIMATED FULL TIME"
                  }
                  value={
                    awaitingPrediction ? (
                      <CardLoading text="Calculating..." />
                    ) : (
                      countdown
                    )
                  }
                  note={
                    awaitingPrediction
                      ? null
                      : Number.isFinite(eta)
                        ? `Estimated Full: ${date(pred.estimated_full_time)}`
                        : "No reliable full-time estimate returned"
                  }
                />
                <Metric
                  label="MODEL TEST MAE"
                  value={
                    training ? (
                      <CardLoading text="Training..." />
                    ) : info?.test_mae_percentage_points != null ? (
                      fmt(info.test_mae_percentage_points, 2) + " pp"
                    ) : (
                      "—"
                    )
                  }
                  note={
                    training
                      ? null
                      : `Training: ${info?.last_auto_train_status || "unknown"}`
                  }
                />
              </div>
              {mlError && !awaitingPrediction && (
                <div className="ml-error">{mlError}</div>
              )}
              <div className="forecast-explanation">
                <h2>Custom time prediction</h2>
                <div className="custom-layout">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      runAction("predict", () => predictCustom(e));
                    }}
                  >
                    <label className="field" htmlFor="custom-minutes">
                      Minutes ahead
                    </label>
                    <div className="custom-input">
                      <input
                        id="custom-minutes"
                        required
                        type="number"
                        min="1"
                        max="1440"
                        step="1"
                        placeholder="e.g. 10 or 20"
                        value={custom}
                        onChange={(e) => clearCustom(e.target.value)}
                      />
                      {custom !== "" && (
                        <button
                          type="button"
                          aria-label="Clear prediction"
                          onClick={() => clearCustom()}
                        >
                          <X size={16} />
                        </button>
                      )}
                    </div>
                    <button
                      className="custom-predict"
                      disabled={customBusy || !custom || online !== true}
                    >
                      Predict
                    </button>
                  </form>
                  {(customBusy || customPred || customError) && (
                    <div className="ml-metric custom-result" aria-live="polite">
                      <span className="label">PREDICTED FILL LEVEL</span>
                      {customBusy ? (
                        <CardLoading text="Predicting..." />
                      ) : customPred ? (
                        <strong>
                          {fmt(customPred.predicted_fill_level) + "%"}
                        </strong>
                      ) : null}
                      {customPred && (
                        <>
                          <small>
                            After {customPred.prediction_horizon_minutes}{" "}
                            minutes
                          </small>
                          <div className="custom-progress">
                            <div
                              style={{
                                width: `${Math.max(0, Math.min(100, customPred.predicted_fill_level))}%`,
                              }}
                            />
                          </div>
                        </>
                      )}
                      {customError && <p className="ml-error">{customError}</p>}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
          <section className="panel table-panel">
            <div className="panel-head">
              <h2>Sensor readings ({total})</h2>
              <select
                aria-label="Filter readings"
                value={history}
                onChange={(e) => {
                  setHistory(e.target.value);
                  setPage(1);
                  setRows([]);
                  setTotal(0);
                  setPages(0);
                }}
              >
                <option value="all">All compartments</option>
                <option value="dry">Dry</option>
                <option value="wet">Wet</option>
                <option value="legacy">Legacy</option>
              </select>
              <span className="muted">
                Page {page} of {Math.max(1, pages)}
              </span>
            </div>
            {tableError && <p className="ml-error">{tableError}</p>}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>BIN</th>
                    <th>TYPE</th>
                    <th>FILL</th>
                    <th>SPACE LEFT (cm)</th>
                    <th>STATUS</th>
                    <th>TIME</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r._id}>
                      <td>{r.binId}</td>
                      <td>{r.type?.toUpperCase() || "Legacy"}</td>
                      <td>{fmt(r.fillLevel)}%</td>
                      <td>{fmt(r.distanceCm, 2)} cm</td>
                      <td>
                        <ReadingStatus
                          fill={r.fillLevel}
                          threshold={settings.alertThreshold}
                        />
                      </td>
                      <td>{date(r.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <button
                disabled={page <= 1 || online !== true}
                onClick={() => runAction("previous", () => loadPage(page - 1))}
              >
                Previous
              </button>
              <button
                disabled={page >= pages || online !== true}
                onClick={() => runAction("next", () => loadPage(page + 1))}
              >
                Next
              </button>
            </div>
          </section>
          <section className="panel settings">
            <h2>Settings</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction("save", () => save(e));
              }}
            >
              <div className="settings-grid">
                {[
                  ["alertThreshold", "Alert threshold (%)", 100],
                  [
                    "predictionHorizonMinutes",
                    "Default forecast (minutes)",
                    1440,
                  ],
                  [
                    "autoTrainIntervalMinutes",
                    "Retraining interval (minutes)",
                    10080,
                  ],
                ].map(([k, label, max]) => (
                  <label className="field" key={k}>
                    {label}
                    <input
                      required
                      type="number"
                      min="1"
                      max={max}
                      step="1"
                      value={draft[k]}
                      onChange={(e) =>
                        setDraft((d) => ({ ...d, [k]: e.target.value }))
                      }
                    />
                  </label>
                ))}
              </div>
              <button disabled={saving || !settingsReady || online !== true}>
                Save settings
              </button>
            </form>
            {settingsError && <p className="ml-error">{settingsError}</p>}
            {saved && (
              <p className="settings-success" role="status">
                ✓ {saved}
              </p>
            )}
          </section>
          <footer>EcoSense · Smart Waste Bin Monitoring</footer>
        </main>
      </div>
      {busy && (
        <div
          className="global-loading-overlay"
          role="status"
          aria-label="Dashboard loading"
        >
          <div className="startup-loader">
            <LoaderCircle
              className="central-loading-spinner"
              size={48}
              aria-hidden="true"
            />
            {initialLoading && <span>Starting server, please wait...</span>}
          </div>
        </div>
      )}
    </>
  );
}
