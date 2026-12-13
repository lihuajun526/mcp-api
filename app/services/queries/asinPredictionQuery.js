const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const sessionService = require('../sessionService');
const { transformAsinPredictionResponse } = require('../../transformers/asinPredictionTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'asin_prediction';

async function fetchAsinPrediction(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...fields } = params;

  const body = new URLSearchParams();
  body.append('station', fields.station);
  body.append('asin', fields.asin);
  body.append('gtk', await sessionService.pickGtk());

  return apolloClient.post(config.sellerSprite.asinSalesPath, body.toString(), {
    headers: {
      accept: 'application/json, text/javascript, */*; q=0.01',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-requested-with': 'XMLHttpRequest'
    }
  });
}

async function queryAsinPrediction(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) {
    return cached;
  }

  const raw = await retryOnUpstreamError(() => fetchAsinPrediction(params));
  const transformed = sanitizeInternalFields(transformAsinPredictionResponse(raw, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAsinPrediction };
