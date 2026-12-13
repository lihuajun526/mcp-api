const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformCompetitionResponse } = require('../../transformers/competitionTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'product_research';

// 将 open API month（YYYYMM 或 YYYY-MM）映射为内部 monthName
function toMonthName(month) {
  if (!month) return 'bsr_sales_nearly';
  return String(month).replace('-', '');
}

async function fetchProductResearch(request) {
  return apolloClient.post(config.sellerSprite.productResearchPath, request, {
    headers: {
      accept: 'application/json, text/plain, */*',
      origin: 'https://www.sellersprite.com',
      'sec-fetch-site': 'same-origin',
      'sec-fetch-mode': 'cors',
      'sec-fetch-dest': 'empty'
    }
  });
}

async function queryProductResearch(user, request) {

  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, request);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchProductResearch(request));
  const transformed = sanitizeInternalFields(transformCompetitionResponse(raw, request));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, request, transformed);
  return transformed;
}

module.exports = { queryProductResearch };
