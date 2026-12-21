// Customer messages: questions from the website "Questions?" widget and from
// logged-in customers in the portal land in one inbox (Fulfillment → Messages).
// Staff replies are emailed to the customer and shown in their portal.
import { sql } from "./db";

const APP = "https://app.sacredsamplingsolutions.com";
export const THREAD_STATUSES = [["open", "Open"], ["answered", "Answered"], ["closed", "Closed"]];

export async function ensureMessageTables() {
  await sql`create table if not exists message_threads (
    id               serial primary key,
    user_id          integer,
    name             text,
    email            text,
    phone            text,
    subject          text,
    sample_id        text,
    source           text,
    status           text not null default 'open',
    unread_staff     boolean not null default true,
    unread_customer  boolean not null default false,
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now())`;
  await sql`create table if not exists messages (
    id          serial primary key,
    thread_id   integer not null references message_threads(id) on delete cascade,
    sender      text not null,
    body        text not null,
    created_at  timestamptz not null default now())`;
  await sql`create index if not exists messages_thread_idx on messages (thread_id, created_at)`;
}

const clean = (s, n) => (s == null ? "" : String(s)).replace(/\r\n/g, "\n").trim().slice(0, n);
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || ""));

export async function createThread({ userId = null, name, email, phone, subject, sampleId, source, body }) {
  await ensureMessageTables();
  const text = clean(body, 5000);
  if (!text) throw new Error("empty");
  const rows = await sql`
    insert into message_threads (user_id, name, email, phone, subject, sample_id, source)
    values (${userId}, ${clean(name, 200) || null}, ${clean(email, 200).toLowerCase() || null}, ${clean(phone, 60) || null},
            ${clean(subject, 200) || null}, ${clean(sampleId, 60).toUpperCase() || null}, ${clean(source, 300) || null})
    returning id`;
  const id = rows[0].id;
  await sql`insert into messages (thread_id, sender, body) values (${id}, 'customer', ${text})`;
  return id;
}

export async function addMessage(threadId, sender, body) {
  await ensureMessageTables();
  const text = clean(body, 5000);
  if (!text) throw new Error("empty");
  await sql`insert into messages (thread_id, sender, body) values (${threadId}, ${sender}, ${text})`;
  if (sender === "staff") {
    await sql`update message_threads set status='answered', unread_customer=true, unread_staff=false, updated_at=now() where id=${threadId}`;
  } else {
    await sql`update message_threads set status='open', unread_staff=true, updated_at=now() where id=${threadId}`;
  }
}

export async function getThread(id) {
  await ensureMessageTables();
  const t = await sql`select * from message_threads where id=${id}`;
  if (!t.length) return null;
  const msgs = await sql`select * from messages where thread_id=${id} order by created_at asc, id asc`;
  return { ...t[0], messages: msgs };
}

export async function listThreads(status) {
  await ensureMessageTables();
  try {
    return status
      ? await sql`select t.*, (select body from messages m where m.thread_id=t.id order by created_at desc, id desc limit 1) as last_body
                  from message_threads t where t.status=${status} order by t.updated_at desc limit 300`
      : await sql`select t.*, (select body from messages m where m.thread_id=t.id order by created_at desc, id desc limit 1) as last_body
                  from message_threads t order by t.updated_at desc limit 300`;
  } catch {
    return [];
  }
}

export async function threadCounts() {
  await ensureMessageTables();
  const out = { open: 0, answered: 0, closed: 0, unread: 0 };
  try {
    const rows = await sql`select status, count(*)::int n, sum(case when unread_staff then 1 else 0 end)::int u from message_threads group by status`;
    for (const r of rows) { out[r.status] = r.n; out.unread += r.u || 0; }
  } catch {}
  return out;
}

// A customer sees threads they started in the portal, plus website messages
// sent from the same email address.
export async function threadsForUser(user) {
  await ensureMessageTables();
  return sql`select t.*, (select body from messages m where m.thread_id=t.id order by created_at desc, id desc limit 1) as last_body
             from message_threads t
             where t.user_id=${user.id} or lower(t.email)=lower(${user.email})
             order by t.updated_at desc limit 100`;
}

export function userOwnsThread(user, t) {
  return !!t && (t.user_id === user.id || (t.email && user.email && t.email.toLowerCase() === user.email.toLowerCase()));
}

export async function setThreadStatus(id, status) {
  if (!THREAD_STATUSES.some(([k]) => k === status)) return;
  await sql`update message_threads set status=${status}, updated_at=now() where id=${id}`;
}
export async function markStaffRead(id) { await sql`update message_threads set unread_staff=false where id=${id}`; }
export async function markCustomerRead(id) { await sql`update message_threads set unread_customer=false where id=${id}`; }

// ── Email (Resend). Best-effort: a failed email never blocks a message. ──
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function send({ to, subject, text, html, replyTo }) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !to) return false;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "Sacred Sampling <orders@sacredsamplingsolutions.com>",
        to: [to], subject, text, html, reply_to: replyTo,
      }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

