// Records email-sending problems so they show up in Fulfillment instead of
// failing silently. Never throws.
import { sql } from "@/lib/db";

async function ensure() {
  await sql`create table if not exists email_failures (
    id         serial primary key,
    kind       text,
    to_email   text,
    status     integer,
    error      text,
    created_at timestamptz not null default now())`;
}

export async function logEmailFailure({ kind, to, status = null, error }) {
  try {
    console.error(`[email] ${kind} to ${to || "?"} failed: ${status || ""} ${error || ""}`);
    await ensure();
    await sql`insert into email_failures (kind, to_email, status, error)
              values (${kind || null}, ${to || null}, ${status}, ${String(error || "").slice(0, 1000)})`;
  } catch {}
}

export async function recentEmailFailures(days = 7) {
  try {
    await ensure();
    return await sql`select * from email_failures where created_at > now() - make_interval(days => ${days}) order by created_at desc limit 10`;
  } catch {
    return [];
  }
}

// Send through Resend and report the outcome. Returns { ok, status, error }.
export async function sendViaResend({ kind, to, subject, html, text, replyTo, headers }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM || "Sacred Sampling Solutions <orders@sacredsamplingsolutions.com>";
  if (!key) {
    await logEmailFailure({ kind, to, error: "RESEND_API_KEY is not set in Vercel (portal project)." });
    return { ok: false, error: "RESEND_API_KEY is not set in Vercel (portal project)." };
  }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html, text, reply_to: replyTo, headers }),
    });
    if (r.ok) return { ok: true, status: r.status };
    let msg = "";
    try { const j = await r.json(); msg = j?.message || j?.error || JSON.stringify(j); } catch { msg = await r.text().catch(() => ""); }
    await logEmailFailure({ kind, to, status: r.status, error: msg || `HTTP ${r.status}` });
    return { ok: false, status: r.status, error: msg || `HTTP ${r.status}` };
  } catch (e) {
    await logEmailFailure({ kind, to, error: e?.message || "network error" });
    return { ok: false, error: e?.message || "network error" };
  }
}
