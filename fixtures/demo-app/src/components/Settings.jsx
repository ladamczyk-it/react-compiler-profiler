import { useState } from 'react';

import { countRender } from '../render-count.js';

const THEMES = ['system', 'light', 'dark'];

export const Settings = () => {
  countRender('Settings');

  const [theme, setTheme] = useState('system');

  return (
    <section>
      <h1>Settings</h1>

      <select
        data-testid="theme-select"
        onChange={(event) => {
          setTheme(event.target.value);
        }}
        value={theme}
      >
        {THEMES.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>

      <p data-testid="theme-value">Theme: {theme}</p>
    </section>
  );
};
