"use client";

import { useEffect, useState } from "react";

// Printer alignment: shifts the whole printed sheet in 1/32" steps so the
// labels land exactly on the Avery die-cuts. Saved in this browser.
const KEY = "sss_label_nudge";
const STEP = 1 / 32;

export default function LabelNudge() {
  const [x, setX] = useState(0);
  const [y, setY] = useState(0);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); setX(+v.x || 0); setY(+v.y || 0); } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.style.setProperty("--ql-nx", `${x}in`);
    document.documentElement.style.setProperty("--ql-ny", `${y}in`);
    try { localStorage.setItem(KEY, JSON.stringify({ x, y })); } catch {}
  }, [x, y]);
  const fmt = (v) => {
    if (!v) return "0";
    const n = Math.round(Math.abs(v) / STEP);
    return `${n}/32″`;
  };
  const b = (label, fn) => <button type="button" className="btn btn-ghost btn-sm" onClick={fn} style={{ minWidth: 34, padding: "4px 8px" }}>{label}</button>;
  return (
    <div>
      <div style={{ fontSize: ".82rem", fontWeight: 700, marginBottom: 4 }}>Printer alignment</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, auto)", gap: 4, justifyContent: "start", alignItems: "center" }}>
        <span />{b("↑", () => setY((v) => v - STEP))}<span />
        {b("←", () => setX((v) => v - STEP))}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setX(0); setY(0); }} style={{ padding: "4px 8px", fontSize: ".75rem" }}>Reset</button>
        {b("→", () => setX((v) => v + STEP))}
        <span />{b("↓", () => setY((v) => v + STEP))}<span />
      </div>
      <div className="muted" style={{ fontSize: ".75rem", marginTop: 4, maxWidth: 150 }}>
        {x || y ? `Shift: ${x < 0 ? "left" : x > 0 ? "right" : ""} ${x ? fmt(x) : ""}${x && y ? ", " : ""}${y < 0 ? "up" : y > 0 ? "down" : ""} ${y ? fmt(y) : ""}` : "No shift."} Saved for next time.
      </div>
    </div>
  );
}
