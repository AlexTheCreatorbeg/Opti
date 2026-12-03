"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalcError, CONSTANTS, bases, cubic, dms, evaluate, exact, factorize, fnOf, quadratic, show, showRoot, solveAny, system,
  type Angle,
} from "@/lib/calc";
import { lsGet, lsSet } from "@/lib/storage";

// A calculator on its own layer for doing exercises: it opens next to the tutor in Solve
// and floats over the solution. Three parts:
//   Calculate: a scientific calculator, school to university (trig, logs, nCr, stats,
//              derivatives, integrals, sums, physics constants), with exact answers (3/4, π/3, √2/2).
//   Equations: quadratic, cubic, 2×2 and 3×3 systems, and any equation in x.
//   Graph:     y = f(x), one or two functions, with zeros and crossing points.

const KEY = "opti-calc"; // Deg/Rad, kept on this device
const ERR = (e: unknown) => (e instanceof CalcError ? e.message : "Can't work this out");

// [on the key, what it types, what it does: shown as a hint after pressing]
type K = [string, string, string?];
const CATS: { id: string; name: string; keys: K[] }[] = [
  { id: "main", name: "Main", keys: [
    ["sin", "sin(", "sine"], ["cos", "cos(", "cosine"], ["tg", "tg(", "tangent"], ["ctg", "ctg(", "cotangent"], ["π", "π"],
    ["x²", "²"], ["x³", "³"], ["xʸ", "^", "power: 2^10"], ["√", "√(", "square root"], ["∛", "∛(", "cube root"],
    ["ʸ√x", "root(", "root(n, x): the n-th root of x, e.g. root(4, 81) = 3"], ["1/x", "⁻¹", "1 divided by the number"], ["ln", "ln(", "natural log, base e"], ["log", "log(", "log base 10"], ["e", "e", "e = 2.71828…"],
  ] },
  { id: "trig", name: "Trig", keys: [
    ["sin⁻¹", "arcsin(", "arcsin: the angle whose sine is…"], ["cos⁻¹", "arccos(", "arccos"], ["tg⁻¹", "arctg(", "arctg"], ["ctg⁻¹", "arcctg(", "arcctg"], ["°", "°", "degrees: 30° works even in Rad"],
    ["sec", "sec(", "1/cos"], ["csc", "csc(", "1/sin"], ["sinh", "sinh(", "hyperbolic sine"], ["cosh", "cosh(", "hyperbolic cosine"], ["tanh", "tanh(", "hyperbolic tangent"],
    ["sinh⁻¹", "arsinh(", "inverse hyperbolic sine"], ["cosh⁻¹", "arcosh(", "inverse hyperbolic cosine"], ["tanh⁻¹", "artanh(", "inverse hyperbolic tangent"], ["π", "π"], ["|x|", "abs(", "absolute value"],
  ] },
  { id: "alg", name: "Algebra", keys: [
    ["logₐb", "logb(", "logb(a, b): log of b with base a, e.g. logb(2, 8) = 3"], ["eˣ", "e^(", "e to the power"], ["10ˣ", "10^(", "10 to the power"], ["n!", "!", "factorial: 5! = 120"], ["%", "%", "percent: 20% = 0.2"],
    ["nCr", "nCr(", "nCr(n, r): combinations, e.g. nCr(5, 2) = 10"], ["nPr", "nPr(", "nPr(n, r): arrangements, e.g. nPr(5, 2) = 20"], ["gcd", "gcd(", "greatest common divisor: gcd(12, 18) = 6"], ["lcm", "lcm(", "least common multiple: lcm(4, 6) = 12"], ["mod", "mod(", "mod(a, b): remainder of a ÷ b"],
    ["|x|", "abs(", "absolute value"], ["⌊x⌋", "floor(", "round down"], ["⌈x⌉", "ceil(", "round up"], ["round", "round(", "round to a whole number"], ["÷ whole", "div(", "div(a, b): whole part of a ÷ b"],
  ] },
  { id: "stats", name: "Stats", keys: [
    ["mean", "mean(", "average: mean(2, 4, 9)"], ["median", "median(", "middle value: median(3, 1, 7)"], ["mode", "mode(", "most common value"], ["min", "min(", "smallest"], ["max", "max(", "largest"],
    ["s", "sd(", "standard deviation of a sample: sd(2, 4, 4, 5)"], ["σₓ", "psd(", "standard deviation of a whole population"], ["s²", "var(", "variance of a sample"], ["σ²", "pvar(", "variance of a whole population"], ["Σ", "sum(", "sum of the numbers"],
    ["n", "count(", "how many numbers"], ["rand", "rand", "random number from 0 to 1"], ["randint", "randint(", "randint(a, b): random whole number from a to b"], ["nCr", "nCr(", "nCr(n, r): combinations"], ["n!", "!", "factorial"],
  ] },
  { id: "calc", name: "Calculus", keys: [
    ["d/dx", "deriv(", "deriv(f, a): the derivative of f at x = a, e.g. deriv(x^3, 2) = 12"], ["∫", "integral(", "integral(f, a, b): area under f from a to b, e.g. integral(x^2, 0, 3) = 9"], ["Σ", "sigma(", "sigma(f, a, b): f(a) + … + f(b), e.g. sigma(x^2, 1, 10) = 385"], ["Π", "prod(", "prod(f, a, b): f(a) · … · f(b)"], ["x", "x", "the variable x"],
    ["x²", "²"], ["xʸ", "^"], ["√", "√("], ["eˣ", "e^("], ["ln", "ln("],
    ["sin", "sin("], ["cos", "cos("], ["tg", "tg("], ["|x|", "abs("], ["π", "π"],
  ] },
  { id: "const", name: "Constants", keys: CONSTANTS.map(([n, v, what]) => [n, n, `${n} = ${show(v)}: ${what}`] as K) },
];

const NUMPAD: [string, string, string][] = [
  ["7", "7", ""], ["8", "8", ""], ["9", "9", ""], ["÷", "÷", "op"], ["⌫", "⌫", "op"],
  ["4", "4", ""], ["5", "5", ""], ["6", "6", ""], ["×", "×", "op"], ["AC", "AC", "clr"],
  ["1", "1", ""], ["2", "2", ""], ["3", "3", ""], ["−", "−", "op"], ["(", "(", "op"],
  ["0", "0", ""], [".", ".", ""], ["×10ˣ", "ᴇ", "op"], ["+", "+", "op"], [")", ")", "op"],
  ["Ans", "Ans", "op"], [",", ",", "op"], ["(−)", "−", "op"], ["x", "x", "op"], ["=", "=", "eq"],
];
const NAMES: Record<string, string> = { "⌫": "Delete", AC: "Clear all", "−": "Minus", "×": "Times", "÷": "Divided by", "+": "Plus", "=": "Equals", "×10ˣ": "Times ten to the power", "(−)": "Negative", ",": "Comma, between numbers in a function" };

interface Line { expr: string; res: string; v: number }
type Tab = "calc" | "eq" | "graph";

const ICON = <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></svg>;
export const CALC_ICON = ICON;

export default function Calculator({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("calc");
  const [angle, setAngle] = useState<Angle>("deg");
  const [ans, setAns] = useState(0);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null); // null: docked by the tutor button
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device after mount
    setAngle(lsGet<{ deg?: boolean } | null>(KEY, null)?.deg === false ? "rad" : "deg");
  }, []);
  useEffect(() => { if (open) boxRef.current?.focus({ preventScroll: true }); }, [open]);

  function down(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("button") || innerWidth <= 560) return;
    const r = boxRef.current!.getBoundingClientRect();
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current, el = boxRef.current;
    if (!d || !el) return;
    const w = el.offsetWidth, vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
    setPos({ x: Math.min(Math.max(e.clientX - d.dx, 8), vw - w - 8), y: Math.min(Math.max(e.clientY - d.dy, 8), vh - 60) });
  }
  const up = () => { drag.current = null; };

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); onClose(); }
  }

  return (
    <div className={"calc" + (pos ? "" : " docked") + (tab !== "calc" ? " wide" : "")} ref={boxRef} hidden={!open} role="dialog" aria-label="Calculator" tabIndex={-1} onKeyDown={onKey}
      style={pos ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto" } : undefined}>
      <div className="calchead" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title="Drag to move">
        {ICON}
        <div className="calctabs" role="tablist" aria-label="Calculator mode">
          {([["calc", "Calculate"], ["eq", "Equations"], ["graph", "Graph"]] as [Tab, string][]).map(([t, n]) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{n}</button>
          ))}
        </div>
        <button type="button" className="calcmode" aria-label={angle === "deg" ? "Degrees: switch to radians" : "Radians: switch to degrees"} title="Angles in degrees or radians"
          onClick={() => { const a = angle === "deg" ? "rad" : "deg"; setAngle(a); lsSet(KEY, { deg: a === "deg" }); }}>
          <span className={angle === "deg" ? "on" : ""}>Deg</span><span className={angle === "rad" ? "on" : ""}>Rad</span>
        </button>
        <button type="button" className="calcx" aria-label="Close the calculator" title="Close (Esc)" onClick={onClose}>×</button>
      </div>
      <div className="calcbody">
        <div hidden={tab !== "calc"}><CalcPad angle={angle} ans={ans} setAns={setAns} active={open && tab === "calc"} /></div>
        {tab === "eq" && <Equations angle={angle} ans={ans} />}
        {tab === "graph" && <Graph angle={angle} ans={ans} />}
      </div>
    </div>
  );
}

