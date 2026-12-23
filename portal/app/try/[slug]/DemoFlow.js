"use client";

import { useEffect, useState } from "react";

const STEPS = ["Register", "Training", "Chain of Custody", "Ship", "Results"];
const SITE = "https://www.sacredsamplingsolutions.com";

// Practice walkthrough of the real sampling flow. Nothing here is saved,
// ordered or sent anywhere — every button just moves to the next step.
export default function DemoFlow({ kit, name }) {
  const [step, setStep] = useState(0);
  const [today, setToday] = useState("");
  const [now, setNow] = useState("");
  const [ack, setAck] = useState(false);
  const [cert, setCert] = useState(false);
  const isWater = kit.matrix === "water";
  const isAir = kit.matrix === "air";

  useEffect(() => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    setToday(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`);
    setNow(`${p(d.getHours())}:${p(d.getMinutes())}`);
  }, []);

  const go = (n) => { setStep(n); if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" }); };
  const next = () => go(Math.min(step + 1, STEPS.length - 1));

  return (
    <>
      <div className="demo-banner">🧪 <b>Practice mode</b> — you&rsquo;re trying the <b>{kit.title}</b>. Nothing is ordered, charged or sent to a lab.</div>

      <ol className="demo-steps">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? "on" : i < step ? "done" : ""}>
            <button type="button" onClick={() => go(i)}><span className="n">{i < step ? "✓" : i + 1}</span>{s}</button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="card">
          <span className="eyebrow">Step 1 · Register your kit</span>
          <h2 className="mt" style={{ marginBottom: 6 }}>Scan the QR Code on Your Kit</h2>
          <p className="muted" style={{ marginBottom: 16 }}>With a real kit you scan the QR code on the label. It opens this form with your kit&rsquo;s Sample ID already filled in. Registering ties the sample to you before you collect.</p>
          <div className="row2">
            <div className="field"><label>Sample ID</label><input value={kit.demoId} readOnly /></div>
            <div className="field"><label>Your name</label><input defaultValue={name} /></div>
          </div>
          <div className="field"><label>Address where the sample is taken</label><input placeholder="e.g. 12 Main St, Bellport NY" /></div>
          {isWater && <div className="field"><label>Water source</label><select defaultValue=""><option value="">Choose…</option><option>Municipal / city water</option><option>Private well</option><option>Other / not sure</option></select></div>}
          {kit.matrix === "material" && <div className="field"><label>What material, and where?</label><input placeholder="e.g. floor tile + mastic, basement" /></div>}
          {isAir && <div className="field"><label>Which room will you monitor?</label><input placeholder="e.g. nursery" /></div>}
          <button className="btn btn-primary" type="button" onClick={next}>Register (practice) →</button>
        </div>
      )}

      {step === 1 && (
        <>
          <div className="card">
            <span className="eyebrow">Step 2 · Collection training</span>
            <h2 className="mt" style={{ marginBottom: 6 }}>{kit.title}</h2>
            {kit.intro && <p className="muted">{kit.intro}</p>}
            {kit.tests && <p style={{ marginTop: 8 }}><b>Tests:</b> {kit.tests}</p>}
          </div>
          {isWater && (
            <div className="freeze-note"><span className="freeze-ic">❄️</span><div><b>Freeze your ice pack first</b>, at least 6 hours ahead (overnight is best).</div></div>
          )}
          {kit.bottles.length > 0 && (
            <div className="card">
              <span className="eyebrow">Bottle color key</span>
              <h2 className="mt" style={{ marginBottom: 12 }}>Match the Dot</h2>
              <div className="bk-grid">
                {kit.bottles.map((b) => (
                  <div className="bk-row" key={b.key}><i className="bk-dot bk-lg" style={{ background: b.color }} /><div><b>{b.name} dot</b> · {b.label}</div></div>
                ))}
              </div>
            </div>
          )}
          {kit.inside.length > 0 && (
            <div className="card">
              <span className="eyebrow">In your box</span>
              <h2 className="mt" style={{ marginBottom: 14 }}>What&rsquo;s Inside</h2>
              <div className="boxgrid">
                {kit.inside.map((it, i) => <div className="bx" key={i}><div className="bx-t">{it.title}</div>{it.desc && <div className="bx-d">{it.desc}</div>}</div>)}
              </div>
            </div>
          )}
          {kit.steps.length > 0 && (
            <div className="card">
              <span className="eyebrow">Step by step</span>
              <h2 className="mt" style={{ marginBottom: 14 }}>How to Collect Your Sample</h2>
              <div className="tsteps">
                {kit.steps.map((st, i) => (
                  <div className="tstep-row" key={i}><div className="tstep-n">{i + 1}</div><div><div className="tstep-t">{st.title}</div>{st.desc && <div className="tstep-d">{st.desc}</div>}</div></div>
                ))}
              </div>
            </div>
          )}
          <button className="btn btn-primary" type="button" onClick={next}>I&rsquo;ve read the steps →</button>
        </>
      )}

      {step === 2 && (
        <div className="card">
          <span className="eyebrow">Step 3 · Chain of custody</span>
          <h2 className="mt" style={{ marginBottom: 6 }}>Fill This Out Right After You Collect</h2>
          <p className="muted" style={{ marginBottom: 16 }}>This creates the traceable record the lab checks when your sample arrives. The date fills in as today automatically.</p>
          <div className="row2">
            <div className="field"><label>Date collected <span className="hint">(today · filled in for you)</span></label><input type="date" value={today} readOnly style={{ background: "#f3f6fa" }} /></div>
            <div className="field"><label>Time collected</label><input type="time" value={now} onChange={(e) => setNow(e.target.value)} /></div>
          </div>
          <div className="field"><label>Sample location</label><input placeholder={isWater ? "e.g. kitchen cold tap" : isAir ? "e.g. nursery" : "e.g. basement floor tile"} /></div>
          <div className="field"><label>Sign with your full name</label><input defaultValue={name} /></div>
          <div className="coc-help"><b>Made a mistake?</b> Don&rsquo;t ship it. Tap <b>Send us a message</b> (or call 631-875-2958) and we can send a replacement kit or materials.</div>
          <label className="ck"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span><b>I collected this sample today</b> and will ship it <b>within 24 hours</b>{isWater ? <> packed with the <b>frozen ice pack</b>.</> : "."}</span></label>
          <label className="ck"><input type="checkbox" checked={cert} onChange={(e) => setCert(e.target.checked)} /><span>I certify this information is accurate.</span></label>
          <button className="btn btn-primary" type="button" disabled={!ack || !cert} onClick={next} style={{ marginTop: 8 }}>Generate chain of custody (practice) →</button>
        </div>
      )}

      {step === 3 && (
        <div className="card">
          <span className="eyebrow">Step 4 · Ship to the lab</span>
          <h2 className="mt" style={{ marginBottom: 6 }}>Pack It and Drop It Off the Same Day</h2>
          <div className="tsteps" style={{ marginTop: 14 }}>
            {[
              ["Print your prepaid UPS label", "One click in your portal makes a prepaid label addressed to the lab. No account or payment needed."],
              isWater ? ["Pack it cold", "Bottles go in the bag, then the thermal pouch with the frozen ice pack, then the box."] : ["Pack it securely", isAir ? "Seal the badge in its pouch with the Lab Request Form." : "Double-bag the sealed container."],
              ["Seal and drop off", "Tape the box, stick on the label, and drop it at any UPS location within 24 hours."],
              ["Track it", "Your portal shows when UPS picks it up and when the lab receives it."],
            ].map(([t, d], i) => (
              <div className="tstep-row" key={i}><div className="tstep-n">{i + 1}</div><div><div className="tstep-t">{t}</div><div className="tstep-d">{d}</div></div></div>
            ))}
          </div>
          <button className="btn btn-ghost" type="button" disabled style={{ margin: "8px 8px 0 0" }}>🏷️ Print UPS label (disabled in practice)</button>
          <button className="btn btn-primary" type="button" onClick={next} style={{ marginTop: 8 }}>Ship it (practice) →</button>
        </div>
      )}

      {step === 4 && (
        <div className="card">
          <span className="eyebrow">Step 5 · Results</span>
          <h2 className="mt" style={{ marginBottom: 6 }}>Your Lab Report Arrives in Your Portal</h2>
          <p className="muted" style={{ marginBottom: 14 }}>We email you as soon as it&rsquo;s ready. Every result is shown in plain English and compared against EPA limits, with the full lab PDF to download.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <a className="btn btn-ghost" href={`${SITE}/sample-report`} target="_blank" rel="noopener">See a sample report</a>
            <a className="btn btn-primary" href={kit.shop}>Ready? Order the {kit.title} →</a>
          </div>
          <p className="muted" style={{ marginTop: 14, fontSize: ".9rem" }}>That&rsquo;s the whole process. <a href="/try">Try another kit</a> or <a href={`/instructions/${kit.slug}`}>keep these instructions handy</a>.</p>
        </div>
      )}

      {step < 4 && (
        <p className="muted" style={{ marginTop: 10, fontSize: ".85rem" }}>
          Skip ahead any time with the steps above, or <a href={kit.shop}>order this kit</a>.
        </p>
      )}
    </>
  );
}
