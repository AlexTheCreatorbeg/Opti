// The calculator's maths, from first-grade sums to university: a small parser that
// reads what the student typed (never eval) into a tree, then works it out.
// It knows functions with several arguments (nCr(5,2), mean(2,4,9)), the variable x
// (for graphs, equations, derivatives and integrals) and physics constants.

export class CalcError extends Error {}

export type Angle = "deg" | "rad";
export interface Env { angle: Angle; ans: number; x?: number }

type Node =
  | { k: "n"; v: number }
  | { k: "x" }
  | { k: "ans" }
  | { k: "neg"; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "post"; op: string; a: Node }
  | { k: "fn"; f: string; args: Node[] };

// Physics and maths constants: [name on the key, value, what it is]
export const CONSTANTS: [string, number, string][] = [
  ["π", Math.PI, "pi"],
  ["e", Math.E, "Euler's number"],
  ["φ", (1 + Math.sqrt(5)) / 2, "golden ratio"],
  ["g", 9.80665, "free-fall acceleration, m/s²"],
  ["c", 299792458, "speed of light, m/s"],
  ["G", 6.6743e-11, "gravitational constant, N·m²/kg²"],
  ["h", 6.62607015e-34, "Planck constant, J·s"],
  ["ℏ", 1.054571817e-34, "reduced Planck constant, J·s"],
  ["qₑ", 1.602176634e-19, "elementary charge, C"],
  ["mₑ", 9.1093837015e-31, "electron mass, kg"],
  ["mₚ", 1.67262192369e-27, "proton mass, kg"],
  ["mₙ", 1.67492749804e-27, "neutron mass, kg"],
  ["u", 1.6605390666e-27, "atomic mass unit, kg"],
  ["Nₐ", 6.02214076e23, "Avogadro constant, 1/mol"],
  ["kʙ", 1.380649e-23, "Boltzmann constant, J/K"],
  ["R", 8.314462618, "gas constant, J/(mol·K)"],
  ["ε₀", 8.8541878128e-12, "vacuum permittivity, F/m"],
  ["μ₀", 1.25663706212e-6, "vacuum permeability, N/A²"],
  ["kₑ", 8.9875517923e9, "Coulomb constant, N·m²/C²"],
  ["σ", 5.670374419e-8, "Stefan–Boltzmann constant, W/(m²·K⁴)"],
  ["atm", 101325, "standard atmosphere, Pa"],
];
const CONST = new Map(CONSTANTS.map(([n, v]) => [n, v]));

// Functions: name → how many arguments (n = any number, "lazy" = an expression in x).
const ARITY: Record<string, number | "n" | "lazy"> = {
  sin: 1, cos: 1, tg: 1, tan: 1, ctg: 1, cot: 1, sec: 1, csc: 1,
  arcsin: 1, asin: 1, arccos: 1, acos: 1, arctg: 1, atan: 1, arcctg: 1, acot: 1,
  sinh: 1, cosh: 1, tanh: 1, arsinh: 1, arcosh: 1, artanh: 1,
  ln: 1, log: 1, logb: 2, exp: 1, sqrt: 1, "√": 1, cbrt: 1, "∛": 1, root: 2,
  abs: 1, floor: 1, ceil: 1, round: 1, sign: 1, frac: 1,
  nCr: 2, nPr: 2, gcd: "n", lcm: "n", mod: 2, div: 2,
  mean: "n", median: "n", mode: "n", sd: "n", psd: "n", var: "n", pvar: "n", sum: "n", min: "n", max: "n", count: "n",
  rand: 0, randint: 2,
  deriv: "lazy", integral: "lazy", sigma: "lazy", prod: "lazy",
};
const LAZY_ARGS: Record<string, number> = { deriv: 2, integral: 3, sigma: 3, prod: 3 };

// Every name the lexer knows, longest first ("cosh" before "cos", "exp" before "e").
const NAMES = [...Object.keys(ARITY), ...CONST.keys(), "x", "Ans"].sort((a, b) => b.length - a.length);

type Tok = { t: "num"; v: number } | { t: "name"; v: string } | { t: "op"; v: string };

const OPS: Record<string, string> = { "+": "+", "−": "-", "-": "-", "×": "*", "*": "*", "·": "*", "÷": "/", "/": "/", ":": "/", "^": "^", "(": "(", ")": ")", ",": ",", ";": ",", "!": "!", "%": "%", "²": "²", "³": "³", "°": "°", "=": "=" };

