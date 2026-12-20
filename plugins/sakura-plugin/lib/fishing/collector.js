// 收藏家还价：鱼贩价达到 200 的普通渔获有概率碰上，鱼只能卖给他（成交或还价），不能拒绝。
// 每次随机一种性格。性格决定心里价位的范围、开价压多狠、能被拒几次、提示真假，但不决定具体数字：
// 读准了性格也只知道大概范围，喊多高仍然要赌。开场台词是性格的线索，可有时他只说一句谁都会说的话，
// 老狐狸还会装成行家。还价不超过心里价位立即按报价成交，超过就被拒并给出「超了多少」的提示；
// 被拒满次数他就走人，鱼只能按鱼贩价打折卖掉。
// 数值标定见 docs/fishing-collector-balance.md，复算用 scripts/fishing-collector-balance.mjs。

// 鱼贩价（含金币卡、怪物诱饵等全部加成）不低于这个数才可能碰上，所以带加成时更常见。
export const COLLECTOR_MIN_MARKET_PRICE = 200;
export const COLLECTOR_TRIGGER_CHANCE = 0.1;
export const COLLECTOR_TIMEOUT_MS = 60 * 1000;
export const COLLECTOR_WALKAWAY_MULTIPLIER = 0.8;
// 开场有这个概率说一句中性台词，看不出性格。
export const COLLECTOR_NEUTRAL_LINE_CHANCE = 0.25;
// 被拒时按「报价比心里价位高出多少（占鱼贩价的比例）」给三档提示，从远到近。
export const COLLECTOR_REJECT_HINTS = Object.freeze([
  Object.freeze({ above: 0.25, text: "想得美" }),
  Object.freeze({ above: 0.08, text: "太贵了" }),
  Object.freeze({ above: 0, text: "就差一点" }),
]);

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// 心里价位是鱼贩收购价（这条鱼正常卖出的全部金额）的倍数，开价是心里价位的倍数。
// hintHonesty：被拒时说真话的概率，说假话时从另外两档里随机挑一档。
// disguise：有这个概率说别的性格的台词。台词里的 {offer} 换成开价。
export const COLLECTOR_PERSONALITIES = deepFreeze([
  {
    id: "expert",
    name: "行家",
    reveal: "🔍 原来是位说话实在的行家。",
    weight: 0.45,
    reservationRange: [0.95, 1.35],
    openingRange: [0.7, 0.9],
    maxRejections: 2,
    hintHonesty: 1,
    lines: [
      "品相不错。{offer} 樱花币，公道价。",
      "鳞片完整，分量也够。{offer} 樱花币，不跟你绕弯子。",
      "这条我看得上，{offer} 樱花币，按行情来。",
    ],
  },
  {
    id: "tycoon",
    name: "暴发户",
    reveal: "🔍 原来是个没耐心的暴发户。",
    weight: 0.25,
    reservationRange: [1.15, 1.9],
    openingRange: [0.55, 0.8],
    maxRejections: 1,
    hintHonesty: 1,
    lines: [
      "哇！这条我要了！{offer} 樱花币，够意思吧？",
      "挂我家客厅正合适！{offer} 樱花币，卖不卖？",
      "钱不是问题……{offer} 樱花币，爽快点！",
    ],
  },
  {
    id: "fox",
    name: "老狐狸",
    reveal: "🔍 原来是只满嘴跑火车的老狐狸。",
    weight: 0.3,
    reservationRange: [1.0, 1.6],
    openingRange: [0.45, 0.7],
    maxRejections: 2,
    hintHonesty: 0.5,
    disguise: { as: "expert", chance: 0.15 },
    lines: [
      "啧，这种鱼满大街都是……{offer} 樱花币，我吃点亏收了。",
      "也就一般吧。{offer} 樱花币，换别人可不收。",
      "小兄弟，听我一句，{offer} 樱花币已经很高了。",
    ],
  },
]);

export const COLLECTOR_NEUTRAL_LINES = deepFreeze([
  "这条嘛……{offer} 樱花币，卖给我吧。",
  "我出 {offer} 樱花币，怎么样？",
  "{offer} 樱花币，这条归我。",
]);

const lerp = ([min, max], t) => min + (max - min) * t;
const clampRandom = (random) => Math.max(0, Math.min(0.999999999999, Number(random()) || 0));

export function getCollectorPersonality(id) {
  return COLLECTOR_PERSONALITIES.find((personality) => personality.id === id) || COLLECTOR_PERSONALITIES[0];
}

