"use client";

import DOMPurify from "dompurify";
import { marked } from "marked";
import { useEffect, useRef } from "react";

interface MathJaxApi {
  startup?: { promise?: Promise<unknown> };
  typesetPromise?: (els: Element[]) => Promise<unknown>;
  typesetClear?: (els: Element[]) => void;
}
declare global {
  interface Window {
    MathJax?: MathJaxApi;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Markdown with LaTeX kept out of marked's hands, then typeset by MathJax.
// inline: one line of text, no paragraphs (labels, chips, headings).
export function renderMath(el: HTMLElement, text: string, inline = false) {
  const maths: string[] = [];
  const keep = (m: string) => {
    maths.push(m);
    return "@@M" + (maths.length - 1) + "@@";
  };
  const s = String(text)
    .replace(/\$`([^`]+?)`\$/g, (_m, x) => "$" + x + "$")
    .replace(/\$\$([\s\S]+?)\$\$/g, keep)
    .replace(/\\\[([\s\S]+?)\\\]/g, keep)
    .replace(/\\\(([\s\S]+?)\\\)/g, keep)
    .replace(/(^|[^\\$])\$([^$\n]+?)\$/g, (_m, pre, x) => pre + keep("$" + x + "$"));
  const html = DOMPurify.sanitize(inline ? marked.parseInline(s, { async: false }) : marked.parse(s, { breaks: true, async: false }));
  el.innerHTML = html.replace(/@@M(\d+)@@/g, (_m, i) => esc(maths[+i]));
  if (!el.isConnected) return;
  const run = () => {
    const mj = window.MathJax;
    if (!mj?.typesetPromise || !el.isConnected) return;
    try { mj.typesetClear?.([el]); } catch {}
    mj.typesetPromise([el]).catch(() => {});
  };
  if (window.MathJax?.typesetPromise) run();
  else document.addEventListener("mathjax-ready", run, { once: true }); // fired by the config in layout.tsx
}

export default function Prose({ text, className = "prose" }: { text: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) renderMath(ref.current, text);
  }, [text]);
  return <div className={className} ref={ref} />;
}

// One line of text with maths, inside a heading, button or label.
export function Maths({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ref.current) renderMath(ref.current, text, true);
  }, [text]);
  return <span className={className} ref={ref} />;
}
