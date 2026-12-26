import { sql } from "@/lib/db";
import { fulfillConfigured, fulfillAuthed } from "@/lib/fulfillauth";
import { sendTestEmail, testUps } from "@/app/actions/fulfill";
import { upsConfigured } from "@/lib/ups";
import { recentEmailFailures } from "@/lib/email/log";
import { shippoAccountInfo } from "@/lib/shipping";
import { abandonedStats, MAILING_ADDRESS, COMEBACK_CODE } from "@/lib/abandoned";
import { fulfillLogin, fulfillLogout, setOrderStatus, saveOutboundTracking, saveReturnTracking, markReceivedByLab, fulfillAttachResult, buyOutboundLabel, buyReturnLabelForOrder, cancelLabel, refreshTracking, markLabResultsReceived, setOrderClosed } from "@/app/actions/fulfill";
import { getTrackingMany, cleanTracking, carrierFor } from "@/lib/tracking";
import { buildJourney } from "@/lib/journey";
import { processDeliveries } from "@/lib/deliveries";
import { createSocialCodesAction } from "@/app/actions/campaigns";
import { SOCIAL_CODES } from "@/lib/socialCodes";
import { parseShipAddress } from "@/lib/address";
import { orderNumber } from "@/lib/stripe";
import { kvGet } from "@/lib/kv";
import { statusIndex } from "@/lib/status";
import { WORKFLOW, WF, workflowFor } from "@/lib/workflow";
import { labClock } from "@/lib/turnaround";
import { ensureWorkflowColumns } from "@/lib/results";
import { kitByCode } from "@/lib/catalog";
import { recentChats } from "@/lib/chatLog";
import { listLeads, leadCountsByType, LEAD_TYPES, leadTypeLabel } from "@/lib/leads";
import { stripeKeyKind } from "@/lib/stripe";
import { listThreads, threadCounts, getThread, markStaffRead, THREAD_STATUSES } from "@/lib/messages";
import { staffReply, staffSetStatus } from "@/app/actions/messages";
import { listSamples, sampleCounts, SAMPLE_FILTERS } from "@/lib/samples";
import { deleteSampleId } from "@/app/actions/labels";
import ConfirmButton from "@/components/ConfirmButton";
import { staffSetPassword, staffResetLink, staffEmailReset } from "@/app/actions/accounts";
import {
  ensureAffiliateTables, suggestCode, commissionState,
  HOLD_DAYS, MIN_PAYOUT_CENTS, PAYOUT_METHODS, COMMISSION_RATE, CUSTOMER_DISCOUNT_CENTS,
} from "@/lib/affiliates";
import {
  affiliateStripeCheck, approveAffiliate, rejectAffiliate, setAffiliatePaused,
  toggleAffiliateW9, markAffiliatePaid, voidCommission,
} from "@/app/actions/affiliates";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fulfillment — Sacred Sampling Solutions", robots: { index: false } };

const STAGES = ["new", "shipped", "fulfilled"];
const STAGE_LABEL = { new: "New — needs shipping", shipped: "Shipped", fulfilled: "Fulfilled" };
const PILL = { new: "p-warn", shipped: "p-blue", fulfilled: "p-good" };

function money(cents, cur) {
  if (cents == null) return "—";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: (cur || "usd").toUpperCase() }).format(cents / 100);
}
function fmtLong(v) {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d) ? "—" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
}
function fmtShort(v) {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}
function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v).slice(0, 10);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
function upsUrl(t) {
  return `https://www.ups.com/track?loc=en_US&tracknum=${encodeURIComponent(String(t || "").trim())}`;
}
const normEmail = (e) => String(e || "").trim().toLowerCase();

// One tracking cell: a clickable UPS link if we have a number, else a dash.
function TrackLink({ number }) {
  if (!number) return <span className="tk-none">—</span>;
  return (
    <a className="tk-link" href={upsUrl(number)} target="_blank" rel="noopener">
      <span className="tk-num mono">{number}</span>
      <span className="tk-ups">Track on UPS →</span>
    </a>
  );
}

// Six-step order journey: kit out to the customer, sample back to the lab.
function JourneyBar({ journey }) {
  return (
    <ol className="jbar" aria-label="Order progress">
      {journey.steps.map((s) => (
        <li key={s.key} className={`jstep${s.done ? " done" : ""}${s.current ? " current" : ""}${s.error ? " error" : ""}`}>
          <span className="jdot" aria-hidden="true">{s.error ? "!" : s.done ? "✓" : ""}</span>
          <span className="jlbl">{s.label}</span>
          {s.note && <span className="jnote">{s.note}</span>}
        </li>
      ))}
    </ol>
  );
}

const TABS = [["dashboard", "Dashboard"], ["orders", "Orders"], ["samples", "Samples"], ["messages", "Messages"], ["leads", "Leads"], ["accounts", "Accounts"], ["campaigns", "Campaigns"], ["affiliates", "Affiliates"]];

export default async function Fulfillment({ searchParams }) {
  const ok = (searchParams?.ok || "").toString();
  const error = (searchParams?.error || "").toString();
  const tab = (searchParams?.tab || "dashboard").toString();
  const type = (searchParams?.type || "").toString();
  const authed = fulfillAuthed();
  const msgCounts = authed ? await threadCounts() : { unread: 0 };
  const thread = (searchParams?.t || "").toString();
  const q = (searchParams?.q || "").toString();
  const title = tab === "orders" ? "Orders" : tab === "samples" ? "Sample Numbers" : tab === "messages" ? "Messages" : tab === "leads" ? "Leads" : tab === "accounts" ? "Customer Accounts" : tab === "campaigns" ? "Campaigns" : tab === "affiliates" ? "Affiliates" : "Dashboard";

  return (
    <main className="page">
      <div className="wrap" style={{ maxWidth: 1040 }}>
        <div className="page-head" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
          <div>
            <span className="eyebrow">Sacred Sampling · Fulfillment</span>
            <h1>{title}</h1>
          </div>
          {authed && (
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <a className="linkbtn" href="/fulfillment/labels">🏷️ Print QR labels</a>
              <form action={fulfillLogout}><button className="linkbtn" type="submit">Lock</button></form>
            </div>
          )}
        </div>

        {authed && (
          <nav className="ftabs">
            {TABS.map(([k, label]) => (
              <a key={k} className={`ftab${tab === k ? " on" : ""}`} href={`/fulfillment?tab=${k}`}>
                {label}{k === "messages" && msgCounts.unread > 0 && <span className="ftab-badge">{msgCounts.unread}</span>}
              </a>
            ))}
          </nav>
        )}

        {!fulfillConfigured() ? (
          <div className="card">
            <h2>Fulfillment portal not configured</h2>
            <p className="muted mt">Set the <span className="mono">FULFILLMENT_PIN</span> environment variable in Vercel (portal project), then redeploy. You&rsquo;ll also need <span className="mono">STRIPE_SECRET_KEY</span> and <span className="mono">STRIPE_WEBHOOK_SECRET</span> for orders to arrive, and the <span className="mono">orders</span> table created in Neon.</p>
          </div>
        ) : !authed ? (
          <div className="card" style={{ maxWidth: 420 }}>
            <h2 style={{ marginBottom: 6 }}>Enter fulfillment PIN</h2>
            <p className="muted" style={{ marginBottom: 16 }}>Access is restricted to staff.</p>
            {error && <div className="alert alert-error">{error}</div>}
            <form action={fulfillLogin}>
              <div className="field">
                <label>PIN</label>
                <input name="pin" type="password" inputMode="numeric" autoComplete="off" required />
              </div>
              <button className="btn btn-primary btn-block" type="submit">Unlock</button>
            </form>
          </div>
        ) : tab === "orders" ? (
          <OrdersView ok={ok} error={error} st={(searchParams?.st || "").toString()} />
        ) : tab === "samples" ? (
          <SamplesView filter={type} q={q} ok={ok} error={error} />
        ) : tab === "messages" ? (
          <MessagesView status={type} thread={thread} ok={ok} error={error} />
        ) : tab === "leads" ? (
          <LeadsView type={type} ok={ok} error={error} />
        ) : tab === "accounts" ? (
          <AccountsView q={q} link={(searchParams?.link || "").toString()} ok={ok} error={error} />
        ) : tab === "campaigns" ? (
          <CampaignsView ok={ok} error={error} />
        ) : tab === "affiliates" ? (
          <AffiliatesView ok={ok} error={error} />
        ) : (
          <DashboardView ok={ok} error={error} />
        )}
      </div>
    </main>
  );
}

