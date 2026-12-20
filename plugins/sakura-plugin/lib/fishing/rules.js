export const RARITY_CONFIG = Object.freeze({
  "垃圾": Object.freeze({ color: "⚫", level: 0, exp: 1 }),
  "普通": Object.freeze({ color: "⚪", level: 1, exp: 2 }),
  "精品": Object.freeze({ color: "🟢", level: 2, exp: 4 }),
  "稀有": Object.freeze({ color: "🔵", level: 3, exp: 8 }),
  "史诗": Object.freeze({ color: "🟣", level: 4, exp: 14 }),
  "传说": Object.freeze({ color: "🟠", level: 5, exp: 22 }),
  // 宝箱本体已经含有额外奖励；噩梦经验只补偿风险，不再成为最优刷级路线。
  "宝藏": Object.freeze({ color: "👑", level: 6, exp: 16 }),
  "噩梦": Object.freeze({ color: "💀", level: 7, exp: 18 }),
});

export const WEATHER_CONFIG = Object.freeze({
  "晴": Object.freeze({
    emoji: "☀️", weight: 28, difficultyMultiplier: 0.8, priceMultiplier: 0.8,
    expMultiplier: 0.8, weightMultiplier: 0.8,
  }),
  "多云": Object.freeze({
    emoji: "⛅", weight: 26, difficultyMultiplier: 1, priceMultiplier: 1,
    expMultiplier: 1, weightMultiplier: 1,
  }),
  "雨": Object.freeze({
    emoji: "🌧️", weight: 20, difficultyMultiplier: 1.05, priceMultiplier: 1.05,
    expMultiplier: 1.05, weightMultiplier: 1.05,
  }),
  "雾": Object.freeze({
    emoji: "🌫️", weight: 13, difficultyMultiplier: 1.1, priceMultiplier: 1.1,
    expMultiplier: 1.1, weightMultiplier: 1.1,
  }),
  "雷暴": Object.freeze({
    emoji: "⛈️", weight: 8, difficultyMultiplier: 1.2, priceMultiplier: 1.2,
    expMultiplier: 1.2, weightMultiplier: 1.2,
  }),
  "雪": Object.freeze({
    emoji: "❄️", weight: 5, difficultyMultiplier: 1.15, priceMultiplier: 1.15,
    expMultiplier: 1.15, weightMultiplier: 1.15,
  }),
});

// 每个后续钓点都要求上一钓点专属图鉴成功收录 15 种，通用鱼不计入。
export const FISHING_LOCATION_UNLOCK_COUNT = 15;

// 钓点只筛选物种池并控制解锁顺序，不承担强度分层；未填 locations 的鱼视为全钓点通用。
// 渔获强度由鱼自身稀有度与数值决定，同稀有度不会因钓点而获得额外倍率。
export const FISHING_LOCATIONS = Object.freeze({
  pond: Object.freeze({ name: "樱花池塘", emoji: "🌸", unlockLocation: null, description: "飘着花瓣的新手鱼塘，波光里透着家的味道。" }),
  river: Object.freeze({ name: "青柳河湾", emoji: "🍃", unlockLocation: "pond", description: "垂柳掩映的湍急河湾，洄游鱼的必经之路。" }),
  lake: Object.freeze({ name: "雾隐湖", emoji: "🌫️", unlockLocation: "river", description: "常年被浓雾笼罩的幽静湖泊，湖底似乎藏着古老的东西。" }),
  coast: Object.freeze({ name: "落日海岸", emoji: "🌅", unlockLocation: "lake", description: "夕阳染红的浅海海岸，浪花里翻涌着热带的气息。" }),
  abyss: Object.freeze({ name: "深渊海沟", emoji: "🌀", unlockLocation: "coast", description: "阳光到不了的深海裂谷，巨物与怪鱼的领域。" }),
  mystic: Object.freeze({ name: "星辉秘境", emoji: "✨", unlockLocation: "abyss", description: "现实之外的幻想水域，星光落进水里就活了过来。" }),
});

export const DEFAULT_FISHING_LOCATION = "pond";
export const BOSS_BAIT_ID = "bait_boss";
export const BOSS_ATTACK_INTERVAL_MS = 5000;
// 玩家「攻」指令的冷却时间为 5 秒。
export const BOSS_PLAYER_ATTACK_COOLDOWN_MS = 5000;
export const BOSS_FIGHT_TIMEOUT_MS = 60 * 1000;
// 六名首领共用同一拉距门槛；为满传说竿、熟练30的战中损耗预留余量（全胜验收见 scripts/fishing-boss-balance.mjs）。
// 该基准必须通过全胜验收，强度差异由反击机制体现。
export const BOSS_BASE_DIFFICULTY = 215;
export const BOSS_PLAYER_CONTROL_DAMAGE_DIVISOR = 6;
export const BOSS_MIN_HP = 150;
export const BOSS_MIN_ATTACK = 8;
// 首领售价 = base ×(FLOOR + 重量进度 × RANGE)，即 0.75～1.25 倍，比常规鱼的 0.5～1.5 倍窄一半。
export const BOSS_PRICE_WEIGHT_FLOOR = 0.75;
export const BOSS_PRICE_WEIGHT_RANGE = 0.5;
// 探囊鬼手：偷的是钱包余额而不是战利品——扣战利品的话失败一场等于零损耗。
// 余额不足一次偷取上限时直接掏空；身无分文则改砸鱼竿，于是它成了唯一一个
// 「兜里得有钱才打得过」的首领：11 次攻击最多偷走 1100，垫够这个数就绝不会被砸竿。
export const BOSS_COIN_STEAL_MAX = 100;
export const BOSS_STEAL_BROKE_ROD_DAMAGE = 8;
// 吞舟重撞按本场反击次数递增耐久伤害，上限约束长战斗的损耗。
export const BOSS_ROD_CRUSH_INITIAL_DAMAGE = 1;
export const BOSS_ROD_CRUSH_DAMAGE_STEP = 1;
export const BOSS_ROD_CRUSH_MAX_DAMAGE = 5;
export const BOSS_MECHANIC_TYPES = Object.freeze([
  "distance_damage",
  "steal_coins",
  "tension_surge",
  "tension_rod_damage",
  "rod_crush",
  "regenerate",
]);
export const LOCAL_NIGHTMARE_CHANCE = 0.4;
// 深压回响以「层」为单位持久累加：每层把鱼竿实际控制力再乘一次 0.8，只减不增。
export const DEEP_PRESSURE_CONTROL_FACTOR = 0.8;
export function deepPressureMultiplierFromLayers(layers) {
  const safeLayers = Math.max(0, Math.floor(Number(layers) || 0));
  return DEEP_PRESSURE_CONTROL_FACTOR ** safeLayers;
}
export const BLIND_REEL_HIT_FACTOR = 0.9;

export function getBlindReelHitRate(layers) {
  return BLIND_REEL_HIT_FACTOR ** Math.max(0, Math.floor(Number(layers) || 0));
}

export function calculateRodDurabilityControl(baseControl, currentDurability, maxDurability) {
  const maximum = Math.max(0, Number(maxDurability) || 0);
  if (maximum <= 0) return 0;
  const ratio = Math.max(0, Math.min(1, (Number(currentDurability) || 0) / maximum));
  return Math.max(0, Number(baseControl) || 0) * ratio;
}

export function calculateRodPercentDamage(maxDurability, ratio) {
  return Math.ceil(Math.max(0, Number(maxDurability) || 0) * Math.max(0, Number(ratio) || 0));
}
export const NIGHTMARE_EFFECT_TYPES = Object.freeze([
  "vulnerability",
  "rod_damage",
  "rod_damage_percent",
  "steal_coins_flat",
  "steal_coins_percent",
  "curse",
  "nightmare_weight_multiplier",
  "steal_bait",
  "blindness",
  "ghost_debt",
  "deep_pressure",
  "devour_inventory",
]);
export const LOCAL_NIGHTMARE_EFFECT_BY_LOCATION = Object.freeze({
  pond: "nightmare_weight_multiplier",
  river: "steal_bait",
  lake: "blindness",
  coast: "ghost_debt",
  abyss: "deep_pressure",
  mystic: "devour_inventory",
});