function lex(src: string): Tok[] {
  const s = src.replace(/⁻¹/g, "⁻").replace(/\s+/g, "");
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    const num = /^(\d+\.?\d*|\.\d+)([Eᴇ][−-]?\d+)?/.exec(s.slice(i));
    if (num) {
      const v = Number(num[0].replace("ᴇ", "E").replace("−", "-"));
      if (!Number.isFinite(v)) throw new CalcError("Number too big");
      out.push({ t: "num", v });
      i += num[0].length;
      continue;
    }
    if (/^[Eᴇ]/.test(ch)) throw new CalcError("×10ˣ needs a number before it");
    if (ch === "⁻") { out.push({ t: "op", v: "inv" }); i++; continue; }
    if (OPS[ch]) { out.push({ t: "op", v: OPS[ch] }); i++; continue; }
    const name = NAMES.find((n) => s.startsWith(n, i));
    if (name) { out.push({ t: "name", v: name }); i += name.length; continue; }
    throw new CalcError(`I don't know "${s.slice(i, i + 6)}"`);
  }
  return out;
}

// expr  := term (('+'|'-') term)*
// term  := unary (('*'|'/') unary | unary-without-sign)*   (2π, 3(4+1), 2sin(30))
// unary := '-' unary | power
// power := post ('^' unary)?
// post  := atom ('!'|'%'|'²'|'³'|'°'|'⁻¹')*
export function parse(src: string): Node {
  const ts = lex(src);
  if (!ts.length) throw new CalcError("Type something first");
  let i = 0;
  const peek = () => ts[i];
  const isOp = (v: string) => { const k = peek(); return !!k && k.t === "op" && k.v === v; };
  const startsAtom = () => { const k = peek(); return !!k && (k.t === "num" || k.t === "name" || (k.t === "op" && k.v === "(")); };

  function expr(): Node {
    let a = term();
    while (isOp("+") || isOp("-")) { const op = (ts[i++] as { v: string }).v; a = { k: "bin", op, a, b: term() }; }
    return a;
  }
  function term(): Node {
    let a = unary();
    for (;;) {
      if (isOp("*") || isOp("/")) { const op = (ts[i++] as { v: string }).v; a = { k: "bin", op, a, b: unary() }; }
      else if (startsAtom()) a = { k: "bin", op: "*", a, b: power() };
      else return a;
    }
  }
  function unary(): Node {
    if (isOp("-")) { i++; return { k: "neg", a: unary() }; }
    if (isOp("+")) { i++; return unary(); }
    return power();
  }
  function power(): Node {
    const a = post();
    if (isOp("^")) { i++; return { k: "bin", op: "^", a, b: unary() }; }
    return a;
  }
  function post(): Node {
    let a = atom();
    for (;;) {
      const k = peek();
      if (k && k.t === "op" && ["!", "%", "²", "³", "°", "inv"].includes(k.v)) { i++; a = { k: "post", op: k.v, a }; }
      else return a;
    }
  }
  function close() {
    if (isOp(")")) i++;
    else if (peek()) throw new CalcError("Check the brackets");
    // brackets left open at the end are closed for you
  }
  function atom(): Node {
    const k = peek();
    if (!k) throw new CalcError("Unfinished");
    if (k.t === "num") { i++; return { k: "n", v: k.v }; }
    if (k.t === "op" && k.v === "(") { i++; const a = expr(); close(); return a; }
    if (k.t === "name") {
      i++;
      if (k.v === "x") return { k: "x" };
      if (k.v === "Ans") return { k: "ans" };
      if (CONST.has(k.v)) return { k: "n", v: CONST.get(k.v)! };
      const ar = ARITY[k.v];
      // √9 and sin30 work without brackets, like on paper
      if (!isOp("(")) {
        if (ar === 1) return { k: "fn", f: k.v, args: [power()] };
        if (ar === 0) return { k: "fn", f: k.v, args: [] };
        throw new CalcError(`${k.v} needs brackets: ${k.v}(…, …)`);
      }
      i++;
      const args: Node[] = [];
      if (!isOp(")") && peek()) {
        args.push(expr());
        while (isOp(",")) { i++; args.push(expr()); }
      }
      close();
      const want = ar === "lazy" ? LAZY_ARGS[k.v] : ar;
      if (typeof want === "number" && args.length !== want) {
        throw new CalcError(`${k.v} takes ${want} number${want === 1 ? "" : "s"}${want > 1 ? ", split by commas" : ""}`);
      }
      if (want === "n" && !args.length) throw new CalcError(`${k.v} needs numbers, split by commas`);
      return { k: "fn", f: k.v, args };
    }
    if (k.t === "op" && k.v === ")") throw new CalcError("Check the brackets");
    if (k.t === "op" && k.v === ",") throw new CalcError("A comma only goes inside a function: nCr(5,2)");
    throw new CalcError("Unfinished");
  }

  const n = expr();
  if (i < ts.length) {
    const k = ts[i];
    throw new CalcError(k.t === "op" && k.v === ")" ? "Check the brackets" : k.t === "op" && k.v === "=" ? "Use Equations for “=”" : "Unfinished");
  }
  return n;
}

