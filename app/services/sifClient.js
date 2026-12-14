'use strict';

const { randomUUID } = require('crypto');
const config = require('../config');
const apolloClient = require('./apolloClient');
const { pickApolloToken } = require('./sessionService');

/**
 * SIF 数据源客户端。
 *
 * 请求经中间人（Apollo/mitmproxy）的 SOCKS5 代理转发，mitmproxy 会：
 * 1. 读取 x-token，根据账号池找到对应 SIF 账号；
 * 2. 注入真实 SIF sif_token cookie（以及百度统计等 session cookie）；
 * 3. 将 authorization header 替换为对应 SIF JWT（或保留透传由 SIF 直接验证）。
 *
 * 因此 sifClient 只需传入 x-token（同值作为 authorization 以保持 header 完整），
 * 不能预先设置 sif_token cookie，否则 mitmproxy 无法覆盖注入。
 */

let fallbackMachineId = '';

function resolveMachineId() {
  if (config.sif.machineId) return config.sif.machineId;
  if (!fallbackMachineId) fallbackMachineId = `Sif_${randomUUID()}`;
  return fallbackMachineId;
}

function buildReferer(baseUrl, params) {
  const keyword = encodeURIComponent(params.keyword);
  return `${baseUrl}/timemachine-product?country=${encodeURIComponent(params.marketplace)}`
    + `&keyword=${keyword}&type=2&asin=${keyword}`;
}

/**
 * 月份 -> 上游时间窗口参数。
 * 指定月份时按月回溯（timePieceValue 为月份首日）；未指定时使用最近 7 天。
 */
function buildTimePiece(month) {
  if (!month) {
    return { timePieceType: 'latelyDay', timePieceValue: '7' };
  }
  const value = `${month.slice(0, 4)}-${month.slice(4, 6)}-01`;
  return { timePieceType: 'month', timePieceValue: value };
}

/**
 * 查询产品时光机商品列表。
 * 分页大小固定 100、排序固定 nfScoreRatio 降序。
 * @param {object} params
 *   {marketplace, keyword, month?, page, listedSinceRange, listedSinceMonth}
 * @returns {Promise<object>} 上游原始信封 {code, data, message}
 */
async function postKeywordProducts(params) {
  const baseUrl = config.sif.baseUrl.replace(/\/+$/, '');
  // 轮询取 token，同一次请求用同一个值作为 x-token 和 authorization
  const token = await pickApolloToken();

  return apolloClient.post(
    `${baseUrl}${config.sif.productPath}`,
    {
      ...buildTimePiece(params.month),
      type: 2,
      pageNum: params.page,
      pageSize: 100,
      sortBy: 'nfScoreRatio',
      desc: true,
      showType: 1,
      listedSinceRange: params.listedSinceRange,
      listedSinceMonth: params.listedSinceMonth,
      condition: '',
      searchKeyword: params.keyword
    },
    {
      xToken: token,
      headers: {
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
        // sec-ch-ua 版本须与 user-agent 中的 Chrome 版本一致，避免指纹检测
        'sec-ch-ua': '"Microsoft Edge";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
        origin: baseUrl,
        referer: buildReferer(baseUrl, params),
        'user-agent': config.sif.userAgent,
        authorization: token
        // 不设置 cookie：mitmproxy 会根据 x-token 注入真实的 SIF sif_token cookie；
        // 若此处预先设置 sif_token，会导致注入失败（浏览器/代理不覆盖同名 cookie）
      },
      params: {
        country: params.marketplace,
        _t: Date.now(),
        _m: resolveMachineId()
      },
      timeout: config.sif.timeoutMs,
      successCodes: [1, 200]
    }
  );
}

module.exports = { postKeywordProducts };
