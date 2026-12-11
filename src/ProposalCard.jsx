import { TriangleAlert } from 'lucide-react';
import { ImpactPreview, useTypeName } from './Insights.jsx';
import { useT } from './i18n.js';
import { Markdown } from './Markdown.jsx';

/** A proposed database change: what will be created, added or filled in. */
function DatabaseChange({ proposal }) {
  const t = useT();
  const change = proposal.changes;
  const columns = change.newDatabase?.properties ?? change.addProperties ?? [];
  const rows = change.addRows ?? [];
  return <div className="proposal-db">
    <p className="proposal-note">{change.newDatabase ? t('dbNew', { title: change.newDatabase.title }) : t('dbChange', { title: proposal.databaseTitle ?? '' })}</p>
    {columns.length > 0 && <p>{t('dbColumns')}: {columns.map((column) => column.name).join(', ')}</p>}
    {rows.length > 0 && <><p>{t('dbRows', { count: rows.length })}</p>
      <ul className="proposal-db-rows">{rows.slice(0, 12).map((row, index) => <li key={index}><strong>{row.title}</strong>
        {Object.values(row.values ?? {}).filter((value) => typeof value === 'string').slice(0, 3).map((value, n) => <span key={n}>{value}</span>)}</li>)}</ul></>}
    {(change.updateRows ?? []).length > 0 && <p>{t('dbUpdates', { count: change.updateRows.length })}</p>}
  </div>;
}

export function ProposalCard({ proposal, note, onDecide, version }) {
  const t = useT();
  if (proposal.kind === 'database' || proposal.kind === 'page') {
    return <article className="proposal-card">
      <header className="proposal-head"><div><h2>{proposal.title}</h2></div></header>
      {proposal.kind === 'database' ? <DatabaseChange proposal={proposal} /> : <div className="proposal-db">
        <p className="proposal-note">{t(proposal.changes.parentId ? 'newSubpage' : 'newPage', { title: proposal.changes.title })}</p>
        <div className="proposal-new"><Markdown text={proposal.changes.body || ''} /></div>
      </div>}
      <div className="proposal-why"><h3>{t('whyChange')}</h3><p>{proposal.rationale}</p></div>
      <div className="proposal-actions"><button className="secondary-button" type="button" onClick={() => onDecide(proposal, 'reject')}>{t('reject')}</button><button className="primary-button" type="button" onClick={() => onDecide(proposal, 'approve')}>{t('approve')}</button></div>
    </article>;
  }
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
