/* 线上冒烟：确认部署的手机端新代码真的在跑（不依赖登录） */
import { launch, sleep, checker } from '../tools/cdp.mjs';
const b = await launch({ base: 'https://mubu.324614917.xyz', width: 390, height: 844, mobile: true });
const { check, finish } = checker();
await b.goto('/', 2000);
check('线上是 HTML 且渲染出壳', await b.ev(`!!document.getElementById('app') && document.getElementById('app').children.length > 0`), true);
// 新代码特征：mobile.css 里必有 --mi-kb；旧代码是 --mi-keyboard-inset
const css = await b.ev(`(async () => (await fetch('/css/mobile.css', {cache:'no-store'}).then(r => r.text())).includes('--mi-kb') )()`);
check('线上用的是新版 mobile.css（--mi-kb）', css, true);
const oldVar = await b.ev(`(async () => (await fetch('/css/mobile.css', {cache:'no-store'}).then(r => r.text())).includes('--mi-keyboard-inset') )()`);
check('旧变量 --mi-keyboard-inset 已移除', oldVar, false);
const js = await b.ev(`(async () => { const t = await fetch('/js/mobile-editor.js', {cache:'no-store'}).then(r => r.text()); return { kbMin: t.includes('kbMin'), wire: t.includes('mobileEditor.wire') || t.includes('function wire') }; })()`);
check('线上用的是新版 mobile-editor.js', js, { kbMin: true, wire: true });
check('无 JS 异常', b.errors, []);
b.close();
process.exit(finish() ? 1 : 0);