const RAD = Math.PI / 180;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-12;

// sin/cos in degrees come out exact at 0, 30, 90, 150… (sin 180° = 0, not 1.2e-16)
function sinA(x: number, a: Angle) {
  if (a === "rad") { const r = Math.sin(x); return Math.abs(r) < 1e-15 ? 0 : r; }
  const r = ((x % 360) + 360) % 360;
  const exact: Record<number, number> = { 0: 0, 30: 0.5, 90: 1, 150: 0.5, 180: 0, 210: -0.5, 270: -1, 330: -0.5 };
  return r in exact ? exact[r] : Math.sin(x * RAD);
}
const cosA = (x: number, a: Angle) => sinA(a === "rad" ? x + Math.PI / 2 : x + 90, a);
const toA = (r: number, a: Angle) => (a === "deg" ? r / RAD : r);

function need(ok: boolean, msg: string) { if (!ok) throw new CalcError(msg); }
const whole = (x: number, what: string) => need(Number.isInteger(x) && x >= 0, `${what} needs whole numbers ≥ 0`);

function fact(n: number) {
  whole(n, "n!");
  need(n <= 170, "Too big");
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
}
function nCr(n: number, r: number) {
  whole(n, "nCr"); whole(r, "nCr");
  if (r > n) return 0;
  r = Math.min(r, n - r);
  let v = 1;
  for (let k = 1; k <= r; k++) v = (v * (n - r + k)) / k;
  return Math.round(v);
}
function nPr(n: number, r: number) {
  whole(n, "nPr"); whole(r, "nPr");
  if (r > n) return 0;
  let v = 1;
  for (let k = 0; k < r; k++) v *= n - k;
  return v;
}
function gcd2(a: number, b: number): number {
  need(Number.isInteger(a) && Number.isInteger(b), "gcd and lcm need whole numbers");
  a = Math.abs(a); b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
function pow(a: number, b: number) {
  need(!(a === 0 && b < 0), "Can't divide by 0");
  if (a < 0 && !Number.isInteger(b)) {
    // (−8)^(1/3) = −2: an odd root of a negative is still real
    const inv = 1 / b, k = Math.round(inv);
    if (Math.abs(inv - k) < 1e-9 && k % 2 !== 0) return -Math.pow(-a, b);
    throw new CalcError("Not a real number");
  }
  return Math.pow(a, b);
}

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
function median(xs: number[]) { const s = sorted(xs), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function variance(xs: number[], sample: boolean) {
  need(!sample || xs.length > 1, "Needs at least 2 numbers");
  const m = mean(xs);
  return xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - (sample ? 1 : 0));
}
function mode(xs: number[]) {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) || 0) + 1);
  let best = xs[0], n = 0;
  for (const [v, k] of c) if (k > n || (k === n && v < best)) { best = v; n = k; }
  return best;
}

// Simpson's rule on 2000 steps: plenty for school and first-year integrals.
function integrate(f: (x: number) => number, a: number, b: number) {
  const n = 2000, h = (b - a) / n;
  let s = f(a) + f(b);
  for (let k = 1; k < n; k++) s += f(a + k * h) * (k % 2 ? 4 : 2);
  return (s * h) / 3;
}

