import { createContext, useContext } from "react";

import type { MemberProfile, OrganizationWorkspace } from "@/lib/api/workspace.functions";
import { hasAny, type Permission } from "@/lib/permissions";

export type WorkspaceUser = { id: string; email: string | null };

export type WorkspaceContextValue = {
  user: WorkspaceUser;
  organization: OrganizationWorkspace;
  organizations: OrganizationWorkspace[];
  profile: MemberProfile | null;
  setActiveOrganizationId: (organizationId: string) => void;
  /** UI hint only: the database enforces the same permissions. */
  can: (...permissions: Permission[]) => boolean;
  isLeader: boolean;
};

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace context is not available.");
  return value;
}

export function buildCan(permissions: readonly string[]) {
  return (...required: Permission[]) => hasAny(permissions, ...required);
}
