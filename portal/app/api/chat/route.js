// Website chat assistant (Claude). Public, cross-origin; text/plain body avoids
// a CORS preflight. Answers from lib/chatKnowledge.js and hands off to a person
// (portal Messages) when it can't help. Disabled until ANTHROPIC_API_KEY is set.
import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT } from "@/lib/chatKnowledge";
import { logChat } from "@/lib/chatLog";
import { sendViaResend } from "@/lib/email/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Max-Age": "86400",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const enabled = () => !!process.env.ANTHROPIC_API_KEY && process.env.CHAT_ASSISTANT !== "off";

export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }
export function GET() { return json({ enabled: enabled() }); }

let client = null;
const HANDOFF = "[[HANDOFF]]";

export async function POST(req) {
  if (!enabled()) return json({ ok: false, offline: true });
  let b = {};
  try { const t = await req.text(); b = t ? JSON.parse(t) : {}; } catch { b = {}; }
  if (b.website) return json({ ok: true, reply: "" }); // honeypot

  const sessionId = String(b.sessionId || "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
  // Keep the last 12 turns; strip anything that isn't plain user/assistant text.
  const history = (Array.isArray(b.messages) ? b.messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }))
    .slice(-12);
  while (history.length && history[0].role !== "user") history.shift();
  if (!sessionId || !history.length || history[history.length - 1].role !== "user") {
    return json({ ok: false, error: "Please type a question." }, 400);
  }

  try {
    client = client || new Anthropic();
    const response = await client.beta.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 4000,
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      cache_control: { type: "ephemeral" },
      system: SYSTEM_PROMPT,
      messages: history,
    });
    let text = "";
    if (response.stop_reason !== "refusal") {
      for (const block of response.content) if (block.type === "text") text += block.text;
    }
    text = text.trim();
    let handoff = text.includes(HANDOFF);
    text = text.replace(HANDOFF, "").trim();
    if (!text) { text = "I'm not able to help with that here, but our team can."; handoff = true; }

    // Log the chat and alert the owner on the first message of each new chat.
    try {
      const transcript = [...history, { role: "assistant", content: text }];
      const isNew = await logChat({ id: sessionId, page: String(b.page || "").slice(0, 300), transcript });
      if (isNew && process.env.CHAT_EMAIL_ALERTS !== "off") {
        const to = process.env.OWNER_EMAIL || "info@sacredsamplingsolutions.com";
        await sendViaResend({
          kind: "chat alert", to,
          subject: `New website chat: "${history[history.length - 1].content.slice(0, 60)}"`,
          text: `Someone started a chat on ${b.page || "the website"}.\n\nThey asked: ${history[history.length - 1].content}\n\nAssistant replied: ${text}\n\nRead all chats: https://app.sacredsamplingsolutions.com/fulfillment?tab=messages&type=chats`,
        });
      }
    } catch {}

    return json({ ok: true, reply: text, handoff });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return json({ ok: false, error: "We're getting a lot of questions right now. Please try again in a minute, or send us a message." }, 429);
    if (error instanceof Anthropic.AuthenticationError) return json({ ok: false, offline: true });
    return json({ ok: false, error: "The assistant is unavailable right now. Please send us a message instead." }, 502);
  }
}
