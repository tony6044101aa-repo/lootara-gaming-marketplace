#!/usr/bin/env node
/**
 * Creates (or inspects) the Stripe webhook endpoint used by LOOTARA.
 *
 * Required:
 *   STRIPE_SECRET_KEY   sk_test_... or sk_live_...
 *   APP_URL             https://your-service.onrender.com
 *
 * The signing secret is only returned by Stripe when an endpoint is created.
 * If a matching endpoint already exists, copy its secret from the Stripe
 * dashboard, or run with --recreate to delete it and create a fresh one.
 *
 * Usage:
 *   npm run stripe:webhook
 *   npm run stripe:webhook -- --recreate
 */
import { loadEnv, normalizeSiteUrl, parseResponse, requireEnv } from "./env.mjs";

const EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];

const env = loadEnv();
requireEnv(env, ["STRIPE_SECRET_KEY", "APP_URL"]);

const secretKey = env.STRIPE_SECRET_KEY;
const appUrl = normalizeSiteUrl(env.APP_URL);
const endpointUrl = `${appUrl}/api/stripe/webhook`;
const recreate = process.argv.includes("--recreate");
const headers = {
  Authorization: `Bearer ${secretKey}`,
  "Content-Type": "application/x-www-form-urlencoded",
};

async function stripe(path, init) {
  const response = await fetch(`https://api.stripe.com/v1${path}`, { ...init, headers });
  const result = await parseResponse(response);
  if (!result.ok) {
    console.error(`Stripe ${path} falhou (${result.status}):`);
    console.error(typeof result.body === "string" ? result.body : JSON.stringify(result.body));
    process.exit(1);
  }
  return result.body;
}

const list = await stripe("/webhook_endpoints?limit=100", { method: "GET" });
const existing = (list.data ?? []).filter((endpoint) => endpoint.url === endpointUrl);

if (existing.length > 0 && !recreate) {
  console.log(`\nJá existe webhook para ${endpointUrl}:`);
  for (const endpoint of existing) {
    console.log(`  id: ${endpoint.id}  status: ${endpoint.status}`);
    console.log(`  eventos: ${(endpoint.enabled_events ?? []).join(", ")}`);
  }
  console.log(
    "\nCopie o signing secret no dashboard da Stripe e salve como STRIPE_WEBHOOK_SECRET.",
  );
  console.log("Ou rode: npm run stripe:webhook -- --recreate\n");
  process.exit(0);
}

if (recreate) {
  for (const endpoint of existing) {
    await stripe(`/webhook_endpoints/${endpoint.id}`, { method: "DELETE" });
    console.log(`Removido webhook antigo ${endpoint.id}.`);
  }
}

const body = new URLSearchParams();
body.set("url", endpointUrl);
body.set("description", "LOOTARA production");
EVENTS.forEach((event, index) => body.set(`enabled_events[${index}]`, event));

const created = await stripe("/webhook_endpoints", { method: "POST", body });

console.log(`\nWebhook criado: ${created.id}`);
console.log(`URL: ${created.url}`);
console.log(`Eventos: ${EVENTS.join(", ")}\n`);
console.log("Adicione ao Render (Environment) e ao .env local:\n");
console.log(`STRIPE_WEBHOOK_SECRET=${created.secret}\n`);
console.log("Depois faça um novo deploy para o servidor carregar o segredo.\n");
