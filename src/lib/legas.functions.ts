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
  const httpUrl = (value: unknown): string | null =>
    typeof value === "string" && /^https?:\/\//i.test(value) ? value : null;

  const images = account["images"];
  const directString = httpUrl(images);
  if (directString) return directString;
  if (Array.isArray(images)) {
    for (const item of images) {
      const fromString = httpUrl(item);
      if (fromString) return fromString;
      const record = asRecord(item);
      const url = httpUrl(record["url"] ?? record["src"]);
      if (url) return url;
    }
    return null;
  }
  const record = asRecord(images);
  for (const key of ["cover", "url", "image"]) {
    const url = httpUrl(record[key]);
    if (url) return url;
  }
  return httpUrl(account["cover"] ?? account["image"] ?? account["thumbnail"]);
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

export async function ensureAdminStore(admin: SupabaseClient, userId: string) {
  let seller = (await admin.from("sellers").select("id").eq("user_id", userId).maybeSingle())
    .data as { id: string } | null;

  if (!seller) {
    const { data: profile } = await admin
      .from("users")
      .select("display_name, username, email")
      .eq("id", userId)
      .maybeSingle();
    const profileRecord = asRecord(profile);
    const displayName =
      asString(profileRecord["display_name"]) ||
      asString(profileRecord["username"]) ||
      asString(profileRecord["email"]).split("@")[0] ||
      "LOOTARA";

    const { data: createdSeller, error: sellerError } = await admin
      .from("sellers")
      .insert({ user_id: userId, status: "active", display_name: displayName })
      .select("id")
      .single();
    if (sellerError || !createdSeller) {
      throw new Error("Não foi possível preparar a loja da plataforma.");
    }
    seller = createdSeller as { id: string };

    await admin
      .from("user_roles")
      .upsert({ user_id: userId, role: "seller" }, { onConflict: "user_id,role" });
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

  const store = (
    await admin.from("seller_stores").select("id").eq("seller_id", seller.id).maybeSingle()
  ).data as { id: string } | null;
  if (!store) throw new Error("Loja da plataforma não encontrada.");

  return { sellerId: seller.id, storeId: store.id };
}

async function resolveGameTaxonomy(
  admin: SupabaseClient,
  game: string,
): Promise<{ categoryId: string | null; platformId: string | null }> {
  const categorySlug =
    CATEGORY_BY_GAME[game] ?? CATEGORY_BY_GAME[game.replace(/-/g, "")] ?? "pc-games";
  const platformSlug = PLATFORM_BY_GAME[game] ?? PLATFORM_BY_GAME[game.replace(/-/g, "")] ?? "pc";
  const category = (
    await admin.from("product_categories").select("id").eq("slug", categorySlug).maybeSingle()
  ).data as { id: string } | null;
  const platform = (
    await admin.from("game_platforms").select("id").eq("slug", platformSlug).maybeSingle()
  ).data as { id: string } | null;
  return { categoryId: category?.id ?? null, platformId: platform?.id ?? null };
}

async function insertLegasProduct(
  admin: SupabaseClient,
  input: {
    sellerId: string;
    storeId: string;
    categoryId: string | null;
    platformId: string | null;
    game: string;
    normalized: LegasAccountSummary;
    markupPercent: number;
  },
) {
  const basePriceCents = input.normalized.priceCents;
  const salePriceCents = Math.round(basePriceCents * (1 + input.markupPercent / 100));
  const title = (input.normalized.title || input.normalized.item_id).slice(0, 120);
  const slug = `${slugify(title) || "produto"}-${input.normalized.item_id.slice(0, 6).toLowerCase()}`;

  const { data: product, error: insertError } = await admin
    .from("products")
    .insert({
      seller_id: input.sellerId,
      store_id: input.storeId,
      category_id: input.categoryId,
      platform_id: input.platformId,
      type: "game",
      status: "active",
      name: title,
      slug,
      short_description: input.normalized.warranty || "Conta de jogo com entrega automática.",
      description: input.normalized.warranty,
      thumbnail_url: input.normalized.coverUrl,
      price_cents: salePriceCents,
      delivery_mode: "automatic",
      external_source: "legas",
      external_game: input.game,
      external_item_id: input.normalized.item_id,
      external_base_price_cents: basePriceCents,
      currency: "BRL",
      stock_quantity: 1,
      tags: [input.game],
      metadata: {
        supplier: "legas",
        markupPercent: input.markupPercent,
        basePriceCents,
      },
      published_at: new Date().toISOString(),
    })
    .select("id, slug, price_cents")
    .single();

  if (insertError || !product) throw new Error("Não foi possível importar este item.");

  return {
    productId: (product as { id: string }).id,
    slug: (product as { slug: string }).slug,
    salePriceCents: (product as { price_cents: number }).price_cents,
    basePriceCents,
  };
}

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
      .select("id, slug, price_cents, external_base_price_cents")
      .eq("external_item_id", data.itemId)
      .maybeSingle();
    if (existing.data) {
      const row = existing.data as {
        id: string;
        slug: string;
        price_cents: number;
        external_base_price_cents: number | null;
      };
      return {
        productId: row.id,
        slug: row.slug,
        salePriceCents: row.price_cents,
        basePriceCents: row.external_base_price_cents ?? 0,
        alreadyExists: true,
      };
    }

    const payload = await legasFetch<Record<string, unknown>>(
      `/accounts/${encodeURIComponent(data.itemId)}?game=${encodeURIComponent(data.game)}`,
    );
    const normalized = normalizeAccount(accountRecord(payload));
    if (!normalized || normalized.priceCents <= 0) {
      throw new Error("Não foi possível obter o preço deste item no fornecedor.");
    }

    const { sellerId, storeId } = await ensureAdminStore(admin, context.userId);
    const { categoryId, platformId } = await resolveGameTaxonomy(admin, data.game);
    const created = await insertLegasProduct(admin, {
      sellerId,
      storeId,
      categoryId,
      platformId,
      game: data.game,
      normalized,
      markupPercent: data.markupPercent,
    });

    return { ...created, alreadyExists: false };
  });

