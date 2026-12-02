"use client";

import { Fragment, type ReactNode } from "react";

/**
 * Small, safe Markdown renderer for assistant answers (no HTML injection).
 * Supports headings, lists, bold/italic, inline code, code blocks, simple tables and [S1] citations.
 */
type Props = { text: string; onCite?: (id: string) => void; citable?: Set<string> };

function inline(text: string, keyBase: string, onCite?: (id: string) => void, citable?: Set<string>): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[S\d+\](?:\[S\d+\])*|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    const token = match[0];
    const key = `${keyBase}-${index++}`;
    if (token.startsWith("**")) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith("[S")) {
      const ids = token.match(/S\d+/g) || [];
      nodes.push(<span className="cite-group" key={key}>{ids.map((id) => citable && !citable.has(id)
        ? <span className="cite-chip cite-missing" key={id}>{id}</span>
        : <button type="button" className="cite-chip" key={id} onClick={() => onCite?.(id)} title={`উৎস ${id} দেখুন`}>{id.slice(1)}</button>)}</span>);
    } else nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    last = start + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export default function Markdown({ text, onCite, citable }: Props) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) { code.push(lines[i]); i += 1; }
      i += 1;
      blocks.push(<pre key={key++} className="md-code"><code>{code.join("\n")}</code></pre>);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      const content = inline(heading[2], `h${key}`, onCite, citable);
      blocks.push(level <= 2 ? <h3 key={key++}>{content}</h3> : <h4 key={key++}>{content}</h4>);
      i += 1;
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, "")); i += 1; }
      blocks.push(<blockquote className="md-callout" key={key++}>{quote.map((q, j) => <Fragment key={j}>{j > 0 && <br />}{inline(q, `q${key}${j}`, onCite, citable)}</Fragment>)}</blockquote>);
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i += 1;
      }
      const [head, ...body] = rows;
      blocks.push(<div className="md-table" key={key++}><table><thead><tr>{head.map((c, j) => <th key={j}>{inline(c, `th${key}${j}`, onCite, citable)}</th>)}</tr></thead><tbody>{body.map((row, r) => <tr key={r}>{row.map((c, j) => <td key={j}>{inline(c, `td${key}${r}${j}`, onCite, citable)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*•]\s+/).test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
        i += 1;
      }
      const children = items.map((item, j) => <li key={j}>{inline(item, `li${key}${j}`, onCite, citable)}</li>);
      blocks.push(ordered ? <ol key={key++}>{children}</ol> : <ul key={key++}>{children}</ul>);
      continue;
    }
    if (!line.trim()) { i += 1; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*>|\s*([-*•]|\d+[.)])\s+|\s*\|)/.test(lines[i])) { para.push(lines[i]); i += 1; }
    if (!para.length) { para.push(line); i += 1; }
    blocks.push(<p key={key++}>{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, `p${key}${j}`, onCite, citable)}</Fragment>)}</p>);
  }
  return <div className="markdown">{blocks}</div>;
}
