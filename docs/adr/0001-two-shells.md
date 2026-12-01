# 0001 桌面与手机是两套壳，不是一套响应式

## 背景
原型 `prototype/mubu-app.html` 里 PC 与手机是完全不同的界面：PC 是侧栏 + 大纲，手机是页签 + 双列卡片 + 悬浮 dock + 底部两排工具栏。第一版只把桌面版压窄，被指出「和电脑端一模一样」。

## 决定
`≤760px` 时整页换成移动壳（`views/mobile.js` + `css/mobile.css`），由 `constants.js` 的 `BP_MOBILE` 与 `matchMedia` 切换；两套壳共用 `store` / `model` / `cloud`。

## 代价
- 同一个功能要写两遍交互（例如删除确认：桌面用 toast 菜单，手机用底部面板）。
- 路由要照顾手机专属页（`/me`、`/templates`），桌面宽度下回落到首页。

## 收益
手机上是真正的 App 手感，而不是缩小版网页；符合原型。
