"use client";

import { createContext, useContext, type ReactNode } from "react";

export interface PublicCapabilities {
  readonly informationalPreview: boolean;
}

const DEFAULT_CAPABILITIES: PublicCapabilities = Object.freeze({
  informationalPreview: false,
});

const PublicCapabilitiesContext = createContext<PublicCapabilities>(DEFAULT_CAPABILITIES);

/**
 * Carries server-computed read-only preview capability to public client components.
 * Zero client env overrides, zero hydration flash.
 */
export function PublicCapabilitiesProvider({
  informationalPreview,
  children,
}: {
  informationalPreview: boolean;
  children: ReactNode;
}) {
  return (
    <PublicCapabilitiesContext.Provider value={{ informationalPreview }}>
      {children}
    </PublicCapabilitiesContext.Provider>
  );
}

export function usePublicCapabilities(): PublicCapabilities {
  return useContext(PublicCapabilitiesContext);
}
