'use strict';

const fs = require('fs');
const crypto = require('crypto');
const { SocksProxyAgent } = require('socks-proxy-agent');
const config = require('../config');
const upstreamClient = require('./upstreamClient');
const sessionService = require('./sessionService');

/**
 * 中间人（mitmproxy）客户端。
 *
 * 查询器不再直连上游，统一经中间人转发：
 * 1. 请求地址仍为上游地址（config.sellerSprite.baseUrl + 接口路径），
 *    通过 mitmproxy 正向代理（config.apollo.proxy）转发出去；
 * 2. 每个请求从 Redis `mcp:session:APOLLO` 轮询取一个 x-token 注入请求头；
 * 3. 不发送 cookie（由中间人补充），也不回写 Set-Cookie；
 * 4. apollo.cer 是 mitmproxy 的 CA，用于校验其动态签发的上游域名证书；
 *    同时跳过主机名校验，避免上游域名/证书策略差异导致失败。
 *
 * 注意：mitmproxy 以 SOCKS5 模式运行，必须使用 SocksProxyAgent，
 * 不能使用 axios 的 proxy 选项（HTTP CONNECT 协议不兼容）。
 *
 * 浏览器指纹类请求头使用下面的默认值，查询器只需按接口差异覆盖。
 */

const DEFAULT_HEADERS = {
  accept: 'application/json, text/plain, */*',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
  'content-type': 'application/json;charset=UTF-8',
  'user-agent': config.sellerSprite.userAgent,
  'sec-ch-ua': '"Chromium";v="154", "Microsoft Edge";v="154", "Not A(Brand";v="99"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"macOS"'
};

let socksAgent;

/** 读取 apollo.cer 并转为 PEM（兼容 PEM / DER 两种编码） */
function loadCa() {
  const raw = fs.readFileSync(config.apollo.certPath);
  if (raw.toString('latin1').includes('-----BEGIN CERTIFICATE-----')) {
    return raw.toString();
  }
  return new crypto.X509Certificate(raw).toString();
}

/**
 * 构造 SocksProxyAgent：
 * - 通过 SOCKS5 隧道连接目标服务器（mitmproxy 监听模式）
 * - 使用 mitmproxy CA 验证其动态签发的证书，跳过主机名校验
 * - config.apollo.proxy 格式：socks5h://host:port（必须用 socks5h，代理解析主机名以便 MITM）
 */
function getAgent() {
  if (!socksAgent) {
    socksAgent = new SocksProxyAgent(config.apollo.proxy, {
      ca: loadCa(),
      rejectUnauthorized: true,
      // 中间人会动态签发上游域名证书：只校验证书链，不校验主机名
      checkServerIdentity: () => undefined,
      keepAlive: true
    });
  }
  return socksAgent;
}

/** 请求地址保持上游模板地址，由代理负责转发 */
function buildUrl(path) {
  if (/^https?:\/\//i.test(path)) return path;
  const base = config.sellerSprite.baseUrl.replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

async function send(method, path, options = {}) {
  // 允许调用方传入预先取好的 token（如 sifClient 需要同时用作 authorization），
  // 避免同一次请求两次 pickApolloToken() 轮询出不同凭证。
  const token = options.xToken !== undefined ? options.xToken : await sessionService.pickApolloToken();
  const timeoutMs = options.timeout || config.apollo.timeoutMs;

  // AbortController 保证超时覆盖整个请求生命周期（含 SOCKS5 握手阶段），
  // 防止代理不响应时请求无限挂起。
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const axiosConfig = {
    method,
    url: buildUrl(path),
    headers: {
      ...DEFAULT_HEADERS,
      ...(options.headers || {}),
      'x-token': token
    },
    timeout: timeoutMs,
    signal: controller.signal,
    httpsAgent: getAgent(),
    // 不设置 proxy：SOCKS5 由 httpsAgent（SocksProxyAgent）内部处理
    proxy: false
  };
  if (options.params) axiosConfig.params = options.params;
  if (method === 'post') axiosConfig.data = options.data;

  try {
    return await upstreamClient.request(axiosConfig, {
      expectHtml: options.expectHtml,
      allowNullData: options.allowNullData,
      successCodes: options.successCodes
    });
  } finally {
    clearTimeout(timer);
  }
}

function post(path, data, options = {}) {
  return send('post', path, { ...options, data });
}

function get(path, options = {}) {
  return send('get', path, options);
}

module.exports = { post, get, DEFAULT_HEADERS };
