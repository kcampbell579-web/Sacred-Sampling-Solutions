// Direct UPS API (no Shippo): OAuth + Shipping + Rating.
//
// Set these in Vercel (portal project) → Settings → Environment Variables:
//   UPS_CLIENT_ID, UPS_CLIENT_SECRET  — from developer.ups.com → Apps → your app
//   UPS_ACCOUNT_NUMBER                — your 6-character UPS shipper number
// Optional: UPS_SERVICE_CODE (default "03" = UPS Ground), UPS_ENV=test (sandbox).
// When all three are set, labels are bought straight from UPS instead of Shippo.
import { sql } from "@/lib/db";
import { randomBytes } from "crypto";
import { SHIP_FROM } from "./shipconfig";

const HOST = process.env.UPS_ENV === "test" ? "https://wwwcie.ups.com" : "https://onlinetools.ups.com";
const SERVICE_NAMES = { "01": "UPS Next Day Air", "02": "UPS 2nd Day Air", "03": "UPS Ground", "12": "UPS 3 Day Select", "13": "UPS Next Day Air Saver" };

export function upsConfigured() {
  return !!(process.env.UPS_CLIENT_ID && process.env.UPS_CLIENT_SECRET && process.env.UPS_ACCOUNT_NUMBER);
}
const acct = () => (process.env.UPS_ACCOUNT_NUMBER || "").trim().toUpperCase();
const serviceCode = () => (process.env.UPS_SERVICE_CODE || "03").trim();

