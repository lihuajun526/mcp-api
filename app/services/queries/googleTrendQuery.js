const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformGoogleTrendResponse } = require('../../transformers/googleTrendTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'google_trend';

async function fetchGoogleTrend(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...upstreamParams } = params;

  return apolloClient.get(config.sellerSprite.googleTrendPath, {
    params: upstreamParams,
    headers: {
      accept: 'application/json, text/javascript, */*; q=0.01',
      priority: 'u=1, i',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'x-requested-with': 'XMLHttpRequest'
    }
  });
}

async function queryGoogleTrend(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchGoogleTrend(params));

  const rawData = raw && raw.data ? raw.data : raw;
  const transformed = sanitizeInternalFields(transformGoogleTrendResponse(rawData, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryGoogleTrend };
