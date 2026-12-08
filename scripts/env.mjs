import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Minimal .env reader for local scripts. Real environment variables always win
 * (Render injects them directly), so secrets never need to be written to disk.
 */
export function loadEnv(file = ".env") {
  const path = resolve(repoRoot, file);
  const values = {};

  if (existsSync(path)) {
    for (const rawLine of readFileSync(path, "utf8").split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const separator = line.indexOf("=");
      if (separator === -1) continue;
      const key = line.slice(0, separator).trim();
      if (!key) continue;
      let value = line.slice(separator + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      values[key] = value;
    }
  }

  return { ...values, ...process.env };
}

export function requireEnv(env, keys) {
  const missing = keys.filter((key) => !env[key]);
  if (missing.length > 0) {
    console.error(`\nVariáveis ausentes: ${missing.join(", ")}\n`);
    console.error("Defina-as no .env local ou no painel do Render e rode novamente.\n");
    process.exit(1);
  }
}

export function projectRef(env) {
  if (env.SUPABASE_PROJECT_ID) return env.SUPABASE_PROJECT_ID;
  const match = /https:\/\/([a-z0-9]+)\.supabase\.co/i.exec(env.SUPABASE_URL ?? "");
  if (match) return match[1];
  console.error("\nDefina SUPABASE_PROJECT_ID ou SUPABASE_URL (https://<ref>.supabase.co).\n");
  process.exit(1);
}

export function normalizeSiteUrl(value) {
  if (!value) return "";
  return value.replace(/\/+$/, "");
}

export async function parseResponse(response) {
  const text = await response.text();
  try {
    return { ok: response.ok, status: response.status, body: JSON.parse(text) };
  } catch {
    return { ok: response.ok, status: response.status, body: text };
  }
}
