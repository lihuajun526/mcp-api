'use strict';

const sifClient = require('../sifClient');
const { sanitizeInternalFields } = require('../../toolResponse');
const cacheService = require('../cacheService');
const billingService = require('../billingService');
const { transformProductTimeMachineResponse } = require('../../transformers/productTimeMachineTransformer');
const { retryOnUpstreamError } = require('../../utils/retry');

const PROVIDER = 'SIF';
const ENDPOINT_CODE = 'product_time_machine';

async function queryProductTimeMachine(user, params) {
  const cached = await cacheService.get(PROVIDER, ENDPOINT_CODE, params);
  if (cached) return cached;

  // 每次重试都会重新轮询 SIF 会话，避免单账号失效导致整条链路失败
  const raw = await retryOnUpstreamError(() => sifClient.postKeywordProducts(params));
  const transformed = sanitizeInternalFields(transformProductTimeMachineResponse(raw, params));

  const pricing = await billingService.getPricing(ENDPOINT_CODE);
  await billingService.deductAndRecord(user, pricing, PROVIDER);

  await cacheService.set(PROVIDER, ENDPOINT_CODE, params, transformed);
  return transformed;
}

module.exports = { queryProductTimeMachine };
