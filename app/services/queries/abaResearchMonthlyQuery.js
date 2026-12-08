const upstreamClient = require('../upstreamClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const config = require('../../config');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const sessionService = require('../sessionService');
const { transformAbaResearchResponse } = require('../../transformers/abaResearchTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SELLERSPRITE';
const ENDPOINT_CODE = 'aba_research_monthly';

async function fetchAbaResearchMonthly(params, session) {
  // marketplace 仅供 transformer 使用，不发往上游
  const { marketplace, ...payload } = params;

  const headers = {
    accept: 'application/json, text/plain, */*',
    'accept-language': session.acceptLanguage || 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
    'content-type': 'application/json;charset=UTF-8',
    cookie: session.cookie || '',
    'user-agent': session.userAgent,
    // referer: `${config.sellerSprite.baseUrl}/v3/aba-research/`,
    'sec-ch-ua': session['sec-ch-ua'],
    'sec-ch-ua-mobile': session['sec-ch-ua-mobile'],
    'sec-ch-ua-platform': session['sec-ch-ua-platform'],
  };

  return upstreamClient.post(
    `${config.sellerSprite.baseUrl}${config.sellerSprite.abaResearchPath}`,
    payload,
    { headers, timeout: config.sellerSprite.timeoutMs },
    { onSetCookie: (sc) => sessionService.syncSessionCookie(PROVIDER, session.field, session.cookie, sc) }
  );
}

async function queryAbaResearchMonthly(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  const raw = await retryOnUpstreamError(async () => {
    const session = await sessionService.pickSession(PROVIDER);
    return fetchAbaResearchMonthly(params, session);
  });

  const rawData = raw && raw.data ? raw.data : raw;
  const transformed = sanitizeInternalFields(transformAbaResearchResponse(rawData, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryAbaResearchMonthly };
