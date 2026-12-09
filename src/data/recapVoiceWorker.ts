import { recapWav, splitRecapForVoice } from './recapAudio';
import type { StudyPodcastTurn } from './studyLecture';

type Voice = { generate(text: string, options: { voice: string }): Promise<{ audio: Float32Array; sampling_rate: number }> };
type VoiceSource = { KokoroTTS: { from_pretrained(id: string, options: { dtype: 'q8'; device: 'wasm' }): Promise<Voice> } };
const model = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const revision = '1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const dataRoot = `https://huggingface.co/${model}/resolve/`;
const voiceFiles = new Set(['voices/af_heart.bin', 'voices/am_adam.bin']);
const files = new Set(['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_quantized.onnx', ...voiceFiles]);
const nativeFetch = globalThis.fetch.bind(globalThis);

async function loadLocalVoice(assetBase: string): Promise<Voice> {
  const assetPath = new URL(assetBase);
  if (assetPath.origin !== self.location.origin || !assetPath.pathname.endsWith('/study-voice/')) throw new Error('Invalid runtime path.');
  // This scope never uploads requests. Outside this site, only the fixed public weights and
  // tokenizer inputs below may be downloaded. Rewrite Kokoro's internal voice "main" URL to
  // the same pinned revision as the model.
  globalThis.fetch = (input, init) => {
    const raw = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const url = new URL(raw, self.location.href);
    if (method !== 'GET' || url.username || url.password || url.search || url.hash) throw new Error('Blocked voice request.');
    if (url.href.startsWith(assetPath.href) && ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'].includes(url.href.slice(assetPath.href.length))) {
      return nativeFetch(url, { credentials:'omit', referrerPolicy:'no-referrer' });
    }
    const match = url.href.startsWith(dataRoot) ? url.href.slice(dataRoot.length).match(/^([^/]+)\/(.+)$/u) : null;
    if (!match || !files.has(match[2]) || (match[1] !== revision && !(match[1] === 'main' && voiceFiles.has(match[2])))) {
      throw new Error('Unexpected voice asset.');
    }
    return nativeFetch(dataRoot + revision + '/' + match[2], {
      credentials:'omit', referrerPolicy:'no-referrer', signal:init?.signal,
    });
  };
  const [{ env }, { KokoroTTS }] = await Promise.all([import('@huggingface/transformers'), import('kokoro-js')]);
  env.allowLocalModels = false;
  env.remotePathTemplate = '{model}/resolve/' + revision + '/';
  if (!env.backends.onnx?.wasm) throw new Error('This browser cannot start the voice runtime.');
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL('ort-wasm-simd-threaded.jsep.mjs', assetPath).href,
    wasm: new URL('ort-wasm-simd-threaded.jsep.wasm', assetPath).href,
  };
  return (KokoroTTS as unknown as VoiceSource['KokoroTTS']).from_pretrained(model, { dtype:'q8', device:'wasm' });
}
const TEST_BUILD = import.meta.env.VITE_ACCOUNT_BACKEND === 'test';

self.onmessage = async ({ data: request }: MessageEvent<{ script: string; source: string; assets: string; turns?: StudyPodcastTurn[]; mixed?: boolean }>) => {
  try {
    const turns = request.turns ?? [{ speaker: 'host', text: request.script }];
    if (turns.length > (request.mixed === true ? 13 : 8) || turns.reduce((length, turn) => length + turn.text.length, 0) > 3000) throw new Error('Try a shorter chapter.');
    const chunks = turns.flatMap(turn => splitRecapForVoice(turn.text).map(text => ({
      text, voice: turn.speaker === 'reader' ? 'am_adam' : 'af_heart',
    })));
    if (chunks.length === 0 || chunks.length > (request.mixed === true ? 45 : 40)) throw new Error('Try a shorter chapter.');
    const voice: Voice = TEST_BUILD
      ? { async generate(_text, options) {
        const rate = 8000;
        return { audio: Float32Array.from({ length: rate / 10 }, (_, i) => 0.25 * Math.sin(i * (options.voice === 'am_adam' ? 0.04 : 0.07))), sampling_rate: rate };
      } }
      : await loadLocalVoice(request.assets);
    const audio = [];
    for (let i = 0; i < chunks.length; i++) {
      self.postMessage({ stage:'render', current:i + 1, total:chunks.length });
      audio.push(await voice.generate(chunks[i].text, { voice: chunks[i].voice }));
    }
    self.postMessage({ stage:'done', file:recapWav(audio, request.source) });
  } catch {
    self.postMessage({ stage:'error' });
  }
};
