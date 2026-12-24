import { createHash } from "node:crypto";
import Setting from "../setting.js";
import {
  formatModelList,
  modelKey,
  modelListKey,
  modelTimeoutMs,
  normalizeModelList,
  providerCredentials,
  providerName,
} from "./aiModels.js";

const scheduleCursors = new Map();
export const CREDENTIAL_SCHEDULING_STRATEGY = "priority_weighted";

export function isRequestConfigComplete(config, expectedProtocol) {
  if (!config || config.channelType !== expectedProtocol || !config.model) {
    return false;
  }

  if (expectedProtocol === "gemini" && config.vertex === true) {
    return Boolean(config.serviceAccountRef);
  }

  return Boolean(config.apiKey);
}

export function prioritizeRouteAttempt(plan, preferredAttempt) {
  if (!plan || !Array.isArray(plan.attempts) || !preferredAttempt) {
    return plan;
  }

  const remainingAttempts = plan.attempts.filter((attempt) => attempt !== preferredAttempt);
  return {
    ...plan,
    attempts: [preferredAttempt, ...remainingAttempts],
  };
}

const ROUTER_ERROR_MAX_LENGTH = 200;

// 上游错误常是整段 JSON，只取里面的 message，去掉“详见某链接”的尾巴，再脱敏截短。
function briefRouterError(error, credential) {
  let message = error?.message || String(error || "未知错误");
  try {
    const parsed = JSON.parse(message);
    const inner = parsed?.error?.message ?? parsed?.message;
    if (typeof inner === "string" && inner.trim()) message = inner;
  } catch {
    // 不是 JSON，原样用。
  }

  const secrets = [credential?.apiKey].filter(
    (value) => typeof value === "string" && value.length > 0
  );
  for (const secret of secrets) {
    message = message.split(secret).join("[REDACTED]");
  }

  message = message
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:key|api_key)=)[^&\s]+/gi, "$1[REDACTED]")
    .replace(
      /\s*(?:please\s+)?(?:refer to|see)\s+https?:\/\/\S+(?:\s+for more (?:details|information))?\.?/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();

  return message.length > ROUTER_ERROR_MAX_LENGTH
    ? `${message.slice(0, ROUTER_ERROR_MAX_LENGTH)}…`
    : message;
}

function routerLogValue(value) {
  return JSON.stringify(String(value ?? ""));
}

function attemptLabel(attempt) {
  const where = [attempt?.provider?.id, attempt?.credential?.id].filter(Boolean).join("/");
  const target = attempt?.target?.id || "未知模型";
  return where ? `${target}(${where})` : target;
}

const FAILURE_ACTION_LABELS = {
  next: "回退",
  next_model: "跳过该模型其余 Key，改用",
  next_provider: "跳过该供应商，改用",
  abort: "终止",
};

const COOLDOWN_SCOPE_LABELS = {
  credential: "Key",
  model: "该模型 Key",
  provider: "供应商",
};

function formatCooldown(ms) {
  const seconds = Math.round(ms / 1000);
  if (seconds < 120) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return `${minutes}min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)}h${rest}min` : `${minutes / 60}h`;
}

/**
 * 一次尝试失败的单行日志，例如：
 * [AI Router] 调用失败 [1/3] gemini-pro(vertex/key1) 429 限流，该模型 Key 冷却 60s → 回退 gemini-flash(vertex/key1) | Resource exhausted.
 */
export function formatRouteAttemptFailure({
  attempt,
  error,
  attemptNumber,
  totalAttempts,
  nextAttempt = null,
  failure = null,
}) {
  const action = failure?.action === "abort"
    ? FAILURE_ACTION_LABELS.abort
    : nextAttempt
      ? FAILURE_ACTION_LABELS[failure?.action] || FAILURE_ACTION_LABELS.next
      : "尝试耗尽";

  let line = `[AI Router] 调用失败 [${attemptNumber}/${totalAttempts}] ${attemptLabel(attempt)}`;
  const cause = [error?.status, failure?.reason].filter(Boolean).join(" ");
  if (cause) line += ` ${cause}`;
  if (failure?.cooldown) {
    const scope = COOLDOWN_SCOPE_LABELS[failure.cooldown.scope] || failure.cooldown.scope;
    line += `，${scope} 冷却 ${formatCooldown(failure.cooldown.ms)}`;
    if (failure.cooldown.upstream) line += "（上游指定）";
    else if (failure.cooldown.strikes > 1) line += `（连续第 ${failure.cooldown.strikes} 次）`;
  }
  line += ` → ${action}`;
  if (nextAttempt && failure?.action !== "abort") line += ` ${attemptLabel(nextAttempt)}`;

  const message = briefRouterError(error, attempt?.credential);
  return message ? `${line} | ${message}` : line;
}

