import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { slugify } from "@/lib/format";
import { ensureAdminStore } from "@/lib/legas.functions";

const MODRINTH_API = "https://api.modrinth.com/v2";
// The Modrinth API requires a uniquely identifying User-Agent on every request.
const USER_AGENT = "LOOTARA/1.0.0 (support@lootara.com)";

export const MODRINTH_PROJECT_TYPES = [
  "mod",
  "modpack",
  "resourcepack",
  "shader",
  "plugin",
  "datapack",
] as const;
export type ModrinthProjectType = (typeof MODRINTH_PROJECT_TYPES)[number];
export type ModrinthSort = "relevance" | "downloads" | "follows" | "newest" | "updated";

export type ModrinthSearchHit = {
  project_id: string;
  project_type: string;
  slug: string;
  author: string;
  title: string;
  description: string;
  categories: string[];
  display_categories: string[];
  downloads: number;
  follows: number;
  icon_url: string | null;
  featured_gallery: string | null;
  date_created: string;
  date_modified: string;
  latest_version: string;
  license: string;
  client_side: string;
  server_side: string;
  versions: string[];
};

export type ModrinthSearchResult = {
  hits: ModrinthSearchHit[];
  total_hits: number;
  limit: number;
  offset: number;
};

export type ModrinthLicense = { id: string; name: string; url: string | null };

export type ModrinthProject = {
  id: string;
  slug: string;
  title: string;
  description: string;
  body: string;
  project_type: string;
  categories: string[];
  additional_categories: string[];
  loaders: string[];
  game_versions: string[];
  downloads: number;
  followers: number;
  icon_url: string | null;
  raw_icon_url: string | null;
  license: ModrinthLicense | null;
  client_side: string;
  server_side: string;
  status: string;
  published: string;
  updated: string;
  source_url: string | null;
  wiki_url: string | null;
  issues_url: string | null;
  discord_url: string | null;
  gallery: { url: string; featured: boolean; description: string | null }[];
  versions: string[];
};

export type ModrinthVersionFile = {
  id: string;
  filename: string;
  url: string;
  primary: boolean;
  size: number;
  hashes: { sha1?: string | undefined; sha512?: string | undefined };
};

export type ModrinthVersion = {
  id: string;
  project_id: string;
  name: string;
  version_number: string;
  version_type: string;
  date_published: string;
  downloads: number;
  game_versions: string[];
  loaders: string[];
  featured: boolean;
  files: ModrinthVersionFile[];
  dependencies: { version_id: string | null; project_id: string | null; dependency_type: string }[];
};

export type ModrinthFacets = {
  loaders: string[];
  gameVersions: string[];
};

type RawHit = {
  project_id?: unknown;
  project_type?: unknown;
  slug?: unknown;
  author?: unknown;
  title?: unknown;
  description?: unknown;
  categories?: unknown;
  display_categories?: unknown;
  downloads?: unknown;
  follows?: unknown;
  icon_url?: unknown;
  featured_gallery?: unknown;
  date_created?: unknown;
  date_modified?: unknown;
  latest_version?: unknown;
  license?: unknown;
  client_side?: unknown;
  server_side?: unknown;
  versions?: unknown;
};

type RawProject = {
  id?: unknown;
  slug?: unknown;
  title?: unknown;
  description?: unknown;
  body?: unknown;
  project_type?: unknown;
  categories?: unknown;
  additional_categories?: unknown;
  loaders?: unknown;
  game_versions?: unknown;
  downloads?: unknown;
  followers?: unknown;
  icon_url?: unknown;
  raw_icon_url?: unknown;
  license?: { id?: unknown; name?: unknown; url?: unknown } | null;
  client_side?: unknown;
  server_side?: unknown;
  status?: unknown;
  published?: unknown;
  updated?: unknown;
  source_url?: unknown;
  wiki_url?: unknown;
  issues_url?: unknown;
  discord_url?: unknown;
  gallery?: unknown;
  versions?: unknown;
};

