import { countRender } from '../render-count.js';

/**
 * Deliberately not wrapped in `memo`, and given a fresh `items` array and
 * `onSelect` callback by its parent on every render — so without React Compiler
 * it re-renders on state changes that cannot possibly affect it. That gap is
 * exactly what the compiler-on build should close.
 */
export const ExpensiveList = ({ items, onSelect }) => {
  countRender('ExpensiveList');

  return (
    <ul data-testid="results-list">
      {items.map((item) => (
        <li key={item.id}>
          <button data-testid={`result-${item.id}`} onClick={() => onSelect(item.id)} type="button">
            {item.label} — {item.score}
          </button>
        </li>
      ))}
    </ul>
  );
};