async function OrdersView({ ok, error, st }) {
  // Self-heal the optional tracking + label columns (idempotent).
  try {
    await sql`alter table orders add column if not exists tracking_number text`;
    await sql`alter table orders add column if not exists outbound_label_url text`;
    await sql`alter table orders add column if not exists return_tracking_number text`;
    await sql`alter table orders add column if not exists return_label_url text`;
  } catch {}
  try { await ensureWorkflowColumns(); } catch {}
  // Newly delivered kits: mark them and send the "your kit arrived" email (once).
  await processDeliveries();

  let orders;
  try {
    orders = await sql`
        select id, stripe_session_id, email, customer_name, amount_total, currency,
               kit_name, quantity, ship_name, ship_address, phone, status, created_at, shipped_at,
               tracking_number, outbound_label_url, return_tracking_number, return_label_url, closed_at
        from orders
        order by case status when 'new' then 0 when 'shipped' then 1 else 2 end, created_at desc`;
  } catch {
    orders = await sql`
        select id, stripe_session_id, email, customer_name, amount_total, currency,
               kit_name, quantity, ship_name, ship_address, phone, status, created_at, shipped_at,
               null as tracking_number, null as outbound_label_url, null as return_tracking_number, null as return_label_url, null as closed_at
        from orders
        order by case status when 'new' then 0 when 'shipped' then 1 else 2 end, created_at desc`;
  }

  // Customer-side progress: registrations (return tracking, training) keyed by email.
  let regsByEmail = new Map();
  try {
    const regs = await sql`
      select r.sample_id, r.email, r.status, r.kit_panel, r.kit_code, r.coc_url, r.tracking_number, r.lab_report_pdf,
             r.lab_received_at, r.lab_results_at, r.results_released_at, r.results_emailed_at, r.results_email_opened_at,
             r.results_viewed_at, r.results_last_viewed_at, r.results_view_count, r.results_downloaded_at,
             exists(select 1 from training_acknowledgments t where t.sample_id = r.sample_id) as trained
      from sample_registrations r`;
    for (const r of regs) {
      const k = normEmail(r.email);
      if (!k) continue;
      if (!regsByEmail.has(k)) regsByEmail.set(k, []);
      regsByEmail.get(k).push(r);
    }
  } catch {
    regsByEmail = new Map();
  }

  // Labels customers bought themselves (portal /shipping page), by sample ID.
  const custLabels = new Map();
  try {
    const sh = await sql`select distinct on (sample_id) sample_id, tracking, label_url from shipments order by sample_id, created_at desc`;
    for (const r of sh) custLabels.set(r.sample_id, r);
  } catch {}

  // Resolve the customer-facing order number (matches /orders) via KV; fall back to SSO-<id>.
  const numbers = await Promise.all(
    orders.map(async (o) => {
      const kv = await kvGet(`order:sid:${o.stripe_session_id}`);
      return kv || orderNumber(o.id);
    })
  );

  const counts = { new: 0, shipped: 0, fulfilled: 0 };
  for (const o of orders) counts[o.status] = (counts[o.status] || 0) + 1;

  // Live UPS status for both legs (cached; delivered packages never re-checked).
  const returnRegFor = (o) => {
    const regs = regsByEmail.get(normEmail(o.email)) || [];
    return regs.find((r) => r.tracking_number) || regs[0] || null;
  };
  const backNo = (o) => returnRegFor(o)?.tracking_number || o.return_tracking_number || "";
  const live = await getTrackingMany(
    orders.flatMap((o) => [o.tracking_number, backNo(o)]).filter(Boolean)
  );
  const journeys = orders.map((o) => {
    const reg = returnRegFor(o);
    const bn = backNo(o);
    return buildJourney({
      order: o,
      out: o.tracking_number ? live.get(cleanTracking(o.tracking_number)) || null : null,
      reg,
      back: bn ? live.get(cleanTracking(bn)) || null : null,
    });
  });
  // Workflow status (color), lab clock and priority for each order.
  const now = new Date();
  const wfs = [];
  for (const o of orders) {
    const reg = returnRegFor(o);
    const bn = backNo(o);
    const backRow = bn ? live.get(cleanTracking(bn)) || null : null;
    const wf = workflowFor({ order: o, reg, backLive: backRow?.status });
    // Backfill a missing lab-receipt date (UPS delivery date, else today) so the clock can run.
    if (reg && !reg.lab_received_at && (wf.key === "lab" || wf.key === "report")) {
      const when = backRow?.status === "DELIVERED" && backRow.status_date ? new Date(backRow.status_date) : now;
      reg.lab_received_at = when;
      try { await sql`update sample_registrations set lab_received_at=${when.toISOString()} where sample_id=${reg.sample_id} and lab_received_at is null`; } catch {}
    }
    const kitMeta = reg ? kitByCode(reg.kit_code) : null;
    const clock = reg ? labClock({ receivedAt: reg.lab_received_at, resultsAt: reg.lab_results_at, code: reg.kit_code, matrix: kitMeta?.matrix, now }) : null;
    wfs.push({ wf, clock, reg });
  }
  const wfCounts = Object.fromEntries(WORKFLOW.map((w) => [w.key, 0]));
  wfs.forEach(({ wf }) => { wfCounts[wf.key]++; });
  const overdueCount = wfs.filter(({ wf, clock }) => wf.key === "lab" && clock?.level === "late").length;
  // Priority: action needed first (fulfill, report, overdue lab), completed last.
  const orderIdx = orders.map((o, i) => i).filter((i) => !st || wfs[i].wf.key === st);
  orderIdx.sort((a, b) => {
    const ra = wfs[a].wf.rank - (wfs[a].clock?.level === "late" && wfs[a].wf.key === "lab" ? 1.5 : 0);
    const rb = wfs[b].wf.rank - (wfs[b].clock?.level === "late" && wfs[b].wf.key === "lab" ? 1.5 : 0);
    return ra - rb || new Date(orders[b].created_at) - new Date(orders[a].created_at);
  });
  const deliveredCount = journeys.filter((j) => j.delivered).length;

  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="wf-summary">
        {WORKFLOW.map((w) => (
          <a key={w.key} className={`wf-count wf-${w.key}${st === w.key ? " on" : ""}`} href={st === w.key ? "/fulfillment?tab=orders" : `/fulfillment?tab=orders&st=${w.key}`}
             style={{ "--wf-head": w.head, "--wf-body": w.body, "--wf-accent": w.accent }}>
            <div className="os-n">{wfCounts[w.key]}</div>
            <div className="os-l">{w.label}</div>
            {w.key === "lab" && overdueCount > 0 && <div className="wf-alert">{overdueCount} overdue</div>}
          </a>
        ))}
      </div>
      {st && <div className="wf-filter">Showing <b>{WF[st]?.label}</b> · <a href="/fulfillment?tab=orders">Show all orders ({orders.length})</a></div>}

      {orders.length === 0 ? (
        <div className="card"><p className="muted">No orders yet. Paid Stripe checkouts will appear here automatically.</p></div>
      ) : (
        <div className="ord-list">
          {orderIdx.map((i) => {
            const o = orders[i];
            const { wf, clock } = wfs[i];
            const ro = wf.key === "complete";
            const regs = regsByEmail.get(normEmail(o.email)) || [];
            const returnReg = regs.find((r) => r.tracking_number) || regs[0] || null;
            const returnTracking = returnReg?.tracking_number || o.return_tracking_number || "";
            const custLabel = returnReg ? custLabels.get(returnReg.sample_id) || null : null;
            const returnLabelUrl = o.return_label_url || custLabel?.label_url || "";
            const returnLabelTracking = o.return_label_url ? (o.return_tracking_number || "") : (custLabel?.tracking || "");
            const shipTo = parseShipAddress(o.ship_address);
            return (
              <details className={`ocard wf-card wf-${wf.key}`} key={o.id} open={!ro}
                       style={{ "--wf-head": wf.head, "--wf-body": wf.body, "--wf-accent": wf.accent }}>
                {/* Header */}
                <summary className="ocard-head">
                  <div className="ocard-id">
                    <span className="mono ocard-no">{numbers[i]}</span>
                    <span className="wf-badge">{ro ? "✓ " : ""}{wf.label}</span>
                    {wf.key === "lab" && clock && !clock.done && (
                      <span className={`tat-chip tat-${clock.level}`}>Day {clock.days} of {clock.total}</span>
                    )}
                    {ro && <span className="sub">{o.customer_name || o.email || ""}</span>}
                  </div>
                  <div className="ocard-meta">
                    <span>{fmtDate(o.created_at)}</span>
                    <span className="ocard-amt">{money(o.amount_total, o.currency)}</span>
                    {ro && <span className="wf-expand">Details ▾</span>}
                  </div>
                </summary>

                {clock && (wf.key === "lab" || clock.done) && (
                  <div className={`tat tat-${clock.level}`}>
                    <div className="tat-title">
                      {clock.done
                        ? `Lab turnaround · ${clock.days} ${clock.business ? "business " : ""}day${clock.days === 1 ? "" : "s"} (expected ${clock.total})`
                        : `At Laboratory · Day ${clock.days} of ${clock.total}${clock.business ? " business days" : " days"}`}
                      {!clock.done && clock.level === "late" && <span className="tat-flag"> · {clock.overdue} day{clock.overdue === 1 ? "" : "s"} overdue — follow up with the lab</span>}
                      {!clock.done && clock.level === "soon" && <span className="tat-flag"> · due {clock.remaining <= 0 ? "today" : `in ${clock.remaining} day${clock.remaining === 1 ? "" : "s"}`}</span>}
                    </div>
                    <div className="tat-grid">
                      <span><b>Lab received:</b> {fmtLong(clock.receivedAt)}</span>
                      {clock.done
                        ? <span><b>Results received:</b> {fmtLong(clock.endedAt)}</span>
                        : <span><b>Awaiting results:</b> {clock.days} day{clock.days === 1 ? "" : "s"}</span>}
                      <span><b>Expected results:</b> {fmtLong(clock.expectedAt)}</span>
                      {!clock.done && clock.level !== "late" && <span><b>Remaining:</b> {Math.max(0, clock.remaining)} day{clock.remaining === 1 ? "" : "s"}</span>}
                    </div>
                  </div>
                )}

                <JourneyBar journey={journeys[i]} />

                {/* Body grid */}
                <div className="ocard-grid">
                  <div className="ob">
                    <div className="ob-k">Customer</div>
                    <div className="ob-v">{o.customer_name || "—"}</div>
                    {o.email && <div className="sub">{o.email}</div>}
                    {o.phone && <div className="sub">{o.phone}</div>}
                  </div>
                  <div className="ob">
                    <div className="ob-k">Kit</div>
                    <div className="ob-v">{o.kit_name || "—"}</div>
                  </div>
                  <div className="ob">
                    <div className="ob-k">Ship to</div>
                    <div className="ob-v">{o.ship_name || "—"}</div>
                    {o.ship_address && <div className="sub">{o.ship_address}</div>}
                  </div>
                </div>

                {ro && (
                  <div className="ocard-track">
                    <div className="ot ot-out">
                      <div className="ot-k">📦 To customer <span className="ot-dir">(outbound)</span></div>
                      {o.tracking_number ? <TrackLink number={o.tracking_number} /> : <div className="sub">No tracking recorded</div>}
                      {o.outbound_label_url && <a className="linkbtn" href={o.outbound_label_url} target="_blank" rel="noopener">View label</a>}
                    </div>
                    <div className="ot ot-lab">
                      <div className="ot-k">🧪 To lab <span className="ot-dir">(return)</span></div>
                      {returnTracking ? <TrackLink number={returnTracking} /> : <div className="sub">No return tracking recorded</div>}
                      {returnLabelUrl && <a className="linkbtn" href={returnLabelUrl} target="_blank" rel="noopener">View label</a>}
                    </div>
                  </div>
                )}
                {/* Tracking: two legs */}
                {!ro && <div className="ocard-track">
                  <div className="ot ot-out">
                    <div className="ot-k">📦 To customer <span className="ot-dir">(outbound)</span></div>
                    {o.outbound_label_url && (
                      <div className="lbl-actions">
                        <a className="btn btn-primary btn-sm" href={o.outbound_label_url} target="_blank" rel="noopener">🖨️ Print UPS Label</a>
                        <form action={cancelLabel}>
                          <input type="hidden" name="leg" value="outbound" />
                          <input type="hidden" name="order_id" value={o.id} />
                          <input type="hidden" name="tracking" value={o.tracking_number || ""} />
                          <input type="hidden" name="label_url" value={o.outbound_label_url} />
                          <ConfirmButton className="btn btn-ghost btn-sm" message={`Cancel this outbound label${o.tracking_number ? ` (${o.tracking_number})` : ""}? It will be refunded in Shippo and removed so you can buy a new one.`}>✕ Cancel Label</ConfirmButton>
                        </form>
                      </div>
                    )}
                    {o.tracking_number ? (
                      <TrackLink number={o.tracking_number} />
                    ) : (
                      <details className="prog-attach">
                        <summary>🏷️ Buy UPS label</summary>
                        <form action={buyOutboundLabel} className="lblform">
                          <input type="hidden" name="id" value={o.id} />
                          <input className="ot-input" name="name" defaultValue={o.ship_name || ""} placeholder="Full name" />
                          <input className="ot-input" name="street1" defaultValue={shipTo.street1} placeholder="Street address" />
                          <input className="ot-input" name="street2" defaultValue={shipTo.street2} placeholder="Apt / unit (optional)" />
                          <div className="lblrow">
                            <input className="ot-input" name="city" defaultValue={shipTo.city} placeholder="City" />
                            <input className="ot-input" name="state" defaultValue={shipTo.state} placeholder="ST" maxLength={2} style={{ maxWidth: 58 }} />
                            <input className="ot-input" name="zip" defaultValue={shipTo.zip} placeholder="ZIP" style={{ maxWidth: 92 }} />
                          </div>
                          <input className="ot-input" name="phone" defaultValue={o.phone || ""} placeholder="Phone (optional)" />
                          <button className="btn btn-primary btn-sm" type="submit">Buy UPS label →</button>
                        </form>
                      </details>
                    )}
                    <form action={saveOutboundTracking} className="ot-form">
                      <input type="hidden" name="id" value={o.id} />
                      <input className="ot-input mono" name="tracking" defaultValue={o.tracking_number || ""} placeholder={o.tracking_number ? "1Z…" : "…or paste UPS tracking #"} />
                      <button className="btn btn-ghost btn-sm" type="submit">{o.tracking_number ? "Update" : "Save"}</button>
                    </form>
                  </div>
                  <div className="ot ot-lab">
                    <div className="ot-k">🧪 To lab <span className="ot-dir">(return)</span></div>
                    {returnLabelUrl && (
                      <div className="lbl-actions">
                        <a className="btn btn-primary btn-sm" href={returnLabelUrl} target="_blank" rel="noopener">🖨️ Print Return Label</a>
                        <form action={cancelLabel}>
                          <input type="hidden" name="leg" value="return" />
                          <input type="hidden" name="order_id" value={o.id} />
                          {returnReg && <input type="hidden" name="sample_id" value={returnReg.sample_id} />}
                          <input type="hidden" name="tracking" value={returnLabelTracking} />
                          <input type="hidden" name="label_url" value={returnLabelUrl} />
                          <ConfirmButton className="btn btn-ghost btn-sm" message={`Cancel this return label${returnLabelTracking ? ` (${returnLabelTracking})` : ""}? It will be refunded in Shippo and removed so a new one can be made.`}>✕ Cancel Label</ConfirmButton>
                        </form>
                        {custLabel && !o.return_label_url && <div className="sub" style={{ width: "100%" }}>Made by the customer in their portal.</div>}
                      </div>
                    )}
                    {returnTracking && <TrackLink number={returnTracking} />}
                    {!returnLabelUrl && (
                      <details className="prog-attach">
                        <summary>🏷️ Buy return label (customer → lab)</summary>
                        <form action={buyReturnLabelForOrder} className="lblform">
                          <input type="hidden" name="id" value={o.id} />
                          {returnReg && <input type="hidden" name="sample_id" value={returnReg.sample_id} />}
                          <div className="sub">Return from (the customer&rsquo;s address):</div>
                          <input className="ot-input" name="name" defaultValue={o.ship_name || o.customer_name || ""} placeholder="Full name" />
                          <input className="ot-input" name="street1" defaultValue={shipTo.street1} placeholder="Street address" />
                          <input className="ot-input" name="street2" defaultValue={shipTo.street2} placeholder="Apt / unit (optional)" />
                          <div className="lblrow">
                            <input className="ot-input" name="city" defaultValue={shipTo.city} placeholder="City" />
                            <input className="ot-input" name="state" defaultValue={shipTo.state} placeholder="ST" maxLength={2} style={{ maxWidth: 58 }} />
                            <input className="ot-input" name="zip" defaultValue={shipTo.zip} placeholder="ZIP" style={{ maxWidth: 92 }} />
                          </div>
                          <input className="ot-input" name="phone" defaultValue={o.phone || ""} placeholder="Phone (optional)" />
                          <button className="btn btn-primary btn-sm" type="submit">Buy return label →</button>
                          <div className="sub">Goes to {/asbestos/i.test(o.kit_name || "") ? "LIAL (asbestos)" : /air|badge|no2|no₂/i.test(o.kit_name || "") ? "AT Labs (air)" : "LIAL (water)"}. Print it, or email/text the link to the customer.</div>
                        </form>
                      </details>
                    )}
                    <form action={saveReturnTracking} className="ot-form">
                      {returnReg ? <input type="hidden" name="sample_id" value={returnReg.sample_id} /> : <input type="hidden" name="order_id" value={o.id} />}
                      <input className="ot-input mono" name="tracking" defaultValue={returnTracking} placeholder="…or paste return tracking #" />
                      <button className={`btn btn-sm ${returnTracking ? "btn-ghost" : "btn-primary"}`} type="submit">{returnTracking ? "Update" : "Save"}</button>
                    </form>
                    {returnReg && (
                      <>
                        <div className="ot-or">or</div>
                        {statusIndex(returnReg.status) >= 4 ? (
                          <div className="ot-received">✓ Received by lab</div>
                        ) : (
                          <form action={markReceivedByLab}>
                            <input type="hidden" name="sample_id" value={returnReg.sample_id} />
                            <button className="btn btn-ghost btn-sm" type="submit">✓ Mark received by lab</button>
                          </form>
                        )}
                      </>
                    )}
                    {!returnReg && <div className="sub">Kit not registered yet — tracking is saved on the order and the progress bar follows it.</div>}
                  </div>
                </div>

                }

                {/* Customer progress */}
                <div className="ocard-prog">
                  <div className="ot-k">Customer progress</div>
                  {regs.length === 0 ? (
                    <div className="sub">No kit registered yet for this email.</div>
                  ) : (
                    <div className="prog-rows">
                      {regs.map((r) => {
                        const released = statusIndex(r.status) >= 6;
                        return (
                          <div className="prog-item" key={r.sample_id}>
                            <div className="prog-row">
                              <span className="mono prog-sid">{r.sample_id}</span>
                              <span className="prog-badges">
                                <span className="badge on">Registered</span>
                                <span className={`badge ${r.coc_url ? "on" : "off"}`}>{r.coc_url ? "COC ✓" : "COC —"}</span>
                                <span className={`badge ${r.trained ? "on" : "off"}`}>{r.trained ? "Trained ✓" : "Training —"}</span>
                                <span className={`badge ${released ? "on" : "off"}`}>{released ? "Results ✓" : "Results —"}</span>
                              </span>
                              <span className="prog-status">{r.status}</span>
                            </div>
                            {released && (
                              <div className="ms-row">
                                {[
                                  ["Released", r.results_released_at],
                                  ["Email sent", r.results_emailed_at],
                                  ["Email opened", r.results_email_opened_at],
                                  ["Viewed in portal", r.results_viewed_at],
                                  ["PDF downloaded", r.results_downloaded_at],
                                ].map(([lbl, at]) => (
                                  <span key={lbl} className={`ms ${at ? "on" : ""}`} title={at ? new Date(at).toLocaleString("en-US", { timeZone: "America/New_York" }) : "Not yet"}>
                                    <i>{at ? "✓" : "○"}</i>{lbl}{at ? ` · ${fmtShort(at)}` : ""}
                                  </span>
                                ))}
                                {r.results_view_count > 1 && <span className="sub">Viewed {r.results_view_count}×{r.results_last_viewed_at ? `, last ${fmtShort(r.results_last_viewed_at)}` : ""}</span>}
                              </div>
                            )}
                            {!ro && !released && statusIndex(r.status) >= 4 && !r.lab_results_at && (
                              <form action={markLabResultsReceived} className="inlineform" style={{ margin: "4px 0" }}>
                                <input type="hidden" name="sample_id" value={r.sample_id} />
                                <button className="btn btn-ghost btn-sm" type="submit">✓ Lab results received</button>
                              </form>
                            )}
                            {ro ? (
                              r.lab_report_pdf ? <a className="btn btn-ghost btn-sm" href={r.lab_report_pdf} target="_blank" rel="noopener">📄 View Results</a> : null
                            ) : (
                            <details className="prog-attach">
                              <summary>📄 {released ? "Replace results" : "Attach results & release"}</summary>
                              <form action={fulfillAttachResult} className="attach-form">
                                <input type="hidden" name="sample_id" value={r.sample_id} />
                                <input type="file" name="file" accept="application/pdf,.pdf" />
                                <input className="ot-input" name="summary" placeholder="Plain-English summary (optional)" />
                                <button className="btn btn-primary btn-sm" type="submit">Attach &amp; release →</button>
                              </form>
                              <div className="sub">Uploads the PDF and marks this sample <b>Results Ready</b> — the customer sees it on their results page. PDFs up to 4.5 MB; for bigger files paste a hosted URL in the Lab Portal.</div>
                            </details>
                            )}
                            {!ro && released && r.lab_report_pdf && <a className="linkbtn" href={r.lab_report_pdf} target="_blank" rel="noopener">📄 View Results</a>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="ocard-actions">
                  {(carrierFor(o.tracking_number) || carrierFor(returnTracking)) ? (
                    <form action={refreshTracking} className="inlineform" title="Ask UPS for the latest status now">
                      {carrierFor(o.tracking_number) && <input type="hidden" name="number" value={o.tracking_number} />}
                      {carrierFor(returnTracking) && <input type="hidden" name="number" value={returnTracking} />}
                      <button className="linkbtn" type="submit">↻ Check UPS now</button>
                    </form>
                  ) : <span />}
                  <div className="btnrow">
                    {wf.key === "report" && regs.length > 0 && regs.every((r) => statusIndex(r.status) >= 6) && (
                      <form action={setOrderClosed} className="inlineform">
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="close" value="1" />
                        <button className="btn btn-primary btn-sm wf-complete-btn" type="submit">✓ Mark Completed</button>
                      </form>
                    )}
                    {ro && (
                      <form action={setOrderClosed} className="inlineform">
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="close" value="0" />
                        <button className="btn btn-ghost btn-sm" type="submit">Reopen Order</button>
                      </form>
                    )}
                    {!ro && o.status === "new" && (
                      <form action={setOrderStatus} className="ship-form">
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="status" value="shipped" />
                        <input className="ot-input mono" name="tracking" placeholder="UPS # (optional)" />
                        <button className="btn btn-primary btn-sm" type="submit">Mark shipped</button>
                      </form>
                    )}
                    {!ro && o.status === "shipped" && (
                      <>
                        <form action={setOrderStatus} className="inlineform">
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="status" value="fulfilled" />
                          <button className="btn btn-primary btn-sm" type="submit">Mark fulfilled</button>
                        </form>
                        <form action={setOrderStatus} className="inlineform">
                          <input type="hidden" name="id" value={o.id} />
                          <input type="hidden" name="status" value="new" />
                          <button className="btn btn-ghost btn-sm" type="submit">Reopen</button>
                        </form>
                      </>
                    )}
                    {!ro && o.status === "fulfilled" && (
                      <form action={setOrderStatus} className="inlineform">
                        <input type="hidden" name="id" value={o.id} />
                        <input type="hidden" name="status" value="shipped" />
                        <button className="btn btn-ghost btn-sm" type="submit">Reopen</button>
                      </form>
                    )}
                  </div>
                </div>
              </details>
            );
          })}
        </div>
      )}
    </>
  );
}

// ── Dashboard tab ───────────────────────────────────────────────────────────
async function DashboardView({ ok, error }) {
  const ordersByStatus = {};
  let totalOrders = 0, revenueCents = 0, customers = 0, samples = 0, resultsReady = 0;
  try {
    const rows = await sql`select status, count(*)::int n, coalesce(sum(amount_total),0)::bigint rev from orders group by status`;
    for (const r of rows) { ordersByStatus[r.status] = r.n; totalOrders += r.n; revenueCents += Number(r.rev || 0); }
  } catch {}
  try { const r = await sql`select count(distinct lower(email))::int n from orders where email is not null`; customers = r[0]?.n || 0; } catch {}
  try { const r = await sql`select count(*)::int n from sample_registrations`; samples = r[0]?.n || 0; } catch {}
  try { const r = await sql`select count(*)::int n from sample_registrations where status='Results Ready'`; resultsReady = r[0]?.n || 0; } catch {}
  const leadCounts = await leadCountsByType();
  const totalLeads = Object.values(leadCounts).reduce((a, b) => a + b, 0);

  let recentOrders = [];
  try { recentOrders = await sql`select id, customer_name, email, kit_name, amount_total, currency, status, created_at from orders order by created_at desc limit 6`; } catch {}
  const recentLeads = (await listLeads()).slice(0, 6);
  const mc = await threadCounts();
  const emailFails = await recentEmailFailures(7);
  const resendSet = !!process.env.RESEND_API_KEY;
  const ship = await shippoAccountInfo();

  const card = (n, label, href) => (
    <a className="os-card" href={href} style={{ textDecoration: "none" }}>
      <div className="os-n">{n}</div><div className="os-l">{label}</div>
    </a>
  );

  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}

      <div className={`card email-health${emailFails.length || !resendSet ? " bad" : ""}`}>
        <div className="eh-row">
          <div>
            <div className="sh">Email delivery</div>
            <p className="muted" style={{ fontSize: ".86rem", margin: "4px 0 0" }}>
              {!resendSet
                ? "RESEND_API_KEY is not set in Vercel (portal project), so no customer emails are being sent."
                : emailFails.length
                  ? `${emailFails.length} email${emailFails.length === 1 ? "" : "s"} failed in the last 7 days. Latest reason below.`
                  : "No failed emails in the last 7 days. Password resets, account setup and replies are going out."}
            </p>
          </div>
          <form action={sendTestEmail}><button className="btn btn-ghost btn-sm" type="submit">Send Test Email</button></form>
        </div>
        {emailFails.length > 0 && (
          <ul className="eh-list">
            {emailFails.slice(0, 5).map((f) => (
              <li key={f.id}><b>{f.kind || "email"}</b> to <span className="mono">{f.to_email || "—"}</span> · {fmtDate(f.created_at)} · {f.status ? `HTTP ${f.status}: ` : ""}{f.error}</li>
            ))}
          </ul>
        )}
      </div>
      <div className={`card email-health${!ship.set || ship.error || ship.kind !== "live" ? " bad" : ""}`}>
        <div className="eh-row">
          <div>
            <div className="sh">Shipping</div>
            <p className="muted" style={{ fontSize: ".86rem", margin: "4px 0 0" }}>
              {upsConfigured()
                ? <><b>Direct UPS connected</b> (account ending <span className="mono">…{(process.env.UPS_ACCOUNT_NUMBER || "").trim().slice(-3)}</span>). Labels are bought straight from UPS; Shippo is not used.</>
                : "Direct UPS is not set up yet (add UPS_CLIENT_ID, UPS_CLIENT_SECRET and UPS_ACCOUNT_NUMBER in Vercel). Labels go through Shippo until then."}
            </p>
          </div>
          {upsConfigured() && <form action={testUps}><button className="btn btn-ghost btn-sm" type="submit">Test UPS Connection</button></form>}
        </div>
        <div className="sh" style={{ marginTop: 12 }}>Shippo</div>
        <p className="muted" style={{ fontSize: ".86rem", margin: "4px 0 0" }}>
          {!ship.set
            ? "SHIPPO_API_TOKEN is not set in Vercel (portal project), so labels can't be bought."
            : <>Using a <b>{ship.kind === "live" ? "LIVE" : ship.kind === "test" ? "TEST (no real labels)" : "unrecognized"}</b> Shippo token ending in <span className="mono">…{ship.last4}</span>. To find the account: log in to Shippo → Settings → API and look for the token ending in those 4 characters.</>}
        </p>
        {ship.error && <p className="muted" style={{ fontSize: ".86rem", margin: "6px 0 0" }}>Shippo said: {ship.error}</p>}
        {ship.carriers?.length > 0 && (
          <ul className="eh-list">
            {ship.carriers.filter((c) => c.code.toLowerCase() === "ups" || /^UPS$/i.test(c.carrier)).map((c, i) => (
              <li key={i}><b>{c.carrier}</b>{c.accountId ? <> · account <span className="mono">{c.accountId}</span></> : null}{c.shippoAccount ? " · Shippo's discounted account" : " · your own carrier account"} · {c.active ? "active" : "inactive"}
              </li>
            ))}
          </ul>
        )}
      </div>
      {mc.open > 0 && (
        <a className="msg-banner" href="/fulfillment?tab=messages&type=open">
          <b>{mc.open} message{mc.open === 1 ? "" : "s"} waiting for a reply</b>{mc.unread > 0 ? ` · ${mc.unread} unread` : ""} <span aria-hidden="true">→</span>
        </a>
      )}
      <div className="ord-summary">
        {card(ordersByStatus.new || 0, "New — to ship", "/fulfillment?tab=orders")}
        {card(totalOrders, "Total orders", "/fulfillment?tab=orders")}
        {card(customers, "Customers", "/fulfillment?tab=leads&type=customer")}
        {card(totalLeads, "Leads captured", "/fulfillment?tab=leads")}
      </div>
      <div className="ord-summary">
        {card(money(revenueCents, "usd"), "Revenue (all orders)", "/fulfillment?tab=orders")}
        {card(samples, "Registered kits", "/fulfillment?tab=orders")}
        {card(resultsReady, "Results ready", "/fulfillment?tab=orders")}
        {card(ordersByStatus.shipped || 0, "Shipped", "/fulfillment?tab=orders")}
      </div>

      <div className="two-col">
        <div className="card">
          <div className="section-row"><div className="sh">Recent orders</div><a className="btn btn-ghost btn-sm" href="/fulfillment?tab=orders">All orders →</a></div>
          {recentOrders.length === 0 ? <p className="muted">No orders yet.</p> : (
            <div className="dash-list">
              {recentOrders.map((o) => (
                <div className="dash-row" key={o.id}>
                  <div><div className="dr-main">{o.customer_name || o.email || "—"}</div><div className="dr-sub">{o.kit_name || "—"}</div></div>
                  <div className="dr-right"><span className={`pill ${PILL[o.status] || "p-blue"}`}>{o.status}</span><span className="dr-amt">{money(o.amount_total, o.currency)}</span></div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <div className="section-row"><div className="sh">Recent leads</div><a className="btn btn-ghost btn-sm" href="/fulfillment?tab=leads">All leads →</a></div>
          {recentLeads.length === 0 ? <p className="muted">No leads captured yet. New newsletter, affiliate &amp; contact submissions land here.</p> : (
            <div className="dash-list">
              {recentLeads.map((l) => (
                <div className="dash-row" key={l.id}>
                  <div><div className="dr-main">{l.name || l.email || l.phone || "—"}</div><div className="dr-sub">{leadTypeLabel(l.type)}{l.email ? ` · ${l.email}` : ""}</div></div>
                  <div className="dr-right"><span className="dr-sub">{fmtDate(l.created_at)}</span></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ── Samples tab: every Sample ID issued on labels or registered by a customer ─
async function AccountsView({ q, link, ok, error }) {
  let rows = [];
  try {
    const like = `%${q.trim().toLowerCase()}%`;
    rows = q.trim()
      ? await sql`select id, name, email, created_at from users where lower(email) like ${like} or lower(name) like ${like} order by created_at desc limit 100`
      : await sql`select id, name, email, created_at from users order by created_at desc limit 100`;
  } catch {}
  return (
    <>
      {ok && <div className="alert alert-ok">{ok}{link && <div style={{ marginTop: 8 }}><input readOnly value={link} className="mono" style={{ width: "100%" }} aria-label="Reset link" /></div>}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="card" style={{ marginBottom: 14 }}>
        <p className="muted" style={{ fontSize: ".88rem", margin: 0 }}>
          Find an account, then either <b>set a new password</b> right here (tell the customer what it is), <b>get a reset link</b> to copy into a text or email, or <b>email the reset link</b> to them.
        </p>
      </div>
      <div className="smp-bar">
        <form className="smp-search" action="/fulfillment" method="get">
          <input type="hidden" name="tab" value="accounts" />
          <input type="search" name="q" defaultValue={q} placeholder="Search email or name" aria-label="Search accounts" />
          <button className="btn btn-ghost btn-sm" type="submit">Search</button>
        </form>
      </div>
      {!rows.length ? (
        <div className="card"><p className="muted">{q ? `No accounts match “${q}”.` : "No customer accounts yet."}</p></div>
      ) : (
        <div className="card lead-card smp-card">
          <table className="leadtable smp-table">
            <thead><tr><th>Account</th><th>Created</th><th>Set New Password</th><th>Reset Link</th></tr></thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>{u.name || "—"}<div className="mono smp-email">{u.email}</div></td>
                  <td>{fmtDate(u.created_at)}</td>
                  <td>
                    <form action={staffSetPassword} style={{ display: "flex", gap: 6 }}>
                      <input type="hidden" name="id" value={u.id} />
                      <input type="hidden" name="q" value={q} />
                      <input name="password" type="text" minLength={8} required placeholder="8+ characters" autoComplete="off" style={{ minWidth: 120 }} />
                      <button className="btn btn-primary btn-sm" type="submit">Set</button>
                    </form>
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      <form action={staffResetLink}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="q" value={q} /><button className="btn btn-ghost btn-sm" type="submit">Get Link</button></form>
                      <form action={staffEmailReset}><input type="hidden" name="id" value={u.id} /><input type="hidden" name="q" value={q} /><button className="btn btn-ghost btn-sm" type="submit">Email It</button></form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

async function SamplesView({ filter, q, ok, error }) {
  const counts = await sampleCounts();
  const rows = await listSamples({ filter, q });
  const qs = (f) => `/fulfillment?tab=samples${f ? `&type=${f}` : ""}${q ? `&q=${encodeURIComponent(q)}` : ""}`;
  const csv = `/fulfillment/samples-csv?${new URLSearchParams({ ...(filter ? { type: filter } : {}), ...(q ? { q } : {}) }).toString()}`;
  const label = { "": `All (${counts.all})`, used: `Used (${counts.used})`, unused: `Not yet registered (${counts.unused})` };
  const here = qs(filter);
  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="smp-bar">
        <nav className="ltabs" style={{ marginBottom: 0 }}>
          {SAMPLE_FILTERS.map(([k]) => (
            <a key={k || "all"} className={`ltab${(filter || "") === k ? " on" : ""}`} href={qs(k)}>{label[k]}</a>
          ))}
        </nav>
        <form className="smp-search" action="/fulfillment" method="get">
          <input type="hidden" name="tab" value="samples" />
          {filter && <input type="hidden" name="type" value={filter} />}
          <input type="search" name="q" defaultValue={q} placeholder="Search sample ID, name or email" aria-label="Search samples" />
          <button className="btn btn-ghost btn-sm" type="submit">Search</button>
        </form>
        <a className="btn btn-ghost btn-sm" href={csv}>Download CSV</a>
      </div>
      {!rows.length ? (
        <div className="card"><p className="muted">{q ? `No sample numbers match “${q}”.` : "No sample numbers yet. They appear here when you print QR labels or a customer registers a kit."}</p></div>
      ) : (
        <div className="card lead-card smp-card">
          <table className="leadtable smp-table">
            <thead><tr><th>Sample ID</th><th>Kit</th><th>Used</th><th>Customer</th><th>Status</th><th>Issued</th><th>Registered</th><th>Return tracking</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sample_id}>
                  <td className="mono">{r.sample_id}</td>
                  <td>{r.kit_panel || r.kit_code || "—"}</td>
                  <td>{r.used ? <span className="pill p-good">Used</span> : <span className="pill smp-unused">Unused</span>}</td>
                  <td>{r.customer_name || "—"}{r.email ? <div className="mono smp-email">{r.email}</div> : null}</td>
                  <td>{r.status || "—"}</td>
                  <td>{fmtDate(r.issued_at)}</td>
                  <td>{fmtDate(r.registered_at)}</td>
                  <td>{r.tracking_number ? <TrackLink number={r.tracking_number} /> : "—"}</td>
                  <td>
                    {r.used ? (
                      <span className="smp-locked" title="Registered by a customer, so it can't be deleted">—</span>
                    ) : (
                      <form action={deleteSampleId}>
                        <input type="hidden" name="sample_id" value={r.sample_id} />
                        <input type="hidden" name="return_to" value={here} />
                        <ConfirmButton className="btn-del" message={`Delete ${r.sample_id}? This can't be undone.`}>Delete</ConfirmButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted" style={{ fontSize: ".82rem", marginTop: 10 }}>
        &ldquo;Issued&rdquo; is when the ID was printed on a QR label sheet; &ldquo;Registered&rdquo; is when a customer activated it. IDs used before label printing existed show only a registered date.
      </p>
    </>
  );
}

// ── Messages tab: customer questions from the website and the portal ─────────
function whenMsg(v) {
  const d = new Date(v);
  return isNaN(d.getTime()) ? "—" : d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
}
const MSG_PILL = { open: "p-warn", answered: "p-blue", closed: "p-good" };

async function MessagesView({ status, thread, ok, error }) {
  const counts = await threadCounts();
  const id = Number(thread || 0);
  const t = id ? await getThread(id) : null;
  if (t && t.unread_staff) await markStaffRead(id);

  if (t) {
    let orders = [];
    if (t.email) { try { orders = await sql`select id, kit_name, status, created_at from orders where lower(email)=lower(${t.email}) order by created_at desc limit 5`; } catch {} }
    return (
      <>
        {ok && <div className="alert alert-ok">{ok}</div>}
        {error && <div className="alert alert-error">{error}</div>}
        <a className="linkbtn" href="/fulfillment?tab=messages">&larr; All messages</a>
        <div className="msg-grid">
          <div className="card msg-thread">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start", flexWrap: "wrap" }}>
              <h2 style={{ margin: 0 }}>{t.subject || "Question"}</h2>
              <span className={`pill ${MSG_PILL[t.status] || ""}`}>{t.status}</span>
            </div>
            <div className="msg-list" style={{ marginTop: 14 }}>
              {t.messages.map((m) => (
                <div key={m.id} className={`msg ${m.sender === "staff" ? "msg-me" : "msg-staff"}`}>
                  <div className="msg-who">{m.sender === "staff" ? "You (Sacred Sampling)" : (t.name || t.email || "Customer")} · {whenMsg(m.created_at)}</div>
                  <div className="msg-body">{m.body}</div>
                </div>
              ))}
            </div>
            <form action={staffReply} className="msg-form">
              <input type="hidden" name="thread_id" value={t.id} />
              <div className="field">
                <label htmlFor="reply">Reply {t.email ? <span className="muted">(emailed to {t.email})</span> : null}</label>
                <textarea id="reply" name="body" rows={5} required maxLength={5000} />
              </div>
              <button className="btn btn-primary" type="submit">Send Reply</button>
            </form>
            <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
              {THREAD_STATUSES.filter(([k]) => k !== t.status).map(([k, label]) => (
                <form key={k} action={staffSetStatus}>
                  <input type="hidden" name="thread_id" value={t.id} />
                  <input type="hidden" name="status" value={k} />
                  <button className="btn btn-ghost btn-sm" type="submit">Mark {label}</button>
                </form>
              ))}
            </div>
          </div>
          <div className="card msg-side">
            <div className="sh">Customer</div>
            <p><b>{t.name || "—"}</b></p>
            {t.email && <p className="mono" style={{ fontSize: ".82rem", wordBreak: "break-all" }}><a href={`mailto:${t.email}`}>{t.email}</a></p>}
            {t.phone && <p>{t.phone}</p>}
            <p className="muted" style={{ fontSize: ".82rem" }}>From: {t.source === "portal" ? "Customer portal" : `Website${t.source ? ` (${t.source})` : ""}`}{t.user_id ? " · has an account" : ""}</p>
            {t.sample_id && <p style={{ marginTop: 8 }}>Sample <span className="mono">{t.sample_id}</span></p>}
            <div className="sh" style={{ marginTop: 14 }}>Recent orders</div>
            {orders.length ? (
              <ul className="msg-orders">
                {orders.map((o) => <li key={o.id}>{o.kit_name || "Order"} · {o.status} · {fmtDate(o.created_at)}</li>)}
              </ul>
            ) : <p className="muted" style={{ fontSize: ".85rem" }}>No orders under this email.</p>}
          </div>
        </div>
      </>
    );
  }

  const total = counts.open + counts.answered + counts.closed;
  const filters = [["", `All (${total})`], ...THREAD_STATUSES.map(([k, label]) => [k, `${label} (${counts[k] || 0})`]), ["chats", "💬 Website chats"]];
  const tabs = (
    <nav className="ltabs">
      {filters.map(([k, label]) => (
        <a key={k || "all"} className={`ltab${(status || "") === k ? " on" : ""}`} href={`/fulfillment?tab=messages${k ? `&type=${k}` : ""}`}>{label}</a>
      ))}
    </nav>
  );
  if (status === "chats") {
    const chats = await recentChats(40);
    return (
      <>
        {tabs}
        <div className="card" style={{ marginBottom: 12 }}>
          <p className="muted" style={{ margin: 0, fontSize: ".9rem" }}>
            Conversations visitors had with the website assistant. You get an email when a new chat starts. When the assistant can&rsquo;t help, the visitor is offered &ldquo;Talk to a person&rdquo;, and their message (with the chat attached) lands in <b>Open</b> above.
          </p>
        </div>
        {!chats.length ? (
          <div className="card"><p className="muted">No website chats yet.</p></div>
        ) : chats.map((c) => (
          <details key={c.id} className="card chat-log">
            <summary>
              <b>{(c.transcript?.find?.((m) => m.role === "user")?.content || "Chat").slice(0, 90)}</b>
              <span className="muted"> · {whenMsg(c.updated_at)} · {Math.ceil((c.transcript?.length || 0) / 2)} question{(c.transcript?.length || 0) > 2 ? "s" : ""}{c.page ? ` · ${c.page}` : ""}</span>
              {c.handed_off && <span className="pill p-warn" style={{ marginLeft: 6 }}>Asked for a person</span>}
            </summary>
            <div className="msg-list" style={{ marginTop: 10 }}>
              {(c.transcript || []).map((m, i) => (
                <div key={i} className={`msg ${m.role === "assistant" ? "msg-me" : "msg-staff"}`}>
                  <div className="msg-who">{m.role === "assistant" ? "Assistant" : "Visitor"}</div>
                  <div className="msg-body">{m.content}</div>
                </div>
              ))}
            </div>
          </details>
        ))}
      </>
    );
  }
  const rows = await listThreads(status || undefined);
  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      {tabs}
      {!rows.length ? (
        <div className="card"><p className="muted">No messages yet. Questions sent from the website&rsquo;s &ldquo;Questions?&rdquo; button and from the customer portal appear here.</p></div>
      ) : (
        <div className="card lead-card">
          <ul className="msg-index">
            {rows.map((r) => (
              <li key={r.id} className={r.unread_staff ? "unread" : ""}>
                <a href={`/fulfillment?tab=messages&t=${r.id}`}>
                  <span className="mi-top">
                    <b>{r.name || r.email || "Customer"}</b>
                    <span className={`pill ${MSG_PILL[r.status] || ""}`}>{r.status}</span>
                    {r.unread_staff && <span className="mi-new">New</span>}
                  </span>
                  <span className="mi-subj">{r.subject || "Question"}{r.sample_id ? ` · ${r.sample_id}` : ""}</span>
                  <span className="mi-last">{String(r.last_body || "").slice(0, 160)}</span>
                  <span className="mi-meta">{r.source === "portal" ? "Portal" : "Website"} · {whenMsg(r.updated_at)}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// ── Leads tab ───────────────────────────────────────────────────────────────
async function LeadsView({ type, ok, error }) {
  const counts = await leadCountsByType();
  const totalLeads = Object.values(counts).reduce((a, b) => a + b, 0);
  let customerCount = 0;
  try { const r = await sql`select count(distinct lower(email))::int n from orders where email is not null`; customerCount = r[0]?.n || 0; } catch {}

  const filters = [
    ["", `All (${totalLeads})`],
    ["customer", `Customers (${customerCount})`],
    ...LEAD_TYPES.map(([k, label]) => [k, `${label} (${counts[k] || 0})`]),
  ];

  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <nav className="ltabs">
        {filters.map(([k, label]) => (
          <a key={k || "all"} className={`ltab${(type || "") === k ? " on" : ""}`} href={`/fulfillment?tab=leads${k ? `&type=${k}` : ""}`}>{label}</a>
        ))}
      </nav>
      {type === "customer" ? <CustomersTable /> : <LeadsTable type={type} />}
    </>
  );
}

async function CustomersTable() {
  let rows = [];
  try {
    rows = await sql`
      select max(customer_name) as name, max(email) as email, max(phone) as phone,
             count(*)::int as orders, coalesce(sum(amount_total),0)::bigint as total, max(created_at) as last
      from orders where email is not null
      group by lower(email) order by last desc limit 500`;
  } catch {}
  if (!rows.length) return <div className="card"><p className="muted">No customers yet.</p></div>;
  return (
    <div className="card lead-card">
      <table className="leadtable">
        <thead><tr><th>Customer</th><th>Email</th><th>Phone</th><th>Orders</th><th>Spent</th><th>Last</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.name || "—"}</td>
              <td className="mono">{r.email || "—"}</td>
              <td>{r.phone || "—"}</td>
              <td>{r.orders}</td>
              <td>{money(Number(r.total || 0), "usd")}</td>
              <td>{fmtDate(r.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function LeadsTable({ type }) {
  const rows = await listLeads(type || undefined);
  if (!rows.length) {
    return (
      <div className="card">
        <p className="muted">No {type ? leadTypeLabel(type).toLowerCase() : "leads"} captured yet. New submissions from the site forms appear here automatically.</p>
      </div>
    );
  }
  return (
    <div className="card lead-card">
      <table className="leadtable">
        <thead><tr><th>Date</th>{!type && <th>Type</th>}<th>Name</th><th>Email</th><th>Phone</th><th>Details</th></tr></thead>
        <tbody>
          {rows.map((l) => (
            <tr key={l.id}>
              <td>{fmtDate(l.created_at)}</td>
              {!type && <td>{leadTypeLabel(l.type)}</td>}
              <td>{l.name || "—"}</td>
              <td className="mono">{l.email || "—"}</td>
              <td>{l.phone || "—"}</td>
              <td>{[l.message, l.ref ? `ref: ${l.ref}` : "", l.source ? `(${l.source})` : "", l.reminded_at ? `reminder sent ${fmtDate(l.reminded_at)}` : ""].filter(Boolean).join(" · ") || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Campaigns tab: coupon/promotion-code performance ────────────────────────
async function CampaignsView({ ok, error }) {
  let rows = [];
  try {
    rows = await sql`
      select upper(promo_code) as code, count(*)::int as orders,
             coalesce(sum(amount_total),0)::bigint as revenue,
             coalesce(sum(discount_total),0)::bigint as discount,
             max(created_at) as last
      from orders where promo_code is not null and promo_code <> ''
      group by upper(promo_code)
      order by orders desc, revenue desc`;
  } catch {}
  const totalOrders = rows.reduce((a, r) => a + r.orders, 0);
  const totalRev = rows.reduce((a, r) => a + Number(r.revenue || 0), 0);
  const ab = await abandonedStats();

  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="card" style={{ marginBottom: 16, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Social post codes</h2>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: ".85rem" }}>
            Creates the {SOCIAL_CODES.length} codes from your social plan in Stripe ($15 off, first order only). Codes that already exist are skipped, so it&rsquo;s safe to click again.
          </p>
        </div>
        <form action={createSocialCodesAction}><button className="btn btn-primary btn-sm" type="submit">Create social codes</button></form>
      </div>
      <div className={`card${MAILING_ADDRESS ? "" : " email-health bad"}`} style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Abandoned-cart reminders</h2>
        {MAILING_ADDRESS ? (
          <p className="muted" style={{ margin: "4px 0 0", fontSize: ".85rem" }}>
            On. Shoppers who enter their email at checkout but don&rsquo;t order get one reminder the next day with code <span className="mono">{COMEBACK_CODE}</span> ($15 off, first order). Last 30 days: <b>{ab.sent}</b> sent, <b>{ab.recovered}</b> ordered afterward.
          </p>
        ) : (
          <p style={{ margin: "4px 0 0", fontSize: ".85rem", color: "#7a271a" }}>
            Paused: marketing emails must include a mailing address. Add <span className="mono">BUSINESS_MAILING_ADDRESS</span> in Vercel (portal project) and redeploy, and reminders start the next day.
          </p>
        )}
        <p className="muted" style={{ margin: "6px 0 0", fontSize: ".8rem" }}>Click <b>Create social codes</b> above once so <span className="mono">{COMEBACK_CODE}</span> exists in Stripe.</p>
      </div>
      <div className="ord-summary">
        <div className="os-card"><div className="os-n">{rows.length}</div><div className="os-l">Codes used</div></div>
        <div className="os-card"><div className="os-n">{totalOrders}</div><div className="os-l">Orders with a code</div></div>
        <div className="os-card"><div className="os-n">{money(totalRev, "usd")}</div><div className="os-l">Revenue from codes</div></div>
      </div>
      {rows.length === 0 ? (
        <div className="card">
          <p className="muted">No coupon redemptions captured yet. When a customer checks out with a promotion code, it shows up here &mdash; code, orders, revenue, and discounts given. (Captured from new orders going forward; match these against the codes in your social-post plan.)</p>
        </div>
      ) : (
        <div className="card lead-card">
          <table className="leadtable">
            <thead><tr><th>Coupon code</th><th>Orders</th><th>Revenue</th><th>Discounts given</th><th>Last used</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="mono"><b>{r.code}</b></td>
                  <td>{r.orders}</td>
                  <td>{money(Number(r.revenue || 0), "usd")}</td>
                  <td>{money(Number(r.discount || 0), "usd")}</td>
                  <td>{fmtDate(r.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ── Affiliates tab: Sacred Partners applications, codes, commissions, payouts ──
async function AffiliatesView({ ok, error }) {
  let apps = [], partners = [], recent = [], dbError = "";
  try {
    await ensureAffiliateTables();
    apps = await sql`select * from affiliates where status='pending' order by created_at asc`;
    partners = await sql`
      select a.*,
        count(c.id) filter (where c.status <> 'void')::int as orders,
        coalesce(sum(c.product_cents) filter (where c.status <> 'void'), 0)::bigint as sales,
        coalesce(sum(c.commission_cents) filter (where c.status='pending' and c.created_at >  now() - make_interval(days => ${HOLD_DAYS})), 0)::bigint as pending,
        coalesce(sum(c.commission_cents) filter (where c.status='pending' and c.created_at <= now() - make_interval(days => ${HOLD_DAYS})), 0)::bigint as payable,
        coalesce(sum(c.commission_cents) filter (where c.status='paid'), 0)::bigint as paid
      from affiliates a left join affiliate_commissions c on c.affiliate_id = a.id
      where a.status in ('approved','paused')
      group by a.id order by payable desc, sales desc, a.approved_at desc`;
    recent = await sql`
      select c.*, a.code from affiliate_commissions c join affiliates a on a.id = c.affiliate_id
      order by c.created_at desc limit 50`;
    for (const a of apps) a.suggested = await suggestCode(a);
  } catch (e) {
    dbError = "Couldn't load affiliate data from the database.";
  }
  const owed = partners.reduce((n, p) => n + Number(p.payable || 0), 0);
  const paidAll = partners.reduce((n, p) => n + Number(p.paid || 0), 0);
  const payoutLabel = (k) => (PAYOUT_METHODS.find(([m]) => m === k) || [k, k || "—"])[1];
  const keyKind = stripeKeyKind();
  const keyOk = keyKind.startsWith("full secret key (live)");

  return (
    <>
      {ok && <div className="alert alert-ok">{ok}</div>}
      {error && <div className="alert alert-error">{error}</div>}
      {dbError && <div className="alert alert-error">{dbError}</div>}

      <div className="ord-summary">
        <div className="os-card"><div className="os-n">{partners.filter((p) => p.status === "approved").length}</div><div className="os-l">Active partners</div></div>
        <div className="os-card"><div className="os-n">{apps.length}</div><div className="os-l">Applications to review</div></div>
        <div className="os-card"><div className="os-n">{money(owed, "usd")}</div><div className="os-l">Payable now</div></div>
        <div className="os-card"><div className="os-n">{money(paidAll, "usd")}</div><div className="os-l">Paid to date</div></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "1.05rem" }}>Stripe check</h2>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              Key in Vercel: <b>{keyKind}</b>{keyOk ? " — can create codes." : keyKind.startsWith("restricted") ? " — needs Write access to Coupons and Promotion codes." : ""}
              {" "}Program: customer saves {money(CUSTOMER_DISCOUNT_CENTS, "usd")}, partner earns {Math.round(COMMISSION_RATE * 100)}%, payable after {HOLD_DAYS} days, {money(MIN_PAYOUT_CENTS, "usd")} minimum payout.
            </p>
          </div>
          <form action={affiliateStripeCheck}><button className="btn btn-ghost btn-sm" type="submit">Run Stripe check</button></form>
        </div>
      </div>

      <h2 style={{ fontSize: "1.1rem", margin: "22px 0 10px" }}>Applications</h2>
      {apps.length === 0 ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>No applications waiting. They arrive from the Become a Partner form on sacredsamplingsolutions.com/affiliate.</p></div>
      ) : (
        <div className="card lead-card">
          <table className="leadtable">
            <thead><tr><th>Applicant</th><th>Audience</th><th>About</th><th>Approve with code</th><th></th></tr></thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.name}</b><br /><span className="muted">{a.email}</span><br /><span className="muted">Applied {fmtDate(a.created_at)}</span></td>
                  <td>{a.channel || "—"}{a.audience ? ` · ${a.audience}` : ""}{a.website ? <><br /><a href={/^https?:/i.test(a.website) ? a.website : `https://${a.website}`} target="_blank" rel="noopener noreferrer">{a.website}</a></> : null}</td>
                  <td style={{ maxWidth: 260 }}>{a.about || <span className="muted">—</span>}</td>
                  <td>
                    <form action={approveAffiliate}>
                      <input type="hidden" name="id" value={a.id} />
                      <input name="code" defaultValue={a.suggested} maxLength={20} className="mono" style={{ width: 130, textTransform: "uppercase", padding: "6px 8px" }} aria-label="Partner code" />
                      <label className="muted" style={{ display: "block", fontSize: ".75rem", margin: "6px 0" }}>
                        <input type="checkbox" name="manual" /> I already made this code in Stripe
                      </label>
                      <button className="btn btn-primary btn-sm" type="submit">Approve</button>
                    </form>
                  </td>
                  <td>
                    <form action={rejectAffiliate}>
                      <input type="hidden" name="id" value={a.id} />
                      <button className="linkbtn" type="submit">Decline</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ fontSize: "1.1rem", margin: "22px 0 10px" }}>Partners</h2>
      {partners.length === 0 ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>No partners yet. Approve an application to create their code.</p></div>
      ) : (
        <div className="card lead-card">
          <table className="leadtable">
            <thead><tr><th>Code</th><th>Partner</th><th>Orders</th><th>Sales</th><th>Pending</th><th>Payable</th><th>Paid</th><th>Payout to</th><th>W-9</th><th></th></tr></thead>
            <tbody>
              {partners.map((p) => (
                <tr key={p.id}>
                  <td className="mono"><b>{p.code}</b>{p.status === "paused" && <><br /><span className="badge off">paused</span></>}</td>
                  <td>{p.name}<br /><span className="muted">{p.email}</span></td>
                  <td>{p.orders}</td>
                  <td>{money(Number(p.sales), "usd")}</td>
                  <td>{money(Number(p.pending), "usd")}</td>
                  <td><b>{money(Number(p.payable), "usd")}</b>{Number(p.payable) > 0 && Number(p.payable) < MIN_PAYOUT_CENTS && <><br /><span className="muted" style={{ fontSize: ".72rem" }}>under minimum</span></>}</td>
                  <td>{money(Number(p.paid), "usd")}</td>
                  <td>{p.payout_handle ? <>{payoutLabel(p.payout_method)}<br /><span className="muted">{p.payout_handle}</span></> : <span className="muted">not set</span>}</td>
                  <td>
                    <form action={toggleAffiliateW9}>
                      <input type="hidden" name="id" value={p.id} />
                      <button className={`badge ${p.w9_received ? "on" : "off"}`} type="submit" title="Click to toggle">{p.w9_received ? "on file" : "needed"}</button>
                    </form>
                  </td>
                  <td style={{ minWidth: 170 }}>
                    {Number(p.payable) > 0 && (
                      <form action={markAffiliatePaid} style={{ marginBottom: 8 }}>
                        <input type="hidden" name="id" value={p.id} />
                        <input name="ref" placeholder="Payment ref (optional)" style={{ width: 150, padding: "5px 7px", fontSize: ".8rem" }} />
                        <button className="btn btn-primary btn-sm" type="submit" style={{ marginTop: 6 }}>Mark {money(Number(p.payable), "usd")} paid</button>
                      </form>
                    )}
                    <form action={setAffiliatePaused}>
                      <input type="hidden" name="id" value={p.id} />
                      <input type="hidden" name="pause" value={p.status === "paused" ? "0" : "1"} />
                      <button className="linkbtn" type="submit">{p.status === "paused" ? "Resume code" : "Pause code"}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ fontSize: "1.1rem", margin: "22px 0 10px" }}>Recent commissions</h2>
      {recent.length === 0 ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>Commissions appear here when a customer checks out with a partner&rsquo;s code or link.</p></div>
      ) : (
        <div className="card lead-card">
          <table className="leadtable">
            <thead><tr><th>Date</th><th>Code</th><th>Order</th><th>Via</th><th>Products</th><th>Commission</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {recent.map((c) => {
                const state = commissionState(c);
                return (
                  <tr key={c.id}>
                    <td>{fmtDate(c.created_at)}</td>
                    <td className="mono">{c.code}</td>
                    <td className="mono">{c.order_id ? orderNumber(c.order_id) : "—"}</td>
                    <td>{c.source === "code" ? "Code" : "Link"}</td>
                    <td>{money(c.product_cents, "usd")}</td>
                    <td><b>{money(c.commission_cents, "usd")}</b></td>
                    <td>{state}{c.status === "paid" && c.payout_ref ? <><br /><span className="muted">{c.payout_ref}</span></> : null}</td>
                    <td>
                      {c.status === "pending" && (
                        <form action={voidCommission}>
                          <input type="hidden" name="id" value={c.id} />
                          <button className="linkbtn" type="submit" title="Use for refunded or cancelled orders">Void</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted" style={{ fontSize: ".8rem", marginTop: 12 }}>
        Void a commission if its order is refunded. Collect a W-9 before a partner&rsquo;s first payout. Partner dashboard: app.sacredsamplingsolutions.com/affiliate
      </p>
    </>
  );
}
