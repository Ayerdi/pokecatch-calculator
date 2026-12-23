import { createRoot } from 'react-dom/client';
import '@fontsource-variable/newsreader/opsz.css';
import '@fontsource-variable/schibsted-grotesk/index.css';
import './styles.css';
import { Root } from './App.tsx';

createRoot(document.getElementById('root')!).render(<Root />);
