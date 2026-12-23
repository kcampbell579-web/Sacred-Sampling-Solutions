// "Your Results Are Ready" email, sent when a sample's results are released
// (Fulfillment → Attach & release, or the Lab Portal). Best-effort: never
// blocks the release; failures show in Fulfillment → Dashboard → Email delivery.
import { sql } from "@/lib/db";
import { sendViaResend } from "@/lib/email/log";
import { openToken } from "@/lib/openTrack";

const PORTAL = process.env.PORTAL_BASE_URL || "https://app.sacredsamplingsolutions.com";
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export async function sendResultsReadyEmail(sampleId) {
  try {
    const rows = await sql`select r.sample_id, r.customer_name, r.kit_panel, coalesce(r.email, u.email) as email
      from sample_registrations r left join users u on u.id = r.user_id where r.sample_id=${sampleId}`;
    const r = rows[0];
    if (!r || !r.email) return { ok: false, error: "No email on file for this sample." };
    const first = String(r.customer_name || "").trim().split(/\s+/)[0] || "";
    const link = `${PORTAL}/results/${encodeURIComponent(r.sample_id)}`;
    const phone = process.env.SUPPORT_PHONE || "631-875-2958";
    const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td bgcolor="#0a1f3d" style="padding:24px 30px;background:#0a1f3d"><img src="https://www.sacredsamplingsolutions.com/assets/logo.png" width="180" alt="Sacred Sampling Solutions" style="display:block;width:180px;height:auto;border:0"></td></tr>
<tr><td style="padding:28px 30px">
<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#10264a">Your Results Are Ready${first ? `, ${esc(first)}` : ""}</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#304663">The lab has finished analyzing your sample, and your report is now in your Sacred Sampling portal.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:14px;color:#304663">
<tr><td style="padding:2px 12px 2px 0;color:#5b6b82">Sample ID</td><td style="font-family:Menlo,Consolas,monospace;font-weight:700;color:#10264a">${esc(r.sample_id)}</td></tr>
${r.kit_panel ? `<tr><td style="padding:2px 12px 2px 0;color:#5b6b82">Kit</td><td style="font-weight:700;color:#10264a">${esc(r.kit_panel)}</td></tr>` : ""}
</table>
<a href="${link}" style="display:inline-block;background:#1071ef;color:#fff;text-decoration:none;font-weight:800;font-size:16px;padding:15px 26px;border-radius:9px">View My Results &rarr;</a>
<p style="margin:22px 0 0;font-size:15px;line-height:1.6;color:#304663">Questions about your results? Reply to this email or call <a href="tel:${phone.replace(/[^0-9+]/g, "")}" style="color:#1071ef;font-weight:700;text-decoration:none;white-space:nowrap">${esc(phone)}</a>. We&rsquo;re happy to walk you through them.</p>
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#8897aa">You&rsquo;ll need to log in with this email address. Forgot your password? Use &ldquo;Forgot password&rdquo; on the login page.</p>
</td></tr>
<tr><td style="padding:0;line-height:0;font-size:0"><img src="${PORTAL}/api/open?s=${encodeURIComponent(r.sample_id)}&t=${openToken(r.sample_id)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px"></td></tr>
<tr><td style="padding:18px 30px;background:#0e2a4d;color:#a9bdd3;font-size:11px">&copy; ${new Date().getFullYear()} Sacred Sampling Solutions &middot; For informational &amp; screening purposes. Not a medical diagnosis.</td></tr>
</table></td></tr></table></body></html>`;
    const text = `${first ? `Hi ${first},\n\n` : ""}Your results are ready. The lab has finished analyzing sample ${r.sample_id}${r.kit_panel ? ` (${r.kit_panel})` : ""}.\n\nView your results: ${link}\n\nQuestions? Reply to this email or call ${phone}.\n\nSacred Sampling Solutions`;
    const sent = await sendViaResend({
      kind: "results ready", to: r.email,
      subject: `Your Results Are Ready — ${r.sample_id}`,
      html, text, replyTo: process.env.SUPPORT_EMAIL || "support@sacredsamplingsolutions.com",
    });
    if (sent?.ok) { try { await sql`update sample_registrations set results_emailed_at=now() where sample_id=${r.sample_id}`; } catch {} }
    return sent;
  } catch (e) {
    return { ok: false, error: e?.message || "Could not send the results email." };
  }
}
