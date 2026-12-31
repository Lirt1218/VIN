import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Generate the same portable offline asset for dev and production. */
function standalonePage(): Plugin {
  const html = () => {
    const template = readFileSync(path.resolve(import.meta.dirname, 'src/standalone/template.html'), 'utf8');
    const jszip = readFileSync(require.resolve('jszip/dist/jszip.min.js'), 'utf8');
    const safeScript = jszip.replace(/<\/script/gi, '<\\/script');
    const css = readFileSync(path.resolve(import.meta.dirname, 'src/workbench.css'), 'utf8');
    return template.replace('<!-- VIN_JSZIP -->', () => '<script>' + safeScript + '</script>')
      .replace('<!-- VIN_CSS -->', () => '<style>' + css + '</style>');
  };
  return {
    name: 'vin-standalone',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/index_standalone.html') return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(html());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'index_standalone.html', source: html() });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), standalonePage()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
