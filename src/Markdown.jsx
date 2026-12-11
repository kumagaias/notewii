/**
 * A small Markdown renderer that builds React elements and never sets raw HTML, so note text
 * cannot inject markup or scripts. Covers what notes and agent replies use: headings, lists,
 * task items, quotes, code, rules, bold, italic, inline code, http(s) links and [[wiki links]].
 */
import { INLINE, parseBlocks, safeHref } from './markdown-parse.js';

function inline(text, ctx, keyPrefix) {
  const out = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${index++}`;
    if (token.startsWith('**') || token.startsWith('__')) out.push(<strong key={key}>{inline(token.slice(2, -2), ctx, key)}</strong>);
    else if (token.startsWith('`')) out.push(<code key={key}>{token.slice(1, -1)}</code>);
    else if (token.startsWith('[[')) {
      const title = token.slice(2, -2).trim();
      const target = ctx.findNote?.(title);
      out.push(target
        ? <button key={key} type="button" className="md-wiki" onClick={(event) => { event.stopPropagation(); ctx.onOpenNote(target.id); }}>{title}</button>
        : <span key={key} className="md-wiki md-wiki-missing">{title}</span>);
    } else if (token.startsWith('[')) {
      const [, label, href] = token.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
      const url = safeHref(href);
      out.push(url ? <a key={key} href={url} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()}>{inline(label, ctx, key)}</a> : token);
    } else out.push(<em key={key}>{inline(token.slice(1, -1), ctx, key)}</em>);
    last = match.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, notes = [], onOpenNote = () => {}, className = 'markdown' }) {
  const byTitle = new Map(notes.map((note) => [note.title.toLowerCase(), note]));
  const ctx = { onOpenNote, findNote: (title) => byTitle.get(title.toLowerCase()) };
  return <div className={className}>
    {parseBlocks(text).map((block, index) => {
      const key = `b${index}`;
      if (block.type === 'heading') { const Tag = `h${Math.min(block.level + 1, 5)}`; return <Tag key={key}>{inline(block.text, ctx, key)}</Tag>; }
      if (block.type === 'code') return <pre key={key}><code>{block.text}</code></pre>;
      if (block.type === 'rule') return <hr key={key} />;
      if (block.type === 'quote') return <blockquote key={key}>{block.text.split('\n').map((line, n) => <p key={n}>{inline(line, ctx, `${key}-${n}`)}</p>)}</blockquote>;
      if (block.type === 'list') {
        const Tag = block.ordered ? 'ol' : 'ul';
        return <Tag key={key} start={block.ordered && block.start !== 1 ? block.start : undefined}>
          {block.items.map((item, n) => <li key={n} className={item.checked === null ? undefined : 'md-task'}>
            {item.checked !== null && <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} aria-hidden="true" />}
            {inline(item.text, ctx, `${key}-${n}`)}
          </li>)}
        </Tag>;
      }
      return <p key={key}>{block.lines.flatMap((line, n) => (n ? [<br key={`br${n}`} />] : []).concat(inline(line, ctx, `${key}-${n}`)))}</p>;
    })}
  </div>;
}
