import { runGenerate } from './index.js';

const baseURL = process.env.TACKLEKEY_BASE_URL;
const model = process.env.TACKLEKEY_MODEL;
if (!process.env.TACKLEKEY_API_KEY || !baseURL || !model) {
  throw new Error('Set TACKLEKEY_API_KEY, TACKLEKEY_BASE_URL, and TACKLEKEY_MODEL.');
}

const result = await runGenerate({ baseURL, model }, 'Reply with one short integration check.');
console.log(JSON.stringify(result, null, 2));