async function runLegasSync(
  admin: SupabaseClient,
  userId: string,
  data: { game: string; limit: number; markupPercent: number; startPage?: number },
) {
  const { sellerId, storeId } = await ensureAdminStore(admin, userId);
  const { categoryId, platformId } = await resolveGameTaxonomy(admin, data.game);

  const perPage = Math.min(50, data.limit);
  const pages = Math.ceil(data.limit / perPage);
  const collected: LegasAccountSummary[] = [];
  const startPage = Math.max(1, Math.trunc(data.startPage ?? 1) || 1);
  let lastFetchedPage = startPage - 1;
  let exhausted = false;

  for (let page = startPage; page < startPage + pages && collected.length < data.limit; page += 1) {
    lastFetchedPage = page;
    const params = new URLSearchParams({
      game: data.game,
      page: String(page),
      perPage: String(perPage),
    });
    const payload = await legasFetch<Record<string, unknown>>(`/accounts?${params.toString()}`);
    const rawItems = Array.isArray(payload["accounts"]) ? payload["accounts"] : [];
    for (const raw of rawItems) {
      const normalized = normalizeAccount(raw);
      if (normalized && normalized.priceCents > 0) collected.push(normalized);
      if (collected.length >= data.limit) break;
    }
    if (payload["hasMore"] === false) {
      exhausted = true;
      break;
    }
  }

  const itemIds = collected.map((item) => item.item_id);
  const existingIds = new Set<string>();
  if (itemIds.length > 0) {
    const { data: existing } = await admin
      .from("products")
      .select("external_item_id")
      .in("external_item_id", itemIds);
    for (const row of (existing ?? []) as { external_item_id: string }[]) {
      existingIds.add(row.external_item_id);
    }
  }

  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const normalized of collected) {
    if (existingIds.has(normalized.item_id)) {
      skipped += 1;
      continue;
    }
    try {
      await insertLegasProduct(admin, {
        sellerId,
        storeId,
        categoryId,
        platformId,
        game: data.game,
        normalized,
        markupPercent: data.markupPercent,
      });
      imported += 1;
    } catch (error) {
      failed += 1;
      console.error("[legas] Falha ao importar item:", normalized.item_id, error);
    }
  }

  return {
    game: data.game,
    requested: collected.length,
    imported,
    skipped,
    failed,
    nextPage: exhausted ? 1 : lastFetchedPage + 1,
  };
}

