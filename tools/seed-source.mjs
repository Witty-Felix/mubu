/* Seed 文件适配：把 CLI 路径与原始 JSON 读取收敛到一处。 */
import fs from 'node:fs/promises';
import path from 'node:path';

const key = id => id.replace(/[^\w-]/g, '_');

export function assertSeedDefinitions(documents, definitions) {
  const invalid = documents.filter(d => {
    const def = definitions.get(d.id);
    return !def || typeof def !== 'object' || (def.nodes !== undefined && !Array.isArray(def.nodes));
  }).map(d => d.id);
  if (invalid.length) {
    throw new Error(`缺少或无效 ${invalid.length} 份文档定义：${invalid.slice(0, 5).join(', ')}`);
  }
}

export async function loadSeedSource(rawDir, listJsonPath) {
  const listRaw = JSON.parse(await fs.readFile(listJsonPath, 'utf8'));
  const documents = listRaw.data.documents.filter(d => !d.deleted);
  const byKey = new Map(documents.map(d => [key(d.id), d.id]));
  const definitions = new Map();

  for (const name of await fs.readdir(rawDir)) {
    if (!name.endsWith('.json')) continue;
    const docId = byKey.get(name.slice(0, -5));
    if (!docId) continue;
    let j;
    try {
      j = JSON.parse(await fs.readFile(path.join(rawDir, name), 'utf8'));
    } catch (err) {
      throw new Error(`文档定义读取失败：${name}`, { cause: err });
    }
    if (j.code !== 0 || !j.data) throw new Error(`文档定义响应无效：${name}`);
    if (typeof j.data.definition !== 'string' || !j.data.definition.trim()) {
      throw new Error(`文档定义缺失：${name}`);
    }
    try {
      const def = JSON.parse(j.data.definition);
      if (!def || typeof def !== 'object' || (def.nodes !== undefined && !Array.isArray(def.nodes))) {
        throw new Error('definition 必须是对象，且 nodes 存在时必须是数组');
      }
      definitions.set(docId, def);
    } catch (err) {
      throw new Error(`文档定义 JSON 无效：${name}`, { cause: err });
    }
  }

  assertSeedDefinitions(documents, definitions);
  return { listRaw, definitions };
}
