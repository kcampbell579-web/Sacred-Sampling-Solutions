// Customer account provisioning — auto-create a portal account from a paid
// order and email a "set your password" link. Best-effort and self-contained
// so it can't break the Stripe webhook.
import { sql } from "@/lib/db";
import { hashPassword } from "@/lib/auth";
import { randomBytes } from "crypto";
import { sendViaResend, logEmailFailure } from "@/lib/email/log";

const PORTAL_BASE = process.env.PORTAL_BASE_URL || "https://app.sacredsamplingsolutions.com";

// Create a one-time password-set token for a user (default 14-day expiry).
export async function ensurePasswordResets() {
  await sql`create table if not exists password_resets (
    token      text primary key,
    user_id    bigint not null references users(id) on delete cascade,
    expires_at timestamptz not null,
    created_at timestamptz not null default now())`;
}

export async function createPasswordToken(userId, days = 14) {
  await ensurePasswordResets();
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + days * 86400000).toISOString();
  await sql`insert into password_resets (token, user_id, expires_at) values (${token}, ${userId}, ${expires})`;
  return token;
}

// Ensure a portal account exists for this email.
// Returns { userId, isNew, token } — token is set only when a new account was created.
export async function ensureAccountForEmail({ email, name, phone }) {
  const em = String(email || "").trim().toLowerCase();
  if (!em) return null;
  const existing = await sql`select id from users where lower(email)=${em}`;
  if (existing.length) return { userId: existing[0].id, isNew: false, token: null };
  // Unusable random password; the customer sets a real one via the emailed link.
  const placeholder = hashPassword(randomBytes(24).toString("hex"));
  const rows = await sql`
    insert into users (name, email, phone, password_hash)
    values (${name || em}, ${em}, ${phone || null}, ${placeholder})
    returning id`;
  const token = await createPasswordToken(rows[0].id);
  return { userId: rows[0].id, isNew: true, token };
}

// Email the welcome / set-password link via Resend. Failures are logged (Fulfillment → Dashboard).
export const SUPPORT_PHONE = process.env.SUPPORT_PHONE || "631-875-2958";
export const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || "support@sacredsamplingsolutions.com";

export async function sendWelcomeSetPassword({ email, name, token, orderNo }) {
  if (!token || !email) return;
  const link = `${PORTAL_BASE}/set-password?token=${encodeURIComponent(token)}`;
  const first = String(name || "").trim().split(/\s+/)[0] || "";
  const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const tel = SUPPORT_PHONE.replace(/[^0-9+]/g, "");
  const html = `<!doctype html><html><body style="margin:0;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 28px rgba(16,38,74,.08)">
        <tr><td bgcolor="#0a1f3d" style="padding:26px 34px;background:#0a1f3d;">
          <img src="https://www.sacredsamplingsolutions.com/assets/logo.png" width="190" alt="Sacred Sampling Solutions" style="display:block;width:190px;height:auto;border:0">
        </td></tr>
        <tr><td style="padding:30px 34px">
          <h1 style="margin:0 0 14px;font-size:24px;line-height:1.2;color:#10264a">We Set Up Your Results Account${first ? `, ${esc(first)}` : ""}</h1>
          ${orderNo ? `<p style="margin:0 0 16px;font-size:14px;color:#304663">Order number: <b style="font-family:Menlo,Consolas,monospace;color:#10264a">${esc(orderNo)}</b></p>` : ""}
          <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#304663">Thanks for your order! <b>You don't need to sign up.</b> We created a free Sacred Sampling account for you automatically with your order. It's where you register your kit, track it to the lab, and view your results.</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#304663">Set a password to get started:</p>
          <a href="${link}" style="display:inline-block;background:#1071ef;color:#fff;text-decoration:none;font-weight:800;font-size:16px;padding:15px 26px;border-radius:9px">Set My Password &rarr;</a>
          <p style="margin:24px 0 0;font-size:15px;line-height:1.6;color:#304663">Questions? Just reply to this email, or call us at <a href="tel:${tel}" style="color:#1071ef;text-decoration:none;font-weight:700">${esc(SUPPORT_PHONE)}</a>.</p>
          <p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#8897aa">This link is valid for 14 days. If you didn't place an order, you can ignore this email.</p>
        </td></tr>
        <tr><td style="padding:20px 34px;background:#0e2a4d;color:#a9bdd3;font-size:11px">&copy; ${new Date().getFullYear()} Sacred Sampling Solutions</td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
  const text = `We set up your results account${first ? `, ${first}` : ""}.\n${orderNo ? `Order number: ${orderNo}\n` : ""}\nYou don't need to sign up. We created a free Sacred Sampling account for you automatically with your order. It's where you register your kit, track it to the lab, and view your results.\n\nSet your password: ${link}\n\nQuestions? Reply to this email or call ${SUPPORT_PHONE}.\n\nThis link is valid for 14 days.`;
  return sendViaResend({
    kind: "welcome", to: email,
    subject: orderNo ? `Your Order ${orderNo} Includes a Free Results Account` : "Your Order Includes a Free Results Account",
    html, text, replyTo: SUPPORT_EMAIL,
  });
}

// Email a password-reset link via Resend. Failures are logged (Fulfillment → Dashboard).
export async function sendPasswordResetEmail({ email, name, token }) {
  if (!token || !email) return;
  const link = `${PORTAL_BASE}/set-password?token=${encodeURIComponent(token)}`;
  const first = String(name || "there").trim().split(/\s+/)[0] || "there";
  const html = `<!doctype html><html><body style="margin:0;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:560px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 28px rgba(16,38,74,.08)">
        <tr><td bgcolor="#0a1f3d" style="padding:26px 34px;background:#0a1f3d;">
          <img src="https://www.sacredsamplingsolutions.com/assets/logo.png" width="190" alt="Sacred Sampling Solutions" style="display:block;width:190px;height:auto;border:0">
        </td></tr>
        <tr><td style="padding:30px 34px">
          <h1 style="margin:0 0 14px;font-size:24px;line-height:1.2;color:#10264a">Reset your password, ${first}.</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#304663">We received a request to reset the password for your Sacred Sampling account. Click below to choose a new one:</p>
          <a href="${link}" style="display:inline-block;background:#1071ef;color:#fff;text-decoration:none;font-weight:800;font-size:16px;padding:15px 26px;border-radius:9px">Set a new password &rarr;</a>
          <p style="margin:20px 0 0;font-size:13px;line-height:1.5;color:#8897aa">This link is valid for 48 hours. If you didn't request a reset, you can safely ignore this email — your password won't change.</p>
        </td></tr>
        <tr><td style="padding:20px 34px;background:#0e2a4d;color:#a9bdd3;font-size:11px">&copy; ${new Date().getFullYear()} Sacred Sampling Solutions</td></tr>
      </table>
    </td></tr></table>
  </body></html>`;
  return sendViaResend({ kind: "password reset", to: email, subject: "Reset your Sacred Sampling password", html });
}