export const syncLegasCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input = asRecord(value);
    const game = asString(input["game"]).trim().slice(0, 60) || "steam";
    const limitRaw = Number(input["limit"]);
    const markupRaw = Number(input["markupPercent"]);
    return {
      game,
      limit: Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.trunc(limitRaw))) : 25,
      markupPercent: Number.isFinite(markupRaw) ? Math.min(50, Math.max(0, markupRaw)) : 20,
    };
  })
  .handler(async ({ data, context }) => {
    await requireAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;
    return runLegasSync(admin, context.userId, data);
  });

type LegasCombo = {
  slug: string;
  name: string;
  tagline?: string | undefined;
  description?: string | undefined;
  app_ids?: number[];
  price?: number;
  comparePrice?: number | undefined;
  gamesCount?: number | undefined;
  imageUrl?: string | undefined;
  active?: boolean;
};

function extractLegasCombos(html: string): LegasCombo[] {
  const decoded = html
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

  const parseBrl = (value: string) => Number(value.replace(/\./g, "").replace(",", "."));

  const combos: LegasCombo[] = [];
  const headingPattern = /<h2[^>]*>([^<]+)<\/h2>/g;
  let match: RegExpExecArray | null;
  while ((match = headingPattern.exec(decoded)) !== null) {
    const name = match[1]?.trim() ?? "";
    if (!name) continue;

    const tail = decoded.slice(match.index, match.index + 1500);
    const prices = [...tail.matchAll(/R\$\s*([\d.,]+)/g)]
      .map((m) => (m[1] ? parseBrl(m[1]) : 0))
      .filter((value) => Number.isFinite(value) && value > 0);
    const salePrice = prices[1] ?? prices[0];
    if (!salePrice || salePrice <= 0) continue;

    const before = decoded.slice(Math.max(0, match.index - 2500), match.index);
    const gamesMatches = [...before.matchAll(/<span class="ds-num">(\d+)<\/span>\s*jogos/g)];
    const lastGameMatch = gamesMatches[gamesMatches.length - 1];
    const gamesCount = lastGameMatch?.[1] ? Number(lastGameMatch[1]) : undefined;
    const imageMatches = [...before.matchAll(/<img src="(https:\/\/[^"]*steamstatic\.com[^"]*)"/g)];
    const lastImageMatch = imageMatches[imageMatches.length - 1];
    const imageUrl = lastImageMatch?.[1];
    const taglineMatch = tail.match(/<p[^>]*>([^<]+)<\/p>/);

    combos.push({
      slug: slugify(name),
      name,
      tagline: taglineMatch?.[1]?.trim(),
      description: taglineMatch?.[1]?.trim(),
      app_ids: [],
      price: salePrice,
      comparePrice: prices[0] && prices[0] > salePrice ? prices[0] : undefined,
      gamesCount,
      imageUrl,
    });
  }

  return combos;
}

