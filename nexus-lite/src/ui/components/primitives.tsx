import type {ReactNode} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {colors, radius, spacing, theme} from '../theme.ts';

export function Card({children, style}: {children: ReactNode; style?: object}) {
  return <View style={[theme.card, style]}>{children}</View>;
}

export function SectionTitle({children}: {children: ReactNode}) {
  return <Text style={theme.heading}>{children}</Text>;
}

export function Muted({children}: {children: ReactNode}) {
  return <Text style={theme.muted}>{children}</Text>;
}

export type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  busy?: boolean;
};

export function Button({label, onPress, variant = 'primary', disabled = false, busy = false}: ButtonProps) {
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{disabled: inactive, busy}}
      onPress={onPress}
      disabled={inactive}
      style={({pressed}) => [
        styles.button,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'danger' && styles.danger,
        pressed && styles.pressed,
        inactive && styles.disabled,
      ]}
    >
      {busy ? <ActivityIndicator color={colors.background} /> : null}
      <Text style={[styles.label, variant !== 'primary' && styles.labelOnDark]}>{label}</Text>
    </Pressable>
  );
}

export type BadgeTone = 'neutral' | 'good' | 'warn' | 'bad' | 'accent';

export function Badge({label, tone = 'neutral'}: {label: string; tone?: BadgeTone}) {
  return (
    <View style={[styles.badge, badgeTone[tone]]}>
      <Text style={styles.badgeLabel}>{label}</Text>
    </View>
  );
}

export function StatusDot({tone}: {tone: BadgeTone}) {
  return <View style={[styles.dot, badgeTone[tone]]} />;
}

export function Divider() {
  return <View style={styles.divider} />;
}

export function ErrorNote({message}: {message: string | null}) {
  if (!message) return null;
  return (
    <View style={styles.error}>
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

const badgeTone: Record<BadgeTone, {backgroundColor: string}> = {
  neutral: {backgroundColor: colors.surfaceRaised},
  good: {backgroundColor: colors.success},
  warn: {backgroundColor: colors.warning},
  bad: {backgroundColor: colors.danger},
  accent: {backgroundColor: colors.accent},
};

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radius.sm,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  primary: {backgroundColor: colors.accent},
  secondary: {backgroundColor: colors.surfaceRaised, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border},
  danger: {backgroundColor: colors.danger},
  pressed: {opacity: 0.75},
  disabled: {opacity: 0.45},
  label: {color: colors.background, fontSize: 15, fontWeight: '600'},
  labelOnDark: {color: colors.text},
  badge: {borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 2},
  badgeLabel: {color: colors.background, fontSize: 11, fontWeight: '700'},
  dot: {width: 8, height: 8, borderRadius: radius.pill},
  divider: {height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.sm},
  error: {
    backgroundColor: '#3a1416',
    borderRadius: radius.sm,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.danger,
  },
  errorText: {color: '#ffb3ae', fontSize: 13},
});
