import { createHmac, timingSafeEqual } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

function verifyHeaderSignature(rawBody: string, header: string, secret: string): boolean {
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const idx = part.indexOf("=");
      return [part.slice(0, idx), part.slice(idx + 1)];
    }),
  );
  const ts = Number(parts["t"]);
  const signature = parts["v1"] ?? "";
  if (!ts || !signature) return false;
  if (Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
  return timingSafeStringEqual(expected, signature);
}

function verifyBodySignature(
  payload: {
    order_reference?: unknown;
    order_status?: unknown;
    message?: unknown;
    signature?: unknown;
  },
  secret: string,
): boolean {
  const canonical = `${String(payload.order_reference ?? "")}|${String(payload.order_status ?? "")}|${String(payload.message ?? "")}`;
  const expected = createHmac("sha256", secret).update(canonical).digest("base64");
  return timingSafeStringEqual(expected, String(payload.signature ?? ""));
}

export const Route = createFileRoute("/api/topix/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["TOPIX_WEBHOOK_SECRET"];
        if (!secret) {
          return Response.json({ error: "Webhook não configurado." }, { status: 503 });
        }

        const rawBody = await request.text();
        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(rawBody) as Record<string, unknown>;
        } catch {
          return Response.json({ error: "Payload inválido." }, { status: 400 });
        }

        const header = request.headers.get("x-topix-signature") ?? "";
        const headerOk = header ? verifyHeaderSignature(rawBody, header, secret) : false;
        const bodyOk = verifyBodySignature(payload, secret);
        if (!headerOk && !bodyOk) {
          return Response.json({ error: "Assinatura inválida." }, { status: 401 });
        }

        const reference = String(payload["order_reference"] ?? "");
        const status = String(payload["order_status"] ?? "");
        const [
          { parseTopixReference, parseTopixTracking, serializeTopixTracking },
          { supabaseAdmin },
        ] = await Promise.all([
          import("@/lib/topix.server"),
          import("@/integrations/supabase/client.server"),
        ]);
        const parsedReference = parseTopixReference(reference);
        if (!parsedReference) return Response.json({ received: true });

        const admin = supabaseAdmin as unknown as SupabaseClient;
        const { data: item } = await admin
          .from("order_items")
          .select("id, order_id, quantity, delivery_status")
          .eq("id", parsedReference.orderItemId)
          .maybeSingle();
        if (!item) return Response.json({ error: "Item não encontrado." }, { status: 404 });
        const itemRow = item as {
          id: string;
          order_id: string;
          quantity: number;
          delivery_status: string;
        };
        const quantity = Math.max(1, Math.floor(itemRow.quantity || 1));

        if (status === "pending") {
          await admin
            .from("topups")
            .update({ status: "processing" })
            .eq("order_item_id", itemRow.id)
            .neq("status", "delivered");
          return Response.json({ received: true });
        }

        if (status === "successful") {
          const { data: topup } = await admin
            .from("topups")
            .select("id, status, provider_ref")
            .eq("order_item_id", itemRow.id)
            .maybeSingle();
          const tracking = parseTopixTracking(
            (topup as { provider_ref?: unknown } | null)?.provider_ref,
          );
          if (!tracking.deliveredUnits.includes(parsedReference.unit)) {
            tracking.deliveredUnits.push(parsedReference.unit);
          }

          if (tracking.deliveredUnits.length < quantity) {
            if (topup) {
              await admin
                .from("topups")
                .update({
                  provider_ref: serializeTopixTracking(tracking),
                  status: "processing",
                })
                .eq("order_item_id", itemRow.id);
            } else {
              const { data: orderRow } = await admin
                .from("orders")
                .select("metadata")
                .eq("id", itemRow.order_id)
                .maybeSingle();
              const metadata = (orderRow?.metadata ?? {}) as Record<string, unknown>;
              const playerId = String(metadata["player_id"] ?? metadata["userid"] ?? "").trim();
              if (playerId) {
                await admin.from("topups").insert({
                  order_item_id: itemRow.id,
                  player_id: playerId,
                  server: String(metadata["serverid"] ?? metadata["server"] ?? "").trim() || null,
                  status: "processing",
                  provider_ref: serializeTopixTracking(tracking),
                });
              }
            }
            return Response.json({ received: true });
          }

          const { error: fulfillError } = await admin.rpc("fulfill_order", {
            p_order_id: itemRow.order_id,
          });
          if (fulfillError) {
            console.error("[topix] fulfill_order falhou:", fulfillError);
            return Response.json({ error: "Falha ao entregar o pedido." }, { status: 500 });
          }
          await admin
            .from("topups")
            .update({
              provider_ref: serializeTopixTracking(tracking),
              status: "delivered",
              delivered_at: new Date().toISOString(),
            })
            .eq("order_item_id", itemRow.id);
          return Response.json({ received: true });
        }

        if (status === "error" || status === "cancelled") {
          await admin.from("topups").update({ status: "failed" }).eq("order_item_id", itemRow.id);
          await admin
            .from("order_items")
            .update({ delivery_status: "failed" })
            .eq("id", itemRow.id);
          return Response.json({ received: true });
        }

        return Response.json({ received: true });
      },
    },
  },
});
