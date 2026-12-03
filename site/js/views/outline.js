import { hasKids, visibleRows } from '../model.js';
import { esc } from '../util.js';
import { HANDLE_ICON } from '../icons.js';
import { ui } from '../store.js';
import { renderRichText } from '../rich-text.js';

/**
 * opt.baseLv：聚焦到某个主题后，把它的子主题归一化到第 0 层显示
 * opt.range ：[start, end) 只渲染这一段
 */
export function outlineHTML(ol, opt = {}) {
  const base = opt.baseLv || 0;
  const range = opt.range || null;
  const editable = opt.editable !== false;
  let rows = visibleRows(ol, opt.reveal);
  if (range) rows = rows.filter(r => r.i >= range[0] && r.i < range[1]);

  // 每行竖线要延伸到的「最后一个可见子孙」在 rows 中的位置
  const lastKid = new Array(rows.length).fill(-1);
  rows.forEach((r, k) => {
    for (let j = k + 1; j < rows.length; j++) {
      if (rows[j].n.level <= r.n.level) break;
      lastKid[k] = j;
    }
  });

  const html = rows.map(({ n, i }, k) => {
    const d = n.level - base;
    const withKids = hasKids(ol, i);
    const cls = 'ln'
      + (withKids ? ' has-kids' : '')
      + (n.collapsed && !opt.reveal?.has(n.id) ? ' folded' : '')
      + (n.done ? ' done' : '')
      + (n.todo ? ' todo' : '')
      + (ui.selLine === n.id ? ' sel' : '');

    let guides = '';
    // 手机端每层一根竖线、画满整行：线从父行底连到子树末行底，同一子树的所有线
    // 末端天然对齐（官方实测如此，末行之后没有文字也对齐）；桌面仍走 ::after + --self-h
    for (let g = 0; g < d; g++) {
      guides += opt.mobile
        ? `<i style="left:calc(${g} * var(--ind) + 10px);height:100%"></i>`
        : `<i style="left:calc(${g} * var(--ind) + 7px)"></i>`;
    }

    const showDesc = n.desc || ui.descEdit === i || (opt.mobile && ui.mDescEdit === i);
    const expanded = !n.collapsed || !!opt.reveal?.has(n.id);
    const fold = !withKids ? '' : opt.mobile
      ? `<button type="button" class="caret" data-act="fold" data-i="${i}" aria-expanded="${expanded}" aria-label="${expanded ? '折叠子主题' : '展开子主题'}"><i></i></button>`
      : `<span class="caret" data-act="fold" data-i="${i}"><i></i></span>`;
    /* 手机端照原型：圆点始终在，待办再多一个独立方框（方框本身是勾选按钮） */
    const dot = '<i class="rg"></i><i class="dot"></i>';
    const tick = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.4 8.35 2.4 2.4 5-5.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    let bulletHTML;
    if (opt.mobile) {
      bulletHTML = `<span class="bul">${dot}</span>`
        + (n.todo ? `<button type="button" class="chk" data-act="toggle-done" data-i="${i}" role="checkbox" aria-label="待办" aria-checked="${!!n.done}">${tick}</button>` : '');
    } else {
      bulletHTML = `<span class="bul" data-act="${n.todo ? 'toggle-done' : withKids ? 'fold' : 'none'}" data-i="${i}">${dot}<i class="chk"></i></span>`;
    }

    return `<div class="${cls}" data-nid="${n.id}" data-idx="${i}" data-lv="${n.level}"`
      + ` data-style="${n.style == null ? 3 : n.style}" data-self-end="${lastKid[k]}"`
      + ` style="--d:${d}">`
      + `<span class="gd">${guides}</span>`
      + `<span class="handle" data-act="line-menu" data-i="${i}" title="主题菜单">${HANDLE_ICON}</span>`
      + fold
      + bulletHTML
      + `<div class="ln-body"><div class="tx-wrap">`
      + (n.icon ? `<span class="ln-icon">${esc(n.icon)}</span>` : '')
      + `<span class="tx" contenteditable="${editable}" spellcheck="false">${renderRichText(n)}</span>`
      + `</div>`
      + (showDesc ? `<div class="tx-desc" contenteditable="${editable}" spellcheck="false" data-desc="${i}">${esc(n.desc || '')}</div>` : '')
      + `</div></div>`;
  }).join('');

  if (opt.mobile) return `<mobile-outline class="ol ${opt.cls || ''}" data-list="1" style="display:block">${html}</mobile-outline>`;
  return `<div class="ol ${opt.cls || ''}" data-list="1">${html}</div>`;
}

