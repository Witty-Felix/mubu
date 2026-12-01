import { kids, sortedBy, get, state } from '../store.js';
import { esc } from '../util.js';
import { fileTile, folderSolid } from '../icons.js';

function tile(n) {
  const isFolder = n.type === 'folder';
  return `<div class="gv-item" data-act="${isFolder ? 'open-folder' : 'open-doc'}" data-id="${n.id}" data-node="${n.id}" role="button" tabindex="0">
    <span class="gv-ic">${isFolder ? folderSolid : fileTile}</span>
    <span class="gv-t">${esc(n.name)}</span>
  </div>`;
}

function wrap(title, items, empty) {
  const list = sortedBy(items);
  const folders = list.filter(n => n.type === 'folder');
  const docs = list.filter(n => n.type === 'doc');
  return `<div class="gv">
    <h2 class="gv-title">${esc(title)}</h2>
    ${list.length ? `<div class="gv-grid${state.prefs.listView ? ' list' : ''}">${folders.concat(docs).map(tile).join('')}</div>`
      : `<div class="gv-empty">${empty}</div>`}
  </div>`;
}

export function gridHTML(parent, title) {
  return wrap(title, kids(parent), '这里还没有内容，用侧栏右上角 + 新建');
}

export function recentHTML() {
  const items = state.recent.map(id => get(id)).filter(Boolean);
  return wrap('最近编辑', items, '还没有编辑记录');
}

export function quickHTML() {
  return `<div class="gv"><h2 class="gv-title">快捷访问</h2>
    <div class="gv-empty">还没有快捷访问的文档。把常用文档固定在这里的能力还没做。</div></div>`;
}
