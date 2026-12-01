import { kids, get, state, ui, relTime, fmtTime, storageBytes } from '../store.js';
import { session } from '../session.js';
import { esc } from '../util.js';
import { blockEnd, mapTree, mkOutline } from '../model.js';
import { MARK_COLORS, TEXT_COLORS } from '../constants.js';
import { fileTile, folderMobile, levels, trash } from '../icons.js';
import {
  mHome, mHomeOn, mMe, mPlus, mSearchIcon, mMore, mMoreS, mBack, mChev, mClose,
  mMap, mOutline, mPen, tabIn, tabOut, checkCircle, noteIcon, tabDoc,
  niDoc, niMap, niFolder, niImport, niPaste, niScan, niExtract, niVoice,
  meCloud, meTrash, meExport, meGear, meHelp,
} from '../icons.js';
import { outlineHTML } from './outline.js';
import { mindmapSVG } from './map.js';

const TPL = [
  { k: 'review', t: '复盘模板', d: '做对的 / 做错的 / 下次', rows: [[0, '做对的'], [1, ''], [0, '做错的'], [1, ''], [0, '下次不做'], [1, '']] },
  { k: 'meeting', t: '会议纪要', d: '结论 / 待办 / 负责人', rows: [[0, '结论'], [1, ''], [0, '待办'], [1, '@ 谁 · 何时'], [0, '下次会议'], [1, '']] },
  { k: 'weekly', t: '周报', d: '进展 / 风险 / 下周', rows: [[0, '本周进展'], [1, ''], [0, '风险'], [1, ''], [0, '下周'], [1, '']] },
  { k: 'book', t: '读书笔记', d: '观点 / 金句 / 启发', rows: [[0, '核心观点'], [1, ''], [0, '摘句'], [1, ''], [0, '对我的启发'], [1, '']] },
  { k: 'okr', t: 'OKR 拆解', d: '目标 / 关键结果', rows: [[0, '目标 O'], [1, 'KR 1'], [1, 'KR 2'], [0, '当前进度'], [1, '']] },
  { k: 'checkin', t: '打卡模板', d: '输入 / 加工 / 输出', rows: [[0, '输入'], [1, '每天一个来源'], [0, '加工'], [1, '写成自己的话'], [0, '输出'], [1, '发出去']] },
];

export const tplByKey = (k) => TPL.find(t => t.k === k);
export const tplOutline = (t) => mkOutline(t.rows);

const allDocs = () => Object.values(state.nodes).filter(n => n.type === 'doc');
const byTime = (a, b) => b.updatedAt - a.updatedAt;

function seg(active) {
  return `<header class="mi-top">
    <div class="mi-seg">
      <button class="${active === 'all' ? 'on' : ''}" data-act="m-tab" data-t="all">全部</button>
      <button class="${active === 'flow' ? 'on' : ''}" data-act="m-tab" data-t="flow">捷径</button>
    </div>
    <div class="mi-acts">
      <button data-act="search-open" aria-label="搜索">${mSearchIcon}</button>
      <button data-act="m-more" aria-label="更多">${mMore}</button>
    </div>
  </header>`;
}

function dock(tab) {
  return `<nav class="mi-dock">
    <button class="${tab === 'me' ? '' : 'on'}" data-act="m-tab" data-t="all" aria-label="文档">
      ${tab === 'me' ? mHome : mHomeOn}
    </button>
    <button class="add" data-act="m-new-open" aria-label="新建">${mPlus}</button>
    <button class="${tab === 'me' ? 'on' : ''}" data-act="m-tab" data-t="me" aria-label="我的">${mMe}</button>
  </nav>`;
}

function card(n) {
  const isFolder = n.type === 'folder';
  const meta = fmtTime(n.updatedAt);
  return `<div class="mi-card" data-act="${isFolder ? 'open-folder' : 'open-doc'}" data-id="${n.id}" data-node="${n.id}" role="button" tabindex="0">
    <button class="more" data-act="m-item-menu" data-id="${n.id}" aria-label="更多操作">${mMoreS}</button>
    <div class="ico">${isFolder ? folderMobile : fileTile}</div>
    <div class="nm">${esc(n.name)}</div>
    <time class="mt">${esc(meta)}</time>
  </div>`;
}

