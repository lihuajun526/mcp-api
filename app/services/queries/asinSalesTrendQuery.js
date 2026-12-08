const upstreamClient = require('../upstreamClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const sessionService = require('../sessionService');
const { transformAsinSalesTrendResponse } = require('../../transformers/asinSalesTrendTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'asin_sales_trend';

async function fetchAsinSalesTrend(params, session) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...fields } = params;
  const body = new URLSearchParams({ asin: fields.asin, marketId: fields.marketId }).toString();

  const headers = {
    accept: 'application/json, text/plain, */*',
    'accept-language': session.acceptLanguage || 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
    'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
    cookie: session.cookie || '',
    'user-agent': session.userAgent,
    'sec-ch-ua': session['sec-ch-ua'],
    'sec-ch-ua-mobile': session['sec-ch-ua-mobile'],
    'sec-ch-ua-platform': session['sec-ch-ua-platform'],
  };
  return upstreamClient.post(
    `${config.sellerSprite.baseUrl}${config.sellerSprite.chartMonthlyPath}`,
    body,
    { headers, timeout: config.sellerSprite.timeoutMs },
    { onSetCookie: (sc) => sessionService.syncSessionCookie(PROVIDER, session.field, session.cookie, sc) }
  );
}

async function queryAsinSalesTrend(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(async () => {
    const session = await sessionService.pickSession(PROVIDER);
    return fetchAsinSalesTrend(params, session);
  });
  const transformed = sanitizeInternalFields(transformAsinSalesTrendResponse(raw, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAsinSalesTrend };
