import { ArrowRight, Link2, ThumbsDown, ThumbsUp, TriangleAlert } from 'lucide-react';
import { ImpactPreview } from './Insights.jsx';
import { relationLabel } from './NoteGraph.jsx';

export function ProposalCard({ proposal, note, onDecide, version }) {
  const citations = proposal.citations ?? [];
  const titleChanges = proposal.proposedTitle && note && proposal.proposedTitle !== note.title;
  return <article className="proposal-card">
    <div className="proposal-head"><div><div className="eyebrow">PROPOSED NOTE UPDATE</div><h2>{proposal.title}</h2></div><span className="status-tag status-waiting-approval">Pending</span></div>
    <div className="proposal-context"><span>Task</span><ArrowRight size={13} /><span>{proposal.noteTitle}</span><ArrowRight size={13} /><span>{citations.length} cited {citations.length === 1 ? 'source' : 'sources'}</span></div>
    {titleChanges && <p className="title-change"><strong>Title change:</strong> {note.title} <ArrowRight size={12} /> {proposal.proposedTitle}</p>}
    <div className="proposal-grid"><div><span className="field-label">CURRENT NOTE</span><p>{note?.body}</p></div><div><span className="field-label">PROPOSED</span><p>{proposal.proposedBody}</p></div></div>
    <div className="rationale"><strong>Why this change</strong><p>{proposal.rationale}</p></div>
    <div className="citations">
      <strong>Evidence trail from Relate</strong>
      {citations.length === 0
        ? <p className="citation-warning"><TriangleAlert size={14} /> The agent cited no connected evidence. Check the note before approving.</p>
        : <ul>{citations.map((citation) => <li key={citation.id}>
          <span className="node-type">{citation.type}</span>
          <span className="citation-title">{citation.title}</span>
          {citation.relationPath
            ? <small><Link2 size={12} /> {proposal.noteTitle} · {relationLabel(citation.relationPath)}</small>
            : <small className="citation-warning"><TriangleAlert size={12} /> No longer connected to this note</small>}
        </li>)}</ul>}
    </div>
    <ImpactPreview noteId={proposal.noteId} version={version} />
    <div className="proposal-actions"><button className="secondary-button" type="button" onClick={() => onDecide(proposal, 'reject')}><ThumbsDown size={15} /> Reject</button><button className="primary-button" type="button" onClick={() => onDecide(proposal, 'approve')}><ThumbsUp size={15} /> Approve update</button></div>
  </article>;
}
