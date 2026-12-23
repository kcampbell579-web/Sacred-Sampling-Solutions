"use client";

import { useEffect, useState } from "react";
import { generateCOC } from "@/app/actions/coc";

export default function CollectForm({ sampleId, defaultLocation, defaultMatrix, error }) {
  const [certified, setCertified] = useState(false);
  const [shipAck, setShipAck] = useState(false);
  const isWater = !defaultMatrix || defaultMatrix === "DW" || defaultMatrix === "GW";
  // Collection date is always today (the customer's own local date), filled in
  // automatically and locked so a wrong date can't be typed. Time defaults to now.
  const [today, setToday] = useState("");
  const [now, setNow] = useState("");
  useEffect(() => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    setToday(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
    setNow(`${p(d.getHours())}:${p(d.getMinutes())}`);
  }, []);
  const todayLabel = today ? new Date(`${today}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "";

  return (
    <div className="card">
      <span className="eyebrow">Step 3 · Chain of custody</span>
      <h2 className="mt" style={{ marginBottom: 6 }}>Generate your chain of custody</h2>
      <p className="muted" style={{ marginBottom: 18 }}>
        Fill this in as you collect. We create a traceable chain-of-custody document tied to your sample —
        the lab opens it when your kit arrives.
      </p>

      {error && <div className="alert alert-error">{error}</div>}

      <form action={generateCOC}>
        <input type="hidden" name="sample_id" value={sampleId} />
        <div className="row2">
          <div className="field">
            <label>Date collected <span className="hint">(today · filled in for you)</span></label>
            <input name="collected_date" type="date" required readOnly value={today} aria-readonly="true" style={{ background: "#f3f6fa", cursor: "not-allowed" }} title={todayLabel} />
          </div>
          <div className="field">
            <label>Time collected</label>
            <input name="collected_time" type="time" value={now} onChange={(e) => setNow(e.target.value)} required />
          </div>
        </div>
        <p className="muted" style={{ fontSize: ".85rem", margin: "-6px 0 14px" }}>
          The date is set to today{todayLabel ? ` (${todayLabel})` : ""}. Fill this out right after you collect your sample. If you collected on a different day, contact support before shipping — we can send a replacement kit or materials.
        </p>
        <div className="field">
          <label>Sample location / faucet</label>
          <input name="location" defaultValue={defaultLocation || ""} placeholder="e.g. kitchen cold tap" />
        </div>
        <div className="field">
          <label>Matrix</label>
          <select name="matrix" defaultValue={defaultMatrix || "DW"}>
            <option value="DW">DW — Drinking Water</option>
            <option value="GW">GW — Groundwater / Well</option>
            <option value="A">A — Indoor Air</option>
            <option value="B">B — Bulk Material</option>
            <option value="O">O — Other</option>
          </select>
        </div>
        <div className="field">
          <label>Observations <span className="hint">(optional)</span></label>
          <textarea name="observations" rows={2} placeholder="Color, odor, conditions…" />
        </div>
        <div className="field">
          <label>Signature — type your full name</label>
          <input name="signature" placeholder="Type to sign" style={{ fontStyle: "italic", fontSize: "1.05rem" }} required />
        </div>

        <div className="coc-help" role="note">
          <b>Made a mistake?</b> Wrong bottle, a spill, a missed step, or you can&rsquo;t ship within 24 hours? Don&rsquo;t ship it. Email{" "}
          <a href={`mailto:support@sacredsamplingsolutions.com?subject=${encodeURIComponent(`Help with my sample ${sampleId || ""}`.trim())}`}>support@sacredsamplingsolutions.com</a>{" "}
          or call <a href="tel:6318752958" style={{ whiteSpace: "nowrap" }}>631-875-2958</a>. We&rsquo;ll help, and we can send a replacement kit or materials.
        </div>
        <label className="ck">
          <input type="checkbox" name="ship_ack" checked={shipAck} onChange={(e) => setShipAck(e.target.checked)} />
          <span>
            <b>I collected this sample today</b> and will ship it <b>within 24 hours</b>
            {isWater ? <> packed with the <b>frozen ice pack</b> so it stays cold.</> : "."}
          </span>
        </label>
        <label className="ck">
          <input type="checkbox" name="certify" checked={certified} onChange={(e) => setCertified(e.target.checked)} />
          <span>I certify this information is accurate and the sample was collected and handled under documented chain-of-custody conditions.</span>
        </label>

        <button className="btn btn-primary btn-block" type="submit" disabled={!certified || !shipAck} style={{ marginTop: 8 }}>
          Generate chain of custody →
        </button>
      </form>
    </div>
  );
}
