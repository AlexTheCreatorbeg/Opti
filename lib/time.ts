export const DAY = 86400000;
export const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const JSDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Local dates, never UTC, so a day and a streak match the clock on the wall.
export const dayKey = (t: number) => {
  const d = new Date(t);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
};
export const startOfDay = (t: number) => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
export const weekStart = (t: number) => {
  const d = new Date(startOfDay(t));
  return d.getTime() - ((d.getDay() + 6) % 7) * DAY;
};

export function dur(ms: number) {
  const m = Math.round(ms / 60000);
  if (m < 1) return ms > 0 ? "<1 min" : "0 min";
  const h = Math.floor(m / 60);
  return h ? h + " h" + (m % 60 ? " " + (m % 60) + " min" : "") : m + " min";
}

export function clock(ms: number) {
  const s = Math.floor(ms / 1000),
    h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    x = s % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(x).padStart(2, "0");
}

export const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
