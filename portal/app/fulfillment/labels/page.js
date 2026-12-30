import QRCode from "qrcode";
import { sql } from "@/lib/db";
import { fulfillConfigured, fulfillAuthed } from "@/lib/fulfillauth";
import { KIT_TYPES } from "@/lib/catalog";
import { bottlesForPanels } from "@/lib/bottleColors";
import { cocPublicUrl } from "@/lib/coc";
import { mintLabels, deleteBatch } from "@/app/actions/labels";
import ConfirmButton from "@/components/ConfirmButton";
import PrintButton from "./PrintButton";
import LabelNudge from "./LabelNudge";
import { ensureKitTypeSeeds } from "@/lib/kitSeeds";

export const dynamic = "force-dynamic";
export const metadata = { title: "Kit QR labels — Sacred Sampling", robots: { index: false } };

// CUSTOMER QR → registration with the Sample ID prefilled.
// LAB QR → the public chain-of-custody link for the SAME Sample ID.
// Override the host with PORTAL_BASE_URL in Vercel if the portal ever moves.
const APP_BASE = process.env.PORTAL_BASE_URL || "https://app.sacredsamplingsolutions.com";
const regUrl = (sid) => `${APP_BASE}/sampleregistration?id=${encodeURIComponent(sid)}`;

const QR_OPTS = { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } };
// Vector QR codes print razor-sharp at any size (PNG ones blur when scaled).
const qrSvg = async (text) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(await QRCode.toString(text, QR_OPTS));

const PRINT_CSS = `
/* 4in x 2in labels laid out for Avery 5163 / 8163 / 18163 sheets (2 x 5 per US Letter page:
   0.5in top/bottom margin, 0.15625in sides, 0.1875in gap between columns, no gap between rows). */
.ql-sheet { display: grid; grid-template-columns: repeat(2, 4in); column-gap: 0.1875in; row-gap: 0.18in; margin-top: 18px; justify-content: start; }
.ql-label {
  width: 4in; height: 2in; box-sizing: border-box; padding: 0.07in; border: 1px dashed #c9d4e6; border-radius: 0.1in;
  background: #fff; color: #000000; font-family: Arial, Helvetica, sans-serif;
  break-inside: avoid; page-break-inside: avoid;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
/* The black frame sits 0.07in inside the label edge, so small printer shifts don't push it off the label. */
.ql-frame { height: 100%; box-sizing: border-box; border: 0.02in solid #000000; border-radius: 0.08in; overflow: hidden;
  display: flex; flex-direction: column; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.ql-ban { background: #000000; height: 0.38in; flex: none; display: flex; align-items: center; justify-content: center; }
.ql-ban img { height: 0.29in; width: auto; display: block; }
.ql-body { flex: 1; display: grid; grid-template-columns: 1.02in 1fr 1.02in; align-items: center; gap: 0.05in; padding: 0.04in 0.07in 0.05in; }
.ql-col { text-align: center; }
.ql-tab { display: block; font-size: 7pt; font-weight: 700; color: #1565d8; line-height: 1.1; }
.ql-tab.lab { color: #000000; }
.ql-col img { width: 0.86in; height: 0.86in; display: block; margin: 0.03in auto 0.02in; }
.ql-sub { font-size: 7.5pt; font-weight: 700; line-height: 1.1; }
.ql-sub.reg { color: #1565d8; }
.ql-sub.coc { color: #000000; }
.ql-mid { text-align: center; min-width: 0; }
.ql-kitname { color: #1565d8; font-weight: 700; font-size: 9pt; line-height: 1.15; }
.ql-rule { height: 1px; background: #c9d4e6; margin: 0.05in auto; width: 90%; }
.ql-idlabel { font-size: 7pt; color: #5b6b82; font-weight: 700; }
.ql-id { font-family: ui-monospace, Menlo, Consolas, "Courier New", monospace; font-weight: 800; font-size: 13pt; color: #000000; margin-top: 0.02in; letter-spacing: -0.2px; white-space: nowrap; }
.ql-label.ql-blank { border: 1px dashed #c9d4e6; background: repeating-linear-gradient(45deg, #f6f8fb, #f6f8fb 8px, #fff 8px, #fff 16px); align-items: center; justify-content: center; color: #9aa8bb; font-size: 9pt; font-weight: 700; }
.ql-pick { display: grid; grid-template-columns: repeat(2, 46px); gap: 4px; }
.ql-pick a { display: flex; align-items: center; justify-content: center; height: 22px; border: 1px solid #c9d4e6; border-radius: 4px; font-size: 11px; font-weight: 700; color: #5b6b82; text-decoration: none; background: #fff; }
.ql-pick a.used { background: #e9eef5; color: #aab6c6; text-decoration: line-through; }
.ql-pick a.on { background: #1565d8; border-color: #1565d8; color: #fff; }
.ql-note { font-size: 6.5pt; color: #5b6b82; margin-top: 0.05in; line-height: 1.2; }
.ql-dots { display: flex; flex-wrap: wrap; justify-content: center; gap: 1px 5px; margin-top: 0.05in; font-size: 6pt; font-weight: 700; color: #33445e; line-height: 1.25; }
.ql-dots span { display: inline-flex; align-items: center; gap: 2px; white-space: nowrap; }
.ql-dots i { display: inline-block; width: 7px; height: 7px; border-radius: 50%; box-shadow: 0 0 0 0.5px rgba(0,0,0,.3); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
/* Box seals: 2in round stickers (12 per Letter sheet, 3 x 4), one per label. */
.seal-head { margin: 26px 0 8px; font-weight: 700; color: #0b1b3a; }
.seal-page { display: grid; grid-template-columns: repeat(3, 2in); gap: 0.5in; margin-bottom: 18px; }
.seal { width: 2in; height: 2in; display: block; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px #d6deea; break-inside: avoid; page-break-inside: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
@media print {
  .seal-head { display: none !important; }
  .seal-page { break-before: page; page-break-before: always; padding: 0.25in 0 0 0.59375in; margin: 0; }
  .seal { box-shadow: none; }
  .ql-noprint { display: none !important; }
  @page { size: letter; margin: 0.5in 0.15625in; }
  html, body { background: #fff !important; margin: 0 !important; }
  .page { padding: 0 !important; }
  .page .wrap { max-width: none !important; padding: 0 !important; margin: 0 !important; }
  .ql-sheet { margin: 0; row-gap: 0; }
  .ql-label { border-color: transparent; }
  /* Printer alignment nudge (set on the page, saved in this browser). */
  .ql-sheet { transform: translate(var(--ql-nx, 0in), var(--ql-ny, 0in)); }
  .ql-label.ql-blank { background: none; color: transparent; border-color: transparent; }
  header, .hdr { display: none !important; }
}
`;

