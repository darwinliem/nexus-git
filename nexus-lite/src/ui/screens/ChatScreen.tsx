import {useEffect, useRef, useState} from 'react';
import {FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import type {ChatMessage} from '../../core/chat/conversation.ts';
import {cancelActiveTurn, confirmPendingUtterance, sendText} from '../../services/runtime.ts';
import {useChatStore} from '../../stores/chat-store.ts';
import {useVoiceStore} from '../../stores/voice-store.ts';
import {Button, Muted} from '../components/primitives.tsx';
import {ConnectionPill, MessageBubble} from '../components/chat.tsx';
import {colors, radius, spacing, theme} from '../theme.ts';

export function ChatScreen({onOpenVoice}: {onOpenVoice: () => void}) {
  const {messages, activeTurnId, status, statusDetail, node, queuedCount} = useChatStore();
  const pending = useVoiceStore((state) => state.pendingConfirmation);
  const [draft, setDraft] = useState('');
  const listRef = useRef<FlatList<ChatMessage>>(null);

  useEffect(() => {
    if (messages.length > 0) listRef.current?.scrollToEnd({animated: true});
  }, [messages.length]);

  const submit = (): void => {
    const text = draft.trim();
    if (!text) return;
    sendText(text);
    setDraft('');
  };

  return (
    <KeyboardAvoidingView
      style={theme.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <ConnectionPill status={status} nodeName={node?.nodeName ?? null} queued={queuedCount} detail={statusDetail} />

      <FlatList
        ref={listRef}
        data={messages}
        keyExtractor={(message) => message.id}
        contentContainerStyle={styles.list}
        renderItem={({item}) => <MessageBubble message={item} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={theme.heading}>Ask your node anything</Text>
            <Muted>
              Type here, or say your wake phrase out loud. Speech is transcribed on this phone; only the text crosses
              the mesh.
            </Muted>
          </View>
        }
      />

      {pending ? (
        <View style={styles.confirm}>
          <Text style={theme.body}>Did you mean me? &ldquo;{pending.decision.text}&rdquo;</Text>
          <Muted>{pending.decision.reasons.join(' · ')}</Muted>
          <View style={theme.row}>
            <View style={{flex: 1}}>
              <Button label="Send it" onPress={() => confirmPendingUtterance(true)} />
            </View>
            <View style={{flex: 1}}>
              <Button label="Ignore" variant="secondary" onPress={() => confirmPendingUtterance(false)} />
            </View>
          </View>
        </View>
      ) : null}

      {activeTurnId ? (
        <Pressable style={styles.cancel} onPress={cancelActiveTurn} accessibilityRole="button">
          <Text style={theme.muted}>Stop generating</Text>
        </Pressable>
      ) : null}

      <View style={styles.composer}>
        <TextInput
          style={[theme.input, styles.field]}
          value={draft}
          onChangeText={setDraft}
          placeholder="Message your node"
          placeholderTextColor={colors.textMuted}
          multiline
          onSubmitEditing={submit}
          returnKeyType="send"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open voice mode"
          onPress={onOpenVoice}
          style={({pressed}) => [styles.mic, pressed && {opacity: 0.7}]}
        >
          <Text style={styles.micGlyph}>🎙</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send message"
          onPress={submit}
          disabled={!draft.trim()}
          style={({pressed}) => [styles.send, !draft.trim() && {opacity: 0.4}, pressed && {opacity: 0.7}]}
        >
          <Text style={styles.sendGlyph}>↑</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  list: {padding: spacing.lg, gap: spacing.md, flexGrow: 1},
  empty: {flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl},
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    padding: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  field: {flex: 1, maxHeight: 120},
  mic: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micGlyph: {fontSize: 18},
  send: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendGlyph: {color: colors.background, fontSize: 20, fontWeight: '700'},
  cancel: {alignSelf: 'center', paddingVertical: spacing.sm},
  confirm: {
    margin: spacing.md,
    padding: spacing.md,
    gap: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accent,
  },
});