// 异色个体：捕获时低概率触发的外观变体，金币与经验按倍率放大。
// 宝藏本体是宝箱（=钱）、噩梦是惩罚事件，二者不参与异色；鱼雷同理。
export const SHINY_CHANCE = 0.01;
export const SHINY_PRICE_MULTIPLIER = 4;
export const SHINY_EXP_MULTIPLIER = 4;
// 异色个体搏斗难度提升，会触及更多“拉不动/溜鱼”判定，也更难完美收竿
export const SHINY_DIFFICULTY_MULTIPLIER = 1.25;
const SHINY_EXCLUDED_RARITIES = new Set(["宝藏", "噩梦"]);
const KOI_WISH_RARITIES = new Set(["垃圾", "普通", "精品", "稀有", "史诗", "传说"]);
// 锦鲤许愿签与星愿瓶各自独立判定：抛竿时都会被消耗，但各只有一半概率应验，可以同时挂着。
export const WISH_TRIGGER_CHANCE = 0.5;

export function rollWishTrigger(random = Math.random) {
  return Math.max(0, Math.min(0.999999999999, Number(random()) || 0)) < WISH_TRIGGER_CHANCE;
}

export function isShinyEligible(fish) {
  if (!fish || fish.isTorpedo) return false;
  if (!RARITY_CONFIG[fish.rarity]) return false;
  return !SHINY_EXCLUDED_RARITIES.has(fish.rarity);
}

export function rollShiny(fish, random = Math.random) {
  if (!isShinyEligible(fish)) return false;
  return Math.max(0, Math.min(0.999999999999, Number(random()) || 0)) < SHINY_CHANCE;
}

// 锦鲤许愿签应验（hasKoiWish 传本竿是否应验）时只对垃圾至传说的非首领鱼生效。
// 宝藏、噩梦、鱼雷和首领仍按原本规则判定，不会被许愿签强制为异色。
export function resolveKoiWishShiny(fish, hasKoiWish = false, random = Math.random) {
  const koiWishConsumed = Boolean(hasKoiWish);
  const koiWishApplied = koiWishConsumed &&
    !isBossFish(fish) &&
    !fish?.isTorpedo &&
    KOI_WISH_RARITIES.has(fish?.rarity);
  return {
    isShiny: koiWishApplied || rollShiny(fish, random),
    koiWishConsumed,
    koiWishApplied,
  };
}

export function getFishingLocationConfig(locationId) {
  return FISHING_LOCATIONS[locationId] || null;
}

function readEnvironmentNumber(config, key, fallback) {
  const value = Number(config?.[key]);
  return Number.isFinite(value) ? value : fallback;
}

// 天气是全钓点共用的可观察变量；locationId 仅随结果返回，用于鱼种池与界面展示。
// 所有返回值都在这里归一，避免个人天气或自定义配置产生非法数值。
export function getFishingEnvironmentModifiers(
  locationId = DEFAULT_FISHING_LOCATION,
  weatherName = "多云",
) {
  const weather = WEATHER_CONFIG[weatherName] || WEATHER_CONFIG["多云"];
  return {
    locationId: FISHING_LOCATIONS[locationId] ? locationId : DEFAULT_FISHING_LOCATION,
    weatherName: WEATHER_CONFIG[weatherName] ? weatherName : "多云",
    difficultyMultiplier: Math.max(0.1, readEnvironmentNumber(weather, "difficultyMultiplier", 1)),
    priceMultiplier: Math.max(0.1, readEnvironmentNumber(weather, "priceMultiplier", 1)),
    expMultiplier: Math.max(0.1, readEnvironmentNumber(weather, "expMultiplier", 1)),
    weightMultiplier: Math.max(0.1, readEnvironmentNumber(weather, "weightMultiplier", 1)),
  };
}

export function calculateEffectiveFishWeight(actualWeight, multiplier = 1) {
  const weight = Math.max(0, Number(actualWeight) || 0);
  const numericMultiplier = Number(multiplier);
  const safeMultiplier = Number.isFinite(numericMultiplier)
    ? Math.max(0, numericMultiplier)
    : 1;
  return Math.round(weight * safeMultiplier * 100) / 100;
}

export function isBossFish(fish) {
  return fish?.is_boss === true;
}

// 首领战限时可按 Boss 单独配置（fight_timeout_seconds），未配置时用全局默认。
export function getBossFightTimeoutMs(fish) {
  const seconds = Number(fish?.fight_timeout_seconds);
  return Number.isFinite(seconds) && seconds >= 30
    ? Math.floor(seconds * 1000)
    : BOSS_FIGHT_TIMEOUT_MS;
}

