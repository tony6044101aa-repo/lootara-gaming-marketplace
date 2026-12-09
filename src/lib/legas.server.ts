/**
 * Server-only client for the external account supplier.
 * The API key must never reach the browser: only import this module from
 * server functions / route handlers.
 */

const LEGAS_BASE = "https://legasforn.com.br/api/v1";

export type LegasEnvelope<T> = { success: boolean } & Record<string, unknown> & T;

function legasKey(): string {
  const key = process.env["LEGAS_API_KEY"];
  if (!key) throw new Error("Fornecedor externo não configurado no servidor.");
  return key;
}

export async function legasFetch<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${LEGAS_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${legasKey()}`,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    console.error("[legas] Falha de rede:", error);
    throw new Error("Não foi possível contatar o fornecedor no momento.");
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || payload["success"] === false) {
    const err = (payload["error"] ?? {}) as { code?: unknown; message?: unknown };
    console.error("[legas] Erro da API:", response.status, err);
    const code = typeof err.code === "string" ? err.code : "";
    if (response.status === 402 || code === "insufficient_balance") {
      throw new Error("Saldo do fornecedor insuficiente para concluir a compra.");
    }
    if (response.status === 410 || code === "sold" || code === "item_sold") {
      throw new Error("Este item já foi vendido ou ficou indisponível.");
    }
    throw new Error("Não foi possível concluir a operação no fornecedor.");
  }
  return payload as T;
}

export type LegasAccountCredentials = {
  orderId: string;
  priceCents: number;
  formatted: string;
};

function credentialLines(account: Record<string, unknown>): string {
  const fields: [string, string][] = [
    ["Login", "login"],
    ["Senha", "password"],
    ["Usuário", "username"],
    ["E-mail", "email_login"],
    ["Senha do e-mail", "email_password"],
    ["2FA", "twofa_secret"],
    ["Link do e-mail", "email_url"],
    ["Informações extras", "extra_info"],
  ];
  const lines = fields
    .map(([label, key]) => {
      const value = account[key];
      return typeof value === "string" && value.trim() ? `${label}: ${value.trim()}` : null;
    })
    .filter(Boolean);
  return lines.join("\n") || "Credenciais indisponíveis no momento.";
}

/**
 * Purchases one account with the platform wallet balance and returns the
 * delivered credentials formatted as a single digital key value.
 */
export async function purchaseLegasCredentials(input: {
  game: string;
  accountId: string;
}): Promise<LegasAccountCredentials> {
  const data = await legasFetch<Record<string, unknown>>("/purchase", {
    method: "POST",
    body: JSON.stringify({ accountId: input.accountId, game: input.game }),
  });

  const account = (data["account"] ?? {}) as Record<string, unknown>;
  const price = typeof data["price"] === "number" ? data["price"] : 0;

  return {
    orderId: typeof data["orderId"] === "string" ? data["orderId"] : "",
    priceCents: Math.round(price * 100),
    formatted: credentialLines(account),
  };
}
