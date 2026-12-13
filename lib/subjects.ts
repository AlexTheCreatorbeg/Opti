// Opti solves maths only. The other built-in subjects stay listed so homework rows of
// theirs in Notion are still recognised (and a photo of them isn't saved as maths).

export type SubjectKind = "calc" | "phys" | "eco" | "lt" | "eng";
export type SubjectCode = string;
export type Act = "solve";

export interface Subject {
  code: SubjectCode;
  name: string;
  kind: SubjectKind;
  color: string;
  lang: "lt" | "en"; // the language Claude answers in
  notes: string; // extra instructions for Claude
}

export const SUBJECTS: Subject[] = [
  { code: "MTH", name: "Mathematics", kind: "calc", color: "#111111", lang: "lt", notes: "" },
  { code: "PHS", name: "Physics", kind: "phys", color: "#555555", lang: "lt", notes: "" },
  { code: "ECO", name: "Economics", kind: "eco", color: "#555555", lang: "lt", notes: "" },
  { code: "LT", name: "Lietuvių kalba", kind: "lt", color: "#555555", lang: "lt", notes: "" },
  { code: "ENG", name: "English", kind: "eng", color: "#555555", lang: "en", notes: "" },
];

export const findSubject = (list: Subject[], code: string) => list.find((s) => s.code === code);
export const subjectColor = (list: Subject[], code: string) => findSubject(list, code)?.color || "#888";
export const subjectByCode = (code: string) => findSubject(SUBJECTS, code);
