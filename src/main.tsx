import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installNumberGuard } from './lib/numberGuard';

installNumberGuard();

// Tells the server this window is open (see src/server/exitOnClose.ts).
new EventSource('/api/alive');

createRoot(document.getElementById('root')!).render(<App />);
