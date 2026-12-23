import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// In the built site the page may only talk to Discogs and GitHub, and only show
// Discogs images. That keeps the tokens stored in the browser away from anything else.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.discogs.com https://st.discogs.com",
  "connect-src 'self' https://api.discogs.com https://api.github.com",
  "manifest-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const csp = (): Plugin => ({
  name: 'shelf-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="referrer" content="no-referrer" />`),
});

export default defineConfig({
  base: './',
  plugins: [react(), csp()],
  build: { outDir: 'dist' },
  server: { port: 5178 },
});