function positiveInteger(value, fallback = 1) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function priorityOf(item) {
  const priority = Number(item?.priority);
  return Number.isFinite(priority) ? priority : 0;
}

function rotate(items, cursorKey) {
  if (items.length < 2) return [...items];
  const cursor = scheduleCursors.get(cursorKey) || 0;
  const start = cursor % items.length;
  scheduleCursors.set(cursorKey, (start + 1) % items.length);
  return [...items.slice(start), ...items.slice(0, start)];
}

function weightedOrder(items, cursorKey) {
  if (items.length < 2) return [...items];
  const wheel = items.flatMap((item) =>
    Array.from({ length: Math.min(positiveInteger(item.weight), 100) }, () => item)
  );
  const seen = new Set();
  const ordered = [];

  for (const item of rotate(wheel, cursorKey)) {
    if (seen.has(item)) continue;
    seen.add(item);
    ordered.push(item);
  }
  return ordered;
}

export function orderScheduledItems(items, strategy, cursorKey) {
  const enabled = items.filter((item) => item?.enabled !== false);
  if (enabled.length < 2) return enabled;
  if (strategy === "round_robin") return rotate(enabled, cursorKey);
  if (strategy === "weighted_round_robin") return weightedOrder(enabled, cursorKey);

  const groups = new Map();
  for (const item of enabled) {
    const priority = priorityOf(item);
    if (!groups.has(priority)) groups.set(priority, []);
    groups.get(priority).push(item);
  }

  return [...groups.keys()]
    .sort((a, b) => b - a)
    .flatMap((priority) => {
      const group = groups.get(priority);
      return strategy === "priority_weighted"
        ? weightedOrder(group, `${cursorKey}:priority:${priority}`)
        : group;
    });
}

function explicitLevel(value) {
  return value && value !== "default" ? value : undefined;
}

export function resolveGenerationSettings(_route, target) {
  return {
    openaiEnableThinking: target.openaiEnableThinking === true,
    openaiReasoningEffort: explicitLevel(target.openaiReasoningEffort),
    stream: target.stream === true,
    geminiThinkingLevel: explicitLevel(target.geminiThinkingLevel),
  };
}

const ROUTE_KIND_BY_MODULE = {
  Routes: "chat",
  ImageRoutes: "image",
  VideoRoutes: "video",
};
const MODEL_KIND_LABELS = { chat: "对话", image: "图片", video: "视频", tts: "语音" };
// 单次请求的尝试预算：保证列表里每个模型至少轮到一次，剩余名额按列表顺序分给前面模型的其他 Key。
const MAX_ROUTE_ATTEMPTS = 8;

// ---- 失败分类与冷却 ----
// next：换下一个尝试；next_model：同一模型的其余 Key 不再试（请求本身有问题，换 Key 也一样）；
// next_provider：同一供应商的其余尝试都跳过（超时，再试只会继续干等）；abort：确定性错误，直接结束。
export const ROUTE_FAILURE_ACTIONS = Object.freeze({
  NEXT: "next",
  NEXT_MODEL: "next_model",
  NEXT_PROVIDER: "next_provider",
  ABORT: "abort",
});

const CREDENTIAL_COOLDOWN_MS = 10 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const PROVIDER_COOLDOWN_MS = 2 * 60 * 1000;
const COOLDOWN_MAX_ENTRIES = 500;
// 没带等待时间的 429 连续撞上时冷却翻倍（限流 60s→2→4…，额度耗尽 10min→20…），封顶 1 小时；
// 成功一次清零，冷却结束后 1 小时内没再撞就忘掉，下次从基准重新算。
const RATE_LIMIT_BACKOFF_MAX_MS = 60 * 60 * 1000;
const RATE_LIMIT_STRIKE_FORGET_MS = 60 * 60 * 1000;

