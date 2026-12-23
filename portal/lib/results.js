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
  await ensureWorkflowColumns();
  await sql`create table if not exists result_files (
    sample_id    text primary key,
    pdf_b64      text not null,
    filename     text,
    content_type text,
    created_at   timestamptz not null default now())`;
}

// Timestamps that drive the order workflow colors, lab clock and the
// "released → emailed → opened → viewed → downloaded" milestones.
let wfReady = false;
export async function ensureWorkflowColumns() {
  if (wfReady) return;
  await sql`alter table sample_registrations add column if not exists lab_report_pdf text`;
  await sql`alter table sample_registrations add column if not exists lab_received_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists lab_results_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_released_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_emailed_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_email_opened_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_viewed_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_last_viewed_at timestamptz`;
  await sql`alter table sample_registrations add column if not exists results_view_count int not null default 0`;
  await sql`alter table sample_registrations add column if not exists results_downloaded_at timestamptz`;
  await sql`alter table orders add column if not exists closed_at timestamptz`;
  wfReady = true;
}

// Returns { firstRelease }.
export async function releaseResults({ sampleId, reportLink, summary }) {
  await ensureResultsSchema();
  const prev = await sql`select status from sample_registrations where sample_id=${sampleId}`;
  const firstRelease = (prev[0]?.status || "") !== "Results Ready";
  await sql`update sample_registrations set lab_report_pdf=${reportLink || null}, status='Results Ready',
    lab_received_at=coalesce(lab_received_at, now()), lab_results_at=coalesce(lab_results_at, now()),
    results_released_at=coalesce(results_released_at, now()) where sample_id=${sampleId}`;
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
