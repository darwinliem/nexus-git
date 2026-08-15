import {useEffect} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import type {GateAction} from '../../core/session/turn-gate.ts';
import {
  beginPushToTalk,
  endPushToTalk,
  startListening,
  stopListening,
} from '../../services/runtime.ts';
import type {TurnEvaluation} from '../../services/voice-pipeline.ts';
import {useSettingsStore} from '../../stores/settings-store.ts';
import {useVoiceStore} from '../../stores/voice-store.ts';
import {Badge, Card, Muted, SectionTitle, type BadgeTone} from '../components/primitives.tsx';
import {colors, radius, spacing, theme} from '../theme.ts';

const actionTone: Record<GateAction, BadgeTone> = {dispatch: 'good', confirm: 'warn', drop: 'bad'};

export function VoiceScreen() {
  const {listening, calibrating, speechActive, levelDb, thresholdDb, partial, evaluations, profiles} = useVoiceStore();
  const {voice, policy} = useSettingsStore();

  useEffect(() => {
    // Leaving the screen stops the microphone: an always-on mic the user cannot
    // see is exactly what this app is trying not to be.
    return () => {
      void stopListening();
    };
  }, []);

  const meter = Math.max(0, Math.min(1, (levelDb + 70) / 60));

  return (
    <ScrollView style={theme.screen} contentContainerStyle={theme.content}>
      <Card>
        <View style={theme.rowBetween}>
          <SectionTitle>{listening ? 'Listening' : 'Microphone off'}</SectionTitle>
          <Badge
            label={calibrating ? 'calibrating' : speechActive ? 'speech' : policy.mode}
            tone={calibrating ? 'warn' : speechActive ? 'accent' : 'neutral'}
          />
        </View>
        <View style={styles.meterTrack}>
          <View style={[styles.meterFill, {width: `${meter * 100}%`}, speechActive && {backgroundColor: colors.accent}]} />
        </View>
        <Text style={theme.mono}>
          floor {levelDb.toFixed(1)} dB · trigger {thresholdDb.toFixed(1)} dB
        </Text>
        <Muted>
          {profiles.length === 0
            ? 'No voiceprint enrolled - every voice is treated as yours.'
            : `Voiceprint: ${profiles[0]!.label} (threshold ${profiles[0]!.threshold.toFixed(2)})`}
        </Muted>
        {partial ? <Text style={theme.body}>{partial}</Text> : null}
      </Card>

      <View style={theme.row}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void (listening ? stopListening() : startListening())}
          style={({pressed}) => [styles.action, listening && styles.actionActive, pressed && {opacity: 0.75}]}
        >
          <Text style={theme.body}>{listening ? 'Stop listening' : 'Start listening'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Hold to talk; the intent gate is bypassed while held"
          onPressIn={beginPushToTalk}
          onPressOut={endPushToTalk}
          style={({pressed}) => [styles.action, pressed && styles.actionActive]}
        >
          <Text style={theme.body}>Hold to talk</Text>
        </Pressable>
      </View>

      <Card>
        <SectionTitle>What the gate heard</SectionTitle>
        <Muted>
          Wake phrase &ldquo;{voice.wakePhrase}&rdquo; · {policy.mode}
          {policy.requireSpeakerMatch ? ' · your voice only' : ' · any voice'}
        </Muted>
        {evaluations.length === 0 ? <Muted>Nothing yet.</Muted> : null}
        {evaluations.slice(0, 12).map((evaluation) => (
          <EvaluationRow key={`${evaluation.at}-${evaluation.decision.code}`} evaluation={evaluation} />
        ))}
      </Card>
    </ScrollView>
  );
}

function EvaluationRow({evaluation}: {evaluation: TurnEvaluation}) {
  const {decision, speaker, addressing} = evaluation;
  return (
    <View style={styles.row}>
      <View style={theme.rowBetween}>
        <Text style={theme.body} numberOfLines={2}>
          {decision.text || evaluation.transcript || '(not transcribed)'}
        </Text>
        <Badge label={decision.code} tone={actionTone[decision.action]} />
      </View>
      <Text style={theme.mono}>
        speaker {speaker.decision} {speaker.score.toFixed(2)} · addressed {(addressing.probability * 100).toFixed(0)}%
        {' · '}
        {evaluation.segment.meanDb.toFixed(0)} dB
      </Text>
      <Muted>{decision.reasons.slice(0, 2).join(' · ')}</Muted>
    </View>
  );
}

const styles = StyleSheet.create({
  meterTrack: {height: 8, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, overflow: 'hidden'},
  meterFill: {height: 8, backgroundColor: colors.textMuted},
  action: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  actionActive: {borderColor: colors.accent, backgroundColor: colors.accentMuted},
  row: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
