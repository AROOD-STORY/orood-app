import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // GitHub Pages uses a repository subpath; Capacitor WebView loads relative assets.
  base: mode === 'android' ? './' : '/orood-app/',
  build: { outDir: 'dist', emptyOutDir: true }
}));
