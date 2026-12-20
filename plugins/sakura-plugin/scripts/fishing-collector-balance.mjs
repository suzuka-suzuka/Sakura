// 收藏家还价标定：只跑纯规则，不读写数据库。输出几种打法拿到鱼贩价的多少倍。
// 最优打法按玩家掌握的信息分几档：只看开价、再看台词、再熟知鱼价、直接知道性格（理论上限）。
// node plugins/sakura-plugin/scripts/fishing-collector-balance.mjs [场数]
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  COLLECTOR_PERSONALITIES, COLLECTOR_REJECT_HINTS, COLLECTOR_WALKAWAY_MULTIPLIER,
  createCollectorDeal, getCollectorLineChances, resolveCollectorCounter,
} from "../lib/fishing/collector.js";
import { createSeededRandom } from "./fishing-boss-balance.mjs";

const MARKET = 1000;
const OFFER_GRID = 30;
const MARKET_GRID = 40;
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
// 候选报价：只看开价时以开价为单位，熟知鱼价时以鱼贩价为单位。
const OFFER_ASKS = range(1, 1.9, 0.01);
const MARKET_ASKS = range(0.4, 2, 0.02);

function hintTier(excess) {
  return COLLECTOR_REJECT_HINTS.find((hint) => excess > hint.above)?.text ?? COLLECTOR_REJECT_HINTS.at(-1).text;
}

// 这个点被拒时说出 heard 这档提示的概率（老狐狸一半说假话）。
function hintLikelihood(heard, ask, point) {
  const truth = hintTier((ask - point.reservation) / point.market);
  const honesty = point.personality.hintHonesty;
  return heard === truth ? honesty : (1 - honesty) / (COLLECTOR_REJECT_HINTS.length - 1);
}

function payoff(ask, point, offer) {
  if (ask <= offer) return offer;
  return ask <= point.reservation ? ask : COLLECTOR_WALKAWAY_MULTIPLIER * point.market;
}

function bestSecond(points, weights, offer, asks) {
  let total = 0;
  for (const w of weights) total += w;
  let best = { value: offer, ask: null, total };
  if (total <= 0) return best;
  for (const ask of asks) {
    if (ask <= offer) continue;
    let value = 0;
    for (let i = 0; i < points.length; i++) if (weights[i] > 0) value += weights[i] * payoff(ask, points[i], offer);
    value /= total;
    if (value > best.value) best = { value, ask, total };
  }
  return best;
}

// 枚举第一口价：暴发户被拒直接走人，其余按听到的提示重新加权，再挑第二口价或直接成交。
function plan(points, offer, asks) {
  let total = 0;
  for (const p of points) total += p.w;
  let best = { value: offer, first: null, seconds: {} };
  if (total <= 0) return best;
  for (const first of asks) {
    if (first <= offer) continue;
    let value = 0;
    for (const p of points) {
      if (first <= p.reservation) value += p.w * first;
      else if (p.personality.maxRejections <= 1) value += p.w * COLLECTOR_WALKAWAY_MULTIPLIER * p.market;
    }
    const seconds = {};
    for (const hint of COLLECTOR_REJECT_HINTS) {
      const weights = points.map((p) => (first > p.reservation && p.personality.maxRejections > 1
        ? p.w * hintLikelihood(hint.text, first, p) : 0));
      const second = bestSecond(points, weights, offer, asks);
      if (second.total <= 0) continue;
      seconds[hint.text] = second.ask;
      value += second.value * second.total;
    }
    value /= total;
    if (value > best.value) best = { value, first, seconds };
  }
  return best;
}

// 性格先验 × 台词似然。lineKind 为 null 表示不看台词，knownType 表示直接知道性格。
function typeWeight(personality, { lineKind = null, knownType = null } = {}) {
  if (knownType) return personality.id === knownType ? 1 : 0;
  if (!lineKind) return personality.weight;
  return personality.weight * (getCollectorLineChances(personality)[lineKind] || 0);
}

// 不知道鱼贩价：以开价为单位，心里价位 = 1/u，鱼贩价 = 1/(u·k)。对鱼贩价不设先验时，看到开价不改变 (u, k) 的分布。
function offerUnitPoints(info) {
  const points = [];
  for (const personality of COLLECTOR_PERSONALITIES) {
    const w = typeWeight(personality, info);
    if (!(w > 0)) continue;
    const [uMin, uMax] = personality.openingRange;
    const [kMin, kMax] = personality.reservationRange;
    for (let i = 0; i < OFFER_GRID; i++) {
      const u = uMin + (uMax - uMin) * (i + 0.5) / OFFER_GRID;
      for (let j = 0; j < OFFER_GRID; j++) {
        const k = kMin + (kMax - kMin) * (j + 0.5) / OFFER_GRID;
        points.push({ personality, reservation: 1 / u, market: 1 / (u * k), w: w / (OFFER_GRID * OFFER_GRID) });
      }
    }
  }
  return points;
}

// 熟知鱼价：以鱼贩价为单位，看到开价比例 r = k·u，心里价位 k 的后验密度 ∝ 1/(k·开价区间宽度)。
function marketUnitPoints(ratio, info) {
  const points = [];
  for (const personality of COLLECTOR_PERSONALITIES) {
    const w = typeWeight(personality, info);
    if (!(w > 0)) continue;
    const [uMin, uMax] = personality.openingRange;
    const [kMin, kMax] = personality.reservationRange;
    for (let j = 0; j < MARKET_GRID; j++) {
      const k = kMin + (kMax - kMin) * (j + 0.5) / MARKET_GRID;
      const u = ratio / k;
      if (u < uMin || u > uMax) continue;
      points.push({ personality, reservation: k, market: 1, w: w / (MARKET_GRID * k * (uMax - uMin)) });
    }
  }
  return points;
}

