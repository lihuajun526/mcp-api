'use strict';

const { queryProductTimeMachine } = require('../../services/queries/productTimeMachineQuery');
const { buildSuccess } = require('../../toolResponse');
const { assertToolMarketplace } = require('../../utils/marketplace');
const { assertMonth } = require('../../utils/validation');

// 分页大小与排序方式固定，不开放自定义
const PAGE_SIZE = 100;
const SORT_BY = 'nfScoreRatio';

function paramError(message) {
  const err = new Error(message);
  err.code = -32602;
  return err;
}

/** 产品时光机仅回溯最近 24 个月（含当前月），且不允许未来月份。 */
function assertRecentMonth(month) {
  const now = new Date();
  const current = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const target = Number(month.slice(0, 4)) * 12 + Number(month.slice(4, 6)) - 1;
  if (target > current) throw paramError('month cannot be in the future');
  if (current - target >= 24) throw paramError('month must be within the last 24 months');
}

module.exports = {
  name: 'product_time_machine',

  async handle(args, user) {
    if (!args.marketplace) {
      throw paramError('marketplace is required');
    }
    const keyword = args.keyword == null ? '' : String(args.keyword).trim();
    if (!keyword) {
      throw paramError('keyword is required');
    }

    const marketplace = assertToolMarketplace('product_time_machine', args.marketplace);
    let month = null;
    if (args.month !== undefined && args.month !== null && args.month !== '') {
      month = assertMonth(args.month);
      assertRecentMonth(month);
    }

    const page = Math.max(Number(args.page) || 1, 1);
    const listedSinceRange =
      args.listedSinceRange === undefined || args.listedSinceRange === null || args.listedSinceRange === ''
        ? 'all'
        : String(args.listedSinceRange);
    const listedSinceMonth =
      args.listedSinceMonth === undefined || args.listedSinceMonth === null
        ? ''
        : String(args.listedSinceMonth);

    const data = await queryProductTimeMachine(user, {
      marketplace,
      keyword,
      month,
      page,
      size: PAGE_SIZE,
      sortBy: SORT_BY,
      desc: true,
      listedSinceRange,
      listedSinceMonth
    });
    return buildSuccess(args, data);
  }
};
