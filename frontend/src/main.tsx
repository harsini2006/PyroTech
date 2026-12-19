import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { SystemProvider } from './context/SystemContext';
import './assets/styles.css';
import './assets/light.css';
import 'leaflet/dist/leaflet.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SystemProvider>
      <App />
    </SystemProvider>
  </React.StrictMode>,
);
