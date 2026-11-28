/**
 * A tiny, safe markdown renderer for the legal pages. It builds React elements only (never raw HTML), so nothing in a
 * .md file can inject markup or script. Supported: # / ## / ### headings, paragraphs, - lists, 1. lists, pipe tables,
 * **bold**, *italic*, `code`, [links](https://… | mailto:… | #/route), and <!-- comments --> (dropped).
 */
import { Fragment, type ReactNode } from 'react';

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; head: string[]; rows: string[][] };

/** The placeholders the owner fills in before release. Anything else in {{…}} is a typo and the legal check says so. */
export const PLACEHOLDERS = ['{{LEGAL_NAME}}', '{{CONTACT_EMAIL}}', '{{COUNTRY}}', '{{EFFECTIVE_DATE}}'] as const;

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const isTableSep = (line: string) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line);

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', text: para.join(' ') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) {
      flush();
      blocks.push({ type: 'heading', level: h[1].length as 1 | 2 | 3, text: h[2].trim() });
      continue;
    }
    if (line.trim().startsWith('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const head = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(splitRow(lines[i++]));
      i--;
      blocks.push({ type: 'table', head, rows });
      continue;
    }
    const li = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (li) {
      flush();
      const ordered = !!li[2];
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^\s*(?:([-*])|(\d+)\.)\s+(.*)$/.exec(lines[i]);
        if (!m || !!m[2] !== ordered) break;
        items.push(m[3]);
        i++;
      }
      i--;
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}

/** Only http(s), mailto and in-app hash links are followed; anything else renders as plain text. */
export function safeHref(href: string): string | null {
  const h = href.trim();
  if (/^(https?:\/\/|mailto:|#\/)/i.test(h)) return h;
  return null;
}

const INLINE = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
const PLACEHOLDER = /(\{\{[A-Z_]+\}\})/g;

/** Plain text with any {{PLACEHOLDER}} marked, in dev builds only, so it cannot be missed. */
function withPlaceholders(text: string, key: string, highlight: boolean): ReactNode {
  if (!highlight) return text;
  return text.split(PLACEHOLDER).map((part, i) =>
    /^\{\{[A-Z_]+\}\}$/.test(part) ? (
      <mark key={`${key}-${i}`} data-placeholder="" className="rounded bg-warning px-1 font-mono text-on-status">
        {part}
      </mark>
    ) : (
      <Fragment key={`${key}-${i}`}>{part}</Fragment>
    ),
  );
}

export function renderInline(text: string, highlight: boolean, keyPrefix = 'i'): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(INLINE)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(withPlaceholders(text.slice(last, idx), `${keyPrefix}t${n}`, highlight));
    const key = `${keyPrefix}${n++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{renderInline(m[1], highlight, key)}</strong>);
    else if (m[2] !== undefined) out.push(<em key={key}>{renderInline(m[2], highlight, key)}</em>);
    else if (m[3] !== undefined) out.push(<code key={key} className="rounded bg-surface-raised px-1 font-mono text-[0.9em]">{m[3]}</code>);
    else {
      const href = safeHref(m[5]);
      out.push(
        href ? (
          <a key={key} href={href} className="text-accent underline underline-offset-2 hover:text-text">
            {renderInline(m[4], highlight, key)}
          </a>
        ) : (
          <Fragment key={key}>{m[4]}</Fragment>
        ),
      );
    }
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(withPlaceholders(text.slice(last), `${keyPrefix}e`, highlight));
  return out;
}

/** Renders one markdown document. `highlight` marks unfilled {{PLACEHOLDERS}} (pass true in dev builds). */
export function Markdown({ source, highlight = false }: { source: string; highlight?: boolean }) {
  const blocks = parseMarkdown(source);
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'heading':
            // The app shell already owns the page's <h1> (the route title), so a document's # is an <h2>, ## an <h3>, ### an <h4>.
            if (b.level === 1) return <h2 key={i} className="text-3xl font-bold text-text">{renderInline(b.text, highlight)}</h2>;
            if (b.level === 2) return <h3 key={i} className="mt-4 text-xl font-semibold text-text">{renderInline(b.text, highlight)}</h3>;
            return <h4 key={i} className="mt-2 text-base font-semibold text-text">{renderInline(b.text, highlight)}</h4>;
          case 'paragraph':
            return <p key={i}>{renderInline(b.text, highlight)}</p>;
          case 'list': {
            const Tag = b.ordered ? 'ol' : 'ul';
            return (
              <Tag key={i} className={`flex flex-col gap-1.5 pl-6 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
                {b.items.map((it, j) => (
                  <li key={j}>{renderInline(it, highlight)}</li>
                ))}
              </Tag>
            );
          }
          case 'table':
            return (
              <div key={i} className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                  <thead className="bg-surface">
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col" className="border-b border-border px-3 py-2 font-semibold text-text">
                          {renderInline(c, highlight)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-b border-border last:border-b-0">
                        {r.map((c, k) => (
                          <td key={k} className="px-3 py-2 align-top">
                            {renderInline(c, highlight)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}
