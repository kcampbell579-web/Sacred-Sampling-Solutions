// Abandoned-cart reminder: one email, about a day after a shopper entered
// their email at checkout ("Started checkout" lead) without placing an order.
// Runs from the daily cron. Includes the COMEBACK15 code and an unsubscribe
// link; paused until a mailing address is set (CAN-SPAM).
import { createHmac } from "crypto";
import { sql } from "./db";
import { sendViaResend } from "./email/log";
import { isTestEmail } from "./leads";

const SITE = "https://www.sacredsamplingsolutions.com";
const APP = process.env.PORTAL_BASE_URL || "https://app.sacredsamplingsolutions.com";
export const COMEBACK_CODE = "COMEBACK15";
// Physical mailing address required in marketing email (CAN-SPAM).
export const MAILING_ADDRESS = (process.env.BUSINESS_MAILING_ADDRESS || "").trim();

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (c) => "$" + (Number(c || 0) / 100).toLocaleString("en-US", { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });

function secret() {
  return process.env.UNSUBSCRIBE_SECRET || process.env.CRON_SECRET || process.env.FULFILLMENT_PIN || "sacred-unsub";
}
export function unsubToken(email) {
  return createHmac("sha256", secret()).update(String(email || "").trim().toLowerCase()).digest("hex").slice(0, 32);
}
export function unsubUrl(email) {
  const e = String(email || "").trim().toLowerCase();
  return `${APP}/api/unsubscribe?e=${encodeURIComponent(e)}&t=${unsubToken(e)}`;
}

export async function ensureAbandonedTables() {
  await sql`create table if not exists email_unsubscribes (
    email      text primary key,
    created_at timestamptz not null default now())`;
  await sql`alter table leads add column if not exists reminded_at timestamptz`;
}

export async function unsubscribe(email) {
  await ensureAbandonedTables();
  await sql`insert into email_unsubscribes (email) values (${String(email).trim().toLowerCase()}) on conflict (email) do nothing`;
}

function parseItems(meta) {
  try {
    const m = typeof meta === "string" ? JSON.parse(meta) : meta;
    const items = Array.isArray(m?.items) ? m.items : [];
    return {
      items: items.filter((i) => i && /^kit-[a-z0-9-]+$/.test(String(i.slug || ""))).slice(0, 10),
      subtotal: Number(m?.subtotal) || 0,
    };
  } catch {
    return { items: [], subtotal: 0 };
  }
}

export function cartUrl(email, items) {
  const cart = items.map((i) => `${i.slug}*${Math.max(1, Math.min(10, parseInt(i.qty, 10) || 1))}`).join(",");
  const q = new URLSearchParams();
  if (cart) q.set("cart", cart);
  q.set("em", email);
  q.set("promo", COMEBACK_CODE);
  q.set("utm_source", "email"); q.set("utm_medium", "email"); q.set("utm_campaign", "abandoned_cart");
  return `${SITE}/checkout?${q.toString()}`;
}

