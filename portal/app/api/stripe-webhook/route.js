import { sql } from "@/lib/db";
import { verifyStripeSignature, stripeGet, orderNumber } from "@/lib/stripe";
import { notifyOwnerNewOrder } from "@/lib/notify";
import { ensureAccountForEmail, sendWelcomeSetPassword } from "@/lib/accounts";
import { kvGet } from "@/lib/kv";
import { recordCommission } from "@/lib/affiliates";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Stripe calls this on every checkout. We record paid orders into `orders`
// so they appear in the fulfillment portal. Security is the signature check.
export async function POST(request) {
  const raw = await request.text();
  const sig = request.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!verifyStripeSignature(raw, sig, secret)) {
    return new Response("Invalid signature", { status: 400 });
  }

  let event;
  try {
    event = JSON.parse(raw);
  } catch {
    return new Response("Bad payload", { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const s = event.data.object || {};

    // Product name(s) — needs the secret key to expand line items.
    let kit = "";
    let qty = 1;
    try {
      const li = await stripeGet(`checkout/sessions/${s.id}/line_items?limit=20`);
      const items = li.data || [];
      qty = items.reduce((n, x) => n + (x.quantity || 1), 0) || 1;
      kit = items.map((x) => `${x.quantity || 1}× ${x.description || "Kit"}`).join(", ");
    } catch {
      // fall back to nothing; order still recorded
    }

    const cd = s.customer_details || {};
    const ship = s.shipping_details || (s.collected_information && s.collected_information.shipping_details) || {};
    const addr = ship.address || cd.address || {};
    const shipAddress = [
      addr.line1,
      addr.line2,
      [addr.city, addr.state, addr.postal_code].filter(Boolean).join(" "),
      addr.country,
    ].filter(Boolean).join(", ");

    // Promotion code + discount for campaign tracking. Retrieve the session with
    // the promotion code expanded so we store the human code (e.g. WELCOME25).
    let promoCode = null;
    let discountTotal = null;
    try {
      const full = await stripeGet(`checkout/sessions/${s.id}?expand[]=discounts.promotion_code`);
      discountTotal = full.total_details && full.total_details.amount_discount != null ? full.total_details.amount_discount : null;
      const d = (full.discounts || [])[0];
      if (d && d.promotion_code && typeof d.promotion_code === "object") promoCode = d.promotion_code.code || null;
      else if (d && d.promotion_code) {
        try { const pc = await stripeGet(`promotion_codes/${d.promotion_code}`); promoCode = pc.code || null; } catch {}
      }
      if (promoCode) promoCode = String(promoCode).toUpperCase();
    } catch {
      // discount capture is best-effort; order still records
    }

    // Self-heal the campaign columns (idempotent).
    try {
      await sql`alter table orders add column if not exists promo_code text`;
      await sql`alter table orders add column if not exists discount_total integer`;
    } catch {}

    let rows;
    try {
      rows = await sql`
        insert into orders
          (stripe_session_id, email, customer_name, amount_total, currency, kit_name, quantity, ship_name, ship_address, phone, promo_code, discount_total, status)
        values
          (${s.id}, ${cd.email || null}, ${cd.name || null}, ${s.amount_total ?? null}, ${s.currency || "usd"},
           ${kit || null}, ${qty}, ${ship.name || cd.name || null}, ${shipAddress || null}, ${cd.phone || null},
           ${promoCode}, ${discountTotal}, 'new')
        on conflict (stripe_session_id) do nothing
        returning id`;
    } catch {
      rows = await sql`
        insert into orders
          (stripe_session_id, email, customer_name, amount_total, currency, kit_name, quantity, ship_name, ship_address, phone, status)
        values
          (${s.id}, ${cd.email || null}, ${cd.name || null}, ${s.amount_total ?? null}, ${s.currency || "usd"},
           ${kit || null}, ${qty}, ${ship.name || cd.name || null}, ${shipAddress || null}, ${cd.phone || null}, 'new')
        on conflict (stripe_session_id) do nothing
        returning id`;
    }

    if (rows.length) {
      // Sacred Partners: credit the partner whose code (or ?ref= link) was used.
      // Commission base = products after the discount, before shipping and tax.
      await recordCommission({
        sessionId: s.id,
        orderId: rows[0].id,
        promoCode,
        ref: s.metadata && s.metadata.ref,
        productCents: Math.max(0, Number(s.amount_subtotal ?? s.amount_total ?? 0) - Number(discountTotal || 0)),
        buyerEmail: cd.email,
      });

      await notifyOwnerNewOrder({
        orderNumber: orderNumber(rows[0].id),
        kit_name: kit,
        customer_name: cd.name,
        email: cd.email,
        ship_name: ship.name || cd.name,
        ship_address: shipAddress,
        amount_total: s.amount_total,
      });

      // Auto-create a portal account for the buyer and email a set-password link,
      // so every customer can register their kit and view results. Best-effort.
      try {
        const acct = await ensureAccountForEmail({ email: cd.email, name: cd.name, phone: cd.phone });
        if (acct && acct.isNew && acct.token) {
          // Use the same customer-facing order number as the site (stored in KV by
          // the site's webhook, which may land a moment later).
          let orderNo = null;
          for (let i = 0; i < 8 && !orderNo; i++) {
            try { orderNo = await kvGet(`order:sid:${s.id}`); } catch {}
            if (!orderNo) await new Promise((r) => setTimeout(r, 1000));
          }
          await sendWelcomeSetPassword({ email: cd.email, name: cd.name, token: acct.token, orderNo: orderNo || orderNumber(rows[0].id) });
        }
      } catch {
        // never fail the webhook over account provisioning
      }
    }
  }

  return new Response("ok", { status: 200 });
}
