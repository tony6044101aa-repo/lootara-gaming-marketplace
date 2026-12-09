import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Heart, HeartOff } from "lucide-react";
import { toast } from "sonner";

import { ProductCard } from "@/components/shared/product-card";
import { DbError, EmptyState, LoadingBlock, PageHeader } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchMyFavorites } from "@/lib/catalog";
import { db, type Product } from "@/lib/db";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/dashboard/favorites")({
  component: FavoritesPage,
});

function FavoritesPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const favoritesQuery = useQuery({
    queryKey: ["dashboard", "favorites", user?.id],
    queryFn: () => fetchMyFavorites(user!.id),
    enabled: Boolean(user),
    retry: false,
  });

  const removeFavorite = useMutation({
    mutationFn: async (productId: string) => {
      if (!user) throw new Error("Entre para gerenciar favoritos.");
      const { error } = await db
        .from("favorites")
        .delete()
        .eq("user_id", user.id)
        .eq("product_id", productId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Removido dos favoritos");
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "favorites", user?.id] });
    },
    onError: (error) => toast.error(friendlyErrorMessage(error)),
  });

  const rows = (favoritesQuery.data ?? []) as unknown as {
    created_at: string;
    products: Product | null;
  }[];
  const products = rows
    .map((row) => row.products)
    .filter((product): product is Product => Boolean(product));

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Favoritos"
        title="Produtos que você salvou"
        description="Acesse rapidamente os conteúdos que chamaram sua atenção."
        actions={
          <Button asChild variant="outline">
            <Link to="/marketplace">Explorar mais</Link>
          </Button>
        }
      />

      {favoritesQuery.error && <DbError error={favoritesQuery.error} />}
      {favoritesQuery.isLoading && <LoadingBlock label="Carregando favoritos..." />}

      {!favoritesQuery.isLoading && !favoritesQuery.error && products.length === 0 && (
        <EmptyState
          title="Nenhum favorito ainda"
          description="Clique no coração de um produto para salvá-lo aqui e não perder de vista."
          icon={Heart}
          action={{ label: "Explorar marketplace", to: "/marketplace" }}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {products.map((product) => (
          <div key={product.id} className="relative">
            <ProductCard product={product} />
            <button
              type="button"
              onClick={() => removeFavorite.mutate(product.id)}
              disabled={removeFavorite.isPending}
              className="absolute right-3 top-3 z-10 grid size-8 place-items-center rounded-lg border border-border bg-background/85 text-muted-foreground backdrop-blur transition hover:border-destructive/50 hover:text-destructive"
              aria-label={`Remover ${product.name} dos favoritos`}
            >
              <HeartOff className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
