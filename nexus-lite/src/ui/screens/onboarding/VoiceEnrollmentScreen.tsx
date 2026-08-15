import {useState} from 'react';
import {Text, View} from 'react-native';
import type {EnrollmentQuality} from '../../../core/speaker/profile.ts';
import type {Embedding} from '../../../core/speaker/vector.ts';
import {defaultTuning} from '../../../config/tuning.ts';
import {enrollmentPhrases} from '../../../services/enrollment.ts';
import {enrollSpeaker, runtime, withMicrophone} from '../../../services/runtime.ts';
import {useSessionStore} from '../../../stores/session-store.ts';
import {useSettingsStore} from '../../../stores/settings-store.ts';
import {Badge, Button, Card, ErrorNote, Muted, SectionTitle} from '../../components/primitives.tsx';
import {colors, theme} from '../../theme.ts';

const qualityTone: Record<EnrollmentQuality, 'good' | 'warn' | 'bad'> = {
  strong: 'good',
  usable: 'warn',
  weak: 'bad',
};

/**
 * Step 5: teach Nexus Lite what the owner sounds like.
 *
 * This is last because it is the only step that changes what the microphone
 * does: until a voiceprint exists, every voice sounds equally like the owner,
 * and the gate has nothing to reject other people's speech with.
 */
export function VoiceEnrollmentScreen() {
  const {locales} = useSettingsStore((state) => state.voice);
  const {skipVoiceEnrollment, session} = useSessionStore();
  const [samples, setSamples] = useState<Embedding[]>([]);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{quality: EnrollmentQuality; notes: string[]} | null>(null);

  const phrases = enrollmentPhrases[locales[0] === 'id' ? 'id' : 'en'];
  const needed = defaultTuning.speaker.enrollmentSamples;
  const currentPhrase = phrases[Math.min(samples.length, phrases.length - 1)]!;
  const embedderIsMock = runtime.engines.embedder.info.kind === 'mock';

  const recordPhrase = async (): Promise<void> => {
    setRecording(true);
    setError(null);
    try {
      const sample = await withMicrophone(() => runtime.enrollmentRecorder.recordSample());
      setSamples((current) => [...current, sample.embedding]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Recording failed.');
    } finally {
      setRecording(false);
    }
  };

  const finish = async (): Promise<void> => {
    try {
      const enrolled = await enrollSpeaker(session?.user.displayName ?? 'Owner', samples);
      setResult({quality: enrolled.quality, notes: enrolled.notes});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enrolment failed.');
    }
  };

  return (
    <View style={theme.content}>
      <Card>
        <SectionTitle>Enrol your voice</SectionTitle>
        <Muted>
          Read {needed} short sentences. Nexus Lite keeps only a mathematical voiceprint on this device - the recordings
          themselves are discarded, and nothing is uploaded.
        </Muted>
        {embedderIsMock ? (
          <Text style={[theme.muted, {color: colors.warning}]}>
            This build has no speaker-ID model ({runtime.engines.embedder.info.implementation}); enrolment will complete
            but will not reliably tell voices apart.
          </Text>
        ) : null}
      </Card>

      <Card>
        <View style={theme.rowBetween}>
          <SectionTitle>
            Phrase {Math.min(samples.length + 1, needed)} of {needed}
          </SectionTitle>
          <Badge label={`${samples.length}/${needed}`} tone={samples.length >= needed ? 'good' : 'neutral'} />
        </View>
        <Text style={theme.body}>&ldquo;{currentPhrase}&rdquo;</Text>
        <Button
          label={recording ? 'Listening…' : 'Record this phrase'}
          onPress={() => void recordPhrase()}
          busy={recording}
          disabled={samples.length >= needed}
        />
        {samples.length > 0 ? (
          <Button label="Discard last recording" variant="secondary" onPress={() => setSamples((current) => current.slice(0, -1))} />
        ) : null}
        <ErrorNote message={error} />
      </Card>

      {result ? (
        <Card>
          <View style={theme.rowBetween}>
            <SectionTitle>Voiceprint saved</SectionTitle>
            <Badge label={result.quality} tone={qualityTone[result.quality]} />
          </View>
          {result.notes.map((note) => (
            <Muted key={note}>{note}</Muted>
          ))}
        </Card>
      ) : null}

      <Button label="Finish enrolment" onPress={() => void finish()} disabled={samples.length < needed} />
      <Button label="Skip for now" variant="secondary" onPress={() => void skipVoiceEnrollment()} />
      <Muted>
        Skipping leaves the microphone gate open to any voice; you can enrol later from Settings, and push-to-talk works
        either way.
      </Muted>
    </View>
  );
}
