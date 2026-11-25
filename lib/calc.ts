// The calculator's maths: an expression is a list of pieces (what each key added), so
// ⌫ takes off a whole "sin(" at once. It is read by a small parser, never eval().

export const FUNCS = {
  "sin(": "sin", "cos(": "cos", "tg(": "tg", "ctg(": "ctg",
  "arcsin(": "asin", "arccos(": "acos", "arctg(": "atg",
  "ln(": "ln", "log(": "log", "√(": "sqrt", "∛(": "cbrt", "|x|(": "abs",
} as const;
type Fn = (typeof FUNCS)[keyof typeof FUNCS];

const BIN = new Set(["+", "−", "×", "÷", "^"]);
const POST = new Set(["²", "³", "!", "%", "⁻¹"]);
const CONST = new Set(["π", "e", "Ans"]);

type Tok =
  | { t: "num"; v: number }
  | { t: "fn"; f: Fn }
  | { t: "op"; v: string } // + − × ÷ ^
  | { t: "post"; v: string } // ² ³ ! % ⁻¹
  | { t: "(" } | { t: ")" };

export class CalcError extends Error {}

function tokens(pieces: string[], ans: number): Tok[] {
  const out: Tok[] = [];
  let num = "";
  const flush = () => {
    if (!num) return;
    if (num === "." || /E[-]?$/.test(num) || num.startsWith("E")) throw new CalcError("Check the number");
    const v = Number(num);
    if (!Number.isFinite(v)) throw new CalcError("Too big");
    out.push({ t: "num", v });
    num = "";
  };
  for (const p of pieces) {
    if (/^[0-9]$/.test(p)) num += p;
    else if (p === ".") { if (num.includes(".") || num.includes("E")) throw new CalcError("Check the number"); num += "."; }
    else if (p === "E") { if (!num || num.includes("E")) throw new CalcError("Check the number"); num += "E"; }
    else if (p === "−" && num.endsWith("E")) num += "-";
    else {
      flush();
      if (CONST.has(p)) out.push({ t: "num", v: p === "π" ? Math.PI : p === "e" ? Math.E : ans });
      else if (p in FUNCS) { out.push({ t: "fn", f: FUNCS[p as keyof typeof FUNCS] }); out.push({ t: "(" }); }
      else if (BIN.has(p)) out.push({ t: "op", v: p });
      else if (POST.has(p)) out.push({ t: "post", v: p });
      else if (p === "(") out.push({ t: "(" });
      else if (p === ")") out.push({ t: ")" });
      else throw new CalcError("Unknown key");
    }
  }
  flush();
  return out;
}

const RAD = Math.PI / 180;
// Degrees: whole multiples of 90° come out exact (sin 180° is 0, not 1.2e-16).
function sinD(x: number) { const r = ((x % 360) + 360) % 360; return r === 0 || r === 180 ? 0 : r === 90 ? 1 : r === 270 ? -1 : r === 30 || r === 150 ? 0.5 : r === 210 || r === 330 ? -0.5 : Math.sin(x * RAD); }
function cosD(x: number) { return sinD(x + 90); }

function apply(f: Fn, x: number, deg: boolean): number {
  const toAng = (r: number) => (deg ? r / RAD : r);
  switch (f) {
    case "sin": return deg ? sinD(x) : Math.sin(x);
    case "cos": return deg ? cosD(x) : Math.cos(x);
    case "tg": { const c = deg ? cosD(x) : Math.cos(x); if (c === 0 || Math.abs(c) < 1e-15) throw new CalcError("tg is undefined here"); return (deg ? sinD(x) : Math.sin(x)) / c; }
    case "ctg": { const s = deg ? sinD(x) : Math.sin(x); if (s === 0 || Math.abs(s) < 1e-15) throw new CalcError("ctg is undefined here"); return (deg ? cosD(x) : Math.cos(x)) / s; }
    case "asin": if (x < -1 || x > 1) throw new CalcError("arcsin needs −1 to 1"); return toAng(Math.asin(x));
    case "acos": if (x < -1 || x > 1) throw new CalcError("arccos needs −1 to 1"); return toAng(Math.acos(x));
    case "atg": return toAng(Math.atan(x));
    case "ln": if (x <= 0) throw new CalcError("ln needs a number above 0"); return Math.log(x);
    case "log": if (x <= 0) throw new CalcError("log needs a number above 0"); return Math.log10(x);
    case "sqrt": if (x < 0) throw new CalcError("No square root of a negative"); return Math.sqrt(x);
    case "cbrt": return Math.cbrt(x);
    case "abs": return Math.abs(x);
  }
}

