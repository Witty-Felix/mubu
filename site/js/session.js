/* 当前会话（内存里，刷新后由 /api/me 重新确认） */
export const session = {
  user: null,
  rev: 0,
  offline: false,
  mode: 'login',
  error: '',
  busy: false,
};
