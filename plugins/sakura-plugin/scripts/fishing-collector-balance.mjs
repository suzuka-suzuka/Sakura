// 收藏家还价标定：只跑纯规则，不读写数据库。输出几种打法拿到鱼贩价的多少倍。
// node plugins/sakura-plugin/scripts/fishing-collector-balance.mjs [场数]
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  COLLECTOR_OPENING_RANGE, COLLECTOR_REJECT_HINTS, COLLECTOR_RESERVATION_RANGE, COLLECTOR_WALKAWAY_MULTIPLIER,
  createCollectorDeal, resolveCollectorCounter,
} from "../lib/fishing/collector.js";
import { createSeededRandom } from "./fishing-boss-balance.mjs";

const MARKET = 1000;
const [R_MIN, R_MAX] = COLLECTOR_RESERVATION_RANGE;
const [U_MIN, U_MAX] = COLLECTOR_OPENING_RANGE;
const GRID = 200;

// 看到开价后底价的后验：r 落在 [o/U_MAX, o/U_MIN] ∩ 底价区间，密度 ∝ 1/r（由开价比例均匀推出）。
function posterior(offerRatio) {
  const lo = Math.max(R_MIN, offerRatio / U_MAX);
  const hi = Math.min(R_MAX, offerRatio / U_MIN);
  const points = [];
  for (let i = 0; i < GRID; i++) {
    const r = lo + (hi - lo) * (i + 0.5) / GRID;
    points.push({ r, w: 1 / r });
  }
  const total = points.reduce((sum, p) => sum + p.w, 0);
  return points.map(p => ({ r: p.r, w: p.w / total }));
}

function hintBand(text) {
  const index = COLLECTOR_REJECT_HINTS.findIndex(h => h.text === text);
  const lower = COLLECTOR_REJECT_HINTS[index].above;
  const upper = index === 0 ? Infinity : COLLECTOR_REJECT_HINTS[index - 1].above;
  return [lower, upper];
}

// 第二口价：在剩余后验上选期望最高的报价，和直接按开价成交比较。
function bestSecond(points, offerRatio) {
  const total = points.reduce((s, p) => s + p.w, 0);
  if (total <= 0) return { value: offerRatio, ask: null };
  let best = { value: offerRatio, ask: null };
  for (const candidate of points) {
    const ask = candidate.r;
    if (ask <= offerRatio) continue;
    let value = 0;
    for (const p of points) value += p.w * (ask <= p.r ? ask : COLLECTOR_WALKAWAY_MULTIPLIER);
    value /= total;
    if (value > best.value) best = { value, ask };
  }
  return best;
}

// 贝叶斯最优：枚举第一口价，被拒后按提示收窄底价再决定第二口。
export function planOptimal(offerRatio) {
  const points = posterior(offerRatio);
  let best = { value: offerRatio, first: null };
  const firsts = points.map(p => p.r).filter(r => r > offerRatio);
  for (let i = 0; i < firsts.length; i += 4) {
    const ask = firsts[i];
    let value = 0;
    for (const p of points) if (ask <= p.r) value += p.w * ask;
    for (const hint of COLLECTOR_REJECT_HINTS) {
      const [lower, upper] = hintBand(hint.text);
      const remaining = points.filter(p => ask > p.r && ask - p.r > lower && ask - p.r <= upper);
      const mass = remaining.reduce((s, p) => s + p.w, 0);
      if (mass > 0) value += mass * bestSecond(remaining, offerRatio).value;
    }
    if (value > best.value) best = { value, first: ask };
  }
  return best;
}

function play(deal, asks) {
  let current = { ...deal };
  for (const ask of asks) {
    if (ask == null) break;
    const value = ask(current);
    const result = resolveCollectorCounter(current, value);
    if (result.outcome === "accepted") return { amount: result.amount, walkaway: false };
    if (result.outcome === "walkaway") return { amount: result.amount, walkaway: true };
    current = { ...current, rejections: result.rejections, lastHint: result.hint, lastAsk: value };
  }
  return { amount: deal.offer, walkaway: false };
}

export function runCollectorBalance({ iterations = 4000, seed = 0xc011 } = {}) {
  const random = createSeededRandom(seed);
  const strategies = {
    "直接成交": () => [],
    "喊 1.2 倍，被拒就成交": () => [() => 1.2 * MARKET],
    "喊 1.5 倍，被拒喊 1.3 倍": () => [() => 1.5 * MARKET, () => 1.3 * MARKET],
    "两口都喊 1.6 倍": () => [() => 1.6 * MARKET, () => 1.6 * MARKET],
    "开价 ×1.5 起喊，按提示退一档": (deal) => [
      () => deal.offer * 1.5,
      (state) => state.lastHint === "就差一点" ? state.lastAsk - 0.06 * MARKET
        : state.lastHint === "太贵了" ? state.lastAsk - 0.2 * MARKET : deal.offer,
    ],
  };
  const totals = Object.fromEntries([...Object.keys(strategies), "贝叶斯最优"].map(k => [k, 0]));
  const walkaways = Object.fromEntries(Object.keys(totals).map(k => [k, 0]));
  for (let i = 0; i < iterations; i++) {
    const deal = createCollectorDeal(MARKET, random);
    for (const [name, build] of Object.entries(strategies)) {
      const result = play(deal, build(deal));
      totals[name] += result.amount;
      if (result.walkaway) walkaways[name]++;
    }
    const plan = planOptimal(deal.offer / MARKET);
    const optimal = play(deal, [
      plan.first == null ? null : () => plan.first * MARKET,
      (state) => {
        const points = posterior(deal.offer / MARKET);
        const [lower, upper] = hintBand(state.lastHint);
        const ask = plan.first;
        const remaining = points.filter(p => ask > p.r && ask - p.r > lower && ask - p.r <= upper);
        const second = bestSecond(remaining, deal.offer / MARKET);
        return second.ask == null ? deal.offer : second.ask * MARKET;
      },
    ]);
    totals["贝叶斯最优"] += optimal.amount;
    if (optimal.walkaway) walkaways["贝叶斯最优"]++;
  }
  return Object.keys(totals).map(name => ({
    strategy: name,
    averageMultiplier: totals[name] / iterations / MARKET,
    walkawayRate: walkaways[name] / iterations,
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const iterations = Number(process.argv[2]) || 4000;
  for (const row of runCollectorBalance({ iterations })) {
    console.log(`${row.strategy}：鱼贩价 ×${row.averageMultiplier.toFixed(3)}，被压价走人 ${(row.walkawayRate * 100).toFixed(1)}%`);
  }
}
