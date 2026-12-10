import { unsubscribe, unsubToken } from "@/lib/abandoned";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const page = (title, body) => new Response(
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#eef4fb;font-family:Arial,Helvetica,sans-serif;color:#10264a">
<div style="max-width:480px;margin:60px auto;background:#fff;border-radius:14px;padding:28px 26px;text-align:center">
<img src="https://www.sacredsamplingsolutions.com/assets/logo-color.png" width="170" alt="Sacred Sampling Solutions" style="display:block;margin:0 auto 18px;height:auto">
<h1 style="font-size:22px;margin:0 0 10px">${title}</h1><p style="font-size:15px;line-height:1.6;color:#304663;margin:0">${body}</p></div></body></html>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
);

async function handle(req) {
  const u = new URL(req.url);
  const email = (u.searchParams.get("e") || "").trim().toLowerCase();
  const t = u.searchParams.get("t") || "";
  if (!email || t !== unsubToken(email)) return { ok: false };
  await unsubscribe(email);
  return { ok: true };
}

// Link in the email footer.
export async function GET(req) {
  const r = await handle(req).catch(() => ({ ok: false }));
  return r.ok
    ? page("You're unsubscribed", "You won't get cart reminder emails from us anymore. Order confirmations, kit updates and results emails still arrive as usual.")
    : page("Link not valid", "This unsubscribe link isn't valid. Email support@sacredsamplingsolutions.com and we'll remove you right away.");
}

// One-click unsubscribe from the mail app (List-Unsubscribe-Post).
export async function POST(req) {
  const r = await handle(req).catch(() => ({ ok: false }));
  return new Response(r.ok ? "ok" : "invalid", { status: r.ok ? 200 : 400 });
}
