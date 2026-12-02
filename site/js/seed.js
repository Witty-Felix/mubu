import { mkOutline } from './model.js';
import { DEFAULT_MARK, TEXT_COLORS } from './constants.js';

/** 首次打开时的示例数据：id 固定，便于分享链接 */
const now = Date.now();
const ago = (min) => now - min * 60000;

function flags(ol, map) {
  Object.entries(map).forEach(([i, f]) => Object.assign(ol[+i], f));
  return ol;
}

const DOC_PLAN = mkOutline([
  [0, '产品设计'],
  [1, '设计系统重构'],
  [2, '统一组件库 v3'],
  [2, '设计令牌：色彩 / 间距 / 圆角'],
  [1, '交互原型：大纲与导图同屏'],
  [0, '技术架构'],
  [1, '前端性能'],
  [2, '首屏 < 1s'],
  [2, '包体拆分与预加载'],
  [1, '数据同步'],
  [2, '冲突合并策略'],
  [0, '团队建设'],
  [1, '招聘 · 前端 2 人'],
  [1, '双周内部分享'],
  [0, '增长'],
  [1, '内容运营'],
  [1, '渠道投放'],
]);
flags(DOC_PLAN, {
  0: { style: 0, icon: '🎯' },
  3: { todo: true },
  6: { todo: true, done: true },
  11: { desc: '先把人补齐，再谈节奏。' },
});

const DOC_REVIEW = mkOutline([
  [0, '使命'],
  [1, '给南昌助教们做榜样'],
  [2, '帮助长沙的学生们'],
  [3, '突破性格'],
  [3, '拓展认知'],
  [0, '需要精进的点'],
  [1, '没有提前规划好回南昌的行程'],
  [1, '没有每天结束带南昌助教总结'],
  [1, '没有帮助他们精进成长'],
  [1, '没有提前和他们同频离开长沙前表达感恩'],
  [1, '对学生英文上不够严格'],
  [0, '做的好的点'],
  [1, '主动操心'],
  [1, '突破自己'],
  [1, '感恩'],
  [1, '把自己的事交出去'],
  [1, '找老师借力'],
  [0, '对学生'],
  [1, '美娟'],
  [1, '柯安'],
]);
flags(DOC_REVIEW, { 5: { style: 0 }, 6: { color: TEXT_COLORS[2] } });

const DOC_BOOK = mkOutline([
  [0, '两个系统'],
  [1, '系统一：快、自动、省力'],
  [1, '系统二：慢、费力、需要专注'],
  [0, '常见偏误'],
  [1, '锚定效应'],
  [1, '可得性启发'],
  [1, '损失厌恶'],
  [0, '对我的启发'],
  [1, '重要决定要强制慢下来'],
  [1, '给直觉留一个复核环节'],
]);
flags(DOC_BOOK, { 8: { mark: DEFAULT_MARK } });

const DOC_ENGLISH = mkOutline([
  [0, '主题池'],
  [1, 'Describe your ideal weekend'],
  [1, 'A skill you want to learn'],
  [1, 'Something you changed your mind about'],
  [0, '主持排班'],
  [1, '第 1 周 · 榛佑'],
  [1, '第 2 周 · 待定'],
]);

const DOC_Q4 = mkOutline([
  [0, '做对的'],
  [1, '把设计系统提前到 Q3 做'],
  [1, '周会砍到 30 分钟'],
  [0, '做错的'],
  [1, '同时开了三个方向'],
  [0, '下次不做'],
  [1, '没有验收标准就开工'],
]);

const DOC_CHECKIN = mkOutline([
  [0, '12 天节奏'],
  [1, '输入：每天一个来源'],
  [1, '加工：写成自己的话'],
  [1, '输出：发出去'],
]);
flags(DOC_CHECKIN, { 1: { todo: true }, 2: { todo: true }, 3: { todo: true } });

const DOC_WEEKLY = mkOutline([
  [0, '本周进展'],
  [1, '设计系统组件库推进到 v3'],
  [1, '导图同屏方案定稿'],
  [0, '风险'],
  [1, '前端人力缺口 1 人'],
  [0, '下周'],
  [1, '灰度 10% 用户'],
]);

const DOC_PLAN2 = mkOutline([
  [0, 'Q1 目标'],
  [1, '跑通核心闭环'],
  [1, '把编辑器稳定性做到 99.9%'],
  [0, '拆解'],
  [1, '一月：埋点与基线'],
  [1, '二月：性能专项'],
]);

const DOC_READING = mkOutline([
  [0, '想读'],
  [1, '《卡片笔记写作法》'],
  [1, '《思考，快与慢》'],
  [0, '在读'],
  [1, '《设计中的设计》'],
]);
flags(DOC_READING, { 1: { todo: true, done: true }, 2: { todo: true } });

const DOC_LIST = mkOutline([
  [0, '单链表'],
  [1, '头插法建表'],
  [1, '尾插法建表'],
  [0, '常见坑'],
  [1, '删除节点要先判空'],
]);

const DOC_TREE = mkOutline([
  [0, '二叉树遍历'],
  [1, '前序 / 中序 / 后序'],
  [1, '层序用队列'],
]);

export function buildSeed() {
  const nodes = {};
  const put = (n) => { nodes[n.id] = n; return n; };
  const folder = (id, name, parent, createdAt) =>
    put({ id, type: 'folder', name, parent, createdAt, updatedAt: createdAt });
  const doc = (id, name, parent, outline, createdAt, desc = '') =>
    put({ id, type: 'doc', name, parent, outline, createdAt, updatedAt: createdAt, desc });

  folder('f1', '工作', null, ago(60 * 24 * 30));
  folder('f2', '学习', null, ago(60 * 24 * 28));
  folder('f3', '生活', null, ago(60 * 24 * 20));
  folder('f4', '数据结构', 'f2', ago(60 * 24 * 12));

  doc('d1', '2026 产品规划', null, DOC_PLAN, ago(3), '把明年的产品节奏先摊开，再收敛到三条主线。');
  doc('d2', '长沙提升课复盘 11.19 ~ 11.22', 'f1', DOC_REVIEW, ago(60 * 8), '写给下一次的自己：哪里做对了，哪里还能更好。');
  doc('d3', '读书笔记 · 思考，快与慢', 'f2', DOC_BOOK, ago(60 * 26));
  doc('d4', '英语角活动清单', 'f3', DOC_ENGLISH, ago(60 * 49));
  doc('d5', 'Q4 复盘', 'f1', DOC_Q4, ago(60 * 24 * 6));
  doc('d6', '知识库 12 天打卡', 'f2', DOC_CHECKIN, ago(60 * 24 * 7));
  doc('d7', '周会纪要 12.01', 'f1', DOC_WEEKLY, ago(60 * 2));
  doc('d8', 'Q1 拆解', null, DOC_PLAN2, ago(60 * 25));
  doc('d9', '待读清单', 'f2', DOC_READING, ago(60 * 24 * 3));
  doc('d10', '链表', 'f4', DOC_LIST, ago(60 * 24 * 8));
  doc('d11', '二叉树', 'f4', DOC_TREE, ago(60 * 24 * 8));

  return {
    v: 1,
    ws: '榛佑的知识库',
    nodes,
    roots: ['d1', 'f1', 'f2', 'f3'],
    recent: ['d7', 'd1', 'd2', 'd8', 'd3', 'd4'],
  };
}
