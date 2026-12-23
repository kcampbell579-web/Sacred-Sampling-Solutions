// Expected laboratory turnaround, configurable by kit code or matrix.
// Override in Vercel with TURNAROUND_JSON, e.g.
//   {"ASF":{"days":7,"business":true},"water":{"days":10,"business":true}}
// Lookup order: kit code → matrix → default.
const DEFAULTS = {
  default:  { days: 10, business: true },
  water:    { days: 10, business: true },   // 7–10 business days
  material: { days: 7,  business: true },   // asbestos 5–7 business days
  air:      { days: 10, business: true },
};

function config() {
  try { return { ...DEFAULTS, ...(JSON.parse(process.env.TURNAROUND_JSON || "{}")) }; } catch { return DEFAULTS; }
}

export function turnaroundFor({ code, matrix } = {}) {
  const c = config();
  return c[String(code || "").toUpperCase()] || c[String(matrix || "").toLowerCase()] || c.default;
}

const DAY = 86400000;
const startOfDay = (d) => { const x = new Date(d); x.setUTCHours(12, 0, 0, 0); return x; };
const isWeekend = (d) => { const w = d.getUTCDay(); return w === 0 || w === 6; };

export function addDays(start, n, business) {
  const d = startOfDay(start);
  if (!business) return new Date(d.getTime() + n * DAY);
  let left = n;
  while (left > 0) { d.setTime(d.getTime() + DAY); if (!isWeekend(d)) left--; }
  return d;
}

// Days between two dates (whole days), counting business days if asked.
export function daysBetween(a, b, business) {
  let s = startOfDay(a), e = startOfDay(b), n = 0;
  const sign = e >= s ? 1 : -1;
  if (sign < 0) [s, e] = [e, s];
  if (!business) return sign * Math.round((e - s) / DAY);
  const d = new Date(s);
  while (d < e) { d.setTime(d.getTime() + DAY); if (!isWeekend(d)) n++; }
  return sign * n;
}

// { receivedAt, endedAt, days, total, expectedAt, remaining, overdue, level: ok|soon|late, done, business }
export function labClock({ receivedAt, resultsAt, code, matrix, now = new Date() }) {
  if (!receivedAt) return null;
  const t = turnaroundFor({ code, matrix });
  const end = resultsAt ? new Date(resultsAt) : now;
  const days = Math.max(0, daysBetween(receivedAt, end, t.business));
  const expectedAt = addDays(receivedAt, t.days, t.business);
  const remaining = daysBetween(now, expectedAt, t.business);
  const overdue = !resultsAt && remaining < 0 ? -remaining : 0;
  const level = resultsAt ? "done" : overdue > 0 ? "late" : remaining <= 2 ? "soon" : "ok";
  return { receivedAt: new Date(receivedAt), endedAt: resultsAt ? new Date(resultsAt) : null, days, total: t.days, business: t.business, expectedAt, remaining, overdue, level, done: !!resultsAt };
}
