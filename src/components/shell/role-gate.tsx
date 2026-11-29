"use client";

import type { ReactNode } from "react";
import { useApp } from "@/lib/client/app-data";
import { ROLE_LABELS } from "@/lib/domain/permissions";
import type { Role } from "@/lib/domain/types";
import { EmptyState } from "@/components/shell/page-header";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Presentation-level guard for a screen that belongs to particular roles. The
 * server has already sent only the data the actor may see; this keeps a page
 * bookmarked by the wrong role from rendering an empty, confusing shell.
 */
export function RoleGate({
  roles,
  title = "You do not have access to this page",
  children,
}: {
  roles: Role[];
  title?: string;
  children: ReactNode;
}) {
  const { actor, loading } = useApp();
  if (loading) return <Skeleton className="h-64" />;
  if (!roles.includes(actor.role)) {
    return (
      <EmptyState
        title={title}
        hint={`This screen is available to ${roles.map((role) => ROLE_LABELS[role]).join(", ")}. You are signed in as ${ROLE_LABELS[actor.role]}.`}
      />
    );
  }
  return <>{children}</>;
}
