import { session } from '../session.js';
import { logo } from '../icons.js';
import { esc } from '../util.js';

export function authHTML() {
  const isReg = session.mode === 'register';
  return `<div class="auth">
    <div class="auth-card">
      <div class="auth-brand"><span class="auth-logo">${logo(22)}</span>幕布</div>
      <h1 class="auth-title">${isReg ? '创建账号' : '登录后继续'}</h1>
      <p class="auth-sub">文档存在服务器，换设备也能接着写。</p>
      <form id="authForm" novalidate>
        <label class="auth-field">
          <span>邮箱</span>
          <input id="authEmail" type="email" inputmode="email" autocomplete="username"
                 placeholder="you@example.com" spellcheck="false" value="${esc(session.email || '')}">
        </label>
        <label class="auth-field">
          <span>密码</span>
          <input id="authPass" type="password" autocomplete="${isReg ? 'new-password' : 'current-password'}"
                 placeholder="${isReg ? '至少 8 位' : '输入密码'}">
        </label>
        ${session.error ? `<div class="auth-err">${esc(session.error)}</div>` : ''}
        <button class="auth-submit" type="submit" ${session.busy ? 'disabled' : ''}>
          ${session.busy ? '请稍候…' : (isReg ? '注册并登录' : '登录')}
        </button>
      </form>
      <button class="auth-switch" data-act="auth-mode">
        ${isReg ? '已有账号，去登录' : '还没有账号？注册'}
      </button>
      <p class="auth-note">第一个注册的账号即管理员；之后如需再开账号，请在服务器打开 <code>ALLOW_SIGNUP=1</code>。</p>
    </div>
  </div>`;
}

export function splashHTML() {
  return `<div class="auth"><div class="auth-splash">正在连接…</div></div>`;
}
