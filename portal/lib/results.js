// Releasing results to a customer. Self-heals the tables first, because an
// older database may have the original `results` table (kit_id/report_url)
// or be missing columns, which made Attach & release crash.
import { sql } from "@/lib/db";

export async function ensureResultsSchema() {
  await sql`create table if not exists results (
    id          bigint generated always as identity primary key,
    sample_id   text,
    report_pdf  text,
    analytes    jsonb,
    summary     text,
    released_at timestamptz not null default now())`;
  await sql`alter table results add column if not exists sample_id text`;
  await sql`alter table results add column if not exists report_pdf text`;
  await sql`alter table results add column if not exists analytes jsonb`;
  await sql`alter table results add column if not exists summary text`;
  await sql`alter table results add column if not exists released_at timestamptz not null default now()`;
  // Legacy column from the first schema: must not block new rows.
  await sql`do $$ begin
    if exists (select 1 from information_schema.columns where table_name='results' and column_name='kit_id') then
      execute 'alter table results alter column kit_id drop not null';
    end if; end $$`;
  await sql`alter table sample_registrations add column if not exists lab_report_pdf text`;
  await sql`create table if not exists result_files (
    sample_id    text primary key,
    pdf_b64      text not null,
    filename     text,
    content_type text,
    created_at   timestamptz not null default now())`;
}

// Returns { firstRelease }.
export async function releaseResults({ sampleId, reportLink, summary }) {
  await ensureResultsSchema();
  const prev = await sql`select status from sample_registrations where sample_id=${sampleId}`;
  const firstRelease = (prev[0]?.status || "") !== "Results Ready";
  await sql`update sample_registrations set lab_report_pdf=${reportLink || null}, status='Results Ready' where sample_id=${sampleId}`;
  await sql`delete from results where sample_id=${sampleId}`;
  await sql`insert into results (sample_id, report_pdf, summary) values (${sampleId}, ${reportLink || null}, ${summary || null})`;
  return { firstRelease };
}

export async function saveResultFile({ sampleId, b64, filename, contentType }) {
  await ensureResultsSchema();
  await sql`insert into result_files (sample_id, pdf_b64, filename, content_type)
            values (${sampleId}, ${b64}, ${filename}, ${contentType})
            on conflict (sample_id) do update
              set pdf_b64=excluded.pdf_b64, filename=excluded.filename,
                  content_type=excluded.content_type, created_at=now()`;
}
