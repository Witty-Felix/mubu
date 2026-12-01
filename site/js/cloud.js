/* 与 /api 通讯：同源 cookie，写操作带自定义头 */
const HEADER = 'mubu';

async function request(path, { method = 'GET', body } = {}) {
  const headers = { 'x-requested-with': HEADER };
  if (body !== undefined) headers['content-type'] = 'application/json';

  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    throw Object.assign(new Error('网络不通'), { status: 0, cause: err });
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '请求失败'), { status: res.status, data });
  return data;
}

export const cloud = {
  me: () => request('/api/me'),
  login: (email, password) => request('/api/login', { method: 'POST', body: { email, password } }),
  register: (email, password) => request('/api/register', { method: 'POST', body: { email, password } }),
  logout: () => request('/api/logout', { method: 'POST', body: {} }),
  state: () => request('/api/state'),
  put: (doc, rev) => request('/api/state', { method: 'PUT', body: { doc, rev } }),
};
