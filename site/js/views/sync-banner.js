/* 同步状态条：冲突 / 离线时贴在页面顶部，桌面与手机共用
   冲突时给「导出本机 JSON」「恢复文档副本」，离线时给「重试同步」 */

export function createSyncBanner({ root, store, session, sync, go, render, toast, reconnect }) {
  const el = document.createElement('aside');
  el.className = 'sync-feedback';
  el.setAttribute('aria-label', '同步状态');
  el.hidden = true;
  el.innerHTML = `<p role="status" aria-live="polite"></p>
  <div class="sync-actions" data-conflict-actions hidden>
    <small>有差异的本机文档会保存为独立副本。JSON 备份包含本机文件夹结构。</small>
    <button type="button" data-export-draft>导出本机 JSON</button>
    <button type="button" data-recover-draft>恢复文档副本</button>
  </div>
  <button type="button" data-retry-sync hidden>重试同步</button>`;
  root.before(el);

  const message = el.querySelector('[role="status"]');
  const recover = el.querySelector('[data-recover-draft]');
  const retry = el.querySelector('[data-retry-sync]');
  const actions = el.querySelector('[data-conflict-actions]');

  function update(status = store.getStatus()) {
    const conflict = status === 'conflict';
    const offline = status === 'offline';
    const saving = status === 'saving';
    const label = conflict ? '同步冲突' : offline ? '未同步' : saving ? '保存中…' : '已保存';
    const desktop = root.querySelector('[data-saved]');
    const mobile = root.querySelector('[data-sync]');
    if (desktop) {
      desktop.textContent = label;
      desktop.classList.toggle('busy', saving);
    }
    if (mobile) mobile.textContent = saving ? '同步中' : conflict || offline ? label : '';

    el.hidden = !session.user || !(conflict || offline);
    document.body.classList.toggle('has-sync-feedback', !el.hidden);
    actions.hidden = !conflict;
    retry.hidden = !offline;
    message.textContent = conflict ? '同步发生冲突，本机草稿已保留。'
      : offline ? '暂时无法同步，编辑会保存在本机。' : '';
  }

  store.onSaveStatus((status) => update(status));
  // render() 会换掉顶栏节点，状态文字要跟着新 DOM 重挂
  new MutationObserver(() => update()).observe(root, { childList: true });

  el.querySelector('[data-export-draft]').addEventListener('click', () => {
    const json = JSON.stringify(store.workspaceDoc(), null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: '幕布本机草稿.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  retry.addEventListener('click', () => void reconnect());

  recover.addEventListener('click', async () => {
    recover.disabled = true;
    message.textContent = '正在读取云端版本…';
    try {
      if (!sync.ready()) await reconnect();
      const result = await sync.recover();
      if (!result) throw new Error('无法确认当前账号');
      if (result.firstId) go(`/doc/${result.firstId}`);
      else render();
      toast(result.count ? `已创建 ${result.count} 篇本机草稿副本` : '已载入云端工作区');
    } catch {
      message.textContent = '暂时无法恢复，草稿仍保留在本机。';
    } finally {
      recover.disabled = false;
    }
  });

  return { update };
}
