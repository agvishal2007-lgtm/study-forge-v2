import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { GOOGLE_DRIVE_CLIENT_ID, GOOGLE_PICKER_API_KEY, GOOGLE_PROJECT_NUMBER } from './src/data/cloudSetup';

/**
 * Writes the service worker after each build, listing every file the site needs to open with no
 * internet. Its name changes with the files, which is how a browser knows a new version exists.
 */
function offlineWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'study-forge-offline-worker',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir; },
    closeBundle() {
      const walk = (folder: string): string[] => readdirSync(folder, { withFileTypes: true })
        .flatMap((entry) => (entry.isDirectory() ? walk(join(folder, entry.name)) : [join(folder, entry.name)]));
      const paths = walk(outDir).filter((path) => !path.endsWith('sw.js') && !path.endsWith('.map'));
      const hash = createHash('sha256');
      for (const path of [...paths].sort()) hash.update(path).update(readFileSync(path));
      // Picture reading and voice generation are optional; omit their runtime files until requested.
      const files = paths.map((path) => `./${relative(outDir, path).split('\\').join('/')}`).filter((path) => !path.startsWith('./ocr/') && !path.startsWith('./study-voice/') && !path.startsWith('./docs-connect/'));
      const template = readFileSync('src/sw-template.js', 'utf8');
      writeFileSync(
        join(outDir, 'sw.js'),
        template.replace('__VERSION__', hash.digest('hex').slice(0, 16)).replace('"__FILES__"', JSON.stringify(files)),
      );
    },
  };
}

/** Keeps the picture reader on this site, so it needs no other service. It only downloads when someone uses it. */
function pictureReader(): Plugin {
  let outDir = 'dist';
  return {
    name: 'study-forge-picture-reader',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir; },
    closeBundle() {
      const folder = join(outDir, 'ocr');
      mkdirSync(folder, { recursive: true });
      cpSync('node_modules/tesseract.js/dist/worker.min.js', join(folder, 'worker.min.js'));
      for (const name of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) cpSync(`node_modules/tesseract.js-core/${name}`, join(folder, name));
      cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', join(folder, 'eng.traineddata.gz'));
    },
  };
}

/** Stage the pinned npm runtime with the app; no third-party JavaScript runs in the voice worker. */
function studyVoice(): Plugin {
  const filenames = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];
  const runtime = (name: string) => join('node_modules', 'onnxruntime-web', 'dist', name);
  let outDir = 'dist';
  return {
    name: 'study-forge-study-voice',
    configResolved(config) { outDir = config.build.outDir; },
    configureServer(server) {
      server.middlewares.use('/study-voice', (req, res, next) => {
        const name = req.url?.slice(1);
        if (!name || !filenames.includes(name)) { next(); return; }
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(runtime(name)));
      });
    },
    closeBundle() {
      const folder = join(outDir, 'study-voice');
      mkdirSync(folder, { recursive: true });
      for (const name of filenames) cpSync(runtime(name), join(folder, name));
      const notices = [
        ['node_modules/kokoro-js/LICENSE', 'kokoro-js-LICENSE.txt'],
        ['node_modules/@huggingface/transformers/LICENSE', 'transformers-LICENSE.txt'],
        ['node_modules/phonemizer/LICENSE', 'phonemizer-LICENSE.txt'],
        ['docs/licenses/onnxruntime-LICENSE.txt', 'onnxruntime-LICENSE.txt'],
        ['docs/licenses/onnxruntime-ThirdPartyNotices.txt', 'onnxruntime-ThirdPartyNotices.txt'],
      ];
      for (const [source, dest] of notices) cpSync(source, join(folder, dest));
    },
  };
}

/** Same OAuth origin as Drive import; no local helper server or per-install secrets. */
function docsConnector(): Plugin {
  let outDir = 'dist';
  return {
    name: 'study-forge-docs-connector',
    apply: 'build',
    configResolved(config) { outDir = config.build.outDir; },
    closeBundle() {
      const folder = join(outDir, 'docs-connect');
      mkdirSync(folder, { recursive: true });
      for (const name of ['index.html', 'connect.css', 'connect.mjs', 'documents.mjs']) {
        cpSync(join('extensions', 'google-docs', 'docs-connect', name), join(folder, name));
      }
      writeFileSync(join(folder, 'config.mjs'), 'export const pickerConfig = ' + JSON.stringify({
        clientId: GOOGLE_DRIVE_CLIENT_ID, apiKey: GOOGLE_PICKER_API_KEY, projectNumber: GOOGLE_PROJECT_NUMBER,
      }) + ';\n');
    },
  };
}

// base './' lets the built site work from any folder on a static host.
export default defineConfig({
  plugins: [react(), pictureReader(), studyVoice(), docsConnector(), offlineWorker()],
  worker: { format:'es', rollupOptions:{ output:{ entryFileNames:'study-voice/[name]-[hash].js', chunkFileNames:'study-voice/[name]-[hash].js', assetFileNames:'study-voice/[name]-[hash][extname]' } } },
  base: './',
});