function run(n: Node, env: Env): number {
  switch (n.k) {
    case "n": return n.v;
    case "ans": return env.ans;
    case "x": need(env.x !== undefined, "x only works in Graph, Equations, deriv, integral, sigma and prod"); return env.x!;
    case "neg": return -run(n.a, env);
    case "bin": {
      const a = run(n.a, env), b = run(n.b, env);
      if (n.op === "+") return a + b;
      if (n.op === "-") return a - b;
      if (n.op === "*") return a * b;
      if (n.op === "/") { need(b !== 0, "Can't divide by 0"); return a / b; }
      return pow(a, b);
    }
    case "post": {
      const a = run(n.a, env);
      if (n.op === "!") return fact(a);
      if (n.op === "%") return a / 100;
      if (n.op === "²") return a * a;
      if (n.op === "³") return a * a * a;
      if (n.op === "°") return env.angle === "deg" ? a : a * RAD; // 30° means degrees, even in Rad
      need(a !== 0, "Can't divide by 0");
      return 1 / a;
    }
    case "fn": return call(n.f, n.args, env);
  }
}

function call(f: string, args: Node[], env: Env): number {
  if (ARITY[f] === "lazy") {
    const fx = (x: number) => run(args[0], { ...env, x });
    const a = run(args[1], env);
    if (f === "deriv") {
      const h = 1e-5 * Math.max(1, Math.abs(a));
      return (fx(a - 2 * h) - 8 * fx(a - h) + 8 * fx(a + h) - fx(a + 2 * h)) / (12 * h);
    }
    const b = run(args[2], env);
    if (f === "integral") return integrate(fx, a, b);
    need(Number.isInteger(a) && Number.isInteger(b), `${f} counts whole steps: ${f}(x², 1, 10)`);
    need(Math.abs(b - a) <= 1e6, "Too many steps");
    let r = f === "sigma" ? 0 : 1;
    for (let k = a; k <= b; k++) r = f === "sigma" ? r + fx(k) : r * fx(k);
    return r;
  }
  const v = args.map((a) => run(a, env));
  const x = v[0], A = env.angle;
  switch (f) {
    case "sin": return sinA(x, A);
    case "cos": return cosA(x, A);
    case "tg": case "tan": { const c = cosA(x, A); need(Math.abs(c) > 1e-15, "tg is undefined here (cos = 0)"); return sinA(x, A) / c; }
    case "ctg": case "cot": { const s = sinA(x, A); need(Math.abs(s) > 1e-15, "ctg is undefined here (sin = 0)"); return cosA(x, A) / s; }
    case "sec": { const c = cosA(x, A); need(Math.abs(c) > 1e-15, "sec is undefined here"); return 1 / c; }
    case "csc": { const s = sinA(x, A); need(Math.abs(s) > 1e-15, "csc is undefined here"); return 1 / s; }
    case "arcsin": case "asin": need(x >= -1 && x <= 1, "arcsin needs a number from −1 to 1"); return toA(Math.asin(x), A);
    case "arccos": case "acos": need(x >= -1 && x <= 1, "arccos needs a number from −1 to 1"); return toA(Math.acos(x), A);
    case "arctg": case "atan": return toA(Math.atan(x), A);
    case "arcctg": case "acot": return toA(Math.PI / 2 - Math.atan(x), A);
    case "sinh": return Math.sinh(x);
    case "cosh": return Math.cosh(x);
    case "tanh": return Math.tanh(x);
    case "arsinh": return Math.asinh(x);
    case "arcosh": need(x >= 1, "arcosh needs a number ≥ 1"); return Math.acosh(x);
    case "artanh": need(x > -1 && x < 1, "artanh needs a number between −1 and 1"); return Math.atanh(x);
    case "ln": need(x > 0, "ln needs a number above 0"); return Math.log(x);
    case "log": need(x > 0, "log needs a number above 0"); return Math.log10(x);
    case "logb": need(x > 0 && x !== 1, "The base must be above 0 and not 1"); need(v[1] > 0, "log needs a number above 0"); return Math.log(v[1]) / Math.log(x);
    case "exp": return Math.exp(x);
    case "sqrt": case "√": need(x >= 0, "No square root of a negative (in real numbers)"); return Math.sqrt(x);
    case "cbrt": case "∛": return Math.cbrt(x);
    case "root": need(x !== 0, "A 0th root doesn't exist"); return pow(v[1], 1 / x);
    case "abs": return Math.abs(x);
    case "floor": return Math.floor(x);
    case "ceil": return Math.ceil(x);
    case "round": return Math.round(x);
    case "sign": return Math.sign(x);
    case "frac": return x - Math.trunc(x);
    case "nCr": return nCr(x, v[1]);
    case "nPr": return nPr(x, v[1]);
    case "gcd": return v.reduce(gcd2);
    case "lcm": return v.reduce((a, b) => (a === 0 || b === 0 ? 0 : Math.abs(a * b) / gcd2(a, b)));
    case "mod": need(v[1] !== 0, "Can't divide by 0"); return ((x % v[1]) + v[1]) % v[1];
    case "div": need(v[1] !== 0, "Can't divide by 0"); return Math.floor(x / v[1]);
    case "mean": return mean(v);
    case "median": return median(v);
    case "mode": return mode(v);
    case "sd": return Math.sqrt(variance(v, true));
    case "psd": return Math.sqrt(variance(v, false));
    case "var": return variance(v, true);
    case "pvar": return variance(v, false);
    case "sum": return v.reduce((a, b) => a + b, 0);
    case "min": return Math.min(...v);
    case "max": return Math.max(...v);
    case "count": return v.length;
    case "rand": return Math.random();
    case "randint": return Math.floor(x + Math.random() * (v[1] - x + 1));
  }
  throw new CalcError(`I don't know ${f}`);
}

