import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { RERANKER_MODEL_NAME, resolveRerankerModelDir } from '../services/reranker.service';

async function main() {
  const modelDir = resolveRerankerModelDir();
  fs.mkdirSync(modelDir, { recursive: true });

  console.log(`[Setup] Downloading ${RERANKER_MODEL_NAME} into ${modelDir}...`);

  const { env, AutoTokenizer, AutoModelForSequenceClassification } = await import('@xenova/transformers');
  env.allowLocalModels = true;
  env.allowRemoteModels = true;
  env.useFSCache = true;
  env.localModelPath = modelDir;
  env.cacheDir = modelDir;

  await AutoTokenizer.from_pretrained(RERANKER_MODEL_NAME);
  await AutoModelForSequenceClassification.from_pretrained(RERANKER_MODEL_NAME, {
    quantized: true,
  });

  const targetPath = path.join(modelDir, ...RERANKER_MODEL_NAME.split('/'));
  console.log(`[Setup] Reranker model cached successfully at: ${targetPath}`);
}

main().catch((err) => {
  console.error('[Setup] Failed to download reranker model:', err);
  process.exit(1);
});