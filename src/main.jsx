import './polyfills.js';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { KeplrProvider } from './keplr.jsx';
import './styles.css';

// Support legacy hash-router links (e.g. /#/luxa/tx/...) alongside clean paths (/luxa/tx/...)
if (window.location.hash.startsWith('#/')) {
  const target = window.location.hash.slice(1) || '/';
  window.history.replaceState(null, '', target);
}

createRoot(document.getElementById('root')).render(<KeplrProvider><App /></KeplrProvider>);
