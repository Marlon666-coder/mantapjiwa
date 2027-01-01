import '@fontsource-variable/inter';
import '@fontsource/barlow-condensed/400.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/barlow-condensed/800.css';
import './styles/global.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { appStore } from './app/AppStore';
import { loadRapier } from './physics/rapier';

function checkWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

// Inject base-path-aware manifest and icon links (base differs between local and Pages).
const base = import.meta.env.BASE_URL;
const addLink = (rel: string, href: string, type?: string) => {
  const l = document.createElement('link');
  l.rel = rel;
  l.href = href;
  if (type) l.type = type;
  document.head.appendChild(l);
};
addLink('manifest', base + 'manifest.webmanifest');
addLink('icon', base + 'icons/icon.svg', 'image/svg+xml');
addLink('apple-touch-icon', base + 'icons/icon.svg');

const root = createRoot(document.getElementById('root') as HTMLElement);

if (!checkWebGL()) {
  root.render(
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: '#eef3fb', background: '#070b12' }}>
      <div>
        <h1 style={{ fontFamily: 'sans-serif' }}>WebGL not available</h1>
        <p style={{ color: '#9fb0c7', maxWidth: 420 }}>
          PROJECT STADIUM needs a browser with WebGL enabled. Try Chrome, Edge, Safari or Firefox, and make sure hardware acceleration is on.
        </p>
      </div>
    </div>,
  );
} else {
  root.render(
    <StrictMode>
      <App app={appStore} />
    </StrictMode>,
  );

  // Warm up the physics engine and settings while the menu shows.
  appStore.setLoading('Initialising physics');
  loadRapier()
    .then(() => {
      appStore.audio.setSettings(appStore.settings.audio);
      appStore.setReady();
    })
    .catch((e) => {
      console.error('Failed to initialise Rapier', e);
      // Still let the user into menus; the match screen will surface the error.
      appStore.setReady();
    });

  // Persist on page hide.
  const flush = () => appStore.save.flush();
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
}
