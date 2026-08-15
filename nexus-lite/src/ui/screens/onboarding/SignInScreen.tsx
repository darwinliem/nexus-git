import {useState} from 'react';
import {Text, TextInput, View} from 'react-native';
import {inspectEndpoint} from '../../../core/transport/endpoint.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {useSettingsStore} from '../../../stores/settings-store.ts';
import {Button, Card, ErrorNote, Muted, SectionTitle} from '../../components/primitives.tsx';
import {colors, spacing, theme} from '../../theme.ts';

/** Step 1: authenticate against the organisation's Nexus control plane. */
export function SignInScreen() {
  const {controlPlaneUrl, allowPublicControlPlane, setControlPlane} = useSettingsStore();
  const {signIn, busy, error} = useSessionStore();
  const [endpoint, setEndpoint] = useState(controlPlaneUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');

  const info = endpoint.trim() ? inspectEndpoint(endpoint) : null;
  const offMesh = info !== null && info.kind !== 'invalid' && !info.isMesh && !allowPublicControlPlane;
  const canSubmit = Boolean(endpoint.trim() && email.trim() && password) && !busy && !offMesh;

  const submit = async (): Promise<void> => {
    await setControlPlane(endpoint);
    await signIn(email.trim(), password, otp.trim() || undefined);
  };

  return (
    <View style={theme.content}>
      <Card>
        <SectionTitle>Nexus control plane</SectionTitle>
        <Muted>The address of your organisation&apos;s Nexus service, on your mesh.</Muted>
        <TextInput
          style={theme.input}
          value={endpoint}
          onChangeText={setEndpoint}
          placeholder="100.64.0.5:8787 or nexus.tail1234.ts.net"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          inputMode="url"
        />
        {info && info.kind !== 'invalid' ? (
          <Text style={[theme.muted, offMesh && {color: colors.warning}]}>{info.reason}</Text>
        ) : null}
        {offMesh ? (
          <Button
            label="Allow a control plane outside the mesh"
            variant="secondary"
            onPress={() => void setControlPlane(endpoint, true)}
          />
        ) : null}
      </Card>

      <Card>
        <SectionTitle>Sign in</SectionTitle>
        <TextInput
          style={theme.input}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect={false}
          inputMode="email"
        />
        <TextInput
          style={theme.input}
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoComplete="current-password"
          secureTextEntry
        />
        <TextInput
          style={theme.input}
          value={otp}
          onChangeText={setOtp}
          placeholder="Authenticator code (if enabled)"
          placeholderTextColor={colors.textMuted}
          autoComplete="one-time-code"
          inputMode="numeric"
          maxLength={8}
        />
        <View style={{marginTop: spacing.sm}}>
          <Button label="Sign in" onPress={() => void submit()} disabled={!canSubmit} busy={busy} />
        </View>
        <ErrorNote message={error?.step === 'sign-in' ? error.message : null} />
      </Card>
    </View>
  );
}
