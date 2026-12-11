/** Turn [[Note title]] in a note body into links to existing notes. Used under the editor as a preview. */
export function WikiLinks({ body, notes, onOpenNote, label }) {
  const byTitle = new Map(notes.map((note) => [note.title.toLowerCase(), note]));
  const targets = [...new Set([...body.matchAll(/\[\[([^[\]\n]{1,160})\]\]/g)].map((match) => match[1].trim().toLowerCase()))]
    .map((title) => byTitle.get(title)).filter(Boolean);
  if (!targets.length) return null;
  return <nav className="wiki-links" aria-label={label}>
    {targets.map((note) => <button key={note.id} type="button" className="wiki-link" onClick={() => onOpenNote(note.id)}>{note.title}</button>)}
  </nav>;
}