// 冷却以内存 Map 为准（排序时同步读，一次请求要读好几遍）；同时写一份带 TTL 的 Redis 键，
// 重启后读回来，免得长冷却（上游给的几个小时、供应商超时）一重启就失效、又撞一次。
// 连续 429 次数同样内存为准、Redis 留底。
const routeCooldowns = new Map();
const rateLimitStrikes = new Map();
const COOLDOWN_REDIS_PREFIX = "sakura:ai-route-cooldown:v1";
const STRIKE_REDIS_PREFIX = "sakura:ai-route-strikes:v1";
let cooldownRestore = null;

const CREDENTIAL_ERROR_PATTERN =
  /api[\s_-]?key|unauthori[sz]ed|invalid[\s_-]?(?:token|credential|authentication)|authentication|permission[\s_-]?denied|insufficient[\s_-]?(?:quota|balance)|billing|余额|额度|令牌/i;
const QUOTA_ERROR_PATTERN =
  /insufficient[\s_-]?(?:quota|balance)|quota|billing|usage[\s_-]?limit|余额|额度|exceeded your current/i;
// 上游给的等待时间最多信 24 小时，防止异常值让某个 Key 长期排在末尾。
const UPSTREAM_RETRY_MAX_MS = 24 * 60 * 60 * 1000;
// google.rpc.RetryInfo 的 retryDelay 是 Duration 的 JSON 形式，如 "1769s"、"0.5s"。
const RETRY_INFO_DELAY_PATTERN = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/;
// 文字里的重置时间，如 "resets in 5 hours, 52 minutes"、"resets in 5h52m"。
// 中转站转发 Gemini 套餐限额时，retryDelay 只是它自己账号池的冷却，额度真正恢复要看这句。
const DURATION_PART_SOURCE =
  String.raw`(\d+(?:\.\d+)?)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])`;
