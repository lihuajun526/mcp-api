const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformTrafficKeywordResponse } = require('../../transformers/trafficKeywordTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'traffic_keyword';

async function fetchTrafficKeyword(params) {
  // marketplace 及 market 仅供内部使用，不作为 payload 字段（market 用于 URL 参数）
  const { marketplace, market, ...payload } = params;

  return apolloClient.post(`${config.sellerSprite.trafficKeywordPath}?market=${market}`, payload);
}

async function queryTrafficKeyword(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) {
    return cached;
  }

  const raw = await retryOnUpstreamError(() => fetchTrafficKeyword(params));
  const transformed = sanitizeInternalFields(transformTrafficKeywordResponse(raw, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryTrafficKeyword };
