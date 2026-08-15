import {useEffect} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import type {NodeSummary} from '../../../core/control/types.ts';
import {inspectEndpoint} from '../../../core/transport/endpoint.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {Badge, Button, Card, ErrorNote, Muted, SectionTitle, StatusDot} from '../../components/primitives.tsx';
import {colors, radius, spacing, theme} from '../../theme.ts';

function statusTone(status: NodeSummary['status']) {
  if (status === 'online') return 'good' as const;
  if (status === 'idle') return 'warn' as const;
  return 'bad' as const;
}

/** Step 4: choose which Nexus Node this phone extends. */
export function NodeScreen() {
  const {nodes, binding, loadNodes, bindNode, busy, error} = useSessionStore();

  useEffect(() => {
    void loadNodes();
  }, [loadNodes]);

  return (
    <View style={theme.content}>
      <Card>
        <SectionTitle>Your Nexus Nodes</SectionTitle>
        <Muted>
          Nexus Lite is a companion, not a second brain: the node on your desktop holds the model, the tools and the
          history. Pick the machine this phone should extend.
        </Muted>
        {nodes.length === 0 && !busy ? <Muted>No nodes are registered in this organisation yet.</Muted> : null}
        {nodes.map((node) => {
          const selected = binding?.nodeId === node.id;
          const reachable = node.endpoints.map((endpoint) => inspectEndpoint(endpoint)).filter((info) => info.isMesh);
          return (
            <Pressable
              key={node.id}
              accessibilityRole="button"
              onPress={() => void bindNode(node)}
              disabled={busy}
              style={({pressed}) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
            >
              <StatusDot tone={statusTone(node.status)} />
              <View style={{flex: 1}}>
                <View style={theme.row}>
                  <Text style={theme.body}>{node.name}</Text>
                  {selected ? <Badge label="bound" tone="accent" /> : null}
                </View>
                <Text style={theme.muted}>
                  {[node.os, node.model, node.hostname].filter(Boolean).join(' · ') || node.id}
                </Text>
                <Text style={theme.mono}>
                  {reachable.length > 0 ? reachable.map((info) => `${info.host}:${info.port}`).join('  ') : 'no mesh address'}
                </Text>
              </View>
            </Pressable>
          );
        })}
        <ErrorNote message={error?.step === 'node' ? error.message : null} />
        <Button label="Refresh" variant="secondary" onPress={() => void loadNodes()} busy={busy} />
      </Card>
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
