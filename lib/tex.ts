// Cleans up the LaTeX that AI text comes with, so MathJax can typeset it.
// The AI sometimes writes \\frac (escaped twice), \( \) or \[ \], a lone $,
// `$x$` in backticks, or plain \frac{a}{b} with no $ at all. Every piece of
// maths comes back wrapped in $...$ (or $$...$$ for display maths) and is
// handed to keep(), which swaps it for a placeholder so Markdown leaves it alone.

// A backslash command, x^2 or b_{n}: something that is surely maths.
const TEXY = /\\[a-zA-Z]+|[A-Za-z0-9)}]\s*[\^_]\s*[{A-Za-z0-9(+-]/;
// Words that may sit between two maths words and belong to them (=, +, 3, x, (n+1)).
const JOINER = /^(?:[=<>+\-−–*/·×:≤≥≠≈|,.()[\]{}]+|[A-Za-z]|[0-9]+(?:[.,][0-9]+)?|\([^\s()]*\))$/;

export function fixTex(text: string, keep: (m: string) => string, inline = false): string {
  let s = String(text ?? "");
  // \\frac → \frac. A real line break (\\ ) is followed by a space or a newline, so it stays.
  s = s.replace(/\\\\(?=[a-zA-Z()[\]{}])/g, "\\");
  // `$x$` and `\frac{a}{b}` in backticks are maths, not code.
  s = s.replace(/`\$([^`]+?)\$`/g, (_m, x) => "$" + x + "$");
  s = s.replace(/`([^`\n]*\\[a-zA-Z]+[^`\n]*)`/g, (_m, x) => "$" + x + "$");

  const disp = (x: string) => keep(inline ? "$" + x.trim() + "$" : "$$" + x.trim() + "$$");
  const inl = (x: string) => keep("$" + x.trim() + "$");
  s = s
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, x) => disp(x))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, x) => disp(x))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, x) => inl(x))
    .replace(/\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\1\}/g, (m) => disp(m))
    .replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_m, pre, x) => pre + inl(x));
  // A $ left without its pair: drop it, the maths around it is found below.
  s = s.replace(/(^|[^\\])\$/g, "$1");
  return wrapBare(s, inl);
}

// Finds maths written with no $ and wraps it. Words are split on spaces outside
// braces, so \frac{a + b}{c} stays one word; maths words next to each other,
// with =, + or numbers between them, become one formula.
function wrapBare(s: string, inl: (x: string) => string): string {
  if (!TEXY.test(s.replace(/@@M\d+@@/g, ""))) return s;
  return s.split("\n").map((line) => {
    if (!TEXY.test(line.replace(/@@M\d+@@/g, ""))) return line;
    const words: { w: string; sp: string }[] = [];
    let w = "", depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      if (/\s/.test(ch) && depth === 0) {
        let sp = ch;
        while (i + 1 < line.length && /\s/.test(line[i + 1])) sp += line[++i];
        words.push({ w, sp });
        w = "";
      } else w += ch;
    }
    words.push({ w, sp: "" });

    const isMath = words.map(({ w }) => !/@@M\d+@@/.test(w) && TEXY.test(w) && !/^https?:/.test(w));
    const out: string[] = [];
    let end = -1; // last word of the formula before
    for (let i = 0; i < words.length; ) {
      if (!isMath[i]) { out.push(words[i].w + words[i].sp); i++; continue; }
      // "q = \frac{1}{2}": a one-letter name and = just before belong to the formula.
      let a = i;
      if (a - 2 > end && /^[=<>≤≥≠≈]$/.test(words[a - 1].w) && /^[A-Za-z]$/.test(words[a - 2].w)) { out.splice(-2); a -= 2; }
      // Grow the formula over joiner words while another maths word follows.
      let j = i;
      for (let k = i + 1; k < words.length; k++) {
        if (isMath[k]) j = k;
        else if (!JOINER.test(words[k].w)) break;
      }
      // = 5 or + 1 straight after the last maths word belongs to it too.
      while (j + 2 < words.length && /^[=<>+\-−–≤≥≠≈]$/.test(words[j + 1].w) && /^[0-9A-Za-z.,()]+$/.test(words[j + 2].w)) j += 2;
      let body = words.slice(a, j + 1).map((x, k) => x.w + (k < j - a ? x.sp : "")).join("");
      // Sentence punctuation and **bold** marks around the formula stay outside it.
      const lead = body.match(/^[*]+/)?.[0] ?? "";
      const tail = body.match(/[*.,;:!?]+$/)?.[0] ?? "";
      body = body.slice(lead.length, body.length - tail.length);
      out.push(lead + inl(body) + tail + words[j].sp);
      i = j + 1;
      end = j;
    }
    return out.join("");
  }).join("\n");
}

// Plain text for aria-labels and titles: the maths without its markup.
export function plainTex(text: string): string {
  return String(text ?? "")
    .replace(/\\\\(?=[a-zA-Z])/g, "\\")
    .replace(/\\[()[\]]|\$/g, "")
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)")
    .replace(/\\(cdot|times)/g, "·")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
