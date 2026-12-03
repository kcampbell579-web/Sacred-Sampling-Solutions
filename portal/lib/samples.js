// Every Sample ID the business knows about: IDs minted on QR label sheets
// (issued_sample_ids) merged with IDs customers have registered
// (sample_registrations). "Used" = registered by a customer.
import { sql } from "./db";

export const SAMPLE_FILTERS = [["", "All"], ["used", "Used"], ["unused", "Not yet registered"]];

async function ensureIssued() {
  await sql`create table if not exists issued_sample_ids (
    sample_id  text primary key,
    kit_code   text not null,
    batch      text,
    created_at timestamptz not null default now()
  )`;
}

export async function listSamples({ filter = "", q = "" } = {}) {
  await ensureIssued();
  const term = String(q || "").trim();
  const like = term ? `%${term.replace(/[\\%_]/g, (c) => "\\" + c)}%` : null;
  const f = filter === "used" || filter === "unused" ? filter : "";
  try {
    return await sql`
      select coalesce(r.sample_id, i.sample_id)              as sample_id,
             coalesce(r.kit_code, i.kit_code)                as kit_code,
             r.kit_panel,
             i.created_at                                     as issued_at,
             r.created_at                                     as registered_at,
             (r.sample_id is not null)                        as used,
             r.customer_name, r.email, r.status, r.tracking_number, r.coc_created
      from issued_sample_ids i
      full outer join sample_registrations r on r.sample_id = i.sample_id
      where (${f} = '' or (${f} = 'used' and r.sample_id is not null) or (${f} = 'unused' and r.sample_id is null))
        and (${like}::text is null
             or coalesce(r.sample_id, i.sample_id) ilike ${like}
             or coalesce(r.email, '') ilike ${like}
             or coalesce(r.customer_name, '') ilike ${like})
      order by coalesce(r.created_at, i.created_at) desc nulls last, 1 desc
      limit 2000`;
  } catch {
    return [];
  }
}

export async function sampleCounts() {
  await ensureIssued();
  const out = { all: 0, used: 0, unused: 0 };
  try {
    const r = await sql`
      select count(*)::int as all_n,
             count(r.sample_id)::int as used_n
      from issued_sample_ids i
      full outer join sample_registrations r on r.sample_id = i.sample_id`;
    out.all = r[0]?.all_n || 0;
    out.used = r[0]?.used_n || 0;
    out.unused = out.all - out.used;
  } catch {}
  return out;
}