// 12 significant digits hide float noise (0.1 + 0.2 = 0.3)
const tidy = (v: number) => (v === 0 ? 0 : Number(v.toPrecision(12)));

export function evalNode(n: Node, env: Env): number {
  const v = run(n, env);
  if (!Number.isFinite(v)) throw new CalcError(Number.isNaN(v) ? "Not a real number" : "Too big");
  return tidy(v);
}

export function evaluate(src: string, env: Env): number {
  return evalNode(parse(src), env);
}

// f(x) from text: "x^2 − 3", or "2x + 1 = 5" (meaning 2x + 1 − 5)
export function fnOf(src: string, angle: Angle, ans = 0): (x: number) => number {
  const sides = src.split("=");
  need(sides.length <= 2, "Only one “=” please");
  const l = parse(sides[0]);
  const r = sides.length === 2 ? parse(sides[1]) : null;
  return (x: number) => run(l, { angle, ans, x }) - (r ? run(r, { angle, ans, x }) : 0);
}

// ---------- showing numbers ----------

const SUP: Record<string, string> = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };

// 1234.5 → "1234.5"; 0.0000123 → "1.23 × 10⁻⁵" (scientific for very big and very small)
export function show(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e12 || a < 1e-6) {
    const [m, e] = v.toExponential(9).split("e");
    return `${m.replace(/\.?0+$/, "")} × 10${e.replace("+", "").split("").map((c) => SUP[c] || c).join("")}`;
  }
  return String(tidy(v)).replace("-", "−");
}

// The closest fraction p/q with q ≤ maxQ, if it matches v to 1e-9.
export function fraction(v: number, maxQ = 10000): [number, number] | null {
  if (!Number.isFinite(v)) return null;
  const sign = v < 0 ? -1 : 1;
  let x = Math.abs(v), h0 = 0, h1 = 1, k0 = 1, k1 = 0;
  for (let n = 0; n < 40; n++) {
    const a = Math.floor(x);
    [h0, h1] = [h1, a * h1 + h0];
    [k0, k1] = [k1, a * k1 + k0];
    if (k1 > maxQ) return null;
    if (Math.abs(h1 / k1 - Math.abs(v)) < 1e-9 * Math.max(1, Math.abs(v))) return [sign * h1, k1];
    const f = x - a;
    if (f < 1e-12) break;
    x = 1 / f;
  }
  return null;
}

const fr = (p: number, q: number, tail = "") => {
  const s = p < 0 ? "−" : "";
  p = Math.abs(p);
  if (q === 1) return `${s}${p === 1 && tail ? "" : p}${tail}`;
  return `${s}${p === 1 && tail ? "" : p}${tail}/${q}`;
};

