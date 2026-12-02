## 仓库结构

- `site/` —— 线上网站（无构建，原生 ES 模块 + CSS）。`site/js/app.js` 是启动/路由/渲染入口，同步在 `site/js/sync.js`，手机编辑交互在 `site/js/mobile-editor.js`，行内格式在 `site/js/rich-text.js`，视图在 `site/js/views/`，手机与桌面是两套壳。
- `server/` —— `/api/*` 后端（Node + Postgres），部署拓扑见下方 Deploy。
- `prototype/mobile-edit/index.html` —— **手机端改字的准绳**。改 `mobile-editor.js` 或 `css/mobile.css` 之前先读它：点哪改哪、没底纹没方框、工具栏等键盘落定、高亮只盖字。改完用 `npm run proto:serve` + `npm run test:pixel`（与原型逐项比对计算样式，要求 0 偏差）和 `npm run test:accept`（按原型 20 条判据验收）确认，别只靠肉眼。
- `prototype/mubu-app.html` —— 桌面界面原型，改桌面 UI 前先看它。

## 命令

改完代码跑 `npm run check`（语法 + 资源绝对路径 + 断点/色板/写接口头一致性）。本地看效果用 `npm run serve`（带前端路由回落，行为与线上一致）。回归：`npm run test:model`（结构规则）、`npm run test:sync`（冲突草稿）、`npm run test:route`（路径与双壳）、`npm run test:mobile`（手机编辑全流程）、`npm run test:smoke`（静态资源类型与 404，需先起服务）。提交前钩子 `.githooks/pre-commit` 跑 check + 两个纯逻辑测试，已由 `core.hooksPath` 启用。浏览器测试先起 `npm run serve`；`npm run test:pixel` / `npm run test:accept` 还需 `npm run proto:serve`。其余脚本见 `package.json`。

## 部署

线上是阿里云 ECS 上的 Docker，不是托管平台；改前端、改接口、改 nginx、备份、回滚的具体命令都在 `docs/deploy.md`。动生产之前先读它。

## 规范

`CODING_STANDARDS.md` 是 review 时看的判断题（分层、数据流、移动端）。机械规则已进 `npm run check`，不用手写。

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues in `Witty-Felix/mubu`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Five default triage labels, strings equal to their roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` at the repo root plus `docs/adr/`. See `docs/agents/domain.md`.
