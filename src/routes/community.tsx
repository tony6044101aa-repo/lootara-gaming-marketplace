import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Heart,
  Image as ImageIcon,
  MessageCircle,
  PenLine,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  DbError,
  EmptyState,
  LoadingBlock,
  PageHeader,
  StatCard,
} from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { fetchCommunityPosts } from "@/lib/catalog";
import { db } from "@/lib/db";
import { formatDate, initials } from "@/lib/format";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/community")({
  head: () => ({
    meta: [
      { title: "Comunidade — LOOTARA" },
      {
        name: "description",
        content:
          "Descubra novidades, mostre seus projetos e converse com outros criadores e jogadores da LOOTARA.",
      },
      { property: "og:title", content: "Comunidade — LOOTARA" },
      {
        property: "og:description",
        content: "Um espaço para jogadores e criadores compartilharem seus universos.",
      },
    ],
  }),
  component: CommunityPage,
});

type Post = {
  id: string;
  user_id: string;
  title: string;
  body: string | null;
  image_url: string | null;
  likes_count: number;
  comments_count: number;
  created_at: string;
  public_profiles?: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
  } | null;
};

function CommunityPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [open, setOpen] = useState(false);

  const postsQuery = useQuery({
    queryKey: ["community", "posts"],
    queryFn: fetchCommunityPosts,
    retry: false,
    staleTime: 30_000,
  });

  const createPost = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Entre na sua conta para publicar.");
      const cleanTitle = title.trim();
      if (cleanTitle.length < 4) throw new Error("O título precisa ter pelo menos 4 caracteres.");
      const { error } = await db.from("posts").insert({
        user_id: user.id,
        title: cleanTitle,
        body: body.trim() || null,
        image_url: imageUrl.trim() || null,
        status: "published",
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      setTitle("");
      setBody("");
      setImageUrl("");
      setOpen(false);
      toast.success("Publicado na comunidade!");
      await queryClient.invalidateQueries({ queryKey: ["community", "posts"] });
    },
    onError: (error) => toast.error(friendlyErrorMessage(error)),
  });

  const deletePost = useMutation({
    mutationFn: async (postId: string) => {
      const { error } = await db.from("posts").delete().eq("id", postId);
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      toast.success("Publicação removida");
      await queryClient.invalidateQueries({ queryKey: ["community", "posts"] });
    },
    onError: (error) => toast.error(friendlyErrorMessage(error)),
  });

  const posts = (postsQuery.data ?? []) as Post[];
  const authors = new Set(posts.map((post) => post.user_id)).size;
  const totalComments = posts.reduce((total, post) => total + post.comments_count, 0);
  const latest = posts[0]?.created_at;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="Comunidade LOOTARA"
        title="Seu universo, compartilhado"
        description="Mostre seus mods, setups e descobertas. A comunidade reúne jogadores e criadores independentes de todas as plataformas."
        actions={
          user ? (
            <Button onClick={() => setOpen((value) => !value)}>
              <PenLine className="size-4" /> {open ? "Fechar editor" : "Nova publicação"}
            </Button>
          ) : (
            <Button asChild>
              <Link to="/login" search={{ redirect: "/community" }}>
                Entrar para publicar
              </Link>
            </Button>
          )
        }
      />

      <div className="mt-8 grid gap-3 sm:grid-cols-3">
        <StatCard icon={Sparkles} label="Publicações" value={posts.length} tone="primary" />
        <StatCard icon={Users} label="Criadores ativos" value={authors} />
        <StatCard
          icon={MessageCircle}
          label="Interações"
          value={totalComments}
          hint={latest ? `Última em ${formatDate(latest)}` : "Seja o primeiro"}
        />
      </div>

      {open && user && (
        <form
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            createPost.mutate();
          }}
          className="mt-6 rounded-2xl border border-primary/25 bg-card p-5"
        >
          <h2 className="font-display text-lg font-semibold">Compartilhe com a comunidade</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Seja respeitoso. Conteúdo ofensivo, pirataria ou dados pessoais de terceiros podem ser
            removidos.
          </p>
          <label className="mt-4 block">
            <span className="mb-1 block text-xs text-muted-foreground">Título *</span>
            <input
              required
              minLength={4}
              maxLength={140}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Ex.: Meu novo shader para Minecraft 1.21"
              className="h-11 w-full rounded-xl border border-border bg-surface px-3 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-xs text-muted-foreground">Texto</span>
            <textarea
              rows={4}
              maxLength={4000}
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Conte os detalhes, deixe dicas ou faça uma pergunta..."
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-primary/60"
            />
          </label>
          <label className="mt-3 block">
            <span className="mb-1 block text-xs text-muted-foreground">Imagem (URL opcional)</span>
            <div className="relative">
              <ImageIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={imageUrl}
                onChange={(event) => setImageUrl(event.target.value)}
                placeholder="https://..."
                className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary/60"
              />
            </div>
          </label>
          <Button type="submit" className="mt-4" disabled={createPost.isPending}>
            {createPost.isPending ? "Publicando..." : "Publicar"}
          </Button>
        </form>
      )}

      <div className="mt-8">
        {postsQuery.isLoading ? (
          <LoadingBlock label="Carregando publicações..." />
        ) : postsQuery.error ? (
          <DbError error={postsQuery.error} />
        ) : posts.length === 0 ? (
          <EmptyState
            title="A comunidade está esperando você"
            description="Ainda não há publicações. Compartilhe seu primeiro projeto, dúvida ou descoberta com outros jogadores."
            icon={Users}
            action={
              user ? (
                <Button onClick={() => setOpen(true)}>
                  <PenLine className="size-4" /> Criar primeira publicação
                </Button>
              ) : (
                { label: "Criar conta", to: "/register" }
              )
            }
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {posts.map((post) => {
              const author =
                post.public_profiles?.display_name ||
                post.public_profiles?.username ||
                "Jogador LOOTARA";
              const isOwner = user?.id === post.user_id;
              return (
                <article
                  key={post.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card"
                >
                  {post.image_url && (
                    <div className="aspect-[16/9] overflow-hidden bg-surface">
                      <img
                        src={post.image_url}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-primary to-secondary text-xs font-bold text-primary-foreground">
                        {post.public_profiles?.avatar_url ? (
                          <img
                            src={post.public_profiles.avatar_url}
                            alt=""
                            className="size-full object-cover"
                          />
                        ) : (
                          initials(author)
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold">{author}</p>
                        <p className="text-[10px] text-muted-foreground">
                          @{post.public_profiles?.username ?? "lootara"}
                        </p>
                      </div>
                      <span className="ml-auto text-[10px] text-muted-foreground">
                        {formatDate(post.created_at)}
                      </span>
                    </div>

                    <h2 className="mt-4 font-display text-lg font-semibold leading-snug">
                      {post.title}
                    </h2>
                    {post.body && (
                      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                        {post.body}
                      </p>
                    )}

                    <div className="mt-auto flex items-center gap-4 pt-5 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Heart className="size-3.5" /> {post.likes_count}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MessageCircle className="size-3.5" /> {post.comments_count}
                      </span>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm("Remover esta publicação?"))
                              deletePost.mutate(post.id);
                          }}
                          className="ml-auto inline-flex items-center gap-1 text-muted-foreground transition hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" /> Remover
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
