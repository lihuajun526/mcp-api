const redis = require('../redis');
const { BusinessError } = require('../errors');

const APOLLO_HASH_KEY = 'mcp:session:APOLLO';
const APOLLO_CURSOR_KEY = 'mcp:session:cursor:APOLLO';
const GTK_HASH_KEY = 'gtks_sellersprite';

/**
 * 从 Redis 轮询取一个中间人（Apollo）x-token。
 * hash 的每个 field 为一个凭证标识，value 为纯 token 字符串。
 */
async function pickApolloToken() {
  const [cursor, fields] = await Promise.all([
    redis.incr(APOLLO_CURSOR_KEY),
    redis.hkeys(APOLLO_HASH_KEY)
  ]);
  if (!fields.length) {
    throw new BusinessError('未找到可用的数据服务凭证，请联系管理员', 500);
  }
  const field = fields[(Number(cursor) - 1) % fields.length];
  const token = await redis.hget(APOLLO_HASH_KEY, field);
  if (!token || !token.trim()) {
    throw new BusinessError('数据服务凭证为空，请联系管理员', 500);
  }
  return token.trim();
}

/**
 * 从 Redis hash `gtks_sellersprite` 随机取一个 gtk。
 * hash 的 field 为上游账号，value 为纯 gtk 字符串。
 */
async function pickGtk() {
  const fields = await redis.hkeys(GTK_HASH_KEY);
  if (!fields.length) {
    throw new BusinessError('未找到可用的 gtk 数据，请联系管理员', 500);
  }
  const field = fields[Math.floor(Math.random() * fields.length)];
  const gtk = await redis.hget(GTK_HASH_KEY, field);
  if (!gtk || !gtk.trim()) {
    throw new BusinessError('gtk 数据为空，请联系管理员', 500);
  }
  return gtk.trim();
}

module.exports = { pickApolloToken, pickGtk };
