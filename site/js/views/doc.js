import { stats, blockEnd } from '../model.js';
import { esc } from '../util.js';
import { ui } from '../store.js';
import { outlineHTML } from './outline.js';
import { plus } from '../icons.js';

/** 聚焦到某个主题时，只显示它的子主题，标题变成该主题 */
export function focusRange(ol, focusId) {
  const fi = ol.findIndex(x => x.id === focusId);
  if (fi < 0) return null;
  return { node: ol[fi], index: fi, range: [fi + 1, blockEnd(ol, fi)], baseLv: ol[fi].level + 1 };
}

export function docHTML(doc, opts = {}) {
  const f = ui.focusId ? focusRange(doc.outline, ui.focusId) : null;
  const title = f ? f.node.text : doc.name;
  const desc = f ? (f.node.desc || '') : (doc.desc || '');
  const s = stats(doc.outline, f ? f.range : null);
  const wide = !!opts.wide;

  return `<div class="doc${wide ? ' wide' : ''}" id="docScroll">
    <div class="doc-inner">
      <h1 class="doc-title" contenteditable="true" spellcheck="false" data-title="${f ? 'theme' : 'doc'}">${esc(title)}</h1>
      ${f || desc ? `<div class="doc-desc" contenteditable="true" spellcheck="false" data-docdesc="1">${esc(desc)}</div>` : ''}
      ${outlineHTML(doc.outline, { baseLv: f ? f.baseLv : 0, range: f ? f.range : null, cls: opts.olClass })}
      <div class="doc-add" data-act="add-line">${plus}<span>新主题</span></div>
      <div class="doc-foot">
        <div class="doc-foot-l">@被下列文档引用 · 0</div>
        <div class="doc-foot-l">发现相关文档 · 1</div>
        <div class="doc-foot-c">当前${f ? '页面' : '文档'} ${s.count} 条主题 · 共 ${s.chars} 字</div>
      </div>
    </div>
  </div>`;
}
