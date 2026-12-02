# 代码规范（判断题部分）

机械可查的规则已经写成脚本，跑 `npm run check`：语法、`index.html` 资源必须绝对路径、断点与 `constants.js` 一致、写接口头两端一致、色板只在 `constants.js` 定义。下面这些脚本判不了，靠 review 时人/agent 把关。

## 结构

- **`app.js` 只放启动、路由、渲染入口、同步**。新增的交互逻辑进 `js/views/` 或单独的模块；`app.js` 已经偏大，再往里堆之前先想清楚归属。
- **模型层（`model.js`）不碰 DOM、不碰存储**，视图层不直接改 `outline` 里的字段再自己重绘——改数据走 model 的函数，重绘走 `render()`。
- 结构能不能改由 model 判定：`canIndent` / `canMoveBlock` / `previousSiblingIndex`；视图只读这些结果去置灰按钮，别再各写一份条件（曾出现两处判定写反）。
- 同一份「概念」只允许有一个常量来源：颜色、断点、自定义头都在 `js/constants.js`；前后端共用的值在两边都写注释指回对方。

## 数据

- 写操作一律先改内存、再 `touch()`（会触发保存），不要手动拼 `save()` 调用。
- 任何「用服务器覆盖本地」的地方，先判断本地有没有未送出的改动，宁可多传一次也不静默丢编辑。
- 乐观锁冲突（409）不自动合并，也不要用云端覆盖本机：本机草稿留在 `store`，由用户显式「导出 / 恢复为独立副本」处理。自动覆盖会让「另一台设备改过」直接变成丢数据。
- 同步展示状态只由 `sync-status` 从 lifecycle 与 pending/conflict 派生；`store / sync / app` 不直接写展示状态。
- `pending / baseRev / conflict / generation / owner` 的不变式只由 `sync-metadata` 修改；测试通过 workspace repository 的可观察结果验证，不手拼缓存格式。

## 移动端

- 手机是**独立一套壳**（`views/mobile.js` + `css/mobile.css`），不是桌面版的窄屏样式。改交互时两边都要想一遍：手机没有 hover、没有右键、没有键盘 Tab。
- 手机**没有阅读 / 编辑双态**：正文天生可改，点字就把光标放上去（`prototype/mobile-edit/index.html` 定下的手感）。没有「编辑」「完成」按钮，也不给整行加底纹或方框——编辑状态只靠光标和工具栏表达。
- 工具栏是**固定定位的一行**，键盘落定后再滑上来（慢半拍是刻意的）；键盘只改 `--mi-kb` 和正文底部留白，不许压缩正文区高度，否则会「整页被顶上去」。
- 点正文以外（顶栏、空白）立刻结束编辑；顶栏、工具栏、面板内部的按钮不算「离开正文」。
- `ui.mLine` 存的是**主题 id**，不是数组下标；结构一变下标就错位。程序化聚焦不一定会发 `focusin`，取当前行要以 `document.activeElement` 为准。
- 结构类改动（拆分、缩进、删除、重排、折叠）必须走 `record()` 快照，撤销才能连子树一起回退；浏览器原生撤销只管文本。
- 中文输入法组词期间（`composing` / `keyCode 229`）不许处理回车与快捷键，否则候选词确认会多建一条主题。
- IME 守卫与键盘 settling 策略只由 `input-concerto` 决策；`mobile-editor` 只提供 DOM/键盘事实并执行效果，`mobile-session-core` 只保留跨行 composition 与文档动作。
- 富文本存 `node.rich`（UTF-16 范围 + 格式），`node.text` 始终是纯文本：搜索、导图、导出都读它。

## 文案

- 没做的入口标「未做」并给提示，不要假装能用；按钮点了没反应比提示“还没做”更糟。