const LOGO = "https://www.sacredsamplingsolutions.com/assets/logo.png";
const ICON_SRC = "https://www.sacredsamplingsolutions.com/assets/logo-color.png"; // 4000x1500; the flask icon sits at x 150-890, y 220-1340

// Round "Sample Return Seal" sticker for the shipping box, one per Sample ID.
function BoxSeal({ sampleId }) {
  const top = `seal-top-${sampleId}`;
  const bot = `seal-bot-${sampleId}`;
  return (
    <svg className="seal" viewBox="0 0 200 200" role="img" aria-label={`Sample return seal ${sampleId}`}>
      <defs>
        <path id={top} d="M 27 100 A 73 73 0 0 1 173 100" />
        <path id={bot} d="M 16 100 A 84 84 0 0 0 184 100" />
      </defs>
      <circle cx="100" cy="100" r="97" fill="#fff" stroke="#d6deea" strokeWidth="1" strokeDasharray="2 3" />
      <text fill="#d92d20" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontSize="16.5" letterSpacing="0.3">
        <textPath href={`#${top}`} startOffset="50%" textAnchor="middle">SAMPLE RETURN SEAL</textPath>
      </text>
      <svg x="67" y="38" width="66" height="98" viewBox="150 220 740 1120" preserveAspectRatio="xMidYMid meet">
        <image href={ICON_SRC} x="0" y="0" width="4000" height="1500" />
      </svg>
      <text x="100" y="150" textAnchor="middle" fill="#0b1b3a" fontFamily="ui-monospace, Menlo, Consolas, 'Courier New', monospace" fontWeight="700" fontSize="10">{sampleId}</text>
      <text fill="#0b1b3a" fontFamily="Arial, Helvetica, sans-serif" fontSize="11">
        <textPath href={`#${bot}`} startOffset="50%" textAnchor="middle">Seal Box After Sampling</textPath>
      </text>
    </svg>
  );
}

