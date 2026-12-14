'use strict';

function toInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function toFloat(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toBool(value) {
  return value === undefined || value === null ? null : Boolean(value);
}

// 上游月份为 YYYY-MM，对外统一为项目约定的 yyyyMM
function toMonthCode(value) {
  const text = String(value == null ? '' : value).trim();
  return /^\d{4}-\d{2}$/.test(text) ? text.replace('-', '') : text;
}

/**
 * 合并 boughtHistoryDates / boughtHistory 为月度销量序列。
 * 上游用 null 表示当月无数据，直接跳过；0 表示有数据但销量为 0，保留。
 */
function buildSalesHistory(raw) {
  const dates = Array.isArray(raw.boughtHistoryDates) ? raw.boughtHistoryDates : [];
  const values = Array.isArray(raw.boughtHistory) ? raw.boughtHistory : [];
  const points = [];
  for (let i = 0; i < dates.length; i += 1) {
    const units = toInt(values[i]);
    if (units === null) continue;
    points.push({ month: toMonthCode(dates[i]), units });
  }
  return points;
}

function normalizeResources(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const resources = {};
  for (const key of ['rec', 'natural', 'sp', 'sb', 'sbv', 'bs']) {
    resources[key] = Array.isArray(source[key]) ? source[key] : [];
  }
  return resources;
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const salesHistory = buildSalesHistory(raw);

  return {
    asin: raw.asin || null,
    title: raw.title || null,
    imageUrl: raw.img || null,
    category: raw.category || null,
    dimension: raw.dimension || null,
    price: toFloat(raw.price),
    rating: toFloat(raw.score),
    ratings: toInt(raw.ratingNum),
    star: toFloat(raw.star),
    boughtInCurrentMonth: raw.boughtInCurrentMonth || null,
    boughtInPastMonth: raw.boughtInPastMonth || null,
    parentBoughtInPastMonth: raw.pasinBoughtInPastMonth || null,
    isBestSeller: toBool(raw.isBestSeller),
    isCoupon: toBool(raw.isCoupon),
    isLimitedTimeDeal: toBool(raw.isLimitedTimeDeal),
    isLowest30: toBool(raw.isLowest30),
    listedDate: raw.firstAvailableDay || null,
    listedDays: toInt(raw.diffAvailableDays),
    listedDuration: raw.diffAvailableDaysDateFormat || null,
    brand: raw.brandName || null,
    brandUrl: raw.brandHref || null,
    isVariant: toBool(raw.isVaiant),
    hasVariants: toBool(raw.hasVaiants),
    features: Array.isArray(raw.features) ? raw.features : [],
    nfScoreRatio: toFloat(raw.nfScoreRatio),
    salesHistory,
    monthSales: null, // 由 transformProductTimeMachineResponse 按请求月份回填
    traffic: {
      total: toInt(raw.total),
      natural: toInt(raw.natural),
      ad: toInt(raw.ad),
      spRec: toInt(raw.spRec),
      sp: toInt(raw.sp),
      rec: toInt(raw.rec),
      brandVideo: toInt(raw.brandVedio),
      brand: toInt(raw.brand),
      video: toInt(raw.vedio),
      ac: toInt(raw.ac),
      er: toInt(raw.er),
      tr: toInt(raw.tr),
      best: {
        total: toBool(raw.totalBest),
        natural: toBool(raw.naturalBest),
        ad: toBool(raw.adBest),
        spRec: toBool(raw.spRecBest),
        sp: toBool(raw.spBest),
        rec: toBool(raw.recBest),
        brandVideo: toBool(raw.brandVedioBest),
        brand: toBool(raw.brandBest),
        video: toBool(raw.vedioBest),
        ac: toBool(raw.acBest)
      },
      resources: normalizeResources(raw.flowResources)
    },
    rankHistory: {
      date: Array.isArray(raw.rankHistory && raw.rankHistory.date) ? raw.rankHistory.date : [],
      rank: Array.isArray(raw.rankHistory && raw.rankHistory.rank) ? raw.rankHistory.rank : [],
      adRank: Array.isArray(raw.rankHistory && raw.rankHistory.adRank) ? raw.rankHistory.adRank : []
    }
  };
}

/**
 * 将 SIF 产品时光机响应转换为 MCP 输出结构。
 * @param {object} root 上游信封 {code, data}
 * @param {object} request {marketplace, keyword, month?, page, size, sortBy, desc}
 */
function transformProductTimeMachineResponse(root, request) {
  const data = root && root.data ? root.data : root || {};
  const rawItems = Array.isArray(data.asins) ? data.asins : [];

  const items = rawItems.map(normalizeItem).filter(Boolean);
  const month = request && request.month ? String(request.month) : null;
  if (month) {
    for (const item of items) {
      const point = item.salesHistory.find((p) => p.month === month);
      item.monthSales = point ? point.units : null;
    }
  }

  const page = toInt(request && request.page) || 1;
  const size = toInt(request && request.size) || 100;
  const total = toInt(data.total);
  const totalCount = total === null ? items.length : total;
  const pages = size > 0 ? Math.ceil(totalCount / size) : 0;

  return {
    marketplace: (request && request.marketplace) || null,
    keyword: (request && request.keyword) || null,
    month,
    page,
    size,
    total: totalCount,
    pages,
    order: {
      field: (request && request.sortBy) || 'nfScoreRatio',
      desc: !request || request.desc !== false
    },
    items
  };
}

module.exports = { transformProductTimeMachineResponse };
