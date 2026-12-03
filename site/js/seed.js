import { TEXT_COLORS, MARK_COLORS } from './constants.js';
import { SEED_DOC } from './seed-data.js';
import { hydrateWorkspace } from './seed-pipeline.js';

/** 公开示例数据；私人导入由 tools/seed-from-mubu.mjs 写到未跟踪的 outputs/seed-data.local.js。 */
const COLORS = { ink: TEXT_COLORS[0], red: TEXT_COLORS[2], yellow: TEXT_COLORS[4], green: TEXT_COLORS[5], blue: TEXT_COLORS[6], purple: TEXT_COLORS[7] };
const MARKS = { red: MARK_COLORS[1], yellow: MARK_COLORS[0] };

export function buildSeed() {
  return hydrateWorkspace(SEED_DOC, { text: COLORS, mark: MARKS });
}