/* ---------------- 首页 ---------------- */
function homeScreen() {
  const folders = kids(null).filter(n => n.type === 'folder').sort(byTime);
  const docs = allDocs().sort(byTime);
  const items = folders.concat(docs);
  return `<div class="mi">
    ${seg('all')}
    <div class="mi-scroll">
      ${items.length
        ? `<div class="mi-grid">${items.map(card).join('')}</div>`
        : `<div class="mi-empty">${tabDoc}还没有内容，点下面 ＋ 新建一个</div>`}
    </div>
    ${dock('all')}
    ${overlays()}
  </div>`;
}

/* ---------------- 捷径（模板） ---------------- */
function templatesScreen() {
  const cards = TPL.map(t => {
    const bars = '<i></i>'.repeat(4);
    return `<button class="mi-tpl" data-act="m-tpl" data-k="${t.k}">
      <div class="prev">${bars}</div>
      <h3>${esc(t.t)}</h3><p>${esc(t.d)}</p>
    </button>`;
  }).join('');
  return `<div class="mi">
    ${seg('flow')}
    <div class="mi-scroll">
      <div class="mi-cap">挑一个模板，直接开始写</div>
      <div class="mi-grid">${cards}</div>
    </div>
    ${dock('flow')}
    ${overlays()}
  </div>`;
}

/* ---------------- 文件夹 ---------------- */
function folderScreen(route) {
  const f = get(route.id);
  const items = kids(route.id).sort(byTime);
  return `<div class="mi">
    <div class="mi-bar">
      <button class="mi-ib" data-act="m-back" aria-label="返回">${mBack}</button>
      <button class="mi-ib" data-act="search-open" aria-label="搜索">${mSearchIcon}</button>
      <span class="grow"></span>
      <button class="mi-ib" data-act="m-new-doc-here" aria-label="在此新建">${mPlus}</button>
      <button class="mi-ib" data-act="m-item-menu" data-id="${f.id}" aria-label="更多">${mMore}</button>
    </div>
    <div style="padding:2px 16px 11px;font-size:17px;font-weight:700;letter-spacing:-.012em;color:#111216">${esc(f.name)}</div>
    <div class="mi-scroll">
      ${items.length
        ? `<div class="mi-grid">${items.map(card).join('')}</div>`
        : `<div class="mi-empty">${folderMobile}空的。点右上角 ＋ 往这里放第一篇。</div>`}
    </div>
    ${overlays()}
  </div>`;
}

