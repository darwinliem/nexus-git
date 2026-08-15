import {StyleSheet} from 'react-native';

/** Dark-first palette: the voice screen is mostly used in dim rooms. */
export const colors = {
  background: '#0b0f14',
  surface: '#141b23',
  surfaceRaised: '#1c2530',
  border: '#26313d',
  text: '#e6edf3',
  textMuted: '#8b9aa9',
  accent: '#4cc2ff',
  accentMuted: '#1d3f52',
  success: '#3fb950',
  warning: '#d29922',
  danger: '#f85149',
  agentBubble: '#182430',
  userBubble: '#1d3f52',
} as const;

export const spacing = {xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32} as const;

export const radius = {sm: 6, md: 10, lg: 16, pill: 999} as const;

export const theme = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '600',
  },
  heading: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '600',
  },
  body: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
  },
  muted: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 18,
  },
  mono: {
    color: colors.textMuted,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
});
