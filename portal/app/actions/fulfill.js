"use server";

import { sql } from "@/lib/db";
import { verifyPin, setFulfillCookie, clearFulfillCookie, fulfillAuthed } from "@/lib/fulfillauth";
import { sendOrderShippedEmail } from "@/lib/email/orderShipped";
import { createOutboundLabel } from "@/lib/shipping";
import { forgetTracking } from "@/lib/tracking";
import { registerTracking } from "@/lib/deliveries";
import { redirect } from "next/navigation";

const STATUSES = ["new", "shipped", "fulfilled"];

export async function fulfillLogin(formData) {
  const pin = (formData.get("pin") || "").toString();
  if (!verifyPin(pin)) redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Incorrect PIN.")}`);
  setFulfillCookie();
  redirect("/fulfillment");
}

export async function fulfillLogout() {
  clearFulfillCookie();
  redirect("/fulfillment");
}

export async function setOrderStatus(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(formData.get("id"));
  const status = (formData.get("status") || "").toString();
  if (!id || !STATUSES.includes(status)) redirect("/fulfillment");

  // Optional outbound (to-customer) UPS tracking entered alongside "Mark shipped".
  const tracking = (formData.get("tracking") || "").toString().trim();

  if (status === "shipped") {
    // Only email the customer on the FIRST transition into "shipped".
    let wasShipped = false;
    try {
      const before = await sql`select status from orders where id=${id}`;
      wasShipped = before.length > 0 && before[0].status === "shipped";
    } catch {}

    await sql`update orders set status='shipped', shipped_at=coalesce(shipped_at, now()) where id=${id}`;
    if (tracking) {
      try {
        await sql`update orders set tracking_number=${tracking} where id=${id}`;
        await registerTracking(tracking);
      } catch {
        redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Order marked shipped, but tracking could not be saved — run migrate-orders-tracking.sql in Neon first.")}`);
      }
    }

    if (!wasShipped) {
      // Best-effort: send the "Order Shipped" email (never blocks fulfillment).
      try {
        const rows = await sql`
          select id, stripe_session_id, email, customer_name, amount_total, currency,
                 kit_name, quantity, ship_address, created_at, shipped_at, tracking_number
          from orders where id=${id}`;
        if (rows.length) await sendOrderShippedEmail(rows[0]);
      } catch {}
    }
  } else if (status === "new") {
    await sql`update orders set status='new', shipped_at=null where id=${id}`;
  } else {
    await sql`update orders set status=${status} where id=${id}`;
  }
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Order updated")}`);
}

// Add or update the outbound (warehouse -> customer) UPS tracking number.
export async function saveOutboundTracking(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(formData.get("id"));
  const tracking = (formData.get("tracking") || "").toString().trim();
  if (!id) redirect("/fulfillment");
  try {
    await sql`update orders set tracking_number=${tracking || null} where id=${id}`;
    if (tracking) await registerTracking(tracking);
  } catch {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not save tracking — run migrate-orders-tracking.sql in Neon first.")}`);
  }
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent(tracking ? "Tracking saved" : "Tracking cleared")}`);
}

// Force a fresh UPS status lookup for one order's packages (outbound + return).
export async function refreshTracking(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  for (const n of formData.getAll("number")) await forgetTracking(String(n));
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Checked UPS for the latest status.")}`);
}

