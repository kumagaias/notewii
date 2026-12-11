import { TriangleAlert } from 'lucide-react';
import { ImpactPreview, useTypeName } from './Insights.jsx';
import { useT } from './i18n.js';

export function ProposalCard({ proposal, note, onDecide, version }) {
  const t = useT();
  const typeName = useTypeName();
  const citations = proposal.citations ?? [];
  const titleChanges = proposal.proposedTitle && note && proposal.proposedTitle !== note.title;
  return <article className="proposal-card">
    <header className="proposal-head">
      <div><h2>{proposal.title}</h2><p className="proposal-note">{proposal.noteTitle}</p></div>
      {proposal.id === 'proposal-sample' && <span className="status-tag" title={t('sampleHint')}>{t('sample')}</span>}
    </header>
    {titleChanges && <p className="title-change">{t('titleChange')} {note.title} → {proposal.proposedTitle}</p>}
    <div className="proposal-grid">
      <div><h3>{t('currentNote')}</h3><p>{note?.body}</p></div>
      <div className="proposal-new"><h3>{t('proposed')}</h3><p>{proposal.proposedBody}</p></div>
    </div>
    <div className="proposal-why"><h3>{t('whyChange')}</h3><p>{proposal.rationale}</p></div>
    <div className="proposal-why"><h3>{t('evidenceTrail')}</h3>
      {citations.length === 0
        ? <p className="citation-warning"><TriangleAlert size={14} /> {t('noCitations')}</p>
        : <ul className="citation-list">{citations.map((citation) => <li key={citation.id}>
          <span className="node-type">{typeName(citation.type)}</span>
          <span>{citation.title}</span>
          {!citation.relationPath && <small className="citation-warning"><TriangleAlert size={12} /> {t('noLongerConnected')}</small>}
        </li>)}</ul>}
    </div>
    <ImpactPreview noteId={proposal.noteId} version={version} />
    <div className="proposal-actions"><button className="secondary-button" type="button" onClick={() => onDecide(proposal, 'reject')}>{t('reject')}</button><button className="primary-button" type="button" onClick={() => onDecide(proposal, 'approve')}>{t('approve')}</button></div>
  </article>;
}
