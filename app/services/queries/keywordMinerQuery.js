const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformKeywordMinerResponse } = require('../../transformers/keywordMinerTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'keyword_miner';

async function fetchKeywordMiner(params) {
  // marketplace / order 仅供 transformer 使用，不发往上游
  const { marketplace, order, ...payload } = params;
  return apolloClient.post(config.sellerSprite.keywordMinerPath, payload);
}

async function queryKeywordMiner(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) {
    return cached;
  }

  const raw = await retryOnUpstreamError(() => fetchKeywordMiner(params));

  // 第三方返回格式: { code, message, data: { page, size, total, items } }
  const rawData = raw && raw.data ? raw.data : raw;
  const transformed = sanitizeInternalFields(transformKeywordMinerResponse(rawData, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryKeywordMiner };
