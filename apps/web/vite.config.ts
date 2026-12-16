import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * CesiumJS needs its static files (web workers, textures, third-party wasm) at runtime.
 * This small plugin serves them under /cesium/ during development and copies them into dist/ on build.
 * It also serves the pipeline output (data/build) under /data/ in development; in production the
 * Express server does that.
 */
const require = createRequire(import.meta.url);
const cesiumDir = join(dirname(require.resolve('cesium/package.json')), 'Build/Cesium');
const dataDir = resolve(__dirname, '../../data/build');
const STATIC = ['Workers', 'Assets', 'ThirdParty', 'Widgets'];
const TYPES: Record<string, string> = {
  '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml', '.bin': 'application/octet-stream',
};

function serveDir(prefix: string, root: string): Plugin['configureServer'] {
  return (server) => {
    server.middlewares.use(prefix, (req, res, next) => {
      const path = normalize(join(root, decodeURIComponent((req.url ?? '/').split('?')[0]!)));
      if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) return next();
      res.setHeader('Content-Type', TYPES[extname(path)] ?? 'application/octet-stream');
      createReadStream(path).pipe(res);
    });
  };
}

const cesiumStatic: Plugin = {
  name: 'cesium-static',
  configureServer(server) {
    serveDir('/cesium', cesiumDir)!.call(this, server);
    serveDir('/data', dataDir)!.call(this, server);
  },
  configurePreviewServer(server) {
    serveDir('/data', dataDir)!.call(this, server as never);
  },
  writeBundle(options) {
    const out = options.dir ?? 'dist';
    for (const d of STATIC) cpSync(join(cesiumDir, d), join(out, 'cesium', d), { recursive: true });
  },
};

export default defineConfig({
  plugins: [cesiumStatic],
  build: { chunkSizeWarningLimit: 6000 },
  server: { port: 5173 },
});
