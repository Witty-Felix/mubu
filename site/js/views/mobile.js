import { kids, get, state, ui, relTime, storageBytes } from '../store.js';
import { session } from '../session.js';
import { esc } from '../util.js';
import { mkOutline } from '../model.js';
import { fileTile, folderSolid, trash } from '../icons.js';
import {
  mHome, mHomeOn, mMe, mPlus, mSearchIcon, mMore, mMoreS, mBack, mChev, mClose,
  mMap, mOutline, mPen, tabIn, tabOut, checkCircle, noteIcon, tabDoc,
  niDoc, niMap, niFolder, niImport, niPaste, niScan, niExtract, niVoice,
  meCloud, meTrash, meExport, meGear, meHelp,
} from '../icons.js';
import { outlineHTML } from './outline.js';
import { mindmapSVG } from './map.js';
import { mapTree } from '../model.js';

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
  const meta = isFolder ? `${kids(n.id).length} 项` : relTime(n.updatedAt);
  return `<div class="mi-card" data-act="${isFolder ? 'open-folder' : 'open-doc'}" data-id="${n.id}" data-node="${n.id}" role="button" tabindex="0">
    <button class="more" data-act="m-item-menu" data-id="${n.id}" aria-label="更多操作">${mMoreS}</button>
    <div class="ico">${isFolder ? folderSolid : fileTile}</div>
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
        : `<div class="mi-empty">${folderSolid}空的。点右上角 ＋ 往这里放第一篇。</div>`}
    </div>
    ${overlays()}
  </div>`;
}

/* ---------------- 文档 ---------------- */
function docScreen(route) {
  const doc = get(route.id);
  const isMap = !!route.map;
  const ol = doc.outline;
  const active = ui.mLine != null ? ol[ui.mLine] : null;
  const fmtOn = (k) => (active && active.fmt && active.fmt[k] ? ' on' : '');

  const head = `<div class="mi-bar">
    <button class="mi-ib" data-act="m-back" aria-label="返回列表">${mBack}</button>
    <span class="grow"></span>
    <span class="mi-sync" data-sync></span>
    <button class="mi-toggle${isMap ? ' on' : ''}" data-act="m-map">${isMap ? mOutline + '大纲' : mMap + '导图'}</button>
    <button class="mi-ib" data-act="m-item-menu" data-id="${doc.id}" aria-label="更多">${mMore}</button>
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

  return `<div class="mi mi--doc">
    <div class="mi-doc">${head}
      <div class="mi-doc-body">
        <div class="mi-title" contenteditable="true" spellcheck="false" data-title="doc">${esc(doc.name)}</div>
        ${outlineHTML(ol, { cls: 'mi-ol' })}
      </div>
      <div class="mi-fmt">
        <button class="bd${fmtOn('bold')}" data-act="m-fmt" data-f="bold" aria-label="加粗">B</button>
        <button class="it${fmtOn('italic')}" data-act="m-fmt" data-f="italic" aria-label="斜体">I</button>
        <button class="un${fmtOn('underline')}" data-act="m-fmt" data-f="underline" aria-label="下划线">U</button>
        <button class="st${fmtOn('strike')}" data-act="m-fmt" data-f="strike" aria-label="删除线">S</button>
        <span class="sep"></span>
        <button class="hl" data-act="m-mark" aria-label="高亮">${mPen}</button>
        <button class="co" data-act="m-color" aria-label="字色">A</button>
        <button data-act="m-style" aria-label="标题层级">H</button>
      </div>
      <div class="mi-ops">
        <button data-act="m-indent" aria-label="降一级">${tabIn}</button>
        <button data-act="m-outdent" aria-label="升一级">${tabOut}</button>
        <button data-act="m-todo" aria-label="待办">${checkCircle}</button>
        <button data-act="m-del" aria-label="删除该行">${trash}</button>
        <span class="grow"></span>
        <button class="pri" data-act="m-blur">完成</button>
      </div>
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
