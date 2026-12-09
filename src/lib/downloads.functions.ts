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
    try {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const admin = supabaseAdmin as unknown as SupabaseClient;

      const { data: download, error } = await admin
        .from("downloads")
        .select("id, user_id, storage_path, expires_at")
        .eq("id", data.downloadId)
        .eq("user_id", context.userId)
        .maybeSingle();

      if (error) throw error;
      if (!download) throw new Error("Download não encontrado.");
      if (download.expires_at && new Date(download.expires_at).getTime() < Date.now()) {
        throw new Error("Este link de download expirou.");
      }

      // External supplier/catalog files are delivered by their official CDN
      // URL, but only after the ownership checks above (paid order only).
      if (/^https?:\/\//i.test(download.storage_path)) {
        await admin
          .from("downloads")
          .update({ downloaded_at: new Date().toISOString() })
          .eq("id", download.id);
        return { url: download.storage_path };
      }

      const { data: signed, error: signedError } = await admin.storage
        .from("product-files")
        .createSignedUrl(download.storage_path, 120, { download: true });

      if (signedError || !signed?.signedUrl) throw signedError ?? new Error("signed_url_failed");

      await admin
        .from("downloads")
        .update({ downloaded_at: new Date().toISOString() })
        .eq("id", download.id);

      return { url: signed.signedUrl };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message === "Download não encontrado." || message === "Este link de download expirou.") {
        throw error;
      }
      console.error("[downloads] Falha ao liberar download:", error);
      throw new Error(
        "Não foi possível liberar o download no momento. Tente novamente em instantes.",
      );
    }
  });
