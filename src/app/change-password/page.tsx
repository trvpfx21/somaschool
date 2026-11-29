import { redirect } from "next/navigation";
import { getActor } from "@/lib/server/session";
import { ChangePasswordForm } from "@/components/shell/change-password";
import { PageHeader } from "@/components/shell/page-header";

export default async function ChangePasswordPage() {
  const actor = await getActor();
  if (!actor) redirect("/login");
  return (
    <div className="mx-auto grid max-w-lg gap-4">
      <PageHeader
        title="Change your password"
        description={
          actor.mustChangePassword
            ? "Your account was created with a temporary password. Set a new one to continue."
            : "Set a new password for your account."
        }
      />
      <ChangePasswordForm forced={Boolean(actor.mustChangePassword)} />
    </div>
  );
}
