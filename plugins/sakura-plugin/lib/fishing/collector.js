// 收藏家还价：钓到稀有及以上的鱼时随机出现，鱼只能卖给他（成交或还价），不能拒绝。
// 底价隐藏；开价压在底价之下，开价本身就是底价的线索。还价不超过底价立即按报价成交，
// 超过就被拒绝并给出「超了多少」的提示；被拒满两次他就走人，鱼只能按鱼贩价打折卖掉。
// 数值标定见 docs/fishing-collector-balance.md，复算用 scripts/fishing-collector-balance.mjs。

export const COLLECTOR_MIN_RARITY_LEVEL = 3; // 稀有
export const COLLECTOR_TRIGGER_CHANCE = 0.25;
export const COLLECTOR_TIMEOUT_MS = 60 * 1000;
// 底价与开价都按鱼贩收购价（这条鱼正常卖出的全部金额）的倍数计算。
export const COLLECTOR_RESERVATION_RANGE = Object.freeze([0.95, 1.6]);
export const COLLECTOR_OPENING_RANGE = Object.freeze([0.6, 0.85]);
export const COLLECTOR_MAX_REJECTIONS = 2;
export const COLLECTOR_WALKAWAY_MULTIPLIER = 0.8;
// 被拒时按「报价比底价高出多少（占鱼贩价的比例）」给三档提示，从远到近。
export const COLLECTOR_REJECT_HINTS = Object.freeze([
  Object.freeze({ above: 0.25, text: "想得美" }),
  Object.freeze({ above: 0.08, text: "太贵了" }),
  Object.freeze({ above: 0, text: "就差一点" }),
]);

const lerp = ([min, max], t) => min + (max - min) * t;

// 首领在配置里也标成传说，必须单独排除。
export function canMeetCollector(fish, rarityLevel) {
  if (!fish || fish.is_boss === true || fish.isTorpedo || fish.isFortuneBag || fish.isTreasure) return false;
  if (fish.rarity === "宝藏" || fish.rarity === "噩梦") return false;
  return Number(rarityLevel) >= COLLECTOR_MIN_RARITY_LEVEL;
}

export function rollCollectorEncounter(random = Math.random) {
  return random() < COLLECTOR_TRIGGER_CHANCE;
}

export function createCollectorDeal(marketPrice, random = Math.random) {
  const market = Math.max(1, Math.round(Number(marketPrice) || 0));
  const reservation = Math.max(1, Math.round(market * lerp(COLLECTOR_RESERVATION_RANGE, random())));
  const offer = Math.max(1, Math.round(reservation * lerp(COLLECTOR_OPENING_RANGE, random())));
  return { marketPrice: market, reservation, offer, rejections: 0 };
}

export function getCollectorRejectHint(ask, deal) {
  const above = (ask - deal.reservation) / deal.marketPrice;
  return COLLECTOR_REJECT_HINTS.find((hint) => above > hint.above)?.text ?? COLLECTOR_REJECT_HINTS.at(-1).text;
}

export function getCollectorWalkawayPrice(deal) {
  return Math.max(1, Math.round(deal.marketPrice * COLLECTOR_WALKAWAY_MULTIPLIER));
}

// 报价不高于开价按开价成交，玩家不会因为报低而比直接成交更亏。
export function resolveCollectorCounter(deal, ask) {
  const amount = Math.floor(Number(ask));
  if (!Number.isFinite(amount) || amount <= 0) return { outcome: "invalid" };
  if (amount <= deal.offer) return { outcome: "accepted", amount: deal.offer };
  if (amount <= deal.reservation) return { outcome: "accepted", amount };
  const rejections = deal.rejections + 1;
  const hint = getCollectorRejectHint(amount, deal);
  if (rejections >= COLLECTOR_MAX_REJECTIONS) {
    return { outcome: "walkaway", amount: getCollectorWalkawayPrice(deal), hint, rejections };
  }
  return { outcome: "rejected", hint, rejections, remaining: COLLECTOR_MAX_REJECTIONS - rejections };
}
