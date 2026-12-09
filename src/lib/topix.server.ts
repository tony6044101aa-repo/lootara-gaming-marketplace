/**
 * Server-only client for the game top-up supplier.
 * The API key must never reach the browser.
 */

import { request as httpsRequest } from "node:https";

const TOPIX_BASE = "https://api.topix.one";

export class TopixApiError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly payload: Record<string, unknown>;

  constructor(message: string, code: string, httpStatus: number, payload: Record<string, unknown>) {
    super(message);
    this.name = "TopixApiError";
    this.code = code;
    this.httpStatus = httpStatus;
    this.payload = payload;
  }
}

export type TopixTracking = {
  orders: string[];
  deliveredUnits: number[];
};

export function parseTopixTracking(value: unknown): TopixTracking {
  if (typeof value !== "string" || !value.trim()) return { orders: [], deliveredUnits: [] };

  try {
    const parsed = JSON.parse(value) as { orders?: unknown; deliveredUnits?: unknown };
    return {
      orders: Array.isArray(parsed.orders)
        ? parsed.orders.filter(
            (order): order is string => typeof order === "string" && Boolean(order),
          )
        : [],
      deliveredUnits: Array.isArray(parsed.deliveredUnits)
        ? parsed.deliveredUnits.filter(
            (unit): unit is number => typeof unit === "number" && Number.isFinite(unit),
          )
        : [],
    };
  } catch {
    // Backward compatible with the single-order provider_ref format.
    return { orders: [value], deliveredUnits: [] };
  }
}

export function serializeTopixTracking(tracking: TopixTracking): string {
  return JSON.stringify({
    orders: tracking.orders,
    deliveredUnits: [...new Set(tracking.deliveredUnits)].sort((a, b) => a - b),
  });
}

export function parseTopixReference(
  reference: string,
): { orderItemId: string; unit: number } | null {
  const match =
    /^lootara-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-(\d+))?$/i.exec(
      reference.trim(),
    );
  if (!match) return null;
  return {
    orderItemId: match[1] ?? "",
    unit: match[2] ? Number(match[2]) : 1,
  };
}

function topixOrigin(): string {
  // Topix's own code samples send the bare host (no scheme) as the Origin
  // header, matching what is typed in the Config tab.
  const configured = process.env["TOPIX_ORIGIN_DOMAIN"];
  if (configured) return configured;
  const appUrl = process.env["APP_URL"];
  if (appUrl) {
    try {
      return new URL(appUrl).host;
    } catch {
      // fall through to the public storefront host
    }
  }
  return "lootarastore.onrender.com";
}

type TopixHttpResult = { status: number; ok: boolean; data: Record<string, unknown> };

function topixRequest(path: string, body: string): Promise<TopixHttpResult> {
  return new Promise((resolve, reject) => {
    // node:https instead of fetch on purpose: Node's fetch adds browser-like
    // headers (sec-fetch-mode, accept-language, user-agent), and the supplier
    // refuses anything that looks like a browser request.
    const request = httpsRequest(
      `${TOPIX_BASE}${path}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: topixOrigin(),
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (response) => {
        let raw = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          raw += chunk;
        });
        response.on("end", () => {
          let data: Record<string, unknown> = {};
          if (raw) {
            try {
              data = JSON.parse(raw) as Record<string, unknown>;
            } catch {
              data = { raw };
            }
          }
          const status = response.statusCode ?? 0;
          resolve({ status, ok: status >= 200 && status < 300, data });
        });
      },
    );
    request.on("error", reject);
    request.write(body);
    request.end();
  });
}

export async function topixPost<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const apiKey = process.env["TOPIX_API_KEY"];
  if (!apiKey) throw new Error("Fornecedor de recargas não configurado no servidor.");

  let response: TopixHttpResult;
  try {
    response = await topixRequest(path, JSON.stringify({ ...payload, api_key: apiKey }));
  } catch (error) {
    console.error("[topix] Falha de rede:", error);
    throw new Error("Não foi possível contatar o fornecedor no momento.");
  }

  const data = response.data;
  const code = String(data["code"] ?? response.status);
  const status = String(data["status"] ?? "");
  if (!response.ok || code === "402" || code === "403" || status === "error") {
    console.error("[topix] Erro da API:", path, response.status, data);
    if (code === "402") {
      throw new TopixApiError(
        "Saldo do fornecedor insuficiente para concluir a compra.",
        code,
        response.status,
        data,
      );
    }
    throw new TopixApiError(
      "Não foi possível concluir a operação no fornecedor.",
      code,
      response.status,
      data,
    );
  }
  return data as T;
}

export async function checkTopixUser(input: {
  game: string;
  userid: string;
  serverid?: string | null;
  charname?: string | null;
}): Promise<void> {
  await topixPost<Record<string, unknown>>("/checkid", {
    game: input.game,
    userid: input.userid,
    ...(input.serverid ? { serverid: input.serverid } : {}),
    ...(input.charname ? { charname: input.charname } : {}),
  });
}

export async function submitTopixOrder(input: {
  game: string;
  userid: string;
  serverid?: string | null;
  charname?: string | null;
  denom: string;
  reference: string;
}): Promise<{ orderId: string }> {
  try {
    const data = await topixPost<Record<string, unknown>>("/topix_reseller_topup_api", {
      game: input.game,
      userid: input.userid,
      ...(input.serverid ? { serverid: input.serverid } : {}),
      ...(input.charname ? { charname: input.charname } : {}),
      denom: input.denom,
      reference: input.reference,
    });
    const orderId = typeof data["order_id"] === "string" ? data["order_id"] : "";
    if (!orderId) throw new Error("O fornecedor não retornou o pedido.");
    return { orderId };
  } catch (error) {
    // A retry after a lost response reuses the same unique reference. Topix
    // answers 409 with the existing order_id, which makes the retry safe.
    if (error instanceof TopixApiError && error.code === "409") {
      const existingOrderId = error.payload["order_id"];
      if (typeof existingOrderId === "string" && existingOrderId) {
        return { orderId: existingOrderId };
      }
    }
    throw error;
  }
}

export async function trackTopixOrder(orderId: string): Promise<Record<string, unknown>> {
  return topixPost<Record<string, unknown>>("/track_order", { order_id: orderId });
}
