/* 像素对照：原型（新交互）vs 线上手机端，同一批元素的计算样式逐项做差
   两边种子数据不同，所以先「归一化」：取第一行，强制 style / level，再量。
   用法：node prototype/diff-mobile-edit.mjs [prod] [proto] */
import { launch, sleep } from '../tools/cdp.mjs';
import { installWorkspaceFixture } from '../tools/tests/workspace-fixture.mjs';

const prodBase = process.argv[2] || 'http://127.0.0.1:5173';
const protoBase = process.argv[3] || 'http://127.0.0.1:5180';

const PROPS = [
  'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'width', 'height', 'background-color', 'border-radius',
  'box-shadow', 'outline-style', 'display', 'text-decoration-line',
];

const SEL = {
  prod: { ol: '.mi-ol', title: '.mi-title', toolbar: '.mi-toolbar', row: '.mi-row' },
  proto: { ol: '#ol', title: '#title', toolbar: '#toolbar', row: '.row-fmt' },
};

/* 归一到「第一行、指定 style、指定 level」，然后量 ln / tx / dot / bul / gd / caret */
function measure(side, styleValue, level) {
  const s = SEL[side];
  return `(async () => {
    const ln = document.querySelector(${JSON.stringify(s.ol)} + ' .ln');
    if (!ln) return { missing: 'no row' };
    const before = { style: ln.dataset.style, lv: ln.dataset.lv };
    /* 关掉 .dot 的 background transition（0.12s）再量，否则读到的是插值中的颜色 */
    const kill = document.createElement('style');
    kill.textContent = '.mi-ol .dot,.ol .dot{transition:none!important}';
    document.head.appendChild(kill);
    ln.dataset.style = '${styleValue}';
    ln.dataset.lv = '${level}';
    /* 等一帧：dataset 属性切换后，样式要在下一帧才稳定 */
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const pick = (el) => {
      if (!el) return null;
      const st = getComputedStyle(el);
      const out = {};
      for (const k of ${JSON.stringify(PROPS)}) out[k] = st.getPropertyValue(k);
      out.__lh = st.getPropertyValue('--lh').trim();
      const box = el.getBoundingClientRect();
      out.__box = [Math.round(box.width), Math.round(box.height)];
      return out;
    };
    const result = {
      ln: pick(ln),
      tx: pick(ln.querySelector('.tx')),
      dot: pick(ln.querySelector('.dot')),
      bul: pick(ln.querySelector('.bul')),
      gd: pick(ln.querySelector('.gd i')),
      caret: pick(ln.querySelector('.caret')),
    };
    ln.dataset.style = before.style;
    ln.dataset.lv = before.lv;
    kill.remove();
    return result;
  })()`;
}

function measureTitle(side) {
  const s = SEL[side];
  return `(() => {
    const el = document.querySelector(${JSON.stringify(s.title)});
    if (!el) return null;
    const st = getComputedStyle(el);
    const out = {};
    for (const k of ${JSON.stringify(PROPS)}) out[k] = st.getPropertyValue(k);
    const box = el.getBoundingClientRect();
    out.__box = [Math.round(box.width), Math.round(box.height)];
    return out;
  })()`;
}

function measureToolbar(side) {
  const s = SEL[side];
  return `(() => {
    const bar = document.querySelector(${JSON.stringify(s.toolbar)});
    const row = bar && (bar.querySelector(${JSON.stringify(s.row)}) || bar.firstElementChild);
    const pick = (el) => {
      if (!el) return null;
      const st = getComputedStyle(el);
      const out = {};
      for (const k of ${JSON.stringify(PROPS)}) out[k] = st.getPropertyValue(k);
      const box = el.getBoundingClientRect();
      out.__box = [Math.round(box.width), Math.round(box.height)];
      return out;
    };
    return { bar: pick(bar), row: pick(row), bold: pick(bar && bar.querySelector('.bd')) };
  })()`;
}

const prod = await launch({ base: prodBase, width: 390, height: 844, mobile: true });
const proto = await launch({ base: protoBase, width: 390, height: 844, mobile: true });
await installWorkspaceFixture(prod, prodBase);
await prod.goto('/doc/d7', 1200);
await proto.goto('/?v=new&kb=0', 1200);
await sleep(400);

const diffs = [];
const compare = (label, a, b) => {
  if (!a || !b) { diffs.push([label, 'MISSING', `${JSON.stringify(a)} vs ${JSON.stringify(b)}`]); return; }
  for (const key of Object.keys(a)) {
    if (JSON.stringify(a[key]) === JSON.stringify(b[key])) continue;
    diffs.push([label, key, `prod=${JSON.stringify(a[key])}  proto=${JSON.stringify(b[key])}`]);
  }
};

compare('title', await prod.ev(measureTitle('prod')), await proto.ev(measureTitle('proto')));
const tp = await prod.ev(measureToolbar('prod'));
const tq = await proto.ev(measureToolbar('proto'));
compare('toolbar', tp.bar, tq.bar);
compare('toolbar.row', tp.row, tq.row);
compare('toolbar.bold', tp.bold, tq.bold);
for (const styleValue of ['0', '1', '2', '3']) {
  for (const level of ['0', '1', '2']) {
    const a = await prod.ev(measure('prod', styleValue, level));
    const b = await proto.ev(measure('proto', styleValue, level));
    for (const part of ['ln', 'tx', 'dot', 'bul', 'gd', 'caret']) {
      /* L0 没有缩进竖线，两边都是 null，不必比较 */
      if (part === 'gd' && level === '0') continue;
      if (part === 'gd' && a?.[part] === null && b?.[part] === null) continue;
      compare(`S${styleValue}L${level}.${part}`, a?.[part], b?.[part]);
    }
  }
}

if (diffs.length) {
  for (const [label, prop, detail] of diffs) console.log(`DIFF  ${label.padEnd(20)} ${prop.padEnd(16)} ${detail}`);
  console.log(`\n${diffs.length} 处不一致`);
} else {
  console.log('全部一致：0 处偏差');
}
prod.close();
proto.close();
process.exit(diffs.length ? 1 : 0);