type RawVersion = {
  id?: unknown;
  project_id?: unknown;
  name?: unknown;
  version_number?: unknown;
  version_type?: unknown;
  date_published?: unknown;
  downloads?: unknown;
  game_versions?: unknown;
  loaders?: unknown;
  featured?: unknown;
  files?: unknown;
  dependencies?: unknown;
};

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function cleanTerm(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function pickOneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

async function modrinthFetch<T>(path: string, params?: URLSearchParams): Promise<T> {
  const query = params?.toString();
  const url = `${MODRINTH_API}${path}${query ? `?${query}` : ""}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
    });
  } catch {
    throw new Error(
      "Não foi possível carregar o catálogo no momento. Tente novamente em instantes.",
    );
  }
  if (!response.ok) {
    if (response.status === 404) throw new Error("Conteúdo não encontrado.");
    if (response.status === 429)
      throw new Error("Muitas consultas no momento. Aguarde um pouco e tente novamente.");
    throw new Error("Não foi possível carregar o catálogo no momento.");
  }
  return (await response.json()) as T;
}

function normalizeHit(raw: RawHit): ModrinthSearchHit {
  const displayCategories = asStringArray(raw.display_categories);
  const categories = asStringArray(raw.categories);
  return {
    project_id: asString(raw.project_id),
    project_type: asString(raw.project_type),
    slug: asString(raw.slug),
    author: asString(raw.author),
    title: asString(raw.title),
    description: asString(raw.description),
    categories,
    display_categories: displayCategories.length > 0 ? displayCategories : categories,
    downloads: asNumber(raw.downloads),
    follows: asNumber(raw.follows),
    icon_url: asStringOrNull(raw.icon_url),
    featured_gallery: asStringOrNull(raw.featured_gallery),
    date_created: asString(raw.date_created),
    date_modified: asString(raw.date_modified),
    latest_version: asString(raw.latest_version),
    license: asString(raw.license),
    client_side: asString(raw.client_side),
    server_side: asString(raw.server_side),
    versions: asStringArray(raw.versions).slice(-12),
  };
}

function normalizeGallery(value: unknown): ModrinthProject["gallery"] {
  if (!Array.isArray(value)) return [];
  const gallery: ModrinthProject["gallery"] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as { url?: unknown; featured?: unknown; description?: unknown };
    const url = asStringOrNull(record.url);
    if (!url) continue;
    gallery.push({
      url,
      featured: record.featured === true,
      description: asStringOrNull(record.description),
    });
    if (gallery.length >= 8) break;
  }
  return gallery;
}

function normalizeProject(raw: RawProject): ModrinthProject {
  return {
    id: asString(raw.id),
    slug: asString(raw.slug),
    title: asString(raw.title),
    description: asString(raw.description),
    body: asString(raw.body).slice(0, 12_000),
    project_type: asString(raw.project_type) || "mod",
    categories: asStringArray(raw.categories),
    additional_categories: asStringArray(raw.additional_categories),
    loaders: asStringArray(raw.loaders),
    game_versions: asStringArray(raw.game_versions).slice(-40),
    downloads: asNumber(raw.downloads),
    followers: asNumber(raw.followers),
    icon_url: asStringOrNull(raw.icon_url),
    raw_icon_url: asStringOrNull(raw.raw_icon_url),
    license: raw.license
      ? {
          id: asString(raw.license.id),
          name: asString(raw.license.name),
          url: asStringOrNull(raw.license.url),
        }
      : null,
    client_side: asString(raw.client_side),
    server_side: asString(raw.server_side),
    status: asString(raw.status),
    published: asString(raw.published),
    updated: asString(raw.updated),
    source_url: asStringOrNull(raw.source_url),
    wiki_url: asStringOrNull(raw.wiki_url),
    issues_url: asStringOrNull(raw.issues_url),
    discord_url: asStringOrNull(raw.discord_url),
    gallery: normalizeGallery(raw.gallery),
    versions: asStringArray(raw.versions),
  };
}

function normalizeVersion(raw: RawVersion): ModrinthVersion {
  const files: ModrinthVersionFile[] = [];
  if (Array.isArray(raw.files)) {
    for (const file of raw.files) {
      if (typeof file !== "object" || file === null) continue;
      const record = file as {
        id?: unknown;
        filename?: unknown;
        url?: unknown;
        primary?: unknown;
        size?: unknown;
        hashes?: { sha1?: unknown; sha512?: unknown };
      };
      const url = asStringOrNull(record.url);
      if (!url) continue;
      files.push({
        id: asString(record.id),
        filename: asString(record.filename) || "arquivo.jar",
        url,
        primary: record.primary === true,
        size: asNumber(record.size),
        hashes: {
          sha1: asStringOrNull(record.hashes?.sha1) ?? undefined,
          sha512: asStringOrNull(record.hashes?.sha512) ?? undefined,
        },
      });
    }
  }
  files.sort((a, b) => Number(b.primary) - Number(a.primary));

  const dependencies: ModrinthVersion["dependencies"] = [];
  if (Array.isArray(raw.dependencies)) {
    for (const dependency of raw.dependencies) {
      if (typeof dependency !== "object" || dependency === null) continue;
      const record = dependency as {
        version_id?: unknown;
        project_id?: unknown;
        dependency_type?: unknown;
      };
      dependencies.push({
        version_id: asStringOrNull(record.version_id),
        project_id: asStringOrNull(record.project_id),
        dependency_type: asString(record.dependency_type) || "required",
      });
      if (dependencies.length >= 30) break;
    }
  }

  return {
    id: asString(raw.id),
    project_id: asString(raw.project_id),
    name: asString(raw.name),
    version_number: asString(raw.version_number),
    version_type: asString(raw.version_type) || "release",
    date_published: asString(raw.date_published),
    downloads: asNumber(raw.downloads),
    game_versions: asStringArray(raw.game_versions),
    loaders: asStringArray(raw.loaders),
    featured: raw.featured === true,
    files,
    dependencies,
  };
}

const SEARCH_SORTS = ["relevance", "downloads", "follows", "newest", "updated"] as const;

export const searchModrinth = createServerFn({ method: "GET" })
  .validator((value: unknown) => {
    const input = (typeof value === "object" && value !== null ? value : {}) as Record<
      string,
      unknown
    >;
    const query = cleanTerm(input["query"], 80);
    return {
      query,
      projectType: pickOneOf(input["projectType"], MODRINTH_PROJECT_TYPES, "mod"),
      loader: cleanTerm(input["loader"], 40).toLowerCase(),
      gameVersion: cleanTerm(input["gameVersion"], 40),
      index: pickOneOf(input["index"], SEARCH_SORTS, query ? "relevance" : "downloads"),
      limit: clampInteger(input["limit"], 24, 1, 60),
      offset: clampInteger(input["offset"], 0, 0, 10_000),
    };
  })
  .handler(async ({ data }): Promise<ModrinthSearchResult> => {
    const facets: string[][] = [[`project_type:${data.projectType}`]];
    if (data.loader) facets.push([`loaders:${data.loader}`]);
    if (data.gameVersion) facets.push([`versions:${data.gameVersion}`]);

    const params = new URLSearchParams({
      query: data.query,
      limit: String(data.limit),
      offset: String(data.offset),
      index: data.index,
      facets: JSON.stringify(facets),
    });

    const raw = await modrinthFetch<{
      hits?: RawHit[];
      total_hits?: unknown;
      limit?: unknown;
      offset?: unknown;
    }>("/search", params);

    return {
      hits: Array.isArray(raw.hits)
        ? raw.hits.map(normalizeHit).filter((hit) => hit.project_id)
        : [],
      total_hits: asNumber(raw.total_hits),
      limit: asNumber(raw.limit) || data.limit,
      offset: asNumber(raw.offset) || data.offset,
    };
  });

export const getModrinthProject = createServerFn({ method: "GET" })
  .validator((value: unknown) => {
    const id = cleanTerm(
      typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)["slugOrId"]
        : undefined,
      100,
    );
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Projeto inválido.");
    return { slugOrId: id };
  })
  .handler(async ({ data }): Promise<ModrinthProject> => {
    const raw = await modrinthFetch<RawProject>(`/project/${encodeURIComponent(data.slugOrId)}`);
    return normalizeProject(raw);
  });

export const getModrinthVersions = createServerFn({ method: "GET" })
  .validator((value: unknown) => {
    const input = (typeof value === "object" && value !== null ? value : {}) as Record<
      string,
      unknown
    >;
    const slugOrId = cleanTerm(input["slugOrId"], 100);
    if (!/^[A-Za-z0-9_-]+$/.test(slugOrId)) throw new Error("Projeto inválido.");
    return {
      slugOrId,
      loader: cleanTerm(input["loader"], 40).toLowerCase(),
      gameVersion: cleanTerm(input["gameVersion"], 40),
    };
  })
  .handler(async ({ data }): Promise<ModrinthVersion[]> => {
    const params = new URLSearchParams();
    if (data.loader) params.set("loaders", JSON.stringify([data.loader]));
    if (data.gameVersion) params.set("game_versions", JSON.stringify([data.gameVersion]));

    const raw = await modrinthFetch<RawVersion[]>(
      `/project/${encodeURIComponent(data.slugOrId)}/version`,
      params,
    );
    if (!Array.isArray(raw)) return [];
    return raw
      .map(normalizeVersion)
      .filter((version) => version.id)
      .slice(0, 60);
  });

export const getModrinthFacets = createServerFn({ method: "GET" }).handler(
  async (): Promise<ModrinthFacets> => {
    const [loadersRaw, gameVersionsRaw] = await Promise.all([
      modrinthFetch<{ name?: unknown; supported_project_types?: unknown }[]>("/tag/loader"),
      modrinthFetch<{ version?: unknown; version_type?: unknown }[]>("/tag/game_version"),
    ]);

    const loaders = (Array.isArray(loadersRaw) ? loadersRaw : [])
      .map((loader) => ({
        name: asString(loader.name),
        supported: asStringArray(loader.supported_project_types),
      }))
      .filter(
        (loader) =>
          loader.name &&
          loader.supported.some((type) => ["mod", "modpack", "plugin"].includes(type)),
      )
      .map((loader) => loader.name);

    const preferred = [
      "fabric",
      "forge",
      "neoforge",
      "quilt",
      "paper",
      "purpur",
      "spigot",
      "bukkit",
    ];
    loaders.sort((a, b) => {
      const aIndex = preferred.indexOf(a);
      const bIndex = preferred.indexOf(b);
      if (aIndex !== -1 || bIndex !== -1) {
        return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex);
      }
      return a.localeCompare(b);
    });

    const gameVersions = (Array.isArray(gameVersionsRaw) ? gameVersionsRaw : [])
      .filter((entry) => entry.version_type === "release")
      .map((entry) => asString(entry.version))
      .filter(Boolean)
      .slice(0, 120);

    return { loaders, gameVersions };
  },
);

export function modrinthProjectUrl(projectType: string, slug: string): string {
  const segment =
    projectType === "modpack"
      ? "modpack"
      : projectType === "resourcepack"
        ? "resourcepack"
        : projectType === "shader"
          ? "shader"
          : projectType === "plugin"
            ? "plugin"
            : projectType === "datapack"
              ? "datapack"
              : "mod";
  return `https://modrinth.com/${segment}/${encodeURIComponent(slug)}`;
}

// ---------------------------------------------------------------------------
// Paid marketplace import (admin/auto-sync). Only projects whose license
// permits commercial redistribution are imported; the delivered file stays
// on the creator's CDN and is released to the buyer only after payment.
// ---------------------------------------------------------------------------

const COMMERCIAL_LICENSE_PREFIXES = [
  "MIT",
  "APACHE-2.0",
  "BSD-",
  "ISC",
  "GPL-",
  "LGPL-",
  "MPL-2.0",
  "EPL-",
  "EUPL-",
  "CC0",
  "UNLICENSE",
  "ZLIB",
  "BSL-1.0",
] as const;

function isCommercialLicense(licenseId: string | null | undefined): boolean {
  const normalized = (licenseId ?? "").trim().toUpperCase();
  if (!normalized || normalized.includes("NC") || normalized.includes("ARR")) return false;
  return COMMERCIAL_LICENSE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(prefix),
  );
}

