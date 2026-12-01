export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 从 contenteditable 读文本：保留 Shift+Enter 的换行，去掉尾部空行 */
export function readText(el) {
  const t = el.innerText || '';
  return t.replace(/\u00a0/g, ' ').replace(/\n+$/, '');
}
