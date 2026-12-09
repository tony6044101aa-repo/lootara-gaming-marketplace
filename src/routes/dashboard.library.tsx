import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Download, KeyRound, Library, Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { DbError, EmptyState, LoadingBlock, PageHeader } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchMyDownloads, fetchMyKeys } from "@/lib/catalog";
import { formatDate } from "@/lib/format";
import { createDownloadUrl } from "@/lib/downloads.functions";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/dashboard/library")({
  component: LibraryPage,
});

function LibraryPage() {
  const { user } = useAuth();
  const getDownloadUrl = useServerFn(createDownloadUrl);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const downloadsQuery = useQuery({
    queryKey: ["dashboard", "downloads", user?.id],
    queryFn: () => fetchMyDownloads(user!.id),
    enabled: Boolean(user),
    retry: false,
  });
  const keysQuery = useQuery({
    queryKey: ["dashboard", "keys", user?.id],
    queryFn: () => fetchMyKeys(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  const downloads = (downloadsQuery.data ?? []) as {
    id: string;
    product_id: string;
    file_name: string;
    created_at: string;
    expires_at: string | null;
    downloaded_at: string | null;
    products?: { name: string; slug: string } | null;
  }[];
  const keys = keysQuery.data ?? [];

  async function handleDownload(downloadId: string) {
    setDownloadingId(downloadId);
    try {
      const result = await getDownloadUrl({ data: { downloadId } });
      window.location.assign(result.url);
    } catch (error) {
      toast.error(friendlyErrorMessage(error, "Não foi possível gerar o download."));
    } finally {
      setDownloadingId(null);
    }
  }

  const error = downloadsQuery.error ?? keysQuery.error;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Biblioteca"
        title="Meus downloads"
        description="Arquivos e chaves são liberados após a confirmação do pagamento."
        actions={
          <Button asChild variant="outline">
            <Link to="/dashboard/orders">Ver pedidos</Link>
          </Button>
        }
      />

      {error && <DbError error={error} />}

      {keys.length > 0 && (
        <section className="rounded-2xl border border-border bg-card p-5">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <KeyRound className="size-4 text-primary" /> Chaves digitais
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Cada chave é entregue uma única vez. Guarde-a em local seguro.
          </p>
          <div className="mt-4 space-y-2">
            {keys.map((key) => (
              <div
                key={key.id}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">{key.product_name}</p>
                  <code className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {key.key_value}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(key.key_value);
                    toast.success("Chave copiada");
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <Copy className="size-3" /> Copiar
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-display text-lg font-semibold">Arquivos</h2>
        {downloadsQuery.isLoading ? (
          <LoadingBlock label="Carregando downloads..." />
        ) : downloads.length === 0 ? (
          <EmptyState
            title="Nenhum arquivo disponível ainda"
            description="Quando uma compra for confirmada, os arquivos do produto aparecem aqui com links protegidos."
            icon={Library}
            action={{ label: "Explorar marketplace", to: "/marketplace" }}
          />
        ) : (
          <div className="space-y-2">
            {downloads.map((download) => (
              <article
                key={download.id}
                className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-card p-4"
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Download className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{download.file_name}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {download.products?.name ?? "Produto digital"} · liberado em{" "}
                    {formatDate(download.created_at)}
                    {download.expires_at ? ` · expira em ${formatDate(download.expires_at)}` : ""}
                  </p>
                </div>
                {download.products?.slug && (
                  <Button asChild size="sm" variant="ghost">
                    <Link to="/product/$slug" params={{ slug: download.products.slug }}>
                      Ver produto
                    </Link>
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => handleDownload(download.id)}
                  disabled={downloadingId === download.id}
                >
                  {downloadingId === download.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Download className="size-3.5" />
                  )}
                  Baixar
                </Button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
