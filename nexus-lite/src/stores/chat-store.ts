import {create} from 'zustand';
import {chatReducer, initialChatState, pruneHistory, type ChatEvent, type ChatState} from '../core/chat/conversation.ts';
import type {MeshStatus, NodeSession} from '../core/transport/mesh-client.ts';
import {readJson, storageKeys, writeJson} from '../services/storage.ts';

/** Messages kept on device; older turns live on the node, not the phone. */
const historyLimit = 200;

type ChatStore = ChatState & {
  status: MeshStatus;
  statusDetail: string | null;
  node: NodeSession | null;
  queuedCount: number;
  hydrate: () => Promise<void>;
  apply: (event: ChatEvent) => void;
  setStatus: (status: MeshStatus, detail?: string) => void;
  setNode: (node: NodeSession | null) => void;
  setQueuedCount: (count: number) => void;
  clear: () => Promise<void>;
};

export const useChatStore = create<ChatStore>((set, get) => {
  let persistTimer: ReturnType<typeof setTimeout> | null = null;

  // Streaming deltas arrive many times a second; writing every one to storage
  // would keep the disk busy for no benefit.
  const schedulePersist = (): void => {
    if (persistTimer) return;
    persistTimer = setTimeout(() => {
      persistTimer = null;
      void writeJson(storageKeys.chat, {messages: get().messages});
    }, 1000);
  };

  return {
    ...initialChatState,
    status: 'idle',
    statusDetail: null,
    node: null,
    queuedCount: 0,

    hydrate: async () => {
      const stored = await readJson<{messages: ChatState['messages']}>(storageKeys.chat, {messages: []});
      set({messages: stored.messages, activeTurnId: null});
    },

    apply: (event) => {
      const {messages, activeTurnId} = get();
      const next = pruneHistory(chatReducer({messages, activeTurnId}, event), historyLimit);
      set(next);
      schedulePersist();
    },

    setStatus: (status, detail) => set({status, statusDetail: detail ?? null}),
    setNode: (node) => set({node}),
    setQueuedCount: (queuedCount) => set({queuedCount}),

    clear: async () => {
      set({...initialChatState});
      await writeJson(storageKeys.chat, {messages: []});
    },
  };
});
