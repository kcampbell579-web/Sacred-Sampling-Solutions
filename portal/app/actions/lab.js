"use server";

import { sql } from "@/lib/db";
import { verifyPin, setLabCookie, clearLabCookie, labAuthed } from "@/lib/labauth";
import { STATUS_LABELS } from "@/lib/status";
import { redirect } from "next/navigation";

export async function labLogin(formData) {
  const pin = (formData.get("pin") || "").toString();
  if (!verifyPin(pin)) redirect(`/lab?error=${encodeURIComponent("Incorrect PIN.")}`);
  setLabCookie();
  redirect("/lab");
}

export async function labLogout() {
  clearLabCookie();
  redirect("/lab");
}

export async function labSetStatus(formData) {
  if (!labAuthed()) redirect("/lab");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const status = (formData.get("status") || "").toString();
  if (!STATUS_LABELS.includes(status)) redirect(`/lab?id=${encodeURIComponent(sampleId)}`);

  await (await import("@/lib/results")).ensureWorkflowColumns();
  await sql`update sample_registrations set status=${status}, lab_received_at=case when ${status} in ('Received by Lab','In Analysis','Results Ready') then coalesce(lab_received_at, now()) else lab_received_at end where sample_id=${sampleId}`;
  redirect(`/lab?id=${encodeURIComponent(sampleId)}&ok=${encodeURIComponent("Status updated to " + status)}`);
}

export async function labAttachReport(formData) {
  if (!labAuthed()) redirect("/lab");
  const sampleId = (formData.get("sample_id") || "").toString().trim().toUpperCase();
  const reportUrl = (formData.get("report_url") || "").toString().trim();
  const summary = (formData.get("summary") || "").toString().trim();

  const { releaseResults } = await import("@/lib/results");
  const { firstRelease } = await releaseResults({ sampleId, reportLink: reportUrl, summary });

  if (firstRelease) {
    const { sendResultsReadyEmail } = await import("@/lib/email/resultsReady");
    await sendResultsReadyEmail(sampleId);
  }
  redirect(`/lab?id=${encodeURIComponent(sampleId)}&ok=${encodeURIComponent("Report attached — status set to Results Ready")}`);
}
