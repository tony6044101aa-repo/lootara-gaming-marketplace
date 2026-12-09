import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { slugify } from "@/lib/format";
import { ensureAdminStore } from "@/lib/legas.functions";
import { topixPost } from "@/lib/topix.server";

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

async function syncTopixRobux(admin: SupabaseClient, userId: string) {
  const gamesData = await topixPost<TopixGamesResponse>("/topix_games_data", {});
  const info = (gamesData.info ?? {}) as Record<string, unknown>;
  const robloxCode = Object.keys(info).find((code) => code.toLowerCase().includes("roblox"));
  if (!robloxCode) throw new Error("Roblox não está habilitado no fornecedor.");

  const [namePart, imagePart] = String(info[robloxCode] ?? "").split("|");
  const gameName = (namePart || "Roblox").trim();
  const gameImage = imagePart && /^https?:\/\//i.test(imagePart) ? imagePart : null;

  const denominations = await topixPost<TopixDenominationsResponse>("/topix_api_denominations", {
    game: robloxCode,
    currency: "USD",
  });

  const rate = await fetchUsdBrlRate(admin);
  if (!rate) throw new Error("Não foi possível obter o câmbio USD/BRL no momento.");

  const markupPercent = await readTopixMarkupPercent(admin);
  const { sellerId, storeId } = await ensureAdminStore(admin, userId);

  const category = (
    await admin.from("product_categories").select("id").eq("slug", "roblox-assets").maybeSingle()
  ).data as { id: string } | null;
  const platform = (
    await admin.from("game_platforms").select("id").eq("slug", "roblox").maybeSingle()
  ).data as { id: string } | null;

  const entries = Object.entries(denominations)
    .map(([denom, usdPrice]) => ({ denom: String(denom), usdPrice: Number(usdPrice) }))
    .filter((entry) => entry.denom && Number.isFinite(entry.usdPrice) && entry.usdPrice > 0)
    .sort((a, b) => {
      const an = Number(a.denom);
      const bn = Number(b.denom);
      if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
      return a.denom.localeCompare(b.denom);
    });

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const entry of entries) {
    const externalItemId = `roblox:${entry.denom}`;
    const basePriceCents = Math.round(entry.usdPrice * rate * 100);
    const salePriceCents = Math.round(basePriceCents * (1 + markupPercent / 100));
    try {
      const { data: existing } = await admin
        .from("products")
        .select("id")
        .eq("external_item_id", externalItemId)
        .maybeSingle();

      if (existing) {
        await admin
          .from("products")
          .update({ price_cents: salePriceCents, thumbnail_url: gameImage })
          .eq("id", (existing as { id: string }).id);
        skipped += 1;
        continue;
      }

      const amountLabel = /^\d+$/.test(entry.denom)
        ? `${new Intl.NumberFormat("pt-BR").format(Number(entry.denom))} Robux`
        : entry.denom;
      const name = `${gameName} — ${amountLabel}`.slice(0, 120);
      const slug =
        `${slugify(name) || "robux"}-${entry.denom.toLowerCase().replace(/[^a-z0-9]+/g, "")}`.slice(
          0,
          120,
        );

      const { error: insertError } = await admin.from("products").insert({
        seller_id: sellerId,
        store_id: storeId,
        category_id: category?.id ?? null,
        platform_id: platform?.id ?? null,
        type: "topup",
        status: "active",
        name,
        slug,
        short_description: `Créditos para sua conta ${gameName}. Entrega automática após o pagamento.`,
        description: `${amountLabel} entregues ao ID informado após a confirmação do pagamento.`,
        thumbnail_url: gameImage,
        price_cents: salePriceCents,
        delivery_mode: "automatic",
        external_source: "topix",
        external_game: robloxCode,
        external_item_id: externalItemId,
        external_base_price_cents: basePriceCents,
        currency: "BRL",
        stock_quantity: null,
        tags: ["robux", "roblox", "topup"],
        metadata: {
          supplier: "topix",
          denom: entry.denom,
          usdPrice: entry.usdPrice,
          fxRate: rate,
          markupPercent,
          basePriceCents,
        },
        published_at: new Date().toISOString(),
      });
      if (insertError) throw insertError;
      imported += 1;
    } catch (error) {
      failed += 1;
      console.error("[topix] Falha ao importar denominação:", entry.denom, error);
    }
  }

  return { imported, skipped, failed, rate };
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
      const result = await syncTopixRobux(admin, adminUserId);
      return {
        skipped: false,
        imported: result.imported,
        alreadyPresent: result.skipped,
        failed: result.failed,
        rate: result.rate,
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
