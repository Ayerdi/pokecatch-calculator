import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Rutas relativas: funciona igual en GitHub Pages que en cualquier subcarpeta.
export default defineConfig({ base: './', plugins: [react()], worker: { format: 'es' } });
