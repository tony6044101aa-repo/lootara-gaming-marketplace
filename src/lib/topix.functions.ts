import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { slugify } from "@/lib/format";
import { ensureAdminStore } from "@/lib/legas.functions";
import { TopixApiError, topixPost } from "@/lib/topix.server";

type TopixGamesResponse = { code?: unknown; info?: Record<string, unknown> };
type TopixDenominationsResponse = Record<string, number>;

async function fetchUsdBrlRate(admin: SupabaseClient): Promise<number | null> {
  try {
    const response = await fetch("https://open.er-api.com/v6/latest/USD");
    if (response.ok) {
      const data = (await response.json()) as { rates?: { BRL?: unknown } };
      const rate = Number(data.rates?.BRL);
      if (Number.isFinite(rate) && rate > 0) {
        await admin.from("settings").upsert(
          [
            { key: "topix_usd_brl_rate", value: rate, is_public: true },
            { key: "topix_rate_updated_at", value: new Date().toISOString(), is_public: true },
          ],
          { onConflict: "key" },
        );
        return rate;
      }
    }
  } catch (error) {
    console.error("[topix] Falha ao buscar câmbio:", error);
  }

  const { data } = await admin
    .from("settings")
    .select("value")
    .eq("key", "topix_usd_brl_rate")
    .maybeSingle();
  const cached = Number((data as { value?: unknown } | null)?.value);
  return Number.isFinite(cached) && cached > 0 ? cached : null;
}

async function readTopixMarkupPercent(admin: SupabaseClient): Promise<number> {
  const { data } = await admin
    .from("settings")
    .select("value")
    .eq("key", "topix_markup_percent")
    .maybeSingle();
  const raw = Number((data as { value?: unknown } | null)?.value);
  return Number.isFinite(raw) ? Math.min(50, Math.max(0, raw)) : 20;
}

type TopixGameFieldsResponse = {
  info?: { fields?: unknown; inputs?: unknown; notes?: unknown };
};

// The API budget is 20 requests/minute (shared). Each run imports games until
// the budget runs out and keeps the cursor on the last processed game, so the
// full catalog fills up over a few runs without skipping anything.
const TOPIX_GAMES_PER_SYNC = 15;

function isGiftCardGame(name: string): boolean {
  return /gift\s*card|giftcard|cart[ãa]o\s*presente/i.test(name);
}

async function syncTopixCatalog(admin: SupabaseClient, userId: string) {
  const gamesData = await topixPost<TopixGamesResponse>("/topix_games_data", {});
  const info = (gamesData.info ?? {}) as Record<string, unknown>;
  const games = Object.entries(info)
    .map(([code, value]) => {
      const [namePart, imagePart] = String(value ?? "").split("|");
      return {
        code,
        name: (namePart || code).trim(),
        image: imagePart && /^https?:\/\//i.test(imagePart) ? imagePart : null,
      };
    })
    .filter((game) => game.code)
    .sort((a, b) => a.code.localeCompare(b.code));

  if (games.length === 0) return { imported: 0, skipped: 0, failed: 0, rate: 0, games: 0 };

  const rate = await fetchUsdBrlRate(admin);
  if (!rate) throw new Error("Não foi possível obter o câmbio USD/BRL no momento.");

  const markupPercent = await readTopixMarkupPercent(admin);
  const { sellerId, storeId } = await ensureAdminStore(admin, userId);

  const category = (
    await admin.from("product_categories").select("id").eq("slug", "recargas").maybeSingle()
  ).data as { id: string } | null;

  const { data: cursorRow } = await admin
    .from("settings")
    .select("value")
    .eq("key", "topix_catalog_cursor")
    .maybeSingle();
  const cursor = typeof cursorRow?.value === "string" ? cursorRow.value : "";
  const cursorIndex = cursor ? games.findIndex((game) => game.code === cursor) : -1;
  const startIndex = cursorIndex >= 0 ? (cursorIndex + 1) % games.length : 0;

  const batch = Array.from(
    { length: Math.min(TOPIX_GAMES_PER_SYNC, games.length) },
    (_, offset) => games[(startIndex + offset) % games.length]!,
  );

  let imported = 0;
  let skipped = 0;
  let failed = 0;
  let lastProcessed = "";
  let rateLimited = false;

  for (const game of batch) {
    try {
      // Reuse the fields cached on an existing product to save API calls.
      const { data: existingFieldRow } = await admin
        .from("products")
        .select("metadata")
        .eq("external_source", "topix")
        .eq("external_game", game.code)
        .limit(1)
        .maybeSingle();
      const cachedFields = (existingFieldRow?.metadata ?? {}) as Record<string, unknown>;

      let fields: string[] = Array.isArray(cachedFields["fields"])
        ? cachedFields["fields"].map(String)
        : [];
      let inputs: unknown[] = Array.isArray(cachedFields["inputDefinitions"])
        ? (cachedFields["inputDefinitions"] as unknown[])
        : [];

      if (fields.length === 0 && !cachedFields["fieldsChecked"]) {
        const fieldsData = await topixPost<TopixGameFieldsResponse>("/topix_game_fields", {
          game: game.code,
        });
        const fieldsInfo = (fieldsData.info ?? {}) as Record<string, unknown>;
        fields = Array.isArray(fieldsInfo["fields"]) ? fieldsInfo["fields"].map(String) : [];
        inputs = Array.isArray(fieldsInfo["inputs"]) ? fieldsInfo["inputs"] : [];
      }

      const denominations = await topixPost<TopixDenominationsResponse>(
        "/topix_api_denominations",
        { game: game.code, currency: "USD" },
      );
      const entries = Object.entries(denominations)
        .map(([denom, usdPrice]) => ({ denom: String(denom), usdPrice: Number(usdPrice) }))
        .filter((entry) => entry.denom && Number.isFinite(entry.usdPrice) && entry.usdPrice > 0)
        .sort((a, b) => {
          const an = Number(a.denom);
          const bn = Number(b.denom);
          if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
          return a.denom.localeCompare(b.denom);
        });

      const giftCard = isGiftCardGame(game.name);

      for (const entry of entries) {
        const externalItemId = `${game.code}:${entry.denom}`;
        const basePriceCents = Math.round(entry.usdPrice * rate * 100);
        const salePriceCents = Math.round(basePriceCents * (1 + markupPercent / 100));
        try {
          const metadata = {
            supplier: "topix",
            game: game.code,
            gameName: game.name,
            denom: entry.denom,
            usdPrice: entry.usdPrice,
            fxRate: rate,
            markupPercent,
            basePriceCents,
            fields,
            fieldsChecked: true,
            inputDefinitions: inputs,
            isGiftCard: giftCard,
          };

          const { data: existing } = await admin
            .from("products")
            .select("id")
            .eq("external_item_id", externalItemId)
            .maybeSingle();

          if (existing) {
            await admin
              .from("products")
              .update({
                price_cents: salePriceCents,
                thumbnail_url: game.image,
                metadata,
              })
              .eq("id", (existing as { id: string }).id);
            skipped += 1;
            continue;
          }

          const name = `${game.name} — ${entry.denom}`.slice(0, 120);
          const slug =
            `${slugify(name) || "topup"}-${entry.denom.toLowerCase().replace(/[^a-z0-9]+/g, "")}`.slice(
              0,
              120,
            );

          const { error: insertError } = await admin.from("products").insert({
            seller_id: sellerId,
            store_id: storeId,
            category_id: category?.id ?? null,
            platform_id: null,
            type: "topup",
            status: "active",
            name,
            slug,
            short_description: giftCard
              ? `Gift card ${game.name}. Código entregue após o pagamento.`
              : `Recarga para ${game.name}. Entrega automática após o pagamento.`,
            description: giftCard
              ? `${entry.denom} em ${game.name}. O código é liberado na sua biblioteca após a confirmação do pagamento.`
              : `${entry.denom} em ${game.name}. Entregue aos dados informados após a confirmação do pagamento.`,
            thumbnail_url: game.image,
            price_cents: salePriceCents,
            delivery_mode: "automatic",
            external_source: "topix",
            external_game: game.code,
            external_item_id: externalItemId,
            external_base_price_cents: basePriceCents,
            currency: "BRL",
            stock_quantity: null,
            tags: ["topup", game.code, ...(giftCard ? ["gift-card"] : [])],
            metadata,
            published_at: new Date().toISOString(),
          });
          if (insertError) throw insertError;
          imported += 1;
        } catch (error) {
          failed += 1;
          console.error("[topix] Falha ao importar denominação:", game.code, entry.denom, error);
        }
      }
      lastProcessed = game.code;
    } catch (error) {
      if (error instanceof TopixApiError && error.code === "429") {
        // Out of the shared request budget: keep the cursor here so the next
        // run retries this same game instead of skipping it.
        rateLimited = true;
        break;
      }
      failed += 1;
      lastProcessed = game.code;
      console.error("[topix] Falha ao importar jogo:", game.code, error);
    }
  }

  await admin.from("settings").upsert(
    {
      key: "topix_catalog_cursor",
      value: lastProcessed || batch[batch.length - 1]?.code || "",
      is_public: false,
    },
    { onConflict: "key" },
  );

  console.log(
    `[topix] Catálogo: ${games.length} jogos no fornecedor, ${imported} importados, ${skipped} atualizados, ${failed} falhas${rateLimited ? ", pausado no limite de requisições" : ""}.`,
  );

  return { imported, skipped, failed, rate, games: games.length };
}

const TOPIX_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

export const maybeAutoSyncTopix = createServerFn({ method: "GET" }).handler(async () => {
  try {
    if (!process.env["TOPIX_API_KEY"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      return { skipped: true, reason: "not_configured" as const };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const { data: setting } = await admin
      .from("settings")
      .select("value")
      .eq("key", "topix_last_sync_at")
      .maybeSingle();
    const lastSyncRaw = typeof setting?.value === "string" ? setting.value : "";
    const lastSyncAt = lastSyncRaw ? Date.parse(lastSyncRaw) : NaN;
    if (Number.isFinite(lastSyncAt) && Date.now() - lastSyncAt < TOPIX_AUTO_SYNC_INTERVAL_MS) {
      return { skipped: true, reason: "recent" as const };
    }

    const { data: adminRole } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin")
      .limit(1)
      .maybeSingle();
    const adminUserId = (adminRole as { user_id?: string } | null)?.user_id;
    if (!adminUserId) return { skipped: true, reason: "no_admin" as const };

    await admin
      .from("settings")
      .upsert(
        { key: "topix_last_sync_at", value: new Date().toISOString(), is_public: false },
        { onConflict: "key" },
      );

    try {
      const result = await syncTopixCatalog(admin, adminUserId);
      return {
        skipped: false,
        imported: result.imported,
        alreadyPresent: result.skipped,
        failed: result.failed,
        rate: result.rate,
        games: result.games,
      };
    } catch (error) {
      // Do not let a failed attempt (for example, IP/domain not authorized yet)
      // block the next sync for the whole interval.
      await admin.from("settings").delete().eq("key", "topix_last_sync_at");
      // The supplier only accepts single IPs (no CIDR), so log the server's
      // current outbound IP to make allowlisting straightforward.
      try {
        const ipResponse = await fetch("https://api.ipify.org");
        if (ipResponse.ok) {
          console.error("[topix] IP de saída do servidor:", (await ipResponse.text()).trim());
        }
      } catch {
        // IP lookup is best effort; never mask the original error.
      }
      throw error;
    }
  } catch (error) {
    console.error("[topix] Auto-sync ignorado:", error);
    return { skipped: true, reason: "error" as const };
  }
});
