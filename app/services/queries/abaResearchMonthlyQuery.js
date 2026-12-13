const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformAbaResearchResponse } = require('../../transformers/abaResearchTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'aba_research_monthly';

async function fetchAbaResearchMonthly(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...payload } = params;
  return apolloClient.post(config.sellerSprite.abaResearchPath, payload);
}

async function queryAbaResearchMonthly(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchAbaResearchMonthly(params));

  const rawData = raw && raw.data ? raw.data : raw;
  const transformed = sanitizeInternalFields(transformAbaResearchResponse(rawData, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAbaResearchMonthly };
