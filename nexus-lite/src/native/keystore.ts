import type {DeviceKeyMaterial} from '../core/identity/device-identity.ts';
import {nativeKeystore} from './modules.ts';
import type {EngineInfo, Keystore} from './types.ts';

/** Hardware-backed key: Secure Enclave on iOS, StrongBox/TEE on Android. */
export class NativeKeystore implements Keystore {
  readonly info: EngineInfo = {kind: 'native', implementation: 'platform keystore', ready: true};

  constructor(private readonly module = nativeKeystore!) {}

  async ensureDeviceKey(alias: string): Promise<DeviceKeyMaterial> {
    return this.module.ensureDeviceKey(alias);
  }

  async sign(alias: string, payload: string): Promise<string> {
    return this.module.sign(alias, payload);
  }
}

/**
 * Development keystore. It derives a stable, obviously-fake key from the alias
 * so onboarding can be walked end to end without native code - it provides no
 * security whatsoever, and `info.kind` tells the UI to label it as such.
 */
export class MockKeystore implements Keystore {
  readonly info: EngineInfo = {kind: 'mock', implementation: 'in-memory (insecure)', ready: true};

  async ensureDeviceKey(alias: string): Promise<DeviceKeyMaterial> {
    const digest = fnv1a64(alias);
    return {
      publicKey: `mock:${digest}`,
      keyFingerprint: `${digest}${fnv1a64(`${alias}:fingerprint`)}`,
    };
  }

  async sign(alias: string, payload: string): Promise<string> {
    return `mock:${fnv1a64(`${alias}:${payload}`)}`;
  }
}

/** Non-cryptographic; only ever used to make the mock key stable across restarts. */
function fnv1a64(input: string): string {
  let high = 0xcbf2;
  let low = 0x9ce4;
  for (let i = 0; i < input.length; i++) {
    low ^= input.charCodeAt(i) & 0xffff;
    high = (high * 31 + low) >>> 0;
    low = (low * 131 + i) >>> 0;
  }
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`;
}

export function createKeystore(): Keystore {
  return nativeKeystore ? new NativeKeystore() : new MockKeystore();
}
