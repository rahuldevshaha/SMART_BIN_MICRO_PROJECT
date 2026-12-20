import { useEffect, useRef, useState } from "react";
import { Bell, Droplets, Package, AlertTriangle } from "lucide-react";

export function Compartments({
  bin,
  series,
  enabled,
  online,
  threshold,
  side,
  select,
}) {
  const [notify, setNotify] = useState(false);
  const [note, setNote] = useState("");
  const memory = useRef({});
  const types = ["dry", "wet"];
  const key = "eco:" + bin + ":";
  useEffect(() => {
    try {
      setNotify(
        window.Notification?.permission === "granted" &&
          localStorage.getItem(key + "enabled") === "yes",
      );
    } catch {}
  }, [key]);
  async function toggle() {
    try {
      if (!notify) {
        if (!window.Notification || !window.isSecureContext) throw Error();
        if ((await Notification.requestPermission()) !== "granted") {
          setNote(
            "Browser alerts blocked. Allow notifications in site settings. Dashboard alerts are still active.",
          );
          return;
        }
      }
      localStorage.setItem(key + "enabled", notify ? "no" : "yes");
      setNote("");
      setNotify(!notify);
    } catch {
      setNote(
        "Browser alerts unavailable. Use HTTPS or localhost. Dashboard alerts are still active.",
      );
    }
  }
  useEffect(() => {
    if (!enabled || !online || !notify) return;
    for (const type of types) {
      const row = series[type][0];
      if (row?.fillLevel !== 100 || row.type !== type) continue;
      const id = row.fullEventId || row.scanId || row._id;
      const eventKey = key + type;
      try {
        if (
          memory.current[type] === id ||
          localStorage.getItem(eventKey) === id
        )
          continue;
        new Notification(bin + " · " + type.toUpperCase() + " waste full", {
          body: "100% full. Empty the " + type + " compartment.",
          tag: eventKey,
        });
        memory.current[type] = id;
        localStorage.setItem(eventKey, id);
      } catch {
        setNote(
          "Use the on-screen alerts. Browser notifications are unavailable here.",
        );
      }
    }
  }, [series, enabled, online, notify, key, bin]);
  return (
    <>
      <div className="bin-tools">
        <h2>Compartments</h2>
        <button onClick={toggle} aria-pressed={notify}>
          <Bell size={16} />
          {notify ? "Browser alerts on" : "Enable browser alerts"}
        </button>
      </div>
      {note && <p className="muted">{note}</p>}
      <div aria-live="assertive">
        {types.map((type) => {
          const row = series[type][0];
          if (row?.fillLevel !== 100) return null;
          return (
            <div key={type} className="full-notice" role="alert">
              <AlertTriangle size={20} />
              <div>
                <strong>
                  {type === "dry" ? "Dry" : "Wet"} waste is 100% full
                </strong>{" "}
                ·{" "}
                {enabled && online
                  ? "Empty this compartment."
                  : "Last known status."}{" "}
                <small>{new Date(row.createdAt).toLocaleString()}</small>
              </div>
            </div>
          );
        })}
      </div>
      <div className="bin-grid">
        {types.map((type) => {
          const r = series[type][0],
            level = r?.fillLevel;
          const color =
            level == null
              ? "#8594aa"
              : level >= 90
                ? "#ff797e"
                : level >= 50
                  ? "#ffc668"
                  : "#5de1b0";
          return (
            <button
              key={type}
              aria-pressed={side === type}
              className="bin-card"
              onClick={() => select(type)}
            >
              <span className="bin-line">
                <b>
                  {type === "dry" ? <Package /> : <Droplets />}
                  {type === "dry" ? "Dry" : "Wet"} waste
                </b>
                <strong style={{ color }}>
                  {level == null ? "—" : level + "%"}
                </strong>
              </span>
              <span className="bin-bar">
                <span
                  style={{ width: (level || 0) + "%", background: color }}
                />
              </span>
              <span className="bin-line">
                <span>
                  {!r ? "Waiting for data" : r.distanceCm + " cm free"}
                </span>
                <span>{r ? new Date(r.createdAt).toLocaleString() : ""}</span>
              </span>
              {level >= threshold && level < 100 && (
                <span style={{ color }}>Collection threshold reached</span>
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
