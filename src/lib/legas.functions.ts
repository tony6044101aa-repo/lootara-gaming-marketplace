import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { legasFetch } from "@/lib/legas.server";
import { slugify } from "@/lib/format";

export type LegasGameOption = { slug: string; name: string };

export type LegasAccountSummary = {
  item_id: string;
  title: string;
  priceCents: number;
  coverUrl: string | null;
  warranty: string | null;
};

export type LegasAccountsResult = {
  game: string;
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  accounts: LegasAccountSummary[];
};

export type LegasWallet = {
  balanceCents: number;
  currency: string;
  transactions: {
    amountCents: number | null;
    description: string | null;
    createdAt: string | null;
  }[];
};

export type LegasDeposit = {
  depositId: string;
  copyPaste: string | null;
  qrCodeBase64: string | null;
  expiresAt: string | null;
  amountCents: number;
};

type AdminContext = {
  userId: string;
  supabase: unknown;
};

async function requireAdmin(context: AdminContext) {
  const client = context.supabase as unknown as SupabaseClient;
  const { data, error } = await client
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Acesso restrito ao administrador.");
  return client;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function extractCover(account: Record<string, unknown>): string | null {
  const images = account["images"];
  if (typeof images === "string" && images) return images;
  if (Array.isArray(images)) {
    for (const item of images) {
      if (typeof item === "string" && item) return item;
      const record = asRecord(item);
      const url = record["url"] ?? record["src"];
      if (typeof url === "string" && url) return url;
    }
    return null;
  }
  const record = asRecord(images);
  for (const key of ["cover", "url", "image"]) {
    const value = record[key];
    if (typeof value === "string" && value) return value;
  }
  const direct = account["cover"] ?? account["image"] ?? account["thumbnail"];
  return typeof direct === "string" && direct ? direct : null;
}

function normalizeAccount(raw: unknown): LegasAccountSummary | null {
  const account = asRecord(raw);
  const itemId = asString(account["item_id"] ?? account["id"]);
  if (!itemId) return null;
  const priceReais = asNumber(account["priceBrl"] ?? account["price"]);
  return {
    item_id: itemId,
    title: asString(account["title"] ?? account["name"]) || itemId,
    priceCents: Math.round(priceReais * 100),
    coverUrl: extractCover(account),
    warranty: asString(account["warranty"]) || null,
  };
}

function accountRecord(payload: Record<string, unknown>): Record<string, unknown> {
  const nested = payload["account"];
  return typeof nested === "object" && nested !== null
    ? (nested as Record<string, unknown>)
    : payload;
}

export const getLegasGames = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LegasGameOption[]> => {
    await requireAdmin(context);
    const data = await legasFetch<Record<string, unknown>>("/games");
    const games = Array.isArray(data["games"]) ? data["games"] : [];
    return games
      .map((game) => {
        const record = asRecord(game);
        return { slug: asString(record["slug"]), name: asString(record["name"]) };
      })
      .filter((game) => game.slug);
  });

export const searchLegasAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input = asRecord(value);
    const game = asString(input["game"]).trim().slice(0, 60) || "steam";
    const pageRaw = Number(input["page"]);
    const perPageRaw = Number(input["perPage"]);
    return {
      game,
      page: Number.isFinite(pageRaw) ? Math.min(1000, Math.max(1, Math.trunc(pageRaw))) : 1,
      perPage: Number.isFinite(perPageRaw) ? Math.min(50, Math.max(1, Math.trunc(perPageRaw))) : 24,
      order: asString(input["order"]).trim().slice(0, 40),
    };
  })
  .handler(async ({ data, context }): Promise<LegasAccountsResult> => {
    await requireAdmin(context);
    const params = new URLSearchParams({
      game: data.game,
      page: String(data.page),
      perPage: String(data.perPage),
    });
    if (data.order) params.set("order", data.order);

    const payload = await legasFetch<Record<string, unknown>>(`/accounts?${params.toString()}`);
    const accounts = Array.isArray(payload["accounts"]) ? payload["accounts"] : [];
    return {
      game: asString(payload["game"]) || data.game,
      page: asNumber(payload["page"]) || data.page,
      perPage: asNumber(payload["perPage"]) || data.perPage,
      total: asNumber(payload["total"]),
      totalPages: asNumber(payload["totalPages"]),
      hasMore: payload["hasMore"] === true,
      accounts: accounts
        .map(normalizeAccount)
        .filter((account): account is LegasAccountSummary => account !== null),
    };
  });

