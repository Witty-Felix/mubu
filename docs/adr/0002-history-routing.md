# 0002 路由用 History API，不用 hash

## 背景
最初是纯静态站，用 `#/doc/d7` 最省事：不需要服务器任何配合，双击打开也能跑。上线后路径不美观，且分享出去像半成品。

## 决定
改成 `/doc/d7` 这类干净路径。`go()` 走 `history.pushState`；`popstate` 处理前进后退；启动时把老 `#/doc/xx` 用 `replaceState` 改写，旧收藏不失效。服务端由 nginx `try_files $uri $uri/ /index.html` 兜住刷新与直达。

## 代价
- `index.html` 里所有资源必须是站点绝对路径（`/js/...`）。用相对路径时，`/doc/d7` 会把它解析成 `/doc/js/...`，模块加载失败整页空白——这就是引入该方案当天踩的坑。
- 本地开发必须有回落服务器，`python -m http.server` 不再够用，改用 `site/tools/serve.mjs`。
