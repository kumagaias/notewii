import { useState } from 'react';
import { FileText } from 'lucide-react';
import { Markdown } from './Markdown.jsx';
import { useT } from './i18n.js';

/** How a page connects, in words: the decision, evidence or page in between, or the direct link. */
export function connectionText(item, t) {
  const titles = item.viaTitles ?? [];
  if (!titles.length) return item.relationPath?.length ? t('directLink', { relation: t(`rel_${item.relationPath[0]}`) }) : '';
  return t('throughNode', { type: t(`type_${item.viaTypes[0]}`), title: titles.join(' › ') });
}

/**
 * Pages Relate finds connected to this one — by [[links]], database relations, or a shared
 * decision or piece of evidence — with how they connect. Shown under the page, like backlinks.
 */
export function RelatedPages({ context, notes, onOpenNote }) {
  const t = useT();
  const existing = new Set(notes.map((note) => note.id));
  const pages = (context?.items ?? []).filter((item) => item.type === 'Note' && existing.has(item.id)).slice(0, 8);
  if (!pages.length) return null;
  return <section className="related-pages" aria-label={t('connectedPages')}>
    <h2>{t('connectedPages')}</h2>
    <ul>{pages.map((page) => <li key={page.id}>
      <button type="button" onClick={() => onOpenNote(page.id)}><FileText size={15} /><span>{page.title}</span></button>
      <small>{connectionText(page, t)}</small>
    </li>)}</ul>
  </section>;
}

/**
 * The page body: Markdown is shown formatted, and clicking it (or Enter) switches to the plain
 * text so it can be edited. Leaving the text area shows the formatted page again.
 */
export function BodyEditor({ body, notes, onChange, onOpenNote, label, placeholder, editHint }) {
  const [editing, setEditing] = useState(false);
  if (editing || !body.trim()) {
    return <textarea className="page-body-input" aria-label={label} value={body} maxLength={12000} placeholder={placeholder} autoFocus={editing}
      onChange={(event) => onChange(event.target.value)} onBlur={() => setEditing(false)} onFocus={() => setEditing(true)} />;
  }
  // Not role="button": the formatted page holds its own links and buttons.
  return <div className="page-body-view" tabIndex={0} aria-description={editHint} title={editHint}
    onClick={(event) => { if (!event.target.closest('a, button')) setEditing(true); }}
    onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); setEditing(true); } }}>
    <Markdown text={body} notes={notes} onOpenNote={onOpenNote} />
  </div>;
}
