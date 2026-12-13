const apolloClient = require('../apolloClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformAsinDetailResponse } = require('../../transformers/asinDetailTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'asin_detail';

// marketplace 公开代码 → Amazon 站点域名
const MARKETPLACE_DOMAIN = {
  US: 'www.amazon.com',
  CA: 'www.amazon.ca',
  MX: 'www.amazon.com.mx',
  UK: 'www.amazon.co.uk',
  DE: 'www.amazon.de',
  FR: 'www.amazon.fr',
  IT: 'www.amazon.it',
  ES: 'www.amazon.es',
  JP: 'www.amazon.co.jp',
  IN: 'www.amazon.in',
  AU: 'www.amazon.com.au'
};

async function fetchAsinDetail(params) {
  // marketplace 仅供后处理使用，不发往上游
  const { marketplace, ...payload } = params;
  return apolloClient.post(config.sellerSprite.competingLookupPath, payload);
}

async function queryAsinDetail(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) {
    return cached;
  }

  const raw = await retryOnUpstreamError(() => fetchAsinDetail(params));
  const transformed = sanitizeInternalFields(transformAsinDetailResponse(raw));
  if (transformed && !transformed.marketplace) {
    transformed.marketplace = params.marketplace;
  }
  if (transformed && !transformed.asinUrl && transformed.asin) {
    const domain = MARKETPLACE_DOMAIN[transformed.marketplace] || 'www.amazon.com';
    transformed.asinUrl = `https://${domain}/dp/${transformed.asin}`;
  }

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAsinDetail };
