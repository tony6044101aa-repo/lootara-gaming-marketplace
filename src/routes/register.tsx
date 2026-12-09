import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AtSign, CheckCircle2, Eye, EyeOff, Loader2, Lock, Mail, User } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AuthShell } from "@/components/layout/auth-shell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { friendlyErrorMessage } from "@/lib/errors";

export const Route = createFileRoute("/register")({
  head: () => ({
    meta: [
      { title: "Criar conta — LOOTARA" },
      {
        name: "description",
        content:
          "Crie sua conta gratuita na LOOTARA e comece a comprar, baixar e vender conteúdos digitais.",
      },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const navigate = useNavigate();
  const { signUp } = useAuth();
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const cleanUsername = username.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,24}$/.test(cleanUsername)) {
      setError(
        "O usuário deve ter de 3 a 24 caracteres e usar apenas letras, números, ponto, hífen ou sublinhado.",
      );
      return;
    }
    if (password.length < 8) {
      setError("A senha precisa ter pelo menos 8 caracteres.");
      return;
    }
    if (password !== confirm) {
      setError("As senhas não coincidem.");
      return;
    }
    if (!accepted) {
      setError("Aceite os Termos de Uso e a Política de Privacidade para continuar.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await signUp({
        email: email.trim(),
        password,
        username: cleanUsername,
        ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
      });
      if (result.needsConfirmation) {
        setNeedsConfirmation(true);
      } else {
        toast.success("Conta criada! Bem-vindo à LOOTARA.");
        navigate({ to: "/dashboard", replace: true });
      }
    } catch (signUpError) {
      const raw =
        signUpError instanceof Error ? signUpError.message : "Não foi possível criar a conta.";
      if (raw.toLowerCase().includes("already registered")) {
        setError("Este e-mail já está cadastrado. Tente entrar na sua conta.");
      } else {
        setError(friendlyErrorMessage(signUpError, "Não foi possível criar a conta."));
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (needsConfirmation) {
    return (
      <AuthShell
        title="Confirme seu e-mail"
        subtitle="Sua conta foi criada. Falta apenas confirmar o endereço de e-mail."
      >
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 text-center">
          <CheckCircle2 className="mx-auto size-10 text-primary" />
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Enviamos um link de confirmação para{" "}
            <strong className="text-foreground">{email}</strong>. Abra o e-mail e clique no link
            para ativar sua conta. Depois disso, volte e entre normalmente.
          </p>
          <Button asChild className="mt-5 w-full">
            <Link to="/login">Ir para o login</Link>
          </Button>
          <p className="mt-3 text-[11px] text-muted-foreground">
            Não recebeu? Confira a caixa de spam e tente novamente em alguns minutos.
          </p>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Criar sua conta"
      subtitle="É grátis. Compre, baixe e, se quiser, abra sua loja na LOOTARA."
      footer={
        <>
          Já tem conta?{" "}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Usuário</span>
            <div className="relative">
              <AtSign className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                required
                autoComplete="username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                placeholder="player123"
                className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Nome de exibição
            </span>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                autoComplete="name"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                placeholder="Seu nome gamer"
                className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </label>
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-muted-foreground">E-mail</span>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="voce@email.com"
              className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
            />
          </div>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Senha</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Mínimo 8 caracteres"
                className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-10 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Confirmar senha
            </span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={8}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="Repita a senha"
                className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </label>
        </div>

        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(event) => setAccepted(event.target.checked)}
            className="mt-0.5 size-4 rounded border-border accent-[var(--primary)]"
          />
          <span>
            Li e aceito os{" "}
            <Link
              to="/legal/$slug"
              params={{ slug: "terms" }}
              className="text-primary hover:underline"
            >
              Termos de Uso
            </Link>{" "}
            e a{" "}
            <Link
              to="/legal/$slug"
              params={{ slug: "privacy" }}
              className="text-primary hover:underline"
            >
              Política de Privacidade
            </Link>
            .
          </span>
        </label>

        {error && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" className="h-11 w-full" disabled={submitting}>
          {submitting && <Loader2 className="size-4 animate-spin" />}
          {submitting ? "Criando conta..." : "Criar conta grátis"}
        </Button>
      </form>
    </AuthShell>
  );
}
