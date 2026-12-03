/* 路由回归：干净路径、前进后退、旧 hash 链接迁移、手机专属页
   用法：node tools/tests/route.mjs [http://127.0.0.1:5173] */
import { launch, checker } from '../cdp.mjs';
import { installWorkspaceFixture } from './workspace-fixture.mjs';

const base = process.argv[2] || 'http://127.0.0.1:5173';
const b = await launch({ base });
await installWorkspaceFixture(b, base);
const { check, finish } = checker();

/* 直达：路径本身就是入口 */
await b.goto('/doc/d7');
check('直达 /doc/d7 渲染出文档', await b.ev(`document.querySelector('.doc-title')?.textContent || ''`), '周会纪要 12.01');
check('地址栏没有 #', await b.ev(`location.hash`), '');
check('路径正确', await b.ev(`location.pathname`), '/doc/d7');

await b.goto('/doc/d7/map');
check('直达导图视图', await b.ev(`!!document.querySelector('.mv svg')`), true);

await b.goto('/');
check('根路径是我的文档', await b.ev(`document.querySelectorAll('.gv-item').length > 0`), true);

/* 点开 → 后退 */
await b.ev(`[...document.querySelectorAll('[data-act="open-doc"]')][0].click()`);
await new Promise(r => setTimeout(r, 500));
check('点开文档后是干净路径', /^\/doc\/[^/]+$/.test(await b.ev(`location.pathname`)), true);
await b.ev(`history.back()`);
await new Promise(r => setTimeout(r, 600));
check('后退回到列表', await b.ev(`location.pathname`), '/');
check('后退后渲染列表', await b.ev(`document.querySelectorAll('.gv-item').length > 0`), true);

/* 旧链接 */
await b.goto('/#/doc/d1');
check('旧 hash 链接被改写', await b.ev(`location.pathname`), '/doc/d1');
check('旧链接仍打开对应文档', await b.ev(`document.querySelector('.doc-title')?.textContent || ''`), '2026 产品规划');

/* 别名与坏路径 */
await b.goto('/all');
check('/all 归一到 /', await b.ev(`location.pathname`), '/');
await b.goto('/doc/not-a-real-id');
check('不存在的文档回落到首页', await b.ev(`document.querySelectorAll('.gv-item').length > 0`), true);

/* 手机专属页 */
await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await b.goto('/me');
check('手机 /me 是我的页', await b.ev(`!!document.querySelector('.mi-stats')`), true);
await b.goto('/templates');
check('手机 /templates 是捷径页', await b.ev(`document.querySelectorAll('.mi-tpl').length`), 6);

/* 手机导图：进图应滚到根节点，而不是停在顶部空白 */
await b.goto('/doc/d1/map');
check('手机导图根节点在视口内', await b.ev(`(() => {
  const box = document.querySelector('.mi-map');
  const svg = box && box.querySelector('svg');
  if (!box || !svg) return false;
  const rootY = +svg.dataset.rooty;
  return rootY >= box.scrollTop && rootY <= box.scrollTop + box.clientHeight;
})()`), true);

check('页面没有未捕获异常', b.errors.length, 0);
b.close();
process.exit(finish() ? 1 : 0);
