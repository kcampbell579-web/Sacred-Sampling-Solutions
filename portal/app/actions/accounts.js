"use server";

// Staff tools for customer accounts (Fulfillment → Accounts). PIN-protected.
import { sql } from "@/lib/db";
import { fulfillAuthed } from "@/lib/fulfillauth";
import { hashPassword } from "@/lib/auth";
import { createPasswordToken, sendPasswordResetEmail } from "@/lib/accounts";
import { redirect } from "next/navigation";

const PORTAL_BASE = process.env.PORTAL_BASE_URL || "https://app.sacredsamplingsolutions.com";

function back(params) {
  redirect(`/fulfillment?tab=accounts&${new URLSearchParams(params).toString()}`);
}

async function userFrom(formData) {
  const id = Number(formData.get("id"));
  if (!id) return null;
  const rows = await sql`select id, name, email from users where id=${id}`;
  return rows[0] || null;
}

// Set a new password directly (for yourself, or a customer on the phone).
export async function staffSetPassword(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const u = await userFrom(formData);
  const pw = (formData.get("password") || "").toString();
  const q = (formData.get("q") || "").toString();
  if (!u) back({ q, error: "Account not found." });
  if (pw.length < 8) back({ q, error: "Passwords must be at least 8 characters." });
  await sql`update users set password_hash=${hashPassword(pw)} where id=${u.id}`;
  await sql`delete from sessions where user_id=${u.id}`.catch(() => {});
  back({ q, ok: `New password set for ${u.email}. They can log in with it now.` });
}

// Create a one-time reset link and show it on screen (copy it into a text or email).
export async function staffResetLink(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const u = await userFrom(formData);
  const q = (formData.get("q") || "").toString();
  if (!u) back({ q, error: "Account not found." });
  const token = await createPasswordToken(u.id, 2);
  back({ q, ok: `Reset link for ${u.email} (works once, expires in 48 hours):`, link: `${PORTAL_BASE}/set-password?token=${token}` });
}

// Email the reset link to the customer.
export async function staffEmailReset(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const u = await userFrom(formData);
  const q = (formData.get("q") || "").toString();
  if (!u) back({ q, error: "Account not found." });
  const token = await createPasswordToken(u.id, 2);
  const r = await sendPasswordResetEmail({ email: u.email, name: u.name, token });
  if (r && r.ok === false) back({ q, error: `Email to ${u.email} failed: ${r.error}. Use "Get Link" instead.` });
  back({ q, ok: `Reset email sent to ${u.email}.` });
}
