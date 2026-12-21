import { pipeline, env, type FeatureExtractionPipeline } from '@huggingface/transformers';
import * as path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

env.cacheDir = path.join(__dirname, '..', '.models');
env.allowRemoteModels = true;

const MAX_TOKENS = 500;

let pipePromise: Promise<FeatureExtractionPipeline> | null = null;
let loadedModelKey: string | null = null;

function getPipeline(modelKey: string): Promise<FeatureExtractionPipeline> {
  if (pipePromise && loadedModelKey === modelKey) {
    return pipePromise;
  }
  loadedModelKey = modelKey;
  pipePromise = pipeline('feature-extraction', modelKey) as Promise<FeatureExtractionPipeline>;
  return pipePromise;
}

export async function embedQuery(text: string, modelKey: string): Promise<number[]> {
  const extractor = await getPipeline(modelKey);
  const ids = extractor.tokenizer.encode(text);
  const input = ids.length > MAX_TOKENS ? extractor.tokenizer.decode(ids.slice(0, MAX_TOKENS), { skip_special_tokens: true }) : text;
  const output = await extractor(input, { pooling: 'mean', normalize: true });
  return Array.from(output.data as Float32Array | number[]);
}

export async function warmEmbedder(modelKey: string): Promise<void> {
  await getPipeline(modelKey);
}
