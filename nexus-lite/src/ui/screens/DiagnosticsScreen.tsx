import {useState} from 'react';
import {ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {appLogger} from '../../core/utils/logger.ts';
import {runtime} from '../../services/runtime.ts';
import type {TurnEvaluation} from '../../services/voice-pipeline.ts';
import {useVoiceStore} from '../../stores/voice-store.ts';
import {Badge, Button, Card, Muted, SectionTitle} from '../components/primitives.tsx';
import {colors, spacing, theme} from '../theme.ts';

/**
 * Explains the gate. Every decision the app makes about a voice turn is a
 * judgement call the user cannot see or hear, so this screen replays the
 * feature weights that produced it - and lets them test a sentence without
 * saying it out loud.
 */
export function DiagnosticsScreen() {
  const evaluations = useVoiceStore((state) => state.evaluations);
  const [probe, setProbe] = useState('hey nexus what is on my calendar');
  const [simulated, setSimulated] = useState<TurnEvaluation | null>(null);
  const logs = appLogger.entries().slice(-40).reverse();

  return (
    <ScrollView style={theme.screen} contentContainerStyle={theme.content}>
      <Card>
        <SectionTitle>Test a sentence</SectionTitle>
        <Muted>Runs the intent gate as if you had said this, without touching the microphone.</Muted>
        <TextInput
          style={theme.input}
          value={probe}
          onChangeText={setProbe}
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
        />
        <Button label="Evaluate" onPress={() => setSimulated(runtime.pipeline.simulate(probe))} />
        {simulated ? <FeatureBreakdown evaluation={simulated} /> : null}
      </Card>

      <Card>
        <SectionTitle>Recent decisions</SectionTitle>
        {evaluations.length === 0 ? <Muted>Nothing captured yet.</Muted> : null}
        {evaluations.slice(0, 8).map((evaluation) => (
          <FeatureBreakdown key={`${evaluation.at}-${evaluation.decision.code}`} evaluation={evaluation} />
        ))}
      </Card>

      <Card>
        <SectionTitle>Log</SectionTitle>
        {logs.length === 0 ? <Muted>Empty.</Muted> : null}
        {logs.map((entry) => (
          <Text key={`${entry.at}-${entry.message}`} style={theme.mono}>
            [{entry.level}] {entry.scope}: {entry.message}
          </Text>
        ))}
      </Card>
    </ScrollView>
  );
}

function FeatureBreakdown({evaluation}: {evaluation: TurnEvaluation}) {
  const {decision, addressing, speaker} = evaluation;
  const active = addressing.features.filter((feature) => feature.active);

  return (
    <View style={styles.block}>
      <View style={theme.rowBetween}>
        <Text style={theme.body} numberOfLines={2}>
          {decision.text || evaluation.transcript || '(not transcribed)'}
        </Text>
        <Badge
          label={decision.action}
          tone={decision.action === 'dispatch' ? 'good' : decision.action === 'confirm' ? 'warn' : 'bad'}
        />
      </View>
      <Text style={theme.mono}>
        gate {decision.code} · addressed {(addressing.probability * 100).toFixed(0)}% · speaker {speaker.decision}{' '}
        {speaker.score.toFixed(2)}/{speaker.threshold.toFixed(2)} · cohesion {speaker.windowCohesion.toFixed(2)}
      </Text>
      {active.map((feature) => (
        <View key={feature.name} style={theme.rowBetween}>
          <Text style={theme.muted}>
            {feature.name}
            {feature.detail ? ` · ${feature.detail}` : ''}
          </Text>
          <Text style={[theme.mono, {color: feature.contribution >= 0 ? colors.success : colors.danger}]}>
            {feature.contribution >= 0 ? '+' : ''}
            {feature.contribution.toFixed(2)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});
