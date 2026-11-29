"use client";

import { RoleGate } from "@/components/shell/role-gate";
import { StudentPortal } from "@/components/portal/student-portal";

export default function PortalPage() {
  return (
    <RoleGate roles={["student"]} title="The student portal is for students">
      <StudentPortal />
    </RoleGate>
  );
}
