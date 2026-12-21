// Prepaid UPS return labels via the Shippo REST API.
//
// The Shippo token lives ONLY in the SHIPPO_API_TOKEN env var (Vercel → Settings
// → Environment Variables). Use your LIVE token (shippo_live_…) to buy real
// labels; a TEST token (shippo_test_…) returns a sample label without charging.
import { LAB_ADDRESS, PARCEL, CARRIERS, SHIP_FROM, OUTBOUND_PARCEL } from "./shipconfig";
import { upsConfigured, createUpsLabel } from "./ups";

const BASE = "https://api.goshippo.com";

function token() {
  const t = process.env.SHIPPO_API_TOKEN;
  if (!t) {
    throw new Error(
      "SHIPPO_API_TOKEN is not set. Add it in Vercel → Settings → Environment Variables (Shippo dashboard → Settings → API → your Live token, starts with shippo_live_)."
    );
  }
  return t;
}

async function shippo(path, body) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: {
      Authorization: "ShippoToken " + token(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.detail || data?.__all__ || `Shippo request failed (${res.status}).`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  return data;
}

// Buy the cheapest preferred-carrier rate. If that carrier account refuses the
// label (e.g. UPS "shipper number cannot be used"), try the cheapest rate on
// each OTHER connected carrier account — failed attempts are not charged.
async function buyCheapest(rates, shipment = {}) {
  // Only ever buy from the allowed carriers (UPS). Never fall back to USPS or
  // anyone else — if UPS returned no price, stop and say why.
  const pool = rates.filter((r) => CARRIERS.includes((r.provider || "").toUpperCase()));
  if (!pool.length) {
    const why = (Array.isArray(shipment.messages) ? shipment.messages : [])
      .filter((m) => /ups/i.test(`${m.source || ""} ${m.text || ""}`))
      .map((m) => m.text).filter(Boolean).slice(0, 2).join(" | ");
    throw new Error(`UPS did not return a price for this shipment, so no label was bought.${why ? " UPS said: " + why : " Check that your UPS account is active in Shippo (Settings → Carriers)."}`);
  }
  const sorted = pool.slice().sort((a, b) => parseFloat(a.amount) - parseFloat(b.amount));
  const perAccount = [];
  const seen = new Set();
  for (const r of sorted) {
    const acct = r.carrier_account || r.object_id;
    if (seen.has(acct)) continue;
    seen.add(acct);
    perAccount.push(r);
  }
  const errors = [];
  for (const choose of perAccount.slice(0, 4)) {
    const tx = await shippo("/transactions/", { rate: choose.object_id, label_file_type: "PDF", async: false });
    if (tx.status === "SUCCESS" && tx.label_url) {
      return {
        carrier: choose.provider || "UPS",
        service: choose.servicelevel?.name || "",
        rate: choose.amount || "",
        tracking: tx.tracking_number || "",
        labelUrl: tx.label_url || "",
      };
    }
    const msgs = Array.isArray(tx.messages) ? tx.messages.map((m) => m.text || m).filter(Boolean).join("; ") : "";
    errors.push(msgs || "Shippo could not create the label.");
  }
  throw new Error(errors.join(" | Next account: ") || "Shippo could not create the label. Please try again.");
}

// customer: { name, street1, street2, city, state, zip, phone, email }
// Returns { carrier, service, rate, tracking, labelUrl }.
export async function createReturnLabel(customer, opts = {}) {
  const addressTo = opts.address || LAB_ADDRESS;
  const parcel = opts.parcel || PARCEL;
  if (!addressTo.street1) {
    throw new Error("The lab address for this kit isn't set up yet, so a return label can't be made. Please contact support@sacredsamplingsolutions.com and we'll send one.");
  }
  if (upsConfigured()) return createUpsLabel({ from: customer, to: addressTo, parcel, isReturn: true });
  // Shippo return labels: give the addresses as the ORIGINAL shipment (lab ->
  // customer) and Shippo swaps them on the label, so it ships customer -> lab.
  // (Passing customer -> lab here made Shippo swap it back to the customer.)
  const shipment = await shippo("/shipments/", {
    address_from: addressTo,
    address_to: { country: "US", ...customer },
    parcels: [parcel],
    extra: { is_return: true },
    async: false,
  });

  const rates = Array.isArray(shipment.rates) ? shipment.rates : [];
  if (!rates.length) {
    throw new Error(
      "No shipping rates came back. Check the return address, and confirm a UPS carrier is connected in your Shippo account."
    );
  }

  return buyCheapest(rates, shipment);
}

// Outbound label: Sacred (SHIP_FROM) -> customer. Bought from the fulfillment
// dashboard. `to` = { name, street1, street2, city, state, zip, phone, email }.
// Returns { carrier, service, rate, tracking, labelUrl }.
export async function createOutboundLabel(to, opts = {}) {
  const parcel = opts.parcel || OUTBOUND_PARCEL;
  if (upsConfigured()) return createUpsLabel({ from: SHIP_FROM, to, parcel });
  const shipment = await shippo("/shipments/", {
    address_from: { country: "US", ...SHIP_FROM },
    address_to: { country: "US", ...to },
    parcels: [parcel],
    async: false,
  });

  const rates = Array.isArray(shipment.rates) ? shipment.rates : [];
  if (!rates.length) {
    throw new Error(
      "No shipping rates came back. Check the ship-to address, and confirm a UPS carrier is connected in your Shippo account."
    );
  }

  return buyCheapest(rates, shipment);
}

// Identifies which Shippo account the portal is connected to, without ever
// exposing the token: key kind (live/test), last 4 characters, and the
// carrier accounts that token can use. Never throws.
export async function shippoAccountInfo() {
  const t = process.env.SHIPPO_API_TOKEN || "";
  if (!t) return { set: false };
  const kind = t.startsWith("shippo_live_") ? "live" : t.startsWith("shippo_test_") ? "test" : "unknown";
  const info = { set: true, kind, last4: t.slice(-4), carriers: [], error: null };
  try {
    const res = await fetch(BASE + "/carrier_accounts?results=25", {
      headers: { Authorization: "ShippoToken " + t },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.detail || `Shippo returned HTTP ${res.status}.`;
      info.error = typeof msg === "string" ? msg : JSON.stringify(msg);
    } else {
      info.carriers = (data.results || []).map((c) => ({
        id: c.object_id,
        code: c.carrier || "",
        carrier: c.carrier_name || c.carrier || "carrier",
        accountId: c.account_id || "",
        active: !!c.active,
        shippoAccount: !!c.is_shippo_account,
      }));
    }
  } catch (e) {
    info.error = e?.message || "Could not reach Shippo.";
  }
  return info;
}
