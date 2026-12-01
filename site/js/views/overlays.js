import { get, state, ui } from '../store.js';
import { esc } from '../util.js';
import { docSm, folder, pencil, link, trash, search as searchIcon } from '../icons.js';
import { TEXT_COLORS, MARK_COLORS } from '../constants.js';
import { blockEnd } from '../model.js';

const EMOJIS = ['📌', '⭐', '🔥', '💡', '✅', '📎', '🎯', '📖', '⚠️', '🚀'];

/** 弹层坐标 → 内联样式 */
const popStyle = (m) => `left:${Math.round(m.left)}px;top:${Math.round(m.top)}px`;

export function newMenuHTML() {
  const inFolder = ui.view === 'folder';
  return `<div class="pm" style="${popStyle(ui.newMenu)}">
    <div class="pm-row" data-act="new-doc" data-where="${inFolder ? 'here' : 'root'}"><span class="ic2">${docSm}</span>新建文档</div>
    <div class="pm-row" data-act="new-folder" data-where="${inFolder ? 'here' : 'root'}"><span class="ic2">${folder}</span>新建${inFolder ? '子' : ''}文件夹</div>
  </div>`;
}

export function sortMenuHTML() {
  const row = (v, label) => `<div class="pm-row${state.prefs.sort === v ? ' on' : ''}" data-act="set-sort" data-v="${v}">${label}<i class="rd"></i></div>`;
  return `<div class="pm" style="min-width:196px;${popStyle(ui.sortMenu)}">
    ${row('title', '按标题 A-Z')}
    ${row('ct', '按创建时间')}
    ${row('mt', '按编辑时间')}
    ${row('custom', '自定义顺序')}
    <div class="pm-sep"></div>
    <div class="pm-row" data-act="toggle-view">网格视图<span class="sw${state.prefs.listView ? '' : ' on'}"></span></div>
  </div>`;
}

export function levelMenuHTML() {
  return `<div class="menu" style="${popStyle(ui.levelMenu)}">
    <div data-act="fold-all">展开 / 折叠主题<kbd>Alt+Shift+.</kbd></div>
    <div class="sep"></div>
    <div data-act="level" data-n="0">全部主题</div>
    <div data-act="level" data-n="1">1 级主题</div>
    <div data-act="level" data-n="2">2 级主题</div>
    <div data-act="level" data-n="3">3 级主题</div>
  </div>`;
}

export function nodeMenuHTML() {
  const n = get(ui.nodeMenu.id);
  const isFolder = n && n.type === 'folder';
  return `<div class="menu" style="min-width:180px;${popStyle(ui.nodeMenu)}">
    <div data-act="node-rename">${pencil}重命名</div>
    ${isFolder ? `<div data-act="node-new-doc">${docSm}在此新建文档</div>` : `<div data-act="node-link">${link}复制链接</div>`}
    <div class="sep"></div>
    <div class="danger" data-act="node-del">${trash}删除${isFolder ? '文件夹及内容' : ''}</div>
  </div>`;
}