function createPlanners() {
  const offerPlans = new Map();
  const marketPlans = new Map();
  const offerPlan = (info) => {
    const key = `${info.lineKind}|${info.knownType}`;
    if (!offerPlans.has(key)) offerPlans.set(key, plan(offerUnitPoints(info), 1, OFFER_ASKS));
    return offerPlans.get(key);
  };
  const marketPlan = (ratio, info) => {
    const bin = Math.round(ratio * 100) / 100;
    const key = `${bin}|${info.lineKind}|${info.knownType}`;
    if (!marketPlans.has(key)) marketPlans.set(key, plan(marketUnitPoints(bin, info), bin, MARKET_ASKS));
    return marketPlans.get(key);
  };
  return { offerPlan, marketPlan };
}

function planned(planOf, scaleOf) {
  return (deal) => {
    const chosen = planOf(deal);
    const scale = scaleOf(deal);
    return [
      chosen.first == null ? null : () => chosen.first * scale,
      (state) => (chosen.seconds[state.lastHint] == null ? null : chosen.seconds[state.lastHint] * scale),
    ];
  };
}

function play(deal, asks, random) {
  let current = { ...deal };
  for (const ask of asks) {
    if (ask == null) break;
    const value = ask(current);
    if (value == null) break;
    const result = resolveCollectorCounter(current, value, random);
    const rejected = current.rejections > 0;
    if (result.outcome === "accepted") return { amount: result.amount, walkaway: false, rejected };
    if (result.outcome === "walkaway") return { amount: result.amount, walkaway: true, rejected: true };
    current = { ...current, rejections: result.rejections, lastHint: result.hint, lastAsk: value };
  }
  return { amount: deal.offer, walkaway: false, rejected: current.rejections > 0 };
}

const percentile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

export function runCollectorBalance({ iterations = 4000, seed = 0xc011 } = {}) {
  const random = createSeededRandom(seed);
  const { offerPlan, marketPlan } = createPlanners();
  const byOffer = (deal) => deal.offer;
  const byMarket = (deal) => deal.marketPrice;
  const strategies = {
    "直接成交": () => [],
    "喊开价 ×1.2，被拒就成交": (deal) => [() => deal.offer * 1.2],
    "开价 ×1.5 起喊，按提示退一档": (deal) => [
      () => deal.offer * 1.5,
      (state) => (state.lastHint === "就差一点" ? deal.offer * 1.42
        : state.lastHint === "太贵了" ? deal.offer * 1.3 : null),
    ],
    "最优·只看开价": planned(() => offerPlan({}), byOffer),
    "最优·看开价和台词": planned((deal) => offerPlan({ lineKind: deal.lineKind }), byOffer),
    "最优·看台词且熟知鱼价": planned((deal) => marketPlan(deal.offer / deal.marketPrice, { lineKind: deal.lineKind }), byMarket),
    "上限·知道性格且熟知鱼价": planned((deal) => marketPlan(deal.offer / deal.marketPrice, { knownType: deal.personality }), byMarket),
    "两口都喊开价 ×1.7": (deal) => [() => deal.offer * 1.7, () => deal.offer * 1.7],
  };
  const names = Object.keys(strategies);
  const stats = Object.fromEntries(names.map((name) => [name, {
    total: 0, walkaways: 0, rejected: 0, belowOffer: 0, multipliers: [], byType: {},
  }]));
  for (let i = 0; i < iterations; i++) {
    const deal = createCollectorDeal(MARKET, random);
    const hintSeed = Math.floor(random() * 2 ** 31);
    for (const name of names) {
      const result = play(deal, strategies[name](deal), createSeededRandom(hintSeed));
      const stat = stats[name];
      stat.total += result.amount;
      if (result.walkaway) stat.walkaways++;
      if (result.rejected) stat.rejected++;
      stat.multipliers.push(result.amount / deal.marketPrice);
      if (result.amount < deal.offer) stat.belowOffer++;
      const typeStat = stat.byType[deal.personality] ||= { total: 0, count: 0 };
      typeStat.total += result.amount;
      typeStat.count++;
    }
  }
  return names.map((name) => {
    const sorted = stats[name].multipliers.sort((a, b) => a - b);
    return {
    strategy: name,
    averageMultiplier: stats[name].total / iterations / MARKET,
    walkawayRate: stats[name].walkaways / iterations,
    rejectedRate: stats[name].rejected / iterations,
    belowOfferRate: stats[name].belowOffer / iterations,
    spread: [percentile(sorted, 0.1), percentile(sorted, 0.5), percentile(sorted, 0.9)],
    byType: Object.fromEntries(Object.entries(stats[name].byType)
      .map(([type, s]) => [type, s.total / s.count / MARKET])),
    };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const iterations = Number(process.argv[2]) || 4000;
  const typeName = Object.fromEntries(COLLECTOR_PERSONALITIES.map((p) => [p.id, p.name]));
  for (const row of runCollectorBalance({ iterations })) {
    const byType = COLLECTOR_PERSONALITIES
      .map((p) => `${typeName[p.id]} ×${(row.byType[p.id] ?? 0).toFixed(2)}`).join("，");
    const [p10, p50, p90] = row.spread.map((v) => v.toFixed(2));
    console.log(
      `${row.strategy}：鱼贩价 ×${row.averageMultiplier.toFixed(3)}，被拒过 ${(row.rejectedRate * 100).toFixed(1)}%，`
      + `走人 ${(row.walkawayRate * 100).toFixed(1)}%，比直接成交少拿 ${(row.belowOfferRate * 100).toFixed(1)}%，`
      + `十/五十/九十分位 ×${p10}/${p50}/${p90}（${byType}）`,
    );
  }
}
