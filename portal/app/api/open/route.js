// 1x1 open-tracking pixel for the "Your Results Are Ready" email.
import { sql } from "@/lib/db";
import { openToken } from "@/lib/openTrack";
import { ensureWorkflowColumns } from "@/lib/results";

export const dynamic = "force-dynamic";
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

export async function GET(req) {
  const u = new URL(req.url);
  const s = (u.searchParams.get("s") || "").toUpperCase();
  const t = u.searchParams.get("t") || "";
  if (s && t && t === openToken(s)) {
    try {
      await ensureWorkflowColumns();
      await sql`update sample_registrations set results_email_opened_at=coalesce(results_email_opened_at, now()) where sample_id=${s}`;
    } catch {}
  }
  return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
