import {StyleSheet, Text, View} from 'react-native';
import type {ChatMessage} from '../../core/chat/conversation.ts';
import type {MeshStatus} from '../../core/transport/mesh-client.ts';
import {Badge, StatusDot, type BadgeTone} from './primitives.tsx';
import {colors, radius, spacing, theme} from '../theme.ts';

const statusCopy: Record<MeshStatus, {label: string; tone: BadgeTone}> = {
  idle: {label: 'Not connected', tone: 'neutral'},
  connecting: {label: 'Connecting…', tone: 'warn'},
  handshaking: {label: 'Authenticating…', tone: 'warn'},
  ready: {label: 'Connected', tone: 'good'},
  backoff: {label: 'Reconnecting…', tone: 'warn'},
  closed: {label: 'Disconnected', tone: 'bad'},
};

export function ConnectionPill({
  status,
  nodeName,
  queued,
  detail,
}: {
  status: MeshStatus;
  nodeName: string | null;
  queued: number;
  detail?: string | null;
}) {
  const {label, tone} = statusCopy[status];
  return (
    <View style={styles.pill}>
      <StatusDot tone={tone} />
      <Text style={theme.muted} numberOfLines={1}>
        {nodeName ? `${nodeName} · ${label}` : label}
        {queued > 0 ? ` · ${queued} queued` : ''}
        {detail && status !== 'ready' ? ` · ${detail}` : ''}
      </Text>
    </View>
  );
}

export function MessageBubble({message}: {message: ChatMessage}) {
  if (message.role === 'system') {
    return (
      <View style={styles.system}>
        <Text style={theme.muted}>{message.text}</Text>
      </View>
    );
  }

  const mine = message.role === 'user';
  return (
    <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
      <Text style={theme.body}>{message.text || (message.status === 'streaming' ? '…' : '')}</Text>
      <View style={styles.meta}>
        {message.source === 'voice' && message.gate ? <Badge label={message.gate} tone="neutral" /> : null}
        {message.status === 'queued' ? <Badge label="queued" tone="warn" /> : null}
        {message.status === 'failed' ? <Badge label="failed" tone="bad" /> : null}
        {message.status === 'cancelled' ? <Badge label="cancelled" tone="neutral" /> : null}
      </View>
      {message.error ? <Text style={[theme.muted, {color: colors.danger}]}>{message.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  bubble: {
    maxWidth: '88%',
    padding: spacing.md,
    borderRadius: radius.md,
    gap: spacing.xs,
  },
  mine: {alignSelf: 'flex-end', backgroundColor: colors.userBubble},
  theirs: {alignSelf: 'flex-start', backgroundColor: colors.agentBubble},
  system: {alignSelf: 'center', paddingVertical: spacing.xs},
  meta: {flexDirection: 'row', gap: spacing.xs},
});
