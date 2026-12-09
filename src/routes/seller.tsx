import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  BadgePercent,
  Banknote,
  Boxes,
  CheckCircle2,
  Coins,
  FileUp,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  ReceiptText,
  Settings,
  Store,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  DbError,
  EmptyState,
  LoadingBlock,
  PageHeader,
  StatCard,
  StatusBadge,
} from "@/components/shared/ui-bits";
import { Dropzone } from "@/components/shared/dropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import {
  fetchCategories,
  fetchPlatforms,
  fetchSellerCommissions,
  fetchSellerDashboard,
  fetchSellerSales,
} from "@/lib/catalog";
import { db, type Product } from "@/lib/db";
import {
  formatBpsPercent,
  parseBrlInputToCents,
  PIX_PAYOUT_FEE_BPS,
  PIX_PAYOUT_MIN_FEE_CENTS,
  pixPayoutFeeCents,
} from "@/lib/fees";
import { formatBRL, formatDate, slugify } from "@/lib/format";
import { processLogoFile } from "@/lib/image-process";
import { friendlyErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/seller")({
  head: () => ({
    meta: [
      { title: "Minha loja — LOOTARA" },
      {
        name: "description",
        content:
          "Publique produtos digitais, acompanhe vendas, comissões e solicite saques na LOOTARA.",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SellerPage,
});

const PRODUCT_TYPES = [
  { value: "mod", label: "Mod" },
  { value: "game", label: "Jogo digital" },
  { value: "gift_card", label: "Gift Card" },
  { value: "topup", label: "Recarga" },
  { value: "resource", label: "Recurso" },
  { value: "digital", label: "Produto digital" },
] as const;

function SellerPage() {
  const { user, loading, isSeller, refreshRoles } = useAuth();
  const queryClient = useQueryClient();

  const dashboardQuery = useQuery({
    queryKey: ["seller", "dashboard", user?.id],
    queryFn: () => fetchSellerDashboard(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <LoadingBlock label="Carregando sua loja..." />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Entre para abrir sua loja"
          description="Crie sua conta gratuita, publique seus produtos e receba com comissão fixa de 5,00%."
          icon={Store}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button asChild>
                <Link to="/login" search={{ redirect: "/seller" }}>
                  Entrar
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/register">Criar conta</Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  if (dashboardQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12">
        <LoadingBlock label="Carregando informações da loja..." />
      </div>
    );
  }

  if (dashboardQuery.error) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <DbError error={dashboardQuery.error} />
      </div>
    );
  }

  const data = dashboardQuery.data;
  if (!data?.seller) {
    return (
      <SellerOnboarding
        userId={user.id}
        onCreated={async () => {
          await refreshRoles();
          await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", user.id] });
        }}
      />
    );
  }

  const seller = data.seller;
  const balance = data.balance;
  const store = data.store;
  const products = data.products;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Painel do vendedor"
        title={store?.name ?? seller.display_name}
        description="Gerencie produtos, vendas, comissões e saques. Sua loja é pública e aparece no marketplace."
        actions={
          <>
            <StatusBadge status={seller.status} />
            <Button asChild variant="outline">
              <Link to="/dashboard/withdrawals">
                <Wallet className="size-4" /> Saques
              </Link>
            </Button>
            <Button asChild>
              <Link to="/dashboard/orders">Meus pedidos</Link>
            </Button>
          </>
        }
      />

      {!isSeller && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
          <BadgePercent className="mt-0.5 size-4 shrink-0" />
          Seu perfil ainda não tem o papel de vendedor. Recarregue a página para sincronizar as
          permissões.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Wallet}
          label="Saldo disponível"
          value={formatBRL(balance?.available_cents ?? 0)}
          hint="Sacável via PIX"
          tone="primary"
        />
        <StatCard
          icon={Banknote}
          label="Pendente"
          value={formatBRL(balance?.pending_cents ?? 0)}
          hint="Saques pendentes"
        />
        <StatCard
          icon={TrendingUp}
          label="Total sacado"
          value={formatBRL(balance?.total_withdrawn_cents ?? 0)}
        />
        <StatCard
          icon={Package}
          label="Produtos"
          value={products.length}
          hint={`${products.filter((p) => p.status === "active").length} publicados`}
        />
      </div>

      <SellerProductForm sellerId={seller.id} userId={user.id} storeId={store?.id ?? null} />

      <section id="produtos" className="rounded-2xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <Boxes className="size-4 text-primary" /> Meus produtos
          </h2>
          <span className="text-xs text-muted-foreground">{products.length} cadastrado(s)</span>
        </div>

        {products.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              title="Sua loja ainda não tem produtos"
              description="Use o formulário acima para publicar seu primeiro mod, jogo, gift card ou recurso digital."
              icon={Package}
            />
          </div>
        ) : (
          <div className="mt-4 space-y-2">
            {products.map((product) => (
              <SellerProductRow
                key={product.id}
                product={product}
                sellerId={seller.id}
                userId={user.id}
              />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <SalesSection sellerId={seller.id} userId={user.id} />
        <CommissionsSection sellerId={seller.id} userId={user.id} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <StoreSettings sellerId={seller.id} userId={user.id} store={store} />
        <PayoutSection userId={user.id} available={balance?.available_cents ?? 0} />
      </div>
    </div>
  );
}

function SellerOnboarding({
  userId,
  onCreated,
}: {
  userId: string;
  onCreated: () => Promise<void>;
}) {
  const [storeName, setStoreName] = useState("");
  const [slug, setSlug] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { error: rpcError } = await db.rpc("become_seller", {
        p_store_name: storeName.trim(),
        p_store_slug: slug.trim() || slugify(storeName),
      });
      if (rpcError) throw new Error(rpcError.message);
      toast.success("Loja criada! Você já pode publicar produtos.");
      await onCreated();
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : "Não foi possível criar a loja.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <PageHeader
        eyebrow="Vender na LOOTARA"
        title="Abra sua loja"
        description="Comissão fixa de 5,00% por venda elegível, entrega automática e painel financeiro completo."
      />

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4">
          <CheckCircle2 className="size-5 text-primary" />
          <p className="mt-2 text-sm font-semibold">Comissão justa</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Apenas 5,00% por venda. Sem mensalidade.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <CheckCircle2 className="size-5 text-primary" />
          <p className="mt-2 text-sm font-semibold">Entrega automática</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Arquivos e chaves liberados após o pagamento.
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <CheckCircle2 className="size-5 text-primary" />
          <p className="mt-2 text-sm font-semibold">Saques via PIX</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Solicite o saldo disponível quando quiser.
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-6 rounded-2xl border border-border bg-card p-6">
        <h2 className="font-display text-lg font-semibold">Informações da loja</h2>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Nome da loja *
          </span>
          <div className="relative">
            <Store className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              required
              minLength={2}
              maxLength={60}
              value={storeName}
              onChange={(event) => {
                setStoreName(event.target.value);
                if (!slug) setSlug(slugify(event.target.value));
              }}
              placeholder="Ex.: Pixel Forge Studio"
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary/60"
            />
          </div>
        </label>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Slug público (opcional)
          </span>
          <input
            value={slug}
            onChange={(event) => setSlug(slugify(event.target.value))}
            placeholder="pixel-forge-studio"
            className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">
            Sua loja ficará em /store/{slug || "sua-loja"}.
          </span>
        </label>

        {error && (
          <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" size="lg" className="mt-5 w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <Store className="size-4" />}
          {submitting ? "Criando loja..." : "Criar minha loja"}
        </Button>
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Conta: {userId.slice(0, 8)}… · Ao criar a loja você aceita os termos de vendedor da
          LOOTARA.
        </p>
      </form>
    </div>
  );
}

function SellerProductForm({
  sellerId,
  userId,
  storeId,
}: {
  sellerId: string;
  userId: string;
  storeId: string | null;
}) {
  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: fetchCategories,
    retry: false,
  });
  const platformsQuery = useQuery({
    queryKey: ["platforms"],
    queryFn: fetchPlatforms,
    retry: false,
  });

  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<(typeof PRODUCT_TYPES)[number]["value"]>("mod");
  const [deliveryMode, setDeliveryMode] = useState<"automatic" | "semi" | "manual">("automatic");
  const [categoryId, setCategoryId] = useState("");
  const [platformId, setPlatformId] = useState("");
  const [price, setPrice] = useState("");
  const [compareAt, setCompareAt] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [description, setDescription] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [tags, setTags] = useState("");
  const [version, setVersion] = useState("");
  const [stock, setStock] = useState("");
  const [requirements, setRequirements] = useState("");
  const [keys, setKeys] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const priceCents = Math.round(Number(price.replace(",", ".") || "0") * 100);
      const compareCents = compareAt.trim()
        ? Math.round(Number(compareAt.replace(",", ".")) * 100)
        : null;
      if (!Number.isFinite(priceCents) || priceCents < 0)
        throw new Error("Informe um preço válido.");
      if (compareCents !== null && (!Number.isFinite(compareCents) || compareCents < priceCents)) {
        throw new Error("O preço comparativo deve ser maior que o preço atual.");
      }

      let imageUrl = thumbnailUrl.trim() || null;
      if (thumbnailFile) {
        const extension = thumbnailFile.name.split(".").pop() ?? "png";
        const path = `${userId}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("product-images")
          .upload(path, thumbnailFile, { upsert: false, contentType: thumbnailFile.type });
        if (uploadError) throw new Error(`Falha ao enviar a imagem: ${uploadError.message}`);
        const { data: publicUrl } = supabase.storage.from("product-images").getPublicUrl(path);
        imageUrl = publicUrl.publicUrl;
      }

      const reqObject: Record<string, string> = {};
      requirements
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .forEach((line) => {
          const [key, ...rest] = line.split("=");
          if (key?.trim() && rest.length > 0) reqObject[key.trim()] = rest.join("=").trim();
        });

      const keyList = keys
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

      const baseSlug = slugify(name) || `produto-${Date.now()}`;
      const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

      const { data: product, error: insertError } = await db
        .from("products")
        .insert({
          seller_id: sellerId,
          store_id: storeId,
          category_id: categoryId || null,
          platform_id: platformId || null,
          type,
          status: "active",
          name: name.trim(),
          slug,
          short_description: shortDescription.trim() || null,
          description: description.trim() || null,
          thumbnail_url: imageUrl,
          price_cents: priceCents,
          delivery_mode: deliveryMode,
          compare_at_cents: compareCents,
          currency: "BRL",
          version: version.trim() || null,
          stock_quantity: stock.trim()
            ? Math.max(0, Math.floor(Number(stock)))
            : keyList.length || null,
          requirements: reqObject,
          tags: tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
          published_at: new Date().toISOString(),
        })
        .select("id")
        .single();

      if (insertError) throw new Error(insertError.message);
      const productId = (product as { id: string }).id;

      if (keyList.length > 0) {
        const { error: keyError } = await db
          .from("digital_keys")
          .insert(keyList.map((key) => ({ product_id: productId, key_value: key })));
        if (keyError)
          throw new Error(`Produto criado, mas as chaves falharam: ${keyError.message}`);
      }

      if (files && files.length > 0) {
        for (const file of Array.from(files)) {
          const safeName = file.name.replace(/[^\w.-]+/g, "_");
          const path = `${sellerId}/${productId}/${safeName}`;
          const { error: fileError } = await supabase.storage
            .from("product-files")
            .upload(path, file, {
              upsert: true,
              contentType: file.type || "application/octet-stream",
            });
          if (fileError)
            throw new Error(
              `Produto criado, mas o arquivo ${file.name} falhou: ${fileError.message}`,
            );
          const { error: fileRowError } = await db.from("product_files").insert({
            product_id: productId,
            name: file.name,
            storage_path: path,
            file_size: file.size,
            mime_type: file.type || null,
            is_public: false,
          });
          if (fileRowError) throw new Error(fileRowError.message);
        }
      }

      toast.success("Produto publicado na LOOTARA!");
      setName("");
      setPrice("");
      setCompareAt("");
      setShortDescription("");
      setDescription("");
      setThumbnailUrl("");
      setThumbnailFile(null);
      setTags("");
      setVersion("");
      setStock("");
      setDeliveryMode("automatic");
      setRequirements("");
      setKeys("");
      setFiles([]);
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
      await queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    } catch (createError) {
      setError(
        createError instanceof Error ? createError.message : "Não foi possível publicar o produto.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  const categories = categoriesQuery.data ?? [];
  const platforms = platformsQuery.data ?? [];

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
            <Plus className="size-4 text-primary" /> Publicar novo produto
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Produtos entram no marketplace imediatamente após a publicação.
          </p>
        </div>
        <span className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground">
          {open ? "Fechar" : "Abrir formulário"}
        </span>
      </button>

      {open && (
        <form onSubmit={submit} className="mt-5 space-y-4 border-t border-border pt-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-muted-foreground">Nome do produto *</span>
              <input
                required
                maxLength={120}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Ex.: Shader Ultra Realista 1.21"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Tipo *</span>
              <select
                value={type}
                onChange={(event) => setType(event.target.value as typeof type)}
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              >
                {PRODUCT_TYPES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Categoria</span>
              <select
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              >
                <option value="">Sem categoria</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Plataforma</span>
              <select
                value={platformId}
                onChange={(event) => setPlatformId(event.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              >
                <option value="">Sem plataforma</option>
                {platforms.map((platform) => (
                  <option key={platform.id} value={platform.id}>
                    {platform.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Versão</span>
              <input
                value={version}
                onChange={(event) => setVersion(event.target.value)}
                placeholder="1.0.0"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Preço (R$) *</span>
              <input
                required
                inputMode="decimal"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                placeholder="0,00"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">
                Preço comparativo (R$)
              </span>
              <input
                inputMode="decimal"
                value={compareAt}
                onChange={(event) => setCompareAt(event.target.value)}
                placeholder="Opcional"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-muted-foreground">Estoque (opcional)</span>
              <input
                inputMode="numeric"
                value={stock}
                onChange={(event) => setStock(event.target.value)}
                placeholder="Deixe vazio para ilimitado"
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-xs text-muted-foreground">Modo de entrega *</span>
              <select
                value={deliveryMode}
                onChange={(event) =>
                  setDeliveryMode(event.target.value as "automatic" | "semi" | "manual")
                }
                className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
              >
                <option value="automatic">Automática — libera logo após o pagamento</option>
                <option value="semi">Semi-automática — libera quando você confirmar</option>
                <option value="manual">Manual — você entrega informando as chaves</option>
              </select>
              <span className="mt-1 block text-[11px] text-muted-foreground">
                {deliveryMode === "automatic" &&
                  "O comprador recebe o arquivo/chave automaticamente assim que o pagamento é confirmado."}
                {deliveryMode === "semi" &&
                  "O pagamento é confirmado primeiro; o produto só é liberado quando você clicar em liberar a entrega."}
                {deliveryMode === "manual" &&
                  "O produto só é entregue quando você confirmar e, se usar chaves, informá-las na confirmação."}
              </span>
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Descrição curta *</span>
            <input
              required
              maxLength={180}
              value={shortDescription}
              onChange={(event) => setShortDescription(event.target.value)}
              placeholder="Uma frase que resume o produto"
              className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">Descrição completa</span>
            <textarea
              rows={5}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Detalhes, instruções de instalação, compatibilidade..."
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/60"
            />
          </label>

          <div>
            <span className="mb-1 block text-xs text-muted-foreground">Imagem de capa</span>
            <Dropzone
              files={thumbnailFile ? [thumbnailFile] : []}
              onFiles={(next) => setThumbnailFile(next[0] ?? null)}
              accept="image/png,image/jpeg,image/webp,image/gif"
              previewUrl={thumbnailUrl.trim() || null}
              title="Solte a imagem aqui dentro"
              hint="Arraste uma imagem ou clique para escolher"
              className="aspect-[16/7] [&>div:first-child]:size-full"
            />
            <input
              value={thumbnailUrl}
              onChange={(event) => setThumbnailUrl(event.target.value)}
              placeholder="ou cole uma URL de imagem (opcional)"
              className="mt-2 h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </div>

          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">
              Tags (separadas por vírgula)
            </span>
            <input
              value={tags}
              onChange={(event) => setTags(event.target.value)}
              placeholder="minecraft, shader, 1.21"
              className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">
              Requisitos (uma linha por item: chave=valor)
            </span>
            <textarea
              rows={3}
              value={requirements}
              onChange={(event) => setRequirements(event.target.value)}
              placeholder={"memoria=4 GB\nvideo=GTX 1050\nsistema=Windows 10"}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/60"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-muted-foreground">
              Chaves digitais (uma por linha — entregues automaticamente)
            </span>
            <textarea
              rows={3}
              value={keys}
              onChange={(event) => setKeys(event.target.value)}
              placeholder={"XXXX-YYYY-ZZZZ\nAAAA-BBBB-CCCC"}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs outline-none focus:border-primary/60"
            />
          </label>

          <div>
            <span className="mb-1 block text-xs text-muted-foreground">
              Arquivos do produto (privados, liberados após a compra)
            </span>
            <Dropzone
              files={files}
              onFiles={setFiles}
              multiple
              title="Solte os arquivos aqui dentro"
              hint="Arraste um ou mais arquivos, ou clique para escolher"
              icon={<FileUp className="size-5" />}
            />
            {files.length > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {files.length} arquivo(s) serão liberados automaticamente após o pagamento.
              </p>
            )}
          </div>

          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {submitting ? "Publicando..." : "Publicar produto"}
          </Button>
        </form>
      )}
    </section>
  );
}

function SellerProductRow({
  product,
  sellerId,
  userId,
}: {
  product: Product;
  sellerId: string;
  userId: string;
}) {
  const queryClient = useQueryClient();
  const [updating, setUpdating] = useState(false);

  async function toggleStatus() {
    setUpdating(true);
    const nextStatus = product.status === "active" ? "draft" : "active";
    const { error } = await db
      .from("products")
      .update({
        status: nextStatus,
        published_at: nextStatus === "active" ? new Date().toISOString() : null,
      })
      .eq("id", product.id)
      .eq("seller_id", sellerId);
    setUpdating(false);
    if (error) {
      toast.error(friendlyErrorMessage(error));
      return;
    }
    toast.success(nextStatus === "active" ? "Produto publicado" : "Produto despublicado");
    await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
    await queryClient.invalidateQueries({ queryKey: ["marketplace"] });
  }

  async function remove() {
    if (!window.confirm(`Excluir "${product.name}"? Esta ação não pode ser desfeita.`)) return;
    setUpdating(true);
    const { error } = await db
      .from("products")
      .delete()
      .eq("id", product.id)
      .eq("seller_id", sellerId);
    setUpdating(false);
    if (error) {
      toast.error(friendlyErrorMessage(error));
      return;
    }
    toast.success("Produto removido");
    await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
  }

  return (
    <article className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface/50 p-3">
      <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-background">
        {product.thumbnail_url ? (
          <img src={product.thumbnail_url} alt="" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center text-primary/50">
            <Package className="size-5" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold">{product.name}</p>
          <StatusBadge status={product.status} />
        </div>
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {formatBRL(product.price_cents)} · {product.sales_count} vendas · {product.review_count}{" "}
          avaliações
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        <Button asChild size="sm" variant="ghost">
          <Link to="/product/$slug" params={{ slug: product.slug }}>
            Ver
          </Link>
        </Button>
        <Button size="sm" variant="outline" onClick={toggleStatus} disabled={updating}>
          {product.status === "active" ? "Despublicar" : "Publicar"}
        </Button>
        <button
          type="button"
          onClick={remove}
          disabled={updating}
          className="grid size-8 place-items-center rounded-lg border border-border text-muted-foreground transition hover:border-destructive/50 hover:text-destructive"
          aria-label="Excluir produto"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </article>
  );
}

function SalesSection({ sellerId, userId }: { sellerId: string; userId: string }) {
  const queryClient = useQueryClient();
  const [confirmKeys, setConfirmKeys] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const salesQuery = useQuery({
    queryKey: ["seller", "sales", sellerId],
    queryFn: () => fetchSellerSales(sellerId),
    retry: false,
  });

  const sales = (salesQuery.data ?? []) as {
    id: string;
    product_name: string;
    quantity: number;
    total_cents: number;
    seller_amount_cents: number;
    delivery_status: string;
    delivery_mode?: string | null;
    created_at: string;
    orders?: { order_number: string; status: string; created_at: string } | null;
  }[];

  async function confirmDelivery(saleId: string) {
    setConfirmingId(saleId);
    const { error } = await db.rpc("seller_confirm_delivery", {
      p_order_item_id: saleId,
      p_keys: confirmKeys[saleId]?.trim() || null,
    });
    setConfirmingId(null);
    if (error) {
      toast.error("Não foi possível liberar a entrega no momento. Tente novamente em instantes.");
      return;
    }
    toast.success("Entrega liberada para o comprador");
    await queryClient.invalidateQueries({ queryKey: ["seller", "sales", sellerId] });
    await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <ReceiptText className="size-4 text-primary" /> Vendas recentes
      </h2>
      {salesQuery.error && <DbError error={salesQuery.error} />}
      {sales.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Nenhuma venda registrada ainda.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {sales.slice(0, 8).map((sale) => {
            const awaiting = sale.delivery_status === "awaiting_seller";
            return (
              <li key={sale.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{sale.product_name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {sale.orders?.order_number ?? "—"} · {formatDate(sale.created_at)} · qtd.{" "}
                      {sale.quantity}
                      {sale.delivery_mode === "manual"
                        ? " · entrega manual"
                        : sale.delivery_mode === "semi"
                          ? " · entrega semi-automática"
                          : " · entrega automática"}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-primary">
                      {formatBRL(sale.seller_amount_cents)}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      bruto {formatBRL(sale.total_cents)}
                    </p>
                  </div>
                </div>

                {awaiting && (
                  <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3">
                    <p className="text-xs font-semibold text-amber-100">
                      Pagamento confirmado — aguardando sua entrega
                    </p>
                    <textarea
                      rows={2}
                      value={confirmKeys[sale.id] ?? ""}
                      onChange={(event) =>
                        setConfirmKeys((current) => ({ ...current, [sale.id]: event.target.value }))
                      }
                      placeholder="Chaves desta entrega (uma por linha, opcional)"
                      className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs outline-none focus:border-primary/60"
                    />
                    <Button
                      size="sm"
                      className="mt-2 w-full"
                      onClick={() => confirmDelivery(sale.id)}
                      disabled={confirmingId === sale.id}
                    >
                      {confirmingId === sale.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="size-3.5" />
                      )}
                      Liberar entrega
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground">
        O valor do vendedor já considera a comissão fixa de 5,00%. Pagamentos confirmados liberam o
        valor líquido no seu saldo para saque.
      </p>
      <input type="hidden" value={userId} />
    </section>
  );
}

function CommissionsSection({ sellerId, userId }: { sellerId: string; userId: string }) {
  const commissionsQuery = useQuery({
    queryKey: ["seller", "commissions", sellerId],
    queryFn: () => fetchSellerCommissions(sellerId),
    retry: false,
  });

  const commissions = (commissionsQuery.data ?? []) as {
    id: string;
    gross_cents: number;
    commission_cents: number;
    seller_net_cents: number;
    rate_basis_points: number;
    created_at: string;
  }[];

  const totalCommission = commissions.reduce((total, record) => total + record.commission_cents, 0);
  const totalNet = commissions.reduce((total, record) => total + record.seller_net_cents, 0);

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
          <Coins className="size-4 text-primary" /> Comissões
        </h2>
        <Badge className="border-0 bg-primary/10 text-primary">5,00% fixa</Badge>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-border bg-surface/50 p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Comissão LOOTARA
          </p>
          <p className="mt-1 font-display text-lg font-bold">{formatBRL(totalCommission)}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface/50 p-3">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
            Sua receita líquida
          </p>
          <p className="mt-1 font-display text-lg font-bold text-primary">{formatBRL(totalNet)}</p>
        </div>
      </div>

      {commissions.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          As comissões aparecem após a primeira venda confirmada.
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {commissions.slice(0, 6).map((record) => (
            <li key={record.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <div>
                <p className="font-medium">Bruto {formatBRL(record.gross_cents)}</p>
                <p className="text-[10px] text-muted-foreground">
                  {formatDate(record.created_at)} · taxa{" "}
                  {(record.rate_basis_points / 100).toFixed(2)}%
                </p>
              </div>
              <div className="text-right">
                <p className="text-destructive">-{formatBRL(record.commission_cents)}</p>
                <p className="text-primary">+{formatBRL(record.seller_net_cents)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <input type="hidden" value={userId} />
    </section>
  );
}

function StoreSettings({
  sellerId,
  userId,
  store,
}: {
  sellerId: string;
  userId: string;
  store: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    logo_url: string | null;
    banner_url: string | null;
  } | null;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(store?.name ?? "");
  const [description, setDescription] = useState(store?.description ?? "");
  const [logoUrl, setLogoUrl] = useState(store?.logo_url ?? "");
  const [bannerUrl, setBannerUrl] = useState(store?.banner_url ?? "");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [processingLogo, setProcessingLogo] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleLogoFiles(files: File[]) {
    const file = files[0] ?? null;
    if (!file) {
      setLogoFile(null);
      return;
    }
    // Trim borders and center-crop to a square so the logo fills the
    // square profile box centered, with no empty margins.
    setProcessingLogo(true);
    try {
      setLogoFile(await processLogoFile(file));
    } finally {
      setProcessingLogo(false);
    }
  }

  async function uploadStoreImage(file: File, kind: "logo" | "banner") {
    const extension =
      (file.name.split(".").pop() ?? "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
    const path = `${userId}/store/${kind}-${Date.now()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from("product-images")
      .upload(path, file, { upsert: false, contentType: file.type || "image/png" });
    if (uploadError) throw uploadError;
    const { data } = supabase.storage.from("product-images").getPublicUrl(path);
    return data.publicUrl;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const nextLogoUrl = logoFile
        ? await uploadStoreImage(logoFile, "logo")
        : logoUrl.trim() || null;
      const nextBannerUrl = bannerFile
        ? await uploadStoreImage(bannerFile, "banner")
        : bannerUrl.trim() || null;

      const { error } = await db
        .from("seller_stores")
        .update({
          name: name.trim(),
          description: description.trim() || null,
          logo_url: nextLogoUrl,
          banner_url: nextBannerUrl,
        })
        .eq("seller_id", sellerId);
      if (error) throw error;

      if (logoFile) {
        setLogoUrl(nextLogoUrl ?? "");
        setLogoFile(null);
      }
      if (bannerFile) {
        setBannerUrl(nextBannerUrl ?? "");
        setBannerFile(null);
      }
      toast.success("Loja atualizada");
      await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
    } catch {
      toast.error("Não foi possível salvar a loja no momento. Tente novamente em instantes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="rounded-2xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <Settings className="size-4 text-primary" /> Configurações da loja
      </h2>
      <label className="mt-4 block">
        <span className="mb-1 block text-xs text-muted-foreground">Nome</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
        />
      </label>
      <label className="mt-3 block">
        <span className="mb-1 block text-xs text-muted-foreground">Descrição</span>
        <textarea
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/60"
        />
      </label>
      <div className="mt-4 grid gap-4 sm:grid-cols-[220px_1fr]">
        <div>
          <span className="mb-1 block text-xs text-muted-foreground">Logo da loja</span>
          <Dropzone
            files={logoFile ? [logoFile] : []}
            onFiles={handleLogoFiles}
            accept="image/png,image/jpeg,image/webp,image/gif"
            previewUrl={logoUrl.trim() || null}
            title="Solte a logo aqui"
            hint={
              processingLogo
                ? "Recortando e centralizando…"
                : "Arraste ou clique para escolher. Recortamos e centralizamos automaticamente."
            }
            className="aspect-square [&>div:first-child]:size-full"
          />
          <input
            value={logoUrl}
            onChange={(event) => setLogoUrl(event.target.value)}
            placeholder="ou cole uma URL (opcional)"
            className="mt-2 h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
          />
        </div>
        <div>
          <span className="mb-1 block text-xs text-muted-foreground">Banner da loja</span>
          <Dropzone
            files={bannerFile ? [bannerFile] : []}
            onFiles={(next) => setBannerFile(next[0] ?? null)}
            accept="image/png,image/jpeg,image/webp,image/gif"
            previewUrl={bannerUrl.trim() || null}
            title="Solte o banner aqui"
            hint="Arraste ou clique para escolher"
            className="aspect-[16/9] [&>div:first-child]:size-full"
          />
          <input
            value={bannerUrl}
            onChange={(event) => setBannerUrl(event.target.value)}
            placeholder="ou cole uma URL (opcional)"
            className="mt-2 h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
          />
          <p className="mt-1 text-[11px] text-muted-foreground">
            GIFs funcionam como banner animado na página pública da loja.
          </p>
        </div>
      </div>
      <Button type="submit" className="mt-4 w-full" disabled={saving}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : null}
        Salvar alterações
      </Button>
      {store && (
        <Button asChild variant="ghost" className="mt-2 w-full">
          <Link to="/store/$slug" params={{ slug: store.slug }}>
            Ver loja pública
          </Link>
        </Button>
      )}
    </form>
  );
}

function PayoutSection({ userId, available }: { userId: string; available: number }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const amountCents = parseBrlInputToCents(amount);
  const pixFeeCents = pixPayoutFeeCents(amountCents);
  const netCents = Math.max(0, amountCents - pixFeeCents);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cents = amountCents;
    if (cents <= 0) {
      toast.error("Informe um valor válido.");
      return;
    }
    if (netCents <= 0) {
      toast.error(
        `O valor mínimo para saque com taxa Pix é ${formatBRL(PIX_PAYOUT_MIN_FEE_CENTS + 1)}.`,
      );
      return;
    }
    setSubmitting(true);
    const { error } = await db.rpc("request_payout", { p_amount_cents: cents, p_method: "pix" });
    setSubmitting(false);
    if (error) {
      toast.error(
        error.message.includes("insufficient_balance")
          ? "Saldo insuficiente."
          : "Não foi possível solicitar o saque no momento. Tente novamente em instantes.",
      );
      return;
    }
    toast.success(`Saque de ${formatBRL(netCents)} solicitado`);
    setAmount("");
    await queryClient.invalidateQueries({ queryKey: ["seller", "dashboard", userId] });
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-5">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
        <ArrowDownToLine className="size-4 text-primary" /> Solicitar saque
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Disponível para saque:{" "}
        <span className="font-semibold text-primary">{formatBRL(available)}</span>
      </p>
      <label className="mt-4 block">
        <span className="mb-1 block text-xs text-muted-foreground">Valor (R$)</span>
        <input
          inputMode="decimal"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0,00"
          className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
        />
      </label>
      {amountCents > 0 && (
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Taxa Pix ({formatBpsPercent(PIX_PAYOUT_FEE_BPS)}, mínimo{" "}
          {formatBRL(PIX_PAYOUT_MIN_FEE_CENTS)}):{" "}
          <span className="font-semibold text-foreground">{formatBRL(pixFeeCents)}</span> · Você
          recebe: <span className="font-semibold text-primary">{formatBRL(netCents)}</span>
        </p>
      )}
      <Button
        type="submit"
        className="mt-4 w-full"
        disabled={submitting || available <= 0 || (amountCents > 0 && netCents <= 0)}
      >
        {submitting ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ArrowDownToLine className="size-4" />
        )}
        Solicitar PIX
      </Button>
      <Button asChild variant="ghost" className="mt-2 w-full">
        <Link to="/dashboard/withdrawals">Ver histórico completo</Link>
      </Button>
    </form>
  );
}
