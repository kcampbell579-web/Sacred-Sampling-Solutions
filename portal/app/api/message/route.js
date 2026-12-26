import { sql } from "@/lib/db";
import { createThread, notifyStaffNewMessage, emailCustomerAck, validEmail, ensureMessageTables } from "@/lib/messages";
import { markHandoff } from "@/lib/chatLog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public endpoint for the website "Questions?" widget. Creates a thread in
// Fulfillment → Messages and emails the owner. Cross-origin; text/plain body
// avoids a CORS preflight.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Max-Age": "86400",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req) {
  let b = {};
  try { const t = await req.text(); b = t ? JSON.parse(t) : {}; } catch { b = {}; }

  // Honeypot: real visitors never fill the hidden "website" field.
  if (b.website) return json({ ok: true });

  const name = String(b.name || "").trim();
  const email = String(b.email || "").trim();
  const body = String(b.message || "").trim();
  if (!name || !validEmail(email) || body.length < 2) return json({ ok: false, error: "Please add your name, a valid email and your message." }, 400);
  if (body.length > 5000) return json({ ok: false, error: "Please keep your message under 5,000 characters." }, 400);

  try {
    await ensureMessageTables();
    // Light rate limit: at most 5 new conversations per email address per hour.
    const recent = await sql`select count(*)::int n from message_threads where lower(email)=lower(${email}) and created_at > now() - interval '1 hour'`;
    if ((recent[0]?.n || 0) >= 5) return json({ ok: false, error: "You've sent several messages recently. We'll reply soon." }, 429);

    const id = await createThread({
      name, email, phone: b.phone, subject: b.subject || "Website question",
      source: String(b.page || "website").slice(0, 300), body,
    });
    if (b.chatSessionId) await markHandoff(String(b.chatSessionId).replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64));
    await notifyStaffNewMessage(id, { name, email, subject: b.subject || "Website question", body });
    await emailCustomerAck({ name, email, subject: b.subject, body }).catch(() => {});
    return json({ ok: true });
  } catch {
    return json({ ok: false, error: "Something went wrong. Please email support@sacredsamplingsolutions.com." }, 500);
  }
}