async function requireModrinthAdmin(context: { userId: string; supabase: unknown }) {
  const client = context.supabase as unknown as SupabaseClient;
  const { data, error } = await client
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error || !data) throw new Error("Acesso restrito.");
  return client;
}

async function fetchLatestModrinthFile(projectId: string) {
  const params = new URLSearchParams();
  const raw = await modrinthFetch<RawVersion[]>(
    `/project/${encodeURIComponent(projectId)}/version`,
    params,
  );
  const versions = (Array.isArray(raw) ? raw : []).map(normalizeVersion);
  const withFile = versions.filter(
    (version) => version.files[0] && /^https?:\/\//i.test(version.files[0].url),
  );
  return withFile.find((version) => version.version_type === "release") ?? withFile[0] ?? null;
}

function modrinthCategorySlug(project: ModrinthProject): string {
  switch (project.project_type) {
    case "modpack":
      return "modpacks";
    case "resourcepack":
      return "resource-packs";
    case "shader":
      return "shaders";
    case "datapack":
      return "datapacks";
    case "plugin":
      return "server-plugins";
    default:
      return "minecraft-java-mods";
  }
}

async function insertModrinthProduct(
  admin: SupabaseClient,
  input: {
    sellerId: string;
    storeId: string;
    project: ModrinthProject;
    file: ModrinthVersionFile;
    versionNumber: string;
    salePriceCents: number;
  },
) {
  const categorySlug = modrinthCategorySlug(input.project);
  const category = (
    await admin.from("product_categories").select("id").eq("slug", categorySlug).maybeSingle()
  ).data as { id: string } | null;
  const platform = (await admin.from("game_platforms").select("id").eq("slug", "pc").maybeSingle())
    .data as { id: string } | null;

  const title = (input.project.title || input.project.id).slice(0, 120);
  const slug = `${slugify(title) || "mod"}-${input.project.id.slice(0, 6).toLowerCase()}`;

  const { data: product, error: insertError } = await admin
    .from("products")
    .insert({
      seller_id: input.sellerId,
      store_id: input.storeId,
      category_id: category?.id ?? null,
      platform_id: platform?.id ?? null,
      type: "mod",
      status: "active",
      name: title,
      slug,
      short_description: input.project.description?.slice(0, 300) || null,
      description: input.project.description?.slice(0, 4000) || null,
      thumbnail_url:
        input.project.icon_url && /^https?:\/\//i.test(input.project.icon_url)
          ? input.project.icon_url
          : null,
      price_cents: input.salePriceCents,
      delivery_mode: "automatic",
      external_source: "modrinth",
      external_game: "minecraft",
      external_item_id: input.project.id,
      external_base_price_cents: 0,
      currency: "BRL",
      stock_quantity: null,
      tags: [...input.project.loaders, "minecraft"].slice(0, 12),
      metadata: {
        supplier: "modrinth",
        license: input.project.license,
        versionNumber: input.versionNumber,
        projectSlug: input.project.slug,
      },
      published_at: new Date().toISOString(),
    })
    .select("id, slug, price_cents")
    .single();

  if (insertError || !product) throw new Error("Não foi possível importar este item.");

  const productId = (product as { id: string }).id;
  const { error: fileError } = await admin.from("product_files").insert({
    product_id: productId,
    name: input.file.filename,
    storage_path: input.file.url,
    file_size: input.file.size || null,
    mime_type: null,
    is_public: false,
  });
  if (fileError) throw new Error("Não foi possível importar este item.");

  return {
    productId,
    slug: (product as { slug: string }).slug,
    salePriceCents: (product as { price_cents: number }).price_cents,
  };
}

