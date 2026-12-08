import type { SupabaseClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";

type StripeEventObject = {
  id: string;
  payment_status?: string;
  metadata?: { order_id?: string };
};

export const Route = createFileRoute("/api/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secretKey = process.env["STRIPE_SECRET_KEY"];
        const webhookSecret = process.env["STRIPE_WEBHOOK_SECRET"];

        if (!secretKey || !webhookSecret) {
          return Response.json({ error: "Stripe webhook não configurado." }, { status: 503 });
        }

        const signature = request.headers.get("stripe-signature");
        if (!signature) {
          return Response.json({ error: "Assinatura ausente." }, { status: 400 });
        }

        const payload = await request.text();
        const [{ default: Stripe }, { supabaseAdmin }] = await Promise.all([
          import("stripe"),
          import("@/integrations/supabase/client.server"),
        ]);
        const admin = supabaseAdmin as unknown as SupabaseClient;

        const stripe = new Stripe(secretKey);
        let event: { id: string; type: string; data: { object: unknown } };

        try {
          event = stripe.webhooks.constructEvent(payload, signature, webhookSecret) as typeof event;
        } catch (error) {
          const message = error instanceof Error ? error.message : "assinatura inválida";
          return Response.json({ error: message }, { status: 400 });
        }

        const relevant =
          event.type === "checkout.session.completed" ||
          event.type === "checkout.session.async_payment_succeeded" ||
          event.type === "payment_intent.succeeded";

        if (!relevant) return Response.json({ received: true });

        const object = event.data.object as StripeEventObject;
        let orderId = object.metadata?.order_id;

        if (!orderId) {
          // Fallback for payment_intent.succeeded events whose metadata was
          // not propagated: match through the payments row created at checkout.
          const { data: payment } = await admin
            .from("payments")
            .select("order_id")
            .eq("provider_payment_id", object.id)
            .maybeSingle();
          orderId = payment?.order_id;
        }

        if (!orderId) return Response.json({ received: true });

        const { data: existing } = await admin
          .from("payment_events")
          .select("id, processed")
          .eq("event_id", event.id)
          .maybeSingle();

        if (existing?.processed) return Response.json({ received: true, duplicate: true });

        if (!existing) {
          await admin.from("payment_events").insert({
            provider: "stripe",
            event_id: event.id,
            event_type: event.type,
            payload: event as unknown as Record<string, unknown>,
          });
        }

        const paid =
          event.type === "payment_intent.succeeded" ||
          object.payment_status === "paid" ||
          object.payment_status === "no_payment_required";

        if (!paid) return Response.json({ received: true, awaiting_payment: true });

        const now = new Date().toISOString();

        await admin
          .from("payments")
          .update({
            status: "succeeded",
            paid_at: now,
            raw_event: event as unknown as Record<string, unknown>,
          })
          .eq("order_id", orderId)
          .eq("status", "pending");

        await admin
          .from("orders")
          .update({ status: "paid" })
          .eq("id", orderId)
          .in("status", ["pending", "paid", "processing"]);

        const { error: fulfillError } = await admin.rpc("fulfill_order", { p_order_id: orderId });

        if (fulfillError) {
          console.error("[stripe] fulfill_order failed", fulfillError);
          return Response.json({ error: "Falha ao entregar o pedido." }, { status: 500 });
        }

        await admin.from("payment_events").update({ processed: true }).eq("event_id", event.id);

        return Response.json({ received: true });
      },
    },
  },
});
