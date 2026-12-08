# Deploy no Render + banco + Stripe

Este guia deixa a LOOTARA funcional em produção. O código já está pronto; faltam
credenciais e a aplicação do schema.

---

## 1. Aplicar o schema no Supabase

Projeto: `tjbfakibcrpcuifoetjc`
Arquivo: `supabase/migrations/20261208170000_lootara_core.sql`

### Opção A — SQL Editor (mais simples)

1. Abra <https://supabase.com/dashboard/project/tjbfakibcrpcuifoetjc/sql/new>.
2. Cole o conteúdo inteiro do arquivo de migration.
3. Clique em **Run**. O arquivo já abre e fecha uma transação.
4. Confirme que não houve erro.

### Opção B — script (requer Personal Access Token)

1. Crie um token em <https://supabase.com/dashboard/account/tokens>.
2. No `.env` local:

```bash
SUPABASE_ACCESS_TOKEN="sbp_..."
SUPABASE_PROJECT_ID="tjbfakibcrpcuifoetjc"
SUPABASE_URL="https://<host-do-projeto>"
SUPABASE_PUBLISHABLE_KEY="sb_publishable_..."
```

3. Rode:

```bash
npm run db:apply
```

O script aplica a migration e verifica o PostgREST. Se a API recusar o arquivo
inteiro, use a Opção A.

### Criar o primeiro admin

A migration **não** cria administrador automaticamente. Depois de criar sua
conta no site, rode uma das opções:

```bash
# Requer SUPABASE_SERVICE_ROLE_KEY no .env
npm run db:admin -- seu-email@exemplo.com
```

ou no SQL Editor:

```sql
insert into public.user_roles (user_id, role)
select id, 'admin' from public.users where lower(email) = 'seu-email@exemplo.com'
on conflict (user_id, role) do nothing;
```

Saia e entre novamente para o navegador recarregar os papéis.

---

## 2. Configurar o Stripe

1. Crie/ative a conta em <https://dashboard.stripe.com>.
2. Copie a **Secret key** (comece com `sk_test_...` para testar).
3. Defina no `.env` local e no Render:

```bash
STRIPE_SECRET_KEY="sk_test_..."
APP_URL="https://SEU-SERVICO.onrender.com"
```

4. Crie o webhook:

```bash
npm run stripe:webhook
```

O script cria `APP_URL/api/stripe/webhook` com os eventos:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`

Ele imprime o `STRIPE_WEBHOOK_SECRET=whsec_...`. Salve essa variável no Render
e no `.env` e faça um novo deploy.

Se preferir o dashboard da Stripe: **Developers → Webhooks → Add endpoint**,
URL `https://SEU-SERVICO.onrender.com/api/stripe/webhook`, mesmos eventos, e
copie o signing secret.

> Para pagamentos reais, ative a conta Stripe e troque as chaves de teste pelas
> de produção (`sk_live_...`). A moeda do checkout é BRL; a conta precisa
> aceitar BRL.

---

## 3. Deploy no Render

O arquivo `render.yaml` já define o serviço, o build e as variáveis.

1. Suba o projeto para o GitHub (branch `main`).
2. No Render: **New → Blueprint** e selecione o repositório.
3. Preencha as variáveis marcadas como `sync: false`:

| Variável                        | Onde encontrar                                              |
| ------------------------------- | ----------------------------------------------------------- |
| `APP_URL`                       | URL pública do Render (ex.: `https://lootara.onrender.com`) |
| `SUPABASE_URL`                  | Supabase → Project Settings → API                           |
| `SUPABASE_PUBLISHABLE_KEY`      | idem (chave publicável)                                     |
| `VITE_SUPABASE_URL`             | mesmo valor de `SUPABASE_URL`                               |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | mesmo valor da publicável                                   |
| `SUPABASE_SERVICE_ROLE_KEY`     | Supabase → API → `service_role` (segredo)                   |
| `STRIPE_SECRET_KEY`             | Stripe → Developers → API keys                              |
| `STRIPE_WEBHOOK_SECRET`         | saída do `npm run stripe:webhook`                           |

4. **Create Web Service**. O build roda:

```bash
NODE_OPTIONS=--max-old-space-size=4096 npm ci --include=dev --legacy-peer-deps
NODE_OPTIONS=--max-old-space-size=4096 npm run build
```

5. O start é `npm start` → `node .output/server/index.mjs` (Nitro `node-server`,
   definido em `vite.config.ts` e em `NITRO_PRESET`).

### Observações do Render

- O plano **free** hiberna após inatividade. Webhooks da Stripe podem falhar
  enquanto o serviço dorme. Para produção, use um plano sempre ativo.
- O Render fornece `PORT` automaticamente; o Nitro escuta nessa porta.
- `VITE_*` são inlined no bundle do navegador: precisam existir **no build**,
  não apenas no runtime.
- Nunca coloque `SUPABASE_SERVICE_ROLE_KEY` ou `STRIPE_SECRET_KEY` em variáveis
  `VITE_*`.

---

## 4. Configurar autenticação no Supabase

Em **Authentication → URL Configuration**:

- **Site URL**: `https://SEU-SERVICO.onrender.com`
- **Redirect URLs**: `https://SEU-SERVICO.onrender.com/**`
- Para testes locais, adicione também `http://localhost:8080/**`.

Em **Authentication → Providers → Email**, decida se a confirmação de e-mail
fica ativa. Para produção, configure SMTP próprio em **Authentication → SMTP**
para evitar limites e spam.

---

## 5. Checklist pós-deploy

Com as variáveis no ambiente:

```bash
npm run check:env
```

Depois, no site:

1. Criar conta e confirmar e-mail (se ativado).
2. Promover a conta a admin (`npm run db:admin -- email`).
3. Abrir `/seller`, criar a loja e publicar um produto com arquivo ou chave.
4. Comprar com o cartão de teste `4242 4242 4242 4242` (qualquer validade futura
   e CVC).
5. Confirmar que o pedido ficou `delivered` e que a chave/download apareceu.
6. Conferir a comissão de **1,99%** no painel do vendedor e no admin.
7. Solicitar um saque em `/dashboard/withdrawals` e aprovar em `/admin`.

---

## 6. Saques

O fluxo de saldo, solicitação, aprovação e rejeição é automático no banco, mas
**a transferência do dinheiro é manual**: ao aprovar, o sistema registra o saque
e atualiza os saldos. Para pagamento automático, seria necessário integrar
Stripe Connect ou outro provedor de payout.

---

## 7. Problemas comuns

| Sintoma                                        | Causa                           | Solução                                    |
| ---------------------------------------------- | ------------------------------- | ------------------------------------------ |
| `PGRST205` / tabelas não encontradas           | migration não aplicada          | rode a seção 1                             |
| `/admin` redireciona ou nega acesso            | conta sem papel `admin`         | `npm run db:admin`                         |
| Checkout mostra “Stripe ainda não configurado” | `STRIPE_SECRET_KEY` ausente     | configure e redeploy                       |
| Webhook responde 503                           | `STRIPE_WEBHOOK_SECRET` ausente | configure e redeploy                       |
| Pagamento aprovado sem liberar produto         | webhook não chegou              | confira URL/eventos no dashboard da Stripe |
| Build do Render sem memória                    | build pesado                    | mantenha `NODE_OPTIONS` do `render.yaml`   |
| Serviço hibernou e perdeu webhook              | plano free                      | use plano sempre ativo                     |
