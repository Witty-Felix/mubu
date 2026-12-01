import { mapTree, textWidth } from '../model.js';
import { esc } from '../util.js';
import { ui } from '../store.js';

const THEME = {
  line: '#D3D6E2',
  n0Fill: '#1B1D24', n0Stroke: 'none', n0Text: '#fff',
  n1Fill: '#F2F4FB', n1Stroke: '#DFE3F0', n1Text: '#1F2230',
  n2Fill: '#FFFFFF', n2Stroke: '#E8E9EF', n2Text: '#4A4B55',
};

const NODE_H = 30;
const PADX = 13;
const GAP = 38;
const XS = [0, 168, 328, 470, 600];
const FS = [14, 12.6, 12.2, 12, 12];

export function mindmapSVG(tree, opts = {}) {
  const raw = !!opts.raw;
  const xOf = d => (XS[d] !== undefined ? XS[d] : d * 140);
  const fOf = d => (FS[d] !== undefined ? FS[d] : 12);
  let leafY = 0;
  const all = [];

  function lay(n, depth) {
    const o = { t: n.t, depth, kids: [] };
    o.w = textWidth(n.t, fOf(depth)) + PADX * 2;
    o.x = xOf(depth);
    if (n.c.length) {
      o.kids = n.c.map(c => lay(c, depth + 1));
      o.y = (o.kids[0].y + o.kids[o.kids.length - 1].y) / 2;
    } else {
      o.y = leafY;
      leafY += GAP;
    }
    all.push(o);
    return o;
  }

  const rootNode = lay(tree, 0);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  all.forEach(o => {
    minX = Math.min(minX, o.x);
    maxX = Math.max(maxX, o.x + o.w);
    minY = Math.min(minY, o.y - NODE_H / 2);
    maxY = Math.max(maxY, o.y + NODE_H / 2);
  });

  const PAD = 26;
  const vbX = minX - PAD;
  const vbY = minY - PAD;
  const vbW = (maxX - minX) + PAD * 2;
  const vbH = (maxY - minY) + PAD * 2;
  const ox = -minX, oy = -minY;

  let paths = '', nodes = '';
  all.forEach(o => {
    o.kids.forEach(c => {
      const x1 = o.x + o.w + ox, y1 = o.y + oy;
      const x2 = c.x + ox, y2 = c.y + oy;
      const mx = x1 + (x2 - x1) * 0.52;
      paths += `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${THEME.line}" stroke-width="1.4" stroke-linecap="round"/>`;
    });
  });
  all.forEach(o => {
    const x = o.x + ox;
    const h = o.depth === 0 ? 34 : NODE_H;
    const y = o.y + oy - h / 2;
    const fill = o.depth === 0 ? THEME.n0Fill : o.depth === 1 ? THEME.n1Fill : THEME.n2Fill;
    const stroke = o.depth === 0 ? THEME.n0Stroke : o.depth === 1 ? THEME.n1Stroke : THEME.n2Stroke;
    const color = o.depth === 0 ? THEME.n0Text : o.depth === 1 ? THEME.n1Text : THEME.n2Text;
    const weight = o.depth === 0 ? 600 : o.depth === 1 ? 500 : 400;
    nodes += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${o.w.toFixed(1)}" height="${h}" rx="${o.depth === 0 ? 9 : 7}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`
      + `<text x="${(x + o.w / 2).toFixed(1)}" y="${(y + h / 2).toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${fOf(o.depth)}" font-weight="${weight}" fill="${color}">${esc(o.t)}</text>`;
  });

  // raw：按 1:1 出图交给容器滚动（手机）；否则等比缩放到容器（桌面）
  const dim = raw ? ` width="${vbW.toFixed(0)}" height="${vbH.toFixed(0)}"` : '';
  const fit = raw ? '' : ' preserveAspectRatio="xMidYMid meet"';
  // 根节点坐标：手机进图后用它把视口滚到根附近
  const rx = (rootNode.x + ox - vbX).toFixed(0);
  const ry = (rootNode.y + oy - vbY).toFixed(0);
  return `<svg${dim} data-rootx="${rx}" data-rooty="${ry}" viewBox="${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}"${fit} xmlns="http://www.w3.org/2000/svg" role="img" aria-label="思维导图">${paths}${nodes}</svg>`;
}

export function mapHTML(doc) {
  const tree = mapTree(doc.outline, doc.name);
  return `<div class="mv">
    <div class="mv-stage" style="--z:${ui.mapZoom}">${mindmapSVG(tree)}</div>
    <div class="mv-zoom">
      <b data-act="map-zoom" data-d="-1" role="button" tabindex="0" aria-label="缩小">−</b>
      <span>${Math.round(ui.mapZoom * 100)}%</span>
      <b data-act="map-zoom" data-d="1" role="button" tabindex="0" aria-label="放大">+</b>
      <b data-act="map-zoom" data-d="0" role="button" tabindex="0" aria-label="适应窗口" title="适应窗口">⤢</b>
    </div>
  </div>`;
}
