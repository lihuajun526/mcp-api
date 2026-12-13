const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformCompetitionResponse } = require('../../transformers/competitionTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'competitor_lookup';

async function fetchCompetingLookup(request) {
  return apolloClient.post(config.sellerSprite.competingLookupPath, request, {
    headers: {
      accept: 'application/json, text/plain, */*',
      origin: 'https://www.sellersprite.com',
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'cors',
      'sec-fetch-dest': 'empty'
    }
  });
}

async function queryCompetingLookup(user, request) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, request);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchCompetingLookup(request));
  const transformed = sanitizeInternalFields(transformCompetitionResponse(raw, request));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, request, transformed);
  return transformed;
}

module.exports = { queryCompetingLookup };
