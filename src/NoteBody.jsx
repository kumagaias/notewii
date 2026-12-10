/** Render a note body, turning [[Note title]] into links to existing notes. */
export function NoteBody({ body, notes, onOpenNote }) {
  const byTitle = new Map(notes.map((note) => [note.title.toLowerCase(), note]));
  const parts = body.split(/(\[\[[^[\]\n]{1,160}\]\])/g);
  return <p className="note-body">{parts.map((part, index) => {
    const match = part.match(/^\[\[([^[\]\n]{1,160})\]\]$/);
    if (!match) return part;
    const target = byTitle.get(match[1].trim().toLowerCase());
    return target
      ? <button key={index} type="button" className="wiki-link" onClick={() => onOpenNote(target.id)}>{match[1]}</button>
      : <span key={index} className="wiki-link wiki-link-missing" title="No note has this title yet">{match[1]}</span>;
  })}</p>;
}
