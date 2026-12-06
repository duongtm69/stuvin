"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { StudioScope } from "@/lib/studio-scope-contract";

const NO_PERMISSIONS: readonly string[] = Object.freeze([]);
const StudioPermissionsContext =
  createContext<readonly string[]>(NO_PERMISSIONS);
const StudioIdentityContext = createContext<StudioScope | null>(null);

/** Permissions are supplied by DashboardLayout after server-side tenant/session resolution. */
export function StudioPermissionsProvider({
  permissions,
  organizationId,
  viewerUserId,
  children,
}: {
  permissions: readonly string[];
  organizationId: string;
  viewerUserId: string;
  children: ReactNode;
}) {
  const identity = useMemo(() => ({ organizationId, viewerUserId }), [organizationId, viewerUserId]);
  return (
    <StudioIdentityContext.Provider value={identity}>
    <StudioPermissionsContext.Provider value={permissions}>
      {children}
    </StudioPermissionsContext.Provider>
    </StudioIdentityContext.Provider>
  );
}

export function useStudioIdentity(): StudioScope | null {
  return useContext(StudioIdentityContext);
}

export function useStudioPermissions(): readonly string[] {
  return useContext(StudioPermissionsContext);
}
