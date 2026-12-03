# 术语

| 词 | 指什么 |
|---|---|
| 文档 / doc | 一篇笔记，含 `outline` 与 `name`。节点类型 `doc`。 |
| 文件夹 / folder | 只装节点的容器，能嵌套。节点类型 `folder`。 |
| 主题 / 行 / line | 大纲里的一行，`{id, text, level, done, collapsed}`。中文界面叫「主题」。 |
| level | 缩进层级，0 是顶层。决定缩进与折叠的父子关系，不是字号。 |
| style | 字号档位 `0=H1 1=H2 2=H3 3=正文`，只改视觉，不影响层级。 |
| 折叠 / collapsed | 该行有子主题时收起，子主题不渲染但仍在数组里。 |
| 聚焦 / focus | 只显示某个主题及其子主题的独立视图，`ui.focusId`。 |
| 桌面壳 / 移动壳 | `≤760px` 时整页换成手机界面（dock + 卡片），不是把桌面版缩小。 |
| rev | 服务器侧版本号，每次成功 PUT +1，用于乐观锁；不一致返回 409。 |
| 待送出 / pending | 本地有改动还没确认推到服务器（关页太快会留下），下次启动以本地为准补传。 |
| 离线模式 | 连不上 `/api` 时用本地缓存继续编辑，状态显示「未同步」。 |
| 编辑态 | 手机文档正文天生可改；聚焦正文后工具栏显示，点正文外或失焦后收起。`ui.mEditing`。 |
| 阅读态查找 | 顶栏放大镜进入，正文命中用 Highlight API 标注，可上一个/下一个；不改文档内容。 |
| 富文本 / rich | 行内格式范围 `[{start,end,fmt}]`，偏移按 `text` 的 UTF-16 计；整行格式仍走 `node.fmt / color / mark / style`。 |
| 草稿冲突 / conflict | 服务器 rev 与本地基线不一致（409）。本机草稿保留，可导出 JSON 或恢复成独立文档副本，不自动覆盖。 |
| 草稿副本 | 冲突恢复时把本机改动另存为「××（本机草稿）」新文档，云端原文档不动。 |
| 同步元数据 / sync metadata | `pending / baseRev / conflict / generation / owner` 的持久化事实与不变式，由 `sync-metadata` 集中持有。 |
| 同步状态 / sync status | 由同步生命周期与 `pending / conflict` 派生的展示状态；两壳共享同一投影。 |
| 首屏数据 / seed | 首次进入时载入的示例 workspace；用户编辑后以本地与云端数据为准。 |
| 编辑会话 / editing session | 一次手机文档编辑中的撤销历史、组合输入与粘贴选择状态。 |
| 输入协奏器 / input concerto | 手机编辑时键盘、工具栏与 IME 的可见状态：idle、settling、active、composing。 |
