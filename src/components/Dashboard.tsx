import { useMemo, useState } from 'react';
import { useStore } from '../lib/useStore';
import { computeStats, money } from '../lib/stats';
import { go } from '../lib/useHash';
import { demoImport } from '../lib/demo';
import { mergeImport } from '../lib/importer';
import { CollectionTile, Ring, Stat } from './ui';
import type { Collection } from '../lib/types';

export function Dashboard({ onNew, onCheckSets, catalogBusy }: { onNew: () => void; onCheckSets: () => void; catalogBusy?: boolean }) {
  const { state, dispatch } = useStore();
  const { collections, trunks } = state.data;
  const all = useMemo(() => computeStats(collections.flatMap((c) => c.cards)), [collections]);
  const [filter, setFilter] = useState('');
  const q = filter.trim().toLowerCase();
  const match = (c: Collection) => !q || c.name.toLowerCase().includes(q) || (c.setCode ?? '').toLowerCase().includes(q);

  if (!state.loaded) return <div className="empty">Loading…</div>;
  if (!collections.length) {
    return (
      <section className="hero">
        <h1>Your collection, <span className="grad">leveled up</span>.</h1>
        <p>Track binders and sets, see completion at a glance, and keep a live "cards I still need" list. Everything stays in your browser. No account, no tracking.</p>
        <div className="hero-actions">
          <button className="btn primary" onClick={() => go('/data')}>Import from my spreadsheet</button>
          <button className="btn" onClick={() => dispatch({ type: 'replace', data: mergeImport(state.data, demoImport(), false) })}>Try with sample data</button>
          <button className="btn" onClick={onNew}>New collection</button>
        </div>
        <ul className="hero-points">
          <li>📥 Import CSV / XLSX exports of your sheet tabs</li>
          <li>📚 Built-in main and side booster catalog</li>
          <li>🛒 Shopping list of what you still need</li>
          <li>🔍 Search any card for printings and prices</li>
        </ul>
      </section>
    );
  }

  const shownInTrunk = new Set<string>();
  const groups: { title: string; note?: string; cols: Collection[]; action?: 'check' }[] = [];
  for (const t of trunks) {
    const cols = collections.filter((c) => c.trunk === t.name && match(c));
    cols.forEach((c) => shownInTrunk.add(c.id));
    if (cols.length) groups.push({ title: t.name, note: t.description, cols });
  }
  const customs = collections.filter((c) => c.kind === 'custom' && match(c));
  const binders = collections.filter((c) => c.kind === 'binder' && match(c));
  const main = collections.filter((c) => c.series === 'main' && !shownInTrunk.has(c.id) && match(c))
    .sort((a, b) => (b.tcgDate || '').localeCompare(a.tcgDate || '') || a.name.localeCompare(b.name));
  const side = collections.filter((c) => c.series === 'side' && !shownInTrunk.has(c.id) && match(c))
    .sort((a, b) => (b.tcgDate || '').localeCompare(a.tcgDate || '') || a.name.localeCompare(b.name));
  const loose = collections.filter((c) => c.kind === 'set' && !c.series && !shownInTrunk.has(c.id) && match(c));
  if (customs.length) groups.push({ title: 'Custom collections', cols: customs });
  if (binders.length) groups.push({ title: 'Binders', cols: binders });
  if (main.length) groups.push({ title: 'Main Boosters', note: 'Core booster sets. Ones already in a trunk are listed there. Open a set to load its card list (cached after the first time).', cols: main, action: 'check' });
  if (side.length) groups.push({ title: 'Side Boosters', note: 'Side booster sets outside the quarterly core line. Sets already in a trunk are listed there.', cols: side, action: 'check' });
  if (loose.length) groups.push({ title: 'Sets', cols: loose });

  return (
    <>
      <section className="summary">
        <Ring pct={all.pct} size={110} />
        <div className="stats">
          <Stat label="Cards owned" value={`${all.owned.toLocaleString()} / ${all.total.toLocaleString()}`} sub={`${collections.length} collections`} />
          <Stat label="Value owned" value={money(all.ownedValue)} sub={`of ${money(all.value)} listed`} />
          <Stat label="Cost to complete" value={money(all.cost)} sub={<a href="#/needs">See what I need →</a>} />
        </div>
      </section>
      <div className="filters">
        <input className="input grow" type="search" placeholder="Filter collections…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter collections" />
        <button className="btn" onClick={onNew}>+ New collection</button>
        <button className="btn" onClick={onCheckSets} disabled={catalogBusy}>{catalogBusy ? 'Checking sets…' : 'Check for new sets'}</button>
      </div>
      {state.notice && (
        <div className="notice ok" role="status">
          {state.notice}
          <button className="btn ghost" onClick={() => dispatch({ type: 'notice', text: null })}>Dismiss</button>
        </div>
      )}
      {groups.map((g) => (
        <section key={g.title} className="group">
          <h2>{g.title}</h2>
          {g.note && <p className="muted small">{g.note}</p>}
          <div className="grid">
            {g.cols.map((c) => <CollectionTile key={c.id} col={c} onOpen={() => go(`/c/${c.id}`)} />)}
          </div>
        </section>
      ))}
    </>
  );
}
