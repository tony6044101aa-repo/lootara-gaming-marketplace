const CATEGORY_IMAGE_SLUGS = new Set([
  "minecraft-java-mods",
  "minecraft-bedrock-addons",
  "shaders",
  "resource-packs",
  "texture-packs",
  "maps",
  "skins",
  "modpacks",
  "server-plugins",
  "builds",
  "datapacks",
  "ferramentas-servidores",
]);

const SUPABASE_PUBLIC_URL = (
  import.meta.env["VITE_SUPABASE_URL"] || "https://tjbfakibcrpcuifoetjc.supabase.co"
).replace(/\/+$/, "");

export function getCategoryImageUrl(slug: string | null | undefined): string | null {
  if (!slug || !CATEGORY_IMAGE_SLUGS.has(slug)) return null;
  return `${SUPABASE_PUBLIC_URL}/storage/v1/object/public/product-images/categories/${slug}.webp`;
}
