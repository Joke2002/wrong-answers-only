import '@fontsource-variable/rubik/wght.css';
import '@fontsource-variable/shantell-sans/wght.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { unlockOnFirstTouch } from './lib/sound.ts';

unlockOnFirstTouch();
// The on-screen keyboard shrinks the visible area on iPhones without telling CSS
const vv = window.visualViewport;
const fit = () => document.documentElement.style.setProperty('--app-h', `${Math.round(vv?.height ?? window.innerHeight)}px`);
vv?.addEventListener('resize', fit);
fit();

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
