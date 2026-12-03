/* Seed 的纯数据管线：原始幕布 workspace → canonical workspace → audit / runtime hydration。
   文件读取与写 JS artifact 由 tools/seed-source.mjs 适配；这里不碰 Node 或 DOM。 */

const COLORS = {
  'text-color-red': 'c:red',
  'text-color-yellow': 'c:yellow',
  'text-color-purple': 'c:purple',
  'text-color-green': 'c:green',
  'text-color-blue': 'c:blue',
};
const MARKS = { 'highlight-red': 'm:red', 'highlight-yellow': 'm:yellow' };
const LINE_COLORS = { '#333333': 'c:ink', '#dc2d1e': 'c:red' };
const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text) {
  return text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (raw, body) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X'
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : raw;
    }
    return ENTITY[body] ?? raw;
  });
}

/** 幕布 text 是行内 HTML：转成纯文本 + UTF-16 rich ranges。 */
function parseInline(html) {
  let out = '';
  const rich = [];
  const stack = [{}];
  const re = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
  const push = (chunk) => {
    if (!chunk) return;
    const fmt = stack.reduce((acc, f) => ({ ...acc, ...f }), {});
    const start = out.length;
    out += chunk;
    if (Object.keys(fmt).length) rich.push({ start, end: out.length, fmt });
  };

  for (let m; (m = re.exec(html));) {
    if (m[4] != null) { push(decode(m[4])); continue; }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    const attrs = m[3] || '';
    if (tag === 'img' || tag === 'br') continue;
    if (tag === 'td' || tag === 'th') { if (!closing) push(' '); continue; }
    if (closing) { if (stack.length > 1) stack.pop(); continue; }
    if (['span', 'b', 'strong', 'a', 'u', 'i', 'em', 'code'].includes(tag)) {
      const classes = (attrs.match(/class="([^"]*)"/) || [, ''])[1].split(/\s+/);
      const fmt = {};
      if (tag === 'b' || tag === 'strong' || classes.includes('bold')) fmt.bold = true;
      if (tag === 'u' || classes.includes('underline')) fmt.underline = true;
      if (tag === 'i' || tag === 'em' || classes.includes('italic')) fmt.italic = true;
      for (const c of classes) {
        if (COLORS[c]) fmt.color = COLORS[c];
        if (MARKS[c]) fmt.mark = MARKS[c];
      }
      stack.push(fmt);
    }
  }
  const text = out.replace(/\s+$/g, '');
  const trimmed = rich
    .map(run => ({ ...run, end: Math.min(run.end, text.length) }))
    .filter(run => run.end > run.start);
  return { text, rich: trimmed };
}