// An exact form when there is a simple one: 0.75 → "3/4", 1.0471975512 → "π/3",
// 0.707106781187 → "√2/2". Nothing when the decimal is already the whole story.
export function exact(v: number): string {
  if (!Number.isFinite(v) || Number.isInteger(v) || Math.abs(v) > 1e9 || Math.abs(v) < 1e-9) return "";
  const f = fraction(v, 1000);
  if (f) {
    const [p, q] = f;
    const whole = Math.trunc(p / q), rest = Math.abs(p % q);
    return whole !== 0 ? `${fr(p, q)} = ${whole < 0 ? "−" : ""}${Math.abs(whole)} ${rest}/${q}` : fr(p, q);
  }
  const pi = fraction(v / Math.PI, 100);
  if (pi) return fr(pi[0], pi[1], "π");
  // √n/q: v² is a simple fraction
  const sq = fraction(v * v, 1000);
  if (sq) {
    const [p, q] = sq; // v = √(p/q) = √(p·q)/q
    let inside = p * q, out = 1;
    for (let k = 2; k * k <= inside; k++) while (inside % (k * k) === 0) { inside /= k * k; out *= k; }
    if (inside > 1 && inside < 10000) {
      const g = gcd2(out, q), o = out / g, d = q / g;
      const s = v < 0 ? "−" : "";
      return `${s}${o === 1 ? "" : o}√${inside}${d === 1 ? "" : "/" + d}`;
    }
  }
  return "";
}

// ---------- equations ----------

export interface Root { re: number; im: number }
const r = (re: number, im = 0): Root => ({ re: tidy(re), im: tidy(im) });

export function showRoot(z: Root) {
  if (Math.abs(z.im) < 1e-12) return show(z.re);
  const im = `${show(Math.abs(z.im))}i`;
  return Math.abs(z.re) < 1e-12 ? `${z.im < 0 ? "−" : ""}${im}` : `${show(z.re)} ${z.im < 0 ? "−" : "+"} ${im}`;
}

// ax² + bx + c = 0
export function quadratic(a: number, b: number, c: number): { D: number; roots: Root[] } {
  if (a === 0) {
    need(b !== 0, c === 0 ? "Every x works (0 = 0)" : "No solution");
    return { D: NaN, roots: [r(-c / b)] };
  }
  const D = b * b - 4 * a * c;
  if (Math.abs(D) < 1e-14) return { D: 0, roots: [r(-b / (2 * a))] };
  if (D > 0) {
    const s = Math.sqrt(D);
    return { D, roots: [r((-b - s) / (2 * a)), r((-b + s) / (2 * a))].sort((p, q) => p.re - q.re) };
  }
  const s = Math.sqrt(-D) / (2 * Math.abs(a));
  return { D, roots: [r(-b / (2 * a), -s), r(-b / (2 * a), s)] };
}

// ax³ + bx² + cx + d = 0: one real root by Newton, then the quadratic left over.
export function cubic(a: number, b: number, c: number, d: number): Root[] {
  if (a === 0) return quadratic(b, c, d).roots;
  const f = (x: number) => ((a * x + b) * x + c) * x + d;
  const df = (x: number) => (3 * a * x + 2 * b) * x + c;
  // a real root always exists: bracket it, then bisect + Newton
  let lo = -1, hi = 1;
  while (f(lo) * f(hi) > 0 && hi < 1e12) { lo *= 2; hi *= 2; }
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2;
    if (f(lo) * f(m) <= 0) hi = m; else lo = m;
  }
  let x = (lo + hi) / 2;
  for (let k = 0; k < 20; k++) { const d1 = df(x); if (d1 === 0) break; x -= f(x) / d1; }
  // divide out (x − root): a x² + (b + a·x) x + (c + (b + a·x)·x)
  const B = b + a * x, C = c + B * x;
  const rest = quadratic(a, B, C).roots;
  const all = [r(x), ...rest];
  // a double root shows once
  return all.filter((z, i) => all.findIndex((w) => near(w.re, z.re) && near(w.im, z.im)) === i).sort((p, q) => p.re - q.re || p.im - q.im);
}