// Buy a prepaid outbound (warehouse -> customer) UPS label via Shippo, straight
// from the fulfillment card. Ship-to fields come from the form (pre-filled from
// the order, operator-confirmed). Saves the tracking # + label PDF URL.
export async function buyOutboundLabel(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(formData.get("id"));
  if (!id) redirect("/fulfillment");

  const to = {
    name: (formData.get("name") || "").toString().trim(),
    street1: (formData.get("street1") || "").toString().trim(),
    street2: (formData.get("street2") || "").toString().trim(),
    city: (formData.get("city") || "").toString().trim(),
    state: (formData.get("state") || "").toString().trim().toUpperCase(),
    zip: (formData.get("zip") || "").toString().trim(),
    phone: (formData.get("phone") || "").toString().trim(),
  };
  if (!to.name || !to.street1 || !to.city || !to.state || !to.zip) {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Fill in the full ship-to address (name, street, city, state, ZIP) before buying a label.")}`);
  }

  let label;
  try {
    label = await createOutboundLabel(to);
  } catch (e) {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent(e?.message || "Could not buy the UPS label. Please try again.")}`);
  }

  try {
    await sql`alter table orders add column if not exists tracking_number text`;
    await sql`alter table orders add column if not exists outbound_label_url text`;
  } catch {}
  await sql`update orders set tracking_number=${label.tracking || null}, outbound_label_url=${label.labelUrl || null} where id=${id}`;

  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("UPS label purchased" + (label.tracking ? " — " + label.tracking : ""))}`);
}

// Add or update the return (customer -> lab) UPS tracking on the sample
// registration — for when you send the return label yourself instead of the
// customer buying it.
export async function saveReturnTracking(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const orderId = Number(formData.get("order_id")) || 0;
  const tracking = (formData.get("tracking") || "").toString().trim();
  if (!sampleId && !orderId) redirect("/fulfillment");
  try {
    if (sampleId) {
      await sql`update sample_registrations set tracking_number=${tracking || null} where sample_id=${sampleId}`;
    } else {
      await sql`alter table orders add column if not exists return_tracking_number text`;
      await sql`update orders set return_tracking_number=${tracking || null} where id=${orderId}`;
    }
    if (tracking) await registerTracking(tracking).catch(() => {});
  } catch {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not save return tracking.")}`);
  }
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent(tracking ? "Return tracking saved" : "Return tracking cleared")}`);
}

// Buy a prepaid return label (customer -> lab) from the order card, for
// customers who can't make one themselves. Saves the label link + tracking on
// the order (and on the registered sample, if there is one).
export async function buyReturnLabelForOrder(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(formData.get("id"));
  if (!id) redirect("/fulfillment");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const from = {
    name: (formData.get("name") || "").toString().trim(),
    street1: (formData.get("street1") || "").toString().trim(),
    street2: (formData.get("street2") || "").toString().trim(),
    city: (formData.get("city") || "").toString().trim(),
    state: (formData.get("state") || "").toString().trim().toUpperCase(),
    zip: (formData.get("zip") || "").toString().trim(),
    phone: (formData.get("phone") || "").toString().trim(),
  };
  if (!from.name || !from.street1 || !from.city || !from.state || !from.zip) {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Fill in the customer's full return address (name, street, city, state, ZIP).")}`);
  }
  const rows = await sql`select kit_name, email from orders where id=${id}`;
  const { createReturnLabel } = await import("@/lib/shipping");
  const { returnConfigFor } = await import("@/lib/shipconfig");
  const kn = rows[0]?.kit_name || "";
  const cfg = returnConfigFor(/asbestos/i.test(kn) ? "material" : /air|badge|no2|no₂/i.test(kn) ? "air" : "water");
  let label;
  try {
    label = await createReturnLabel({ ...from, email: rows[0]?.email || "" }, cfg);
  } catch (e) {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent(e?.message || "Could not buy the return label. Please try again.")}`);
  }
  await sql`alter table orders add column if not exists return_tracking_number text`;
  await sql`alter table orders add column if not exists return_label_url text`;
  await sql`update orders set return_tracking_number=${label.tracking || null}, return_label_url=${label.labelUrl || null} where id=${id}`;
  if (sampleId && label.tracking) {
    await sql`update sample_registrations set tracking_number=${label.tracking} where sample_id=${sampleId}`.catch(() => {});
  }
  if (label.tracking) await registerTracking(label.tracking).catch(() => {});
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Return label purchased" + (label.tracking ? " — " + label.tracking : "") + ". Print it or send the link to the customer.")}`);
}