export const getLegasWallet = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LegasWallet> => {
    await requireAdmin(context);
    const data = await legasFetch<Record<string, unknown>>("/wallet");
    const rawTx = Array.isArray(data["transactions"]) ? data["transactions"] : [];
    return {
      balanceCents: Math.round(asNumber(data["balance"]) * 100),
      currency: asString(data["currency"]) || "BRL",
      transactions: rawTx.slice(0, 5).map((tx) => {
        const record = asRecord(tx);
        const amount = asNumber(record["amount"]);
        return {
          amountCents: amount ? Math.round(amount * 100) : null,
          description: asString(record["description"]) || null,
          createdAt: asString(record["createdAt"] ?? record["created_at"]) || null,
        };
      }),
    };
  });

export const createLegasDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input = asRecord(value);
    const amountCents = Math.trunc(Number(input["amountCents"]));
    if (!Number.isFinite(amountCents) || amountCents < 500 || amountCents > 100_000) {
      throw new Error("Informe um valor entre R$ 5,00 e R$ 1.000,00.");
    }
    return { amountCents };
  })
  .handler(async ({ data, context }): Promise<LegasDeposit> => {
    await requireAdmin(context);
    const payload = await legasFetch<Record<string, unknown>>("/wallet/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: data.amountCents / 100 }),
    });
    const pix = asRecord(payload["pix"]);
    return {
      depositId: asString(payload["depositId"] ?? payload["id"]),
      copyPaste: asString(pix["copyPaste"] ?? payload["copyPaste"]) || null,
      qrCodeBase64: asString(pix["qrCodeBase64"] ?? payload["qrCodeBase64"]) || null,
      expiresAt: asString(pix["expiresAt"] ?? payload["expiresAt"]) || null,
      amountCents: data.amountCents,
    };
  });

export const getLegasDepositStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input = asRecord(value);
    const depositId = asString(input["depositId"]).trim().slice(0, 120);
    if (!depositId) throw new Error("Depósito inválido.");
    return { depositId };
  })
  .handler(async ({ data, context }): Promise<{ status: string }> => {
    await requireAdmin(context);
    const payload = await legasFetch<Record<string, unknown>>(
      `/wallet/deposit/${encodeURIComponent(data.depositId)}`,
    );
    return { status: asString(payload["status"]) || "pending" };
  });

const CATEGORY_BY_GAME: Record<string, string> = {
  steam: "steam",
  epicgames: "epic-games",
  "epic-games": "epic-games",
  roblox: "roblox-assets",
  genshinimpact: "mobile-games",
  "genshin-impact": "mobile-games",
  clashroyale: "mobile-games",
  "clash-royale": "mobile-games",
  brawlstars: "mobile-games",
  "brawl-stars": "mobile-games",
  rocketleague: "corrida",
  "rocket-league": "corrida",
};

const PLATFORM_BY_GAME: Record<string, string> = {
  steam: "steam",
  epicgames: "epic-games",
  "epic-games": "epic-games",
  roblox: "roblox",
  genshinimpact: "mobile",
  "genshin-impact": "mobile",
  clashroyale: "mobile",
  "clash-royale": "mobile",
  brawlstars: "mobile",
  "brawl-stars": "mobile",
  rocketleague: "epic-games",
  "rocket-league": "epic-games",
};

