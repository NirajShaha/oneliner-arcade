"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Gamepad2, KeyRound, Loader2, LogOut, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { authClient } from "@/lib/auth-client";

interface AccountUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  emailVerified: boolean;
  createdAt: string;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split(".")[1];
    const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), "=");
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export function AccountView({ user }: { user: AccountUser }) {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [loadingToken, setLoadingToken] = useState(false);
  const [copied, setCopied] = useState(false);
  const [checkingApi, setCheckingApi] = useState(false);
  const [apiResult, setApiResult] = useState<string | null>(null);
  const payload = token ? decodeJwtPayload(token) : null;

  async function checkFastApi() {
    if (!token) return;
    setCheckingApi(true);
    setApiResult(null);
    try {
      const response = await fetch("/api/arcade/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const text = await response.text();
      if (!response.ok) {
        setApiResult(`FastAPI returned HTTP ${response.status}: ${text.slice(0, 200)}`);
        return;
      }
      setApiResult(`FastAPI /api/me ✓ ${text}`);
      toast.success("FastAPI accepted the Better Auth JWT");
    } catch (err) {
      setApiResult(err instanceof Error ? err.message : "Could not reach FastAPI.");
    } finally {
      setCheckingApi(false);
    }
  }

  async function mintToken() {
    setLoadingToken(true);
    setTokenError(null);
    try {
      const result = await authClient.token();
      if (result.error || !result.data?.token) {
        setTokenError(result.error?.message ?? "Could not mint a JWT.");
        return;
      }
      setToken(result.data.token);
    } finally {
      setLoadingToken(false);
    }
  }

  async function copyToken() {
    if (!token) return;
    await navigator.clipboard.writeText(token);
    setCopied(true);
    toast.success("JWT copied");
    window.setTimeout(() => setCopied(false), 1600);
  }

  async function signOut() {
    await authClient.signOut();
    toast.success("Signed out");
    router.push("/");
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-primary">
            Account · Better Auth
          </p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight">
            Hey, {user.name.split(" ")[0]}.
          </h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Your session cookie is managed by Better Auth. Generate games with your own AI
            key, manage AI connections and check usage progress in the play studio.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild>
            <Link href="/play">
              <Gamepad2 className="size-4" /> Open play studio
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/dashboard">Dashboard</Link>
          </Button>
          <Button variant="outline" onClick={() => void signOut()}>
            <LogOut className="size-4" /> Sign out
          </Button>
        </div>
      </div>

      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" /> Session
            </CardTitle>
            <CardDescription>Signed in with an email/password account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <span className="text-muted-foreground">Name</span>
              <span className="font-medium">{user.name}</span>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <span className="text-muted-foreground">Email</span>
              <span className="font-mono text-xs">{user.email}</span>
            </div>
            <div className="flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <span className="text-muted-foreground">User ID</span>
              <span className="max-w-[220px] truncate font-mono text-xs">{user.id}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">Email verified</span>
              <Badge variant={user.emailVerified ? "default" : "secondary"}>
                {user.emailVerified ? "verified" : "not verified"}
              </Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <KeyRound className="size-4 text-primary" /> API JWT (for FastAPI)
            </CardTitle>
            <CardDescription>
              Minted by Better Auth&apos;s JWT plugin. FastAPI verifies it against{" "}
              <Link
                className="text-primary underline underline-offset-2"
                href="/api/auth/jwks"
                target="_blank"
              >
                /api/auth/jwks
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {!token ? (
              <Button onClick={() => void mintToken()} disabled={loadingToken}>
                {loadingToken ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <KeyRound className="size-4" />
                )}
                {loadingToken ? "Minting…" : "Mint short-lived JWT"}
              </Button>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => void copyToken()}>
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    {copied ? "Copied" : "Copy token"}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setToken(null)}>
                    Clear
                  </Button>
                </div>
                <pre
                  tabIndex={0}
                  className="max-h-28 overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-muted-foreground"
                >
                  {token}
                </pre>
                {payload ? (
                  <dl className="grid grid-cols-[70px_1fr] gap-x-2 gap-y-1 font-mono text-[11px] text-muted-foreground">
                    <dt className="text-primary">sub</dt>
                    <dd className="truncate">{String(payload.sub ?? "—")}</dd>
                    <dt className="text-primary">iss</dt>
                    <dd className="truncate">{String(payload.iss ?? "—")}</dd>
                    <dt className="text-primary">aud</dt>
                    <dd className="truncate">{String(payload.aud ?? "—")}</dd>
                    <dt className="text-primary">exp</dt>
                    <dd>{String(payload.exp ?? "—")}</dd>
                  </dl>
                ) : null}
                <div className="border-t border-border/60 pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void checkFastApi()}
                    disabled={checkingApi}
                  >
                    {checkingApi ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="size-3.5" />
                    )}
                    {checkingApi ? "Calling FastAPI…" : "Verify with FastAPI /api/me"}
                  </Button>
                  {apiResult ? (
                    <pre
                      tabIndex={0}
                      className="mt-2 max-h-24 overflow-auto rounded-lg border border-border bg-muted/50 p-2.5 font-mono text-[11px] whitespace-pre-wrap break-all text-muted-foreground"
                    >
                      {apiResult}
                    </pre>
                  ) : null}
                </div>
              </>
            )}
            {tokenError ? (
              <p role="alert" className="text-sm text-destructive">
                {tokenError}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
