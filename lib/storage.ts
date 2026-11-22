// Browser storage for this device. Every read and write is guarded: private
// windows and blocked site data must not break the page.

export const KEYS = {
  sessions: "opti-sessions",
  active: "opti-active",
  result: "opti-result",
  goal: "opti-goal",
  notes: "opti-theory",
  timetable: "opti-timetable",
  seeded: "opti-seeded",
  notesMoved: "opti-notes-in-notion",
  pinned: "opti-pinned",
  subjects: "opti-subjects", // the student's own subjects, until Notion answers
  mode: "opti-mode", // School or Explore
  layout: "opti-layout", // the Solve workspace layout saved as default
  speed: "opti-speed", // how Solve asks Claude: fastest, fast or thorough
  topics: "opti-topics", // each subject's homework grouped into topics, for the Tests tab
  cards: "opti-cards", // the Flashcards database, until Notion answers
  cardsPending: "opti-cards-pending", // card changes not yet saved to Notion
  decks: "opti-decks", // empty decks, deck limits and folded decks
  cardLog: "opti-card-log", // every answer, for today's counts and stats
  buried: "opti-buried", // cards hidden until tomorrow
  cardType: "opti-card-type", // the card type last picked in Add cards
  hint: "opti-card-hint", // the hint style for synonym cards
  poems: "opti-poems", // poems learned by heart, until Notion answers
  devlog: "opti-devlog", // the Dev log, until Notion answers
  recall: "opti-recall", // each test's last active recall score
  history: "opti-history", // the Solves made lately, for the toolbar's Tasks list
} as const;

export function lsGet<T>(k: string, d: T): T {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
}

export function lsSet(k: string, v: unknown): boolean {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
}

export const newId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
