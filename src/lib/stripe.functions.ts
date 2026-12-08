import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type CheckoutInput = {
  orderId: string;
  origin: string;
};

function assertCheckoutInput(value: unknown): CheckoutInput {
  if (typeof value !== "object" || value === null) throw new Error("Dados inválidos.");
  const input = value as Partial<CheckoutInput>;
  if (typeof input.orderId !== "string" || input.orderId.length < 10)
    throw new Error("Pedido inválido.");
  if (typeof input.origin !== "string" || !/^https?:\/\//.test(input.origin))
    throw new Error("Origem inválida.");
  return { orderId: input.orderId, origin: input.origin.replace(/\/+$/, "") };
}

/**
 * Creates a Stripe Checkout Session for an existing pending order.
 * Prices always come from the order rows written by create_order(), never
 * from the browser.
 */
export const createStripeCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(assertCheckoutInput)
  .handler(async ({ data, context }) => {
    const secretKey = process.env["STRIPE_SECRET_KEY"];
    if (!secretKey) {
      throw new Error(
        "Stripe ainda não está configurado. Adicione STRIPE_SECRET_KEY e STRIPE_WEBHOOK_SECRET nas variáveis de ambiente.",
      );
    }

    const [{ supabaseAdmin }, stripeModule] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("stripe"),
    ]);
    const Stripe = stripeModule.default;
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const { data: order, error } = await admin
      .from("orders")
      .select("*, order_items(*)")
      .eq("id", data.orderId)
      .eq("buyer_id", context.userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!order) throw new Error("Pedido não encontrado.");
    if (order.status !== "pending") throw new Error("Este pedido não está aguardando pagamento.");
    if (order.total_cents <= 0) throw new Error("Pedido gratuito não usa checkout.");

    const items = (order.order_items ?? []) as {
      product_name: string;
      unit_price_cents: number;
      quantity: number;
    }[];
    if (items.length === 0) throw new Error("Pedido sem itens.");

    const stripe = new Stripe(secretKey);

    const { data: profile } = await admin
      .from("users")
      .select("email")
      .eq("id", context.userId)
      .maybeSingle();

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: profile?.email ?? undefined,
      client_reference_id: order.id,
      metadata: { order_id: order.id, order_number: order.order_number },
      // So a payment_intent.succeeded webhook can also be matched back to
      // this order even if the Checkout Session event is delayed/missed.
      payment_intent_data: {
        metadata: { order_id: order.id, order_number: order.order_number },
      },
      success_url: `${data.origin}/checkout/success?order=${order.id}`,
      cancel_url: `${data.origin}/checkout?order=${order.id}&cancelled=1`,
      line_items: items.map((item) => ({
        quantity: item.quantity,
        price_data: {
          currency: (order.currency || "BRL").toLowerCase(),
          unit_amount: item.unit_price_cents,
          product_data: { name: item.product_name },
        },
      })),
    });

    if (!session.url) throw new Error("Stripe não retornou uma URL de checkout.");

    await admin.from("payments").upsert(
      {
        order_id: order.id,
        provider: "stripe",
        provider_payment_id: session.id,
        status: "pending",
        amount_cents: order.total_cents,
        currency: order.currency,
        method: "card",
        client_secret: typeof session.client_secret === "string" ? session.client_secret : null,
      },
      { onConflict: "provider_payment_id" },
    );

    await admin.from("orders").update({ checkout_url: session.url }).eq("id", order.id);

    return { url: session.url };
  });

/**
 * Free products skip Stripe. This validates the order total server-side before
 * fulfilling it, so a client cannot turn a paid order into a free one.
 */
export const fulfillFreeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    if (typeof value !== "object" || value === null || !("orderId" in value)) {
      throw new Error("Pedido inválido.");
    }
    const orderId = (value as { orderId: unknown }).orderId;
    if (typeof orderId !== "string") throw new Error("Pedido inválido.");
    return { orderId };
  })
  .handler(async ({ data, context }) => {
    // RLS already restricts this read to the buyer. The SECURITY DEFINER RPC
    // re-checks ownership and that the server-calculated total is zero.
    const client = context.supabase as unknown as SupabaseClient;
    const { data: order, error } = await client
      .from("orders")
      .select("id, total_cents, status")
      .eq("id", data.orderId)
      .eq("buyer_id", context.userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!order) throw new Error("Pedido não encontrado.");
    if (order.total_cents !== 0) throw new Error("Este pedido exige pagamento.");
    if (order.status === "delivered") return { ok: true };

    const { error: fulfillError } = await client.rpc("fulfill_free_order", {
      p_order_id: order.id,
    });
    if (fulfillError) throw new Error(fulfillError.message);
    return { ok: true };
  });