// 某种性格开场说各类台词的概率：自己的、伪装成别人的、中性的。模拟脚本也用它推断性格。
export function getCollectorLineChances(personality) {
  const disguise = personality.disguise;
  const chances = { neutral: COLLECTOR_NEUTRAL_LINE_CHANCE };
  chances[personality.id] = 1 - COLLECTOR_NEUTRAL_LINE_CHANCE - (disguise?.chance || 0);
  if (disguise) chances[disguise.as] = (chances[disguise.as] || 0) + disguise.chance;
  return chances;
}

function pickByChance(entries, roll) {
  let acc = 0;
  for (const [key, chance] of entries) {
    acc += chance;
    if (roll < acc) return key;
  }
  return entries.at(-1)[0];
}

// 只有卖金币的普通渔获能碰上；首领在配置里也标成传说，必须单独排除。
export function canMeetCollector(fish) {
  if (!fish || fish.is_boss === true || fish.isTorpedo || fish.isFortuneBag || fish.isTreasure) return false;
  return fish.rarity !== "宝藏" && fish.rarity !== "噩梦";
}

export function isCollectorPriceEnough(marketPrice) {
  return Number(marketPrice) >= COLLECTOR_MIN_MARKET_PRICE;
}

export function rollCollectorEncounter(random = Math.random) {
  return random() < COLLECTOR_TRIGGER_CHANCE;
}

export function createCollectorDeal(marketPrice, random = Math.random) {
  const market = Math.max(1, Math.round(Number(marketPrice) || 0));
  const personalityId = pickByChance(
    COLLECTOR_PERSONALITIES.map((personality) => [personality.id, personality.weight]),
    clampRandom(random),
  );
  const personality = getCollectorPersonality(personalityId);
  const reservation = Math.max(1, Math.round(market * lerp(personality.reservationRange, clampRandom(random))));
  const offer = Math.max(1, Math.round(reservation * lerp(personality.openingRange, clampRandom(random))));
  const lineKind = pickByChance(Object.entries(getCollectorLineChances(personality)), clampRandom(random));
  const pool = lineKind === "neutral" ? COLLECTOR_NEUTRAL_LINES : getCollectorPersonality(lineKind).lines;
  const line = pool[Math.floor(clampRandom(random) * pool.length)].replace("{offer}", String(offer));
  return {
    personality: personality.id,
    marketPrice: market,
    reservation,
    offer,
    rejections: 0,
    maxRejections: personality.maxRejections,
    lineKind,
    line,
  };
}

// 真实的提示档位。
export function getCollectorRejectHint(ask, deal) {
  const above = (ask - deal.reservation) / deal.marketPrice;
  return COLLECTOR_REJECT_HINTS.find((hint) => above > hint.above)?.text ?? COLLECTOR_REJECT_HINTS.at(-1).text;
}

// 他嘴上说的提示：按性格的诚实度决定说真话还是从另外两档里随便挑一个。
export function getCollectorSpokenHint(ask, deal, random = Math.random) {
  const truth = getCollectorRejectHint(ask, deal);
  const honesty = getCollectorPersonality(deal.personality).hintHonesty;
  if (clampRandom(random) < honesty) return truth;
  const others = COLLECTOR_REJECT_HINTS.filter((hint) => hint.text !== truth);
  return others[Math.floor(clampRandom(random) * others.length)].text;
}

export function getCollectorWalkawayPrice(deal) {
  return Math.max(1, Math.round(deal.marketPrice * COLLECTOR_WALKAWAY_MULTIPLIER));
}

// 报价不高于开价按开价成交，玩家不会因为报低而比直接成交更亏。
export function resolveCollectorCounter(deal, ask, random = Math.random) {
  const amount = Math.floor(Number(ask));
  if (!Number.isFinite(amount) || amount <= 0) return { outcome: "invalid" };
  if (amount <= deal.offer) return { outcome: "accepted", amount: deal.offer };
  if (amount <= deal.reservation) return { outcome: "accepted", amount };
  const rejections = deal.rejections + 1;
  const maxRejections = deal.maxRejections ?? getCollectorPersonality(deal.personality).maxRejections;
  const hint = getCollectorSpokenHint(amount, deal, random);
  if (rejections >= maxRejections) {
    return { outcome: "walkaway", amount: getCollectorWalkawayPrice(deal), hint, rejections };
  }
  return { outcome: "rejected", hint, rejections, remaining: maxRejections - rejections };
}
