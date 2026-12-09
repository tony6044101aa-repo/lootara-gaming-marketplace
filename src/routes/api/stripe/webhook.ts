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

        // The platform commission is recorded only now, after the payment
        // has been approved. It is idempotent per order item, so Stripe
        // retries cannot duplicate it.
        const { error: commissionError } = await admin.rpc("record_order_commissions", {
          p_order_id: orderId,
        });
        if (commissionError) {
          console.error("[stripe] Falha ao registrar as comissões do pedido:", commissionError);
          return Response.json({ error: "Falha ao registrar o pedido." }, { status: 500 });
        }

        // External supplier items: purchase the account first and store its
        // credentials as the product key; fulfill_order then assigns/delivers.
        const { data: orderItems } = await admin
          .from("order_items")
          .select("id, product_id, quantity, delivery_status")
          .eq("order_id", orderId)
          .eq("delivery_status", "pending");

        const pendingItems = (orderItems ?? []) as {
          id: string;
          product_id: string;
          quantity: number;
        }[];

        if (pendingItems.length > 0) {
          const { data: products } = await admin
            .from("products")
            .select("id, external_source, external_game, external_item_id, metadata")
            .in(
              "id",
              pendingItems.map((item) => item.product_id),
            );
          const productById = new Map(
            (
              (products ?? []) as {
                id: string;
                external_source: string | null;
                external_game: string | null;
                external_item_id: string | null;
                metadata: Record<string, unknown> | null;
              }[]
            ).map((product) => [product.id, product]),
          );

          const legasItems = pendingItems.filter((item) => {
            const product = productById.get(item.product_id);
            // Manual supplier items (combos/SMM) are fulfilled by the seller
            // after payment; only account purchases happen automatically here.
            return (
              product?.external_source === "legas" &&
              product.external_game !== "smm" &&
              product.external_game !== "steam-combos"
            );
          });

          if (legasItems.length > 0) {
            const { purchaseLegasCredentials } = await import("@/lib/legas.server");

            for (const item of legasItems) {
              const product = productById.get(item.product_id);
              if (!product?.external_game || !product.external_item_id) continue;

              const { data: existingKey } = await admin
                .from("digital_keys")
                .select("id")
                .eq("product_id", item.product_id)
                .eq("is_used", false)
                .limit(1)
                .maybeSingle();
              if (existingKey) continue;

              try {
                const credentials = await purchaseLegasCredentials({
                  game: product.external_game,
                  accountId: product.external_item_id,
                });
                const { error: keyError } = await admin.from("digital_keys").insert({
                  product_id: item.product_id,
                  key_value: credentials.formatted,
                  is_used: false,
                });
                if (keyError) throw keyError;
              } catch (error) {
                console.error("[stripe] Falha ao adquirir produto externo:", error);
                return Response.json({ error: "Falha ao entregar o pedido." }, { status: 500 });
              }
            }
          }

          // Topix top-up items: submit the supplier order now; the actual
          // delivery is released by the signed Topix webhook on success.
          const topixItems = pendingItems.filter(
            (item) => productById.get(item.product_id)?.external_source === "topix",
          );

          if (topixItems.length > 0) {
            const {
              TopixApiError,
              checkTopixUser,
              parseTopixTracking,
              serializeTopixTracking,
              submitTopixOrder,
            } = await import("@/lib/topix.server");
            const { data: orderRow } = await admin
              .from("orders")
              .select("metadata")
              .eq("id", orderId)
              .maybeSingle();
            const metadata = (orderRow?.metadata ?? {}) as Record<string, unknown>;
            const fieldsByGame = (metadata["topup"] ?? {}) as Record<
              string,
              Record<string, unknown>
            >;

            // Per-game delivery data collected at checkout (player id, server,
            // character name). Older orders stored a single player_id/server.
            const fieldsFor = (game: string) => {
              const entry = fieldsByGame[game];
              const source =
                entry && typeof entry === "object"
                  ? entry
                  : {
                      userid: metadata["player_id"] ?? metadata["userid"],
                      serverid: metadata["serverid"] ?? metadata["server"],
                      charname: metadata["charname"],
                    };
              return {
                userid: String(source["userid"] ?? "").trim(),
                serverid: String(source["serverid"] ?? "").trim() || null,
                charname: String(source["charname"] ?? "").trim() || null,
              };
            };

            const topixGames = [
              ...new Set(
                topixItems
                  .map((item) => productById.get(item.product_id)?.external_game)
                  .filter((game): game is string => Boolean(game)),
              ),
            ];
            let invalidTopixUser = false;
            for (const game of topixGames) {
              const fields = fieldsFor(game);
              // Gift cards have no player fields; nothing to validate.
              if (!fields.userid) continue;
              try {
                await checkTopixUser({ game, ...fields });
              } catch (error) {
                if (error instanceof TopixApiError && error.code === "404") {
                  invalidTopixUser = true;
                  break;
                }
                console.warn(
                  "[stripe] Não foi possível validar o jogador no fornecedor de recargas; seguindo para o envio:",
                  error,
                );
              }
            }

            if (invalidTopixUser) {
              for (const item of topixItems) {
                const fields = fieldsFor(productById.get(item.product_id)?.external_game ?? "");
                await admin.from("topups").upsert(
                  {
                    order_item_id: item.id,
                    player_id: fields.userid || "gift-card",
                    server: fields.serverid,
                    status: "failed",
                  },
                  { onConflict: "order_item_id" },
                );
                await admin
                  .from("order_items")
                  .update({ delivery_status: "failed" })
                  .eq("id", item.id);
              }
              await admin
                .from("payment_events")
                .update({ processed: true })
                .eq("event_id", event.id);
              return Response.json({ received: true });
            }

            for (const item of topixItems) {
              const product = productById.get(item.product_id);
              const denom = String(product?.metadata?.["denom"] ?? "").trim();
              if (!product?.external_game || !denom) continue;

              const fields = fieldsFor(product.external_game);
              const quantity = Math.max(1, Math.floor(item.quantity || 1));
              const { data: existingTopup } = await admin
                .from("topups")
                .select("id, status, provider_ref")
                .eq("order_item_id", item.id)
                .maybeSingle();
              const existingTopupRow = existingTopup as {
                id: string;
                status?: string;
                provider_ref?: unknown;
              } | null;
              if (
                existingTopupRow?.status === "delivered" ||
                existingTopupRow?.status === "failed"
              ) {
                continue;
              }

              const tracking = parseTopixTracking(existingTopupRow?.provider_ref);

              if (!existingTopupRow) {
                const { error: insertError } = await admin.from("topups").insert({
                  order_item_id: item.id,
                  player_id: fields.userid || "gift-card",
                  server: fields.serverid,
                  status: "processing",
                  provider_ref: serializeTopixTracking(tracking),
                });
                if (insertError) {
                  console.error("[stripe] Falha ao registrar a recarga:", insertError);
                  return Response.json({ error: "Falha ao entregar o pedido." }, { status: 500 });
                }
              }

              try {
                for (let unit = 1; unit <= quantity; unit += 1) {
                  if (tracking.orders[unit - 1]) continue;
                  const reference =
                    quantity > 1 ? `lootara-${item.id}-${unit}` : `lootara-${item.id}`;
                  const submitted = await submitTopixOrder({
                    game: product.external_game,
                    userid: fields.userid,
                    serverid: fields.serverid,
                    charname: fields.charname,
                    denom,
                    reference,
                  });
                  tracking.orders[unit - 1] = submitted.orderId;
                  const { error: updateError } = await admin
                    .from("topups")
                    .update({
                      provider_ref: serializeTopixTracking(tracking),
                      status: "processing",
                    })
                    .eq("order_item_id", item.id);
                  if (updateError) throw updateError;
                }
              } catch (error) {
                console.error("[stripe] Falha ao enviar pedido ao fornecedor de recargas:", error);
                return Response.json({ error: "Falha ao entregar o pedido." }, { status: 500 });
              }
            }

            await admin.from("payment_events").update({ processed: true }).eq("event_id", event.id);
            return Response.json({ received: true });
          }
        }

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
