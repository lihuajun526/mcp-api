const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformCompetitionResponse } = require('../../transformers/competitionTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'asin_competitor';

async function fetchAsinCompetitor(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...payload } = params;
  return apolloClient.post(config.sellerSprite.competingLookupPath, payload);
}

async function queryAsinCompetitor(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchAsinCompetitor(params));
  // 官方 /api/62 返回结构为数组（非分页信封），仅取 items 字段
  const paged = transformCompetitionResponse(raw, params);
  const transformed = sanitizeInternalFields(paged.items || []);

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAsinCompetitor };
