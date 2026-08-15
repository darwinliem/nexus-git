import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {Organization} from '../../../core/control/types.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {Button, Card, ErrorNote, Muted, SectionTitle} from '../../components/primitives.tsx';
import {colors, radius, spacing, theme} from '../../theme.ts';

/** Step 2: pick the organisation whose nodes and policies apply to this device. */
export function OrganizationScreen() {
  const {organizations, organization, selectOrganization, signOut, busy, error, session} = useSessionStore();

  return (
    <View style={theme.content}>
      <Card>
        <SectionTitle>Signed in as</SectionTitle>
        <Text style={theme.body}>{session?.user.displayName ?? session?.user.email}</Text>
        <Muted>{session?.user.email}</Muted>
      </Card>

      {/* A single-organisation account never reaches this screen: the reducer
          selects the only option and moves straight on to device registration. */}
      <Card>
        <SectionTitle>Choose an organisation</SectionTitle>
        <Muted>Nexus Nodes, device approvals and voice policy are scoped to one organisation.</Muted>
        {organizations.length === 0 ? <Muted>No organisations are available for this account.</Muted> : null}
        {organizations.map((org: Organization) => {
          const selected = organization?.id === org.id;
          return (
            <Pressable
              key={org.id}
              accessibilityRole="button"
              onPress={() => void selectOrganization(org)}
              disabled={busy}
              style={({pressed}) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
            >
              <View style={{flex: 1}}>
                <Text style={theme.body}>{org.name}</Text>
                <Text style={theme.muted}>
                  {org.slug}
                  {org.meshName ? ` · ${org.meshName}` : ''}
                  {org.role ? ` · ${org.role}` : ''}
                </Text>
              </View>
            </Pressable>
          );
        })}
        <ErrorNote message={error?.step === 'organization' ? error.message : null} />
      </Card>

      <Button label="Sign out" variant="secondary" onPress={() => void signOut()} />
    </View>
  );
}

const styles = StyleSheet.create({
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  selected: {borderColor: colors.accent},
  pressed: {opacity: 0.75},
});
