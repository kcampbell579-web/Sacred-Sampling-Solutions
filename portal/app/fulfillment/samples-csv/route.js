import { fulfillAuthed } from "@/lib/fulfillauth";
import { listSamples } from "@/lib/samples";

export const dynamic = "force-dynamic";

const cell = (v) => {
  if (v == null) return "";
  const s = v instanceof Date ? v.toISOString() : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// CSV of the Samples tab (same filter + search), staff only.
export async function GET(req) {
  if (!fulfillAuthed()) return new Response("Unauthorized", { status: 401 });
  const u = new URL(req.url);
  const rows = await listSamples({ filter: u.searchParams.get("type") || "", q: u.searchParams.get("q") || "" });
  const head = ["Sample ID", "Kit code", "Kit", "Used", "Customer", "Email", "Status", "Issued", "Registered", "Return tracking"];
  const lines = [head.join(",")].concat(rows.map((r) => [
    r.sample_id, r.kit_code, r.kit_panel, r.used ? "Yes" : "No", r.customer_name, r.email, r.status,
    r.issued_at, r.registered_at, r.tracking_number,
  ].map(cell).join(",")));
  const date = new Date().toISOString().slice(0, 10);
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sample-numbers-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
