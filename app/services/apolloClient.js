'use strict';

const fs = require('fs');
const crypto = require('crypto');
const tls = require('tls');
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

const CONNECT_TIMEOUT_CODE = 'APOLLO_CONNECT_TIMEOUT';
// 连接池中的空闲连接可能已被中间人/NAT 回收，这类连接级错误用新连接重放一次即可
const STALE_SOCKET_ERROR_CODES = new Set(['ECONNRESET', 'EPIPE']);

function connectTimeoutError() {
  const err = new Error(`连接数据服务超时（>${config.apollo.connectTimeoutMs}ms）`);
  err.code = CONNECT_TIMEOUT_CODE;
  return err;
}

/** 等待 TLS 握手完成（socks-proxy-agent 返回 TLSSocket 时 TLS 握手尚未完成） */
function waitTlsHandshake(socket) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      socket.removeListener('secureConnect', onSecure);
      socket.removeListener('error', onError);
      socket.removeListener('close', onClose);
    };
    const onSecure = () => { cleanup(); resolve(socket); };
    const onError = (err) => { cleanup(); reject(err); };
    const onClose = () => { cleanup(); reject(new Error('TLS 握手期间连接被关闭')); };
    socket.once('secureConnect', onSecure);
    socket.once('error', onError);
    socket.once('close', onClose);
  });
}

/**
 * 带连接阶段超时的 SOCKS5 Agent：
 * 把「TCP 连接 + SOCKS5 握手 + TLS 握手」限制在 connectTimeoutMs 内，
 * 跨境链路抖动时快速失败，避免卡在建连阶段等满整个响应超时。
 */
class ApolloSocksAgent extends SocksProxyAgent {
  constructor(uri, opts = {}) {
    super(uri, opts);
    this.connectTimeoutMs = Number(opts.connectTimeoutMs) || 8000;
  }

  async connect(req, opts) {
    let timer;
    let timedOut = false;
    let socket;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(connectTimeoutError());
      }, this.connectTimeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    });
    const connectPromise = super.connect(req, opts);
    try {
      socket = await Promise.race([connectPromise, timeoutPromise]);
      if (opts.secureEndpoint && socket instanceof tls.TLSSocket) {
        await Promise.race([waitTlsHandshake(socket), timeoutPromise]);
      }
      return socket;
    } catch (err) {
      if (timedOut) {
        // 超时后底层连接可能稍后才建立，及时销毁避免泄漏
        if (socket) socket.destroy();
        connectPromise.then((lateSocket) => lateSocket.destroy(), () => {});
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * 构造 SocksProxyAgent：
 * - 通过 SOCKS5 隧道连接目标服务器（mitmproxy 监听模式）
 * - 使用 mitmproxy CA 验证其动态签发的证书，跳过主机名校验
 * - config.apollo.proxy 格式：socks5h://host:port（必须用 socks5h，代理解析主机名以便 MITM）
 * - 连接池：keepAlive + 显式池参数，最大化复用跨境长连接（跳过重复 TCP+SOCKS5+TLS 握手）
 */
function getAgent() {
  if (!socksAgent) {
    socksAgent = new ApolloSocksAgent(config.apollo.proxy, {
      ca: loadCa(),
      rejectUnauthorized: true,
      // 中间人会动态签发上游域名证书：只校验证书链，不校验主机名
      checkServerIdentity: () => undefined,
      keepAlive: true,
      keepAliveMsecs: config.apollo.keepAliveMsecs,
      maxSockets: config.apollo.maxSockets,
      maxFreeSockets: config.apollo.maxFreeSockets,
      scheduling: 'lifo',
      connectTimeoutMs: config.apollo.connectTimeoutMs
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

async function sendOnce(method, path, options = {}) {
  // 允许调用方传入预先取好的 token（如 sifClient 需要同时用作 authorization），
  // 避免同一次请求两次 pickApolloToken() 轮询出不同凭证。
  const token = options.xToken !== undefined ? options.xToken : await sessionService.pickApolloToken();
  // 响应阶段超时（options.timeout 或默认配置）；连接阶段超时由 ApolloSocksAgent 单独约束，
  // 整体硬上限 = 连接超时 + 响应超时，避免建连缓慢时挤占响应预算或无限挂起。
  const responseTimeoutMs = options.timeout || config.apollo.timeoutMs;
  const totalTimeoutMs = config.apollo.connectTimeoutMs + responseTimeoutMs;

  // AbortController 兜底整体硬上限（覆盖建连 + 响应全生命周期）
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), totalTimeoutMs);

  const axiosConfig = {
    method,
    url: buildUrl(path),
    headers: {
      ...DEFAULT_HEADERS,
      ...(options.headers || {}),
      'x-token': token
    },
    timeout: totalTimeoutMs,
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

async function send(method, path, options = {}) {
  try {
    return await sendOnce(method, path, options);
  } catch (e) {
    const cause = e && e.cause;
    // 连接池里的空闲连接可能已被中间人/NAT 回收：连接级失败立即用新连接重放一次，
    // 避免把失效连接暴露给业务层重试（重复轮询 token 等开销）
    const isStaleSocket = cause && cause.isAxiosError && !cause.response
      && STALE_SOCKET_ERROR_CODES.has(cause.code);
    if (!isStaleSocket) throw e;
    return sendOnce(method, path, options);
  }
}

function post(path, data, options = {}) {
  return send('post', path, { ...options, data });
}

function get(path, options = {}) {
  return send('get', path, options);
}

module.exports = { post, get, DEFAULT_HEADERS };