export function lineMenuHTML() {
  const m = ui.lineMenu;
  const doc = get(ui.openId);
  if (!doc || !doc.outline[m.i]) return '';
  const n = doc.outline[m.i];
  const head = `<div class="lm" style="${popStyle(m)}">`;

  if (m.sub === 'color' || m.sub === 'mark') {
    const list = m.sub === 'color' ? TEXT_COLORS : MARK_COLORS;
    const act = m.sub === 'color' ? 'l-color' : 'l-mark';
    return head
      + `<div class="lm-back" data-act="l-back">‹ 返回</div>
        <div class="lm-swatches">${list.map(c => `<span class="lm-sw" style="background:${c}" data-act="${act}" data-v="${c}" role="button" tabindex="0"></span>`).join('')}</div>
        <div class="lm-item" data-act="${act}" data-v="" style="margin-top:3px">清除</div></div>`;
  }

  if (m.sub === 'icon') {
    return head
      + `<div class="lm-back" data-act="l-back">‹ 返回</div>
        <div class="lm-emoji">${EMOJIS.map(e => `<span data-act="l-icon" data-v="${e}" role="button" tabindex="0">${e}</span>`).join('')}</div>
        <div class="lm-item" data-act="l-icon" data-v="">清除图标</div></div>`;
  }

  const kidsCount = blockEnd(doc.outline, m.i) - m.i - 1;

  return head
    + `<div class="lm-row">
        <b data-act="l-level" data-n="0">H<i>1</i></b>
        <b data-act="l-level" data-n="1">H<i>2</i></b>
        <b data-act="l-level" data-n="2">H<i>3</i></b>
        <b data-act="l-level" data-n="3">T</b>
      </div>
      <div class="lm-row">
        <b data-act="l-fmt" data-f="bold" style="font-weight:800">B</b>
        <b data-act="l-fmt" data-f="italic" style="font-style:italic">I</b>
        <b data-act="l-fmt" data-f="underline" style="text-decoration:underline">U</b>
        <b data-act="l-fmt" data-f="strike" style="text-decoration:line-through">S</b>
      </div>
      <div class="lm-sep"></div>
      <div class="lm-item" data-act="l-sub" data-s="color"><span class="ic2">A</span>字体颜色<span class="ar">›</span></div>
      <div class="lm-item" data-act="l-sub" data-s="mark"><span class="ic2">▮</span>荧光笔<span class="ar">›</span></div>
      <div class="lm-item" data-act="l-desc"><span class="ic2">≡</span>编辑描述</div>
      <div class="lm-sep"></div>
      <div class="lm-item" data-act="l-todo"><span class="ic2">☑</span>${n.todo ? '取消待办' : '添加待办'}</div>
      <div class="lm-item" data-act="l-sub" data-s="icon"><span class="ic2">☺</span>添加图标<span class="ar">›</span></div>
      <div class="lm-sep"></div>
      ${kidsCount ? '<div class="lm-item" data-act="l-focus"><span class="ic2">↳</span>进入此主题</div>' : ''}
      <div class="lm-item" data-act="l-copy"><span class="ic2">⧉</span>复制主题</div>
      <div class="lm-item" data-act="l-move" data-d="-1"><span class="ic2">↑</span>上移</div>
      <div class="lm-item" data-act="l-move" data-d="1"><span class="ic2">↓</span>下移</div>
      <div class="lm-sep"></div>
      <div class="lm-item danger" data-act="l-del"><span class="ic2">✕</span>删除</div>
      <div class="lm-foot">
        <div>子主题：${kidsCount} 条</div>
        <div>字数：${(n.text || '').length}</div>
      </div></div>`;
}

export function dialogHTML() {
  const d = ui.dialog;
  return `<div class="mask on" id="mask">
    <div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(d.title)}">
      <div class="dlg-t">${esc(d.title)}</div>
      <input class="dlg-i" id="dlgInput" placeholder="${esc(d.placeholder)}" value="${esc(d.value || '')}" autocomplete="off" spellcheck="false">
      <div class="dlg-a">
        <button data-act="dlg-cancel">取消</button>
        <button class="pri" data-act="dlg-ok">${d.mode === 'rename' ? '保存' : '创建'}</button>
      </div>
    </div>
  </div>`;
}

export function searchHitsHTML(hits, active, q) {
  if (!hits.length) {
    return `<div class="search-empty">${q ? '没有匹配的文档' : '输入标题里的字，直接跳过去'}</div>`;
  }
  return hits.map((h, i) => `<div class="search-hit${i === active ? ' on' : ''}" data-act="search-go" data-id="${h.id}">
      <span class="ic">${searchIcon}</span>
      <span class="t">${h.html}</span>
      <span class="p">${esc(h.path)}</span>
    </div>`).join('');
}

export function searchHTML() {
  const s = ui.search;
  return `<div class="search-mask on" id="searchMask">
    <div class="search-box" role="dialog" aria-modal="true" aria-label="搜索文档">
      <input class="search-in" id="searchInput" placeholder="搜索文档标题…" value="${esc(s.q)}" autocomplete="off" spellcheck="false">
      <div class="search-list">${searchHitsHTML(s.hits, s.active, s.q)}</div>
      <div class="search-foot">↑↓ 选择 · Enter 打开 · Esc 关闭</div>
    </div>
  </div>`;
}

export function toastHTML() {
  return `<div class="toast" role="status">${esc(ui.toast)}</div>`;
}