function parseNote(html) {
  return decode(String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:div|p)>/gi, '\n')
    .replace(/<[^>]*>/g, ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function flatten(nodes, nid, level = 0, out = []) {
  for (const raw of nodes || []) {
    const { text, rich } = parseInline(raw.text || '');
    const node = { id: nid(), text, level, done: false, collapsed: !!raw.collapsed };
    if (rich.length) node.rich = rich;
    if (raw.note) node.desc = parseNote(raw.note);
    if (raw.taskStatus === 1) node.todo = true;
    if (raw.finish === true) node.done = true;
    if (raw.emoji) node.icon = String(raw.emoji);
    const lineColor = LINE_COLORS[String(raw.color || '').toLowerCase()];
    if (lineColor) node.color = lineColor;
    const heading = Number(raw.heading) || 0;
    if (heading >= 1 && heading <= 3) node.style = heading - 1;
    out.push(node);
    flatten(raw.children, nid, level + 1, out);
  }
  return out;
}

function sameJSON(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** 纯 normalization interface：raw list + definitions → canonical workspace。 */
export function normalizeWorkspace(listRaw, definitions = new Map(), { now = Date.now } = {}) {
  const time = typeof now === 'function' ? now : () => now;
  const documents = listRaw.data.documents.filter(d => !d.deleted);
  const folders = listRaw.data.folders.filter(f => !f.deleted);
  const order = JSON.parse(listRaw.data.root_relation || '[]');
  const fid = new Map(folders.map((f, i) => [f.id, `f${i + 1}`]));
  const did = new Map(documents.map(d => [d.id, `d${d.id.replace(/[^\w-]/g, '')}`]));
  const nodes = {};
  let seq = 0;
  const nid = () => `t${(++seq).toString(36)}`;

  for (const f of folders) {
    nodes[fid.get(f.id)] = {
      id: fid.get(f.id), type: 'folder', name: f.name || '未命名文件夹',
      parent: fid.get(f.folderId) || null,
      createdAt: f.createTime || time(), updatedAt: f.updateTime || f.createTime || time(),
    };
  }

  for (const d of documents) {
    const def = definitions.get(d.id);
    const outline = def ? flatten(def.nodes, nid) : [];
    nodes[did.get(d.id)] = {
      id: did.get(d.id), type: 'doc', name: d.name || '未命名文档',
      parent: fid.get(d.folderId) || null,
      outline: outline.length ? outline : [{ id: nid(), text: '', level: 0, done: false, collapsed: false }],
      createdAt: d.createTime || time(),
      updatedAt: d.updateTime || d.createTime || time(),
      desc: '',
    };
  }

  const roots = order
    .map(o => (o.type === 'folder' ? fid.get(o.id) : did.get(o.id)))
    .filter(id => id && nodes[id]);
  for (const n of Object.values(nodes)) if (!n.parent && !roots.includes(n.id)) roots.push(n.id);

  const recent = Object.values(nodes)
    .filter(n => n.type === 'doc')
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 8)
    .map(n => n.id);

  return { v: 1, ws: '我的知识库', nodes, roots, recent };
}

/** Runtime adapter：canonical semantic colors → 当前调色板；始终返回深拷贝。 */
export function hydrateWorkspace(doc, palette) {
  const clone = JSON.parse(JSON.stringify(doc));
  const colors = palette?.text || {};
  const marks = palette?.mark || {};
  const resolve = (value) => {
    const [kind, name] = String(value).split(':');
    const table = kind === 'm' ? marks : colors;
    return table[name] || null;
  };
  for (const node of Object.values(clone.nodes)) {
    for (const row of node.outline || []) {
      if (typeof row.color === 'string' && row.color.includes(':')) row.color = resolve(row.color) || undefined;
      if (typeof row.mark === 'string' && row.mark.includes(':')) row.mark = resolve(row.mark) || undefined;
      for (const run of row.rich || []) {
        if (run.fmt?.color) run.fmt.color = resolve(run.fmt.color) || undefined;
        if (run.fmt?.mark) run.fmt.mark = resolve(run.fmt.mark) || undefined;
      }
    }
  }
  return clone;
}

/** Audit interface：用同一 normalization 重新生成期望值，核对完整 canonical workspace。 */
export function auditWorkspace(canonical, listRaw, definitions = new Map(), options = {}) {
  const expected = normalizeWorkspace(listRaw, definitions, options);
  const result = {
    docs: 0, folders: 0, missingDocs: 0, missingFolders: 0, extraNodes: 0,
    metaBad: 0, rootsBad: 0, recentBad: 0, nameBad: 0, parentBad: 0, timeBad: 0,
    rowBad: 0, idBad: 0, levelBad: 0, textBad: 0, richBad: 0, fmtBad: 0,
    noteBad: 0, todoBad: 0, styleBad: 0, colorBad: 0, otherBad: 0,
    samples: [],
  };
  const expectedNodes = Object.values(expected.nodes);
  const actualNodes = Object.values(canonical.nodes || {});
  result.docs = expectedNodes.filter(n => n.type === 'doc').length;
  result.folders = expectedNodes.filter(n => n.type === 'folder').length;
  if (canonical.v !== expected.v || canonical.ws !== expected.ws) result.metaBad++;
  if (!sameJSON(canonical.roots, expected.roots)) result.rootsBad++;
  if (!sameJSON(canonical.recent, expected.recent)) result.recentBad++;

  for (const want of expectedNodes) {
    const actual = canonical.nodes?.[want.id];
    if (!actual) {
      if (want.type === 'doc') result.missingDocs++;
      else result.missingFolders++;
      continue;
    }
    const issues = [];
    if (actual.type !== want.type) { result.metaBad++; issues.push('type'); }
    if (actual.name !== want.name) { result.nameBad++; issues.push('name'); }
    if (actual.parent !== want.parent) { result.parentBad++; issues.push('parent'); }
    if (actual.createdAt !== want.createdAt || actual.updatedAt !== want.updatedAt) { result.timeBad++; issues.push('time'); }
    if (want.type === 'doc') {
      if ((actual.desc || '') !== (want.desc || '')) { result.noteBad++; issues.push('doc-note'); }
      const rows = actual.outline || [];
      const wantRows = want.outline || [];
      if (rows.length !== wantRows.length) {
        result.rowBad++;
        issues.push(`rows ${rows.length} != ${wantRows.length}`);
      } else {
        for (let i = 0; i < rows.length; i++) {
          const a = rows[i];
          const e = wantRows[i];
          if (a.id !== e.id) { result.idBad++; issues.push(`id[${i}]`); }
          if (a.level !== e.level) { result.levelBad++; issues.push(`level[${i}]`); }
          if (a.text !== e.text) { result.textBad++; issues.push(`text[${i}]`); }
          if (!sameJSON(a.rich, e.rich)) { result.richBad++; issues.push(`rich[${i}]`); }
          if (!sameJSON(a.fmt, e.fmt)) { result.fmtBad++; issues.push(`fmt[${i}]`); }
          if ((a.desc || '') !== (e.desc || '')) { result.noteBad++; issues.push(`note[${i}]`); }
          if (a.todo !== e.todo || a.done !== e.done) { result.todoBad++; issues.push(`todo[${i}]`); }
          if (a.style !== e.style) { result.styleBad++; issues.push(`style[${i}]`); }
          if (a.color !== e.color || a.mark !== e.mark) { result.colorBad++; issues.push(`color[${i}]`); }
          if (a.collapsed !== e.collapsed || a.icon !== e.icon) { result.otherBad++; issues.push(`other[${i}]`); }
        }
      }
    }
    if (issues.length && result.samples.length < 5) result.samples.push({ node: actual.name || want.id, issues });
  }
  for (const actual of actualNodes) {
    if (!expected.nodes[actual.id]) result.extraNodes++;
  }
  return result;
}