async function readModrinthPriceCents(admin: SupabaseClient): Promise<number> {
  const { data } = await admin
    .from("settings")
    .select("value")
    .eq("key", "modrinth_product_price_cents")
    .maybeSingle();
  const raw = Number((data as { value?: unknown } | null)?.value);
  return Number.isFinite(raw) && raw >= 100 ? Math.min(100_000, Math.trunc(raw)) : 990;
}

export const importModrinthProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    const input =
      typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
    const slugOrId = cleanTerm(input["slugOrId"], 100);
    const priceRaw = Number(input["salePriceCents"]);
    if (!/^[A-Za-z0-9_-]+$/.test(slugOrId)) throw new Error("Projeto inválido.");
    return {
      slugOrId,
      salePriceCents: Number.isFinite(priceRaw)
        ? Math.min(100_000, Math.max(100, Math.trunc(priceRaw)))
        : undefined,
    };
  })
  .handler(async ({ data, context }) => {
    await requireModrinthAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const rawProject = await modrinthFetch<RawProject>(
      `/project/${encodeURIComponent(data.slugOrId)}`,
    );
    const project = normalizeProject(rawProject);
    if (!project.id) throw new Error("Projeto não encontrado.");

    if (!isCommercialLicense(project.license?.id)) {
      throw new Error("A licença deste item não permite venda aqui.");
    }

    const existing = await admin
      .from("products")
      .select("id, slug, price_cents")
      .eq("external_item_id", project.id)
      .maybeSingle();
    if (existing.data) {
      const row = existing.data as { id: string; slug: string; price_cents: number };
      return {
        productId: row.id,
        slug: row.slug,
        salePriceCents: row.price_cents,
        alreadyExists: true,
      };
    }

    const version = await fetchLatestModrinthFile(project.id);
    const file = version?.files[0];
    if (!version || !file) throw new Error("Nenhuma versão baixável encontrada.");

    const { sellerId, storeId } = await ensureAdminStore(admin, context.userId);
    const salePriceCents = data.salePriceCents ?? (await readModrinthPriceCents(admin));
    const created = await insertModrinthProduct(admin, {
      sellerId,
      storeId,
      project,
      file,
      versionNumber: version.version_number,
      salePriceCents,
    });
    return { ...created, alreadyExists: false };
  });

