const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformKeywordOrderResponse } = require('../../transformers/keywordOrderTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'keyword_order';

async function fetchKeywordOrder(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...upstreamParams } = params;

  return apolloClient.get(config.sellerSprite.keywordOrderPath, {
    params: upstreamParams,
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'
    },
    expectHtml: true
  });
}

async function queryKeywordOrder(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const html = await retryOnUpstreamError(() => fetchKeywordOrder(params));
  const transformed = sanitizeInternalFields(transformKeywordOrderResponse(html, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryKeywordOrder };
