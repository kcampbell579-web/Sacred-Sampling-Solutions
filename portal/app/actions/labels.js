"use server";

import { sql } from "@/lib/db";
import { fulfillAuthed } from "@/lib/fulfillauth";
import { KIT_TYPES } from "@/lib/catalog";
import { randomUUID } from "crypto";
import { redirect } from "next/navigation";

// Mint a batch of Sample IDs and log them, then show the printable QR sheet.
// IDs come from the sample_id_seq sequence, which starts at 13000 so they can't
// collide with IDs already in use. Each becomes SS-<CODE>-<n> (e.g. SS-NO2-13000)
// and the printed QR encodes /sampleregistration?id=<SampleID>.
export async function mintLabels(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");

  const code = (formData.get("kit_code") || "").toString().trim().toUpperCase();
  if (!KIT_TYPES[code]) {
    redirect("/fulfillment/labels?error=" + encodeURIComponent("Pick a kit type to generate labels for."));
  }

  let qty = parseInt((formData.get("qty") || "1").toString(), 10);
  if (!(qty > 0)) qty = 1;
  qty = Math.min(qty, 40); // one printable sheet at a time

  await (await import("@/lib/kitSeeds")).ensureKitTypeSeeds();
  // Self-healing setup so the tool works even before the migration is run.
  await sql`create sequence if not exists sample_id_seq start with 13000 increment by 1`;
  await sql`create table if not exists issued_sample_ids (
    sample_id  text primary key,
    kit_code   text not null,
    batch      text,
    created_at timestamptz not null default now()
  )`;

  const rows = await sql`select nextval('sample_id_seq')::int as n from generate_series(1, ${qty}::int)`;
  const batch = randomUUID();

  for (const r of rows) {
    const sid = `SS-${code}-${r.n}`;
    await sql`insert into issued_sample_ids (sample_id, kit_code, batch)
              values (${sid}, ${code}, ${batch})
              on conflict (sample_id) do nothing`;
  }

  redirect(`/fulfillment/labels?batch=${encodeURIComponent(batch)}`);
}

// ── Delete printed Sample IDs ───────────────────────────────────────────────
// Only IDs no customer has registered can be deleted. Registered IDs carry the
// customer's registration, chain of custody and results, so they are skipped.
// Deleted numbers are not reused; the sequence keeps counting up.
const back = (to, kind, msg) => redirect(`${to}${to.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}`);
const safeReturn = (v, fallback) => (typeof v === "string" && v.startsWith("/fulfillment") ? v : fallback);

export async function deleteSampleId(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const sid = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const to = safeReturn((formData.get("return_to") || "").toString(), "/fulfillment?tab=samples");
  if (!sid) back(to, "error", "No sample ID given.");
  const reg = await sql`select 1 from sample_registrations where sample_id=${sid}`;
  if (reg.length) back(to, "error", `${sid} is registered by a customer, so it can't be deleted here.`);
  const del = await sql`delete from issued_sample_ids where sample_id=${sid} returning sample_id`;
  back(to, del.length ? "ok" : "error", del.length ? `Deleted ${sid}.` : `${sid} wasn't found.`);
}

export async function deleteBatch(formData) {
  if (!fulfillAuthed()) redirect("/fulfillment");
  const batch = (formData.get("batch") || "").toString();
  if (!batch) back("/fulfillment/labels", "error", "No batch given.");
  const del = await sql`
    delete from issued_sample_ids i
    where i.batch=${batch}
      and not exists (select 1 from sample_registrations r where r.sample_id=i.sample_id)
    returning sample_id`;
  const kept = await sql`select sample_id from issued_sample_ids where batch=${batch} order by sample_id`;
  const msg = `Deleted ${del.length} label${del.length === 1 ? "" : "s"}.` +
    (kept.length ? ` Kept ${kept.length} already registered by customers: ${kept.map((r) => r.sample_id).join(", ")}.` : "");
  back("/fulfillment/labels", "ok", msg);
}
