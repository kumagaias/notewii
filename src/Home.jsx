import { ArrowUpRight, Clock3, FileText, FolderCode, Heart, Plus, Search } from 'lucide-react';
import { useLocale, useT } from './i18n.js';
import { PageIcon, buildTree } from './PageTree.jsx';

const RECENT_COUNT = 4;

/** Every page, database row and database as one list of things that can be opened. */
export function openableItems(notes, databases) {
  return [...notes.map((note) => ({ ...note, kind: 'note' })), ...databases.map((database) => ({ ...database, kind: 'database' }))];
}

export const favoriteItems = (items) => items.filter((item) => item.favorite).sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));

/** Topbar heart: adds the open page to the sidebar and home favorites. */
export function FavoriteToggle({ item, onChange }) {
  const t = useT();
  if (!item) return null;
  const label = item.favorite ? t('removeFavorite') : t('addFavorite');
  return <button className={`icon-button favorite-toggle${item.favorite ? ' favorite-on' : ''}`} type="button" aria-pressed={item.favorite} aria-label={label} title={label}
    onClick={() => onChange(!item.favorite)}><Heart size={17} /></button>;
}

export function SidebarFavorites({ items, isActive, onOpen }) {
  const t = useT();
  if (!items.length) return null;
  return <section className="sidebar-favorites" aria-label={t('favorites')}>
    <h2><Heart size={14} /> {t('favorites')}</h2>
    <div>{items.map((item) => <button key={item.id} type="button" className={`page-row page-row-child${isActive(item) ? ' page-row-active' : ''}`} onClick={() => onOpen({ kind: item.kind, id: item.id })}>
      <PageIcon item={item} size={14} /><span className="page-name">{item.title || t('untitled')}</span>
    </button>)}</div>
  </section>;
}

export function HomeList({ items, empty, onOpen }) {
  const t = useT();
  if (!items.length) return <p className="muted-copy">{empty}</p>;
  return <ul className="home-list">{items.map((item) => <li key={item.id}><button type="button" onClick={() => onOpen({ kind: item.kind, id: item.id })}>
    <PageIcon item={item} /><span>{item.title || t('untitled')}</span><ArrowUpRight size={15} />
  </button></li>)}</ul>;
}

export function Home({ pages, notes, databases, onOpen, onSearch, onNewPage, onNewDatabase, onNewWorkspace }) {
  const t = useT();
  const locale = useLocale();
  const items = openableItems(notes, databases);
  const recent = [...items].sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')).slice(0, RECENT_COUNT);
  const day = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' });
  return <section className="home-page">
    <header className="home-head">
      <div><h1>{t('home')}</h1><p>{t('homeLede')}</p></div>
      <div className="home-actions">
        <button className="primary-button" type="button" onClick={onNewPage}><Plus size={16} /> {t('newPageButton')}</button>
        <button className="secondary-button" type="button" onClick={onNewDatabase}><Plus size={16} /> {t('newDatabase')}</button>
        <button className="secondary-button" type="button" aria-haspopup="dialog" onClick={onNewWorkspace}><FolderCode size={16} /> {t('newWorkspace')}</button>
      </div>
    </header>
    <div className="home-section-head"><h2><Clock3 size={18} /> {t('recentlyUpdated')}</h2><button className="text-button" type="button" onClick={onSearch}><Search size={15} /> {t('searchAllPages')}</button></div>
    {recent.length === 0 ? <p className="muted-copy">{t('homeEmpty')}</p> : <ul className="home-cards">{recent.map((item) => <li key={item.id}><button type="button" onClick={() => onOpen({ kind: item.kind, id: item.id })}>
      <span className="home-card-icon"><PageIcon item={item} size={17} /></span>
      <span className="home-card-text"><strong>{item.title || t('untitled')}</strong>{item.updatedAt && <small>{day.format(new Date(item.updatedAt))}</small>}</span>
      <ArrowUpRight size={15} />
    </button></li>)}</ul>}
    <div className="home-columns">
      <section><h2><Heart size={18} /> {t('favorites')}</h2><HomeList items={favoriteItems(items)} empty={t('noFavorites')} onOpen={onOpen} /></section>
      <section><h2><FileText size={18} /> {t('pages')}</h2><HomeList items={buildTree(pages, databases).get('') ?? []} empty={t('homeEmpty')} onOpen={onOpen} /></section>
    </div>
  </section>;
}