export function abandonedEmailHtml({ name, items, subtotal, link, unsub }) {
  const rows = items.length
    ? items.map((i) => `<tr><td style="padding:8px 0;border-bottom:1px solid #e8eef6;font-size:15px;color:#10264a">${esc(i.name || i.slug)}${i.qty > 1 ? ` &times; ${i.qty}` : ""}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e8eef6;font-size:15px;color:#10264a">${i.price ? money(i.price * (i.qty || 1)) : ""}</td></tr>`).join("")
    : "";
  return `<!doctype html><html><body style="margin:0;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td bgcolor="#0a1f3d" style="padding:24px 32px;background:#0a1f3d;"><img src="${SITE}/assets/logo.png" width="180" alt="Sacred Sampling Solutions" style="display:block;width:180px;height:auto;border:0"></td></tr>
<tr><td style="padding:28px 32px">
<h1 style="margin:0 0 12px;font-size:24px;line-height:1.25;color:#10264a">Your Test Kit Is Still in Your Cart</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#304663">Hi ${esc(String(name || "").trim().split(/\s+/)[0] || "there")}, you started checking out but didn&rsquo;t finish. Your cart is saved:</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 6px">${rows}</table>` : ""}
${subtotal ? `<p style="margin:0 0 18px;font-size:15px;color:#10264a"><b>Subtotal: ${money(subtotal)}</b> &middot; free shipping</p>` : ""}
<div style="margin:0 0 20px;padding:14px 16px;border:1px dashed #155ec2;border-radius:10px;background:#f4f8fd;font-size:15px;line-height:1.5;color:#10264a">
Use code <b style="font-family:Consolas,Menlo,monospace;letter-spacing:1px">${COMEBACK_CODE}</b> for <b>$15 off</b> your first order. It&rsquo;s applied automatically from the button below.</div>
<a href="${link}" style="display:inline-block;background:#155ec2;color:#fff;text-decoration:none;font-weight:700;font-size:16px;padding:14px 24px;border-radius:10px">Return to Your Cart</a>
<p style="margin:22px 0 0;font-size:14px;line-height:1.6;color:#304663">Questions about which kit fits your situation? Just reply to this email.</p>
</td></tr>
<tr><td style="padding:18px 32px;background:#f4f7fb;color:#5b6b82;font-size:12px;line-height:1.6">
Sacred Sampling Solutions${MAILING_ADDRESS ? ` &middot; ${esc(MAILING_ADDRESS)}` : ""}<br>
You received this because you entered your email at checkout. <a href="${unsub}" style="color:#5b6b82">Unsubscribe</a>
</td></tr></table></td></tr></table></body></html>`;
}

// Find shoppers who started checkout 20 hours – 7 days ago, haven't ordered
// since, haven't unsubscribed and haven't been reminded in 30 days. Sends one
// reminder each. Returns a summary for the cron log.
export async function processAbandonedCarts({ limit = 50 } = {}) {
  if (!MAILING_ADDRESS) return { abandoned: "paused", reason: "BUSINESS_MAILING_ADDRESS not set" };
  await ensureAbandonedTables();
  let rows = [];
  try {
    rows = await sql`
      select distinct on (lower(l.email)) l.id, l.email, l.name, l.meta, l.created_at
      from leads l
      where l.type = 'checkout' and l.email is not null and l.reminded_at is null
        and l.created_at < now() - interval '20 hours'
        and l.created_at > now() - interval '7 days'
        and not exists (select 1 from email_unsubscribes u where u.email = lower(l.email))
        and not exists (select 1 from leads r where lower(r.email) = lower(l.email) and r.reminded_at > now() - interval '30 days')
        and not exists (select 1 from orders o where lower(o.email) = lower(l.email) and o.created_at > l.created_at - interval '1 hour')
      order by lower(l.email), l.created_at desc
      limit ${limit}`;
  } catch (e) {
    return { abandoned: "error", reason: e?.message };
  }
  let sent = 0, failed = 0;
  for (const r of rows) {
    if (isTestEmail(r.email)) continue;
    const { items, subtotal } = parseItems(r.meta);
    const html = abandonedEmailHtml({ name: r.name, items, subtotal, link: cartUrl(r.email, items), unsub: unsubUrl(r.email) });
    // Claim first so a retry or a parallel run can't double-send.
    const claimed = await sql`update leads set reminded_at = now() where lower(email) = lower(${r.email}) and type = 'checkout' and reminded_at is null returning id`;
    if (!claimed.length) continue;
    const unsub = unsubUrl(r.email);
    const res = await sendViaResend({
      kind: "abandoned cart", to: r.email, subject: "Your Test Kit Is Still in Your Cart", html,
      replyTo: process.env.OWNER_EMAIL || "info@sacredsamplingsolutions.com",
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    if (res.ok) sent++;
    else { failed++; await sql`update leads set reminded_at = null where id = any(${claimed.map((c) => c.id)})`; }
  }
  return { abandoned: "ok", candidates: rows.length, sent, failed };
}

export async function abandonedStats() {
  try {
    await ensureAbandonedTables();
    const r = await sql`
      select count(distinct lower(email)) filter (where reminded_at > now() - interval '30 days')::int as sent,
             count(distinct lower(email)) filter (where reminded_at > now() - interval '30 days' and exists (
               select 1 from orders o where lower(o.email) = lower(leads.email) and o.created_at > leads.reminded_at))::int as recovered
      from leads where type = 'checkout'`;
    return r[0] || { sent: 0, recovered: 0 };
  } catch {
    return { sent: 0, recovered: 0 };
  }
}
