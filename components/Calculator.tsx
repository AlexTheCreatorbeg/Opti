"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalcError, evaluate, label, show } from "@/lib/calc";
import { lsGet, lsSet } from "@/lib/storage";

// A scientific calculator on its own layer: it floats above every page and sheet
// (Solve too), so a sum can be checked without leaving the exercise. Drag it by its
// header on a computer; on a phone it sits at the bottom of the screen. Degrees by
// default, like school maths and physics.

const KEY = "opti-calc"; // where it was left and Deg/Rad
interface Saved { x: number; y: number; deg: boolean }
interface Line { expr: string; res: string; v: number }

const vw = () => document.documentElement.clientWidth || innerWidth;
const vh = () => document.documentElement.clientHeight || innerHeight;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const W = 340;
const fit = (x: number, y: number) => ({ x: clamp(x, 8, vw() - W - 8), y: clamp(y, 8, vh() - 60) });

// [key on the button, what it adds, the key with 2nd on, what that adds, a class]
type K = [string, string, string?, string?, string?];
const KEYS: K[] = [
  ["sin", "sin(", "sin⁻¹", "arcsin(", "fn"], ["cos", "cos(", "cos⁻¹", "arccos(", "fn"], ["tg", "tg(", "tg⁻¹", "arctg(", "fn"], ["ctg", "ctg(", "|x|", "|x|(", "fn"], ["ln", "ln(", "eˣ", "e^(", "fn"],
  ["x²", "²", "x³", "³", "fn"], ["√", "√(", "∛", "∛(", "fn"], ["xʸ", "^", "1/x", "⁻¹", "fn"], ["log", "log(", "10ˣ", "10^(", "fn"], ["n!", "!", "%", "%", "fn"],
  ["2nd", "2nd", undefined, undefined, "fn sec"], ["(", "(", undefined, undefined, "fn"], [")", ")", undefined, undefined, "fn"], ["π", "π", "e", "e", "fn"], ["AC", "AC", undefined, undefined, "clr"],
  ["7", "7"], ["8", "8"], ["9", "9"], ["÷", "÷", undefined, undefined, "op"], ["⌫", "⌫", undefined, undefined, "op"],
  ["4", "4"], ["5", "5"], ["6", "6"], ["×", "×", undefined, undefined, "op"], ["×10ˣ", "E", undefined, undefined, "op"],
  ["1", "1"], ["2", "2"], ["3", "3"], ["−", "−", undefined, undefined, "op"], ["Ans", "Ans", undefined, undefined, "op"],
  ["0", "0"], [".", "."], ["(−)", "neg"], ["+", "+", undefined, undefined, "op"], ["=", "=", undefined, undefined, "eq"],
];
const NAMES: Record<string, string> = { "⌫": "Delete", "AC": "Clear all", "−": "Minus", "×": "Times", "÷": "Divided by", "+": "Plus", "=": "Equals", "xʸ": "To the power", "x²": "Squared", "√": "Square root", "×10ˣ": "Times ten to the power", "(−)": "Negative" };
// Pieces after which a new number starts a fresh sum (after =, a digit starts over).
const ENDS_VALUE = /^([0-9.)πe²³!%]|Ans|⁻¹)$/;

