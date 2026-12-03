// 对账：seed 与幕布原始 JSON 的 canonical workspace 是否一致。
// 用法：node tools/seed-audit.mjs <原始JSON目录> <list-raw.json> [本地 artifact]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { auditWorkspace } from '../site/js/seed-pipeline.js';
import { loadSeedSource } from './seed-source.mjs';

const [, , rawDir = 'outputs/mubu-raw',
  listJsonPath = 'C:/Users/Witty-Felix/ego/mubu-export/list-raw.json',
  artifact = 'outputs/seed-data.local.js'] = process.argv;
const artifactPath = path.resolve(import.meta.dirname, '..', artifact);
const { SEED_DOC } = await import(pathToFileURL(artifactPath).href);
const { listRaw, definitions } = await loadSeedSource(rawDir, listJsonPath);
const report = auditWorkspace(SEED_DOC, listRaw, definitions);
console.log(report);
const failed = report.missingDocs || report.missingFolders || report.extraNodes
  || Object.entries(report).some(([key, value]) => key.endsWith('Bad') && value > 0);
if (failed) process.exitCode = 1;