const FALLBACK_COMBOS: LegasCombo[] = [
  {
    slug: "combo-casal",
    name: "Combo Casal",
    tagline: "Para jogar a dois, no mesmo sofá ou cada um no seu PC.",
    description: "Para jogar a dois, no mesmo sofá ou cada um no seu PC.",
    app_ids: [],
    price: 49.9,
    comparePrice: 100.0,
    gamesCount: 10,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/728880/library_600x900.jpg",
  },
  {
    slug: "resident-evil-completo",
    name: "Resident Evil Completo",
    tagline: "Raccoon City, a mansão, o vilarejo. A franquia inteira.",
    description: "Raccoon City, a mansão, o vilarejo. A franquia inteira.",
    app_ids: [],
    price: 64.9,
    comparePrice: 130.0,
    gamesCount: 13,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/2050650/library_600x900.jpg",
  },
  {
    slug: "mortal-kombat-kollection",
    name: "Mortal Kombat Kollection",
    tagline: "Finish him. Todos os Mortal Kombat da Steam.",
    description: "Finish him. Todos os Mortal Kombat da Steam.",
    app_ids: [],
    price: 29.9,
    comparePrice: 50.0,
    gamesCount: 5,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/627270/library_600x900.jpg",
  },
  {
    slug: "the-last-of-us",
    name: "The Last of Us",
    tagline: "A história de Joel e Ellie, do começo ao fim.",
    description: "A história de Joel e Ellie, do começo ao fim.",
    app_ids: [],
    price: 15.9,
    comparePrice: 20.0,
    gamesCount: 2,
    imageUrl:
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2531310/aeac394b61ac94b5d4ea939351baf3943ac0b282/library_600x900.jpg?t=1750959180",
  },
  {
    slug: "franquia-gta",
    name: "Franquia GTA",
    tagline: "De Liberty City a Los Santos.",
    description: "De Liberty City a Los Santos.",
    app_ids: [],
    price: 39.9,
    comparePrice: 90.0,
    gamesCount: 9,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/1546990/library_600x900.jpg",
  },
  {
    slug: "assassin-s-creed",
    name: "Assassin's Creed",
    tagline: "Da Itália renascentista ao Japão feudal.",
    description: "Da Itália renascentista ao Japão feudal.",
    app_ids: [],
    price: 59.9,
    comparePrice: 120.0,
    gamesCount: 12,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/242050/library_600x900.jpg",
  },
  {
    slug: "morrer-e-tentar-de-novo",
    name: "Morrer e Tentar de Novo",
    tagline: "Dark Souls, Sekiro e Elden Ring. Prepare a paciência.",
    description: "Dark Souls, Sekiro e Elden Ring. Prepare a paciência.",
    app_ids: [],
    price: 36.9,
    comparePrice: 60.0,
    gamesCount: 6,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/1245620/library_600x900.jpg",
  },
  {
    slug: "sexta-com-os-amigos",
    name: "Sexta com os Amigos",
    tagline: "Chama a call. Esses são para jogar em grupo.",
    description: "Chama a call. Esses são para jogar em grupo.",
    app_ids: [],
    price: 39.9,
    comparePrice: 80.0,
    gamesCount: 8,
    imageUrl:
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2567870/e11d085911d98518e797f480407006be8d890f33/library_capsule.jpg?t=1793107565",
  },
  {
    slug: "noite-do-terror",
    name: "Noite do Terror",
    tagline: "Luz apagada, fone no ouvido.",
    description: "Luz apagada, fone no ouvido.",
    app_ids: [],
    price: 49.9,
    comparePrice: 100.0,
    gamesCount: 10,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/2124490/library_600x900.jpg",
  },
  {
    slug: "sobrevivencia-em-grupo",
    name: "Sobrevivência em Grupo",
    tagline: "Construa a base, sobreviva à noite.",
    description: "Construa a base, sobreviva à noite.",
    app_ids: [],
    price: 36.9,
    comparePrice: 70.0,
    gamesCount: 7,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/962130/library_600x900.jpg",
  },
  {
    slug: "far-cry",
    name: "Far Cry",
    tagline: "Ilhas, montanhas e seitas.",
    description: "Ilhas, montanhas e seitas.",
    app_ids: [],
    price: 32.9,
    comparePrice: 60.0,
    gamesCount: 6,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/939960/library_600x900.jpg",
  },
  {
    slug: "batman-arkham",
    name: "Batman: Arkham",
    tagline: "A quadrilogia do Cavaleiro das Trevas.",
    description: "A quadrilogia do Cavaleiro das Trevas.",
    app_ids: [],
    price: 24.9,
    comparePrice: 40.0,
    gamesCount: 4,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/208650/library_600x900.jpg",
  },
  {
    slug: "red-dead",
    name: "Red Dead",
    tagline: "O Velho Oeste dos Van der Linde.",
    description: "O Velho Oeste dos Van der Linde.",
    app_ids: [],
    price: 15.9,
    comparePrice: 20.0,
    gamesCount: 2,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/1174180/library_600x900.jpg",
  },
  {
    slug: "god-of-war",
    name: "God of War",
    tagline: "Kratos e Atreus, Midgard ao Ragnarök.",
    description: "Kratos e Atreus, Midgard ao Ragnarök.",
    app_ids: [],
    price: 15.9,
    comparePrice: 20.0,
    gamesCount: 2,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/2322010/library_600x900.jpg",
  },
  {
    slug: "marvels-spider-man",
    name: "Marvel’s Spider-Man",
    tagline: "Peter e Miles balançando por Nova York.",
    description: "Peter e Miles balançando por Nova York.",
    app_ids: [],
    price: 21.9,
    comparePrice: 30.0,
    gamesCount: 3,
    imageUrl:
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2651280/6fa28738ef8cde05390d3f0a9b942185b5763cbd/library_600x900.jpg?t=1763569811",
  },
  {
    slug: "call-of-duty-classicos",
    name: "Call of Duty Clássicos",
    tagline: "Os CoD que marcaram época.",
    description: "Os CoD que marcaram época.",
    app_ids: [],
    price: 44.9,
    comparePrice: 80.0,
    gamesCount: 8,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/202970/library_600x900.jpg",
  },
  {
    slug: "tomb-raider-origem",
    name: "Tomb Raider: Origem",
    tagline: "A trilogia de Lara Croft.",
    description: "A trilogia de Lara Croft.",
    app_ids: [],
    price: 19.9,
    comparePrice: 30.0,
    gamesCount: 3,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/750920/library_600x900.jpg",
  },
  {
    slug: "metro",
    name: "Metro",
    tagline: "Moscou depois do fim.",
    description: "Moscou depois do fim.",
    app_ids: [],
    price: 19.9,
    comparePrice: 30.0,
    gamesCount: 3,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/412020/library_600x900.jpg",
  },
  {
    slug: "borderlands",
    name: "Borderlands",
    tagline: "Loot, caos e cooperativo.",
    description: "Loot, caos e cooperativo.",
    app_ids: [],
    price: 32.9,
    comparePrice: 60.0,
    gamesCount: 6,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/1286680/library_600x900.jpg",
  },
  {
    slug: "fallout",
    name: "Fallout",
    tagline: "Guerra. A guerra nunca muda.",
    description: "Guerra. A guerra nunca muda.",
    app_ids: [],
    price: 24.9,
    comparePrice: 40.0,
    gamesCount: 4,
    imageUrl:
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1151340/64e232d61ff0a6cf35404928518b74a6ed71285f/library_capsule.jpg?t=1791379859",
  },
  {
    slug: "dragon-ball",
    name: "Dragon Ball",
    tagline: "Kamehameha em quatro jogos.",
    description: "Kamehameha em quatro jogos.",
    app_ids: [],
    price: 24.9,
    comparePrice: 40.0,
    gamesCount: 4,
    imageUrl: "https://cdn.cloudflare.steamstatic.com/steam/apps/454650/library_600x900.jpg",
  },
  {
    slug: "the-witcher",
    name: "The Witcher",
    tagline: "A trilogia de Geralt de Rívia.",
    description: "A trilogia de Geralt de Rívia.",
    app_ids: [],
    price: 19.9,
    comparePrice: 30.0,
    gamesCount: 3,
    imageUrl:
      "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/292030/dd1c19c4e41b120ddfa35734cc31f79254c25082/library_capsule.jpg?t=1790845156",
  },
];