const DURATION_PART_PATTERN = new RegExp(DURATION_PART_SOURCE, "gi");
const RESET_IN_PATTERN = new RegExp(
  String.raw`resets?\s+in\s+((?:${DURATION_PART_SOURCE}[\s,]*(?:and\s+)?)+)`,
  "i"
);
const DURATION_UNIT_MS = { d: 86400000, h: 3600000, m: 60000, s: 1000 };
const TIMEOUT_ERROR_NAMES = new Set(["TimeoutError", "APIConnectionTimeoutError"]);
const TIMEOUT_ERROR_CODES = new Set([
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

/** 给确定性的失败打上回退动作，供各协议实现返回或抛出。 */
export function createRouteFailure(message, action = ROUTE_FAILURE_ACTIONS.NEXT, extra = {}) {
  const error = new Error(message);
  error.routeAction = action;
  return Object.assign(error, extra);
}

function isTimeoutFailure(error, status) {
  if (error?.timedOut === true) return true;
  if (status === 408 || status === 504 || status === 524) return true;
  const name = error?.originalName || error?.name;
  if (TIMEOUT_ERROR_NAMES.has(name)) return true;
  const code = error?.code || error?.cause?.code;
  if (TIMEOUT_ERROR_CODES.has(code)) return true;
  // 4xx 的报错正文里出现 timeout 多半是参数名，不当作超时。
  if (status != null && status < 500) return false;
  return /timed?[\s_-]?out|超时/i.test(String(error?.message || ""));
}

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  return headers[name] ?? null;
}

function retryAfterHeaderMs(headers, now) {
  const raw = String(headerValue(headers, "retry-after") ?? "").trim();
  if (!raw) return 0;
  if (/^\d+(?:\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  const date = Date.parse(raw);
  return Number.isFinite(date) ? date - now : 0;
}

function retryInfoDelayMs(text) {
  const match = RETRY_INFO_DELAY_PATTERN.exec(text);
  return match ? Math.round(Number(match[1]) * 1000) : 0;
}

function resetInDelayMs(text) {
  const phrase = RESET_IN_PATTERN.exec(text)?.[1];
  if (!phrase) return 0;
  let total = 0;
  for (const [, amount, unit] of phrase.matchAll(DURATION_PART_PATTERN)) {
    total += Number(amount) * DURATION_UNIT_MS[unit[0].toLowerCase()];
  }
  return Math.round(total);
}

function jsonText(value) {
  if (value == null || typeof value !== "object") return "";
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

/**
 * 上游明确要求等多久再试（毫秒），0 表示没给。
 * 认 HTTP Retry-After 头、google.rpc.RetryInfo.retryDelay（Gemini 和转发它的中转站会带）
 * 和正文里的 "resets in …"，几处都有时取最长的。
 * Gemini SDK 把整段错误 JSON 放在 message 里；OpenAI SDK 把错误体放在 error.error、响应头放在 error.headers。
 */
export function upstreamRetryDelayMs(error, now = Date.now()) {
  if (!error) return 0;
  const texts = [String(error.message || ""), jsonText(error.error)];
  const delay = Math.max(
    Number(error.retryAfterMs) || 0,
    retryAfterHeaderMs(error.headers ?? error.response?.headers, now),
    ...texts.map(retryInfoDelayMs),
    ...texts.map(resetInDelayMs)
  );
  return Math.min(Math.max(delay, 0), UPSTREAM_RETRY_MAX_MS);
}

/** 根据错误判断下一步怎么回退、要不要让 Key 或供应商冷却一段时间。 */
export function classifyRouteFailure(error) {
  if (error?.routeAction) {
    return { action: error.routeAction, reason: error.routeReason || "", cooldown: null };
  }

  const status = Number(error?.status) || null;
  const message = String(error?.message || "");

  if (isTimeoutFailure(error, status)) {
    return {
      action: ROUTE_FAILURE_ACTIONS.NEXT_PROVIDER,
      reason: "超时",
      cooldown: { scope: "provider", ms: PROVIDER_COOLDOWN_MS },
    };
  }

  if (status === 429) {
    const quota = QUOTA_ERROR_PATTERN.test(message);
    const upstreamMs = upstreamRetryDelayMs(error);
    // 429 多按模型计（Gemini 配额、中转站账号池都是），只冷却这个 Key 上的这个模型，
    // 同一 Key 的其他模型照常排队；上游给了等待时间就按它来，没给的按连续次数退避。
    return {
      action: ROUTE_FAILURE_ACTIONS.NEXT,
      reason: quota ? "额度耗尽" : "限流",
      cooldown: upstreamMs > 0
        ? { scope: "model", ms: upstreamMs, upstream: true }
        : {
          scope: "model",
          ms: quota ? CREDENTIAL_COOLDOWN_MS : RATE_LIMIT_COOLDOWN_MS,
          backoff: true,
        },
    };
  }

  // Gemini 的无效 Key 是 400，部分中转站也会用 400 报鉴权或余额问题。
  if (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    (status === 400 && CREDENTIAL_ERROR_PATTERN.test(message))
  ) {
    return {
      action: ROUTE_FAILURE_ACTIONS.NEXT,
      reason: "Key 不可用",
      cooldown: { scope: "credential", ms: CREDENTIAL_COOLDOWN_MS },
    };
  }

  if (status === 400 || status === 413 || status === 422) {
    return { action: ROUTE_FAILURE_ACTIONS.NEXT_MODEL, reason: "请求被拒绝", cooldown: null };
  }

  return { action: ROUTE_FAILURE_ACTIONS.NEXT, reason: "", cooldown: null };
}

function secretFingerprint(value) {
  const text = String(value || "");
  return text ? createHash("sha256").update(text).digest("hex").slice(0, 16) : "none";
}

function providerCooldownKey(attempt) {
  const provider = attempt?.provider || {};
  return `provider:${provider.id || ""}:${provider.baseURL || ""}`;
}

function credentialCooldownKey(attempt) {
  const credential = attempt?.credential || {};
  return `${providerCooldownKey(attempt)}:credential:${secretFingerprint(
    credential.apiKey || credential.serviceAccountRef
  )}`;
}

function modelCooldownKey(attempt) {
  const target = attempt?.target || {};
  return `${credentialCooldownKey(attempt)}:model:${target.model || target.id || ""}`;
}

function cooldownKey(attempt, scope) {
  if (scope === "provider") return providerCooldownKey(attempt);
  if (scope === "model") return modelCooldownKey(attempt);
  return credentialCooldownKey(attempt);
}

function remainingCooldown(key, now) {
  const entry = routeCooldowns.get(key);
  if (!entry) return 0;
  if (entry.until <= now) {
    routeCooldowns.delete(key);
    return 0;
  }
  return entry.until - now;
}

/** 该尝试还要冷却多久（毫秒），0 表示可用。 */
export function routeAttemptCooldownMs(attempt, now = Date.now()) {
  return Math.max(
    remainingCooldown(modelCooldownKey(attempt), now),
    remainingCooldown(credentialCooldownKey(attempt), now),
    remainingCooldown(providerCooldownKey(attempt), now)
  );
}

/** 写入有上限的 Map：满了先清过期的，还满就丢最早的。 */
function setBounded(map, key, value, now, expiresAt) {
  if (!map.has(key) && map.size >= COOLDOWN_MAX_ENTRIES) {
    for (const [existingKey, entry] of map) {
      if (expiresAt(entry) <= now) map.delete(existingKey);
    }
    if (map.size >= COOLDOWN_MAX_ENTRIES) map.delete(map.keys().next().value);
  }
  map.set(key, value);
}

/** 只延长不缩短；返回是否真的写入了。 */
function rememberCooldown(key, until, now) {
  const current = routeCooldowns.get(key);
  if (current && current.until >= until) return false;
  setBounded(routeCooldowns, key, { until }, now, (entry) => entry.until);
  return true;
}

function currentStrikes(key, now) {
  const entry = rateLimitStrikes.get(key);
  if (!entry) return 0;
  if (entry.forgetAt <= now) {
    rateLimitStrikes.delete(key);
    return 0;
  }
  return entry.count;
}

function rememberStrikes(key, entry, now) {
  setBounded(rateLimitStrikes, key, entry, now, (item) => item.forgetAt);
}

function cooldownRedis() {
  const client = globalThis.redis;
  return client && typeof client.set === "function" ? client : null;
}

function redisCooldownKey(key) {
  return `${COOLDOWN_REDIS_PREFIX}:${key}`;
}

function redisStrikeKey(key) {
  return `${STRIKE_REDIS_PREFIX}:${key}`;
}

// Redis 写删失败只记一行：内存里的冷却照常生效，最多是重启后少恢复一条。
function warnCooldownRedis(action, error) {
  logger.warn(`[AI Router] Redis 冷却记录${action}失败：${error?.message || error}`);
}

function setCooldown(key, ms, now) {
  if (!(ms > 0)) return;
  const until = now + ms;
  if (!rememberCooldown(key, until, now)) return;
  cooldownRedis()
    ?.set(redisCooldownKey(key), String(until), "PX", Math.ceil(ms))
    .catch((error) => warnCooldownRedis("写入", error));
}

function setStrikes(key, count, forgetAt, now) {
  rememberStrikes(key, { count, forgetAt }, now);
  cooldownRedis()
    ?.set(redisStrikeKey(key), JSON.stringify({ count, forgetAt }), "PX", Math.ceil(forgetAt - now))
    .catch((error) => warnCooldownRedis("写入", error));
}

/**
 * 记下这次失败的冷却，返回实际生效的 failure（日志按它写）。
 * 没带等待时间的 429 按连续次数翻倍；冷却还没过时又撞上（被当兜底打到，或并发请求先一步记过）
 * 不加次数，免得一次限流被翻好几倍。
 */
export function recordRouteFailure(attempt, failure, now = Date.now()) {
  const cooldown = failure?.cooldown;
  if (!cooldown) return failure;
  const key = cooldownKey(attempt, cooldown.scope);
  if (!cooldown.backoff) {
    setCooldown(key, cooldown.ms, now);
    return failure;
  }

  const cooling = remainingCooldown(key, now) > 0;
  const strikes = Math.max(1, currentStrikes(key, now) + (cooling ? 0 : 1));
  const ms = Math.min(cooldown.ms * 2 ** (strikes - 1), RATE_LIMIT_BACKOFF_MAX_MS);
  setCooldown(key, ms, now);
  const until = routeCooldowns.get(key)?.until ?? now + ms;
  setStrikes(key, strikes, until + RATE_LIMIT_STRIKE_FORGET_MS, now);
  return { ...failure, cooldown: { ...cooldown, ms: until - now, strikes } };
}

export function recordRouteSuccess(attempt) {
  // 内存在首次路由前已从 Redis 恢复，内存里没有的键 Redis 里也没有，不必每次成功都去删。
  const keys = [
    modelCooldownKey(attempt),
    credentialCooldownKey(attempt),
    providerCooldownKey(attempt),
  ];
  const cleared = [
    ...keys.filter((key) => routeCooldowns.delete(key)).map(redisCooldownKey),
    ...keys.filter((key) => rateLimitStrikes.delete(key)).map(redisStrikeKey),
  ];
  if (cleared.length === 0) return;
  cooldownRedis()
    ?.del(...cleared)
    .catch((error) => warnCooldownRedis("清除", error));
}

/** 只清内存，Redis 里的键按 TTL 自然过期。 */
export function resetRouteCooldowns() {
  routeCooldowns.clear();
  rateLimitStrikes.clear();
}

async function scanRedisPrefix(client, prefix, onEntry) {
  let cursor = "0";
  do {
    const [next, keys] = await client.scan(cursor, "MATCH", `${prefix}:*`, "COUNT", 100);
    cursor = next;
    if (keys.length === 0) continue;
    const values = await client.mget(...keys);
    keys.forEach((redisKey, index) => onEntry(redisKey.slice(prefix.length + 1), values[index]));
  } while (cursor !== "0");
}

function parseStrikes(value) {
  try {
    const { count, forgetAt } = JSON.parse(value);
    return Number.isInteger(count) && count > 0 && Number.isFinite(forgetAt)
      ? { count, forgetAt }
      : null;
  } catch {
    return null;
  }
}

async function restoreCooldowns(client) {
  try {
    const now = Date.now();
    let restored = 0;
    await scanRedisPrefix(client, COOLDOWN_REDIS_PREFIX, (key, value) => {
      const until = Number(value);
      if (until > now && rememberCooldown(key, until, now)) restored++;
    });
    await scanRedisPrefix(client, STRIKE_REDIS_PREFIX, (key, value) => {
      const entry = parseStrikes(value);
      if (entry && entry.forgetAt > now && !rateLimitStrikes.has(key)) {
        rememberStrikes(key, entry, now);
      }
    });
    if (restored > 0) logger.info(`[AI Router] 已从 Redis 恢复 ${restored} 条冷却记录`);
  } catch (error) {
    warnCooldownRedis("恢复", error);
  }
}

/** 进程里只恢复一次；Redis 还没就绪时不记成已恢复，下次再试。 */
export function ensureRouteCooldownsRestored() {
  if (cooldownRestore) return cooldownRestore;
  const client = cooldownRedis();
  if (!client) return Promise.resolve();
  cooldownRestore = restoreCooldowns(client);
  return cooldownRestore;
}

// 框架在加载插件前已连上 Redis，导入时就开始恢复；第一次路由会等它完成。
ensureRouteCooldownsRestored();

/** 稳定地把冷却中的尝试挪到末尾：都在冷却时仍会按原顺序尝试，不会直接报错。 */
export function orderAttemptsByCooldown(attempts = [], now = Date.now()) {
  const ready = [];
  const cooling = [];
  for (const attempt of attempts) {
    (routeAttemptCooldownMs(attempt, now) > 0 ? cooling : ready).push(attempt);
  }
  return cooling.length > 0 ? [...ready, ...cooling] : [...attempts];
}

function attemptTargetKey(attempt) {
  return `${attempt?.provider?.id || ""}\u0000${attempt?.target?.id || ""}`;
}

/**
 * 按计划逐个尝试，统一处理失败分类、冷却和日志。失败后立即换下一个，不等待：
 * 换 Key、换模型、换供应商各自的限流互不相干，干等只会拖慢回复。
 * run(attempt) 成功时返回结果，失败时抛错。
 * 返回 { ok: true, value, attempt } 或 { ok: false, error, attempt }。
 */
export async function executeRoutePlan({
  plan,
  routeId = plan?.route?.id,
  run,
  log = (message) => logger.warn(message),
}) {
  await ensureRouteCooldownsRestored();
  const now = Date.now();
  const attempts = orderAttemptsByCooldown(plan?.attempts || [], now);
  const cooling = attempts.filter((attempt) => routeAttemptCooldownMs(attempt, now) > 0);
  if (cooling.length > 0 && cooling.length < attempts.length) {
    logger.info(
      `[AI Router] route=${routerLogValue(routeId)} 冷却中的尝试已后移：${cooling
        .map((attempt) => `${attempt.target?.id}/${attempt.credential?.id}(${Math.ceil(
          routeAttemptCooldownMs(attempt, now) / 1000
        )}s)`)
        .join("、")}`
    );
  }

  const skippedTargets = new Set();
  const skippedProviders = new Set();
  const isSkipped = (attempt) =>
    skippedTargets.has(attemptTargetKey(attempt)) ||
    skippedProviders.has(attempt?.provider?.id);

  let lastError = null;
  let lastAttempt = null;
  for (let index = 0; index < attempts.length; index++) {
    const attempt = attempts[index];
    if (isSkipped(attempt)) continue;

    try {
      const value = await run(attempt);
      recordRouteSuccess(attempt);
      return { ok: true, value, attempt };
    } catch (error) {
      lastError = error;
      lastAttempt = attempt;
    }

    const failure = recordRouteFailure(attempt, classifyRouteFailure(lastError));
    if (failure.action === ROUTE_FAILURE_ACTIONS.NEXT_MODEL) {
      skippedTargets.add(attemptTargetKey(attempt));
    } else if (failure.action === ROUTE_FAILURE_ACTIONS.NEXT_PROVIDER) {
      skippedProviders.add(attempt.provider?.id);
    }

    const nextAttempt = failure.action === ROUTE_FAILURE_ACTIONS.ABORT
      ? null
      : attempts.slice(index + 1).find((candidate) => !isSkipped(candidate)) || null;
    log(formatRouteAttemptFailure({
      attempt,
      error: lastError,
      attemptNumber: index + 1,
      totalAttempts: attempts.length,
      nextAttempt,
      failure,
    }));

    if (!nextAttempt) break;
  }

  return { ok: false, error: lastError, attempt: lastAttempt };
}

function resolveKind(options = {}) {
  if (options.kind) return options.kind;
  if (options.routeModule) return ROUTE_KIND_BY_MODULE[options.routeModule] || "chat";
  return "chat";
}

function scopeOptions(options) {
  return options.selfId == null ? {} : { selfId: options.selfId };
}

function loadModelConfig(options) {
  const scope = scopeOptions(options);
  const providers = Setting.getConfig("Providers", scope)?.providers || [];
  const models = Setting.getConfig("Models", scope)?.models || [];
  return {
    providerMap: new Map(providers.map((provider) => [providerName(provider), provider])),
    models,
  };
}

function findModelEntry(models, key, kind) {
  return models.find((entry) => modelKey(entry) === key && (entry.type || "chat") === kind)
    || null;
}

function buildRequestConfig(target, provider, credential) {
  return {
    name: target.id,
    channelType: provider.protocol,
    baseURL: provider.baseURL,
    vertex: provider.vertex === true,
    apiKey: credential.apiKey,
    serviceAccountRef: credential.serviceAccountRef,
    model: target.model,
    ...resolveGenerationSettings(null, target),
    nativeWebSearch: target.nativeWebSearch === true,
    videoApiFormat: target.videoApiFormat === "openai" ? "openai" : "grok",
    providerId: provider.id,
    credentialId: credential.id,
    targetId: target.id,
    timeoutMs: modelTimeoutMs(target),
  };
}

/**
 * 根据有序模型列表生成一次请求的执行计划。
 * reference 是模型名（或别名）数组；兼容只传一个字符串。
 * 按列表顺序逐个尝试，每个模型内部轮流使用供应商的 Key。
 */
export function createRouteExecutionPlan(reference, options = {}) {
  const kind = resolveKind(options);
  const scopeKey = options.selfId == null ? "default" : String(options.selfId);
  const protocol = String(options.protocol || "").trim().toLowerCase();
  const names = normalizeModelList(reference);
  const kindLabel = MODEL_KIND_LABELS[kind] || "";

  if (names.length === 0) {
    const error = new Error(`没有选择${kindLabel}模型`);
    error.code = "ROUTE_NOT_FOUND";
    error.routeId = "";
    throw error;
  }

  const { providerMap, models } = loadModelConfig(options);
  const route = {
    id: formatModelList(names),
    key: modelListKey(names),
    kind,
    models: names,
  };

  const missing = [];
  const candidates = [];
  const now = Date.now();
  for (const name of names) {
    const entry = findModelEntry(models, name, kind);
    if (!entry) {
      missing.push(name);
      continue;
    }
    const provider = providerMap.get(entry.provider);
    if (!provider) {
      logger.warn(`[AI Router] 模型 ${name} 引用了不存在的供应商 ${entry.provider}`);
      continue;
    }
    const runtimeProvider = { ...provider, id: providerName(provider) };
    if (protocol && runtimeProvider.protocol !== protocol) continue;

    const target = { ...entry, id: name };
    if (options.targetMatches && !options.targetMatches({ route, target, provider: runtimeProvider })) {
      continue;
    }

    const credentials = orderScheduledItems(
      providerCredentials(runtimeProvider),
      "round_robin",
      `scope:${scopeKey}:provider:${runtimeProvider.id}`
    );
    const modelAttempts = credentials.map((credential) => ({
      route,
      target,
      provider: runtimeProvider,
      credential,
      requestConfig: buildRequestConfig(target, runtimeProvider, credential),
    }));
    if (modelAttempts.length > 0) {
      // 冷却中的 Key 排到该模型的末尾，预算不够时优先用掉的是可用的 Key。
      candidates.push(orderAttemptsByCooldown(modelAttempts, now));
    }
  }

  if (missing.length > 0) {
    logger.warn(`[AI Router] 未找到${kindLabel}模型：${missing.join("、")}，已跳过`);
  }
  if (missing.length === names.length) {
    const error = new Error(`未找到${kindLabel}模型：${missing.join("、")}`);
    error.code = "ROUTE_NOT_FOUND";
    error.routeId = route.id;
    throw error;
  }

  return { route, attempts: allocateRouteAttempts(candidates) };
}

/**
 * 在尝试预算内分配名额：每个模型先保底一次，剩余名额按列表顺序补给前面模型的其他 Key。
 * 输出仍按模型顺序排列（同一模型的 Key 连在一起）。
 */
function allocateRouteAttempts(candidates, budget = MAX_ROUTE_ATTEMPTS) {
  const total = Math.max(budget, candidates.length);
  const counts = candidates.map((modelAttempts) => Math.min(1, modelAttempts.length));
  let remaining = total - counts.reduce((sum, count) => sum + count, 0);

  for (let index = 0; index < candidates.length && remaining > 0; index++) {
    const extra = Math.min(remaining, candidates[index].length - counts[index]);
    counts[index] += extra;
    remaining -= extra;
  }

  return candidates.flatMap((modelAttempts, index) => modelAttempts.slice(0, counts[index]));
}

/**
 * 解析命令里临时指定的模型：可以是模型名/别名，也可以是 grok、gpt 这类简写
 * （简写会展开成配置里所有匹配的同类模型）。返回模型名数组。
 */
export function resolveRouteReference(routeReference, options = {}) {
  const reference = String(Array.isArray(routeReference) ? "" : routeReference || "").trim();
  if (Array.isArray(routeReference)) return normalizeModelList(routeReference);
  if (!reference) return [];

  const kind = resolveKind(options);
  const { providerMap, models } = loadModelConfig(options);
  const sameKind = models.filter((entry) => (entry.type || "chat") === kind);
  const exact = sameKind.find((entry) => modelKey(entry) === reference)
    || sameKind.find((entry) => modelKey(entry).toLowerCase() === reference.toLowerCase());
  if (exact) return [modelKey(exact)];
  if (typeof options.targetMatches !== "function") return [reference];

  const matched = sameKind.filter((entry) => {
    const provider = providerMap.get(entry.provider);
    if (!provider) return false;
    return options.targetMatches({
      route: null,
      target: { ...entry, id: modelKey(entry) },
      provider: { ...provider, id: providerName(provider) },
    });
  });
  return matched.length > 0 ? matched.map(modelKey) : [reference];
}

export function resolveRouteTarget(reference, options = {}) {
  return createRouteExecutionPlan(reference, options).attempts[0] || null;
}
