export type DevicePlatform = 'ios' | 'android' | 'unknown';

/**
 * Identity of this handset inside the organisation.
 *
 * The private key never leaves the platform keystore (Secure Enclave / Android
 * Keystore); the app only ever holds the public half and a fingerprint the
 * native module computed over it. Nexus Node authorises a device by that key,
 * so a stolen bearer token alone cannot impersonate the phone.
 */
export type DeviceIdentity = {
  deviceId: string;
  label: string;
  platform: DevicePlatform;
  /** Base64 SPKI public key from the platform keystore. */
  publicKey: string;
  /** Hex SHA-256 of the SPKI, computed natively. */
  keyFingerprint: string;
  createdAt: number;
  /** Set once the control plane has accepted the device. */
  registeredAt: number | null;
  /** Server-issued status; a revoked device must re-register. */
  status: DeviceStatus;
};

export type DeviceStatus = 'unregistered' | 'pending' | 'active' | 'revoked';

export type DeviceKeyMaterial = {
  publicKey: string;
  keyFingerprint: string;
};

export function createDeviceIdentity(input: {
  deviceId: string;
  label: string;
  platform: DevicePlatform;
  key: DeviceKeyMaterial;
  now: number;
}): DeviceIdentity {
  return {
    deviceId: input.deviceId,
    label: input.label,
    platform: input.platform,
    publicKey: input.key.publicKey,
    keyFingerprint: input.key.keyFingerprint,
    createdAt: input.now,
    registeredAt: null,
    status: 'unregistered',
  };
}

/** Groups the fingerprint into readable quads for the "is this your phone?" check. */
export function formatFingerprint(fingerprint: string, groups = 8): string {
  const cleaned = fingerprint.replace(/[^0-9a-f]/giu, '').toUpperCase();
  const quads = cleaned.match(/.{1,4}/gu) ?? [];
  return quads.slice(0, groups).join(' ');
}

export function isUsableDevice(device: DeviceIdentity | null): device is DeviceIdentity {
  return device !== null && device.status === 'active' && device.registeredAt !== null;
}

export function describeDeviceStatus(device: DeviceIdentity | null): string {
  if (!device) return 'No device identity on this phone yet.';
  switch (device.status) {
    case 'active':
      return `Registered as ${device.label}.`;
    case 'pending':
      return 'Waiting for an administrator to approve this device.';
    case 'revoked':
      return 'This device was revoked. Register again to continue.';
    case 'unregistered':
      return 'Identity created locally but not registered yet.';
  }
}
