#!/usr/bin/env node
/**
 * Diagnostics for local or Render deployments. Never prints secret values.
 *
 * Usage:
 *   npm run check:env
 */
import { loadEnv, normalizeSiteUrl } from "./env.mjs";

const env = loadEnv();
const results = [];

function add(name, ok, detail) {
  results.push({ name, ok, detail });
}

const supabaseUrl = normalizeSiteUrl(env.SUPABASE_URL);
const publishable = env.SUPABASE_PUBLISHABLE_KEY;

if (supabaseUrl && publishable) {
  for (const table of ["categories", "products", "orders", "users", "user_roles"]) {
    const response = await fetch(`${supabaseUrl}/rest/v1/${table}?select=id&limit=1`, {
      headers: { apikey: publishable, Authorization: `Bearer ${publishable}` },
    });
    const ok = response.ok || response.status === 401 || response.status === 403;
    add(
      `tabela public.${table}`,
      ok,
      ok
        ? `HTTP ${response.status}${response.status === 401 || response.status === 403 ? " (RLS ativo)" : ""}`
        : `HTTP ${response.status} — migration pendente?`,
    );
  }
} else {
  add("Supabase público", false, "SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY ausentes");
}

if (supabaseUrl && env.SUPABASE_SERVICE_ROLE_KEY) {
  const response = await fetch(`${supabaseUrl}/rest/v1/user_roles?select=role&limit=1`, {
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
  });
  add(
    "service role",
    response.ok,
    response.ok ? `HTTP ${response.status}` : `HTTP ${response.status} — chave inválida?`,
  );
} else {
  add("service role", false, "SUPABASE_SERVICE_ROLE_KEY ausente");
}

if (env.STRIPE_SECRET_KEY) {
  const response = await fetch("https://api.stripe.com/v1/balance", {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  add(
    "Stripe",
    response.ok,
    response.ok ? `HTTP ${response.status}` : `HTTP ${response.status} — chave inválida?`,
  );
  add(
    "STRIPE_WEBHOOK_SECRET",
    Boolean(env.STRIPE_WEBHOOK_SECRET),
    env.STRIPE_WEBHOOK_SECRET ? "definido" : "ausente",
  );
  add(
    "APP_URL",
    Boolean(env.APP_URL),
    env.APP_URL ? normalizeSiteUrl(env.APP_URL) : "ausente (necessário para criar o webhook)",
  );
} else {
  add("Stripe", false, "STRIPE_SECRET_KEY ausente");
}

if (supabaseUrl) {
  const response = await fetch(`${supabaseUrl}/auth/v1/health`, {
    headers: { apikey: publishable ?? "" },
  });
  add("Supabase Auth", response.ok, `HTTP ${response.status}`);
}

for (const item of results) {
  console.log(`${item.ok ? "OK  " : "FALHA"}  ${item.name}: ${item.detail}`);
}

const failed = results.filter((item) => !item.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} verificações ok.` +
    (failed.length > 0 ? " Corrija os itens acima." : " Tudo pronto.") +
    "\n",
);

process.exitCode = failed.length > 0 ? 1 : 0;
