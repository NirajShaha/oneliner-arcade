"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, UserRound } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { authClient } from "@/lib/auth-client";

interface ProviderAvailability {
  github: boolean;
  google: boolean;
}

interface AuthFormProps {
  mode: "login" | "register";
  providers: ProviderAvailability;
  nextPath?: string;
}

function friendlyError(message: string): string {
  const normalized = message.toLowerCase();
  if (normalized.includes("already exists") || normalized.includes("user already")) {
    return "An account with this email already exists. Try signing in instead.";
  }
  if (normalized.includes("invalid email or password")) {
    return "Email or password is incorrect.";
  }
  if (normalized.includes("password") && normalized.includes("8")) {
    return "Password must be between 8 and 128 characters.";
  }
  if (normalized.includes("fetch") || normalized.includes("network")) {
    return "Could not reach the auth server. Is the web app running?";
  }
  return message;
}

export function AuthForm({ mode, providers, nextPath = "/account" }: AuthFormProps) {
  const router = useRouter();
  const isRegister = mode === "register";
  const target = nextPath || "/account";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<"email" | "github" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const anySocial = providers.github || providers.google;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    if (isRegister && trimmedName.length < 2) {
      setError("Please enter your name (at least 2 characters).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8 || password.length > 128) {
      setError("Password must be between 8 and 128 characters.");
      return;
    }

    setBusy("email");
    try {
      const result = isRegister
        ? await authClient.signUp.email({
            name: trimmedName,
            email: trimmedEmail,
            password,
            callbackURL: target,
          })
        : await authClient.signIn.email({
            email: trimmedEmail,
            password,
            callbackURL: target,
          });

      if (result.error) {
        setError(friendlyError(result.error.message ?? "Authentication failed."));
        return;
      }
      toast.success(isRegister ? "Account created — welcome!" : "Welcome back!");
      router.push(target);
      router.refresh();
    } catch (err) {
      setError(friendlyError(err instanceof Error ? err.message : "Authentication failed."));
    } finally {
      setBusy(null);
    }
  }

  async function handleSocial(provider: "github" | "google") {
    setError(null);
    setBusy(provider);
    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: target,
      });
      if (result?.error) {
        setError(friendlyError(result.error.message ?? `${provider} sign-in failed.`));
        setBusy(null);
      }
    } catch (err) {
      setError(friendlyError(err instanceof Error ? err.message : `${provider} sign-in failed.`));
      setBusy(null);
    }
  }

  return (
    <div className="w-full max-w-md">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-[8px_8px_0_rgba(212,255,63,0.14)] sm:p-8">
        <div className="mb-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-primary">
            {isRegister ? "New player" : "Welcome back"}
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">
            {isRegister ? "Create your account" : "Sign in to the arcade"}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {isRegister
              ? "Save games, publish to the daily drop and connect your own AI key."
              : "Pick up where you left off and jump back into the arcade."}
          </p>
        </div>

        {anySocial ? (
          <>
            <div className="grid gap-2">
              {providers.github ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-11 w-full justify-center gap-2"
                  disabled={busy !== null}
                  onClick={() => void handleSocial("github")}
                >
                  {busy === "github" ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <GithubMark />
                  )}
                  Continue with GitHub
                </Button>
              ) : null}
              {providers.google ? (
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="h-11 w-full justify-center gap-2"
                  disabled={busy !== null}
                  onClick={() => void handleSocial("google")}
                >
                  {busy === "google" ? <Loader2 className="size-4 animate-spin" /> : <GoogleMark />}
                  Continue with Google
                </Button>
              ) : null}
            </div>
            <div className="my-5 flex items-center gap-3">
              <Separator className="flex-1" />
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                or with email
              </span>
              <Separator className="flex-1" />
            </div>
          </>
        ) : (
          <div className="mb-5 rounded-lg border border-dashed border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            GitHub and Google login are configured on the server with env keys. Email works right
            away.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          {isRegister ? (
            <div className="space-y-2">
              <Label htmlFor="auth-name">Name</Label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="auth-name"
                  name="name"
                  autoComplete="name"
                  placeholder="Ada Lovelace"
                  className="h-11 pl-9"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  disabled={busy !== null}
                />
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="auth-email">Email</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className="h-11 pl-9"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={busy !== null}
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="auth-password">Password</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="auth-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegister ? "new-password" : "current-password"}
                placeholder={isRegister ? "At least 8 characters" : "Your password"}
                className="h-11 px-9"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={busy !== null}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground transition hover:text-foreground"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {isRegister ? (
              <p className="text-xs text-muted-foreground">8–128 characters. Passwords are hashed by Better Auth.</p>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}

          <Button type="submit" size="lg" className="h-11 w-full justify-center" disabled={busy !== null}>
            {busy === "email" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <>
                {isRegister ? "Create account" : "Sign in"}
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          {isRegister ? (
            <>
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-medium text-primary underline underline-offset-4"
              >
                Sign in
              </Link>
            </>
          ) : (
            <>
              New to the arcade?{" "}
              <Link
                href="/register"
                className="font-medium text-primary underline underline-offset-4"
              >
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}

function GithubMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 fill-current">
      <path d="M12 .5C5.73.5.5 5.74.5 12.03c0 5.1 3.29 9.42 7.86 10.95.58.11.79-.25.79-.56v-1.95c-3.2.7-3.87-1.55-3.87-1.55-.53-1.34-1.29-1.7-1.29-1.7-1.05-.73.08-.72.08-.72 1.16.08 1.78 1.2 1.78 1.2 1.04 1.78 2.72 1.27 3.38.97.1-.76.4-1.27.73-1.56-2.55-.29-5.24-1.28-5.24-5.7 0-1.26.44-2.29 1.18-3.1-.12-.29-.51-1.47.11-3.06 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.79 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.24 2.77.12 3.06.74.81 1.18 1.84 1.18 3.1 0 4.43-2.7 5.4-5.26 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.2.68.8.56A11.53 11.53 0 0 0 23.5 12.03C23.5 5.74 18.27.5 12 .5Z" />
    </svg>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.12-1.43.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.46 1.18 4.94l3.66-2.84Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.37c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.3 9.14 5.37 12 5.37Z"
      />
    </svg>
  );
}
