/* 纯逻辑测试：不依赖数据库，直接跑 crypto.js */
import {
  hashPassword, verifyPassword, newToken, hashToken, readCookie,
  sessionCookie, clearCookie, normalizeEmail, checkPassword,
} from '../src/crypto.js';

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('ok  ', name); }
  else { fail++; console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); }
};

/* 口令 */
const h1 = hashPassword('correct horse battery');
check('同一口令两次加盐不同', h1.pass !== hashPassword('correct horse battery').pass, true);
check('正确口令可验证', verifyPassword('correct horse battery', h1.salt, h1.pass), true);
check('错误口令验证失败', verifyPassword('wrong password', h1.salt, h1.pass), false);
check('空口令验证失败', verifyPassword('', h1.salt, h1.pass), false);
check('salt 长度 32 hex', h1.salt.length, 32);
check('hash 长度 128 hex', h1.pass.length, 128);

/* 会话 token */
const t1 = newToken(), t2 = newToken();
check('token 每次不同', t1 !== t2, true);
check('token 足够长', t1.length >= 40, true);
check('token 哈希稳定', hashToken(t1), hashToken(t1));
check('不同 token 哈希不同', hashToken(t1) !== hashToken(t2), true);

/* cookie */
const c = sessionCookie('abc123', true);
check('https 下带 Secure', c.includes('Secure') && c.includes('HttpOnly') && c.includes('SameSite=Lax'), true);
check('http 下不带 Secure', sessionCookie('abc', false).includes('Secure'), false);
check('cookie 里没有明文 key', clearCookie(true).includes('Max-Age=0'), true);
check('解析 cookie', readCookie('a=1; mubu_session=abc123; b=2'), 'abc123');
check('缺 cookie 返回 null', readCookie('a=1; b=2'), null);
check('没有 header 返回 null', readCookie(undefined), null);
check('URL 编码能还原', readCookie('mubu_session=a%2Bb'), 'a+b');

/* 邮箱与口令校验 */
check('邮箱统一小写去空格', normalizeEmail('  Zhen@Example.COM '), 'zhen@example.com');
check('缺 TLD 拒掉', normalizeEmail('a@b'), null);
check('空邮箱拒掉', normalizeEmail(''), null);
check('7 位口令拒掉', checkPassword('1234567'), '密码至少 8 位');
check('8 位口令通过', checkPassword('12345678'), null);
check('超长口令拒掉', checkPassword('x'.repeat(201)), '密码太长');

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