// Advance the sample to "Received by Lab" straight from the fulfillment card —
// for when you confirm arrival at the lab without entering a return tracking #.
export async function markReceivedByLab(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  if (!sampleId) redirect("/fulfillment");
  try {
    await (await import("@/lib/results")).ensureWorkflowColumns();
    await sql`update sample_registrations set status='Received by Lab', lab_received_at=coalesce(lab_received_at, now()) where sample_id=${sampleId}`;
  } catch {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not update status.")}`);
  }
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Marked received by lab — " + sampleId)}`);
}

// Upload a lab-result PDF (or paste a hosted URL) and release results to the
// customer. The PDF is stored in-database (base64) and served through
// /results-pdf/<SampleID>; setting status to "Results Ready" surfaces it on the
// customer's results page.
export async function fulfillAttachResult(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const summary = (formData.get("summary") || "").toString().trim();
  const url = (formData.get("report_url") || "").toString().trim();
  const file = formData.get("file");
  if (!sampleId) redirect("/fulfillment");

  const exists = await sql`select 1 from sample_registrations where sample_id=${sampleId} limit 1`;
  if (!exists.length) redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("No registered sample " + sampleId)}`);

  let reportLink = url || null;

  const hasFile = file && typeof file === "object" && typeof file.arrayBuffer === "function" && file.size > 0;
  if (hasFile) {
    const type = file.type || "application/pdf";
    const name = file.name || "report.pdf";
    if (!/pdf/i.test(type) && !/\.pdf$/i.test(name)) {
      redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Please upload a PDF file (or paste a hosted URL).")}`);
    }
    if (file.size > 4.5 * 1024 * 1024) {
      redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("That PDF is larger than 4.5 MB. Compress it, or paste a hosted report URL instead.")}`);
    }
    const b64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    let saveErr = "";
    try {
      const { saveResultFile } = await import("@/lib/results");
      await saveResultFile({ sampleId, b64, filename: name, contentType: type });
    } catch (e) { saveErr = e?.message || "could not save the PDF"; }
    if (saveErr) redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not save the report PDF: " + saveErr)}`);
    reportLink = `/results-pdf/${encodeURIComponent(sampleId)}`;
  }

  if (!reportLink && !summary) {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Attach a PDF, paste a report URL, or add a summary before releasing.")}`);
  }

  let firstRelease = false, relErr = "";
  try {
    const { releaseResults } = await import("@/lib/results");
    ({ firstRelease } = await releaseResults({ sampleId, reportLink, summary }));
  } catch (e) { relErr = e?.message || "unknown error"; }
  if (relErr) redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not release results: " + relErr)}`);

  // Email the customer the first time results are released (not on a replacement).
  let note = "";
  if (firstRelease) {
    const { sendResultsReadyEmail } = await import("@/lib/email/resultsReady");
    const r = await sendResultsReadyEmail(sampleId);
    note = r?.ok ? " · \"Your Results Are Ready\" email sent" : ` · results email NOT sent: ${r?.error || "unknown error"}`;
  } else {
    note = " · report replaced (no new email sent)";
  }
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Results released to the customer — " + sampleId + note)}`);
}

// Send a test email to the owner inbox and report Resend's exact answer, so
// email problems (missing key, unverified sending domain…) are visible.
export async function sendTestEmail() {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const { sendViaResend } = await import("@/lib/email/log");
  const to = process.env.OWNER_EMAIL || "info@sacredsamplingsolutions.com";
  const r = await sendViaResend({
    kind: "test", to, subject: "Test email from the Sacred Sampling portal",
    text: "This is a test from Fulfillment → Dashboard. If you got this, customer emails (password resets, account setup, replies) can be sent.",
  });
  const msg = r.ok ? `Test email sent to ${to}. Check that inbox (and spam).` : `Test email failed: ${r.error}`;
  redirect(`/fulfillment?${r.ok ? "ok" : "error"}=${encodeURIComponent(msg)}`);
}

