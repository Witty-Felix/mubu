/* 浏览器回归的固定 workspace：与生产 seed 解耦。
   通过 workspace repository 的公开入口写入，后续导航保留测试中的编辑与冲突状态。 */
export const TEST_WORKSPACE = {
  v: 1,
  ws: '测试知识库',
  prefs: { expanded: [], sort: 'custom', listView: false },
  roots: ['d7', 'd1'],
  recent: ['d7', 'd1'],
  nodes: {
    d7: {
      id: 'd7', type: 'doc', name: '周会纪要 12.01', parent: null,
      createdAt: 1796035200000, updatedAt: 1796035200000, desc: '',
      outline: [
        { id: 't71', text: '本周进展', level: 0, done: false, collapsed: false },
        { id: 't72', text: '设计系统组件库推进到 v3', level: 1, done: false, collapsed: false },
        { id: 't73', text: '导图同屏方案定稿', level: 1, done: false, collapsed: false },
        { id: 't74', text: '风险', level: 0, done: false, collapsed: false },
        { id: 't75', text: '前端人力缺口 1 人', level: 1, done: false, collapsed: false },
        { id: 't76', text: '下周', level: 0, done: false, collapsed: false },
        { id: 't77', text: '灰度 10% 用户', level: 1, done: false, collapsed: false },
      ],
    },
    d1: {
      id: 'd1', type: 'doc', name: '2026 产品规划', parent: null,
      createdAt: 1795500000000, updatedAt: 1795500000000, desc: '',
      outline: [
        { id: 't11', text: '产品设计', level: 0, done: false, collapsed: false },
        { id: 't12', text: '设计系统重构', level: 1, done: false, collapsed: false },
        { id: 't13', text: '统一组件库 v3', level: 2, done: false, collapsed: false },
        { id: 't14', text: '设计令牌：色彩 / 间距 / 圆角', level: 2, done: false, collapsed: false },
        { id: 't15', text: '交互原型：大纲与导图同屏', level: 1, done: false, collapsed: false },
        { id: 't16', text: '技术架构', level: 0, done: false, collapsed: false },
        { id: 't17', text: '前端性能', level: 1, done: false, collapsed: false },
        { id: 't18', text: '首屏 < 1s', level: 2, done: false, collapsed: false },
        { id: 't19', text: '包体拆分与预加载', level: 2, done: false, collapsed: false },
        { id: 't20', text: '数据同步', level: 1, done: false, collapsed: false },
        { id: 't21', text: '冲突合并策略', level: 2, done: false, collapsed: false },
        { id: 't22', text: '团队建设', level: 0, done: false, collapsed: false },
      ],
    },
  },
};

export async function installWorkspaceFixture(browser, base) {
  await browser.goto('/', 300);
  await browser.ev(`(async () => {
    const { workspace } = await import('/js/store.js');
    workspace.adoptWorkspace(${JSON.stringify(TEST_WORKSPACE)}, 0, false);
    return true;
  })()`);
}
