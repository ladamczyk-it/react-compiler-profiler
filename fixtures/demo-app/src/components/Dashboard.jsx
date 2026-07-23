import { useState } from 'react';

import { countRender } from '../render-count.js';

import { ExpensiveList } from './ExpensiveList.jsx';

const ROWS = 150;

/** Builds the row set from scratch on every render — no `useMemo` anywhere. */
const buildRows = (query) =>
  Array.from({ length: ROWS }, (_, index) => ({
    id: index,
    label: `Row ${index}`,
    score: (index * 37) % 101,
  })).filter((row) => row.label.toLowerCase().includes(query.toLowerCase()));

export const Dashboard = () => {
  countRender('Dashboard');

  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [ticks, setTicks] = useState(0);

  // `rows` and `onSelect` are rebuilt every render, so every `ticks` bump — which
  // the list does not read — still re-renders the whole list in the compiler-off
  // build. The compiler-on build should memoize both away.
  const rows = buildRows(query);
  const onSelect = (id) => {
    setSelected(id);
  };

  return (
    <section>
      <h1>Dashboard</h1>

      <input
        data-testid="search-input"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder="Filter rows"
        value={query}
      />

      <button
        data-testid="tick-button"
        onClick={() => {
          setTicks((current) => current + 1);
        }}
        type="button"
      >
        Unrelated tick: {ticks}
      </button>

      <p data-testid="selected">Selected: {selected === null ? 'none' : selected}</p>

      <ExpensiveList items={rows} onSelect={onSelect} />
    </section>
  );
};