export const importLegasAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input = asRecord(value);
    const game = asString(input["game"]).trim().slice(0, 60);
    const itemId = asString(input["itemId"]).trim().slice(0, 120);
    const markupRaw = Number(input["markupPercent"]);
    if (!game || !itemId) throw new Error("Jogo e item são obrigatórios.");
    return {
      game,
      itemId,
      markupPercent: Number.isFinite(markupRaw) ? Math.min(50, Math.max(0, markupRaw)) : 20,
    };
  })
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const existing = await admin
      .from("products")
      .select("id, slug, price_cents")
      .eq("external_item_id", data.itemId)
      .maybeSingle();
    if (existing.data) {
      return {
        productId: (existing.data as { id: string }).id,
        slug: (existing.data as { slug: string }).slug,
        salePriceCents: (existing.data as { price_cents: number }).price_cents,
        basePriceCents: 0,
        alreadyExists: true,
      };
    }

    const payload = await legasFetch<Record<string, unknown>>(
      `/accounts/${encodeURIComponent(data.itemId)}?game=${encodeURIComponent(data.game)}`,
    );
    const account = accountRecord(payload);
    const normalized = normalizeAccount(account);
    if (!normalized || normalized.priceCents <= 0) {
      throw new Error("Não foi possível obter o preço deste item no fornecedor.");
    }

    const basePriceCents = normalized.priceCents;
    const salePriceCents = Math.round(basePriceCents * (1 + data.markupPercent / 100));

    // Ensure the admin has a seller/store to own imported platform products.
    let seller = (
      await admin.from("sellers").select("id").eq("user_id", context.userId).maybeSingle()
    ).data as { id: string } | null;

    if (!seller) {
      const { data: profile } = await admin
        .from("users")
        .select("display_name, username, email")
        .eq("id", context.userId)
        .maybeSingle();
      const profileRecord = asRecord(profile);
      const displayName =
        asString(profileRecord["display_name"]) ||
        asString(profileRecord["username"]) ||
        asString(profileRecord["email"]).split("@")[0] ||
        "LOOTARA";

      const { data: createdSeller, error: sellerError } = await admin
        .from("sellers")
        .insert({ user_id: context.userId, status: "active", display_name: displayName })
        .select("id")
        .single();
      if (sellerError) throw new Error("Não foi possível preparar a loja da plataforma.");
      seller = createdSeller as { id: string };

      await admin
        .from("user_roles")
        .upsert({ user_id: context.userId, role: "seller" }, { onConflict: "user_id,role" });
      await admin
        .from("seller_balances")
        .upsert({ seller_id: seller.id }, { onConflict: "seller_id" });

      const baseSlug = slugify(displayName) || "loja";
      let slug = baseSlug;
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const { data: clash } = await admin
          .from("seller_stores")
          .select("id")
          .eq("slug", slug)
          .maybeSingle();
        if (!clash) break;
        slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`;
      }
      await admin.from("seller_stores").insert({
        seller_id: seller.id,
        name: displayName,
        slug,
      });
    }

    const sellerId = seller.id;
    const store = (
      await admin.from("seller_stores").select("id").eq("seller_id", sellerId).maybeSingle()
    ).data as { id: string } | null;
    if (!store) throw new Error("Loja da plataforma não encontrada.");

    const categorySlug =
      CATEGORY_BY_GAME[data.game] ?? CATEGORY_BY_GAME[data.game.replace(/-/g, "")] ?? "pc-games";
    const platformSlug =
      PLATFORM_BY_GAME[data.game] ?? PLATFORM_BY_GAME[data.game.replace(/-/g, "")] ?? "pc";

    const category = (
      await admin.from("product_categories").select("id").eq("slug", categorySlug).maybeSingle()
    ).data as { id: string } | null;
    const platform = (
      await admin.from("game_platforms").select("id").eq("slug", platformSlug).maybeSingle()
    ).data as { id: string } | null;

    const title = (normalized.title || data.itemId).slice(0, 120);
    const slug = `${slugify(title) || "produto"}-${data.itemId.slice(0, 6).toLowerCase()}`;

    const { data: product, error: insertError } = await admin
      .from("products")
      .insert({
        seller_id: sellerId,
        store_id: store.id,
        category_id: category?.id ?? null,
        platform_id: platform?.id ?? null,
        type: "game",
        status: "active",
        name: title,
        slug,
        short_description: normalized.warranty || "Conta de jogo com entrega automática.",
        description: normalized.warranty,
        thumbnail_url: normalized.coverUrl,
        price_cents: salePriceCents,
        delivery_mode: "automatic",
        external_source: "legas",
        external_game: data.game,
        external_item_id: data.itemId,
        external_base_price_cents: basePriceCents,
        currency: "BRL",
        stock_quantity: 1,
        tags: [data.game],
        metadata: {
          supplier: "legas",
          markupPercent: data.markupPercent,
          basePriceCents,
        },
        published_at: new Date().toISOString(),
      })
      .select("id, slug, price_cents")
      .single();

    if (insertError || !product) {
      throw new Error("Não foi possível importar este item.");
    }

    return {
      productId: (product as { id: string }).id,
      slug: (product as { slug: string }).slug,
      salePriceCents: (product as { price_cents: number }).price_cents,
      basePriceCents,
      alreadyExists: false,
    };
  });
