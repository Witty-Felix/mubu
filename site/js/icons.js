/* 图标：统一 16 网格、1.4 描边，颜色继承 currentColor */
const svg = (body, size = 16, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" ${extra}>${body}</svg>`;
const st = 'stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"';

export const logo = (size = 17) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none">
  <path d="M4 18V6l8 7 8-7v12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const search = svg(`<circle cx="7.2" cy="7.2" r="4.4" ${st}/><path d="M10.6 10.6L14 14" ${st}/>`);
export const plus = svg(`<path d="M8 3.5v9M3.5 8h9" ${st}/>`);
export const caret = svg(`<path d="M6 4l4 4-4 4" ${st}/>`, 13);
export const docSm = svg(`<path d="M4 2.5h5l3 3v8H4z" ${st}/><path d="M9 2.5v3h3M6 8h4M6 10.5h4" ${st}/>`);
export const folder = svg(`<path d="M2.5 4.5c0-.6.4-1 1-1h2.6l1.2 1.4h5.2c.6 0 1 .4 1 1v6.2c0 .6-.4 1-1 1h-9c-.6 0-1-.4-1-1z" ${st}/>`);
export const clock = svg(`<circle cx="8" cy="8" r="5.4" ${st}/><path d="M8 5v3.2l2.2 1.4" ${st}/>`);
export const bolt = svg(`<path d="M9.2 2L4.6 9h3l-1 5 4.8-7.2h-3.1z" ${st}/>`);
export const lib = svg(`<rect x="2.5" y="3" width="11" height="10" rx="1.2" ${st}/><path d="M2.5 6.2h11" ${st}/>`);
export const team = svg(`<circle cx="6" cy="6" r="2.2" ${st}/><path d="M2.6 13c0-1.9 1.5-3.1 3.4-3.1S9.4 11.1 9.4 13" ${st}/><path d="M10.6 4.2a2.1 2.1 0 010 3.7M11.4 9.9c1.3.3 2.2 1.4 2.2 3.1" ${st}/>`);
export const trash = svg(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.6 4.5l.6 8.2c0 .5.4.8.8.8h4c.4 0 .8-.3.8-.8l.6-8.2" ${st}/>`);
export const panel = svg(`<rect x="2.2" y="3" width="11.6" height="10" rx="1.4" ${st}/><path d="M6.4 3v10" ${st}/>`);
export const mapIcon = svg(`<rect x="2" y="6.6" width="4" height="2.8" rx="1" ${st}/><rect x="10" y="2.6" width="4" height="2.8" rx="1" ${st}/><rect x="10" y="10.6" width="4" height="2.8" rx="1" ${st}/><path d="M6 8h1.4c.6 0 1-.4 1-1V4.9c0-.6.4-1 1-1M6 8h1.4c.6 0 1 .4 1 1v2.1c0 .6.4 1 1 1" ${st}/>`, 15);
export const levels = svg(`<path d="M2.4 3.6h7.2M4.4 8h8M6.4 12.4h7.2" ${st}/>`, 15);
export const unfold = svg(`<path d="M5 2.6L8 5.4l3-2.8M5 13.4l3-2.8 3 2.8" ${st}/>`, 15);
export const cloud = svg(`<path d="M4.6 11.6h6.8a2.4 2.4 0 00.3-4.8 3.4 3.4 0 00-6.5-.8 2.8 2.8 0 00-.6 5.6z" ${st}/>`, 15);
export const more = svg(`<circle cx="3.4" cy="8" r="1.1" fill="currentColor"/><circle cx="8" cy="8" r="1.1" fill="currentColor"/><circle cx="12.6" cy="8" r="1.1" fill="currentColor"/>`, 15);
export const link = svg(`<path d="M6.8 9.2a2.6 2.6 0 003.7 0l1.6-1.6a2.6 2.6 0 10-3.7-3.7l-.7.7M9.2 6.8a2.6 2.6 0 00-3.7 0L3.9 8.4a2.6 2.6 0 103.7 3.7l.7-.7" ${st}/>`, 15);
export const pencil = svg(`<path d="M11.4 2.9l1.7 1.7-7 7L3.5 12l.4-2.6z" ${st}/>`, 15);

/* 列表用的大图标（对齐幕布真实列表） */
export const fileTile = `<svg width="52" height="52" viewBox="0 0 42 42" aria-hidden="true">
  <rect x="4" y="1.5" width="34" height="39" rx="4" fill="#FCFCFD" stroke="#E2E3E9"/>
  <g fill="#54565E"><circle cx="11.6" cy="9.8" r="1.35"/><circle cx="11.6" cy="15.8" r="1.35"/><circle cx="11.6" cy="21.8" r="1.35"/><circle cx="11.6" cy="27.8" r="1.35"/></g>
  <g fill="none" stroke="#8F9199" stroke-width="1.05" stroke-linecap="round">
    <path d="M15.6 9.8h15"/><path d="M15.6 15.8h6.5M24.1 15.8h6.5"/><path d="M15.6 21.8h15"/><path d="M15.6 27.8h15"/>
  </g></svg>`;

export const folderSolid = `<svg width="57.5" height="50" viewBox="0 0 46 40" aria-hidden="true">
  <path d="M5 2h9.4c.8 0 1.6.3 2.2.9l4.4 4.1H38a4 4 0 014 4v23a4 4 0 01-4 4H8a4 4 0 01-4-4V6a4 4 0 014-4z" fill="#4A4B4D"/>
  <path d="M2.8 12.2C3.1 9.2 4.9 7.2 8 7.2h30.5c3.1 0 4.9 2 4.6 5l-2.6 21.2c-.3 2.6-2 4.6-4.6 4.6H9.5c-2.6 0-4.3-2-4.6-4.6z" fill="#595A5C"/>
  <path d="M2.8 12.2C3.1 9.2 4.9 7.2 8 7.2h30.5c3.1 0 4.9 2 4.6 5l-.12 1H3.4z" fill="#636467" opacity=".45"/></svg>`;

/* 手机端：官方剪影 259x220（1.18:1）；实际渲染仅 ~61px 宽，圆角需放大到 viewBox 36 才看得出 */
export const folderMobile = `<svg viewBox="0 0 259 220" aria-hidden="true">
  <path d="M18 56a36 36 0 0136-36h62c6 0 11 2 15 5l22 17h68a20 20 0 0120 20v14H18z" fill="#3D3E40"/>
  <path d="M34 56h189a36 36 0 0136 36v92a36 36 0 01-36 36H34a36 36 0 01-36-36V92a36 36 0 0136-36z" fill="#5A5B5D"/>
  <path d="M-2 96a40 40 0 0140-40h181a40 40 0 0140 40v2H-2z" fill="#636467" opacity=".18"/></svg>`;

export const HANDLE_ICON = `<svg width="16" height="6" viewBox="0 0 16 6" fill="currentColor" aria-hidden="true">
  <circle cx="2" cy="3" r="1.35"/><circle cx="8" cy="3" r="1.35"/><circle cx="14" cy="3" r="1.35"/></svg>`;

/* ---------- 移动端：21/19/13 三档 ---------- */
export const mHome = `<svg width="24" height="24" viewBox="0 0 22 22" fill="none"><path d="M4.2 9.6L11 4l6.8 5.6v7.1c0 1-.8 1.8-1.8 1.8h-2.9v-4.9H8.9v4.9H6c-1 0-1.8-.8-1.8-1.8z" stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"/></svg>`;
export const mHomeOn = `<svg width="24" height="24" viewBox="0 0 22 22" fill="currentColor"><path d="M11 3.4l7.3 5.9v7.4c0 1.1-.9 2-2 2h-2.9v-5H8.6v5H5.7c-1.1 0-2-.9-2-2V9.3z"/><rect x="8.6" y="16.5" width="4.8" height="1.7" rx=".85" fill="var(--m-card,#fff)"/></svg>`;
export const mMe = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="10" r="7" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.6" stroke="currentColor" stroke-width="1.7"/><path d="M6.8 14.6c1.2 1.5 3 2.4 5.2 2.4s4-.9 5.2-2.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;
export const mPlus = `<svg width="22" height="22" viewBox="0 0 22 22" fill="none"><path d="M11 4.8v12.4M4.8 11h12.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
export const mSearchIcon = `<svg width="21" height="21" viewBox="0 0 20 20" fill="none"><circle cx="8.8" cy="8.8" r="5.1" stroke="currentColor" stroke-width="1.6"/><path d="M12.7 12.7l3.7 3.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
export const mMore = `<svg width="21" height="21" viewBox="0 0 20 20" fill="currentColor"><circle cx="4.4" cy="10" r="1.45"/><circle cx="10" cy="10" r="1.45"/><circle cx="15.6" cy="10" r="1.45"/></svg>`;
export const mMoreS = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="3.4" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12.6" cy="8" r="1.1"/></svg>`;
export const mBack = `<svg width="20" height="20" viewBox="0 0 22 22" fill="none"><path d="M13.3 4.9L7.2 11l6.1 6.1" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const mChev = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6.3 3.7L10.6 8l-4.3 4.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const mClose = `<svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
export const mMap = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><rect x="1.6" y="6.4" width="3.6" height="3.2" rx="1.1" stroke="currentColor" stroke-width="1.35"/><rect x="10.8" y="1.8" width="3.6" height="3.2" rx="1.1" stroke="currentColor" stroke-width="1.35"/><rect x="10.8" y="11" width="3.6" height="3.2" rx="1.1" stroke="currentColor" stroke-width="1.35"/><path d="M5.2 8h2.3V3.4h3.3M7.5 8v4.6h3.3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/></svg>`;
export const mOutline = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M6 3.6h8.4M6 8h8.4M6 12.4h8.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="2.4" cy="3.6" r="1.05" fill="currentColor"/><circle cx="2.4" cy="8" r="1.05" fill="currentColor"/><circle cx="2.4" cy="12.4" r="1.05" fill="currentColor"/></svg>`;
export const mPen = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3.2 12.2l.9-3.2 6.1-6.1 2.9 2.9-6.1 6.1z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M9.2 4l2.9 2.9" stroke="currentColor" stroke-width="1.3"/></svg>`;
export const tabIn = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M2 3.6v8.8M6 8h7M10 5l3 3-3 3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const tabOut = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M14 3.6v8.8M10 8H3M6 5L3 8l3 3" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const checkCircle = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="5.4" stroke="currentColor" stroke-width="1.25"/><path d="M5.6 8.2l1.7 1.7 3.2-3.4" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const noteIcon = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M3.4 2.6h9.2v10.8H3.4z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M5.6 5.6h4.8M5.6 8h4.8M5.6 10.4h3" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"/></svg>`;
export const tabDoc = `<svg width="17" height="17" viewBox="0 0 18 18" fill="none"><path d="M4.5 2.6h5.6l3.4 3.4v9H4.5z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/><path d="M10 2.8v3.2h3.2" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`;

/* 新建面板：26 网格彩色图标 */
export const niDoc = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><rect x="4" y="2.4" width="18" height="21.2" rx="3.2" fill="#6C63E8"/><path d="M8.8 9.2h8.4M8.8 13h8.4M8.8 16.8h5.2" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>`;
export const niMap = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><rect x="1.8" y="10.8" width="6.2" height="4.4" rx="1.6" fill="#2FA84F"/><rect x="18" y="2.4" width="6.2" height="4.4" rx="1.6" fill="#2FA84F"/><rect x="18" y="19.2" width="6.2" height="4.4" rx="1.6" fill="#2FA84F"/><path d="M8 13h4.6V4.6H18M12.6 13v8.4H18" stroke="#2FA84F" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>`;
export const niFolder = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M2.8 8c0-1.4 1.1-2.5 2.5-2.5h4.3l2.2 2.9h9c1.4 0 2.5 1.1 2.5 2.5v8.2c0 1.4-1.1 2.5-2.5 2.5H5.3c-1.4 0-2.5-1.1-2.5-2.5z" fill="#8B7BF0"/></svg>`;
export const niImport = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M13 4v10.6M13 14.6l-3.9-3.9M13 14.6l3.9-3.9" stroke="#6C63E8" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.6 15.4v4c0 1.4 1.1 2.5 2.5 2.5h11.8c1.4 0 2.5-1.1 2.5-2.5v-4" stroke="#6C63E8" stroke-width="1.85" stroke-linecap="round"/></svg>`;
export const niPaste = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><rect x="5.2" y="4.4" width="15.6" height="18.2" rx="2.6" stroke="#2B2C33" stroke-width="1.75"/><path d="M9.6 4.6V3.2h6.8v1.4" stroke="#2B2C33" stroke-width="1.75" stroke-linecap="round"/><path d="M9.2 10.4h7.6M9.2 14h7.6M9.2 17.6h4.8" stroke="#2B2C33" stroke-width="1.5" stroke-linecap="round"/></svg>`;
export const niScan = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M3.4 8.8V6.2c0-1.6 1.3-2.8 2.8-2.8H9M17 3.4h2.8c1.6 0 2.8 1.3 2.8 2.8v2.6M22.6 17.2v2.6c0 1.6-1.3 2.8-2.8 2.8H17M9 22.6H6.2c-1.6 0-2.8-1.3-2.8-2.8v-2.6" stroke="#2B2C33" stroke-width="1.8" stroke-linecap="round"/><circle cx="13" cy="13" r="3.5" stroke="#2B2C33" stroke-width="1.7"/></svg>`;
export const niExtract = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><path d="M6.2 3.4h9.2l4.4 4.4v14.8H6.2z" stroke="#2B2C33" stroke-width="1.75" stroke-linejoin="round"/><path d="M15.2 3.6v4.4h4.4" stroke="#2B2C33" stroke-width="1.75" stroke-linejoin="round"/><path d="M9.4 17.4h7.2M9.4 20.4h4.6" stroke="#2B2C33" stroke-width="1.5" stroke-linecap="round"/></svg>`;
export const niVoice = `<svg width="26" height="26" viewBox="0 0 26 26" fill="none"><g stroke="#2B2C33" stroke-width="1.85" stroke-linecap="round"><path d="M3.8 11.2v3.6M7.9 8.4v9.2M12 5.4v15.2M16.1 9.2v7.6M20.2 11.6v2.8"/></g></svg>`;

/* 我的页 */
export const meCloud = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M5.6 13.6a3.5 3.5 0 01.3-7 4.8 4.8 0 019 1.2 3 3 0 01-.8 5.8" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/><path d="M3.6 16.4h12.8" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>`;
export const meTrash = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M3.9 5.4h12.2M7.6 5.2V3.6h4.8v1.6M5.4 5.4l.7 10.6h7.8l.7-10.6" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
export const meExport = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M10 3v9.4M10 12.4l-3.2-3.2M10 12.4l3.2-3.2" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.6 13.6v2.2c0 .9.7 1.6 1.6 1.6h9.6c.9 0 1.6-.7 1.6-1.6v-2.2" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>`;
export const meGear = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><path d="M3.4 6.6h13.2M3.4 13.4h13.2" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/><circle cx="7.3" cy="6.6" r="1.9" fill="#fff" stroke="currentColor" stroke-width="1.45"/><circle cx="13" cy="13.4" r="1.9" fill="#fff" stroke="currentColor" stroke-width="1.45"/></svg>`;
export const meHelp = `<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="7.2" stroke="currentColor" stroke-width="1.45"/><path d="M8.1 7.9a1.95 1.95 0 013.1 1.6c0 1.3-1.2 1.5-1.2 2.7" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/><circle cx="10" cy="14.2" r=".9" fill="currentColor"/></svg>`;
