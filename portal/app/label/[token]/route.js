// Printable UPS label bought through the direct UPS API. The URL holds a
// random token, so only someone with the link (staff or the customer) sees it.
import { getUpsLabel } from "@/lib/ups";

export const dynamic = "force-dynamic";

export async function GET(_req, { params }) {
  const token = String(params?.token || "").replace(/[^a-f0-9]/gi, "");
  const label = token ? await getUpsLabel(token).catch(() => null) : null;
  if (!label) return new Response("Label not found.", { status: 404, headers: { "Content-Type": "text/plain" } });
  const mime = (label.format || "GIF").toUpperCase() === "PNG" ? "image/png" : "image/gif";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>UPS Label ${label.tracking || ""}</title>
<style>
  @page { size: 4in 6in; margin: 0; }
  html,body { margin:0; background:#fff; font-family: system-ui, sans-serif; }
  .bar { padding:12px 16px; display:flex; gap:12px; align-items:center; border-bottom:1px solid #ddd; }
  .bar button { font-size:16px; padding:8px 16px; border-radius:8px; border:0; background:#0a1f3d; color:#fff; cursor:pointer; }
  .page { width:4in; height:6in; margin:16px auto; position:relative; overflow:hidden; box-shadow:0 0 0 1px #ccc; }
  /* UPS returns the 4x6 label landscape; rotate it upright for a 4x6 sheet. */
  .page img { position:absolute; width:6in; height:4in; top:1in; left:-1in; transform:rotate(90deg); }
  @media print { .bar { display:none; } .page { margin:0; box-shadow:none; } }
</style></head><body>
<div class="bar"><button onclick="window.print()">Print Label</button><span>Tracking: <b>${label.tracking || "—"}</b> · print on a 4×6 label or plain paper.</span></div>
<div class="page"><img alt="UPS shipping label" src="data:${mime};base64,${label.image_b64}"></div>
</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
