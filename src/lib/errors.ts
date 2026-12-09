/**
 * Maps backend/database errors to short, neutral messages for the UI.
 * The raw error is always logged to the console for debugging.
 */

const KNOWN_MESSAGES: [RegExp, string][] = [
  [/invalid login credentials|invalid_credentials/i, "E-mail ou senha incorretos."],
  [/email not confirmed|not confirmed/i, "Confirme seu e-mail antes de entrar."],
  [
    /user already registered|already registered|já está cadastrad/i,
    "Este e-mail já está cadastrado.",
  ],
  [/jwt expired|invalid jwt|jwt malformed|refresh token/i, "Sua sessão expirou. Entre novamente."],
  [/insufficient_balance/i, "Saldo insuficiente."],
  [/amount_below_minimum/i, "O valor informado está abaixo do mínimo permitido."],
  [/invalid_amount/i, "Informe um valor válido."],
  [/not_authenticated/i, "Entre na sua conta para continuar."],
  [
    /not_authorized|permission denied|row-level security|rls/i,
    "Você não tem permissão para esta ação.",
  ],
  [/order_not_found/i, "Pedido não encontrado."],
  [/order_not_fulfillable|order_not_paid/i, "Este pedido não pode ser processado."],
  [/delivery_not_awaiting_seller/i, "Este item não está aguardando confirmação."],
  [/duplicate key|unique constraint/i, "Este item já foi registrado."],
  [
    /failed to fetch|networkerror|network error|fetch failed/i,
    "Sem conexão no momento. Verifique sua internet e tente novamente.",
  ],
  [/rate limit|too many requests|429/i, "Muitas tentativas seguidas. Aguarde alguns instantes."],
];

export function friendlyErrorMessage(
  error: unknown,
  fallback = "Não foi possível concluir a ação. Tente novamente em instantes.",
): string {
  console.error("[LOOTARA]", error);
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  for (const [pattern, message] of KNOWN_MESSAGES) {
    if (pattern.test(raw)) return message;
  }
  return fallback;
}
