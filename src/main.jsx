import './polyfills.js';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { KeplrProvider } from './keplr.jsx';
import './styles.css';
createRoot(document.getElementById('root')).render(<KeplrProvider><App /></KeplrProvider>);
