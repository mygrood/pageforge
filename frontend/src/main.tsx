import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import './styles/base.css';
import './styles/preview.css';
import './templates/editor/editor.css';

createRoot(document.getElementById('root')!).render(<App />);
