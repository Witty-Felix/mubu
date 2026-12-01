import { kids, sortedBy, state, ui } from '../store.js';
import { esc } from '../util.js';
import { logo, search, plus, caret, docSm, folder, clock, bolt, lib, team, trash } from '../icons.js';
import { session } from '../session.js';

function treeHTML(parent, depth) {
  const items = sortedBy(kids(parent));
  const folders = items.filter(n => n.type === 'folder');
  const docs = items.filter(n => n.type === 'doc');
  const base = 6 + depth * 13;
  let h = '';

  // 同级先排文档再排文件夹，避免文档看起来像最后一个文件夹的子项
  docs.forEach(d => {
    const on = ui.view === 'doc' && ui.openId === d.id;
    h += `<div class="tr${on ? ' on' : ''}" style="padding-left:${base + 15}px" data-act="open-doc" data-id="${d.id}" data-node="${d.id}">`
      + `<span class="ic">${docSm}</span><span class="nm">${esc(d.name)}</span></div>`;
  });

  folders.forEach(f => {
    const open = state.prefs.expanded.includes(f.id);
    const on = ui.view === 'folder' && ui.folderId === f.id;
    h += `<div class="tr${open ? ' open' : ''}${on ? ' on' : ''}" style="padding-left:${base}px"`
      + ` data-act="open-folder" data-id="${f.id}" data-node="${f.id}">`
      + `<span class="tgw" data-act="toggle-tree" data-id="${f.id}"><i class="tg"></i></span>`
      + `<span class="ic">${folder}</span><span class="nm">${esc(f.name)}</span></div>`;
    if (open) h += treeHTML(f.id, depth + 1);
  });

  return h;
}

export function sidebarHTML() {
  const row = (act, on, icon, label) =>
    `<div class="sb-row${on ? ' on' : ''}" data-act="${act}"><span class="ic">${icon}</span><span class="nm">${label}</span></div>`;

  return `<aside class="sb" aria-label="文档导航">
    <div class="sb-ws" data-act="ws-menu">
      <span class="sb-logo">${logo(17)}</span>
      <span class="sb-name">${esc(state.ws)}</span>
      <span class="cv">${caret}</span>
    </div>
    <div class="sb-top">
      <div class="sb-search" data-act="search-open" role="button" tabindex="0" aria-label="搜索文档">
        ${search}<span class="sb-ph">搜索 · Ctrl K</span>
      </div>
      <button class="sb-new" data-act="new-menu" title="新建" aria-label="新建">${plus}</button>
    </div>
    <div class="sb-scroll">
      <div class="sb-group">我的文档</div>
      ${row('go-recent', ui.view === 'recent', clock, '最近编辑')}
      ${row('go-quick', ui.view === 'quick', bolt, '快捷访问')}
      ${row('go-all', ui.view === 'all', lib, '全部文档')}
      ${treeHTML(null, 1)}
    </div>
    <div class="sb-foot">
      <div class="sb-acct">
        <span class="av">${esc((session.user.email || '离').slice(0, 1).toUpperCase())}</span>
        <span class="ml">${esc(session.user.email || '离线模式')}</span>
        <button class="out" data-act="logout">退出</button>
      </div>
      <div class="sb-foot-2">
        <div class="sb-row" data-act="soon" data-msg="协作还没做"><span class="ic">${team}</span><span class="nm">协作</span></div>
        <div class="sb-row" data-act="soon" data-msg="回收站还没做"><span class="ic">${trash}</span><span class="nm">回收站</span></div>
      </div>
    </div>
  </aside>`;
}
