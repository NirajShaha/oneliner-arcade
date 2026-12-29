import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { AccountView } from "@/components/account-view";
import { auth } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Your account",
};

export default async function AccountPage() {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  return (
    <AccountView
      user={{
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        image: session.user.image ?? null,
        emailVerified: session.user.emailVerified,
        createdAt: session.user.createdAt.toISOString(),
      }}
    />
  );
}
