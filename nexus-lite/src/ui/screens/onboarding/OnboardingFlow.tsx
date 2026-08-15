import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {provisioningSteps, stepIndex, stepTitle} from '../../../core/provisioning/machine.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {colors, radius, spacing, theme} from '../../theme.ts';
import {DeviceScreen} from './DeviceScreen.tsx';
import {NodeScreen} from './NodeScreen.tsx';
import {OrganizationScreen} from './OrganizationScreen.tsx';
import {SignInScreen} from './SignInScreen.tsx';
import {VoiceEnrollmentScreen} from './VoiceEnrollmentScreen.tsx';

/**
 * First-run flow. The step is derived from what the app has rather than from a
 * stored cursor, so a revoked device or an expired token drops the user back to
 * exactly the step that needs redoing - including after a reinstall.
 */
export function OnboardingFlow() {
  const status = useSessionStore((state) => state.status);
  const current = stepIndex(status);

  return (
    <ScrollView style={theme.screen} contentContainerStyle={styles.container}>
      <View style={styles.header}>
        <Text style={theme.title}>Nexus Lite</Text>
        <Text style={theme.muted}>Set-up · {stepTitle(status)}</Text>
        <View style={styles.steps}>
          {provisioningSteps.map((step, index) => (
            <View key={step} style={[styles.pip, index <= current && styles.pipDone]} />
          ))}
        </View>
      </View>

      {status === 'sign-in' ? <SignInScreen /> : null}
      {status === 'organization' ? <OrganizationScreen /> : null}
      {status === 'device' ? <DeviceScreen /> : null}
      {status === 'node' ? <NodeScreen /> : null}
      {status === 'voice' ? <VoiceEnrollmentScreen /> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {paddingBottom: spacing.xxl},
  header: {padding: spacing.lg, gap: spacing.xs},
  steps: {flexDirection: 'row', gap: spacing.xs, marginTop: spacing.sm},
  pip: {flex: 1, height: 3, borderRadius: radius.pill, backgroundColor: colors.border},
  pipDone: {backgroundColor: colors.accent},
});
