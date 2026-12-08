import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Blocks,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Heart,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { DbError, EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getModrinthFacets,
  getModrinthProject,
  getModrinthVersions,
  modrinthProjectUrl,
  searchModrinth,
  type ModrinthProject,
  type ModrinthProjectType,
  type ModrinthSearchHit,
  type ModrinthSort,
  type ModrinthVersion,
} from "@/lib/modrinth.functions";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 24;

const TYPES = [
  { value: "mod", label: "Mods" },
  { value: "modpack", label: "Modpacks" },
  { value: "resourcepack", label: "Resource packs" },
  { value: "shader", label: "Shaders" },
  { value: "plugin", label: "Plugins" },
  { value: "datapack", label: "Datapacks" },
] as const;

const SORTS: { value: ModrinthSort; label: string }[] = [
  { value: "downloads", label: "Mais baixados" },
  { value: "relevance", label: "Relevância" },
  { value: "follows", label: "Mais seguidos" },
  { value: "updated", label: "Atualizados" },
  { value: "newest", label: "Mais novos" },
];

const FALLBACK_LOADERS = [
  "fabric",
  "forge",
  "neoforge",
  "quilt",
  "paper",
  "purpur",
  "spigot",
  "bukkit",
];
const FALLBACK_GAME_VERSIONS = [
  "26.4",
  "1.21.11",
  "1.21.10",
  "1.21.8",
  "1.21.6",
  "1.21.4",
  "1.21.1",
  "1.21",
  "1.20.6",
  "1.20.4",
  "1.20.1",
  "1.19.4",
  "1.16.5",
];

type ModsSearch = {
  q?: string | undefined;
  type?: string | undefined;
  loader?: string | undefined;
  version?: string | undefined;
  sort?: ModrinthSort | undefined;
  page?: number | undefined;
  project?: string | undefined;
};

export const Route = createFileRoute("/mods")({
  validateSearch: (search: Record<string, unknown>): ModsSearch => {
    const typeValue = typeof search["type"] === "string" ? search["type"] : undefined;
    const type = TYPES.some((option) => option.value === typeValue) ? typeValue : undefined;
    const sortValue = typeof search["sort"] === "string" ? search["sort"] : undefined;
    const sort = SORTS.some((option) => option.value === sortValue)
      ? (sortValue as ModrinthSort)
      : undefined;
    const pageRaw = typeof search["page"] === "number" ? search["page"] : Number(search["page"]);
    const page = Number.isFinite(pageRaw) && pageRaw > 1 ? Math.trunc(pageRaw) : undefined;
    const project =
      typeof search["project"] === "string" && /^[A-Za-z0-9_-]+$/.test(search["project"])
        ? search["project"]
        : undefined;
    const q =
      typeof search["q"] === "string"
        ? search["q"]
        : typeof search["search"] === "string"
          ? search["search"]
          : undefined;

    return {
      q: q?.trim() ? q.trim().slice(0, 80) : undefined,
      type,
      loader:
        typeof search["loader"] === "string" && search["loader"].trim()
          ? search["loader"].trim().slice(0, 40)
          : undefined,
      version:
        typeof search["version"] === "string" && search["version"].trim()
          ? search["version"].trim().slice(0, 40)
          : undefined,
      sort,
      page,
      project,
    };
  },
  head: () => ({
    meta: [
      { title: "Baixar mods de Minecraft — LOOTARA" },
      {
        name: "description",
        content:
          "Busque mods, modpacks, resource packs, shaders e plugins de Minecraft na API pública do Modrinth e baixe a versão compatível.",
      },
      { property: "og:title", content: "Baixar mods de Minecraft — LOOTARA" },
      {
        property: "og:description",
        content:
          "Catálogo externo do Modrinth integrado à LOOTARA, com filtros por loader e versão do jogo.",
      },
    ],
  }),
  component: ModsPage,
});

function formatCompact(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value || 0);
}

function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

function sideLabel(value: string): string {
  if (value === "required") return "obrigatório";
  if (value === "optional") return "opcional";
  if (value === "unsupported") return "não suportado";
  return value || "—";
}

function ModsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/mods" });
  const callSearch = useServerFn(searchModrinth);
  const callProject = useServerFn(getModrinthProject);
  const callVersions = useServerFn(getModrinthVersions);
  const callFacets = useServerFn(getModrinthFacets);

  const [term, setTerm] = useState(search.q ?? "");
  const projectType = search.type ?? "mod";
  const sort = search.sort ?? (search.q ? "relevance" : "downloads");
  const page = search.page ?? 1;

  useEffect(() => {
    setTerm(search.q ?? "");
  }, [search.q]);

  const facetsQuery = useQuery({
    queryKey: ["modrinth-facets"],
    queryFn: () => callFacets({ data: undefined }),
    retry: false,
    staleTime: 3_600_000,
  });

  const searchQuery = useQuery({
    queryKey: [
      "modrinth-search",
      search.q ?? "",
      projectType,
      search.loader ?? "",
      search.version ?? "",
      sort,
      page,
    ],
    queryFn: () =>
      callSearch({
        data: {
          query: search.q ?? "",
          projectType: projectType as ModrinthProjectType,
          loader: search.loader ?? "",
          gameVersion: search.version ?? "",
          index: sort,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        },
      }),
    retry: false,
    staleTime: 60_000,
  });

  const projectQuery = useQuery({
    queryKey: ["modrinth-project", search.project ?? "", search.loader ?? "", search.version ?? ""],
    queryFn: async () => {
      const slugOrId = search.project!;
      const [project, versions] = await Promise.all([
        callProject({ data: { slugOrId } }),
        callVersions({
          data: {
            slugOrId,
            loader: search.loader ?? "",
            gameVersion: search.version ?? "",
          },
        }),
      ]);
      return { project, versions };
    },
    enabled: Boolean(search.project),
    retry: false,
    staleTime: 300_000,
  });

  const loaders = facetsQuery.data?.loaders?.length ? facetsQuery.data.loaders : FALLBACK_LOADERS;
  const gameVersions = facetsQuery.data?.gameVersions?.length
    ? facetsQuery.data.gameVersions
    : FALLBACK_GAME_VERSIONS;
  const hits = searchQuery.data?.hits ?? [];
  const totalHits = searchQuery.data?.total_hits ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalHits / PAGE_SIZE));
  const hasFilters = Boolean(
    search.q || search.loader || search.version || search.project || page > 1,
  );

  function updateSearch(next: Partial<ModsSearch>) {
    const merged = { ...search, ...next };
    navigate({
      search: {
        ...(merged.q ? { q: merged.q } : {}),
        ...(merged.type ? { type: merged.type } : {}),
        ...(merged.loader ? { loader: merged.loader } : {}),
        ...(merged.version ? { version: merged.version } : {}),
        ...(merged.sort ? { sort: merged.sort } : {}),
        ...(merged.page && merged.page > 1 ? { page: merged.page } : {}),
        ...(merged.project ? { project: merged.project } : {}),
      },
      replace: true,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateSearch({ q: term.trim() || undefined, page: undefined, project: undefined });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader
        eyebrow="API do Modrinth"
        title="Baixar mods de Minecraft"
        description="Catálogo público e externo do Modrinth. Escolha o tipo, loader e versão do jogo; o download vai direto para o CDN oficial do projeto, com licença e autoria preservadas."
        actions={
          <Button asChild variant="outline">
            <a href="https://docs.modrinth.com/api/" target="_blank" rel="noreferrer">
              Documentação da API
              <ExternalLink className="ml-2 size-4" />
            </a>
          </Button>
        }
      />

      <div className="mt-6 space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <form onSubmit={submit} className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Buscar por nome do mod, modpack ou recurso..."
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-24 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
            <Button type="submit" size="sm" className="absolute right-1.5 top-1.5">
              Buscar
            </Button>
          </form>

          <div className="flex flex-wrap items-center justify-center gap-2 lg:justify-start">
            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <SlidersHorizontal className="size-3.5" />
              <select
                value={search.loader ?? ""}
                onChange={(event) =>
                  updateSearch({
                    loader: event.target.value || undefined,
                    page: undefined,
                  })
                }
                className="bg-transparent text-xs text-foreground outline-none"
                aria-label="Loader"
              >
                <option value="">Loader</option>
                {loaders.map((loader) => (
                  <option key={loader} value={loader}>
                    {loader}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <select
                value={search.version ?? ""}
                onChange={(event) =>
                  updateSearch({
                    version: event.target.value || undefined,
                    page: undefined,
                  })
                }
                className="bg-transparent text-xs text-foreground outline-none"
                aria-label="Versão do Minecraft"
              >
                <option value="">Minecraft</option>
                {gameVersions.map((version) => (
                  <option key={version} value={version}>
                    {version}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
              <select
                value={sort}
                onChange={(event) =>
                  updateSearch({ sort: event.target.value as ModrinthSort, page: undefined })
                }
                className="bg-transparent text-xs text-foreground outline-none"
                aria-label="Ordenação"
              >
                {SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setTerm("");
                  navigate({ search: {}, replace: true });
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground transition hover:text-foreground"
              >
                <X className="size-3.5" /> Limpar
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {TYPES.map((type) => (
            <button
              key={type.value}
              type="button"
              onClick={() =>
                updateSearch({
                  type: type.value === "mod" ? undefined : type.value,
                  page: undefined,
                  project: undefined,
                })
              }
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition",
                projectType === type.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {type.label}
            </button>
          ))}
        </div>
      </div>

      {search.project && (
        <section className="mt-8">
          {projectQuery.error && <DbError error={projectQuery.error} />}
          {projectQuery.isLoading && (
            <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
              <Skeleton className="h-8 w-2/3" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}
          {projectQuery.data && (
            <ModrinthDetail
              project={projectQuery.data.project}
              versions={projectQuery.data.versions}
              onClose={() => updateSearch({ project: undefined })}
            />
          )}
        </section>
      )}

      <div className="mt-8">
        {searchQuery.error && <DbError error={searchQuery.error} />}
        {searchQuery.isLoading && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }).map((_, index) => (
              <Skeleton key={index} className="h-72 rounded-2xl" />
            ))}
          </div>
        )}

        {!searchQuery.isLoading && !searchQuery.error && (
          <>
            <p className="mb-4 text-xs text-muted-foreground">
              {new Intl.NumberFormat("pt-BR").format(totalHits)} resultado(s) no Modrinth
              {search.loader ? ` · loader ${search.loader}` : ""}
              {search.version ? ` · Minecraft ${search.version}` : ""}
            </p>

            {hits.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {hits.map((hit) => (
                  <ModrinthCard
                    key={hit.project_id}
                    hit={hit}
                    selected={search.project === hit.slug || search.project === hit.project_id}
                    onOpen={() => updateSearch({ project: hit.slug })}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                title="Nada encontrado com esses filtros"
                description="Troque o loader, limpe a versão do Minecraft ou busque por outro termo. Muitos projetos usam nomes diferentes do arquivo final."
                icon={Blocks}
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setTerm("");
                      navigate({ search: {}, replace: true });
                    }}
                  >
                    Limpar filtros
                  </Button>
                }
              />
            )}

            {totalPages > 1 && (
              <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => updateSearch({ page: page - 1 })}
                >
                  <ChevronLeft className="mr-1 size-4" />
                  Anterior
                </Button>
                <span className="px-2 text-sm text-muted-foreground">
                  Página {page} de {new Intl.NumberFormat("pt-BR").format(totalPages)}
                </span>
                <Button
                  variant="outline"
                  disabled={page >= totalPages}
                  onClick={() => updateSearch({ page: page + 1 })}
                >
                  Próxima
                  <ChevronRight className="ml-1 size-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      <p className="mt-10 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />A LOOTARA não hospeda nem
        altera esses arquivos. Busca, metadados e downloads são fornecidos pela API/CDN do Modrinth
        e permanecem sob a licença de cada autor.
      </p>
    </div>
  );
}

function ModrinthCard({
  hit,
  selected,
  onOpen,
}: {
  hit: ModrinthSearchHit;
  selected: boolean;
  onOpen: () => void;
}) {
  const image = hit.featured_gallery || hit.icon_url;
  return (
    <article
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border bg-card transition hover:-translate-y-1 hover:border-primary/40",
        selected ? "border-primary/70 shadow-[0_0_0_1px_rgba(124,255,78,0.35)]" : "border-border",
      )}
    >
      <button
        type="button"
        onClick={onOpen}
        className="relative block aspect-[16/9] bg-surface text-left"
      >
        {image ? (
          <img src={image} alt={hit.title} loading="lazy" className="size-full object-cover" />
        ) : (
          <div className="grid size-full place-items-center">
            <Blocks className="size-12 text-primary/50" />
          </div>
        )}
        {hit.icon_url && image !== hit.icon_url && (
          <img
            src={hit.icon_url}
            alt=""
            loading="lazy"
            className="absolute bottom-3 left-3 size-10 rounded-lg border border-background/60 bg-background object-cover"
          />
        )}
      </button>

      <div className="flex flex-1 flex-col items-center p-4 text-center">
        <div className="flex flex-col items-center gap-2">
          <button type="button" onClick={onOpen} className="text-center">
            <h3 className="line-clamp-2 text-center font-display text-sm font-semibold leading-snug hover:text-primary">
              {hit.title}
            </h3>
          </button>
          <Badge
            variant="secondary"
            className="shrink-0 border-0 bg-background text-[10px] uppercase"
          >
            {hit.project_type}
          </Badge>
        </div>

        <p className="mt-1 text-center text-[11px] text-muted-foreground">
          por {hit.author || "autor desconhecido"}
        </p>
        <p className="mt-2 line-clamp-3 flex-1 text-center text-xs leading-relaxed text-muted-foreground">
          {hit.description}
        </p>

        <div className="mt-3 flex flex-wrap justify-center gap-1">
          {(hit.display_categories.length ? hit.display_categories : hit.categories)
            .slice(0, 5)
            .map((category) => (
              <Badge key={category} variant="outline" className="text-[10px]">
                {category}
              </Badge>
            ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Download className="size-3.5 text-primary" /> {formatCompact(hit.downloads)}
          </span>
          <span className="inline-flex items-center gap-1">
            <Heart className="size-3.5" /> {formatCompact(hit.follows)}
          </span>
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="size-3.5" /> {formatDate(hit.date_modified)}
          </span>
        </div>

        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Cliente: {sideLabel(hit.client_side)} · Servidor: {sideLabel(hit.server_side)}
          {hit.license ? ` · ${hit.license}` : ""}
        </p>

        <div className="mt-4 flex w-full justify-center gap-2">
          <Button size="sm" className="flex-1" onClick={onOpen}>
            <Download className="mr-1.5 size-4" />
            Ver versões
          </Button>
          <Button asChild size="sm" variant="outline">
            <a
              href={modrinthProjectUrl(hit.project_type, hit.slug)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Abrir ${hit.title} no Modrinth`}
            >
              <ExternalLink className="size-4" />
            </a>
          </Button>
        </div>
      </div>
    </article>
  );
}

function ModrinthDetail({
  project,
  versions,
  onClose,
}: {
  project: ModrinthProject;
  versions: ModrinthVersion[];
  onClose: () => void;
}) {
  const externalUrl = modrinthProjectUrl(project.project_type, project.slug);
  const gallery = [...project.gallery]
    .sort((a, b) => Number(b.featured) - Number(a.featured))
    .slice(0, 4);

  return (
    <div className="overflow-hidden rounded-2xl border border-primary/30 bg-card">
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="relative flex flex-col items-center gap-4 text-center">
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="absolute right-0 top-0"
          >
            <X className="size-5" />
          </Button>
          {project.icon_url ? (
            <img
              src={project.icon_url}
              alt={project.title}
              className="mx-auto size-16 shrink-0 rounded-2xl object-cover"
            />
          ) : (
            <div className="mx-auto grid size-16 shrink-0 place-items-center rounded-2xl bg-surface">
              <Blocks className="size-8 text-primary" />
            </div>
          )}
          <div className="flex w-full min-w-0 flex-col items-center">
            <div className="flex flex-wrap items-center justify-center gap-2 text-center">
              <h2 className="font-display text-2xl font-bold">{project.title}</h2>
              <Badge variant="secondary" className="border-0 bg-background uppercase">
                {project.project_type}
              </Badge>
              {project.status && (
                <Badge variant="outline" className="capitalize">
                  {project.status}
                </Badge>
              )}
            </div>
            <p className="mx-auto mt-1 max-w-3xl text-center text-sm leading-relaxed text-muted-foreground">
              {project.description}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Download className="size-3.5 text-primary" /> {formatCompact(project.downloads)}{" "}
                downloads
              </span>
              <span className="inline-flex items-center gap-1">
                <Heart className="size-3.5" /> {formatCompact(project.followers)} seguidores
              </span>
              <span>Atualizado em {formatDate(project.updated)}</span>
              <span>
                Cliente {sideLabel(project.client_side)} · Servidor {sideLabel(project.server_side)}
              </span>
              {project.license && (
                <span>
                  Licença:{" "}
                  {project.license.url ? (
                    <a
                      className="text-primary hover:underline"
                      href={project.license.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {project.license.name}
                    </a>
                  ) : (
                    project.license.name
                  )}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {[...project.categories, ...project.loaders].slice(0, 12).map((tag) => (
            <Badge key={tag} variant="outline">
              {tag}
            </Badge>
          ))}
        </div>

        {gallery.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {gallery.map((item) => (
              <a
                key={item.url}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="overflow-hidden rounded-xl border border-border"
              >
                <img
                  src={item.url}
                  alt={item.description ?? project.title}
                  loading="lazy"
                  className="aspect-video size-full object-cover"
                />
              </a>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild size="sm">
            <a href={externalUrl} target="_blank" rel="noreferrer">
              Abrir no Modrinth <ExternalLink className="ml-1.5 size-4" />
            </a>
          </Button>
          {project.source_url && (
            <Button asChild size="sm" variant="outline">
              <a href={project.source_url} target="_blank" rel="noreferrer">
                Código-fonte
              </a>
            </Button>
          )}
          {project.wiki_url && (
            <Button asChild size="sm" variant="outline">
              <a href={project.wiki_url} target="_blank" rel="noreferrer">
                Wiki
              </a>
            </Button>
          )}
          {project.issues_url && (
            <Button asChild size="sm" variant="outline">
              <a href={project.issues_url} target="_blank" rel="noreferrer">
                Issues
              </a>
            </Button>
          )}
          {project.discord_url && (
            <Button asChild size="sm" variant="outline">
              <a href={project.discord_url} target="_blank" rel="noreferrer">
                Discord
              </a>
            </Button>
          )}
        </div>

        {project.body && (
          <details className="rounded-xl border border-border bg-surface/50 p-4">
            <summary className="cursor-pointer text-sm font-semibold">Sobre este projeto</summary>
            <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-muted-foreground">
              {project.body}
            </pre>
          </details>
        )}
      </div>

      <div className="border-t border-border p-5 sm:p-6">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold">Versões para download</h3>
            <p className="text-xs text-muted-foreground">
              Filtradas pelo loader e versão do Minecraft selecionados acima.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">{versions.length} versão(ões)</span>
        </div>

        {versions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-surface/40 p-4 text-sm text-muted-foreground">
            Nenhuma versão compatível com os filtros atuais. Limpe o loader ou a versão do Minecraft
            e tente novamente.
          </p>
        ) : (
          <div className="space-y-3">
            {versions.map((version) => (
              <article
                key={version.id}
                className="rounded-xl border border-border bg-surface/40 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="truncate font-display text-sm font-semibold">{version.name}</h4>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {version.version_number} · {formatDate(version.date_published)} ·{" "}
                      {formatCompact(version.downloads)} downloads
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Badge
                        variant="secondary"
                        className="border-0 bg-background text-[10px] uppercase"
                      >
                        {version.version_type}
                      </Badge>
                      {version.loaders.map((loader) => (
                        <Badge key={loader} variant="outline" className="text-[10px]">
                          {loader}
                        </Badge>
                      ))}
                      {version.game_versions.slice(0, 6).map((gameVersion) => (
                        <Badge key={gameVersion} variant="outline" className="text-[10px]">
                          MC {gameVersion}
                        </Badge>
                      ))}
                      {version.game_versions.length > 6 && (
                        <Badge variant="outline" className="text-[10px]">
                          +{version.game_versions.length - 6}
                        </Badge>
                      )}
                    </div>
                    {version.dependencies.length > 0 && (
                      <p className="mt-2 text-[11px] text-muted-foreground">
                        Dependências:{" "}
                        {version.dependencies
                          .map((item) => item.dependency_type)
                          .filter((value, index, all) => all.indexOf(value) === index)
                          .join(", ")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {version.files.map((file) => (
                    <Button
                      key={file.id || file.url}
                      asChild
                      size="sm"
                      variant={file.primary ? "default" : "outline"}
                    >
                      <a href={file.url} download={file.filename} target="_blank" rel="noreferrer">
                        <Download className="mr-1.5 size-4" />
                        {file.filename}
                        <span className="ml-2 opacity-80">{formatBytes(file.size)}</span>
                      </a>
                    </Button>
                  ))}
                </div>
                {version.files[0]?.hashes.sha1 && (
                  <p className="mt-2 break-all text-[10px] text-muted-foreground">
                    SHA-1: {version.files[0].hashes.sha1}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