export default function Calculator({ open, launcher, onOpen, onClose }: {
  open: boolean;
  launcher: boolean; // the toolbar is hidden (a sheet like Solve is open): show a small button of its own
  onOpen: () => void;
  onClose: () => void;
}) {
  const [pieces, setPieces] = useState<string[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false); // just pressed =: the result is shown
  const [err, setErr] = useState("");
  const [ans, setAns] = useState(0);
  const [second, setSecond] = useState(false);
  const [deg, setDeg] = useState(true);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const exprRef = useRef<HTMLDivElement>(null);

  // Where it was left, and Deg/Rad, from this device.
  useEffect(() => {
    const s = lsGet<Saved | null>(KEY, null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this device after mount
    setDeg(s ? s.deg !== false : true);
    setPos(fit(s?.x ?? vw() - W - 24, s?.y ?? 96));
  }, []);
  const save = useCallback((p: { x: number; y: number } | null, d: boolean) => { if (p) lsSet(KEY, { ...p, deg: d }); }, []);
  useEffect(() => {
    const on = () => setPos((p) => (p ? fit(p.x, p.y) : p));
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  // Opening it puts the keyboard on it, so typing 2+2 and Enter works.
  useEffect(() => { if (open) boxRef.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => { const el = exprRef.current; if (el) el.scrollLeft = el.scrollWidth; }, [pieces]);

  const preview = (() => {
    if (done || !pieces.length || err) return "";
    try { return show(evaluate(pieces, { deg, ans })); } catch { return ""; }
  })();

  function equals() {
    if (!pieces.length) return;
    try {
      const v = evaluate(pieces, { deg, ans });
      const open = pieces.filter((p) => p.endsWith("(")).length - pieces.filter((p) => p === ")").length;
      const full = pieces.concat(Array(Math.max(0, open)).fill(")"));
      setLines((l) => l.concat({ expr: full.map(label).join(""), res: show(v), v }).slice(-4));
      setAns(v);
      setPieces(full);
      setDone(true);
      setErr("");
    } catch (e) {
      setErr(e instanceof CalcError ? e.message : "Can't work this out");
    }
  }

  function press(add: string) {
    if (add === "=") return equals();
    setErr("");
    if (add === "AC") { setPieces([]); setDone(false); return; }
    if (add === "⌫") { setPieces((p) => (done ? [] : p.slice(0, -1))); setDone(false); return; }
    let cur = pieces;
    if (done) {
      // after =: an operator carries on from the answer, anything else starts over
      cur = /^([+−×÷^²³!%E]|⁻¹)$/.test(add) ? ["Ans"] : [];
      setDone(false);
    }
    if (add === "neg") {
      // (−): makes the last number negative, or starts one
      const last = cur[cur.length - 1];
      add = !last || !ENDS_VALUE.test(last) ? "−" : "";
      if (!add) {
        let j = cur.length;
        while (j > 0 && /^[0-9.E]$/.test(cur[j - 1])) j--;
        const neg = cur[j - 1] === "−" && (j === 1 || !ENDS_VALUE.test(cur[j - 2] || ""));
        setPieces(neg ? cur.slice(0, j - 1).concat(cur.slice(j)) : cur.slice(0, j).concat("−", cur.slice(j)));
        setSecond(false);
        return;
      }
    }
    setPieces(cur.concat(add));
    setSecond(false);
  }

  // A past answer tapped: its number goes into the sum.
  function reuse(v: number) {
    const digits = String(v).replace("e+", "E").replace("e-", "E-").split("").map((c) => (c === "-" ? "−" : c));
    setErr("");
    setPieces((p) => (done ? [] : p).concat(digits));
    setDone(false);
    boxRef.current?.focus({ preventScroll: true });
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const map: Record<string, string> = { "*": "×", "x": "×", "/": "÷", ":": "÷", "-": "−", "+": "+", "^": "^", "(": "(", ")": ")", ".": ".", ",": ".", "!": "!", "%": "%", "Enter": "=", "=": "=", "Backspace": "⌫", "Delete": "AC", "p": "π", "e": "e", "s": "sin(", "c": "cos(", "t": "tg(", "l": "ln(", "r": "√(" };
    if (k === "Escape") { e.preventDefault(); e.nativeEvent.stopImmediatePropagation(); onClose(); return; }
    if ((e.target as HTMLElement).tagName === "BUTTON" && (k === "Enter" || k === " ")) return; // the focused key itself
    const add = /^[0-9]$/.test(k) ? k : map[k];
    if (!add) return;
    e.preventDefault();
    press(add);
  }

  function down(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("button") || !pos || vw() <= 560) return;
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (d) setPos(fit(e.clientX - d.dx, e.clientY - d.dy));
  }
  function up() {
    if (!drag.current) return;
    drag.current = null;
    save(pos, deg);
  }

  const shown = pieces.map(label).join("");
  const past = (done ? lines.slice(0, -1) : lines).slice(-3);
  return (<>
    {launcher && !open && (
      <button type="button" className="calcfab" aria-label="Open the calculator" title="Calculator" onClick={onOpen}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></svg>
      </button>
    )}
    <div
      className="calc"
      ref={boxRef}
      hidden={!open}
      role="dialog"
      aria-label="Calculator"
      tabIndex={-1}
      onKeyDown={onKey}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
    >
      <div className="calchead" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} title="Drag to move">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8.5 7h7M8.5 11.5h.01M12 11.5h.01M15.5 11.5h.01M8.5 15h.01M12 15h.01M15.5 15h.01M8.5 18h.01M12 18h.01M15.5 18h.01" /></svg>
        <b>Calculator</b>
        <button type="button" className="calcmode" aria-label={deg ? "Degrees: switch to radians" : "Radians: switch to degrees"} title="Angles in degrees or radians" onClick={() => { const d = !deg; setDeg(d); save(pos, d); }}>
          <span className={deg ? "on" : ""}>Deg</span><span className={deg ? "" : "on"}>Rad</span>
        </button>
        <button type="button" className="calcx" aria-label="Close the calculator" title="Close (Esc)" onClick={onClose}>×</button>
      </div>

      <div className="calcscreen" aria-live="polite">
        {past.length > 0 && (
          <ul className="calclines">
            {past.map((l, i) => (
              <li key={l.expr + i}>
                <button type="button" title="Use this answer" onClick={() => reuse(l.v)}>
                  <span>{l.expr}</span> <b>= {l.res}</b>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="calcexpr" ref={exprRef}>{shown || <span className="ph">0</span>}{done && " ="}</div>
        <div className={"calcres" + (done ? " big" : "") + (err ? " bad" : "")}>
          {err || (done ? lines[lines.length - 1]?.res : preview) || " "}
        </div>
      </div>

      <div className="calckeys">
        {KEYS.map(([a, addA, b, addB, cls], i) => {
          if (a === "2nd") return <button key={i} type="button" className={"k fn sec" + (second ? " on" : "")} aria-pressed={second} onClick={() => setSecond((s) => !s)} title="Second functions: inverse trig, eˣ, 10ˣ, e…">2nd</button>;
          const alt = second && b;
          const text = alt ? b! : a;
          return (
            <button key={i} type="button" className={"k " + (cls || "num") + (alt ? " alt" : "")} aria-label={NAMES[text] || text} onClick={() => press(alt ? addB! : addA)}>
              {text}
            </button>
          );
        })}
      </div>
    </div>
  </>);
}