/* ---------------- 文档 ---------------- */
const mUndo = `<svg width="19" height="19" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M7 4.5 3.5 8 7 11.5M4 8h7.5a4 4 0 0 1 0 8H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const mUp = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 10 4-4 4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const disabled = (when) => when ? ' disabled' : '';

function docFind(find) {
  const { query, count, index } = find;
  return `<div class="mi-doc-find" role="search" aria-label="文档内查找">
    <label class="mi-find-field" for="mDocFind">${mSearchIcon}<input id="mDocFind" type="search" enterkeyhint="search" aria-label="查找文档内容" placeholder="查找文档内容" value="${esc(query)}" autocomplete="off" spellcheck="false"></label>
    <output class="mi-find-status" data-m-find-status aria-live="polite" for="mDocFind">${count ? `${index + 1}/${count}` : query.trim() ? '0/0' : ''}</output>
    <button class="mi-ib" data-act="m-find-step" data-d="-1" aria-label="上一个匹配项"${disabled(!count)}>${mUp}</button>
    <button class="mi-ib mi-flip-y" data-act="m-find-step" data-d="1" aria-label="下一个匹配项"${disabled(!count)}>${mUp}</button>
    <button class="mi-ib" data-act="m-find-close" aria-label="关闭查找">${mClose}</button>
  </div>`;
}

function docPanel(panel, ol, activeIndex) {
  const active = ol[activeIndex];
  const titles = { color: '文字颜色', mark: '高亮颜色', style: '文字样式', level: '显示主题级别', node: '主题操作', add: '新建主题', paste: '粘贴内容' };
  let content;
  if (panel === 'color' || panel === 'mark') {
    const color = panel === 'color';
    const palette = color ? TEXT_COLORS : MARK_COLORS;
    const names = color ? ['黑', '灰', '红', '橙', '黄', '绿', '蓝', '紫', '玫红', '青']
      : ['浅黄', '浅红', '浅蓝', '浅绿', '浅紫', '浅橙', '浅灰', '浅青', '浅粉', '浅靛'];
    const selected = (color ? active?.color : active?.mark) || '';
    content = `<div class="mi-palette">${palette.map((value, i) => `<button data-act="m-select-${panel}" data-v="${value}" aria-label="${names[i]}" title="${names[i]}" aria-pressed="${selected === value}"><span class="mi-swatch" style="--mi-swatch:${value}"></span></button>`).join('')}</div>
      <button class="mi-panel-clear" data-act="m-select-${panel}" data-v="" aria-pressed="${!selected}">${color ? '恢复默认颜色' : '清除高亮'}</button>`;
  } else if (panel === 'level' || panel === 'style') {
    const level = panel === 'level';
    const options = level ? ['全部展开', '仅显示一级', '显示至二级', '显示至三级'] : ['一级标题', '二级标题', '三级标题', '正文'];
    content = `<div class="mi-panel-choices">${options.map((label, value) => `<button data-act="${level ? 'm-level-set' : 'm-select-style'}" data-v="${value}"${level ? '' : ` aria-pressed="${(active?.style ?? 3) === value}"`}>${label}</button>`).join('')}</div>`;
  } else if (panel === 'add') {
    content = `<div class="mi-panel-choices">
      <button data-act="m-insert" data-mode="sibling">${active ? '添加同级主题' : '添加一级主题'}</button>
      <button data-act="m-insert" data-mode="child"${disabled(!active)}>添加子主题</button>
    </div>`;
  } else if (panel === 'paste') {
    content = `<p class="mi-panel-hint">粘贴内容包含多行，按主题拆成大纲，还是原样放进一条？</p>
      <div class="mi-panel-choices">
        <button data-act="m-paste-choice" data-mode="topics">按主题粘贴</button>
        <button data-act="m-paste-choice" data-mode="plain">原样粘贴</button>
      </div>`;
  } else if (panel === 'node' && active) {
    let previous = activeIndex - 1;
    while (previous >= 0 && ol[previous].level > active.level) previous--;
    const next = blockEnd(ol, activeIndex);
    content = `<div class="mi-panel-choices">
      <button data-act="m-move" data-d="-1"${disabled(ol[previous]?.level !== active.level)}>${mUp}上移</button>
      <button data-act="m-move" data-d="1"${disabled(ol[next]?.level !== active.level)}><span class="mi-flip-y">${mUp}</span>下移</button>
      <button class="danger" data-act="m-del"${disabled(ol.length <= 1)}>${trash}删除主题</button>
    </div>`;
  } else {
    return '';
  }
  return `<section class="mi-doc-panel" aria-label="${titles[panel]}">
    <div class="mi-doc-panel-head"><b>${titles[panel]}</b><button class="mi-ib" data-act="m-panel-close" aria-label="关闭${titles[panel]}">${mClose}</button></div>
    ${content}
  </section>`;
}

function docScreen(route) {
  const doc = get(route.id);
  const isMap = !!route.map;
  const ol = doc.outline;
  const editing = !isMap && !!ui.mEditing;
  const activeIndex = editing ? ol.findIndex(n => n.id === ui.mLine) : -1;
  const active = ol[activeIndex];
  const panel = ui.mPanel;

  const head = `<div class="mi-bar" role="group" aria-label="文档操作">
    <button class="mi-ib" data-act="m-back" aria-label="返回列表">${mBack}</button>
    ${editing ? `<button class="mi-ib" data-act="m-history" data-dir="undo" aria-label="撤销"${disabled(!ui.mHistory?.undo)}>${mUndo}</button>
    <button class="mi-ib mi-flip-x" data-act="m-history" data-dir="redo" aria-label="重做"${disabled(!ui.mHistory?.redo)}>${mUndo}</button>` : ''}
    <span class="grow"></span>
    <span class="mi-sync" data-sync></span>
    ${isMap ? '' : `<button class="mi-ib" data-act="m-find-open" aria-label="查找" aria-expanded="${!!ui.mFind}">${mSearchIcon}</button>
    <button class="mi-ib" data-act="m-levels" aria-label="主题级别" aria-expanded="${panel === 'level'}">${levels}</button>`}
    ${editing ? '' : `<button class="mi-toggle${isMap ? ' on' : ''}" data-act="m-map">${isMap ? mOutline + '大纲' : mMap + '导图'}</button>
    ${isMap || editing ? '' : `<button class="mi-edit" data-act="m-edit">${mPen}编辑</button>`}
    <button class="mi-ib" data-act="m-item-menu" data-id="${doc.id}" aria-label="更多">${mMore}</button>`}
  </div>`;

  if (isMap) {
    return `<div class="mi mi--doc">
      <div class="mi-doc">${head}
        <div class="mi-map">${mindmapSVG(mapTree(ol, doc.name), { raw: true })}</div>
        <div class="mi-mapbar">
          <button data-act="m-soon" data-msg="导图风格还没做">风格</button>
          <button data-act="m-soon" data-msg="导图结构还没做">结构</button>
          <button class="pri" data-act="m-add-node">＋ 节点</button>
        </div>
      </div>
      ${overlays()}
    </div>`;
  }

  const formatButton = (key, cls, label, icon) => {
    const pressed = !!active?.fmt?.[key];
    return `<button class="${cls}${pressed ? ' on' : ''}" data-act="m-fmt" data-f="${key}" aria-label="${label}" aria-pressed="${pressed}"${disabled(!active)}>${icon}</button>`;
  };
  const panelButton = (act, type, cls, label, icon) => `<button class="${cls}" data-act="${act}" aria-label="${label}" aria-expanded="${panel === type}"${disabled(!active && type !== 'add')}>${icon}</button>`;
  return `<div class="mi mi--doc${editing ? ' mi--editing' : ' mi--reading'}">
    <div class="mi-doc">${head}
      ${ui.mFind ? docFind(ui.mFind) : ''}
      <div class="mi-doc-body">
        <div class="mi-title" contenteditable="${editing}" spellcheck="false"${editing ? ' data-title="doc" role="textbox" aria-label="文档标题"' : ' role="heading" aria-level="1"'}>${esc(doc.name)}</div>
        ${outlineHTML(ol, { cls: 'mi-ol', mobile: true, editable: editing, activeId: active?.id, reveal: ui.mFind?.reveal })}
      </div>
      ${panel && (editing || panel === 'level') ? docPanel(panel, ol, activeIndex) : ''}
      ${editing ? `<div class="mi-fmt" role="group" aria-label="文字格式">
        ${formatButton('bold', 'bd', '加粗', 'B')}
        ${formatButton('italic', 'it', '斜体', 'I')}
        ${formatButton('underline', 'un', '下划线', 'U')}
        ${formatButton('strike', 'st', '删除线', 'S')}
        <span class="sep"></span>
        ${panelButton('m-mark', 'mark', 'hl', '高亮颜色', mPen)}
        ${panelButton('m-color', 'color', 'co', '文字颜色', 'A')}
        ${panelButton('m-style', 'style', '', '文字样式', 'H')}
      </div>
      <div class="mi-ops" role="group" aria-label="主题编辑">
        ${panelButton('m-add-menu', 'add', 'mi-add-topic', '新建主题', mPlus)}
        <button data-act="m-indent" aria-label="降一级"${disabled(!active || activeIndex === 0 || ol[activeIndex - 1].level < active.level)}>${tabIn}</button>
        <button data-act="m-outdent" aria-label="升一级"${disabled(!active?.level)}>${tabOut}</button>
        <button data-act="m-todo" aria-label="待办" aria-pressed="${!!active?.todo}"${disabled(!active)}>${checkCircle}</button>
        ${panelButton('m-node-tools', 'node', '', '主题更多操作', mMoreS)}
        <span class="grow"></span>
        <button class="pri" data-act="m-blur">完成</button>
      </div>` : ''}
    </div>
    ${overlays()}
  </div>`;
}

/* ---------------- 我的 ---------------- */
function meScreen() {
  const docs = allDocs();
  const topics = docs.reduce((s, d) => s + d.outline.length, 0);
  const words = docs.reduce((s, d) => s + d.outline.reduce((x, l) => x + (l.text || '').length, 0), 0);
  const fmtNum = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + 'w' : String(n));
  const latest = docs.length ? Math.max(...docs.map(d => d.updatedAt)) : 0;
  const kb = Math.max(1, Math.round(storageBytes() / 1024));

  const li = (ic, label, val, act, extra) => `<button class="mi-li"${act ? ` data-act="${act}"` : ''}${extra || ''}>
      <span class="ic">${ic}</span><span class="lb">${label}</span>
      ${val ? `<span class="val">${esc(val)}</span>` : ''}
      <span class="ch">${mChev}</span>
    </button>`;

  return `<div class="mi">
    <div class="mi-scroll" style="padding-top:10px;padding-bottom:78px">
      <div class="mi-me-head">
        <div class="mi-av">${esc(state.ws.slice(0, 1))}</div>
        <div>
          <div class="nm">${esc(state.ws)}</div>
          <div class="id">${esc(session.user.email || '离线模式')}</div>
        </div>
      </div>
      <div class="mi-stats">
        <div><b>${docs.length}</b><span>文档篇数</span></div>
        <div><b>${topics}</b><span>主题数</span></div>
        <div><b>${fmtNum(words)}</b><span>编辑字数</span></div>
      </div>
      <div class="mi-mood">
        ${meCloud}
        <div class="t"><em>本机存储</em><b>${kb} KB</b></div>
        <span class="val" style="font-size:10.5px;color:#A9AAB2">${latest ? '最近编辑 ' + relTime(latest) : '还没有内容'}</span>
      </div>
      <div class="mi-box">
        ${li(meExport, '导出全部数据', 'JSON', 'm-export')}
        ${li(meCloud, '导入数据', '未做', 'm-soon', ' data-msg="导入还没做"')}
      </div>
      <div class="mi-box">
        ${li(meTrash, '回收站', '未做', 'm-soon', ' data-msg="回收站还没做"')}
        ${li(meHelp, '帮助与反馈', '', 'm-soon', ' data-msg="帮助页还没做"')}
        ${li(meGear, '通用设置', '', 'm-soon', ' data-msg="设置还没做"')}
      </div>
      <div class="mi-box">
        ${li(mOutline, '关于', '网站版 v0.1', 'm-about')}
        ${li(meGear, '退出登录', '', 'logout')}
      </div>
    </div>
    ${dock('me')}
    ${overlays()}
  </div>`;
}

/* ---------------- 弹层 ---------------- */
function sheet() {
  const cell = (ic, label, act, extra) =>
    `<button data-act="${act}"${extra || ''}>${ic}<span>${label}</span></button>`;
  const soon = (label, ic) => cell(ic, label, 'm-soon', ` data-msg="${label}还没做"`);

  return `<div class="mi-mask" data-act="m-new-close"></div>
    <div class="mi-sheet">
      <div class="mi-sheet-top"><b>新建</b>
        <button class="x" data-act="m-new-close" aria-label="关闭">${mClose}</button></div>
      <div class="mi-sheet-grid">
        ${cell(niDoc, '大纲笔记', 'm-new-doc')}
        ${soon('思维导图', niMap)}
        ${cell(niFolder, '文件夹', 'm-new-folder')}
        ${soon('导入', niImport)}
        ${soon('粘贴文字', niPaste)}
        ${soon('拍照扫描', niScan)}
        ${soon('文档提取', niExtract)}
        ${soon('语音转大纲', niVoice)}
      </div>
      <button class="mi-sheet-foot" data-act="m-tpl-go">从模板创建${mChev}</button>
    </div>`;
}

function nodeMenu() {
  const n = get(ui.mNode);
  if (!n) return '';
  const isFolder = n.type === 'folder';
  return `<div class="mi-mask" data-act="m-menu-close"></div>
    <div class="mi-menu">
      <div class="ttl">${esc(n.name)}</div>
      <button data-act="m-rename" data-id="${n.id}">${noteIcon}重命名</button>
      ${isFolder ? `<button data-act="m-new-doc-here" data-id="${n.id}">${mPlus}在此新建文档</button>` : ''}
      <button class="danger" data-act="m-del-node" data-id="${n.id}">${meTrash}删除${isFolder ? '文件夹及内容' : ''}</button>
    </div>`;
}

function promptSheet() {
  const p = ui.mPrompt;
  return `<div class="mi-mask" data-act="m-prompt-cancel"></div>
    <div class="mi-sheet mi-prompt">
      <div class="mi-sheet-top"><b>${esc(p.title)}</b>
        <button class="x" data-act="m-prompt-cancel" aria-label="关闭">${mClose}</button></div>
      <input class="mi-input" id="mPromptInput" value="${esc(p.value || '')}" placeholder="输入名称" autocomplete="off" spellcheck="false">
      <div class="mi-prompt-a">
        <button data-act="m-prompt-cancel">取消</button>
        <button class="pri" data-act="m-prompt-ok">${p.mode === 'rename' ? '保存' : '创建'}</button>
      </div>
    </div>`;
}

function overlays() {
  return (ui.mSheet ? sheet() : '')
    + (ui.mNode ? nodeMenu() : '')
    + (ui.mPrompt ? promptSheet() : '')
    + (ui.toast ? `<div class="mi-toast">${esc(ui.toast)}</div>` : '');
}

/* ---------------- 入口 ---------------- */
export function mobileHTML(route) {
  if (route.name === 'doc') return docScreen(route);
  if (route.name === 'folder') return folderScreen(route);
  if (route.name === 'templates') return templatesScreen();
  if (route.name === 'me') return meScreen();
  return homeScreen();
}
