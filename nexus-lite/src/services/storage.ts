import AsyncStorage from '@react-native-async-storage/async-storage';

const namespace = 'nexus-lite';

export const storageKeys = {
  session: `${namespace}:session`,
  settings: `${namespace}:settings`,
  speakerProfiles: `${namespace}:speaker-profiles`,
  outbox: `${namespace}:outbox`,
  chat: `${namespace}:chat`,
} as const;

/**
 * JSON-shaped persistence.
 *
 * Tokens and the node credential live here, which is acceptable only because
 * the private key backing the device identity stays in the platform keystore -
 * a copied storage file cannot authenticate as this device on its own.
 */
export async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    // Corrupt state must not brick the app; onboarding will simply restart.
    return fallback;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function removeKeys(...keys: string[]): Promise<void> {
  await AsyncStorage.removeMany(keys);
}
