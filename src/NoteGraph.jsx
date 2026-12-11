import { useT } from './i18n.js';

const TYPE_COLORS = {
  Note: '#526d56', Decision: '#b48b53', Evidence: '#6a7fa3', Check: '#5f8f7a',
  Task: '#8a7aa8', Proposal: '#a75e52', ReviewDecision: '#7d8078', Result: '#7d8078',
};
const RING_RADIUS = [0, 115, 175, 205];
const VIEW = 480;


function shortLabel(text, max = 22) {
  const value = text ?? '';
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Radial tree layout: the note at the centre, each ring one relationship further away.
 * Items are ordered depth-first along their shortest path so children sit beside their parent,
 * and every item gets its own angle so labels do not stack.
 */
function layout(context) {
  const centre = VIEW / 2;
  const positions = new Map([[context.note.id, { x: centre, y: centre }]]);
  const children = new Map();
  for (const item of context.items) {
    const parent = item.nodePath?.[item.depth - 1] ?? context.note.id;
    children.set(parent, [...(children.get(parent) ?? []), item]);
  }
  const ordered = [];
  const visit = (id) => {
    for (const child of children.get(id) ?? []) {
      ordered.push(child);
      visit(child.id);
    }
  };
  visit(context.note.id);
  const placed = new Set(ordered.map((item) => item.id));
  ordered.push(...context.items.filter((item) => !placed.has(item.id)));
  ordered.forEach((item, index) => {
    const radius = RING_RADIUS[Math.min(item.depth, RING_RADIUS.length - 1)];
    const angle = -Math.PI / 2 + (index / ordered.length) * Math.PI * 2;
    positions.set(item.id, { x: centre + radius * Math.cos(angle), y: centre + radius * Math.sin(angle) });
  });
  return positions;
}

export function NoteGraph({ context, error, onOpenNote }) {
  const t = useT();
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!context || context.items.length === 0) return null;
  const positions = layout(context);
  return <figure className="note-graph-figure">
    <svg className="note-graph" viewBox={`0 0 ${VIEW} ${VIEW}`} role="img" aria-label={t('graphLabel', { count: context.items.length, title: context.note.title })}>
      {context.relationships.map((link, index) => {
        const from = positions.get(link.sourceId);
        const to = positions.get(link.targetId);
        if (!from || !to) return null;
        return <line key={`${link.sourceId}-${link.type}-${link.targetId}-${index}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="note-graph-edge"><title>{t(`rel_${link.type}`)}</title></line>;
      })}
      {[context.note, ...context.items].map((node) => {
        const point = positions.get(node.id);
        const isCentre = node.id === context.note.id;
        const type = isCentre ? 'Note' : node.type;
        const clickable = !isCentre && type === 'Note' && onOpenNote;
        return <g key={node.id} transform={`translate(${point.x} ${point.y})`} className={clickable ? 'note-graph-node clickable' : 'note-graph-node'} onClick={clickable ? () => onOpenNote(node.id) : undefined}>
          <circle r={isCentre ? 13 : 8} fill={TYPE_COLORS[type] ?? '#7d8078'} />
          <text y={isCentre ? -20 : 21} textAnchor="middle">{shortLabel(node.title, isCentre ? 28 : 20)}</text>
          <title>{`${t(`type_${type}`)}: ${node.title}`}</title>
        </g>;
      })}
    </svg>
    <figcaption className="graph-legend">{Object.entries(TYPE_COLORS).slice(0, 5).map(([type, color]) => <span key={type}><i style={{ background: color }} />{t(`type_${type}`)}</span>)}</figcaption>
  </figure>;
}