async function syncLegasCombos(admin: SupabaseClient, userId: string) {
  const userAgents = [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    "LOOTARA/1.0.0 (support@lootara.com)",
  ];
  let combos: LegasCombo[] = [];
  let htmlLength = 0;
  for (const userAgent of userAgents) {
    const html = await fetch("https://legasforn.com.br/steam-keys/combos", {
      headers: {
        "User-Agent": userAgent,
        Accept: "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    }).then((response) => response.text());
    htmlLength = html.length;
    combos = extractLegasCombos(html).filter(
      (combo) =>
        combo.slug &&
        combo.name &&
        typeof combo.price === "number" &&
        combo.price > 0 &&
        combo.active !== false,
    );
    if (combos.length > 0) break;
  }
  if (combos.length === 0) {
    console.error(
      `[legas] Página de combos sem dados parseáveis (htmlLen=${htmlLength}); usando snapshot embutido.`,
    );
    combos = FALLBACK_COMBOS;
  }

  const { sellerId, storeId } = await ensureAdminStore(admin, userId);
  const category = (
    await admin.from("product_categories").select("id").eq("slug", "steam").maybeSingle()
  ).data as { id: string } | null;
  const platform = (
    await admin.from("game_platforms").select("id").eq("slug", "steam").maybeSingle()
  ).data as { id: string } | null;

  const markupPercent = 20;
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const combo of combos) {
    const externalItemId = `combo:${combo.slug}`;
    const basePriceCents = Math.round((combo.price ?? 0) * 100);
    const salePriceCents = Math.round(basePriceCents * (1 + markupPercent / 100));
    const firstAppId = (combo.app_ids ?? []).find((id) => typeof id === "number");
    const thumbnailUrl =
      combo.imageUrl && /^https?:\/\//i.test(combo.imageUrl)
        ? combo.imageUrl
        : firstAppId
          ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${firstAppId}/library_600x900.jpg`
          : null;

    try {
      const { data: existing } = await admin
        .from("products")
        .select("id")
        .eq("external_item_id", externalItemId)
        .maybeSingle();

      if (existing) {
        await admin
          .from("products")
          .update({ price_cents: salePriceCents, thumbnail_url: thumbnailUrl })
          .eq("id", (existing as { id: string }).id);
        skipped += 1;
        continue;
      }

      const slug = `${slugify(combo.name) || "combo"}-${combo.slug}`.slice(0, 120);
      const { error: insertError } = await admin.from("products").insert({
        seller_id: sellerId,
        store_id: storeId,
        category_id: category?.id ?? null,
        platform_id: platform?.id ?? null,
        type: "game",
        status: "active",
        name: combo.name.slice(0, 120),
        slug,
        short_description: combo.tagline?.slice(0, 300) || null,
        description: combo.description?.slice(0, 4000) || combo.tagline?.slice(0, 4000) || null,
        thumbnail_url: thumbnailUrl,
        price_cents: salePriceCents,
        compare_at_cents:
          combo.comparePrice && combo.comparePrice > 0
            ? Math.round(combo.comparePrice * 100 * (1 + markupPercent / 100))
            : null,
        delivery_mode: "manual",
        external_source: "legas",
        external_game: "steam-combos",
        external_item_id: externalItemId,
        external_base_price_cents: basePriceCents,
        currency: "BRL",
        stock_quantity: null,
        tags: ["steam", "combo", ...(combo.app_ids ?? []).slice(0, 6).map(String)],
        metadata: {
          supplier: "legas",
          comboSlug: combo.slug,
          appIds: combo.app_ids ?? [],
          gamesCount: combo.gamesCount ?? (combo.app_ids ?? []).length,
          markupPercent,
          basePriceCents,
        },
        published_at: new Date().toISOString(),
      });
      if (insertError) throw insertError;
      imported += 1;
    } catch (error) {
      failed += 1;
      console.error("[legas] Falha ao importar combo:", combo.slug, error);
    }
  }

  return { imported, skipped, failed };
}

type LegasSmmOption = {
  id?: unknown;
  name?: unknown;
  description?: unknown;
  min?: unknown;
  max?: unknown;
  presets?: unknown;
  unit1000?: unknown;
  minPrice?: unknown;
  platform?: unknown;
  platformName?: unknown;
  kind?: unknown;
  kindName?: unknown;
  target?: unknown;
};

async function syncLegasSmm(admin: SupabaseClient, userId: string) {
  const payload = await legasFetch<Record<string, unknown>>(
    "/api/smm/products".replace("/api", ""),
  );
  const groups = Array.isArray(payload["groups"]) ? payload["groups"] : [];
  if (groups.length === 0) return { imported: 0, skipped: 0, failed: 0 };

  const { sellerId, storeId } = await ensureAdminStore(admin, userId);
  const category = (
    await admin.from("product_categories").select("id").eq("slug", "seguidores").maybeSingle()
  ).data as { id: string } | null;

  const markupPercent = 20;
  let imported = 0;
  let skipped = 0;
  let failed = 0;

  for (const rawGroup of groups) {
    const group = asRecord(rawGroup);
    const recommended = asRecord(group["recommended"]);
    const optionId = asString(recommended["id"]);
    if (!optionId) continue;

    const platformName = asString(recommended["platformName"] ?? group["platformName"]);
    const kindName = asString(recommended["kindName"] ?? group["kindName"]);
    const optionName = asString(recommended["name"]);
    const minQty = Number(recommended["min"]) || 0;
    const unit1000 = Number(recommended["unit1000"]) || 0;
    const minPrice = Number(recommended["minPrice"]) || 0;
    const presets = (Array.isArray(recommended["presets"]) ? recommended["presets"] : [])
      .map((value) => Number(value))
      .filter((quantity) => Number.isFinite(quantity) && quantity >= minQty && quantity <= 100_000)
      .slice(0, 3);

    for (const quantity of presets) {
      const externalItemId = `smm:${optionId}:${quantity}`;
      try {
        const { data: existing } = await admin
          .from("products")
          .select("id")
          .eq("external_item_id", externalItemId)
          .maybeSingle();
        if (existing) {
          skipped += 1;
          continue;
        }

        const basePriceCents = Math.max(
          Math.round((unit1000 * quantity * 100) / 1000),
          Math.round(minPrice * 100),
        );
        if (basePriceCents <= 0) {
          failed += 1;
          continue;
        }
        const salePriceCents = Math.round(basePriceCents * (1 + markupPercent / 100));
        const qtyLabel = new Intl.NumberFormat("pt-BR").format(quantity);
        const name = `${platformName} ${kindName} — ${qtyLabel}`.slice(0, 120);

        const { error: insertError } = await admin.from("products").insert({
          seller_id: sellerId,
          store_id: storeId,
          category_id: category?.id ?? null,
          platform_id: null,
          type: "digital",
          status: "active",
          name,
          slug: `${slugify(name)}-${optionId.slice(0, 6).toLowerCase()}-${quantity}`.slice(0, 120),
          short_description: `${optionName} · ${qtyLabel} unidades`.slice(0, 300),
          description: asString(recommended["description"]) || null,
          thumbnail_url: null,
          price_cents: salePriceCents,
          delivery_mode: "manual",
          external_source: "legas",
          external_game: "smm",
          external_item_id: externalItemId,
          external_base_price_cents: basePriceCents,
          currency: "BRL",
          stock_quantity: null,
          tags: [
            asString(recommended["platform"]),
            asString(recommended["kind"]),
            "seguidores",
          ].filter(Boolean),
          metadata: {
            supplier: "legas-smm",
            optionId,
            platform: asString(recommended["platform"]),
            kind: asString(recommended["kind"]),
            target: asString(recommended["target"]),
            quantity,
            markupPercent,
            basePriceCents,
          },
          published_at: new Date().toISOString(),
        });
        if (insertError) throw insertError;
        imported += 1;
      } catch (error) {
        failed += 1;
        console.error("[legas] Falha ao importar item de seguidores:", externalItemId, error);
      }
    }
  }

  return { imported, skipped, failed };
}

const AUTO_SYNC_GAMES = [
  "steam",
  "valorant",
  "fortnite",
  "roblox",
  "league-of-legends",
  "genshin-impact",
  "clash-royale",
  "brawl-stars",
  "rocket-league",
  "epic-games",
  "ea",
  "ubisoft",
  "valorant-nfa",
] as const;
const AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Opportunistic automatic sync: safe to call on every marketplace view.
 * Throttled to once per interval via the settings table; silently no-ops
 * when the supplier/service credentials are not configured yet.
 */
export const maybeAutoSyncLegas = createServerFn({ method: "GET" }).handler(async () => {
  try {
    if (!process.env["LEGAS_API_KEY"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      return { skipped: true, reason: "not_configured" as const };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const { data: setting } = await admin
      .from("settings")
      .select("value")
      .eq("key", "legas_last_sync_at")
      .maybeSingle();
    const lastSyncRaw = asString(setting?.value);
    const lastSyncAt = lastSyncRaw ? Date.parse(lastSyncRaw) : NaN;
    if (Number.isFinite(lastSyncAt) && Date.now() - lastSyncAt < AUTO_SYNC_INTERVAL_MS) {
      return { skipped: true, reason: "recent" as const };
    }

    const { data: adminRole } = await admin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin")
      .limit(1)
      .maybeSingle();
    const adminUserId = asString((adminRole as { user_id?: unknown } | null)?.user_id);
    if (!adminUserId) return { skipped: true, reason: "no_admin" as const };

    // Claim the slot first so concurrent visits do not all sync at once.
    await admin
      .from("settings")
      .upsert(
        { key: "legas_last_sync_at", value: new Date().toISOString(), is_public: false },
        { onConflict: "key" },
      );

    let imported = 0;
    let skipped = 0;
    let failed = 0;
    for (const game of AUTO_SYNC_GAMES) {
      const cursorKey = `legas_cursor_${game}`;
      const { data: cursorSetting } = await admin
        .from("settings")
        .select("value")
        .eq("key", cursorKey)
        .maybeSingle();
      const cursorParsed = Number(asString(cursorSetting?.value));
      const startPage =
        Number.isFinite(cursorParsed) && cursorParsed > 0 ? Math.trunc(cursorParsed) : 1;

      const result = await runLegasSync(admin, adminUserId, {
        game,
        limit: 25,
        markupPercent: 20,
        startPage,
      });

      await admin
        .from("settings")
        .upsert(
          { key: cursorKey, value: String(result.nextPage), is_public: false },
          { onConflict: "key" },
        );

      imported += result.imported;
      skipped += result.skipped;
      failed += result.failed;
    }

    try {
      const comboResult = await syncLegasCombos(admin, adminUserId);
      imported += comboResult.imported;
      skipped += comboResult.skipped;
      failed += comboResult.failed;
    } catch (error) {
      failed += 1;
      console.error("[legas] Falha na sincronização de combos:", error);
    }

    try {
      const smmResult = await syncLegasSmm(admin, adminUserId);
      imported += smmResult.imported;
      skipped += smmResult.skipped;
      failed += smmResult.failed;
    } catch (error) {
      failed += 1;
      console.error("[legas] Falha na sincronização de seguidores:", error);
    }

    return { skipped: false, imported, skippedCount: skipped, failed };
  } catch (error) {
    console.error("[legas] Auto-sync ignorado:", error);
    return { skipped: true, reason: "error" as const };
  }
});
