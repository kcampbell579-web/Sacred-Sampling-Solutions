// Centralized order workflow status for the Fulfillment Orders tab.
// Colors: red = we must act, blue = waiting on customer/carrier,
// yellow = waiting on the lab, green = completed and closed.
import { statusIndex } from "./status";

export const WORKFLOW = [
  { key: "fulfill",  label: "Awaiting Fulfillment",   head: "#F9E2E2", body: "#FFF6F6", accent: "#B82F36", rank: 0 },
  { key: "report",   label: "Report Required",        head: "#F9E2E2", body: "#FFF6F6", accent: "#B82F36", rank: 1 },
  { key: "lab",      label: "At Laboratory",          head: "#FFF0C2", body: "#FFFBEE", accent: "#966400", rank: 2 },
  { key: "return",   label: "Awaiting Sample Return", head: "#DEEBFC", body: "#F5F9FF", accent: "#2563B9", rank: 3 },
  { key: "complete", label: "Completed",              head: "#DCEDE2", body: "#F4FAF6", accent: "#278354", rank: 4 },
];
export const WF = Object.fromEntries(WORKFLOW.map((w) => [w.key, w]));

// order: { status, closed_at }, reg: primary sample registration, backLive: return tracking status
export function workflowFor({ order, reg, backLive }) {
  if (order.closed_at) return WF.complete;
  if (String(order.status) === "new") return WF.fulfill;
  const idx = reg ? statusIndex(reg.status) : -1;
  if (idx >= 6 || (reg && reg.lab_results_at)) return WF.report;
  if (idx >= 4 || backLive === "DELIVERED") return WF.lab;
  return WF.return;
}