// ---------- Calculate ----------

function CalcPad({ angle, ans, setAns, active }: { angle: Angle; ans: number; setAns: (v: number) => void; active: boolean }) {
  const [pieces, setPieces] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  const [cat, setCat] = useState("main");
  const [hint, setHint] = useState("");
  const [more, setMore] = useState(false);
  const exprRef = useRef<HTMLDivElement>(null);
  const src = pieces.join("");

  useEffect(() => { const el = exprRef.current; if (el) el.scrollLeft = el.scrollWidth; }, [pieces]);

  const preview = (() => {
    if (done || !src || err) return "";
    try { return show(evaluate(src, { angle, ans })); } catch { return ""; }
  })();
  const last = done ? lines[lines.length - 1] : null;

  function equals() {
    if (!src) return;
    try {
      const v = evaluate(src, { angle, ans });
      const open = (src.match(/\(/g) || []).length - (src.match(/\)/g) || []).length;
      const full = src + ")".repeat(Math.max(0, open));
      setLines((l) => l.concat({ expr: full, res: show(v), v }).slice(-4));
      setAns(v);
      setPieces([full]);
      setDone(true);
      setErr("");
      setMore(false);
    } catch (e) { setErr(ERR(e)); }
  }

  function press(add: string, help = "") {
    if (add === "=") return equals();
    setErr("");
    setHint(help);
    if (add === "AC") { setPieces([]); setDone(false); setHint(""); return; }
    if (add === "⌫") { setPieces((p) => (done ? [] : p.slice(0, -1))); setDone(false); return; }
    let cur = pieces;
    if (done) {
      // after =: an operator carries on from the answer, anything else starts over
      cur = /^([+−×÷^²³!%°ᴇ,]|⁻¹)$/.test(add) ? ["Ans"] : [];
      setDone(false);
    }
    setPieces(cur.concat(add));
  }

  function reuse(v: number) {
    const s = String(v).replace("e+", "ᴇ").replace("e-", "ᴇ−").replace(/^-/, "−");
    setErr("");
    setPieces((p) => (done ? [] : p).concat(s));
    setDone(false);
  }

  // Typing on a computer keyboard: digits, + − * / ^ ( ) , . and letters (sin, nCr…).
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || !t.closest?.(".calc") || /INPUT|TEXTAREA/.test(t.tagName)) return;
      if (t.tagName === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
      const map: Record<string, string> = { "*": "×", "/": "÷", ":": "÷", "-": "−", Enter: "=", "=": "=", Backspace: "⌫", Delete: "AC" };
      const k = map[e.key] || (e.key.length === 1 && /[0-9a-zA-Z+^().,!%]/.test(e.key) ? e.key : "");
      if (!k) return;
      e.preventDefault();
      press(k);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  });

  const v = last?.v;
  const exactForm = v !== undefined ? exact(v) : "";
  const keys = CATS.find((c) => c.id === cat)!.keys;
  return (
    <>
      <div className="calcscreen" aria-live="polite">
        {(done ? lines.slice(0, -1) : lines).slice(-3).length > 0 && (
          <ul className="calclines">
            {(done ? lines.slice(0, -1) : lines).slice(-3).map((l, i) => (
              <li key={l.expr + i}><button type="button" title="Use this answer" onClick={() => reuse(l.v)}><span>{l.expr}</span> <b>= {l.res}</b></button></li>
            ))}
          </ul>
        )}
        <div className="calcexpr" ref={exprRef}>{src || <span className="ph">0</span>}{done && " ="}</div>
        <div className={"calcres" + (done ? " big" : "") + (err ? " bad" : "")}>{err || (done ? last?.res : preview) || " "}</div>
        {done && v !== undefined && (
          <div className="calcextra">
            {exactForm && <span className="exact">= {exactForm}</span>}
            <button type="button" className="linkbtn" aria-expanded={more} onClick={() => setMore((m) => !m)}>{more ? "Less" : "More about it"}</button>
          </div>
        )}
        {done && more && v !== undefined && <MoreAbout v={v} angle={angle} />}
        {!done && hint && !err && <p className="calchint">{hint}</p>}
      </div>

      <div className="calccats" role="tablist" aria-label="Function keys">
        {CATS.map((c) => <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}
      </div>
      <div className={"calckeys fns" + (cat === "const" ? " consts" : "")}>
        {keys.map(([label, add, help], i) => (
          <button key={cat + i} type="button" className="k fn" title={help || label} aria-label={help ? `${label}: ${help}` : label} onClick={() => press(add, help)}>{label}</button>
        ))}
      </div>
      <div className="calckeys">
        {NUMPAD.map(([label, add, cls]) => (
          <button key={label} type="button" className={"k " + (cls || "num")} aria-label={NAMES[label] || label} onClick={() => press(add)}>{label}</button>
        ))}
      </div>
    </>
  );
}

