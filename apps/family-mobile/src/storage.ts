import * as SecureStore from "expo-secure-store";
import type { KeyValueStore } from "@skp/mobile-core";

/**
 * Hardware-backed Keychain / Keystore storage adapter (P8-B).
 * Stores ONLY minimal session secrets and short-lived attendance drafts.
 * Never logs values; fails gracefully to null on unavailable storage.
 */
export const secureStoreAdapter: KeyValueStore = {
  async getItem(key: string): Promise<string | null> {
    try {
      return await SecureStore.getItemAsync(key, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    } catch {
      return null;
    }
  },
  async setItem(key: string, value: string): Promise<void> {
    await SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  },
  async deleteItem(key: string): Promise<void> {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      /* ignore missing key */
    }
  },
};
