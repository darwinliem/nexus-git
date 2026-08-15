import {useState} from 'react';
import {Platform, Text, TextInput, View} from 'react-native';
import {describeDeviceStatus, formatFingerprint} from '../../../core/identity/device-identity.ts';
import {getEngines} from '../../../native/index.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {Button, Card, ErrorNote, Muted, SectionTitle} from '../../components/primitives.tsx';
import {colors, theme} from '../../theme.ts';

function defaultLabel(): string {
  return Platform.select({ios: 'iPhone', android: 'Android phone', default: 'Nexus Lite device'})!;
}

/** Step 3: create or re-register this handset's keystore-backed identity. */
export function DeviceScreen() {
  const {device, registerDevice, organization, busy, error} = useSessionStore();
  const [label, setLabel] = useState(device?.label ?? defaultLabel());
  const keystore = getEngines().keystore;

  return (
    <View style={theme.content}>
      <Card>
        <SectionTitle>Device identity</SectionTitle>
        <Muted>
          A key pair is created inside this phone&apos;s secure hardware. Nexus Node authorises the device by that key,
          so the token alone is never enough to impersonate it.
        </Muted>
        <TextInput
          style={theme.input}
          value={label}
          onChangeText={setLabel}
          placeholder="Device name"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="words"
        />
        {device ? (
          <View>
            <Text style={theme.muted}>{describeDeviceStatus(device)}</Text>
            <Text style={theme.mono}>{formatFingerprint(device.keyFingerprint)}</Text>
          </View>
        ) : null}
        {keystore.info.kind === 'mock' ? (
          <Text style={[theme.muted, {color: colors.warning}]}>
            No hardware keystore in this build ({keystore.info.implementation}) - the identity is not protected.
          </Text>
        ) : null}
        <Button
          label={device?.registeredAt ? 'Re-register this device' : 'Register this device'}
          onPress={() => void registerDevice(label.trim() || defaultLabel())}
          disabled={busy || !organization}
          busy={busy}
        />
        <ErrorNote message={error?.step === 'device' ? error.message : null} />
      </Card>

      <Card>
        <SectionTitle>What gets registered</SectionTitle>
        <Muted>
          The public key, this device name, the platform, and the organisation you selected. No contacts, no audio, and
          no location.
        </Muted>
      </Card>
    </View>
  );
}
