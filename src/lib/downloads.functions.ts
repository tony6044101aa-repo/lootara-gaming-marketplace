import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Returns a short-lived signed URL for a download the authenticated user owns.
 * The private `product-files` bucket has no buyer storage policy, so access is
 * only possible through this ownership check on the server.
 */
export const createDownloadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((value: unknown) => {
    if (typeof value !== "object" || value === null || !("downloadId" in value)) {
      throw new Error("Download inválido.");
    }
    const downloadId = (value as { downloadId: unknown }).downloadId;
    if (typeof downloadId !== "string" || downloadId.length < 10)
      throw new Error("Download inválido.");
    return { downloadId };
  })
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as SupabaseClient;

    const { data: download, error } = await admin
      .from("downloads")
      .select("id, user_id, storage_path, expires_at")
      .eq("id", data.downloadId)
      .eq("user_id", context.userId)
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!download) throw new Error("Download não encontrado.");
    if (download.expires_at && new Date(download.expires_at).getTime() < Date.now()) {
      throw new Error("Este link de download expirou.");
    }

    const { data: signed, error: signedError } = await admin.storage
      .from("product-files")
      .createSignedUrl(download.storage_path, 120, { download: true });

    if (signedError || !signed?.signedUrl) {
      throw new Error(signedError?.message ?? "Não foi possível gerar o link de download.");
    }

    await admin
      .from("downloads")
      .update({ downloaded_at: new Date().toISOString() })
      .eq("id", download.id);

    return { url: signed.signedUrl };
  });
