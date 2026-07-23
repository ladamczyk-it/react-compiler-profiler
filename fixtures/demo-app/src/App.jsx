import { useEffect, useState } from 'react';

import { Dashboard } from './components/Dashboard.jsx';
import { Settings } from './components/Settings.jsx';
import { countRender } from './render-count.js';

/** Hash routing keeps the fixture dependency-free — no router to install or version. */
const currentRoute = () => globalThis.location.hash.replace('#', '') || '/dashboard';

export const App = () => {
  countRender('App');

  const [route, setRoute] = useState(currentRoute);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(currentRoute());
    };

    globalThis.addEventListener('hashchange', onHashChange);

    return () => {
      globalThis.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  return (
    <main>
      <nav>
        <a data-testid="nav-dashboard" href="#/dashboard">
          Dashboard
        </a>
        <a data-testid="nav-settings" href="#/settings">
          Settings
        </a>
      </nav>

      {route === '/settings' ? <Settings /> : <Dashboard />}
    </main>
  );
};
