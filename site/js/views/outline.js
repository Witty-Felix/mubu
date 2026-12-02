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
    // 手机端每层一根竖线：线画在父级圆点圆心正下方（.bul 20px 宽，圆心在 10px，与原型一致）；
    // 下一行不再延续这一层时先画半截，渲染后由 fixGuides 续到下一个圆点
    const nextRow = opt.mobile ? rows[k + 1] : null;
    for (let g = 0; g < d; g++) {
      const cont = nextRow ? nextRow.n.level - base > g : false;
      guides += opt.mobile
        ? `<i data-g="${g}"${cont ? '' : ' data-last="1"'} style="left:calc(${g} * var(--ind) + 10px);height:${cont ? '100%' : '50%'}"></i>`
        : `<i style="left:calc(${g} * var(--ind) + 7px)"></i>`;
    }

    const showDesc = n.desc || ui.descEdit === i;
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

  return `<div class="ol ${opt.cls || ''}" data-list="1">${html}</div>`;
}

/**
 * 渲染后实测每条竖线的长度。CSS 无法知道「最后一个子孙的底边」，
 * 所以按下一行圆点位置反算，保证线两端留白与圆点一致。
 */
export function fixGuides(root = document) {
  root.querySelectorAll('.ol').forEach(olEl => {
    const rows = Array.from(olEl.children);
    const mobile = olEl.classList.contains('mi-ol');
    const dotCenter = (row) => {
      for (const mark of row.querySelectorAll('.dot, .chk, .bul')) {
        const box = mark.getBoundingClientRect();
        if (box.height) return box.top + box.height / 2;
      }
      const box = row.getBoundingClientRect();
      const lh = parseFloat(getComputedStyle(row).getPropertyValue('--lh')) || box.height;
      return box.top + lh / 2;
    };
    rows.forEach((r, i) => {
      if (mobile && r.classList.contains('ln')) {
        const level = +r.dataset.lv;
        const next = rows[i + 1];
        const nlv = next ? +next.dataset.lv : -1;
        r.querySelectorAll('.gd i[data-last]').forEach((mark) => {
          /* k 必须取竖线自己的层级（data-g），不能取它在 data-last 集合里的序号：
             一行同时画两根半截线时，第二根的序号是 0、层级却是 1，
             拿序号去比下一行的层级永远比不中，半截线就永远续不下去 */
          const k = +mark.dataset.g;
          if (level <= k) return;
          if (nlv === k) {
            /* 下一行正好回到这一层：线收到下一个圆点，两端留白一致 */
            let parent = null;
            for (let j = i; j >= 0; j--) if (+rows[j].dataset.lv === k) { parent = rows[j]; break; }
            if (!parent) return;
            const gap = parent.getBoundingClientRect().bottom - dotCenter(parent);
            const end = dotCenter(next) - gap;
            const height = Math.round(end - r.getBoundingClientRect().top);
            if (height > 0) mark.style.height = `${height}px`;
          } else if (nlv < k) {
            /* 子树到此结束（下一行跳回更浅层级，或已是末行）：线画满整行，
               与官方一致——半截线悬在圆点中间，下面会空出一大截 */
            mark.style.height = '100%';
          }
        });
      }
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
  });
}