function fact(x: number) {
  if (x < 0 || !Number.isInteger(x)) throw new CalcError("n! needs a whole number ≥ 0");
  if (x > 170) throw new CalcError("Too big");
  let r = 1;
  for (let i = 2; i <= x; i++) r *= i;
  return r;
}

function pow(a: number, b: number) {
  if (a === 0 && b < 0) throw new CalcError("Can't divide by 0");
  // a cube root of a negative, written as x^(1/3), still works
  if (a < 0 && !Number.isInteger(b)) {
    const inv = 1 / b, k = Math.round(inv);
    if (Math.abs(inv - k) < 1e-9 && k % 2 !== 0) return -Math.pow(-a, b);
    throw new CalcError("Not a real number");
  }
  return Math.pow(a, b);
}

// Reads the expression. Brackets left open are closed at the end, like a phone calculator.
export function evaluate(pieces: string[], opts: { deg: boolean; ans: number }): number {
  const ts = tokens(pieces, opts.ans);
  if (!ts.length) throw new CalcError("Empty");
  let i = 0;
  const peek = () => ts[i];
  const starts = (k: Tok | undefined) => !!k && (k.t === "num" || k.t === "fn" || k.t === "(");

  function expr(): number {
    let v = term();
    for (let k = peek(); k && k.t === "op" && (k.v === "+" || k.v === "−"); k = peek()) {
      i++;
      const r = term();
      v = k.v === "+" ? v + r : v - r;
    }
    return v;
  }
  function term(): number {
    let v = unary();
    for (;;) {
      const k = peek();
      if (k && k.t === "op" && (k.v === "×" || k.v === "÷")) {
        i++;
        const r = unary();
        if (k.v === "÷" && r === 0) throw new CalcError("Can't divide by 0");
        v = k.v === "×" ? v * r : v / r;
      } else if (starts(k)) v *= unary(); // 2π, 3(4+1), 2sin(30)
      else return v;
    }
  }
  function unary(): number {
    const k = peek();
    if (k && k.t === "op" && (k.v === "−" || k.v === "+")) { i++; const v = unary(); return k.v === "−" ? -v : v; }
    return power();
  }
  function power(): number {
    const b = postfix();
    const k = peek();
    if (k && k.t === "op" && k.v === "^") { i++; return pow(b, unary()); }
    return b;
  }
  function postfix(): number {
    let v = primary();
    for (let k = peek(); k && k.t === "post"; k = peek()) {
      i++;
      if (k.v === "²") v = v * v;
      else if (k.v === "³") v = v * v * v;
      else if (k.v === "!") v = fact(v);
      else if (k.v === "%") v = v / 100;
      else { if (v === 0) throw new CalcError("Can't divide by 0"); v = 1 / v; }
    }
    return v;
  }
  function group(): number {
    const v = expr();
    const k = peek();
    if (k && k.t === ")") i++;
    else if (k) throw new CalcError("Check the brackets");
    return v;
  }
  function primary(): number {
    const k = peek();
    if (!k) throw new CalcError("Unfinished");
    if (k.t === "num") { i++; return k.v; }
    if (k.t === "fn") { i += 2; return apply(k.f, group(), opts.deg); }
    if (k.t === "(") { i++; return group(); }
    throw new CalcError("Unfinished");
  }

  const v = expr();
  if (i < ts.length) throw new CalcError(ts[i].t === ")" ? "Check the brackets" : "Unfinished");
  if (!Number.isFinite(v)) throw new CalcError(Number.isNaN(v) ? "Not a number" : "Too big");
  // 12 significant digits hide float noise (0.1 + 0.2 = 0.3)
  return Number(v.toPrecision(12));
}

const SUP: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

// 1234.5 → "1234.5"; 0.0000123 → "1.23 × 10⁻⁵" (scientific for very big and very small).
export function show(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e12 || a < 1e-6) {
    const [m, e] = v.toExponential(9).split("e");
    const mant = m.replace(/\.?0+$/, "");
    return `${mant} × 10${e.replace("+", "").split("").map((c) => SUP[c] || c).join("")}`;
  }
  return String(v);
}

// How a piece looks on the display.
export function label(p: string): string {
  if (p === "E") return "ᴇ";
  if (p === "|x|(") return "abs(";
  return p;
}
