"use client";

const CHANNEL_NAME = "skp-auth-state";

/**
 * Notifies other open tabs of the same browser that auth state changed
 * (login, logout, MFA completion, password change). NEVER sends tokens or PII.
 */
export function broadcastAuthStateChange(event: "login" | "logout" | "mfa" | "password_changed") {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ event, at: Date.now() });
    ch.close();
  } catch {
    // Non-fatal on browsers without BroadcastChannel support.
  }
}

export function subscribeAuthStateChange(onEvent: (event: string) => void): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => {};
  }
  const ch = new BroadcastChannel(CHANNEL_NAME);
  ch.onmessage = (msg) => {
    const ev = (msg?.data as { event?: unknown } | null)?.event;
    if (typeof ev === "string") onEvent(ev);
  };
  return () => ch.close();
}
