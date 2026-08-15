export type LocaleCode = 'en' | 'id';

export type Lexicon = {
  /** Pronouns that address the listener directly. */
  secondPerson: string[];
  /** Verbs that typically open a command to an assistant. */
  imperatives: string[];
  /** Words that open a question. */
  questionWords: string[];
  /** Short acknowledgements that carry no request on their own. */
  backchannels: string[];
  /** Greetings; a greeting followed by a name is usually aimed at a human. */
  greetings: string[];
  /** Phrases that hand a message to a third party ("tell him ..."). */
  relayCues: string[];
};

export const lexicons: Record<LocaleCode, Lexicon> = {
  en: {
    secondPerson: ['you', 'your', 'yours', "you're", 'youre', "you'd", "you'll"],
    imperatives: [
      'open', 'close', 'send', 'play', 'pause', 'stop', 'remind', 'set', 'write', 'draft',
      'search', 'find', 'show', 'list', 'call', 'add', 'remove', 'delete', 'create', 'make',
      'summarize', 'summarise', 'translate', 'read', 'turn', 'start', 'run', 'check', 'explain',
      'tell', 'give', 'help', 'schedule', 'cancel', 'update', 'fix', 'build', 'deploy',
    ],
    questionWords: [
      'what', 'when', 'where', 'why', 'how', 'who', 'which', 'whose',
      'can', 'could', 'would', 'should', 'is', 'are', 'was', 'were', 'do', 'does', 'did',
    ],
    backchannels: ['yeah', 'yes', 'yep', 'ok', 'okay', 'right', 'sure', 'mm', 'mhm', 'uh', 'huh', 'hmm', 'nice', 'cool', 'wow'],
    greetings: ['hi', 'hey', 'hello', 'morning', 'afternoon', 'evening', 'bye', 'goodbye'],
    relayCues: ['tell him', 'tell her', 'tell them', 'ask him', 'ask her', 'ask them', 'let him', 'let her', 'say to'],
  },
  id: {
    secondPerson: ['kamu', 'kau', 'anda', 'lu', 'lo', 'kalian', 'mu'],
    imperatives: [
      'buka', 'tutup', 'kirim', 'putar', 'jeda', 'stop', 'berhenti', 'ingatkan', 'atur', 'tulis',
      'cari', 'carikan', 'tampilkan', 'tunjukkan', 'panggil', 'tambah', 'tambahkan', 'hapus', 'buat',
      'ringkas', 'terjemahkan', 'bacakan', 'baca', 'hidupkan', 'matikan', 'nyalakan', 'mulai', 'jalankan',
      'periksa', 'jelaskan', 'tolong', 'coba', 'lanjutkan', 'batalkan', 'perbarui', 'perbaiki',
    ],
    questionWords: [
      'apa', 'apakah', 'kapan', 'dimana', 'di', 'mana', 'kenapa', 'mengapa', 'bagaimana', 'gimana',
      'siapa', 'berapa', 'bisakah', 'bisa', 'boleh',
    ],
    backchannels: ['ya', 'iya', 'yoi', 'oke', 'ok', 'sip', 'betul', 'bener', 'hmm', 'hm', 'eh', 'wah', 'oh'],
    greetings: ['hai', 'halo', 'hallo', 'pagi', 'siang', 'sore', 'malam', 'dah', 'daah'],
    relayCues: ['bilang ke', 'kasih tau', 'kasih tahu', 'tanya ke', 'suruh dia', 'sampaikan ke'],
  },
};

/** Lowercases, strips punctuation and collapses whitespace. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

export function tokenize(text: string): string[] {
  const normalized = normalizeText(text);
  return normalized.length === 0 ? [] : normalized.split(' ');
}

export function mergedLexicon(locales: readonly LocaleCode[]): Lexicon {
  const active = locales.length ? locales : (['en'] as LocaleCode[]);
  const merge = (pick: (lexicon: Lexicon) => string[]): string[] => [
    ...new Set(active.flatMap((locale) => pick(lexicons[locale]))),
  ];
  return {
    secondPerson: merge((lexicon) => lexicon.secondPerson),
    imperatives: merge((lexicon) => lexicon.imperatives),
    questionWords: merge((lexicon) => lexicon.questionWords),
    backchannels: merge((lexicon) => lexicon.backchannels),
    greetings: merge((lexicon) => lexicon.greetings),
    relayCues: merge((lexicon) => lexicon.relayCues),
  };
}
