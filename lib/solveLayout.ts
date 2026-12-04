// Where the maths Solve screen puts its three areas: the exercise, the Solve map and the
// solution panel. Picked in Settings, kept on this device.
import { KEYS, lsGet, lsSet } from "./storage";

export type SolveLayout = "left" | "right" | "top" | "three";
export const SOLVE_LAYOUTS: { key: SolveLayout; name: string; desc: string }[] = [
  { key: "left", name: "Solution on the right", desc: "Exercise and map on the left, a big solution panel on the right." },
  { key: "right", name: "Exercise on the right", desc: "Big solution panel on the left, exercise and map on the right." },
  { key: "top", name: "Exercise on top", desc: "Exercise across the top, map and solution side by side under it." },
  { key: "three", name: "Three columns", desc: "Exercise, map and solution next to each other." },
];
export const getSolveLayout = (): SolveLayout => {
  const v = lsGet<string>(KEYS.solveLayout, "left");
  return SOLVE_LAYOUTS.some((l) => l.key === v) ? (v as SolveLayout) : "left";
};
export const setSolveLayout = (v: SolveLayout) => lsSet(KEYS.solveLayout, v);