export async function notifyStaffNewMessage(threadId, { name, email, subject, sampleId, body, isReply }) {
  const to = process.env.OWNER_EMAIL || "info@sacredsamplingsolutions.com";
  const who = [name, email].filter(Boolean).join(" · ") || "A customer";
  return send({
    to,
    replyTo: email || undefined,
    subject: `${isReply ? "Customer reply" : "New message"} — ${subject || who}`,
    text: [
      `${who} ${isReply ? "replied" : "sent a message"}${sampleId ? ` about ${sampleId}` : ""}:`,
      "",
      body,
      "",
      `Reply in the Fulfillment panel: ${APP}/fulfillment?tab=messages&t=${threadId}`,
    ].join("\n"),
  });
}

export async function emailCustomerReply(thread, body) {
  if (!thread.email) return false;
  const first = esc(String(thread.name || "").trim().split(/\s+/)[0] || "there");
  const link = `${APP}/messages?t=${thread.id}`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px">
<tr><td style="padding:26px 30px">
<p style="margin:0 0 14px;font-size:16px;line-height:1.55">Hi ${first},</p>
<p style="margin:0 0 10px;font-size:16px;line-height:1.55">We replied to your message${thread.subject ? ` about <b>${esc(thread.subject)}</b>` : ""}:</p>
<div style="margin:0 0 18px;padding:14px 16px;border-left:3px solid #155ec2;background:#f4f8fd;font-size:15px;line-height:1.6;white-space:pre-wrap">${esc(body)}</div>
<p style="margin:0 0 18px;font-size:15px;line-height:1.55">You can reply to this email, or view the conversation in your portal.</p>
<a href="${link}" style="display:inline-block;background:#155ec2;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">View Conversation</a>
<p style="margin:22px 0 0;font-size:13px;color:#5b6b82">Sacred Sampling Solutions · support@sacredsamplingsolutions.com</p>
</td></tr></table></td></tr></table></body></html>`;
  return send({
    to: thread.email,
    replyTo: process.env.OWNER_EMAIL || "info@sacredsamplingsolutions.com",
    subject: `Re: ${thread.subject || "Your question for Sacred Sampling Solutions"}`,
    text: `Hi ${thread.name ? String(thread.name).split(/\s+/)[0] : "there"},\n\nWe replied to your message:\n\n${body}\n\nReply to this email, or view the conversation: ${link}\n\nSacred Sampling Solutions`,
    html,
  });
}

// "We got your message" confirmation to the customer, sent right after a new
// website message (contact form or Questions widget). Replies go to support.
export async function emailCustomerAck({ name, email, subject, body }) {
  if (!email) return false;
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  const phone = process.env.SUPPORT_PHONE || "631-875-2958";
  const tel = phone.replace(/[^0-9+]/g, "");
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px;overflow:hidden">
<tr><td bgcolor="#0a1f3d" style="padding:24px 30px;background:#0a1f3d"><img src="https://www.sacredsamplingsolutions.com/assets/logo.png" width="180" alt="Sacred Sampling Solutions" style="display:block;width:180px;height:auto;border:0"></td></tr>
<tr><td style="padding:28px 30px">
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25;color:#10264a">We Got Your Message${first ? `, ${esc(first)}` : ""}</h1>
<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#304663">Thanks for reaching out. A real person on our team will reply to this email address, usually within one business day.</p>
<p style="margin:0 0 6px;font-size:13px;font-weight:700;color:#5b6b82">Your message</p>
<div style="margin:0 0 18px;padding:14px 16px;border-left:3px solid #155ec2;background:#f4f8fd;font-size:15px;line-height:1.6;white-space:pre-wrap">${esc(body)}</div>
<p style="margin:0;font-size:15px;line-height:1.6;color:#304663">Need to add something? Just reply to this email. In a hurry? Call us at <a href="tel:${tel}" style="color:#155ec2;font-weight:700;text-decoration:none;white-space:nowrap">${esc(phone)}</a>.</p>
</td></tr>
<tr><td style="padding:18px 30px;background:#0e2a4d;color:#a9bdd3;font-size:11px">&copy; ${new Date().getFullYear()} Sacred Sampling Solutions · support@sacredsamplingsolutions.com</td></tr>
</table></td></tr></table></body></html>`;
  return send({
    to: email,
    replyTo: process.env.SUPPORT_EMAIL || "support@sacredsamplingsolutions.com",
    subject: "We Got Your Message — Sacred Sampling Solutions",
    text: `${first ? `Hi ${first},\n\n` : ""}Thanks for reaching out. A real person on our team will reply to this email address, usually within one business day.\n\nYour message:\n${body}\n\nNeed to add something? Reply to this email. In a hurry? Call ${phone}.\n\nSacred Sampling Solutions`,
    html,
  });
}