// 挑战档位写在首领的会话副本上；原始 fish.json 数据没有这个字段，按 1 倍处理。
export function getBossAttackEffectMultiplier(boss) {
  const value = Number(boss?.attack_effect_multiplier);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

// 首领挑战档位。普通就是原来的首领，数值不变；往上每档多一条规则。
// 困难度加成会被熟练度抵消，所以都按熟练度封顶（+50 控制力）、秘银线、每秒操作一次标定，
// 每档对应一个装备阶段：困难看满耐久传说之竿（约 72%，熟练度 80 只剩约 25%），
// 极难看星穹御灵竿（约 48%；传说之竿约 6%，耐久太少，反击一路削控制力）。
// 奖励让对应阶段的玩家每个首领鱼饵的期望收益不低于普通（已扣张力断线丢秘银线），没到阶段的人打高档会亏。
// 详见 docs/fishing-boss-durability-balance.md「挑战档位」，复算用 scripts/fishing-boss-balance.mjs --tiers。
export const BOSS_CHALLENGE_TIERS = Object.freeze([
  Object.freeze({
    id: "normal", name: "普通", level: 0,
    difficultyBonus: 0, attackEffectMultiplier: 1, rewardMultiplier: 1, rewardChestCount: 1,
  }),
  Object.freeze({
    id: "hard", name: "困难", level: 1,
    difficultyBonus: 50, attackEffectMultiplier: 1, rewardMultiplier: 1.5, rewardChestCount: 2,
  }),
  Object.freeze({
    id: "extreme", name: "极难", level: 2,
    difficultyBonus: 60, attackEffectMultiplier: 2, rewardMultiplier: 3, rewardChestCount: 6,
  }),
]);
export const DEFAULT_BOSS_CHALLENGE_TIER = BOSS_CHALLENGE_TIERS[0];

// 接受档位名或 id；空串是普通，认不出返回 null。
export function getBossChallengeTier(value) {
  const key = String(value ?? "").trim();
  if (!key) return DEFAULT_BOSS_CHALLENGE_TIER;
  return BOSS_CHALLENGE_TIERS.find((tier) => tier.name === key || tier.id === key) || null;
}

export function getBossChallengeTierByLevel(level) {
  return BOSS_CHALLENGE_TIERS.find((tier) => tier.level === Number(level)) || null;
}

export function describeBossChallengeTierRules(tier) {
  const rules = [];
  if (tier?.difficultyBonus > 0) rules.push(`困难度 +${tier.difficultyBonus}`);
  if (tier?.attackEffectMultiplier > 1) rules.push(`反击效果 ×${tier.attackEffectMultiplier}`);
  return rules.join("，");
}

export function describeBossChallengeTierRewards(tier) {
  const parts = [];
  if (tier?.rewardMultiplier > 1) parts.push(`金币与经验 ×${tier.rewardMultiplier}`);
  parts.push(`当地宝箱 ×${tier?.rewardChestCount || 1}`);
  return parts.join("，");
}

// 返回首领的会话副本；异色的 1.25 倍困难度在档位之后再乘。
export function applyBossChallengeTier(boss, tier = DEFAULT_BOSS_CHALLENGE_TIER) {
  const safeTier = tier || DEFAULT_BOSS_CHALLENGE_TIER;
  return {
    ...boss,
    difficulty: Math.max(0, Number(boss?.difficulty) || 0) + safeTier.difficultyBonus,
    attack_effect_multiplier: safeTier.attackEffectMultiplier,
    challenge_tier: safeTier.id,
  };
}

export function getBossChallengeTierOfFish(fish) {
  return getBossChallengeTier(fish?.challenge_tier) || DEFAULT_BOSS_CHALLENGE_TIER;
}

export function selectBossFromData(
  fishData,
  { location = DEFAULT_FISHING_LOCATION, random = Math.random } = {},
) {
  const candidates = Array.isArray(fishData)
    ? fishData.filter((fish) => (
      isBossFish(fish) &&
      Array.isArray(fish.locations) &&
      fish.locations.includes(location)
    ))
    : [];
  if (candidates.length === 0) {
    throw new Error(`当前钓点没有可挑战的首领`);
  }

  const selected = candidates[0];
  const [minWeight, maxWeight] = selected.weight;
  const weightRoll = Math.max(0, Math.min(1, Number(random()) || 0));
  const actualWeight = Math.round(
    (minWeight + (maxWeight - minWeight) * weightRoll) * 100,
  ) / 100;
  return {
    ...selected,
    actualWeight,
    effectiveWeight: actualWeight,
    isBoss: true,
  };
}

export function rollBossPlayerDamage(effectiveControl, random = Math.random) {
  const control = Math.max(0, Number(effectiveControl) || 0);
  const roll = Math.max(0, Math.min(0.999999999999, Number(random()) || 0));
  return Math.max(6, Math.floor(control / BOSS_PLAYER_CONTROL_DAMAGE_DIVISOR) + 5 + Math.floor(roll * 5));
}

export function getBossAttackCooldownRemaining(
  lastAttackAt,
  now = Date.now(),
  cooldownMs = BOSS_PLAYER_ATTACK_COOLDOWN_MS,
) {
  const last = Math.max(0, Number(lastAttackAt) || 0);
  const current = Math.max(0, Number(now) || 0);
  const cooldown = Math.max(0, Number(cooldownMs) || 0);
  if (last <= 0) return 0;
  return Math.max(0, Math.ceil(cooldown - (current - last)));
}

// 按命中前的距离、张力、当前反击次数和余额结算；不改变玩家「攻」的伤害。
export function resolveBossAttack(boss, random = Math.random, context = {}) {
  const attack = Math.max(1, Math.floor(Number(boss?.attack) || 1));
  const mechanic = boss?.boss_mechanic || {};
  const result = resolveBaseBossAttack(mechanic, attack, random, context);
  // 挑战档位放大反击的全部效果（竿损、拉远、张力、偷钱、回血），偷钱仍不超过余额。
  const factor = getBossAttackEffectMultiplier(boss);
  if (factor === 1) return result;
  const scale = (value) => (value > 0 ? Math.max(1, Math.round(value * factor)) : 0);
  const balance = Number(context?.coinBalance);
  const scaledSteal = scale(result.coinSteal);
  return {
    ...result,
    rodDamage: scale(result.rodDamage),
    distanceGain: scale(result.distanceGain),
    tensionGain: scale(result.tensionGain),
    heal: scale(result.heal),
    coinSteal: Number.isFinite(balance) ? Math.min(Math.max(0, Math.floor(balance)), scaledSteal) : scaledSteal,
  };
}

function resolveBaseBossAttack(mechanic, attack, random, context) {
  // 鱼竿损伤会降低控制力和玩家伤害；鱼线只判承重和既有断线事件。
  const baseRodDamage = Math.max(1, Math.ceil(attack / 4));
  const result = {
    rodDamage: baseRodDamage,
    distanceGain: Math.max(1, Math.floor(attack / 4)),
    coinSteal: 0,
    stealFallback: false,
    tensionGain: 0,
    heal: 0,
  };

  switch (mechanic.type) {
    case "distance_damage": {
      const distance = Math.max(0, Math.min(100, Number(context.distance) || 0));
      const multiplier = distance > mechanic.far_distance
        ? mechanic.far_multiplier
        : distance > mechanic.near_distance ? mechanic.mid_multiplier : 1;
      result.rodDamage = Math.ceil(baseRodDamage * multiplier);
      break;
    }
    case "steal_coins": {
      const balance = Number(context?.coinBalance);
      const brokeRodDamage = Number.isSafeInteger(mechanic.broke_rod_damage)
        ? Math.max(1, mechanic.broke_rod_damage)
        : BOSS_STEAL_BROKE_ROD_DAMAGE;
      if (Number.isFinite(balance) && balance <= 0) {
        // 身无分文：偷不到东西就砸鱼竿，逼着玩家兜里揣够钱再来。
        result.rodDamage = brokeRodDamage;
        result.stealFallback = true;
        break;
      }
      const max = Number.isSafeInteger(mechanic.max)
        ? Math.max(0, mechanic.max)
        : BOSS_COIN_STEAL_MAX;
      const min = Number.isSafeInteger(mechanic.min) ? Math.max(0, mechanic.min) : 0;
      if (Number.isFinite(balance) && balance <= max) {
        // 余额不够一次偷取上限时直接掏空，下一击就会转为砸鱼竿。
        result.coinSteal = Math.floor(balance);
        break;
      }
      const roll = Math.max(0, Math.min(0.999999999999, Number(random()) || 0));
      result.coinSteal = min + Math.floor(roll * (Math.max(min, max) - min + 1));
      break;
    }
    case "tension_surge":
      result.tensionGain = Math.max(1, Math.floor(Number(mechanic.amount) || 1));
      break;
    case "tension_rod_damage": {
      const tension = Math.max(0, Math.min(100, Number(context?.tension) || 0));
      result.rodDamage = tension >= mechanic.high_tension
        ? mechanic.high_damage
        : tension >= mechanic.mid_tension ? mechanic.mid_damage : mechanic.low_damage;
      break;
    }
    case "rod_crush": {
      const round = Math.max(1, Math.floor(Number(context?.attackRound) || 1));
      const initial = mechanic.initial_damage ?? BOSS_ROD_CRUSH_INITIAL_DAMAGE;
      const step = mechanic.damage_step ?? BOSS_ROD_CRUSH_DAMAGE_STEP;
      const maximum = mechanic.max_damage ?? BOSS_ROD_CRUSH_MAX_DAMAGE;
      result.rodDamage = Math.min(maximum, initial + (round - 1) * step);
      break;
    }
    case "regenerate":
      result.heal = Math.max(1, Math.floor(Number(mechanic.amount) || 1));
      break;
    default:
      break;
  }
  return result;
}

export function normalizeFishingLocation(locationId) {
  return FISHING_LOCATIONS[locationId] ? locationId : DEFAULT_FISHING_LOCATION;
}

const WEATHER_ROTATION_MS = 60 * 60 * 1000;
const WEATHER_BY_HOUR = new Map();

// 每个小时首次读取时随机生成并缓存；状态页读取下一时段时也会提前锁定该小时的天气。
export function getWeatherByTime(timestamp = Date.now()) {
  const hourIndex = Math.floor((Number(timestamp) || 0) / WEATHER_ROTATION_MS);
  if (!WEATHER_BY_HOUR.has(hourIndex)) {
    const pool = Object.keys(WEATHER_CONFIG);
    const weights = pool.map((name) => WEATHER_CONFIG[name].weight);
    WEATHER_BY_HOUR.set(hourIndex, selectRarityByWeight(pool, weights));
    if (WEATHER_BY_HOUR.size > 4) {
      const oldestHour = Math.min(...WEATHER_BY_HOUR.keys());
      WEATHER_BY_HOUR.delete(oldestHour);
    }
  }
  const name = WEATHER_BY_HOUR.get(hourIndex);
  return { name, emoji: WEATHER_CONFIG[name].emoji };
}

export function getNextWeatherByTime(timestamp = Date.now()) {
  const numericTimestamp = Number(timestamp);
  const safeTimestamp = Number.isFinite(numericTimestamp) ? numericTimestamp : Date.now();
  const nextHourIndex = Math.floor(safeTimestamp / WEATHER_ROTATION_MS) + 1;
  return getWeatherByTime(nextHourIndex * WEATHER_ROTATION_MS);
}

const REGULAR_RARITIES = Object.freeze(["垃圾", "普通", "精品", "稀有", "史诗", "传说"]);
const ALL_RARITIES = Object.freeze([...REGULAR_RARITIES, "宝藏", "噩梦"]);
const CURRENT_RARITY_WEIGHT = 50;
const UPGRADE_RARITY_WEIGHT = 12.5;
const SPECIAL_RARITY_WEIGHT = 5;

// tierCount 个稀有度按从低到高的 1:2:4... 分配：越接近当前档，权重越高。
// 从当前档向下看即为 2:1:0.5...，用公式生成以避免手填小数破坏比例。
function distributeDescendingTierWeights(totalWeight, tierCount) {
  if (tierCount <= 0) return [];
  const ratioTotal = 2 ** tierCount - 1;
  return Array.from(
    { length: tierCount },
    (_, index) => totalWeight * (2 ** index) / ratioTotal,
  );
}

function createStandardBaitWeights(currentTierIndex) {
  const hasUpgradeTier = currentTierIndex < REGULAR_RARITIES.length - 1;
  const reservedWeight = (
    CURRENT_RARITY_WEIGHT +
    (hasUpgradeTier ? UPGRADE_RARITY_WEIGHT : 0) +
    SPECIAL_RARITY_WEIGHT * 2
  );
  const lowerTierWeights = distributeDescendingTierWeights(
    100 - reservedWeight,
    currentTierIndex,
  );
  const regularPoolEnd = currentTierIndex + (hasUpgradeTier ? 2 : 1);

  return [
    [...REGULAR_RARITIES.slice(0, regularPoolEnd), "宝藏", "噩梦"],
    [
      ...lowerTierWeights,
      CURRENT_RARITY_WEIGHT,
      ...(hasUpgradeTier ? [UPGRADE_RARITY_WEIGHT] : []),
      SPECIAL_RARITY_WEIGHT,
      SPECIAL_RARITY_WEIGHT,
    ],
  ];
}

// 普通鱼饵：当前档 50、越一级 12.5、宝藏/噩梦各 5；余量向低档逐级减半。
// 神之诱饵的当前档已是传说，没有常规越级档，因此余下 40 全部分配给史诗及以下。
// 寻宝鱼饵：宝藏 50、噩梦 5，其余 45 从传说向下按 2:1:0.5... 分配。
const QUALITY_WEIGHTS = Object.freeze({
  1: createStandardBaitWeights(1),
  2: createStandardBaitWeights(2),
  3: createStandardBaitWeights(3),
  4: createStandardBaitWeights(4),
  5: createStandardBaitWeights(5),
  6: [
    ALL_RARITIES,
    [
      ...distributeDescendingTierWeights(45, REGULAR_RARITIES.length),
      50,
      5,
    ],
  ],
});

const FISHING_LEVEL_EXP_BASE = 24;
export const PERFECT_CATCH_WINDOW_MS = 5000;
export const PERFECT_EXP_MULTIPLIER = 2;
// 亡者船票：放款额＝初始债务，后续每竿先抵债再计息，欠款达到阈值则勾销并叠一层抽成印记。
export const GHOST_DEBT_PRINCIPAL = 400;
export const GHOST_DEBT_INTEREST_RATE = 1.25;
export const GHOST_DEBT_MARK_THRESHOLD = 800;
export const GHOST_DEBT_MARK_MULTIPLIER = 0.9;
export const FISHING_COOLDOWN_SECONDS = 5 * 60;
export const FISHING_TIME_SAND_COOLDOWN_SECONDS = FISHING_COOLDOWN_SECONDS / 2;
export const FISHING_BENEFIT_DURATION_SECONDS = 35 * 60;
// 雾灯：不产钱，把渔获转成箱子和安全感。宝藏翻倍、噩梦减半、垃圾清零，
// 三项都在权重结算的最后一层生效（见 getRarityPoolByBaitQuality）。
// 噩梦取 ×0.5 而不是归零，是为了让怪物诱饵的 ×3 仍要付出代价：
// 神之诱饵档单开雾灯噩梦 5%→2.47%，叠怪物诱饵则 36.7%→21.8%，剩下的是真风险。
export const FOG_LAMP_WEIGHT_MULTIPLIERS = Object.freeze({ "宝藏": 2, "噩梦": 0.5 });
export const FOG_LAMP_ZERO_RARITIES = Object.freeze(["垃圾"]);
export const FISHING_BITE_WAIT_MAX_SECONDS = 120;
export const FISHING_BITE_WAIT_REDUCTION_PER_LEVEL_SECONDS = 3;
export const FISHING_STAMINA_BASE = 10;
export const FISHING_STAMINA_PER_LEVEL = 1;
// 保留旧导出名作为 1 级/新玩家的初始体力上限。
export const FISHING_STAMINA_MAX = FISHING_STAMINA_BASE;
export const FISHING_STAMINA_COST = 1;
export const FISHING_STAMINA_RECOVERY_MS = 30 * 60 * 1000;
export const FORCE_PULL_DIFFICULTY_RANGE = 50;
export const NORMAL_TUG_SUCCESS_MULTIPLIER = 2;
// 每场普通溜鱼额外抽取半个强拉判定区间的爆发压力。
// 精准操作可处理“差值 + 压力 < 50”的场次，因此理论成功率恰好是强拉的 2 倍并封顶 100%。
export const NORMAL_TUG_PRESSURE_RANGE = (
  FORCE_PULL_DIFFICULTY_RANGE / NORMAL_TUG_SUCCESS_MULTIPLIER
);
export const TORPEDO_HOOK_WEIGHT_PER_ITEM = 5;
export const TORPEDO_ROD_DAMAGE = 20;
// 被别人钓中的加成高于自己引爆：踩雷是运气，引爆者却能自己挑时机，
// 能挑时机的那一档就该弱一些。
export const TORPEDO_PRICE_BOOST_MULTIPLIER = 1.5;
export const TORPEDO_DETONATE_PRICE_MULTIPLIER = 1.25;
// 投放满 12 小时才能手动引爆；在此之前它仍是会被别人钓中的陷阱。
export const TORPEDO_ARM_DURATION_MS = 12 * 60 * 60 * 1000;

export function getFishingBiteWaitMaxMs(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return Math.max(
    0,
    FISHING_BITE_WAIT_MAX_SECONDS - (
      (safeLevel - 1) * FISHING_BITE_WAIT_REDUCTION_PER_LEVEL_SECONDS
    ),
  ) * 1000;
}

export function rollFishingBiteWaitMs(level, random = Math.random) {
  const maxWaitMs = getFishingBiteWaitMaxMs(level);
  if (maxWaitMs === 0) return 0;
  const roll = Math.max(0, Math.min(1, Number(random()) || 0));
  return Math.min(maxWaitMs, Math.floor(roll * (maxWaitMs + 1)));
}

export function getFishingStaminaMax(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return FISHING_STAMINA_BASE + (safeLevel - 1) * FISHING_STAMINA_PER_LEVEL;
}

export function getFishingStaminaCost() {
  return FISHING_STAMINA_COST;
}

export function ghostMarkMultiplierFromLayers(layers) {
  return GHOST_DEBT_MARK_MULTIPLIER ** Math.max(0, Math.floor(Number(layers) || 0));
}

// 放贷当竿不计息、不清算；后续每竿先还款，再将未清部分滚一次利息。
// 欠款达到阈值才勾销并叠加印记，与竿数无关。非抛竿收入只抵债，不计息。
export function calculateGhostDebtPayment(earnings, debt, {
  ghostMarkLayers = 0,
  accrueInterest = false,
  deferWriteOff = false,
} = {}) {
  const grossEarnings = Math.max(0, Math.floor(Number(earnings) || 0));
  const safeDebt = Math.max(0, Math.floor(Number(debt) || 0));
  const markLayersBefore = Math.max(0, Math.floor(Number(ghostMarkLayers) || 0));
  // 印记先抽成，债务再从抽成后的收益里全额扣除。
  const earningsAfterMark = Math.floor(grossEarnings * ghostMarkMultiplierFromLayers(markLayersBefore));
  const debtPaid = Math.min(earningsAfterMark, safeDebt);
  const debtAfterPayment = safeDebt - debtPaid;
  let remainingDebt = debtAfterPayment;
  let interestAdded = 0;
  if (accrueInterest && debtAfterPayment > 0) {
    remainingDebt = Math.ceil(debtAfterPayment * GHOST_DEBT_INTEREST_RATE);
    interestAdded = remainingDebt - debtAfterPayment;
  }
  const writtenOff = !deferWriteOff && remainingDebt >= GHOST_DEBT_MARK_THRESHOLD;
  if (writtenOff) remainingDebt = 0;
  return {
    grossEarnings,
    markDeducted: grossEarnings - earningsAfterMark,
    earningsAfterMark,
    earnings: earningsAfterMark - debtPaid,
    debtPaid,
    debtAfterPayment,
    interestAdded,
    remainingDebt,
    writtenOff,
    ghostMarkLayers: markLayersBefore + Number(writtenOff),
    ghostMarkMultiplier: ghostMarkMultiplierFromLayers(markLayersBefore + Number(writtenOff)),
  };
}

export const FISH_FIGHT_STATE = Object.freeze({
  calm: "calm",
  struggling: "struggling",
  tired: "tired",
});

export const FISH_FIGHT_STATE_CONFIG = Object.freeze({
  [FISH_FIGHT_STATE.calm]: Object.freeze({
    name: "平静",
    pullDistanceMultiplier: 1,
    pullTensionMultiplier: 1,
    loosenDistanceMultiplier: 1,
    loosenTensionMultiplier: 1,
  }),
  [FISH_FIGHT_STATE.struggling]: Object.freeze({
    name: "挣扎",
    pullDistanceMultiplier: 0.7,
    pullTensionMultiplier: 1.5,
    loosenDistanceMultiplier: 1.25,
    loosenTensionMultiplier: 1.4,
  }),
  [FISH_FIGHT_STATE.tired]: Object.freeze({
    name: "疲惫",
    pullDistanceMultiplier: 1.4,
    pullTensionMultiplier: 0.65,
    loosenDistanceMultiplier: 0.75,
    loosenTensionMultiplier: 0.7,
  }),
});

export const FISH_FIGHT_STATE_CHANGE_MIN_MS = 8000;
export const FISH_FIGHT_STATE_CHANGE_MAX_MS = 12000;

export function calculateFishingStamina(
  currentStamina,
  updatedAt,
  now = Date.now(),
  maxStamina = FISHING_STAMINA_MAX,
) {
  const numericNow = Number(now);
  const safeNow = Number.isFinite(numericNow) && numericNow >= 0
    ? Math.floor(numericNow)
    : Date.now();
  const numericMax = Number(maxStamina);
  const safeMax = Number.isFinite(numericMax) && numericMax >= 0
    ? Math.floor(numericMax)
    : FISHING_STAMINA_MAX;
  const numericStamina = Number(currentStamina);
  const safeCurrent = Number.isFinite(numericStamina)
    ? Math.max(0, Math.min(safeMax, Math.floor(numericStamina)))
    : safeMax;
  const numericUpdatedAt = Number(updatedAt);

  if (!Number.isFinite(numericUpdatedAt) || numericUpdatedAt <= 0 || numericUpdatedAt > safeNow) {
    return {
      stamina: safeCurrent,
      updatedAt: safeNow,
      recovered: 0,
      nextRecoveryMs: safeCurrent < safeMax ? FISHING_STAMINA_RECOVERY_MS : 0,
    };
  }

  if (safeCurrent >= safeMax) {
    return {
      stamina: safeMax,
      updatedAt: safeNow,
      recovered: 0,
      nextRecoveryMs: 0,
    };
  }

  const elapsed = Math.max(0, safeNow - Math.floor(numericUpdatedAt));
  const recoverable = Math.floor(elapsed / FISHING_STAMINA_RECOVERY_MS);
  const stamina = Math.min(safeMax, safeCurrent + recoverable);
  const recovered = stamina - safeCurrent;

  if (stamina >= safeMax) {
    return {
      stamina,
      updatedAt: safeNow,
      recovered,
      nextRecoveryMs: 0,
    };
  }

  const nextUpdatedAt = Math.floor(numericUpdatedAt) + recoverable * FISHING_STAMINA_RECOVERY_MS;
  return {
    stamina,
    updatedAt: nextUpdatedAt,
    recovered,
    nextRecoveryMs: Math.max(0, nextUpdatedAt + FISHING_STAMINA_RECOVERY_MS - safeNow),
  };
}

export function getFishFightStateConfig(stateId) {
  return FISH_FIGHT_STATE_CONFIG[stateId] || FISH_FIGHT_STATE_CONFIG[FISH_FIGHT_STATE.calm];
}

// 状态轮换时排除当前状态，确保玩家确实能观察到变化。
export function selectNextFishFightState(currentState, random = Math.random) {
  const safeCurrentState = FISH_FIGHT_STATE_CONFIG[currentState]
    ? currentState
    : FISH_FIGHT_STATE.calm;
  const candidates = Object.values(FISH_FIGHT_STATE).filter((state) => state !== safeCurrentState);
  const roll = Math.max(0, Math.min(0.999999999999, Number(random()) || 0));
  return candidates[Math.floor(roll * candidates.length)];
}

export function getFishFightStateChangeDelay(random = Math.random) {
  const roll = Math.max(0, Math.min(1, Number(random()) || 0));
  return Math.round(
    FISH_FIGHT_STATE_CHANGE_MIN_MS +
    (FISH_FIGHT_STATE_CHANGE_MAX_MS - FISH_FIGHT_STATE_CHANGE_MIN_MS) * roll,
  );
}

function scaleFightEffect(value, multiplier) {
  const safeValue = Number(value);
  if (!Number.isFinite(safeValue) || safeValue === 0) return 0;
  const scaled = Math.round(safeValue * multiplier);
  if (scaled === 0) return safeValue > 0 ? 1 : -1;
  return scaled;
}

// distanceEffect 和 tensionEffect 均传入正向幅度：拉时分别代表收线、增张力，
// 溜时分别代表鱼逃远、卸张力。
export function applyFishFightStateModifiers({
  stateId = FISH_FIGHT_STATE.calm,
  action,
  distanceEffect,
  tensionEffect,
} = {}) {
  const config = getFishFightStateConfig(stateId);
  if (action === "pull") {
    return {
      distanceEffect: scaleFightEffect(distanceEffect, config.pullDistanceMultiplier),
      tensionEffect: scaleFightEffect(tensionEffect, config.pullTensionMultiplier),
    };
  }
  if (action === "loosen") {
    return {
      distanceEffect: scaleFightEffect(distanceEffect, config.loosenDistanceMultiplier),
      tensionEffect: scaleFightEffect(tensionEffect, config.loosenTensionMultiplier),
    };
  }
  throw new TypeError(`未知的溜鱼操作：${action}`);
}

// 熟练度每 2 点提供 1 点控制力，按熟练度 100 封顶，最多 +50。
// 这里只限制鱼竿控制力折算；熟练度继续累积，职业鱼线加成仍读取完整熟练度。
export const MASTERY_CONTROL_DIVISOR = 2;
export const MASTERY_CONTROL_CAP = 100;

export function getMasteryControlBonus(mastery) {
  const safeMastery = Math.max(0, Math.floor(Number(mastery) || 0));
  return Math.floor(Math.min(safeMastery, MASTERY_CONTROL_CAP) / MASTERY_CONTROL_DIVISOR);
}

export function calculateForcePullSuccessRate(fishDifficulty, effectiveControl) {
  const difficulty = Math.max(0, Number(fishDifficulty) || 0);
  const control = Math.max(0, Number(effectiveControl) || 0);
  if (difficulty <= control) return 1;
  return Math.max(
    0,
    1 - (difficulty - control) / FORCE_PULL_DIFFICULTY_RANGE,
  );
}

export function calculateNormalTugSuccessRate(fishDifficulty, effectiveControl) {
  return Math.min(
    1,
    calculateForcePullSuccessRate(fishDifficulty, effectiveControl) *
      NORMAL_TUG_SUCCESS_MULTIPLIER,
  );
}

export function rollNormalTugPressure(random = Math.random) {
  const roll = Math.max(
    0,
    Math.min(0.999999999999, Number(random()) || 0),
  );
  return roll * NORMAL_TUG_PRESSURE_RANGE;
}

// 普通渔获与首领共用本公式，只看“鱼困难度 - 当前控制力”。
// 拉距在有效差值达到 50 时归零，形成不可跨越的硬门槛。
export function calculateNormalTugActionEffects({
  fishDifficulty,
  effectiveControl,
  pressure = 0,
  stateId = FISH_FIGHT_STATE.calm,
  action,
} = {}) {
  const difficulty = Math.max(0, Number(fishDifficulty) || 0);
  const control = Math.max(0, Number(effectiveControl) || 0);
  const safePressure = Math.max(
    0,
    Math.min(NORMAL_TUG_PRESSURE_RANGE, Number(pressure) || 0),
  );
  const effectiveGap = Math.max(0, difficulty - control) + safePressure;
  const boundedGap = Math.min(FORCE_PULL_DIFFICULTY_RANGE, effectiveGap);

  if (action === "pull") {
    const remainingMargin = FORCE_PULL_DIFFICULTY_RANGE - effectiveGap;
    const distanceEffect = remainingMargin > 0
      ? 7 + Math.floor(remainingMargin / 8)
      : 0;
    const tensionEffect = 12 + Math.floor(boundedGap / 6);
    return applyFishFightStateModifiers({
      stateId,
      action,
      distanceEffect,
      tensionEffect,
    });
  }

  if (action === "loosen") {
    const distanceEffect = 3 + Math.floor(boundedGap / 25);
    const tensionEffect = 30 - Math.floor(boundedGap / 10);
    return applyFishFightStateModifiers({
      stateId,
      action,
      distanceEffect,
      tensionEffect,
    });
  }

  throw new TypeError(`未知的普通溜鱼操作：${action}`);
}

// 按稀有度取单次渔获基础经验，未知稀有度按最低档处理
export function getFishExpByRarity(rarity) {
  return RARITY_CONFIG[rarity]?.exp || 1;
}

// 单次渔获经验：以稀有度基础经验为中心，在 0.5~1.5 倍间波动，至少为 1
export function rollFishExp(rarity, random = Math.random) {
  const base = getFishExpByRarity(rarity);
  const roll = Math.max(0, Math.min(1, Number(random()) || 0));
  return Math.max(1, Math.round(base * (0.5 + roll)));
}

// 升到 level 级所需的累计经验（1 级为 0）
export function getFishingLevelExp(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return FISHING_LEVEL_EXP_BASE * (safeLevel - 1) ** 2;
}

// 由累计经验推导当前钓鱼等级
export function getFishingLevelByExp(exp) {
  const safeExp = Math.max(0, Number(exp) || 0);
  return Math.floor(Math.sqrt(safeExp / FISHING_LEVEL_EXP_BASE)) + 1;
}

// 骷髅诅咒停止逐竿累加后仍保留，展示实际层数；净化圣水可清除。
export function getNightmareCurseDisplay(actualLayers) {
  const safeActualLayers = Math.max(0, Math.floor(Number(actualLayers) || 0));
  return {
    actualLayers: safeActualLayers,
    displayedLayers: safeActualLayers,
    isPranked: false,
  };
}

// 花嫁状态沿用旧版累计倍率存储；对玩家展示时换算回每次遭遇增加的一层印记。
export function getBrideMarkLayers(multiplier) {
  const numericMultiplier = Number(multiplier);
  const safeMultiplier = Number.isFinite(numericMultiplier)
    ? Math.max(1, numericMultiplier)
    : 1;
  return safeMultiplier > 1 ? Math.max(1, Math.round(Math.log2(safeMultiplier))) : 0;
}

export function createProgressBar(current, max, length = 10, fillChar = "█", emptyChar = "░") {
  const safeMax = Number(max);
  const percentage = safeMax > 0
    ? Math.max(0, Math.min(100, (Number(current) / safeMax) * 100))
    : 0;
  const filled = Math.round((percentage / 100) * length);
  return fillChar.repeat(filled) + emptyChar.repeat(length - filled);
}

// 完美收竿同时要求及时操作，以及装备足以通过本次重量、难度判定；
// 好运护符等保底道具可以替代装备条件，但不能替代 5 秒操作窗口。
export function isPerfectCatch({
  reelDelayMs,
  fishWeight,
  fishDifficulty,
  lineCapacity,
  effectiveControl,
  hasAssist = false,
} = {}) {
  const delay = Number(reelDelayMs);
  if (!Number.isFinite(delay) || delay < 0 || delay > PERFECT_CATCH_WINDOW_MS) {
    return false;
  }

  const equipmentOverpowersFish = (
    Number(fishWeight) <= Number(lineCapacity) &&
    Number(fishDifficulty) <= Number(effectiveControl)
  );
  return equipmentOverpowersFish || Boolean(hasAssist);
}

export function getRarityPoolByBaitQuality(
  quality,
  {
    curseLayers = 0,
    treasureWeightMultiplier = 1,
    nightmareBonus = 0,
    nightmareWeightMultiplier = 1,
    finalWeightMultipliers = null,
    zeroWeightRarities = [],
  } = {},
) {
  const [configuredPool, configuredWeights] = QUALITY_WEIGHTS[quality] || QUALITY_WEIGHTS[1];
  const pool = [...configuredPool];
  const weights = [...configuredWeights];
  const treasureIndex = pool.indexOf("宝藏");
  const nightmareIndex = pool.indexOf("噩梦");

  if (treasureIndex >= 0) {
    const numericMultiplier = Number(treasureWeightMultiplier);
    const multiplier = Number.isFinite(numericMultiplier)
      ? Math.max(1, numericMultiplier)
      : 1;
    weights[treasureIndex] *= multiplier;
  }
  // 最终顺序：宝藏猎人倍率 → 骷髅诅咒逐层加噩梦（先加）→ 花嫁连乘（后乘）→ 怪物诱饵加权 → 雾灯等最终覆盖层。
  // 诅咒每层给噩梦权重 +1，且必须在花嫁倍率之前结算，实现「先加后乘」。
  if (nightmareIndex >= 0) {
    const safeCurseLayers = Math.max(0, Math.floor(Number(curseLayers) || 0));
    if (safeCurseLayers > 0) weights[nightmareIndex] += safeCurseLayers;
  }
  if (nightmareIndex >= 0) {
    const multiplier = Math.max(1, Number(nightmareWeightMultiplier) || 1);
    weights[nightmareIndex] *= multiplier;
  }
  if (nightmareIndex >= 0 && Number.isFinite(Number(nightmareBonus))) {
    weights[nightmareIndex] = Math.max(
      0.5,
      weights[nightmareIndex] + Number(nightmareBonus),
    );
  }
  // 雾灯等最终覆盖效果最后结算：环境、怪物诱饵、诅咒和花嫁都算完后再乘/清零。
  // 噩梦倍率必须留在这一层——放到怪物诱饵 +50 之前的话 (5×0.5)+50=52.5，
  // 雾灯只削得掉两个百分点，等于没开。
  if (finalWeightMultipliers) {
    for (const [rarity, rawMultiplier] of Object.entries(finalWeightMultipliers)) {
      const index = pool.indexOf(rarity);
      if (index < 0) continue;
      const multiplier = Number(rawMultiplier);
      if (!Number.isFinite(multiplier) || multiplier < 0) continue;
      weights[index] *= multiplier;
    }
  }
  for (const rarity of Array.isArray(zeroWeightRarities) ? zeroWeightRarities : []) {
    const index = pool.indexOf(rarity);
    if (index >= 0) weights[index] = 0;
  }
  return { pool, weights };
}

function selectRarityByWeight(pool, weights, random = Math.random) {
  if (!Array.isArray(pool) || !Array.isArray(weights) || pool.length !== weights.length || pool.length === 0) {
    throw new TypeError("稀有度池配置无效");
  }
  const totalWeight = weights.reduce((total, weight) => total + Math.max(0, Number(weight) || 0), 0);
  if (totalWeight <= 0) throw new TypeError("稀有度权重总和必须大于 0");
  let roll = Math.max(0, Math.min(0.999999999999, Number(random()) || 0)) * totalWeight;
  for (let index = 0; index < pool.length; index += 1) {
    roll -= Math.max(0, Number(weights[index]) || 0);
    if (roll <= 0) return pool[index];
  }
  return pool.at(-1);
}

function isFishActiveAtHour(fish, hour) {
  if (!Array.isArray(fish?.active_hours) || fish.active_hours.length === 0) return true;
  return fish.active_hours.some(([start, end]) => (
    start <= end ? hour >= start && hour < end : hour >= start || hour < end
  ));
}

function isFishActiveInWeather(fish, weatherName) {
  if (!weatherName || !Array.isArray(fish?.weather) || fish.weather.length === 0) return true;
  return fish.weather.includes(weatherName);
}

function isFishAtLocation(fish, locationId) {
  if (!locationId || !Array.isArray(fish?.locations) || fish.locations.length === 0) return true;
  return fish.locations.includes(locationId);
}

function selectFishCandidate(candidates, rarity, location, random) {
  let candidatePool = candidates;

  if (rarity === "噩梦") {
    const localNightmares = candidates.filter((fish) => (
      Array.isArray(fish?.locations) && fish.locations.includes(location)
    ));
    const otherNightmares = candidates.filter((fish) => (
      !Array.isArray(fish?.locations) || !fish.locations.includes(location)
    ));

    // 当地怪谈固定占 40%；其余 60% 在所有其他噩梦（含其他地点怪谈）之间均分。
    if (localNightmares.length > 0 && otherNightmares.length > 0) {
      const roll = Math.max(0, Math.min(0.999999999999, Number(random()) || 0));
      candidatePool = roll < LOCAL_NIGHTMARE_CHANCE ? localNightmares : otherNightmares;
    }
  }

  const index = Math.min(
    candidatePool.length - 1,
    Math.floor(Math.max(0, Number(random()) || 0) * candidatePool.length),
  );
  return candidatePool[index];
}

export function selectFishFromData(
  fishData,
  {
    baitQuality = 1,
    curseLayers = 0,
    treasureWeightMultiplier = 1,
    nightmareBonus = 0,
    nightmareWeightMultiplier = 1,
    finalWeightMultipliers = null,
    zeroWeightRarities = [],
    forceRarity = null,
    hour = new Date().getHours(),
    weather = getWeatherByTime().name,
    location = DEFAULT_FISHING_LOCATION,
    random = Math.random,
  } = {},
) {
  const { pool, weights } = getRarityPoolByBaitQuality(baitQuality, {
    curseLayers,
    treasureWeightMultiplier,
    nightmareBonus,
    nightmareWeightMultiplier,
    finalWeightMultipliers,
    zeroWeightRarities,
  });
  // 星愿瓶等道具可强制指定本次稀有度，跳过权重摇取
  const rarity = forceRarity && RARITY_CONFIG[forceRarity]
    ? forceRarity
    : selectRarityByWeight(pool, weights, random);
  let candidates = fishData.filter((fish) => (
    !isBossFish(fish) &&
    fish.rarity === rarity &&
    (rarity === "噩梦" || isFishAtLocation(fish, location)) &&
    isFishActiveAtHour(fish, hour) &&
    isFishActiveInWeather(fish, weather)
  ));
  if (candidates.length === 0) {
    // 天气把该稀有度过滤空时退回无天气池，保证钓鱼永远有产出；
    // 钓点约束不参与兜底，避免限定鱼漏到其他钓点
    candidates = fishData.filter((fish) => (
      !isBossFish(fish) &&
      fish.rarity === rarity &&
      (rarity === "噩梦" || isFishAtLocation(fish, location)) &&
      isFishActiveAtHour(fish, hour)
    ));
  }
  if (candidates.length === 0) {
    throw new Error(`当前时段没有可用的“${rarity}”渔获`);
  }
  const selected = selectFishCandidate(candidates, rarity, location, random);
  const [minWeight, maxWeight] = selected.weight;
  const weightRoll = Math.max(0, Math.min(1, Number(random()) || 0));
  const actualWeight = Math.round((minWeight + (maxWeight - minWeight) * weightRoll) * 100) / 100;
  return {
    ...selected,
    actualWeight,
    effectiveWeight: actualWeight,
    isTreasure: selected.rarity === "宝藏",
  };
}

function getFishWeightProgress(fish) {
  const weight = Number(fish?.actualWeight) || 0;
  const [minWeight, maxWeight] = fish?.weight || [weight, weight];
  if (maxWeight === minWeight) return 0.5;
  return Math.max(0, Math.min(1, (weight - minWeight) / (maxWeight - minWeight)));
}

export function calculateLegacyFishPrice(fish, globalMultiplier = 1) {
  const basePrice = Number(fish?.base_price) || 0;
  return Math.round(
    basePrice * (0.5 + getFishWeightProgress(fish)) * Math.max(0, Number(globalMultiplier) || 0),
  );
}

// 首领是打赢的，不是抽到的：重量浮动收窄到 ±25%，避免同一场胜利出现三倍价差，
// 也让最低价稳定高于传说 base 上限。
export function calculateBossFishPrice(fish) {
  const basePrice = Number(fish?.base_price) || 0;
  return Math.round(
    basePrice * (BOSS_PRICE_WEIGHT_FLOOR + getFishWeightProgress(fish) * BOSS_PRICE_WEIGHT_RANGE),
  );
}

// 首领的金币、经验和当地宝箱组成独立奖励包；只有异色和挑战档位放大它。
// 探囊鬼手偷的是战斗中的钱包余额，不参与这里的结算。
export function calculateBossCatchReward(fish) {
  if (!isBossFish(fish)) throw new TypeError("只能结算首领渔获奖励");
  const shiny = Boolean(fish.isShiny);
  const tier = getBossChallengeTierOfFish(fish);
  return {
    earnings: Math.round(
      calculateBossFishPrice(fish) * (shiny ? SHINY_PRICE_MULTIPLIER : 1) * tier.rewardMultiplier,
    ),
    expGain: Math.max(1, Math.floor(
      (Number(fish.boss_exp) || 1) * (shiny ? SHINY_EXP_MULTIPLIER : 1) * tier.rewardMultiplier,
    )),
    rewardItemId: String(fish.reward_chest_id || "").trim(),
    rewardItemCount: tier.rewardChestCount,
  };
}

export function validateLegacyFishData(fishData) {
  if (!Array.isArray(fishData) || fishData.length === 0) return ["鱼类数据为空"];
  const errors = [];
  const ids = new Set();
  for (const [index, fish] of fishData.entries()) {
    const label = fish?.id || `#${index}`;
    if (typeof fish?.id !== "string" || !fish.id.trim() || ids.has(fish.id)) {
      errors.push(`${label}: id 缺失或重复`);
    }
    ids.add(fish?.id);
    if (typeof fish?.name !== "string" || !fish.name.trim()) errors.push(`${label}: 名称缺失`);
    if (!RARITY_CONFIG[fish?.rarity]) errors.push(`${label}: 稀有度无效`);
    if (
      !Array.isArray(fish?.weight) ||
      fish.weight.length !== 2 ||
      fish.weight.some((value) => !Number.isFinite(value)) ||
      fish.weight[0] > fish.weight[1]
    ) {
      errors.push(`${label}: 重量区间无效`);
    }
    if (!Number.isFinite(fish?.base_price) || fish.base_price < 0) {
      errors.push(`${label}: 基础价格无效`);
    }
    if (!Number.isFinite(fish?.difficulty) || fish.difficulty < 0) {
      errors.push(`${label}: 难度无效`);
    }
    if (isBossFish(fish)) {
      const mechanic = fish.boss_mechanic;
      if ((RARITY_CONFIG[fish.rarity]?.level ?? -1) < RARITY_CONFIG["传说"].level) {
        errors.push(`${label}: 首领稀有度至少须为传说`);
      }
      if (Number.isFinite(fish.difficulty) && fish.difficulty !== BOSS_BASE_DIFFICULTY) {
        errors.push(`${label}: 首领基础困难度必须统一为 ${BOSS_BASE_DIFFICULTY}`);
      }
      if (!Number.isFinite(fish.hp) || fish.hp <= 0) {
        errors.push(`${label}: 首领生命值无效`);
      } else if (fish.hp < BOSS_MIN_HP) {
        errors.push(`${label}: 首领生命值低于传说级下限`);
      }
      if (!Number.isFinite(fish.attack) || fish.attack <= 0) {
        errors.push(`${label}: 首领攻击力无效`);
      } else if (fish.attack < BOSS_MIN_ATTACK) {
        errors.push(`${label}: 首领攻击力低于传说级下限`);
      }
      if (!Number.isSafeInteger(fish.boss_exp) || fish.boss_exp <= 0) {
        errors.push(`${label}: 首领固定经验无效`);
      }
      if (typeof fish.reward_chest_id !== "string" || !fish.reward_chest_id.trim()) {
        errors.push(`${label}: 首领当地宝箱奖励无效`);
      }
      if (
        fish.fight_timeout_seconds != null &&
        (!Number.isFinite(fish.fight_timeout_seconds) || fish.fight_timeout_seconds < 30)
      ) {
        errors.push(`${label}: 首领战限时无效（须为不小于 30 的秒数）`);
      }
      if (
        !mechanic ||
        typeof mechanic !== "object" ||
        Array.isArray(mechanic) ||
        !BOSS_MECHANIC_TYPES.includes(mechanic.type) ||
        typeof mechanic.name !== "string" ||
        !mechanic.name.trim() ||
        typeof mechanic.description !== "string" ||
        !mechanic.description.trim()
      ) {
        errors.push(`${label}: 首领机制缺失或类型无效`);
      } else if (
        ["tension_surge", "regenerate"].includes(mechanic.type) &&
        (!Number.isFinite(mechanic.amount) || mechanic.amount <= 0)
      ) {
        errors.push(`${label}: 首领机制数值无效`);
      } else if (
        mechanic.type === "steal_coins" && (
          !Number.isSafeInteger(mechanic.min) ||
          !Number.isSafeInteger(mechanic.max) ||
          mechanic.min < 0 ||
          mechanic.max < mechanic.min ||
          !Number.isSafeInteger(mechanic.broke_rod_damage) ||
          mechanic.broke_rod_damage <= 0
        )
      ) {
        errors.push(`${label}: 首领偷钱区间或砸竿伤害无效`);
      } else if (
        mechanic.type === "tension_rod_damage" && (
          !Number.isFinite(mechanic.mid_tension) || mechanic.mid_tension <= 0 ||
          !Number.isFinite(mechanic.high_tension) || mechanic.high_tension <= mechanic.mid_tension || mechanic.high_tension >= 100 ||
          !Number.isSafeInteger(mechanic.low_damage) || mechanic.low_damage <= 0 ||
          !Number.isSafeInteger(mechanic.mid_damage) || mechanic.mid_damage < mechanic.low_damage ||
          !Number.isSafeInteger(mechanic.high_damage) || mechanic.high_damage < mechanic.mid_damage
        )
      ) {
        errors.push(`${label}: 首领张力竿损配置无效`);
      } else if (
        mechanic.type === "rod_crush" && (
          !Number.isSafeInteger(mechanic.initial_damage) || mechanic.initial_damage <= 0 ||
          !Number.isSafeInteger(mechanic.damage_step) || mechanic.damage_step <= 0 ||
          !Number.isSafeInteger(mechanic.max_damage) || mechanic.max_damage < mechanic.initial_damage
        )
      ) {
        errors.push(`${label}: 首领递增鱼竿损伤配置无效`);
      } else if (
        mechanic.type === "distance_damage" && (
          !Number.isFinite(mechanic.near_distance) || mechanic.near_distance < 0 ||
          !Number.isFinite(mechanic.far_distance) || mechanic.far_distance <= mechanic.near_distance || mechanic.far_distance >= 100 ||
          !Number.isFinite(mechanic.mid_multiplier) || mechanic.mid_multiplier < 1 ||
          !Number.isFinite(mechanic.far_multiplier) || mechanic.far_multiplier < mechanic.mid_multiplier
        )
      ) {
        errors.push(`${label}: 首领距离增伤配置无效`);
      }
    } else if (
      fish?.hp != null ||
      fish?.attack != null ||
      fish?.boss_mechanic != null ||
      fish?.fight_timeout_seconds != null ||
      fish?.boss_exp != null ||
      fish?.reward_chest_id != null
    ) {
      errors.push(`${label}: 非首领渔获不能配置首领战斗数值`);
    }
    if (
      fish?.active_hours != null && (
        !Array.isArray(fish.active_hours) ||
        fish.active_hours.some((range) => (
          !Array.isArray(range) ||
          range.length !== 2 ||
          range.some((hour) => !Number.isFinite(hour) || hour < 0 || hour > 24)
        ))
      )
    ) {
      errors.push(`${label}: 活跃时段无效`);
    }
    if (
      fish?.weather != null && (
        !Array.isArray(fish.weather) ||
        fish.weather.length === 0 ||
        fish.weather.some((name) => !WEATHER_CONFIG[name])
      )
    ) {
      errors.push(`${label}: 天气限定无效`);
    }
    if (fish?.locations != null) {
      if (
        !Array.isArray(fish.locations) ||
        fish.locations.length < 1 ||
        fish.locations.length > 2 ||
        fish.locations.some((locationId) => !FISHING_LOCATIONS[locationId]) ||
        new Set(fish.locations).size !== fish.locations.length
      ) {
        errors.push(`${label}: 钓点限定无效（须为 1~2 个不重复的有效钓点）`);
      }
    }
    if (fish?.rarity === "噩梦") {
      const effect = fish?.nightmare_effect;
      if (
        !effect ||
        typeof effect !== "object" ||
        Array.isArray(effect) ||
        !NIGHTMARE_EFFECT_TYPES.includes(effect.type)
      ) {
        errors.push(`${label}: 噩梦机制缺失或类型无效`);
      } else if (effect.type === "rod_damage_percent" && (!Number.isFinite(effect.ratio) || effect.ratio <= 0 || effect.ratio > 1)) {
        errors.push(`${label}: 鱼竿比例损伤必须在 0 到 1 之间`);
      }
    } else if (fish?.nightmare_effect != null) {
      errors.push(`${label}: 非噩梦渔获不能配置噩梦机制`);
    }
  }

  // 结构错误会让后续全量覆盖校验产生大量衍生报错，先返回最直接的配置问题。
  if (errors.length > 0) return errors;

  for (const [locationId, locationConfig] of Object.entries(FISHING_LOCATIONS)) {
    const localNightmares = fishData.filter((fish) => (
      fish?.rarity === "噩梦" &&
      Array.isArray(fish.locations) &&
      fish.locations.includes(locationId)
    ));
    if (localNightmares.length !== 1 || localNightmares[0].locations.length !== 1) {
      errors.push(`${locationConfig.name}: 须配置且只配置一个单钓点专属噩梦`);
    } else if (localNightmares[0].nightmare_effect.type !== LOCAL_NIGHTMARE_EFFECT_BY_LOCATION[locationId]) {
      errors.push(`${locationConfig.name}: 专属噩梦机制配置错误`);
    }

    const localBosses = fishData.filter((fish) => (
      isBossFish(fish) &&
      Array.isArray(fish.locations) &&
      fish.locations.includes(locationId)
    ));
    if (localBosses.length !== 1 || localBosses[0].locations.length !== 1) {
      errors.push(`${locationConfig.name}: 须配置且只配置一个单钓点首领`);
    } else if (localBosses[0].reward_chest_id !== `chest_${locationId}`) {
      errors.push(`${locationConfig.name}: 首领须奖励当地宝箱 chest_${locationId}`);
    }
  }

  const configuredBosses = fishData.filter(isBossFish);
  if (
    configuredBosses.length === Object.keys(FISHING_LOCATIONS).length &&
    new Set(configuredBosses.map((fish) => fish.boss_mechanic.type)).size !== configuredBosses.length
  ) {
    errors.push("各钓点首领须配置互不重复的特殊机制");
  }

  // 时段筛空没有兜底，必须保证任意钓点 × 稀有度 × 小时都有候选鱼
  for (const locationId of Object.keys(FISHING_LOCATIONS)) {
    for (const rarity of Object.keys(RARITY_CONFIG)) {
      for (let hour = 0; hour < 24; hour += 1) {
        const available = fishData.some((fish) => (
          !isBossFish(fish) &&
          fish?.rarity === rarity &&
          isFishAtLocation(fish, locationId) &&
          isFishActiveAtHour(fish, hour)
        ));
        if (!available) {
          errors.push(`钓点覆盖缺口: ${FISHING_LOCATIONS[locationId].name} × ${rarity} × ${hour}时 无可用鱼`);
        }
      }
    }
  }
  return errors;
}
