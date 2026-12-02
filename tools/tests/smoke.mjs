/* 静态站冒烟：只验“服务器把东西按对的类型吐出来”，不开浏览器
   用法：node tools/tests/smoke.mjs [http://127.0.0.1:5173]
   覆盖过两次真事故：根路径被当二进制下载、缺失资源被回落成 HTML */

const base = process.argv[2] || 'http://127.0.0.1:5173';
const fails = [];
const check = (name, got, want) => {
  const good = got === want;
  console.log(good ? 'ok  ' : 'FAIL', name, good ? '' : `\n  got  ${got}\n  want ${want}`);
  if (!good) fails.push(name);
};

async function head(path) {
  const res = await fetch(base + path, { redirect: 'manual' });
  return { status: res.status, type: (res.headers.get('content-type') || '').split(';')[0].trim() };
}

const root = await head('/');
check('根路径 200', root.status, 200);
check('根路径按 HTML 返回', root.type, 'text/html');

const deep = await head('/doc/d1');
check('深链回落 200', deep.status, 200);
check('深链是 HTML', deep.type, 'text/html');

const js = await head('/js/app.js');
check('入口脚本 200', js.status, 200);
check('脚本类型正确', js.type, 'application/javascript');

const css = await head('/css/mobile.css');
check('样式 200', css.status, 200);
check('样式类型正确', css.type, 'text/css');

const missing = await head('/js/does-not-exist.js');
check('缺失脚本 404（与线上 nginx 一致）', missing.status, 404);

const missingCss = await head('/css/nope.css');
check('缺失样式 404', missingCss.status, 404);

console.log(`\n${fails.length ? fails.length + ' 项失败' : '全部通过'}`);
process.exit(fails.length ? 1 : 0);
