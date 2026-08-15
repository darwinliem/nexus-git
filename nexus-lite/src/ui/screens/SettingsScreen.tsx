import {useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View} from 'react-native';
import type {LocaleCode} from '../../core/intent/lexicon.ts';
import {formatFingerprint} from '../../core/identity/device-identity.ts';
import type {ListenMode} from '../../core/session/turn-gate.ts';
import {inspectEndpoint} from '../../core/transport/endpoint.ts';
import {clearSpeakerEnrollment, connectToNode, disconnectFromNode, runtime} from '../../services/runtime.ts';
import {useChatStore} from '../../stores/chat-store.ts';
import {useSessionStore} from '../../stores/session-store.ts';
import {useSettingsStore} from '../../stores/settings-store.ts';
import {useVoiceStore} from '../../stores/voice-store.ts';
import {Badge, Button, Card, Divider, Muted, SectionTitle} from '../components/primitives.tsx';
import {colors, radius, spacing, theme} from '../theme.ts';

const modes: {mode: ListenMode; label: string; hint: string}[] = [
  {mode: 'push-to-talk', label: 'Push to talk', hint: 'Mic only while you hold the button.'},
  {mode: 'wake-word', label: 'Wake phrase', hint: 'Always listening; a turn needs the phrase or an open conversation.'},
  {mode: 'open-mic', label: 'Open mic', hint: 'No phrase needed; the intent model decides what was meant for Nexus.'},
];