// A·x = b by Gaussian elimination. "none" or "many" when the determinant is 0.
export function system(A: number[][], b: number[]): { det: number; x: number[] | null; kind: "one" | "none" | "many" } {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  let det = 1;
  for (let col = 0; col < n; col++) {
    let p = col;
    for (let k = col + 1; k < n; k++) if (Math.abs(M[k][col]) > Math.abs(M[p][col])) p = k;
    if (Math.abs(M[p][col]) < 1e-12) { det = 0; break; }
    if (p !== col) { [M[p], M[col]] = [M[col], M[p]]; det = -det; }
    det *= M[col][col];
    for (let k = col + 1; k < n; k++) {
      const f = M[k][col] / M[col][col];
      for (let j = col; j <= n; j++) M[k][j] -= f * M[col][j];
    }
  }
  if (det === 0) {
    // rank test: a row of zeros with a non-zero right side means no solution
    const E = A.map((row, i) => [...row, b[i]]);
    const rank = (m: number[][], w: number) => {
      const R = m.map((row) => row.slice(0, w));
      let rk = 0;
      for (let col = 0; col < w && rk < R.length; col++) {
        let p = rk;
        for (let k = rk; k < R.length; k++) if (Math.abs(R[k][col]) > Math.abs(R[p][col])) p = k;
        if (Math.abs(R[p][col]) < 1e-10) continue;
        [R[p], R[rk]] = [R[rk], R[p]];
        for (let k = rk + 1; k < R.length; k++) { const f = R[k][col] / R[rk][col]; for (let j = col; j < w; j++) R[k][j] -= f * R[rk][j]; }
        rk++;
      }
      return rk;
    };
    return { det: 0, x: null, kind: rank(E, n) < rank(E, n + 1) ? "none" : "many" };
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = tidy(s / M[i][i]);
  }
  return { det: tidy(det), x, kind: "one" };
}

// Every real x in [lo, hi] where f(x) = 0: scan for sign changes, then bisect.
export function solveAny(f: (x: number) => number, lo = -100, hi = 100, N = 20000): number[] {
  const safe = (x: number) => { try { const y = f(x); return Number.isFinite(y) ? y : NaN; } catch { return NaN; } };
  const h = (hi - lo) / N;
  const out: number[] = [];
  let x0 = lo, y0 = safe(lo);
  for (let k = 1; k <= N; k++) {
    const x1 = lo + k * h, y1 = safe(x1);
    if (y0 === 0) out.push(x0);
    else if (Number.isFinite(y0) && Number.isFinite(y1) && y0 * y1 < 0) {
      let a = x0, b = x1, fa = y0;
      for (let j = 0; j < 80; j++) { const m = (a + b) / 2, fm = safe(m); if (fa * fm <= 0) b = m; else { a = m; fa = fm; } }
      const z = (a + b) / 2;
      // a jump (like tg at 90°) is not a root
      if (Math.abs(safe(z)) < 1e-6 * Math.max(1, Math.abs(y0), Math.abs(y1))) out.push(z);
    }
    x0 = x1; y0 = y1;
    if (out.length > 30) break;
  }
  if (Number.isFinite(y0) && y0 === 0) out.push(x0);
  return out.map(tidy).filter((z, i, a) => a.findIndex((w) => Math.abs(w - z) < 1e-7) === i);
}

// Base conversion for informatics: whole numbers in 2, 8, 10 and 16.
export function bases(n: number): { b: number; s: string }[] {
  need(Number.isInteger(n) && Math.abs(n) < 2 ** 53, "Bases need a whole number");
  return [2, 8, 10, 16].map((b) => ({ b, s: (n < 0 ? "−" : "") + Math.abs(n).toString(b).toUpperCase() }));
}

// Prime factors: 360 → "2³ · 3² · 5"
export function factorize(n: number): string {
  need(Number.isInteger(n) && n >= 2 && n < 1e15, "Factors need a whole number ≥ 2");
  const parts: string[] = [];
  for (let p = 2; p * p <= n; p++) {
    let k = 0;
    while (n % p === 0) { n /= p; k++; }
    if (k) parts.push(k > 1 ? `${p}${String(k).split("").map((c) => SUP[c]).join("")}` : String(p));
  }
  if (n > 1) parts.push(String(n));
  return parts.join(" · ");
}

// Degrees as degrees, minutes and seconds: 30.5 → 30°30′0″
export function dms(v: number): string {
  const s = v < 0 ? "−" : "";
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.floor((a - d) * 60);
  let sec = Math.round(((a - d) * 60 - m) * 60 * 100) / 100;
  if (sec >= 60) { sec = 0; m++; }
  if (m >= 60) { m = 0; d++; }
  return `${s}${d}°${m}′${sec}″`;
}
