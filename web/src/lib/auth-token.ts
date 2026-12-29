/**
 * Mint a short-lived Better Auth JWT for calling the FastAPI API. Components
 * accept this as an injectable function so tests can supply a deterministic
 * token without touching Better Auth's network endpoints.
 *
 * The auth client is imported lazily so importing a component that merely
 * references this default does not require a browser base URL at module load.
 */
export async function mintArcadeToken(): Promise<string> {
  const { authClient } = await import("@/lib/auth-client");
  const result = await authClient.token();
  if (result.error || !result.data?.token) {
    throw new Error(
      result.error?.message ?? "Could not mint a session token. Please sign in again.",
    );
  }
  return result.data.token;
}