// 局部查找、切文档都会替换整个大纲，观察器随节点一起挂载和释放。
customElements.define('mobile-outline', class extends HTMLElement {
  connectedCallback() {
    const schedule = () => {
      if (!this.frame) this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        measureGuides(this);
      });
    };
    this.resize = new ResizeObserver(schedule);
    this.resize.observe(this);
    this.changes = new MutationObserver(schedule);
    this.changes.observe(this, { subtree: true, childList: true, characterData: true });
    schedule();
  }
  disconnectedCallback() {
    this.resize.disconnect();
    this.changes.disconnect();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
});

export function fixGuides(root = document) {
  root.querySelectorAll('.ol:not(.mi-ol)').forEach(measureGuides);
}

function measureGuides(olEl) {
    const rows = Array.from(olEl.children);

    /* 手机端：竖线末端正对下一行文字、且没有对齐圆点时，把线收短到
       「文字墨顶 - 上端留白」，让下端可见空隙与上端一致。
       有圆点对齐或下一行没有文字时保持画满整行，末端仍与其它线对齐。 */
    if (olEl.classList.contains('mi-ol')) {
      rows.forEach((r, i) => {
        const guides = [...r.querySelectorAll('.gd i')];
        if (!guides.length) return;
        guides.forEach((guide) => { guide.style.height = '100%'; });
        const next = rows[i + 1];
        if (!next) return;
        const nextHasDesc = !!next.querySelector('.tx-desc');
        // 下一行有注释时：若竖线还要继续往下穿（next 有子孙），保持 100% 让竖线穿过注释；
        // 若竖线末端就在 next 身上（next 是该父级的最后一个子孙），仍按 next 的 .tx 墨顶收短，
        // 否则父级竖线会越过主题文字、拖进注释里。
        if (nextHasDesc) {
          const nextLv = +next.dataset.lv;
          const after = rows[i + 2];
          const nextHasKids = !!after && +after.dataset.lv > nextLv;
          if (nextHasKids) return; // 整行都不收短
          // 否则落到下面的常规收短逻辑（按 .tx 墨顶）
        }
        const nextText = next.querySelector('.tx');
        if (!nextText || !nextText.textContent) return;
        const range = document.createRange();
        range.selectNodeContents(nextText);
        const textBox = range.getBoundingClientRect();
        if (!textBox.width) return;
        const nextRow = next.getBoundingClientRect();
        const nextStyle = getComputedStyle(nextText);
        const fs = parseFloat(nextStyle.fontSize);
        const lh = parseFloat(nextStyle.lineHeight);
        const pad = parseFloat(getComputedStyle(next).paddingTop) || 0;
        const inkTop = nextRow.top + pad + (lh - fs * 0.917) / 2;
        const nextDot = next.querySelector('.dot')?.getBoundingClientRect();
        guides.forEach((guide, g) => {
          const box = guide.getBoundingClientRect();
          const x = box.left + box.width / 2;
          if (nextDot && Math.abs(nextDot.left + nextDot.width / 2 - x) < 1.5) return;
          if (x < textBox.left || x > textBox.right) return;
          let parent = null;
          for (let j = i - 1; j >= 0; j--) {
            if (+rows[j].dataset.lv === g) { parent = rows[j]; break; }
          }
          if (!parent) return;
          const dot = parent.querySelector('.dot')?.getBoundingClientRect();
          if (!dot) return;
          const parentRow = parent.getBoundingClientRect();
          const topGap = parentRow.bottom - (dot.top + dot.height / 2) - dot.height / 2;
          const height = inkTop - topGap - box.top;
          if (height > 0 && height < box.height) guide.style.height = `${height}px`;
        });
      });
    }

    rows.forEach((r, i) => {
      if (!r.classList.contains('has-kids') || r.classList.contains('folded')) {
        r.style.removeProperty('--self-h');
        return;
      }
      const endI = +r.dataset.selfEnd;
      if (!(endI > i) || !rows[endI]) { r.style.removeProperty('--self-h'); return; }
      const GAP = 8;
      const R = 3;
      const half = parseFloat(getComputedStyle(r).getPropertyValue('--lh')) / 2;
      const start = half + R + GAP;
      const next = rows[endI + 1];
      const endY = next
        ? next.offsetTop + half - R - GAP
        : rows[endI].offsetTop + rows[endI].offsetHeight;
      r.style.setProperty('--self-h', Math.max(0, endY - r.offsetTop - start) + 'px');
    });
}
