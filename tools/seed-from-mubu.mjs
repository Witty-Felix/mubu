// 幕布原始文档 JSON（/v3/api/document/edit/get 的 definition）→ 站点首屏数据 site/js/seed-data.js
// 用法：node tools/seed-from-mubu.mjs <原始JSON目录> <list-raw.json> [输出文件]
// 默认写本地 seed-data.local.js，避免把私人文档提交到公开仓库。
import fs from 'node:fs/promises';
import path from 'node:path';
import { normalizeWorkspace } from '../site/js/seed-pipeline.js';
import { loadSeedSource } from './seed-source.mjs';

const [, , rawDir = 'outputs/mubu-raw',
  listJsonPath = 'C:/Users/Witty-Felix/ego/mubu-export/list-raw.json',
  output = 'outputs/seed-data.local.js'] = process.argv;
const OUT = path.resolve(import.meta.dirname, '..', output);

const { listRaw, definitions } = await loadSeedSource(rawDir, listJsonPath);
const doc = normalizeWorkspace(listRaw, definitions);
const docs = Object.values(doc.nodes).filter(n => n.type === 'doc');
const rows = docs.reduce((sum, d) => sum + d.outline.length, 0);
const missing = docs.length - definitions.size;

await fs.writeFile(
  OUT,
  `/** 由 tools/seed-from-mubu.mjs 从幕布原始 JSON 生成，勿手改 */\nexport const SEED_DOC = ${JSON.stringify(doc)};\n`,
  'utf8',
);

console.log({ docs: docs.length, folders: Object.keys(doc.nodes).length - docs.length, roots: doc.roots.length, rows, missing, out: OUT });
