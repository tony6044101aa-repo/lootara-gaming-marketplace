#!/usr/bin/env node
/**
 * Grants the admin role to an existing account using the service role key.
 * Run this once, after the migration and after the account has signed up.
 *
 * Required:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   ADMIN_EMAIL (or pass the email as the first argument)
 *
 * Usage:
 *   npm run db:admin -- seu@email.com
 */
import { loadEnv, requireEnv } from "./env.mjs";

const env = loadEnv();
requireEnv(env, ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]);

const email = (process.argv[2] || env.ADMIN_EMAIL || "").trim().toLowerCase();
if (!email) {
  console.error("\nInforme o e-mail: npm run db:admin -- seu@email.com\n");
  process.exit(1);
}

const url = env.SUPABASE_URL.replace(/\/+$/, "");
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
};

const userResponse = await fetch(
  `${url}/rest/v1/users?select=id,email&email=ilike.${encodeURIComponent(email)}&limit=1`,
  { headers },
);
const users = await userResponse.json();

if (!userResponse.ok) {
  console.error("Falha ao consultar public.users:", userResponse.status, users);
  console.error("A migration já foi aplicada? A conta já existe?");
  process.exit(1);
}

const user = Array.isArray(users) ? users[0] : null;
if (!user) {
  console.error(`\nNenhuma conta encontrada para ${email}.`);
  console.error("Crie a conta no site primeiro e rode novamente.\n");
  process.exit(1);
}

const roleResponse = await fetch(`${url}/rest/v1/user_roles?on_conflict=user_id,role`, {
  method: "POST",
  headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
  body: JSON.stringify([{ user_id: user.id, role: "admin" }]),
});
const roleBody = await roleResponse.text();

if (!roleResponse.ok) {
  console.error("Falha ao conceder admin:", roleResponse.status, roleBody);
  process.exit(1);
}

console.log(`\n${email} agora é administrador(a).`);
console.log("Saia e entre novamente para atualizar os papéis no navegador.\n");
