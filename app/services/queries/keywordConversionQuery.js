const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformKeywordConversionResponse } = require('../../transformers/keywordConversionTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'keyword_conversion';

async function fetchKeywordConversion(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...payload } = params;
  return apolloClient.post(config.sellerSprite.keywordConversionPath, payload);
}

async function queryKeywordConversion(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchKeywordConversion(params));

  // 第三方返回格式: { code, message, data: { pager: { items, ... } } }
  const pager = raw && raw.data && raw.data.pager ? raw.data.pager : (raw && raw.data ? raw.data : raw);
  const transformed = sanitizeInternalFields(transformKeywordConversionResponse(pager, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryKeywordConversion };
