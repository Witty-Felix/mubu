/* 全站常量：颜色、断点、遍历表都只在这里定义一次 */

/* 与 css/app.css 的 @media 保持一致，改这里要同步改 CSS（tools/check.mjs 会比对） */
export const BP_MOBILE = 760;
export const BP_DRAWER = 900;

export const TEXT_COLORS = [
  '#1A1A1A', '#8E8F97', '#D64545', '#E08A1E', '#C9A227',
  '#2E8B57', '#3B6BE8', '#8A4FD8', '#C2185B', '#0E9AA7',
];

export const MARK_COLORS = [
  '#FFF3B0', '#FFD9D9', '#D9F0FF', '#DFF5DF', '#F0E2FF',
  '#FFE8CC', '#EDEDED', '#D8F3EC', '#FCE4F0', '#E6EEFF',
];

/** 手机底部工具栏「字色」按钮的轮换色，点一次换一个 */
export const QUICK_COLORS = ['#D64545', '#2F6BFF', '#1F9D55', '#8A5CF6'];

export const DEFAULT_MARK = MARK_COLORS[0];

/** 标题档位 H1→H2→H3→正文 的循环 */
export const STYLE_CYCLE = { 3: 2, 2: 1, 1: 0, 0: 3 };

/** 写接口要求的自定义头；必须与 server/src/app.js 的 WRITE_HEADER 一致 */
export const WRITE_HEADER = 'mubu';