export function SettingsScreen({onOpenDiagnostics}: {onOpenDiagnostics: () => void}) {
  const {voice, policy, setVoice, setPolicy, setListenMode, setLocales} = useSettingsStore();
  const {device, binding, organization, session, signOut} = useSessionStore();
  const {status} = useChatStore();
  const profiles = useVoiceStore((state) => state.profiles);
  const [people, setPeople] = useState(voice.knownPeople.join(', '));
  const [wakePhrase, setWakePhrase] = useState(voice.wakePhrase);

  const endpointInfo = binding?.endpoints[0] ? inspectEndpoint(binding.endpoints[0]) : null;

  return (
    <ScrollView style={theme.screen} contentContainerStyle={theme.content}>
      <Card>
        <SectionTitle>Connection</SectionTitle>
        <Muted>
          {binding ? `${binding.nodeName} · ${organization?.name ?? binding.orgId}` : 'No node bound.'}
        </Muted>
        {endpointInfo ? <Text style={theme.mono}>{endpointInfo.url}</Text> : null}
        <View style={theme.row}>
          <Badge label={status} tone={status === 'ready' ? 'good' : 'warn'} />
          {endpointInfo ? <Badge label={endpointInfo.kind} tone={endpointInfo.isMesh ? 'accent' : 'bad'} /> : null}
        </View>
        <View style={theme.row}>
          <View style={{flex: 1}}>
            <Button label="Reconnect" variant="secondary" onPress={() => void connectToNode()} />
          </View>
          <View style={{flex: 1}}>
            <Button label="Disconnect" variant="secondary" onPress={disconnectFromNode} />
          </View>
        </View>
      </Card>

      <Card>
        <SectionTitle>Listening</SectionTitle>
        {modes.map((option) => (
          <Pressable
            key={option.mode}
            accessibilityRole="radio"
            accessibilityState={{selected: policy.mode === option.mode}}
            onPress={() => void setListenMode(option.mode)}
            style={({pressed}) => [styles.option, policy.mode === option.mode && styles.selected, pressed && {opacity: 0.75}]}
          >
            <Text style={theme.body}>{option.label}</Text>
            <Text style={theme.muted}>{option.hint}</Text>
          </Pressable>
        ))}

        <Divider />

        <Text style={theme.body}>Wake phrase</Text>
        <TextInput
          style={theme.input}
          value={wakePhrase}
          onChangeText={setWakePhrase}
          onBlur={() => void setVoice({wakePhrase: wakePhrase.trim().toLowerCase() || 'hey nexus'})}
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
        />

        <Text style={theme.body}>People around you</Text>
        <Muted>Names Nexus should treat as &ldquo;not talking to me&rdquo; when it hears them.</Muted>
        <TextInput
          style={theme.input}
          value={people}
          onChangeText={setPeople}
          onBlur={() =>
            void setVoice({knownPeople: people.split(',').map((name) => name.trim()).filter(Boolean)})
          }
          placeholder="Sarah, Budi, Mum"
          placeholderTextColor={colors.textMuted}
        />

        <Toggle
          label="Only act on my voice"
          hint="Other people's speech is dropped before it is even transcribed."
          value={policy.requireSpeakerMatch}
          onChange={(value) => void setPolicy({requireSpeakerMatch: value})}
        />
        <Toggle
          label="Ask when unsure"
          hint="Borderline utterances get a confirmation instead of being sent or silently dropped."
          value={policy.allowConfirm}
          onChange={(value) => void setPolicy({allowConfirm: value})}
        />
        <Toggle
          label="Speak replies"
          value={voice.speakReplies}
          onChange={(value) => void setVoice({speakReplies: value})}
        />
        <Toggle
          label="Stop speaking when I talk"
          value={voice.bargeIn}
          onChange={(value) => void setVoice({bargeIn: value})}
        />

        <Text style={theme.body}>Language</Text>
        <View style={theme.row}>
          {(['en', 'id'] as LocaleCode[]).map((locale) => (
            <Pressable
              key={locale}
              accessibilityRole="button"
              onPress={() => void setLocales([locale])}
              style={({pressed}) => [styles.chip, voice.locales[0] === locale && styles.selected, pressed && {opacity: 0.75}]}
            >
              <Text style={theme.body}>{locale === 'en' ? 'English' : 'Bahasa Indonesia'}</Text>
            </Pressable>
          ))}
        </View>
      </Card>

      <Card>
        <SectionTitle>Voice profile</SectionTitle>
        {profiles.length === 0 ? (
          <Muted>No voiceprint on this device.</Muted>
        ) : (
          profiles.map((profile) => (
            <View key={profile.id} style={{gap: spacing.xs}}>
              <Text style={theme.body}>{profile.label}</Text>
              <Text style={theme.mono}>
                threshold {profile.threshold.toFixed(2)} · {profile.enrollment.samples} phrases · spread{' '}
                {profile.enrollment.stdSimilarity.toFixed(3)}
              </Text>
            </View>
          ))
        )}
        <Button label="Re-enrol my voice" variant="secondary" onPress={() => void clearSpeakerEnrollment()} />
      </Card>

      <Card>
        <SectionTitle>On-device engines</SectionTitle>
        {[
          ['Speech to text', runtime.engines.stt.info],
          ['Text to speech', runtime.engines.tts.info],
          ['Speaker ID', runtime.engines.embedder.info],
          ['Microphone', runtime.engines.capture.info],
          ['Keystore', runtime.engines.keystore.info],
        ].map(([label, info]) => (
          <View key={label as string} style={theme.rowBetween}>
            <Text style={theme.body}>{label as string}</Text>
            <View style={theme.row}>
              <Text style={theme.muted}>{(info as {implementation: string}).implementation}</Text>
              <Badge
                label={(info as {kind: string}).kind}
                tone={(info as {kind: string}).kind === 'native' ? 'good' : 'warn'}
              />
            </View>
          </View>
        ))}
        <Muted>Audio is processed on this phone. The mesh only ever carries text.</Muted>
      </Card>

      <Card>
        <SectionTitle>This device</SectionTitle>
        <Text style={theme.body}>{device?.label ?? 'Unregistered'}</Text>
        {device ? <Text style={theme.mono}>{formatFingerprint(device.keyFingerprint)}</Text> : null}
        <Muted>{session?.user.email}</Muted>
      </Card>

      <Button label="Diagnostics" variant="secondary" onPress={onOpenDiagnostics} />
      <Button label="Sign out" variant="danger" onPress={() => void signOut()} />
    </ScrollView>
  );
}

function Toggle({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.toggle}>
      <View style={{flex: 1}}>
        <Text style={theme.body}>{label}</Text>
        {hint ? <Text style={theme.muted}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{true: colors.accent, false: colors.border}}
        thumbColor={colors.text}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  option: {
    padding: spacing.md,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    gap: 2,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  selected: {borderColor: colors.accent},
  toggle: {flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs},
});
