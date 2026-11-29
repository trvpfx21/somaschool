import { redirect } from "next/navigation";
import { AppProvider } from "@/lib/client/app-data";
import { AppShell } from "@/components/shell/app-shell";
import { getActor } from "@/lib/server/session";

export default async function AuthedLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor();
  if (!actor) redirect("/login");
  // Accounts created with a temporary password must replace it before use.
  if (actor.mustChangePassword) redirect("/change-password");
  return (
    <AppProvider actor={actor}>
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}