export async function testUps() {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const { testUpsConnection } = await import("@/lib/ups");
  const { LAB_ADDRESS } = await import("@/lib/shipconfig");
  const r = await testUpsConnection(LAB_ADDRESS);
  const msg = r.ok ? `UPS connection works. Ground rate to the lab: $${r.rate || "?"}. Labels will now be bought straight from UPS.` : `UPS check failed: ${r.error}`;
  redirect(`/fulfillment?${r.ok ? "ok" : "error"}=${encodeURIComponent(msg)}`);
}

// Cancel a label from the order card: ask Shippo for a refund, then clear it
// everywhere so a new label can be made (by staff, or the customer for returns).
// leg = "return" | "outbound".
export async function cancelLabel(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const leg = (formData.get("leg") || "").toString();
  const orderId = Number(formData.get("order_id")) || 0;
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const tracking = (formData.get("tracking") || "").toString().trim();
  const labelUrl = (formData.get("label_url") || "").toString().trim();
  const { refundLabel } = await import("@/lib/shipping");
  const r = await refundLabel({ tracking, labelUrl });

  try {
    if (leg === "outbound" && orderId) {
      await sql`update orders set tracking_number=null, outbound_label_url=null where id=${orderId}`;
    }
    if (leg === "return") {
      if (orderId) {
        await sql`alter table orders add column if not exists return_tracking_number text`;
        await sql`alter table orders add column if not exists return_label_url text`;
        await sql`update orders set return_tracking_number=null, return_label_url=null where id=${orderId}`;
      }
      if (sampleId) {
        await sql`delete from shipments where sample_id=${sampleId}`.catch(() => {});
        if (tracking) await sql`update sample_registrations set tracking_number=null where sample_id=${sampleId} and tracking_number=${tracking}`;
      }
    }
  } catch {
    redirect(`/fulfillment?tab=orders&error=${encodeURIComponent("Could not clear the label in the portal.")}`);
  }
  if (tracking) { try { await forgetTracking(tracking); } catch {} }
  const what = leg === "outbound" ? "Outbound label" : "Return label";
  const msg = r.ok
    ? `${what} cancelled${tracking ? ` (${tracking})` : ""} and refund requested in Shippo. You can make a new label now${leg === "return" ? " — or the customer can from their portal" : ""}.`
    : `${what} removed from the portal so a new one can be made. Refund NOT confirmed: ${r.error}`;
  redirect(`/fulfillment?tab=orders&${r.ok ? "ok" : "error"}=${encodeURIComponent(msg)}`);
}

// Lab results are in (report still to be prepared/released) → "Report Required".
export async function markLabResultsReceived(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  if (!sampleId) redirect("/fulfillment?tab=orders");
  const { ensureWorkflowColumns } = await import("@/lib/results");
  await ensureWorkflowColumns();
  await sql`update sample_registrations set lab_received_at=coalesce(lab_received_at, now()), lab_results_at=coalesce(lab_results_at, now()),
    status=case when status in ('Results Ready') then status else 'In Analysis' end where sample_id=${sampleId}`;
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent("Lab results received for " + sampleId + " — prepare and release the report.")}`);
}

// Officially close (Completed) or reopen an order.
export async function setOrderClosed(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(formData.get("id"));
  const close = formData.get("close") === "1";
  if (!id) redirect("/fulfillment?tab=orders");
  const { ensureWorkflowColumns } = await import("@/lib/results");
  await ensureWorkflowColumns();
  if (close) await sql`update orders set closed_at=now(), status=case when status='new' then status else 'fulfilled' end where id=${id}`;
  else await sql`update orders set closed_at=null where id=${id}`;
  redirect(`/fulfillment?tab=orders&ok=${encodeURIComponent(close ? "Order completed and closed." : "Order reopened.")}`);
}
