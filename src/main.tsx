import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { enableAutosave, restoreFromStorage } from './state/store';
import { enableLabAutosave, restoreLab } from './state/lab';
import './styles.css';

restoreFromStorage();
enableAutosave();
restoreLab();
enableLabAutosave();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
