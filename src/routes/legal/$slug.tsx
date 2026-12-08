import { Link, createFileRoute } from "@tanstack/react-router";
import { FileText, LockKeyhole, ShieldCheck, Undo2 } from "lucide-react";

import { EmptyState, PageHeader } from "@/components/shared/ui-bits";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/legal/$slug")({
  head: ({ params }) => {
    const doc = DOCS[params.slug];
    return {
      meta: [
        { title: doc ? `${doc.title} — LOOTARA` : "Documento legal — LOOTARA" },
        { name: "description", content: doc?.description ?? "Documentos legais da LOOTARA." },
        {
          property: "og:title",
          content: doc ? `${doc.title} — LOOTARA` : "Documento legal — LOOTARA",
        },
        {
          property: "og:description",
          content: doc?.description ?? "Termos, privacidade e reembolsos da LOOTARA.",
        },
      ],
    };
  },
  component: LegalPage,
});

type LegalDoc = {
  title: string;
  description: string;
  icon: typeof FileText;
  sections: { heading: string; paragraphs: string[] }[];
};

const DOCS: Record<string, LegalDoc> = {
  terms: {
    title: "Termos de uso",
    description: "Regras para comprar, vender e usar a LOOTARA.",
    icon: FileText,
    sections: [
      {
        heading: "1. Sobre a LOOTARA",
        paragraphs: [
          "A LOOTARA é um marketplace de conteúdos digitais para gamers. A plataforma aproxima compradores e vendedores independentes, processa pagamentos e entrega produtos digitais de forma automática.",
          "Ao criar uma conta, comprar ou vender, você concorda com estes Termos de Uso e com a Política de Privacidade. Se não concordar, não utilize a plataforma.",
        ],
      },
      {
        heading: "2. Conta e elegibilidade",
        paragraphs: [
          "Você deve ter pelo menos 18 anos ou autorização legal de um responsável para usar a LOOTARA. As informações da conta devem ser verdadeiras, completas e mantidas atualizadas.",
          "Você é responsável por manter a confidencialidade da sua senha e por todas as atividades realizadas na sua conta. Nunca compartilhe códigos de acesso ou dados de pagamento.",
        ],
      },
      {
        heading: "3. Compras e entrega",
        paragraphs: [
          "O preço, a comissão e o total do pedido são calculados no servidor a partir dos produtos publicados. O valor exibido no checkout é o valor efetivamente cobrado.",
          "A entrega é automática após a confirmação do pagamento pelo gateway. Produtos com chaves digitais são liberados na área do pedido e arquivos ficam disponíveis na biblioteca do comprador.",
          "Recargas e serviços que dependem de dados informados pelo comprador podem passar por processamento manual. Nunca solicitamos sua senha do jogo.",
        ],
      },
      {
        heading: "4. Vendedores e comissão",
        paragraphs: [
          "Vendedores podem publicar produtos digitais, acompanhar vendas e solicitar saques do saldo disponível. A LOOTARA cobra uma comissão fixa de 1,99% por venda elegível.",
          "O vendedor é responsável pelo conteúdo, pela licença e pela legalidade dos produtos que publica. É proibido vender conteúdo pirata, malicioso, ilegal ou que viole direitos de terceiros.",
          "A LOOTARA pode suspender lojas, produtos ou contas que violem estes termos, mediante análise e sem prejuízo de outras medidas cabíveis.",
        ],
      },
      {
        heading: "5. Pagamentos e saques",
        paragraphs: [
          "Pagamentos com cartão são processados por provedores especializados. A LOOTARA não armazena os dados completos do seu cartão.",
          "O saldo do vendedor é liberado após a confirmação do pagamento. Saques são solicitados pelo painel e podem passar por revisão antifraude antes do envio.",
        ],
      },
      {
        heading: "6. Condutas proibidas",
        paragraphs: [
          "É proibido fraudar pagamentos, explorar falhas, usar a plataforma para lavagem de dinheiro, assediar outros usuários, publicar conteúdo ofensivo ou tentar contornar as regras de segurança.",
          "O descumprimento pode resultar em suspensão, cancelamento de pedidos, retenção de valores para análise e comunicação às autoridades competentes.",
        ],
      },
      {
        heading: "7. Alterações e contato",
        paragraphs: [
          "A LOOTARA pode atualizar estes termos para refletir mudanças legais, técnicas ou comerciais. A versão vigente estará sempre nesta página.",
          "Dúvidas podem ser enviadas para support@lootara.com.",
        ],
      },
    ],
  },
  privacy: {
    title: "Política de privacidade",
    description: "Como a LOOTARA coleta, usa e protege seus dados.",
    icon: LockKeyhole,
    sections: [
      {
        heading: "1. Dados que coletamos",
        paragraphs: [
          "Coletamos dados de cadastro (nome de usuário, e-mail e nome de exibição), dados de perfil, histórico de pedidos, produtos comprados, downloads e informações técnicas necessárias para segurança e funcionamento da plataforma.",
          "Quando você informa dados de recarga, como ID de jogador e servidor, eles são usados exclusivamente para entregar o produto adquirido.",
        ],
      },
      {
        heading: "2. Pagamentos",
        paragraphs: [
          "Pagamentos são processados por provedores de pagamento especializados. A LOOTARA recebe apenas as informações necessárias para confirmar a transação, como status, valor e identificador do pagamento.",
          "Não armazenamos números completos de cartão nem códigos de segurança.",
        ],
      },
      {
        heading: "3. Como usamos os dados",
        paragraphs: [
          "Usamos seus dados para criar e proteger sua conta, processar pedidos, entregar produtos, calcular comissões, liberar downloads, prevenir fraudes e prestar suporte.",
          "Também podemos usar dados agregados para entender o desempenho do marketplace e melhorar a experiência, sem identificar você individualmente.",
        ],
      },
      {
        heading: "4. Compartilhamento",
        paragraphs: [
          "Compartilhamos dados estritamente necessários com provedores de pagamento, armazenamento, infraestrutura e análise de fraude. Vendedores recebem apenas as informações necessárias para entregar o produto, como dados de recarga quando aplicável.",
          "Não vendemos seus dados pessoais.",
        ],
      },
      {
        heading: "5. Segurança e retenção",
        paragraphs: [
          "Adotamos controles de acesso, políticas de segurança no banco de dados e conexões criptografadas. Ainda assim, nenhum sistema é totalmente imune a incidentes.",
          "Mantemos os dados pelo tempo necessário para cumprir obrigações legais, resolver disputas e prevenir fraudes. Você pode solicitar exclusão quando não houver obrigação legal de retenção.",
        ],
      },
      {
        heading: "6. Seus direitos",
        paragraphs: [
          "Você pode acessar, corrigir ou solicitar a exclusão dos seus dados, além de revogar consentimentos quando aplicável. Para exercer seus direitos, entre em contato pelo e-mail support@lootara.com.",
        ],
      },
    ],
  },
  refund: {
    title: "Política de reembolsos",
    description: "Quando um pedido pode ser reembolsado na LOOTARA.",
    icon: Undo2,
    sections: [
      {
        heading: "1. Produtos digitais",
        paragraphs: [
          "Por serem bens digitais de acesso imediato, produtos entregues corretamente podem não ser elegíveis a reembolso após o download ou a revelação da chave, conforme o direito de arrependimento aplicável.",
          "Ainda assim, analisamos cada solicitação com boa-fé. Se o produto estiver indisponível, corrompido ou diferente do anunciado, você pode abrir uma solicitação.",
        ],
      },
      {
        heading: "2. Quando o reembolso é devido",
        paragraphs: [
          "O reembolso pode ser aprovado quando o pagamento foi confirmado, mas o produto não pôde ser entregue; quando o produto essencial não corresponde à descrição; ou quando houver cobrança duplicada comprovada.",
          "Pedidos cancelados antes da confirmação do pagamento são cancelados sem cobrança.",
        ],
      },
      {
        heading: "3. Como solicitar",
        paragraphs: [
          "Abra uma solicitação pelo painel de pedidos ou envie um e-mail para support@lootara.com com o número do pedido, o motivo e, se possível, capturas de tela. Responderemos em até 5 dias úteis.",
          "Não solicite chargeback diretamente ao emissor do cartão antes de falar com a LOOTARA. O chargeback pode suspender a conta enquanto a disputa é analisada.",
        ],
      },
      {
        heading: "4. Prazos e forma de devolução",
        paragraphs: [
          "Reembolsos aprovados são processados pelo mesmo meio de pagamento, quando possível. O prazo para aparecer na fatura depende do emissor do cartão e pode levar até duas faturas.",
          "A comissão da plataforma é devolvida junto com o valor do pedido reembolsado. O saldo do vendedor é ajustado conforme a política de comissões.",
        ],
      },
    ],
  },
};

const ORDER = ["terms", "privacy", "refund"] as const;

function LegalPage() {
  const { slug } = Route.useParams();
  const doc = DOCS[slug];

  if (!doc) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <EmptyState
          title="Documento não encontrado"
          description="O documento solicitado não existe ou foi movido."
          icon={FileText}
          action={{ label: "Voltar ao início", to: "/" }}
        />
      </div>
    );
  }

  const Icon = doc.icon;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <PageHeader eyebrow="Institucional" title={doc.title} description={doc.description} />

      <div className="mt-8 grid gap-8 lg:grid-cols-[240px_1fr]">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <nav className="rounded-2xl border border-border bg-card p-2">
            {ORDER.map((key) => {
              const item = DOCS[key];
              if (!item) return null;
              return (
                <Link
                  key={key}
                  to="/legal/$slug"
                  params={{ slug: key }}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm transition",
                    key === slug
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <item.icon className="size-4" />
                  {item.title}
                </Link>
              );
            })}
          </nav>
          <div className="mt-3 rounded-2xl border border-primary/20 bg-primary/5 p-4">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <ShieldCheck className="size-3.5" /> Compra protegida
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Pagamento confirmado pelo gateway, entrega automática e suporte para resolver qualquer
              problema.
            </p>
          </div>
        </aside>

        <article className="rounded-2xl border border-border bg-card p-6 sm:p-8">
          <div className="flex items-center gap-2 border-b border-border pb-4 text-xs text-muted-foreground">
            <Icon className="size-4 text-primary" />
            Atualizado em 8 de dezembro de 2026
          </div>
          <div className="mt-6 space-y-7">
            {doc.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="font-display text-lg font-semibold">{section.heading}</h2>
                <div className="mt-2 space-y-3">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph} className="text-sm leading-relaxed text-muted-foreground">
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
          <div className="mt-8 flex flex-wrap gap-2 border-t border-border pt-6">
            <Button asChild variant="outline">
              <Link to="/legal/$slug" params={{ slug: "terms" }}>
                Termos
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/legal/$slug" params={{ slug: "privacy" }}>
                Privacidade
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/legal/$slug" params={{ slug: "refund" }}>
                Reembolsos
              </Link>
            </Button>
          </div>
        </article>
      </div>
    </div>
  );
}