const MODRINTH_AUTO_SYNC_INTERVAL_MS = 30 * 60 * 1000;

/**
 * Automatic catalog sync: imports the most downloaded Minecraft mods
 * (commercial licenses only) as paid products. Throttled via settings and
 * safe to call on every marketplace view.
 */
export const maybeAutoSyncModrinth = createServerFn({ method: "GET" }).handler(async () => {
  try {
    if (!process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      return { skipped: true, reason: "not_configured" as const };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const { data: setting } = await admin
      .from("settings")
      .select("value")
      .eq("key", "modrinth_last_sync_at")
      .maybeSingle();
    const lastSyncRaw = asString(setting?.value);
    const lastSyncAt = lastSyncRaw ? Date.parse(lastSyncRaw) : NaN;
    if (Number.isFinite(lastSyncAt) && Date.now() - lastSyncAt < MODRINTH_AUTO_SYNC_INTERVAL_MS) {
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

    await admin
      .from("settings")
      .upsert(
        { key: "modrinth_last_sync_at", value: new Date().toISOString(), is_public: false },
        { onConflict: "key" },
      );

    const { sellerId, storeId } = await ensureAdminStore(admin, adminUserId);
    const salePriceCents = await readModrinthPriceCents(admin);

    const params = new URLSearchParams({
      query: "",
      limit: "25",
      offset: "0",
      index: "downloads",
      facets: JSON.stringify([["project_type:mod"]]),
    });
    const raw = await modrinthFetch<{
      hits?: RawHit[];
    }>("/search", params);
    const hits = (Array.isArray(raw.hits) ? raw.hits : []).map(normalizeHit);

    let imported = 0;
    let skipped = 0;
    let failed = 0;

    for (const hit of hits) {
      if (!hit.project_id) continue;
      try {
        const existing = await admin
          .from("products")
          .select("id")
          .eq("external_item_id", hit.project_id)
          .maybeSingle();
        if (existing.data) {
          skipped += 1;
          continue;
        }

        const rawProject = await modrinthFetch<RawProject>(
          `/project/${encodeURIComponent(hit.project_id)}`,
        );
        const project = normalizeProject(rawProject);
        if (!isCommercialLicense(project.license?.id)) {
          skipped += 1;
          continue;
        }

        const version = await fetchLatestModrinthFile(project.id);
        const file = version?.files[0];
        if (!version || !file) {
          failed += 1;
          continue;
        }

        await insertModrinthProduct(admin, {
          sellerId,
          storeId,
          project,
          file,
          versionNumber: version.version_number,
          salePriceCents,
        });
        imported += 1;
      } catch (error) {
        failed += 1;
        console.error("[modrinth] Falha ao importar item:", hit.project_id, error);
      }
    }

    return { skipped: false, imported, skippedCount: skipped, failed };
  } catch (error) {
    console.error("[modrinth] Auto-sync ignorado:", error);
    return { skipped: true, reason: "error" as const };
  }
});
