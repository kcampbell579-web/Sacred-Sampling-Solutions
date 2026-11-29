"use server";

import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { fulfillAuthed } from "@/lib/fulfillauth";
import {
  createThread, addMessage, getThread, userOwnsThread, setThreadStatus,
  notifyStaffNewMessage, emailCustomerReply,
} from "@/lib/messages";

const s = (f, k) => (f.get(k) || "").toString().trim();
const go = (path, kind, msg) => redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);

// ── Customer (portal) ──────────────────────────────────────────────────────
export async function customerAsk(formData) {
  const user = await requireUser();
  const subject = s(formData, "subject");
  const body = s(formData, "body");
  let sampleId = s(formData, "sample_id").toUpperCase();
  if (!body) go("/messages?new=1", "error", "Please type your question.");
  if (sampleId) {
    const own = await sql`select 1 from sample_registrations where sample_id=${sampleId} and user_id=${user.id}`;
    if (!own.length) sampleId = "";
  }
  const id = await createThread({
    userId: user.id, name: user.name, email: user.email, phone: user.phone,
    subject: subject || (sampleId ? `Question about ${sampleId}` : "Question from the portal"),
    sampleId, source: "portal", body,
  });
  await notifyStaffNewMessage(id, { name: user.name, email: user.email, subject, sampleId, body });
  go(`/messages?t=${id}`, "ok", "Message sent. We'll reply here and by email.");
}

export async function customerReply(formData) {
  const user = await requireUser();
  const id = Number(s(formData, "thread_id"));
  const body = s(formData, "body");
  const t = id ? await getThread(id) : null;
  if (!userOwnsThread(user, t)) redirect("/messages");
  if (!body) go(`/messages?t=${id}`, "error", "Please type a reply.");
  await addMessage(id, "customer", body);
  await notifyStaffNewMessage(id, { name: t.name || user.name, email: t.email || user.email, subject: t.subject, sampleId: t.sample_id, body, isReply: true });
  go(`/messages?t=${id}`, "ok", "Reply sent.");
}

// ── Staff (Fulfillment panel) ──────────────────────────────────────────────
export async function staffReply(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(s(formData, "thread_id"));
  const body = s(formData, "body");
  const back = `/fulfillment?tab=messages&t=${id}`;
  const t = id ? await getThread(id) : null;
  if (!t) redirect("/fulfillment?tab=messages");
  if (!body) go(back, "error", "Type a reply first.");
  await addMessage(id, "staff", body);
  const emailed = await emailCustomerReply(t, body);
  go(back, "ok", emailed ? `Reply sent and emailed to ${t.email}.` : "Reply saved. Email not sent (check RESEND_API_KEY) — the customer will see it in their portal.");
}

export async function staffSetStatus(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const id = Number(s(formData, "thread_id"));
  const status = s(formData, "status");
  await setThreadStatus(id, status);
  go(`/fulfillment?tab=messages&t=${id}`, "ok", `Marked ${status}.`);
}