export default async function LabelsPage({ searchParams }) {
  await ensureKitTypeSeeds();
  const batch = (searchParams?.batch || "").toString();
  // Where on the Avery sheet the first label goes (1–10, left-to-right, top-to-bottom),
  // so a partly used sheet can be reused.
  const start = Math.min(10, Math.max(1, parseInt((searchParams?.start || "1").toString(), 10) || 1));
  const error = (searchParams?.error || "").toString();
  const ok = (searchParams?.ok || "").toString();

  if (!fulfillConfigured() || !fulfillAuthed()) {
    return (
      <main className="page">
        <div className="wrap" style={{ maxWidth: 520 }}>
          <div className="card">
            <h2>Locked</h2>
            <p className="muted mt">
              Unlock the <a href="/fulfillment">fulfillment portal</a> first, then come back here to print kit QR labels.
            </p>
          </div>
        </div>
      </main>
    );
  }

  let labels = [];
  if (batch) {
    const rows = await sql`select sample_id, kit_code from issued_sample_ids where batch=${batch} order by sample_id`;
    labels = await Promise.all(
      rows.map(async (r) => ({
        sampleId: r.sample_id,
        kit: KIT_TYPES[r.kit_code]?.title || r.kit_code,
        bottles: bottlesForPanels(KIT_TYPES[r.kit_code]?.panels || []),
        qrReg: await qrSvg(regUrl(r.sample_id)),
        qrCoc: await qrSvg(cocPublicUrl(r.sample_id)),
      }))
    );
  }

  const first = labels[0]?.sampleId;
  const last = labels[labels.length - 1]?.sampleId;

  return (
    <main className="page">
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <div className="wrap" style={{ maxWidth: 1040 }}>
        <div className="ql-noprint">
          <div className="page-head" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div>
              <span className="eyebrow">Sacred Sampling · Fulfillment</span>
              <h1>Kit QR labels</h1>
            </div>
            <a className="linkbtn" href="/fulfillment">← Orders</a>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {ok && <div className="alert alert-ok">{ok}</div>}

          {!labels.length && (
            <>
              <div className="card" style={{ maxWidth: 480 }}>
                <p className="muted" style={{ marginBottom: 16 }}>
                  Pick a kit type and how many stickers you need. Each label carries its own Sample ID with two QR codes
                  on it: <b>Customer → Scan to register</b>, and <b>Lab → Chain of custody</b> (same Sample ID). IDs start
                  at <span className="mono">13000</span> and count up, so they never clash with labels you already made.
                </p>
                <form action={mintLabels}>
                  <div className="field">
                    <label>Kit type</label>
                    <select name="kit_code" defaultValue="ESS" required>
                      {Object.values(KIT_TYPES).map((k) => (
                        <option key={k.code} value={k.code}>{k.code} — {k.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>How many labels? <span className="hint">(1–40 per sheet)</span></label>
                    <input name="qty" type="number" min={1} max={40} defaultValue={12} required />
                  </div>
                  <button className="btn btn-primary btn-block" type="submit">Generate QR labels →</button>
                </form>
              </div>
              <p className="muted mt" style={{ fontSize: ".9rem" }}>
                Only kit types with a portal registration flow are listed — scanning one of these codes auto-detects the kit.
              </p>
              <RecentBatches />
            </>
          )}

          {!!labels.length && (
            <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <strong>{labels.length} label{labels.length === 1 ? "" : "s"}</strong>{" "}
                <span className="muted">· {labels[0]?.kit}</span>
                {first && (
                  <div className="mono" style={{ fontSize: ".9rem", marginTop: 4 }}>
                    {first}{last && last !== first ? ` – ${last}` : ""}
                  </div>
                )}
                <div className="muted" style={{ fontSize: ".82rem", marginTop: 6 }}>
                  Labels print on Avery 18163 / 5163 / 8163 sheets (4&Prime; &times; 2&Prime;, 10 per page). In the print window choose <b>Scale: 100%</b> and <b>Margins: Default</b>.
                </div>
              </div>
              <div>
                <div style={{ fontSize: ".82rem", fontWeight: 700, marginBottom: 4 }}>Start printing at</div>
                <div className="ql-pick" aria-label="Pick the first empty label spot on the sheet">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <a key={n} href={`/fulfillment/labels?batch=${encodeURIComponent(batch)}&start=${n}`}
                       className={n === start ? "on" : n < start ? "used" : ""}
                       title={n < start ? "Skipped (already used)" : n === start ? "First label prints here" : `Start at spot ${n}`}>{n}</a>
                  ))}
                </div>
                <div className="muted" style={{ fontSize: ".75rem", marginTop: 4, maxWidth: 110 }}>Click the first empty spot on your sheet.</div>
              </div>
              <LabelNudge />
              <div style={{ display: "flex", gap: 8 }}>
                <PrintButton />
                <a className="btn btn-ghost" href="/fulfillment/labels">+ New batch</a>
              </div>
            </div>
          )}
        </div>

        {!!labels.length && (
          <div className="ql-sheet">
            {Array.from({ length: start - 1 }, (_, i) => (
              <div className="ql-label ql-blank" key={`blank-${i}`}><span className="ql-noprint">Spot {i + 1} · skipped</span></div>
            ))}
            {labels.map((l) => (
              <div className="ql-label" key={l.sampleId}>
               <div className="ql-frame">
                <div className="ql-ban">
                  <img src={LOGO} alt="Sacred Sampling Solutions" />
                </div>
                <div className="ql-body">
                  <div className="ql-col">
                    <span className="ql-tab">Customer</span>
                    <img src={l.qrReg} alt={`Register ${l.sampleId}`} width={86} height={86} />
                    <div className="ql-sub reg">Scan to Register</div>
                  </div>
                  <div className="ql-mid">
                    <div className="ql-kitname">{l.kit}</div>
                    <div className="ql-rule" />
                    <div className="ql-idlabel">Sample ID</div>
                    <div className="ql-id">{l.sampleId}</div>
                    {l.bottles.length > 0 ? (
                      <div className="ql-dots">
                        {l.bottles.map((b) => (
                          <span key={b.key}><i style={{ background: b.color }} />{b.label}</span>
                        ))}
                      </div>
                    ) : (
                      <div className="ql-note">Register before you collect</div>
                    )}
                  </div>
                  <div className="ql-col">
                    <span className="ql-tab lab">Lab Use Only</span>
                    <img src={l.qrCoc} alt={`Chain of custody ${l.sampleId}`} width={86} height={86} />
                    <div className="ql-sub coc">Chain of Custody</div>
                  </div>
                </div>
               </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

// Past label batches, so an operator can re-open / re-print any set generated
// earlier (each batch is otherwise only reachable by its one-time URL).
async function RecentBatches() {
  let rows = [];
  try {
    rows = await sql`
      select batch, max(kit_code) as kit_code, count(*)::int as n,
             min(sample_id) as first_id, max(sample_id) as last_id, max(created_at) as created
      from issued_sample_ids where batch is not null
      group by batch order by created desc limit 30`;
  } catch {}
  if (!rows.length) return null;
  const d = (v) => { try { return new Date(v).toISOString().slice(0, 16).replace("T", " "); } catch { return ""; } };
  return (
    <div className="card" style={{ maxWidth: 560, marginTop: 18 }}>
      <div className="section-row"><div className="sh">Recent batches</div></div>
      <p className="muted" style={{ fontSize: ".85rem", marginBottom: 10 }}>Re-open any batch to view or re-print its labels. Delete removes the batch&rsquo;s unused numbers; any a customer already registered are kept.</p>
      <div className="dash-list">
        {rows.map((b) => (
          <div className="batch-row" key={b.batch}>
            <a className="dash-row" href={`/fulfillment/labels?batch=${encodeURIComponent(b.batch)}`} style={{ textDecoration: "none", flex: 1 }}>
              <div>
                <div className="dr-main">{(KIT_TYPES[b.kit_code]?.title || b.kit_code)} · {b.n} label{b.n === 1 ? "" : "s"}</div>
                <div className="dr-sub mono">{b.first_id}{b.last_id !== b.first_id ? ` – ${b.last_id}` : ""}</div>
              </div>
              <div className="dr-right"><span className="dr-sub">{d(b.created)}</span><span className="dr-sub">Open →</span></div>
            </a>
            <form action={deleteBatch}>
              <input type="hidden" name="batch" value={b.batch} />
              <ConfirmButton className="btn-del" title="Delete this batch"
                message={`Delete this batch (${b.first_id}${b.last_id !== b.first_id ? " – " + b.last_id : ""})? Numbers a customer already registered are kept. This can't be undone.`}>
                Delete
              </ConfirmButton>
            </form>
          </div>
        ))}
      </div>
    </div>
  );
}