function MoreAbout({ v, angle }: { v: number; angle: Angle }) {
  const rows: [string, string][] = [];
  const ex = exact(v);
  if (ex) rows.push(["Exact", ex]);
  rows.push(["Rounded", `${Math.round(v * 100) / 100} (2 d.p.) · ${Number(v.toPrecision(3))} (3 s.f.)`]);
  if (!Number.isInteger(v)) rows.push([angle === "deg" ? "As an angle" : "In degrees", dms(angle === "deg" ? v : (v * 180) / Math.PI)]);
  else if (angle === "rad") rows.push(["In degrees", dms((v * 180) / Math.PI)]);
  if (Number.isInteger(v) && Math.abs(v) < 2 ** 53) {
    if (v >= 2) rows.push(["Prime factors", factorize(v)]);
    for (const { b, s } of bases(v)) if (b !== 10) rows.push([`Base ${b}`, s]);
  }
  return (
    <dl className="calcmore">
      {rows.map(([k, s]) => <div key={k}><dt>{k}</dt><dd>{s}</dd></div>)}
    </dl>
  );
}

// ---------- Equations ----------

type EqKind = "quad" | "cubic" | "sys2" | "sys3" | "any";
const EQS: { id: EqKind; name: string }[] = [
  { id: "quad", name: "ax² + bx + c = 0" },
  { id: "cubic", name: "ax³ + bx² + cx + d = 0" },
  { id: "sys2", name: "2 equations, x and y" },
  { id: "sys3", name: "3 equations, x, y, z" },
  { id: "any", name: "Any equation in x" },
];

// What the boxes start with: x² − 3x + 2 = 0, and a system with 1s on the diagonal.
const DEF: Record<string, string> = { a: "1", b: "-3", c: "2", d: "0", eq: "x^2 = 2", lo: "-100", hi: "100", m00: "1", m11: "1", m22: "1" };