let cached = { token: null, exp: 0 };
async function accessToken() {
  if (cached.token && Date.now() < cached.exp - 60000) return cached.token;
  const basic = Buffer.from(`${process.env.UPS_CLIENT_ID}:${process.env.UPS_CLIENT_SECRET}`).toString("base64");
  const res = await fetch(HOST + "/security/v1/oauth/token", {
    method: "POST",
    headers: { Authorization: "Basic " + basic, "Content-Type": "application/x-www-form-urlencoded", "x-merchant-id": acct() },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    throw new Error("UPS login failed: " + upsError(data, res.status) + " Check UPS_CLIENT_ID / UPS_CLIENT_SECRET in Vercel.");
  }
  cached = { token: data.access_token, exp: Date.now() + Number(data.expires_in || 3600) * 1000 };
  return cached.token;
}

function upsError(data, status) {
  const errs = data?.response?.errors || data?.errors;
  if (Array.isArray(errs) && errs.length) return errs.map((e) => `${e.message || ""}${e.code ? ` (code ${e.code})` : ""}`).join("; ");
  return data?.error_description || data?.message || `HTTP ${status}.`;
}

async function ups(path, body) {
  const res = await fetch(HOST + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + (await accessToken()),
      "Content-Type": "application/json",
      transId: randomBytes(8).toString("hex"),
      transactionSrc: "sacredsampling",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error("UPS: " + upsError(data, res.status));
  return data;
}

const clip = (s, n = 35) => String(s || "").trim().slice(0, n);
const digits = (s) => String(s || "").replace(/\D/g, "").slice(-10) || "6318752958";

function party(a, extra = {}) {
  return {
    Name: clip(a.company || a.name),
    AttentionName: clip(a.name),
    Phone: { Number: digits(a.phone) },
    Address: {
      AddressLine: [a.street1, a.street2].map((x) => clip(x)).filter(Boolean),
      City: clip(a.city, 30),
      StateProvinceCode: String(a.state || "").trim().toUpperCase().slice(0, 2),
      PostalCode: String(a.zip || "").trim(),
      CountryCode: "US",
    },
    ...extra,
  };
}

function pkg(parcel, description) {
  const oz = parseFloat(parcel.weight || "32");
  const lbs = Math.max(0.1, (parcel.mass_unit === "lb" ? oz : oz / 16)).toFixed(1);
  return {
    Description: description,
    Packaging: { Code: "02", Description: "Package" },
    Dimensions: {
      UnitOfMeasurement: { Code: "IN" },
      Length: String(parcel.length), Width: String(parcel.width), Height: String(parcel.height),
    },
    PackageWeight: { UnitOfMeasurement: { Code: "LBS" }, Weight: lbs },
  };
}

async function ensureLabelTable() {
  await sql`create table if not exists ups_labels (
    token      text primary key,
    tracking   text,
    format     text,
    image_b64  text not null,
    created_at timestamptz not null default now())`;
}

export async function getUpsLabel(token) {
  await ensureLabelTable();
  const rows = await sql`select tracking, format, image_b64 from ups_labels where token=${token}`;
  return rows[0] || null;
}

// from/to: { name, company?, street1, street2, city, state, zip, phone }
// isReturn: customer (from) -> lab (to), billed to our account as a UPS return label.
// Returns { carrier, service, rate, tracking, labelUrl }.
export async function createUpsLabel({ from, to, parcel, isReturn = false }) {
  const shipper = party(SHIP_FROM, { ShipperNumber: acct() });
  const shipment = {
    Description: "Environmental test kit",
    Shipper: shipper,
    ShipFrom: party(from),
    ShipTo: party(to),
    PaymentInformation: { ShipmentCharge: [{ Type: "01", BillShipper: { AccountNumber: acct() } }] },
    Service: { Code: serviceCode(), Description: SERVICE_NAMES[serviceCode()] || "UPS" },
    Package: [pkg(parcel, isReturn ? "Water/air samples" : "Test kit")],
  };
  if (isReturn) shipment.ReturnService = { Code: "9" }; // UPS Print Return Label

  const data = await ups("/api/shipments/v2409/ship", {
    ShipmentRequest: {
      Request: { RequestOption: "nonvalidate", TransactionReference: { CustomerContext: "Sacred Sampling" } },
      Shipment: shipment,
      LabelSpecification: { LabelImageFormat: { Code: "GIF" }, LabelStockSize: { Height: "6", Width: "4" } },
    },
  });

  const results = data?.ShipmentResponse?.ShipmentResults || {};
  const pr = Array.isArray(results.PackageResults) ? results.PackageResults[0] : results.PackageResults || {};
  const image = pr?.ShippingLabel?.GraphicImage;
  const tracking = pr?.TrackingNumber || results.ShipmentIdentificationNumber || "";
  if (!image) throw new Error("UPS created the shipment but returned no label image.");

  await ensureLabelTable();
  const token = randomBytes(18).toString("hex");
  await sql`insert into ups_labels (token, tracking, format, image_b64) values (${token}, ${tracking}, ${pr?.ShippingLabel?.ImageFormat?.Code || "GIF"}, ${image})`;

  const charge = results?.NegotiatedRateCharges?.TotalCharge?.MonetaryValue || results?.ShipmentCharges?.TotalCharges?.MonetaryValue || "";
  return {
    carrier: "UPS",
    service: SERVICE_NAMES[serviceCode()] || "UPS",
    rate: charge,
    tracking,
    labelUrl: `/label/${token}`,
  };
}

// Free check that the credentials and account number work: asks UPS for a
// Ground rate from your ship-from address to the lab. Buys nothing.
export async function testUpsConnection(to) {
  if (!upsConfigured()) return { ok: false, error: "UPS_CLIENT_ID, UPS_CLIENT_SECRET and UPS_ACCOUNT_NUMBER are not all set in Vercel." };
  try {
    const data = await ups("/api/rating/v2409/Rate", {
      RateRequest: {
        Request: { RequestOption: "Rate" },
        Shipment: {
          Shipper: party(SHIP_FROM, { ShipperNumber: acct() }),
          ShipFrom: party(SHIP_FROM),
          ShipTo: party(to),
          PaymentDetails: { ShipmentCharge: [{ Type: "01", BillShipper: { AccountNumber: acct() } }] },
          Service: { Code: serviceCode() },
          Package: [pkg({ length: "10", width: "8", height: "4", weight: "32", mass_unit: "oz" }, "Test kit")],
        },
      },
    });
    const r = data?.RateResponse?.RatedShipment;
    const rs = Array.isArray(r) ? r[0] : r;
    const amt = rs?.TotalCharges?.MonetaryValue;
    return { ok: true, rate: amt || "" };
  } catch (e) {
    return { ok: false, error: e?.message || "UPS check failed." };
  }
}
