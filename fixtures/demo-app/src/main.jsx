import { createRoot } from 'react-dom/client';

import { App } from './App.jsx';

// No StrictMode: it double-renders in development and would make the render
// counts this fixture exists to measure meaningless.
createRoot(document.getElementById('root')).render(<App />);
