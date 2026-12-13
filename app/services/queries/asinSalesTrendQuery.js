const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformAsinSalesTrendResponse } = require('../../transformers/asinSalesTrendTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'asin_sales_trend';

async function fetchAsinSalesTrend(params) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...fields } = params;
  const body = new URLSearchParams({ asin: fields.asin, marketId: fields.marketId }).toString();

  return apolloClient.post(config.sellerSprite.chartMonthlyPath, body, {
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' }
  });
}

async function queryAsinSalesTrend(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(() => fetchAsinSalesTrend(params));
  const transformed = sanitizeInternalFields(transformAsinSalesTrendResponse(raw, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAsinSalesTrend };
