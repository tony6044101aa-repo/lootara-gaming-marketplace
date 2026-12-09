import { Link, createFileRoute } from "@tanstack/react-router";
import { Loader2, Mail, Send } from "lucide-react";
import { useState, type FormEvent } from "react";

import { AuthShell } from "@/components/layout/auth-shell";
import { Button } from "@/components/ui/button";
import { friendlyErrorMessage } from "@/lib/errors";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Recuperar senha — LOOTARA" },
      { name: "description", content: "Redefina a senha da sua conta LOOTARA com segurança." },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/update-password`,
      });
      if (resetError) throw new Error(resetError.message);
      setSent(true);
    } catch (resetError) {
      setError(friendlyErrorMessage(resetError, "Não foi possível enviar o e-mail."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Recuperar acesso"
      subtitle="Informe o e-mail da sua conta e enviaremos um link seguro para criar uma nova senha."
      footer={
        <>
          Lembrou a senha?{" "}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Voltar ao login
          </Link>
        </>
      }
    >
      {sent ? (
        <div className="rounded-2xl border border-primary/30 bg-primary/5 p-5 text-center">
          <Send className="mx-auto size-9 text-primary" />
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            Se existir uma conta com <strong className="text-foreground">{email}</strong>, o link de
            recuperação chegará em instantes. Confira também a pasta de spam.
          </p>
          <Button asChild variant="outline" className="mt-5 w-full">
            <Link to="/login">Voltar ao login</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
              E-mail da conta
            </span>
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
          {error && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="h-11 w-full" disabled={submitting}>
            {submitting && <Loader2 className="size-4 animate-spin" />}
            {submitting ? "Enviando..." : "Enviar link de recuperação"}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
