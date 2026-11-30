import { readdir, readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import { zipSync } from 'fflate';

const extensionDir = new URL('./extension/', import.meta.url);
const archiveName = 'shuttle-extension.zip';

async function extensionArchive() {
  const files = {};
  for (const entry of await readdir(extensionDir, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:json|js|html|css|png)$/.test(entry.name)) {
      files[entry.name] = await readFile(new URL(entry.name, extensionDir));
    }
  }
  if (!files['manifest.json']) throw new Error('Missing extension manifest');
  return zipSync(files);
}

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  plugins: [{
    name: 'bundle-companion-extension',
    configureServer(server) {
      server.middlewares.use('/' + archiveName, async (_req, res, next) => {
        try {
          const archive = await extensionArchive();
          res.setHeader('Content-Type', 'application/zip');
          res.setHeader('Content-Disposition', 'attachment; filename="shuttle-extension.zip"');
          res.end(Buffer.from(archive));
        } catch (error) { next(error); }
      });
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: archiveName, source: await extensionArchive() });
    }
  }]
});
