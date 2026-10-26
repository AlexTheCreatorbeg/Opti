// The developer log: future features, ideas and fixes for Opti itself, kept in a
// "Dev log" database in OPTI so every device sees the same list.

export const DEV_KINDS = ["Feature", "Idea", "Fix"] as const;
export type DevKind = (typeof DEV_KINDS)[number];
export const DEV_STATUSES = ["To do", "Doing", "Done"] as const;
export type DevStatus = (typeof DEV_STATUSES)[number];

export interface DevItem {
  id: string;
  url: string;
  title: string;
  kind: DevKind;
  status: DevStatus;
  note: string;
  done: string | null; // the day it was marked done
  created: number;
}

export type DevFields = Partial<Pick<DevItem, "title" | "kind" | "status" | "note" | "done">>;

// What each kind is for, shown under the kind buttons.
export const DEV_KIND_INFO: Record<DevKind, string> = {
  Feature: "Something to build",
  Idea: "Maybe later",
  Fix: "Something broken",
};