function Equations({ angle, ans }: { angle: Angle; ans: number }) {
  const [kind, setKind] = useState<EqKind>("quad");
  const [vals, setVals] = useState<Record<string, string>>({});
  const [out, setOut] = useState<{ lines: string[]; err: string } | null>(null);
  const val = (k: string) => vals[k] ?? DEF[k] ?? "0";
  const num = (k: string) => evaluate(val(k) || "0", { angle, ans });
  const set = (k: string, s: string) => { setVals((v) => ({ ...v, [k]: s })); setOut(null); };

  function solve() {
    try {
      const lines: string[] = [];
      if (kind === "quad") {
        const { D, roots } = quadratic(num("a"), num("b"), num("c"));
        if (!Number.isNaN(D)) lines.push(`D = b² − 4ac = ${show(D)}`);
        if (D < 0) lines.push("D < 0: no real roots. Complex roots:");
        roots.forEach((z, i) => lines.push(`x${roots.length > 1 ? "₁₂₃"[i] : ""} = ${showRoot(z)}${!z.im && exact(z.re) ? `  (= ${exact(z.re)})` : ""}`));
        const a = num("a"), b = num("b"), c = num("c");
        if (a !== 0) { const x0 = -b / (2 * a); lines.push(`Vertex: (${show(x0)}; ${show(a * x0 * x0 + b * x0 + c)})`); }
      } else if (kind === "cubic") {
        cubic(num("a"), num("b"), num("c"), num("d")).forEach((z, i) => lines.push(`x${"₁₂₃"[i]} = ${showRoot(z)}`));
      } else if (kind === "sys2" || kind === "sys3") {
        const n = kind === "sys2" ? 2 : 3;
        const vars = ["x", "y", "z"].slice(0, n);
        const A = vars.map((_, i) => vars.map((__, j) => num(`m${i}${j}`)));
        const b = vars.map((_, i) => num(`r${i}`));
        const s = system(A, b);
        lines.push(`Determinant = ${show(s.det)}`);
        if (s.kind === "none") lines.push("No solution: the equations contradict each other.");
        else if (s.kind === "many") lines.push("Infinitely many solutions: the equations say the same thing.");
        else s.x!.forEach((x, i) => lines.push(`${vars[i]} = ${show(x)}${exact(x) ? `  (= ${exact(x)})` : ""}`));
      } else {
        const f = fnOf(val("eq"), angle, ans);
        const lo = num("lo"), hi = num("hi");
        if (!(hi > lo)) throw new CalcError("“to” must be bigger than “from”");
        const xs = solveAny(f, lo, hi);
        if (!xs.length) lines.push(`No real solution between ${show(lo)} and ${show(hi)}.`);
        else xs.forEach((x, i) => lines.push(`x${xs.length > 1 ? subN(i + 1) : ""} = ${show(x)}${exact(x) ? `  (= ${exact(x)})` : ""}`));
      }
      setOut({ lines, err: "" });
    } catch (e) { setOut({ lines: [], err: ERR(e) }); }
  }

  const box = (k: string, label: string) => (
    <label className="eqin"><span>{label}</span><input value={val(k)} onChange={(e) => set(k, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") solve(); }} spellCheck={false} autoComplete="off" /></label>
  );
  const sysRows = (n: number) => {
    const vars = ["x", "y", "z"].slice(0, n);
    return vars.map((_, i) => (
      <div key={i} className="eqrow">
        {vars.map((v, j) => <span key={v} className="eqterm">{box(`m${i}${j}`, "")}<i>{v}{j < n - 1 ? " +" : ""}</i></span>)}
        <i>=</i>{box(`r${i}`, "")}
      </div>
    ));
  };

  return (
    <div className="calceq">
      <div className="eqkinds">
        {EQS.map((q) => <button key={q.id} type="button" className="fchip" aria-pressed={kind === q.id} onClick={() => { setKind(q.id); setOut(null); }}>{q.name}</button>)}
      </div>
      <div className="eqform">
        {kind === "quad" && <div className="eqrow">{box("a", "a")}{box("b", "b")}{box("c", "c")}</div>}
        {kind === "cubic" && <div className="eqrow">{box("a", "a")}{box("b", "b")}{box("c", "c")}{box("d", "d")}</div>}
        {kind === "sys2" && sysRows(2)}
        {kind === "sys3" && sysRows(3)}
        {kind === "any" && (
          <>
            <label className="eqin wide"><span>Equation</span><input value={val("eq")} onChange={(e) => set("eq", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") solve(); }} placeholder="e.g. 2^x = 10 or sin(x) = 0.5" spellCheck={false} autoComplete="off" /></label>
            <div className="eqrow">{box("lo", "x from")}{box("hi", "to")}</div>
          </>
        )}
        <p className="calchint">Boxes take numbers or sums too: 1/3, √2, 2π, sin(30).</p>
        <button type="button" className="btn" onClick={solve}>Solve</button>
      </div>
      {out && (
        <div className={"eqout" + (out.err ? " bad" : "")} aria-live="polite">
          {out.err ? <p>{out.err}</p> : out.lines.map((l, i) => <p key={i}>{l}</p>)}
        </div>
      )}
    </div>
  );
}
const subN = (n: number) => String(n).split("").map((c) => "₀₁₂₃₄₅₆₇₈₉"[+c]).join("");

// ---------- Graph ----------

const COLORS = ["#1570D6", "#D95926"];

function Graph({ angle, ans }: { angle: Angle; ans: number }) {
  const [fs, setFs] = useState(["x^2 - 2x - 3", ""]);
  const [view, setView] = useState({ cx: 0, cy: 0, span: 20 }); // span: width in x units
  const [hover, setHover] = useState<number | null>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);

  const funcs: ({ f: (x: number) => number } | { err: string } | null)[] = fs.map((s) => {
    if (!s.trim()) return null;
    try { const f = fnOf(s, angle, ans); f(0.123); return { f }; } catch (e) { return { err: ERR(e) }; }
  });
  const safe = (f: (x: number) => number, x: number) => { try { const y = f(x); return Number.isFinite(y) ? y : NaN; } catch { return NaN; } };

  useEffect(() => {
    const c = cvs.current;
    if (!c) return;
    const W = c.clientWidth, H = c.clientHeight, dpr = devicePixelRatio || 1;
    c.width = W * dpr; c.height = H * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const sx = W / view.span, x0 = view.cx - view.span / 2, yspan = H / sx, y0 = view.cy - yspan / 2;
    const px = (x: number) => (x - x0) * sx, py = (y: number) => H - (y - y0) * sx;
    // grid on a 1-2-5 step
    const raw = view.span / 10, mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
    g.lineWidth = 1; g.font = "11px Inter, system-ui, sans-serif"; g.fillStyle = "#6B7380";
    for (let x = Math.ceil(x0 / step) * step; x <= x0 + view.span; x += step) {
      g.strokeStyle = Math.abs(x) < step / 2 ? "#9AA3AF" : "#EEF0F3";
      g.beginPath(); g.moveTo(px(x), 0); g.lineTo(px(x), H); g.stroke();
      if (Math.abs(x) > step / 2) g.fillText(String(Number(x.toPrecision(6))), px(x) + 3, Math.min(Math.max(py(0) + 13, 13), H - 4));
    }
    for (let y = Math.ceil(y0 / step) * step; y <= y0 + yspan; y += step) {
      g.strokeStyle = Math.abs(y) < step / 2 ? "#9AA3AF" : "#EEF0F3";
      g.beginPath(); g.moveTo(0, py(y)); g.lineTo(W, py(y)); g.stroke();
      if (Math.abs(y) > step / 2) g.fillText(String(Number(y.toPrecision(6))), Math.min(Math.max(px(0) + 4, 4), W - 40), py(y) - 3);
    }
    funcs.forEach((fn, k) => {
      if (!fn || !("f" in fn)) return;
      g.strokeStyle = COLORS[k]; g.lineWidth = 2.2; g.beginPath();
      let pen = false, lastY = 0;
      for (let i = 0; i <= W; i++) {
        const y = safe(fn.f, x0 + i / sx);
        const Y = py(y);
        if (!Number.isFinite(y) || (pen && Math.abs(Y - lastY) > H * 2)) { pen = false; continue; }
        if (pen) g.lineTo(i, Y); else g.moveTo(i, Y);
        pen = true; lastY = Y;
      }
      g.stroke();
    });
    if (hover !== null) {
      g.strokeStyle = "rgba(16,24,40,.25)"; g.lineWidth = 1; g.setLineDash([4, 4]);
      g.beginPath(); g.moveTo(px(hover), 0); g.lineTo(px(hover), H); g.stroke(); g.setLineDash([]);
      funcs.forEach((fn, k) => {
        if (!fn || !("f" in fn)) return;
        const y = safe(fn.f, hover);
        if (!Number.isFinite(y)) return;
        g.fillStyle = COLORS[k]; g.beginPath(); g.arc(px(hover), py(y), 4, 0, 7); g.fill();
      });
    }
  });

  const toX = (e: React.PointerEvent) => {
    const r = cvs.current!.getBoundingClientRect();
    return view.cx - view.span / 2 + ((e.clientX - r.left) / r.width) * view.span;
  };
  function pdown(e: React.PointerEvent) {
    dragRef.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy };
    e.currentTarget.setPointerCapture(e.pointerId);
    setHover(toX(e));
  }
  function pmove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (d && e.buttons) {
      const k = view.span / cvs.current!.clientWidth;
      setView((v) => ({ ...v, cx: d.cx - (e.clientX - d.x) * k, cy: d.cy + (e.clientY - d.y) * k }));
    } else setHover(toX(e));
  }
  const zoom = (f: number) => setView((v) => ({ ...v, span: Math.min(Math.max(v.span * f, 1e-3), 1e6) }));

  // zeros and crossings inside the view
  const x0 = view.cx - view.span / 2, x1 = view.cx + view.span / 2;
  const notes: string[] = [];
  funcs.forEach((fn, k) => {
    if (!fn || !("f" in fn)) return;
    const z = solveAny(fn.f, x0, x1, 2000).slice(0, 6);
    notes.push(`y${subN(k + 1)} = 0 at x = ${z.length ? z.map(show).join("; ") : "none in view"}`);
  });
  const [a, b] = funcs;
  if (a && b && "f" in a && "f" in b) {
    const z = solveAny((x) => a.f(x) - b.f(x), x0, x1, 2000).slice(0, 6);
    notes.push(`y₁ = y₂ at ${z.length ? z.map((x) => `(${show(x)}; ${show(safe(a.f, x))})`).join(", ") : "no point in view"}`);
  }

  return (
    <div className="calcgraph">
      {fs.map((s, k) => {
        const fn = funcs[k];
        return (
          <label key={k} className="eqin wide gfn">
            <span style={{ color: COLORS[k] }}>y{subN(k + 1)} =</span>
            <input value={s} onChange={(e) => setFs((cur) => cur.map((c, j) => (j === k ? e.target.value : c)))} placeholder={k ? "a second function (optional)" : "e.g. x^2 − 4 or sin(x)"} spellCheck={false} autoComplete="off" />
            {fn && "err" in fn && <em className="bad">{fn.err}</em>}
          </label>
        );
      })}
      <div className="gwrap">
        <canvas ref={cvs} className="gcanvas" onPointerDown={pdown} onPointerMove={pmove} onPointerUp={() => { dragRef.current = null; }} onPointerLeave={() => setHover(null)}
          onWheel={(e) => zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15)} aria-label="Graph: drag to move, use + and − to zoom" />
        <div className="gzoom">
          <button type="button" aria-label="Zoom in" onClick={() => zoom(1 / 1.5)}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => zoom(1.5)}>−</button>
          <button type="button" aria-label="Reset the view" title="Reset" onClick={() => setView({ cx: 0, cy: 0, span: 20 })}>⟲</button>
        </div>
      </div>
      {hover !== null && (
        <p className="gread">x = {show(Number(hover.toPrecision(4)))}{funcs.map((fn, k) => (fn && "f" in fn && Number.isFinite(safe(fn.f, hover)) ? `   y${subN(k + 1)} = ${show(Number(safe(fn.f, hover).toPrecision(5)))}` : "")).join("")}</p>
      )}
      {notes.map((n) => <p key={n} className="gnote">{n}</p>)}
      <p className="calchint">Drag to move, scroll or +/− to zoom. Angles use {angle === "deg" ? "degrees" : "radians"} (switch at the top).</p>
    </div>
  );
}
