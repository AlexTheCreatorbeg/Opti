// Turns the Markdown Claude writes (with $...$ and $$...$$ LaTeX) into Notion
// blocks, so saved notes and tasks read like hand-made Notion pages.

type Annot = { bold?: boolean; italic?: boolean; code?: boolean };
export type RichItem =
  | { type: "text"; text: { content: string }; annotations?: Annot }
  | { type: "equation"; equation: { expression: string }; annotations?: Annot };
export type NBlock = { type: string; [k: string]: unknown };

const MAX = 1900; // Notion caps one rich text item at 2000 characters

function pushText(out: RichItem[], s: string, a: Annot) {
  for (let i = 0; i < s.length; i += MAX) {
    const content = s.slice(i, i + MAX);
    out.push(Object.keys(a).length ? { type: "text", text: { content }, annotations: { ...a } } : { type: "text", text: { content } });
  }
}

// Inline Markdown: **bold**, *italic*, `code`, $maths$.
export function inline(src: string, a: Annot = {}): RichItem[] {
  const out: RichItem[] = [];
  const re = /(\$\$[^$]+\$\$|\$[^$\n]+\$|\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) pushText(out, src.slice(last, m.index), a);
    const t = m[0];
    if (t.startsWith("$$")) out.push({ type: "equation", equation: { expression: t.slice(2, -2).trim() } });
    else if (t.startsWith("$")) out.push({ type: "equation", equation: { expression: t.slice(1, -1).trim() } });
    else if (t.startsWith("**")) out.push(...inline(t.slice(2, -2), { ...a, bold: true }));
    else if (t.startsWith("`")) pushText(out, t.slice(1, -1), { ...a, code: true });
    else out.push(...inline(t.slice(1, -1), { ...a, italic: true }));
    last = m.index + t.length;
  }
  if (last < src.length) pushText(out, src.slice(last), a);
  return out;
}

const rt = (type: string, text: string, extra: Record<string, unknown> = {}): NBlock => ({ type, [type]: { rich_text: inline(text), ...extra } });

interface Line { indent: number; text: string }

function parse(lines: Line[]): NBlock[] {
  const out: NBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const { indent, text } = lines[i];
    const t = text.trim();
    if (!t) { i++; continue; }

    // Fenced code
    if (t.startsWith("```")) {
      const lang = t.slice(3).trim() || "plain text";
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].text.trim().startsWith("```")) body.push(lines[i++].text);
      i++;
      out.push({ type: "code", code: { rich_text: [{ type: "text", text: { content: body.join("\n").slice(0, MAX) } }], language: lang } });
      continue;
    }

    // Display maths: $$...$$ on one line, or opened on one line and closed later
    if (t.startsWith("$$")) {
      const expr = t.slice(2);
      if (expr.trimEnd().endsWith("$$") && expr.trim().length > 2) {
        const end = expr.lastIndexOf("$$");
        const rest = expr.slice(end + 2).trim();
        out.push({ type: "equation", equation: { expression: expr.slice(0, end).trim() } });
        if (rest) out.push(rt("paragraph", rest));
        i++;
        continue;
      }
      const body = [expr];
      i++;
      while (i < lines.length && !lines[i].text.includes("$$")) body.push(lines[i++].text);
      if (i < lines.length) body.push(lines[i].text.slice(0, lines[i].text.indexOf("$$")));
      i++;
      out.push({ type: "equation", equation: { expression: body.join("\n").trim() } });
      continue;
    }

    // Tables
    if (t.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].text.trim().startsWith("|")) {
        const row = lines[i].text.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
        if (!row.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(row);
        i++;
      }
      const width = Math.max(...rows.map((r) => r.length));
      out.push({
        type: "table",
        table: {
          table_width: width,
          has_column_header: true,
          has_row_header: false,
          children: rows.map((r) => ({ type: "table_row", table_row: { cells: Array.from({ length: width }, (_, k) => inline(r[k] || "")) } })),
        },
      });
      continue;
    }

    const h = t.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push(rt("heading_" + Math.min(h[1].length, 3), h[2])); i++; continue; }
    if (/^(-{3,}|\*{3,})$/.test(t)) { out.push({ type: "divider", divider: {} }); i++; continue; }
    if (t.startsWith(">")) { out.push(rt("quote", t.replace(/^>\s?/, ""))); i++; continue; }

    const li = t.match(/^([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      const type = /\d/.test(li[1]) ? "numbered_list_item" : "bulleted_list_item";
      const todo = li[2].match(/^\[( |x|X)\]\s+(.*)$/);
      i++;
      const kids: Line[] = [];
      while (i < lines.length && (lines[i].indent > indent || (!lines[i].text.trim() && i + 1 < lines.length && lines[i + 1].indent > indent))) kids.push(lines[i++]);
      const children = kids.length ? parse(kids) : [];
      const b = todo ? rt("to_do", todo[2], { checked: todo[1] !== " " }) : rt(type, li[2]);
      if (children.length) (b[b.type] as Record<string, unknown>).children = children;
      out.push(b);
      continue;
    }

    // Paragraph: consecutive plain lines
    const para = [t];
    i++;
    while (i < lines.length && lines[i].text.trim() && !/^(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||```|\$\$)/.test(lines[i].text.trim())) para.push(lines[i++].text.trim());
    out.push(rt("paragraph", para.join("\n")));
  }
  return out;
}

export function mdToBlocks(md: string): NBlock[] {
  const lines = String(md || "").replace(/\r/g, "").split("\n").map((l) => {
    const ws = l.match(/^\s*/)![0].replace(/\t/g, "  ");
    return { indent: ws.length, text: l };
  });
  return parse(lines);
}
