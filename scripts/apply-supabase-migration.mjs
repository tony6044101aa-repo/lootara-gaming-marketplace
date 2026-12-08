#!/usr/bin/env node
/**
 * Applies supabase/migrations/20261208170000_lootara_core.sql through the
 * Supabase Management API.
 *
 * Required:
 *   SUPABASE_ACCESS_TOKEN  sbp_... personal access token
 *   SUPABASE_PROJECT_ID    tjbfakibcrpcuifoetjc (or SUPABASE_URL)
 *
 * Optional:
 *   ADMIN_EMAIL            promotes this existing account to admin after the
 *                          migration succeeds.
 *
 * Get a token at https://supabase.com/dashboard/account/tokens
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { loadEnv, parseResponse, projectRef, repoRoot, requireEnv } from "./env.mjs";

const MIGRATION = "supabase/migrations/20261208170000_lootara_core.sql";

const env = loadEnv();
requireEnv(env, ["SUPABASE_ACCESS_TOKEN"]);
const ref = projectRef(env);
const token = env.SUPABASE_ACCESS_TOKEN;
const sqlPath = resolve(repoRoot, MIGRATION);
const sql = readFileSync(sqlPath, "utf8");

console.log(`\nAplicando ${MIGRATION} no projeto ${ref}...\n`);

async function runQuery(query) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const result = await parseResponse(response);
  if (!result.ok) {
    console.error("Falha ao executar SQL:", result.status);
    console.error(typeof result.body === "string" ? result.body : JSON.stringify(result.body));
    process.exit(1);
  }
  return result.body;
}

const result = await runQuery(sql);
if (Array.isArray(result) && result.length > 0) console.log(result);

console.log("Migration aplicada com sucesso.\n");

if (env.ADMIN_EMAIL) {
  const email = env.ADMIN_EMAIL.trim().toLowerCase();
  const safeEmail = email.replace(/'/g, "''");
  console.log(`Promovendo ${email} a administrador...`);
  const rows = await runQuery(`
    insert into public.user_roles (user_id, role)
    select id, 'admin' from public.users where lower(email) = '${safeEmail}'
    on conflict (user_id, role) do nothing;
    select count(*)::int as admins from public.user_roles where role = 'admin';
  `);
  console.log(rows);
  console.log("");
}

const url = env.SUPABASE_URL?.replace(/\/+$/, "");
const key = env.SUPABASE_PUBLISHABLE_KEY;

if (url && key) {
  const check = await fetch(`${url}/rest/v1/categories?select=id&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  console.log(`Verificação REST: ${check.status} ${check.ok ? "ok" : "falhou"}\n`);
  if (!check.ok) {
    console.log("A migration rodou, mas o PostgREST ainda não recarregou o cache.");
    console.log("Aguarde alguns segundos e rode: npm run check:env\n");
  }
} else {
  console.log("Defina SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY para a verificação automática.\n");
}

console.log("Próximos passos:");
console.log("  1. npm run db:admin   (se ainda não promoveu o admin)");
console.log("  2. npm run stripe:webhook");
console.log("  3. Configure as URLs de autenticação no Supabase.");
