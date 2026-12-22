import EconomyManager from "../lib/economy/EconomyManager.js";
import FishingManager from "../lib/economy/FishingManager.js";
import FishingImageGenerator from "../lib/economy/FishingImageGenerator.js";
import FishingUiImageGenerator from "../lib/economy/FishingUiImageGenerator.js";
import InventoryManager from "../lib/economy/InventoryManager.js";
import ShopManager from "../lib/economy/ShopManager.js";
import FortuneBagManager from "../lib/economy/FortuneBagManager.js";
import { readFortuneBagImage } from "../lib/economy/fortuneBagImage.js";
import { fortuneBagAsCatch, rollPondItemType, FORTUNE_BAG_MESSAGE_LIMIT } from "../lib/economy/fortuneBagRules.js";
import _ from "lodash";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { eventStorage } from "../../../src/core/plugin.js";
import { pluginresources } from "../lib/path.js";
import Setting from "../lib/setting.js";
import FishingSettlementService from "../lib/fishing/SettlementService.js";
import {
  ENCOUNTER_TIME_LIMIT_MS,
  applyEncounterReward,
  createEncounterAttempt,
  isEncounterAnswerMessage,
  rollFishingEncounter,
  submitEncounterAttempt,
} from "../lib/fishing/encounter.js";
import { createFishingEncounterImage, closeFishingEncounterBrowser } from "../lib/fishing/encounterImages.js";
import { FISHING_ENCOUNTER_GUIDE_FILE } from "../lib/fishing/encounterGuide.js";
import { createFishingLocationImage } from "../lib/fishing/locationCard.js";
import {
  FISHING_ACTION,
  FIGHT_ESCAPE_SETTLEMENT_OPTIONS,
  FishingSessionStore,
  FISHING_PHASE,
  parseCollectorAsk,
  parseFishingAction,
  resolveBlindReel,
  shouldRecordFishEncounter,
} from "../lib/fishing/session.js";
import {
  COLLECTOR_TIMEOUT_MS,
  canMeetCollector,
  createCollectorDeal,
  getCollectorPersonality,
  isCollectorPriceEnough,
  resolveCollectorCounter,
  rollCollectorEncounter,
} from "../lib/fishing/collector.js";
import {
  BOSS_ATTACK_INTERVAL_MS,
  BOSS_PLAYER_ATTACK_COOLDOWN_MS,
  BOSS_BAIT_ID,
  BOSS_CHALLENGE_TIERS,
  FORCE_PULL_DIFFICULTY_RANGE,
  FISH_FIGHT_STATE,
  FISHING_BENEFIT_DURATION_SECONDS,
  FISHING_COOLDOWN_SECONDS,
  FISHING_TIME_SAND_COOLDOWN_SECONDS,
  FISHING_LOCATIONS,
  FOG_LAMP_WEIGHT_MULTIPLIERS,
  FOG_LAMP_ZERO_RARITIES,
  GHOST_DEBT_INTEREST_RATE,
  GHOST_DEBT_PRINCIPAL,
  GHOST_DEBT_MARK_THRESHOLD,
  PERFECT_EXP_MULTIPLIER,
  RARITY_CONFIG,
  SHINY_DIFFICULTY_MULTIPLIER,
  SHINY_EXP_MULTIPLIER,
  SHINY_PRICE_MULTIPLIER,
  TORPEDO_ARM_DURATION_MS,
  TORPEDO_DETONATE_PRICE_MULTIPLIER,
  TORPEDO_PRICE_BOOST_MULTIPLIER,
  TORPEDO_ROD_DAMAGE,
  WEATHER_CONFIG,
  applyBossChallengeTier,
  calculateBossCatchReward,
  describeBossChallengeTierRewards,
  describeBossChallengeTierRules,
  getBossChallengeTier,
  getBossChallengeTierByLevel,
  getBossChallengeTierOfFish,
  rollShiny,
  calculateRodPercentDamage,
  calculateEffectiveFishWeight,
  calculateForcePullSuccessRate,
  calculateLegacyFishPrice,
  calculateNormalTugActionEffects,
  createProgressBar,
  getBrideMarkLayers,
  getBossAttackCooldownRemaining,
  getBossFightTimeoutMs,
  getFishFightStateChangeDelay,
  getFishFightStateConfig,
  getFishingLocationConfig,
  getFishingEnvironmentModifiers,
  getFishingLevelExp,
  getMasteryControlBonus,
  getNextWeatherByTime,
  getWeatherByTime,
  isBossFish,
  isPerfectCatch,
  resolveBossAttack,
  resolveKoiWishShiny,
  rollWishTrigger,
  rollFishExp,
  rollFishingBiteWaitMs,
  rollBossPlayerDamage,
  rollNormalTugPressure,
  selectNextFishFightState,
  selectBossFromData,
  selectFishFromData,
} from "../lib/fishing/rules.js";
import {
  getFishData,
  getFishIdSet,
  getLocationExclusiveFish,
} from "../lib/fishing/fishData.js";
import { getShinyFishImagePath } from "../lib/fishing/shinyImage.js";
import {
  acquireRedisLock,
  completeFishingAttempt,
  releaseRedisLock,
} from "../lib/economy/redisAtomic.js";
import { getShanghaiHour, secondsUntilNextShanghaiDay } from "../lib/economy/time.js";
import { dataCleanupGuards } from "../lib/GroupDataCleaner.js";

const fishingSessions = new FishingSessionStore();

const fishData = getFishData();

function applyRodDamage(fishingManager, userId, rodConfig, damage) {
  const result = fishingManager.damageRod(userId, rodConfig.id, damage);
  if (!result.applied) return { msg: "", isBroken: false };
  if (result.isBroken) {
    return {
      msg: `\n💥 鱼竿也断了！\n🎣 失去了【${rodConfig.name}】`,
      isBroken: true,
    };
  }
  const durabilityPercent = Math.round((result.currentDurability / result.maxDurability) * 100);
  return {
    msg: `\n⚠️ 鱼竿受到了 ${damage} 点损耗，当前耐久 ${durabilityPercent}%`,
    isBroken: false,
  };
}

const fishIdSet = getFishIdSet();

// 新收录时统计图鉴进度；只认仍存在于 fish.json 的鱼种，保证分母与图鉴一致
function getDexProgress(fishingManager, userId, settleResult) {
  if (!settleResult?.newlyRecorded || fishData.length === 0) return null;
  try {
    const collected = fishingManager
      .getUserCatchHistory(userId)
      .filter((row) => row.successCount > 0 && fishIdSet.has(row.fishId)).length;
    return { collected, total: fishData.length };
  } catch (err) {
    logger.warn(`[钓鱼] 统计图鉴进度失败: ${err.message}`);
    return null;
  }
}

// 收藏家拒绝还价时的台词，三档语气对应报价超出他心里价位的远近。
function formatCollectorReject(ask, hint) {
  if (hint === "想得美") return `「${ask}？想得美！」`;
  if (hint === "太贵了") return `「${ask}？太贵了。」`;
  return `「${ask}……就差一点，再让让。」`;
}

// 渔获消息统一尾部：完美收竿提示 + 经验数值 + 升级提示 + 图鉴新收录提示
function formatCatchTail(expGain, isPerfect, settleResult, dexProgress) {
  const perfectMsg = isPerfect ? `\n⚡ 完美收竿！经验×${PERFECT_EXP_MULTIPLIER}！` : "";
  const levelUp = settleResult?.levelUp;
  const levelUpMsg = levelUp ? `\n🎉 钓鱼等级提升至 Lv.${levelUp.to}` : "";
  const staminaResetMsg = Number.isFinite(levelUp?.staminaResetTo)
    ? `\n⚡ 升级后体力已回满：${levelUp.staminaResetTo}/${levelUp.staminaResetTo}`
    : "";
  const dexMsg = dexProgress
    ? `\n📖 图鉴新收录！(${dexProgress.collected}/${dexProgress.total})`
    : "";
  const shinyDexMsg = settleResult?.newlyShiny ? `\n🌈 图鉴异色标记点亮！` : "";
  return `${perfectMsg}\n✨ 经验：+${expGain}${levelUpMsg}${staminaResetMsg}${dexMsg}${shinyDexMsg}`;
}

function formatEncounterSuccess(encounterResult, { coins = true } = {}) {
  if (!encounterResult?.success) return "";
  const multiplier = Number(encounterResult.multiplier.toFixed(3));
  const rewards = coins
    ? `樱花币×${multiplier}，经验×${multiplier}`
    : `经验×${multiplier}`;
  return `🌊 水路遭遇成功！用时 ${(encounterResult.elapsedMs / 1000).toFixed(1)} 秒，${rewards}\n`;
}

// 异色个体逃走时的专属惋惜提示
function formatShinyEscape(fish) {
  return fish?.isShiny ? `\n🌈 那抹奇异的虹光一闪，消失在水底…` : "";
}

function formatFishFightState(stateId) {
  return getFishFightStateConfig(stateId).name;
}

function formatFishingStamina(status) {
  return `${status.current}/${status.max}`;
}

function formatFishingStaminaUnavailable(status) {
  return `⚡体力不足：${formatFishingStamina(status)}`;
}

function formatNightmareImmunityDetail(status) {
  if (!status?.active) return "";
  return `${Number((status.chance * 100).toFixed(2))}% 概率完整免疫 · 每次独立判定`;
}

// 高利贷结算播报：还款、利息，以及欠款达到阈值时新增的印记层数。
function formatGhostDebtSettlement(settleResult) {
  if (!settleResult) return "";
  const { debtPaid = 0, interestAdded = 0, writtenOff = false } = settleResult;
  if (debtPaid <= 0 && interestAdded <= 0 && !writtenOff) return "";
  const paidMsg = debtPaid > 0
    ? `👻 偿还 ${debtPaid} 樱花币高利贷，未还 ${settleResult.debtAfterPayment}\n`
    : "";
  if (writtenOff) {
    return paidMsg +
      `🚢 欠款已达 ${GHOST_DEBT_MARK_THRESHOLD}，未还清的借条被撕掉了！\n` +
      `🩸 亡者抽成印记 +1 层，当前 ${settleResult.ghostMarkLayers} 层，` +
      `此后垂钓所得 ×${Number(settleResult.ghostMarkMultiplier.toFixed(6))}\n`;
  }
  if (interestAdded > 0) {
    return paidMsg + `📈 利滚利 +${interestAdded}，现在欠 ${settleResult.remainingDebt} 樱花币\n`;
  }
  return paidMsg + "🎉 高利贷已经还清，亡者船票化作灰烬\n";
}

// 河神折现改按「本次所用鱼饵」的市价计算；首领鱼饵没有市价，按寻宝鱼饵同价折算。
const TREASURE_BAIT_ID = "bait_treasure";

function computeRiverBlessRefundValue(state, fishingManager) {
  const baitConfig = state?.baitConfig;
  const isBoss = Boolean(state?.isBossBait) ||
    baitConfig?.boss_bait === true ||
    baitConfig?.id === BOSS_BAIT_ID;
  const priceSource = isBoss
    ? fishingManager?.getBaitConfig(TREASURE_BAIT_ID)
    : baitConfig;
  return {
    value: Math.max(0, Math.floor(Number(priceSource?.price) || 0)),
    baitName: baitConfig?.name || "鱼饵",
    valuedAsTreasure: isBoss,
  };
}

function getEffectiveRodControl(fishingManager, userId, state, rodMastery = 0) {
  // 竿身控制力先按当前耐久百分比折算，再加熟练度；深压回响最后作用于实际控制力。
  // 熟练度每 2 点增加 1 点控制力，熟练度 100 时达到 +50 上限。
  const deepPressureMultiplier = Number(state.deepPressureMultiplier) || 1;
  const effectiveControl = fishingManager.getRodControl(userId, state.rodConfig.id) +
    getMasteryControlBonus(rodMastery);
  return effectiveControl * deepPressureMultiplier;
}

function formatBossCombatStatus(state, fishingManager, userId) {
  const hpBar = createProgressBar(state.bossHp, state.bossMaxHp, 10);
  const distanceBar = createProgressBar(state.distance, 100, 10);
  const tensionBar = createProgressBar(state.tension, 100, 10);
  const rod = fishingManager.getRodDurabilityInfo(userId, state.rodConfig.id);
  const rodBar = createProgressBar(rod.currentDurability, rod.maxDurability, 10);
  const coinStolen = Math.max(0, Number(state.bossCoinStolen) || 0);
  return [
    `🔱 生命\n${hpBar} ${state.bossHp}/${state.bossMaxHp}`,
    `📏 距离\n${distanceBar} ${Math.max(0, Math.round(state.distance))}/100`,
    `⚡ 张力\n${tensionBar} ${Math.max(0, Math.round(state.tension))}/100`,
    `🎣 鱼竿\n${rodBar} ${rod.currentDurability}/${rod.maxDurability}`,
    ...(coinStolen > 0 ? [`💸 已被偷走 ${coinStolen} 樱花币`] : []),
  ].join("\n");
}

async function selectRandomFish(
  baitQuality,
  fishingManager = null,
  userId = null,
  weatherName = null,
  location = null,
  {
    forceRarity = null,
    nightmareBonus = 0,
    curseLayers = 0,
    nightmareWeightMultiplier = 1,
    finalWeightMultipliers = null,
    zeroWeightRarities = [],
    fortuneBagManager = null,
    sessionId = null,
  } = {},
) {
  // 星愿强制稀有度时跳过钓点投放物，保证指定品质兑现。
  if (!forceRarity && fishingManager && userId) {
    const torpedoCount = fishingManager.getAvailableTorpedoCount(userId, location);
    const bagCount = fortuneBagManager?.getAvailableCount(location) || 0;
    const itemType = rollPondItemType(torpedoCount, bagCount);
    if (itemType === "torpedo") {
      return {
        id: "torpedo",
        name: "鱼雷",
        rarity: "危险",
        isTorpedo: true,
        actualWeight: 0,
        effectiveWeight: 0,
        weight: [0, 0],
        base_price: 0,
        torpedoLocation: location,
        description: "💥 轰！！！"
      };
    }
    if (itemType === "fortune_bag") {
      const bag = fortuneBagManager.reserve(location, sessionId);
      if (bag) return fortuneBagAsCatch(bag);
    }
  }

  let treasureWeightMultiplier = 1;
  if (fishingManager && userId) {
    treasureWeightMultiplier = fishingManager.getTreasureWeightMultiplier(userId);
  }

  return selectFishFromData(fishData, {
    baitQuality,
    curseLayers,
    treasureWeightMultiplier,
    nightmareBonus,
    nightmareWeightMultiplier,
    finalWeightMultipliers,
    zeroWeightRarities,
    forceRarity,
    hour: getShanghaiHour(),
    weather: weatherName || getWeatherByTime().name,
    location: location || undefined,
  });
}

async function calculateFishPrice(
  fish,
  fishingManager = null,
  environmentMultiplier = 1,
  locationId = null,
) {
  let torpedoMultiplier = 1;
  if (fishingManager) {
    try {
      torpedoMultiplier = await fishingManager.getFishPriceMultiplier(locationId);
    } catch (err) {
      logger.warn(`[钓鱼] 获取钓点鱼价加成失败，按原价结算: ${err.message}`);
    }
  }
  return calculateLegacyFishPrice(
    fish,
    torpedoMultiplier * Math.max(0.1, Number(environmentMultiplier) || 1),
  );
}

// 引信倒计时按小时/分钟给个粗粒度，24 小时的等待不需要精确到秒。
function formatDetonateCountdown(readyAt, now = Date.now()) {
  const remainingMs = Math.max(0, Number(readyAt) - now);
  if (remainingMs <= 0) return "现在";
  const totalMinutes = Math.ceil(remainingMs / 60000);
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
}

function getFishImagePath(fishId) {
  return path.join(pluginresources, "fish", "img", `${fishId}.png`);
}

const FISHING_GUIDE_IMAGES = Object.freeze([
  Object.freeze({ title: "① 限定出没时间总览", filename: "01-fish-time.jpg" }),
  Object.freeze({ title: "② 限定出没地点与天气", filename: "02-fish-location-weather.jpg" }),
  Object.freeze({ title: "③ 钓点解锁条件", filename: "03-location-unlocks.jpg" }),
  Object.freeze({ title: "④ 图鉴与等级奖励", filename: "04-dex-level-rewards.jpg" }),
  Object.freeze({ title: "⑤ 水路遭遇玩法", filename: FISHING_ENCOUNTER_GUIDE_FILE }),
]);
const FISHING_GUIDE_LOCK_TTL_SECONDS = 5 * 60;

function getFishingGuideImagePath(filename) {
  return path.join(pluginresources, "fish", "guide", filename);
}

export default class Fishing extends plugin {
  constructor() {
    super({
      name: "钓鱼系统",
      event: "message.group",
      priority: 1135,
      // 钓鱼流程里频繁发图，不贴"收到"表情；攻略和各类查询单独打开
      ack: false,
    });
    this.dataCleanupGuard = (groupId, userId) => !fishingSessions.entries().some(([, state]) =>
      String(state.fortuneBagManager?.groupId) === groupId &&
      (userId == null || String(state.fortuneBagManager?.userId) === userId));
    dataCleanupGuards.add(this.dataCleanupGuard);
  }

  get appconfig() {
    return Setting.getConfig("economy");
  }

  checkWhitelist(e) {
    const config = this.appconfig;
    if (!config) return false;
    const groups = config.gamegroups || [];
    if (groups.length === 0) return false;
    return groups.some(g => String(g) === String(e.group_id));
  }

  cleanupFishingAttempts = Cron("15 4 * * *", () => {
    const deleted = FishingSettlementService.cleanupAttempts(2);
    if (deleted > 0) {
      logger.info(`[钓鱼] 已清理 ${deleted} 条过期结算幂等记录`);
    }
  });

  buildFishingStateKey(groupId, userId) {
    return this.getScopeKey("fishing", groupId, userId);
  }

  buildFishingLockKey(groupId, userId) {
    return `sakura:fishing:session:${groupId}:${userId}`;
  }

  cleanupFishingSession(stateKey, sessionId) {
    const state = fishingSessions.finish(stateKey, sessionId);
    if (state?.fortuneBagManager) {
      try { state.fortuneBagManager.release(state.id); }
      catch (err) { logger.warn(`[福袋] 释放占用失败: ${err.message}`); }
    }
    if (state?.lockKey && state?.id) {
      releaseRedisLock(redis, state.lockKey, state.id).catch((err) => {
        logger.warn(`[钓鱼] 释放会话锁失败: ${err.message}`);
      });
    }
    return state;
  }

  scheduleFishFightStateRotation(stateKey, sessionId, delayMs = null) {
    const state = fishingSessions.get(stateKey);
    if (!state || state.id !== sessionId || state.phase !== FISHING_PHASE.fighting || state.settled) {
      return false;
    }

    if (state.fishStateTimer) clearTimeout(state.fishStateTimer);
    const delay = Number.isFinite(delayMs) && delayMs > 0
      ? delayMs
      : getFishFightStateChangeDelay();

    state.fishStateTimer = setTimeout(() => {
      const currentState = fishingSessions.get(stateKey);
      if (!currentState || currentState.id !== sessionId ||
          currentState.phase !== FISHING_PHASE.fighting || currentState.settled) {
        return;
      }
      currentState.fishStateTimer = null;

      // 玩家操作正在结算时稍后再切状态，避免回复内容和实际判定错位。
      if (currentState.processing) {
        this.scheduleFishFightStateRotation(stateKey, sessionId, 500);
        return;
      }

      currentState.fishState = selectNextFishFightState(currentState.fishState);
      currentState.fishStateChangedAt = Date.now();

      const latestState = fishingSessions.get(stateKey);
      if (latestState?.id === sessionId && latestState.phase === FISHING_PHASE.fighting && !latestState.settled) {
        this.scheduleFishFightStateRotation(stateKey, sessionId);
      }
    }, delay);
    return true;
  }

  scheduleBossAttack(e, stateKey, sessionId, delayMs = BOSS_ATTACK_INTERVAL_MS) {
    const state = fishingSessions.get(stateKey);
    if (
      !state ||
      state.id !== sessionId ||
      state.phase !== FISHING_PHASE.fighting ||
      state.settled ||
      !isBossFish(state.fish) ||
      state.bossHp <= 0
    ) {
      return false;
    }

    if (state.bossAttackTimer) clearTimeout(state.bossAttackTimer);
    state.bossAttackTimer = setTimeout(async () => {
      const currentState = fishingSessions.get(stateKey);
      if (
        !currentState ||
        currentState.id !== sessionId ||
        currentState.phase !== FISHING_PHASE.fighting ||
        currentState.settled ||
        currentState.bossHp <= 0
      ) {
        return;
      }
      currentState.bossAttackTimer = null;

      if (!fishingSessions.claimAction(stateKey, sessionId)) {
        this.scheduleBossAttack(e, stateKey, sessionId, 300);
        return;
      }

      currentState.bossAttackProcessing = true;
      try {
        await this.executeBossAttack(e, currentState);
      } catch (err) {
        logger.error(`[钓鱼] 首领攻击结算失败: ${err.stack || err}`);
      } finally {
        currentState.bossAttackProcessing = false;
        fishingSessions.releaseAction(stateKey, sessionId);
        await this.runPendingBossAction(stateKey, sessionId);
        const latestState = fishingSessions.get(stateKey);
        if (
          latestState?.id === sessionId &&
          latestState.phase === FISHING_PHASE.fighting &&
          !latestState.settled &&
          latestState.bossHp > 0
        ) {
          this.scheduleBossAttack(e, stateKey, sessionId);
        }
      }
    }, Math.max(1, Number(delayMs) || BOSS_ATTACK_INTERVAL_MS));
    return true;
  }

  async runPendingBossAction(stateKey, sessionId) {
    const pendingEvent = fishingSessions.takePendingBossAction(stateKey, sessionId);
    if (!pendingEvent) return;
    try {
      // 沿用原消息的事件上下文，让回复、会话计时和结算都归属这次操作。
      await eventStorage.run(pendingEvent, () => this.handleFishing(pendingEvent));
    } catch (err) {
      logger.error(`[钓鱼] 处理暂存的首领战指令失败: ${err.stack || err}`);
    }
  }

  async executeBossAttack(e, state) {
    const fishingManager = new FishingManager(e.group_id);
    const economyManager = new EconomyManager(e);
    // 赤潮锯刑按命中瞬间的张力决定竿损，所以要在张力结算之前把当前值取出来；
    // 鲤王按命中前距离增伤，吞舟重撞按本次反击轮次递增；
    // 探囊鬼手按当前余额决定偷多少、还是改砸鱼竿。
    const tensionAtAttack = state.tension;
    const attackRound = (state.bossAttackRounds || 0) + 1;
    const attackResult = resolveBossAttack(state.fish, Math.random, {
      tension: tensionAtAttack,
      distance: state.distance,
      attackRound,
      coinBalance: economyManager.getCoins(e),
    });
    const mechanic = state.fish.boss_mechanic;
    const effectMessages = [];

    state.bossAttackRounds = attackRound;
    state.distance = Math.min(100, state.distance + attackResult.distanceGain);
    state.tension = Math.min(100, state.tension + attackResult.tensionGain);

    const rodDamage = applyRodDamage(
      fishingManager,
      e.user_id,
      state.rodConfig,
      attackResult.rodDamage,
    );

    if (attackResult.stealFallback) {
      effectMessages.push(
        `💸 ${mechanic.name}摸了个空——你身无分文，它恼羞成怒地砸向鱼竿！`,
      );
    } else if (attackResult.coinSteal > 0) {
      // 余额在这一击之间可能已被别处改动，落库前再 clamp 一次。
      const stolen = Math.min(economyManager.getCoins(e), attackResult.coinSteal);
      if (stolen > 0) {
        economyManager.reduceCoins(e, stolen, {
          type: "支出",
          note: `首领战：${state.fish.name}偷窃`,
          relatedId: state.id,
        });
        state.bossCoinStolen = (state.bossCoinStolen || 0) + stolen;
        effectMessages.push(
          `💸 ${mechanic.name}偷走 ${stolen} 樱花币，本场已被摸走 ${state.bossCoinStolen}`,
        );
      }
    }

    if (attackResult.tensionGain > 0) {
      effectMessages.push(`⚡ ${mechanic.name}令张力骤增 ${attackResult.tensionGain} 点`);
    }

    if (attackResult.heal > 0) {
      const before = state.bossHp;
      state.bossHp = Math.min(state.bossMaxHp, state.bossHp + attackResult.heal);
      effectMessages.push(`✨ ${mechanic.name}恢复 ${state.bossHp - before} 点生命`);
    }

    if (mechanic.type === "distance_damage") {
      effectMessages.push(`🌸 ${mechanic.name}随距离增强，本次鱼竿损失 ${attackResult.rodDamage} 点耐久`);
    }
    if (mechanic.type === "tension_rod_damage") {
      effectMessages.push(
        `🪚 ${mechanic.name}沿绷紧的鱼线震伤竿身，当前张力 ${tensionAtAttack}，本次竿损 ${attackResult.rodDamage} 点`,
      );
    }
    // 吞舟重撞超过普通反击的竿损时补充提示。
    if (mechanic.type === "rod_crush" && attackResult.rodDamage > Math.ceil(state.fish.attack / 4)) {
      effectMessages.push(`💥 ${mechanic.name}强化了本次鱼竿伤害`);
    }

    const tensionBroken = state.tension >= 100;
    const rodBroken = rodDamage.isBroken;

    if (tensionBroken || rodBroken || state.distance >= 100) {
      let lineBreak = null;
      if (tensionBroken) {
        lineBreak = this.breakLineWithBlessing(
          state,
          fishingManager,
          e.user_id,
          state.lineConfig,
        );
      }

      // 河神挡下张力崩断时保留鱼线并折现补偿，本次挑战仍按失败结算。
      const refundMsg = lineBreak?.saved
        ? this.grantRiverBlessRefund(e, state, fishingManager)
        : "";

      await this.finishFailedAttempt(e, state, {
        recordCatch: true,
        masteryGain: rodBroken ? 0 : 1,
      });
      const reasons = [];
      if (rodBroken) {
        reasons.push(`🎣 【${state.rodConfig.name}】被击断了`);
      }
      if (tensionBroken) reasons.push("⚡ 张力达到极限");
      if (state.distance >= 100) reasons.push("🌊 首领逃回了深水区");
      if (tensionBroken) {
        if (lineBreak?.saved) reasons.push(`🌊 河神保住了【${state.lineConfig.name}】`);
        else if (lineBreak) reasons.push(`💔 失去了【${state.lineConfig.name}】`);
      }
      if (refundMsg) reasons.push(refundMsg.trim());

      await e.reply([
        `🔱 【${state.fish.name}】发动了【${mechanic.name}】！\n`,
        `🎣 鱼竿耐久 -${attackResult.rodDamage}\n`,
        effectMessages.length > 0 ? `${effectMessages.join("\n")}\n` : "",
        `${reasons.join("\n")}\n❌ 首领挑战失败！`,
        formatShinyEscape(state.fish),
      ]);
      return false;
    }

    await e.reply([
      `🔱 【${state.fish.name}】发动了【${mechanic.name}】！\n`,
      `🎣 鱼竿耐久 -${attackResult.rodDamage}\n`,
      effectMessages.length > 0 ? `${effectMessages.join("\n")}\n` : "",
      formatBossCombatStatus(state, fishingManager, e.user_id),
    ]);
    return true;
  }

  async startFightingPhase(e, state, { boss = false } = {}) {
    const stateKey = this.buildFishingStateKey(e.group_id, e.user_id);
    const fishingManager = new FishingManager(e.group_id);
    state.phase = FISHING_PHASE.fighting;
    state.distance = 50;
    state.tension = 50;
    state.fightingRounds = 0;
    state.fishState = FISH_FIGHT_STATE.calm;
    state.fishStateChangedAt = Date.now();
    state.normalTugPressure = rollNormalTugPressure();

    if (state.totalTimer) clearTimeout(state.totalTimer);
    const timeoutMs = boss ? getBossFightTimeoutMs(state.fish) : 60 * 1000;
    state.totalTimer = setTimeout(() => {
      void this.handleFishingTimeout(e, stateKey, state.id, {
        expectedPhase: FISHING_PHASE.fighting,
        timerName: "totalTimer",
        message: boss
          ? `⏰ 讨伐超时！【${state.fish.name}】挣脱鱼钩，沉回了水域深处...`
          : "🌊 僵持太久了！鱼儿趁你松懈的瞬间，猛地一甩尾逃回了深水区...",
      });
    }, timeoutMs);

    if (boss) {
      state.bossHp = Math.max(1, Math.floor(Number(state.fish.hp) || 1));
      state.bossMaxHp = state.bossHp;
      state.bossLastPlayerAttackAt = 0;
      state.bossAttackRounds = 0;
      state.bossCoinStolen = 0;
      const tier = getBossChallengeTierOfFish(state.fish);
      const tierRules = describeBossChallengeTierRules(tier);

      await e.reply([
        state.fish.isShiny ? `🌈 水面泛起一层奇异的虹光…！\n` : "",
        `🔱 首领战开始！【${state.fish.name}】现身！\n`,
        `🎚️ 难度【${tier.name}】${tierRules ? `：${tierRules}` : ""}\n`,
        `🌀 特殊机制【${state.fish.boss_mechanic.name}】：${state.fish.boss_mechanic.description}\n\n`,
        `${formatBossCombatStatus(state, fishingManager, e.user_id)}\n\n`,
        `📝 指令：\n  「拉」拉近距离并增加张力\n  「溜」降低张力但会拉远距离\n  「攻」发起攻击（${BOSS_PLAYER_ATTACK_COOLDOWN_MS / 1000}秒冷却）\n`,
        `🏆 必须同时把首领生命与距离降到 0；首领每5秒反击一次！\n`,
        `🧵 张力达到100会断线；鱼竿耐久损伤会保留到战斗结束后。\n`,
        `⚠️ 限时 ${Math.floor(timeoutMs / 1000)} 秒，当前为单人挑战。`,
      ]);
      this.scheduleBossAttack(e, stateKey, state.id);
    } else {
      const distanceBar = createProgressBar(state.distance, 100, 10);
      const tensionBar = createProgressBar(state.tension, 100, 10);
      await e.reply([
        `🎮 开始溜鱼！这是一场耐力的较量！\n`,
        `📏 距离：${distanceBar}\n`,
        `⚡ 张力：${tensionBar}\n`,
        `\n📝 你的策略：\n`,
        `  「拉」- 拉近距离 (张力会升高)\n`,
        `  「溜」- 放松鱼线 (距离会变远)\n`,
        `\n⚠️ 只有 60 秒时间，速战速决！`,
      ]);
    }

    this.scheduleFishFightStateRotation(stateKey, state.id);
    this.setContext("handleFishing", true, Math.ceil(timeoutMs / 1000) + 5);
    return true;
  }

  async rejectEquipmentChangeWhileFishing(e) {
    const lockKey = this.buildFishingLockKey(e.group_id, e.user_id);
    if (!await redis.exists(lockKey)) return false;
    await e.reply("钓鱼过程中不能更换装备，请先完成本次钓鱼。", 10);
    return true;
  }

  async handleFishingTimeout(
    e,
    stateKey,
    sessionId,
    { expectedPhase = null, timerName = "confirmTimer", message = "" } = {},
  ) {
    // 先处理截止前已收到的答案，不能因上一条收竿回复尚未结束而判超时。
    if (expectedPhase === FISHING_PHASE.encounter) {
      await this.runPendingEncounterInput(stateKey, sessionId);
    }
    const state = fishingSessions.get(stateKey);
    if (!state || state.id !== sessionId || (expectedPhase && state.phase !== expectedPhase)) {
      return false;
    }
    if (state.processing) {
      state[timerName] = setTimeout(() => {
        void this.handleFishingTimeout(e, stateKey, sessionId, {
          expectedPhase,
          timerName,
          message,
        });
      }, 1000);
      return false;
    }

    // 结算会清理会话，异色标记先取出用于逃走文案
    const shinyEscapeMsg = formatShinyEscape(state.fish);
    try {
      const settled = await this.finishFailedAttempt(e, state);
      if (settled && message && !state.fish?.isFortuneBag) await e.reply(`${message}${shinyEscapeMsg}`, false, true);
      return settled;
    } catch (err) {
      logger.error(`[钓鱼] 超时处理失败: ${err.stack || err}`);
      return false;
    }
  }

  // 抛竿瞬间快照所有钓鱼类 buff；溜鱼途中 buff 过期也按快照生效
  async readFishingBuffs(groupId, userId) {
    const buffIds = [
      "item_charm_lucky",
      "item_lamp_fog",
      "item_bait_monster",
      "item_charm_river",
      "item_card_double_coin",
      "item_sand_time",
    ];
    let values;
    try {
      values = await Promise.all(
        buffIds.map((id) => redis.get(`sakura:fishing:buff:${id}:${groupId}:${userId}`)),
      );
    } catch (err) {
      logger.warn(`[钓鱼] 读取Buff状态失败: ${err.message}`);
      values = buffIds.map(() => null);
    }
    const [lucky, fog, monster, river, doubleCoin, timeSand] = values.map(Boolean);
    return {
      hasLucky: lucky,
      hasFogLamp: fog,
      hasMonsterBait: monster,
      hasRiverBless: river,
      hasDoubleCoin: doubleCoin,
      hasTimeSand: timeSand,
      wealthBonus: new FortuneBagManager({ group_id: groupId, user_id: userId }).getWealthBonus(),
    };
  }

  // 河神垂青期间任何断线事件都只跑鱼不断线
  breakLineWithBlessing(state, fishingManager, userId, lineConfig) {
    if (state.hasRiverBless) {
      return { saved: true };
    }
    fishingManager.breakLine(userId, lineConfig.id);
    return { saved: false };
  }

  // 河神成功保住鱼线时，按玩家本次所用鱼饵的市价折算等额樱花币补偿。
  // 首领鱼饵没有市价，按寻宝鱼饵同价折算。失败仍旧失败——这笔钱只是把
  // 「这一竿的鱼饵成本」折现，让保线的收益方差拉大，与好运护符、雾灯区分开。
  grantRiverBlessRefund(e, state, fishingManager) {
    const { value } = computeRiverBlessRefundValue(state, fishingManager);
    if (value <= 0) return "";
    new EconomyManager(e).addCoins(e, value, {
      type: "收入",
      note: "河神垂青赐福",
    });
    // 对玩家只报「河神保线成功 → 得到多少钱」，鱼饵折算只是定价口径，不必摊开讲。
    return `\n💰 河神垂青应验，赐下 ${value} 樱花币！`;
  }

  startFishing = Command(/^#?钓鱼$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const groupId = e.group_id;
    const userId = e.user_id;

    const fishingManager = new FishingManager(groupId);

    if (fishData.length === 0) {
      await e.reply("钓鱼数据暂不可用，请联系管理员检查配置。", 10);
      return true;
    }

    if (!fishingManager.hasAnyRod(userId)) {
      await e.reply("🎣 手里空空如也！\n快去「商店」挑根鱼竿吧~", 10);
      return true;
    }

    if (!fishingManager.hasAnyLine(userId)) {
      await e.reply("🧵 还没有鱼线！\n快去「商店」买根鱼线吧~", 10);
      return true;
    }

    const equippedBait = fishingManager.getEquippedBait(userId);
    if (!equippedBait) {
      await e.reply("🪱 鱼饵用光啦！\n没饵可钓不到鱼，去「商店」看看吧~", 10);
      return true;
    }

    const buffFlags = await this.readFishingBuffs(groupId, userId);
    const cooldownSeconds = buffFlags.hasTimeSand
      ? FISHING_TIME_SAND_COOLDOWN_SECONDS
      : FISHING_COOLDOWN_SECONDS;
    const cooldownKey = `sakura:fishing:cooldown:${groupId}:${userId}`;
    let ttl = await redis.ttl(cooldownKey);
    if (ttl > cooldownSeconds) {
      await redis.expire(cooldownKey, cooldownSeconds);
      ttl = cooldownSeconds;
    }
    if (ttl > 0) {
      const remainingTime = ttl < 60
        ? `${Math.max(1, ttl)} 秒`
        : `${Math.ceil(ttl / 60)} 分钟`;
      await e.reply(
        `🎣 歇会儿吧，鱼塘刚被你惊扰过~\n请等待 ${remainingTime}后再来！`,
        10
      );
      return true;
    }

    const staminaStatus = fishingManager.getFishingStaminaStatus(userId);
    if (!staminaStatus.canFish) {
      await e.reply(formatFishingStaminaUnavailable(staminaStatus), 10);
      return true;
    }

    const equippedRodId = fishingManager.getEquippedRod(userId);
    const equippedLineId = fishingManager.getEquippedLine(userId);
    const rodConfig = fishingManager.getRodConfig(equippedRodId);
    const lineConfig = fishingManager.getLineConfig(equippedLineId);
    const baitConfig = fishingManager.getBaitConfig(equippedBait);

    if (!rodConfig || !lineConfig || !baitConfig) {
      await e.reply("装备异常，请重新装备鱼竿、鱼线和鱼饵~", 10);
      return true;
    }

    const stateKey = this.buildFishingStateKey(groupId, userId);
    const lockKey = this.buildFishingLockKey(groupId, userId);
    const sessionId = randomUUID();
    const acquired = await acquireRedisLock(redis, lockKey, sessionId, 12 * 60);
    if (!acquired) {
      await e.reply("一心不可二用！你已经在钓鱼啦，专心盯着浮漂~", 10);
      return true;
    }

    const state = fishingSessions.create(stateKey, {
      id: sessionId,
      lockKey,
      phase: FISHING_PHASE.starting,
      startTime: Date.now(),
    });
    if (!state) {
      await releaseRedisLock(redis, lockKey, sessionId);
      await e.reply("一心不可二用！你已经在钓鱼啦，专心盯着浮漂~", 10);
      return true;
    }
    state.cleanup = () => this.cleanupFishingSession(stateKey, state.id);
    state.fortuneBagManager = new FortuneBagManager(e);

    try {
      const staminaResult = fishingManager.consumeFishingStamina(userId);
      if (!staminaResult.success) {
        state.cleanup();
        await e.reply(formatFishingStaminaUnavailable(staminaResult), 10);
        return true;
      }
      state.staminaReserved = true;
      state.staminaCost = staminaResult.cost;

      if (!fishingManager.consumeBait(userId)) {
        throw new Error("鱼饵已被消耗或装备状态发生变化");
      }
      state.baitConsumed = true;
      const baitQuality = baitConfig.quality || 1;
      const pondWeather = getWeatherByTime();
      const locationId = fishingManager.getFishingLocation(userId);
      const locationConfig = getFishingLocationConfig(locationId);

      const nightmareStatus = fishingManager.getNightmareStatus(userId);

      // 骷髅诅咒：未停止时每抛一竿累加一层，每层给噩梦权重 +1，且在花嫁倍率之前结算（先加后乘）。
      // 钓到非骷髅噩梦后停止累加，原有层数仍生效；「#挑战首领」不是抛竿，不累加。
      const curseAccrued = nightmareStatus.curse.actualLayers > 0
        ? fishingManager.accrueNightmareCurseLayer(userId)
        : 0;
      const curseLayers = curseAccrued || nightmareStatus.curse.actualLayers;
      const curseActive = curseLayers > 0;
      // 记录本竿是否累加过诅咒，便于启动失败时回滚这一层。
      state.curseAccrued = curseAccrued > 0;

      // 星愿与锦鲤签抛竿即消耗，各自独立 50% 应验；启动失败会在 catch 中原样退还（下一竿重新判定）。
      const storedWish = fishingManager.consumeStarWish(userId);
      const storedWishRarity = RARITY_CONFIG[storedWish] ? storedWish : null;
      state.wishConsumed = Boolean(storedWishRarity);
      state.wishRarity = storedWishRarity;
      const wishRarity = storedWishRarity && rollWishTrigger() ? storedWishRarity : null;
      // 在异步选鱼前一并记录许愿签，途中新许的愿留给下一竿。
      const koiWishConsumed = fishingManager.consumeKoiWish(userId);
      state.koiWishConsumed = koiWishConsumed;
      const koiWishTriggered = koiWishConsumed && rollWishTrigger();

      // 雾灯只改本人选鱼用的天气，不影响全局天气播报
      const effectiveWeather = buffFlags.hasFogLamp ? "雾" : pondWeather.name;
      const environment = getFishingEnvironmentModifiers(locationId, effectiveWeather);
      const selectedFish = await selectRandomFish(
        baitQuality,
        fishingManager,
        userId,
        effectiveWeather,
        locationId,
        {
          forceRarity: wishRarity,
          nightmareBonus: buffFlags.hasMonsterBait ? 50 : 0,
          curseLayers,
          nightmareWeightMultiplier: nightmareStatus.brideNightmareMultiplier,
          // 雾灯最后结算：花嫁、诅咒与怪物诱饵抬完噩梦之后，再宝藏×2、噩梦×0.5、垃圾清零。
          // 噩梦是减半不是免疫——钓上来的噩梦照常触发减益，圣水仍是唯一的解。
          finalWeightMultipliers: buffFlags.hasFogLamp ? FOG_LAMP_WEIGHT_MULTIPLIERS : null,
          zeroWeightRarities: buffFlags.hasFogLamp ? FOG_LAMP_ZERO_RARITIES : [],
          fortuneBagManager: state.fortuneBagManager,
          sessionId: state.id,
        },
      );
      state.fish = selectedFish;
      // 福袋与鱼雷无重量、无困难度，收竿命中后直接结算。
      // 真实鱼重用于展示、出售和记录；天气只把它换算为本竿承受的有效拉力。
      // 首领保持固定的传说级基准，天气不改变其有效拉力与困难度。
      selectedFish.effectiveWeight = calculateEffectiveFishWeight(
        selectedFish.actualWeight,
        !selectedFish.isTorpedo && !selectedFish.isFortuneBag && !isBossFish(selectedFish)
          ? environment.weightMultiplier
          : 1,
      );
      if (!selectedFish.isTorpedo && !selectedFish.isFortuneBag && !isBossFish(selectedFish)) {
        selectedFish.difficulty = Math.max(
          0,
          Math.round(selectedFish.difficulty * environment.difficultyMultiplier),
        );
      }
      // 许愿签应验时，只有垃圾至传说的非首领鱼会被强制为异色。
      const shinyResult = resolveKoiWishShiny(selectedFish, koiWishTriggered);
      selectedFish.isShiny = shinyResult.isShiny;
      state.koiWishApplied = shinyResult.koiWishApplied;
      if (selectedFish.isShiny) {
        // selectedFish 是本次会话的浅拷贝，抬高难度不会污染 fish.json。
        selectedFish.difficulty = Math.round(
          selectedFish.difficulty * SHINY_DIFFICULTY_MULTIPLIER,
        );
      }
      const fishingLevel = fishingManager.getUserFishingLevel(userId);
      const waitTime = rollFishingBiteWaitMs(fishingLevel);
      const brideMarkLayers = getBrideMarkLayers(
        nightmareStatus.brideNightmareMultiplier,
      );

      const buffNotes = [
        buffFlags.hasLucky ? "\n🍀 好运护符生效中" : "",
        buffFlags.hasFogLamp
          ? "\n🌫️ 雾灯生效中"
          : "",
        buffFlags.hasMonsterBait
          ? "\n🩸 怪物诱饵生效中"
          : "",
        koiWishConsumed
          ? (koiWishTriggered ? "\n🎏 锦鲤显灵！常规渔获必定异色" : "\n🎏 锦鲤许愿签没有回应……")
          : "",
        buffFlags.hasRiverBless ? "\n🌊 河神注视着你的鱼线" : "",
        buffFlags.hasDoubleCoin ? "\n💰 双倍金币卡生效中" : "",
        buffFlags.wealthBonus > 0 ? "\n🧧 财神生效中" : "",
        buffFlags.hasTimeSand ? "\n⏳ 时之沙生效中" : "",
        nightmareStatus.brideNightmareMultiplier > 1
          ? `\n💍 ${brideMarkLayers} 层花嫁印记生效中`
          : "",
        // 诅咒提示当前层数，停止累加后仍显示。
        curseActive
          ? `\n☠️ 诅咒缠身，当前 ${curseLayers} 层`
          : "",
        nightmareStatus.ghostDebt > 0
          ? `\n🚢 尚欠 ${nightmareStatus.ghostDebt} 樱花币`
          : "",
        nightmareStatus.ghostMarked
          ? `\n🩸 亡者抽成印记 ${nightmareStatus.ghostMarkLayers} 层，垂钓所得 ×${Number(nightmareStatus.ghostMarkMultiplier.toFixed(6))}`
          : "",
        nightmareStatus.blindnessLayers > 0
          ? `\n👁️ 致盲 ${nightmareStatus.blindnessLayers} 层`
          : "",
        nightmareStatus.vulnerable ? "\n🪞 易伤：其他噩梦效果 ×2" : "",
        nightmareStatus.deepPressureLayers > 0
          ? `\n🔔 ${nightmareStatus.deepPressureLayers} 层深压回响生效中`
          : "",
        storedWishRarity
          ? (wishRarity ? `\n🌠 星愿应验！这一竿将迎来【${wishRarity}】品质！` : `\n🌠 星愿瓶没有回应，这一竿照常……`)
          : "",
      ].join("");

      Object.assign(state, {
        fish: selectedFish,
        rodConfig,
        lineConfig,
        baitConfig,
        phase: FISHING_PHASE.waiting,
        hasLucky: buffFlags.hasLucky && !selectedFish.isFortuneBag,
        hasFogLamp: buffFlags.hasFogLamp,
        hasMonsterBait: buffFlags.hasMonsterBait,
        hasRiverBless: buffFlags.hasRiverBless,
        hasDoubleCoin: buffFlags.hasDoubleCoin,
        hasTimeSand: buffFlags.hasTimeSand,
        wealthBonus: buffFlags.wealthBonus,
        deepPressureMultiplier: nightmareStatus.deepPressureMultiplier,
        locationId,
        environment,
      });

      await e.reply(
        `🎣 在${locationConfig.emoji}【${locationConfig.name}】挥动【${rodConfig.name}】挂上【${baitConfig.name}】，鱼钩落入水中...\n` +
        `🌤️ 当前天气：${pondWeather.emoji}${pondWeather.name}${buffFlags.hasFogLamp ? "（个人天气：🌫️雾）" : ""}\n` +
        `⚡体力：${formatFishingStamina(staminaResult)}${buffNotes}`
      );

      state.totalTimer = setTimeout(() => {
        void this.handleFishingTimeout(e, stateKey, state.id, {
          timerName: "totalTimer",
          message: "⏰ 本次钓鱼已经超时，鱼儿悄悄溜走了...",
        });
      }, 5 * 60 * 1000);

      state.waitingTimer = setTimeout(async () => {
        const currentState = fishingSessions.get(stateKey);
        if (
          !currentState ||
          currentState.id !== state.id ||
          currentState.phase !== FISHING_PHASE.waiting
        ) {
          return;
        }

        const fish = currentState.fish;
        const fishWeight = fish.effectiveWeight;
        const lineBonus = fishingManager.getLineBonusFromMastery(userId, rodConfig.id);
        const lineCapacity = lineConfig.capacity + lineBonus;

        currentState.phase = FISHING_PHASE.weightCheck;
        currentState.isOverweight = !fish.isTorpedo && !fish.isFortuneBag &&
          fishWeight > lineCapacity &&
          !currentState.hasLucky;
        const shinyHint = fish.isShiny ? `🌈 水面泛起一层奇异的虹光…！\n` : "";
        if (currentState.isOverweight) {
          await e.reply([
            shinyHint,
            `🌊 浮漂猛地沉下去了！\n`,
            `😨 这股力量太大了！鱼线可能撑不住...\n`,
            `📝 回复「收竿」拼了，回复「放弃」保平安`,
          ], false, true);
        } else {
          await e.reply([
            shinyHint,
            `🌊 浮漂动了！有鱼上钩啦！\n`,
            `🤩 快！回复「收竿」把它拉上来！`,
          ], false, true);
        }

        // 完美收竿窗口从提示送达后起算，避免发送延迟吃掉反应时间
        currentState.biteTime = Date.now();

        this.setContext("handleFishing", true, 60);
        currentState.confirmTimer = setTimeout(() => {
          void this.handleFishingTimeout(e, stateKey, state.id, {
            expectedPhase: FISHING_PHASE.weightCheck,
            message: currentState.isOverweight
              ? "⏰ 犹豫太久了... 鱼挣脱跑掉了！"
              : "⏰ 错过时机了... 鱼跑掉了！",
          });
        }, 60 * 1000);
      }, waitTime);
      state.staminaReserved = false;
    } catch (err) {
      if (state.baitConsumed) {
        try {
          const inventoryManager = new InventoryManager(groupId, userId);
          await inventoryManager.forceAddItem(equippedBait, 1);
          fishingManager.equipBait(userId, equippedBait);
        } catch (refundErr) {
          logger.error(`[钓鱼] 启动失败后退还鱼饵异常: ${refundErr.stack || refundErr}`);
        }
      }
      if (state.staminaReserved) {
        try {
          fishingManager.restoreFishingStamina(userId, state.staminaCost || 1);
          state.staminaReserved = false;
        } catch (refundErr) {
          logger.error(`[钓鱼] 启动失败后退还体力异常: ${refundErr.stack || refundErr}`);
        }
      }
      if (state.curseAccrued) {
        try {
          fishingManager.rollbackNightmareCurseLayer(userId);
          state.curseAccrued = false;
        } catch (refundErr) {
          logger.error(`[钓鱼] 启动失败后回滚诅咒层数异常: ${refundErr.stack || refundErr}`);
        }
      }
      if (state.wishConsumed) {
        try {
          if (!fishingManager.restoreStarWish(userId, state.wishRarity)) {
            await new InventoryManager(groupId, userId).forceAddItem("item_bottle_wish", 1);
          }
          state.wishConsumed = false;
        } catch (refundErr) {
          logger.error(`[钓鱼] 启动失败后退还星愿异常: ${refundErr.stack || refundErr}`);
        }
      }
      if (state.koiWishConsumed) {
        try {
          if (!fishingManager.restoreKoiWish(userId)) {
            await new InventoryManager(groupId, userId).forceAddItem("item_sign_koi", 1);
          }
          state.koiWishConsumed = false;
        } catch (refundErr) {
          logger.error(`[钓鱼] 启动失败后退还锦鲤许愿异常: ${refundErr.stack || refundErr}`);
        }
      }
      state.cleanup();
      logger.error(`[钓鱼] 创建会话失败: ${err.stack || err}`);
      await e.reply(`钓鱼失败：${err.message}`, 10);
    }

    return true;
  });

  // 首领战入口：直接消耗一个首领鱼饵，跳过等待咬钩；体力、冷却和钓鱼锁与抛竿共用。
  // 诅咒、星愿、锦鲤签、致盲都不作用于首领；深压照常削控制力。
  challengeBoss = Command(/^#?挑战首领\s*(\S*)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const groupId = e.group_id;
    const userId = e.user_id;
    const fishingManager = new FishingManager(groupId);
    const tierText = e.msg.match(/^#?挑战首领\s*(\S*)$/)[1];
    const tier = getBossChallengeTier(tierText);
    if (!tier) {
      const options = BOSS_CHALLENGE_TIERS.map((item) => {
        const rules = describeBossChallengeTierRules(item);
        return `【${item.name}】${rules ? `${rules}；` : ""}奖励${describeBossChallengeTierRewards(item)}`;
      });
      await e.reply(`没有【${tierText}】这个难度，可选：\n${options.join("\n")}`, 10);
      return true;
    }

    if (fishData.length === 0) {
      await e.reply("钓鱼数据暂不可用，请联系管理员检查配置。", 10);
      return true;
    }
    if (!fishingManager.hasAnyRod(userId)) {
      await e.reply("🎣 手里空空如也！\n快去「商店」挑根鱼竿吧~", 10);
      return true;
    }
    if (!fishingManager.hasAnyLine(userId)) {
      await e.reply("🧵 还没有鱼线！\n快去「商店」买根鱼线吧~", 10);
      return true;
    }

    const locationId = fishingManager.getFishingLocation(userId);
    const locationConfig = getFishingLocationConfig(locationId);
    const bossConfig = fishData.find((fish) => isBossFish(fish) && fish.locations?.includes(locationId));
    if (!bossConfig) {
      await e.reply("当前钓点没有可挑战的首领。", 10);
      return true;
    }

    if (tier.level > 0) {
      const progress = fishingManager.getBossChallengeProgress(userId, bossConfig.id);
      const unlocked = tier.level === 1 ? progress.normalCleared : progress.bestTier >= tier.level - 1;
      if (!unlocked) {
        const previous = getBossChallengeTierByLevel(tier.level - 1);
        await e.reply(`🔒 先在【${previous.name}】难度击败【${bossConfig.name}】，才能挑战【${tier.name}】。`, 10);
        return true;
      }
    }

    if (fishingManager.getBaitCount(userId, BOSS_BAIT_ID) <= 0) {
      await e.reply("🔱 背包里没有【首领鱼饵】。\n开宝箱和钓点图鉴全收录奖励里会有。", 10);
      return true;
    }

    const buffFlags = await this.readFishingBuffs(groupId, userId);
    const cooldownSeconds = buffFlags.hasTimeSand
      ? FISHING_TIME_SAND_COOLDOWN_SECONDS
      : FISHING_COOLDOWN_SECONDS;
    const ttl = await redis.ttl(`sakura:fishing:cooldown:${groupId}:${userId}`);
    if (ttl > 0) {
      const remaining = Math.min(ttl, cooldownSeconds);
      const remainingTime = remaining < 60 ? `${Math.max(1, remaining)} 秒` : `${Math.ceil(remaining / 60)} 分钟`;
      await e.reply(`🎣 歇会儿吧，鱼塘刚被你惊扰过~\n请等待 ${remainingTime}后再来！`, 10);
      return true;
    }

    const staminaStatus = fishingManager.getFishingStaminaStatus(userId);
    if (!staminaStatus.canFish) {
      await e.reply(formatFishingStaminaUnavailable(staminaStatus), 10);
      return true;
    }

    const rodConfig = fishingManager.getRodConfig(fishingManager.getEquippedRod(userId));
    const lineConfig = fishingManager.getLineConfig(fishingManager.getEquippedLine(userId));
    const baitConfig = fishingManager.getBaitConfig(BOSS_BAIT_ID);
    if (!rodConfig || !lineConfig || !baitConfig) {
      await e.reply("装备异常，请重新装备鱼竿和鱼线~", 10);
      return true;
    }

    // 差距达到强拉区间时「拉」完全拉不动，必输；开战前拦下，不白扣鱼饵。
    const nightmareStatus = fishingManager.getNightmareStatus(userId);
    const control = getEffectiveRodControl(fishingManager, userId, {
      rodConfig,
      deepPressureMultiplier: nightmareStatus.deepPressureMultiplier,
    }, fishingManager.getRodMastery(userId, rodConfig.id));
    const tierDifficulty = bossConfig.difficulty + tier.difficultyBonus;
    if (tierDifficulty - control >= FORCE_PULL_DIFFICULTY_RANGE) {
      await e.reply(
        `💪 当前控制力 ${Math.floor(control)}，【${tier.name}】${bossConfig.name}的困难度是 ${tierDifficulty}，` +
        `差 ${FORCE_PULL_DIFFICULTY_RANGE} 点以上根本拉不动。\n修好鱼竿、练高熟练度或换根更好的竿再来。`,
        10,
      );
      return true;
    }

    const stateKey = this.buildFishingStateKey(groupId, userId);
    const lockKey = this.buildFishingLockKey(groupId, userId);
    const sessionId = randomUUID();
    if (!await acquireRedisLock(redis, lockKey, sessionId, 12 * 60)) {
      await e.reply("一心不可二用！你已经在钓鱼啦，专心盯着浮漂~", 10);
      return true;
    }
    const state = fishingSessions.create(stateKey, {
      id: sessionId,
      lockKey,
      phase: FISHING_PHASE.starting,
      startTime: Date.now(),
    });
    if (!state) {
      await releaseRedisLock(redis, lockKey, sessionId);
      await e.reply("一心不可二用！你已经在钓鱼啦，专心盯着浮漂~", 10);
      return true;
    }
    state.cleanup = () => this.cleanupFishingSession(stateKey, state.id);
    state.fortuneBagManager = new FortuneBagManager(e);

    let staminaResult;
    try {
      staminaResult = fishingManager.consumeFishingStamina(userId);
      if (!staminaResult.success) {
        state.cleanup();
        await e.reply(formatFishingStaminaUnavailable(staminaResult), 10);
        return true;
      }
      state.staminaReserved = true;
      state.staminaCost = staminaResult.cost;

      if (!new InventoryManager(groupId, userId).removeItem(BOSS_BAIT_ID, 1)) {
        throw new Error("首领鱼饵已被消耗");
      }
      state.baitConsumed = true;

      const fish = applyBossChallengeTier(selectBossFromData(fishData, { location: locationId }), tier);
      fish.isShiny = rollShiny(fish);
      if (fish.isShiny) fish.difficulty = Math.round(fish.difficulty * SHINY_DIFFICULTY_MULTIPLIER);
      const lineCapacity = lineConfig.capacity + fishingManager.getLineBonusFromMastery(userId, rodConfig.id);
      const pondWeather = getWeatherByTime();

      Object.assign(state, {
        fish,
        rodConfig,
        lineConfig,
        baitConfig,
        isBossBait: true,
        phase: FISHING_PHASE.weightCheck,
        // 好运护符照旧免去首领的超重判定，河神照旧保线，时之沙照旧缩短冷却；其余收益 buff 首领不吃。
        hasLucky: buffFlags.hasLucky,
        hasFogLamp: buffFlags.hasFogLamp,
        hasMonsterBait: buffFlags.hasMonsterBait,
        hasRiverBless: buffFlags.hasRiverBless,
        hasDoubleCoin: buffFlags.hasDoubleCoin,
        hasTimeSand: buffFlags.hasTimeSand,
        wealthBonus: buffFlags.wealthBonus,
        deepPressureMultiplier: nightmareStatus.deepPressureMultiplier,
        locationId,
        environment: getFishingEnvironmentModifiers(locationId, buffFlags.hasFogLamp ? "雾" : pondWeather.name),
        isOverweight: fish.effectiveWeight > lineCapacity && !buffFlags.hasLucky,
      });
      state.staminaReserved = false;
    } catch (err) {
      if (state.baitConsumed) {
        try {
          await new InventoryManager(groupId, userId).forceAddItem(BOSS_BAIT_ID, 1);
        } catch (refundErr) {
          logger.error(`[钓鱼] 首领挑战启动失败后退还首领鱼饵异常: ${refundErr.stack || refundErr}`);
        }
      }
      if (state.staminaReserved) {
        try {
          fishingManager.restoreFishingStamina(userId, state.staminaCost || 1);
        } catch (refundErr) {
          logger.error(`[钓鱼] 首领挑战启动失败后退还体力异常: ${refundErr.stack || refundErr}`);
        }
      }
      state.cleanup();
      logger.error(`[钓鱼] 创建首领挑战失败: ${err.stack || err}`);
      await e.reply(`挑战失败：${err.message}`, 10);
      return true;
    }

    const opening = `🔱 在${locationConfig.emoji}【${locationConfig.name}】抛下首领鱼饵…… ⚡体力：${formatFishingStamina(staminaResult)}\n`;
    if (!state.isOverweight) {
      await e.reply(opening.trimEnd());
      await this.startFightingPhase(e, state, { boss: true });
      return true;
    }

    // 超重时保留原来的选择：收竿按承重判定后开战，放弃则保住鱼线。
    const lineCapacity = lineConfig.capacity + fishingManager.getLineBonusFromMastery(userId, rodConfig.id);
    await e.reply([
      opening,
      state.fish.isShiny ? `🌈 水面泛起一层奇异的虹光…！\n` : "",
      `🔱 【${state.fish.name}】现身了！它重 ${state.fish.actualWeight}，超过鱼线承重 ${lineCapacity}。\n`,
      `⚖️ 回复「收竿」迎战，回复「放弃」保平安！`,
    ]);
    this.setContext("handleFishing", true, 60);
    state.confirmTimer = setTimeout(() => {
      void this.handleFishingTimeout(e, stateKey, state.id, {
        expectedPhase: FISHING_PHASE.weightCheck,
        message: `⏰ 犹豫太久了……【${state.fish.name}】撕碎鱼饵，沉回了水底！`,
      });
    }, 60 * 1000);
    return true;
  });


  async handleFishing(e = this.e) {
    const groupId = e.group_id;
    const userId = e.user_id;
    const msg = e.msg?.trim();

    const stateKey = this.buildFishingStateKey(groupId, userId);
    const state = fishingSessions.get(stateKey);
    if (!state) {
      return;
    }

    if (state.phase === FISHING_PHASE.encounterPreparing) return true;
    if (state.phase === FISHING_PHASE.encounter) {
      if (!isEncounterAnswerMessage(msg)) return true;
      // 到达时只锁定首条纯操作串，聊天和空消息不会消耗机会或重置计时。
      if (!state.encounter.inputReceived) {
        state.encounter.inputReceived = true;
        state.encounter.pendingInput = { event: e, input: msg, receivedAt: Date.now() };
        await this.runPendingEncounterInput(stateKey, state.id);
      }
      return true;
    }

    const action = parseFishingAction(state.phase, msg);
    if (!action) {
      return;
    }
    if (!fishingSessions.claimAction(stateKey, state.id)) {
      if (
        state.processing &&
        state.bossAttackProcessing &&
        !state.settled &&
        state.phase === FISHING_PHASE.fighting &&
        isBossFish(state.fish)
      ) {
        fishingSessions.queueBossAction(stateKey, state.id, e);
      }
      return;
    }

    try {
      const { fish, rodConfig, lineConfig } = state;
      const fishingManager = new FishingManager(groupId);
      const rodMastery = fishingManager.getRodMastery(userId, rodConfig.id);
      const fishDifficulty = fish.difficulty;

    if (state.phase === FISHING_PHASE.collector) {
      await this.handleCollectorAction(e, state, fishingManager, action, msg);
      return;
    }

    if (state.phase === FISHING_PHASE.weightCheck) {
      if (action === FISHING_ACTION.abandon) {
        const shinyReleaseMsg = fish.isShiny
          ? `\n🌈 你亲手放走了一抹罕见的虹光…忍痛割爱。`
          : "";
        await this.finishFailedAttempt(e, state);
        if (isBossFish(fish)) await e.reply(`🔱 你收回了鱼线，【${fish.name}】沉回了水底。${shinyReleaseMsg}`);
        else if (!fish.isFortuneBag) await e.reply(`🎣 放生了这条鱼，期待下次相遇~${shinyReleaseMsg}`);
        return;
      }

      if (state.confirmTimer) {
        clearTimeout(state.confirmTimer);
        state.confirmTimer = null;
      }

      // 当前层数在有效收竿时读取；结果留在会话里，重试也不会重新判定。致盲不作用于首领。
      const reelAccuracy = isBossFish(fish)
        ? { hit: true }
        : resolveBlindReel(state, fishingManager.getNightmareStatus(userId).blindnessLayers);
      if (!reelAccuracy.hit) {
        await this.finishFailedAttempt(e, state, { recordCatch: false });
        await e.reply("🌫️ 眼前一片模糊，你慌忙收紧鱼线，却只拉回一枚空钩。");
        return;
      }

      if (fish.isFortuneBag) {
        await this.finishSuccess(e, state, fishingManager);
        return;
      }

      if (fish.isTorpedo) {
        const torpedoLocationId = fish.torpedoLocation || state.locationId;
        const torpedoLocation = getFishingLocationConfig(torpedoLocationId);
        const ownerId = fishingManager.triggerTorpedo(userId, torpedoLocationId);

        if (!ownerId) {
          await this.finishFailedAttempt(e, state);
          await e.reply("💨 钩上的鱼雷已经被人抢先拆走了，这次有惊无险。", 10);
          return;
        }

        fishingManager.recordTorpedoHit(userId);
        let priceBoostApplied = true;
        try {
          await fishingManager.setFishPriceBoost(torpedoLocationId);
        } catch (err) {
          priceBoostApplied = false;
          logger.warn(`[钓鱼] 鱼雷鱼价加成写入失败: ${err.message}`);
        }

        const lineBreak = this.breakLineWithBlessing(state, fishingManager, userId, lineConfig);
        const refundMsg = lineBreak.saved ? this.grantRiverBlessRefund(e, state, fishingManager) : "";

        const damageResult = applyRodDamage(
          fishingManager,
          userId,
          rodConfig,
          TORPEDO_ROD_DAMAGE,
        );

        await this.finishFailedAttempt(e, state);

        await e.reply([
          `💥💥💥 轰！！！\n`,
          `😱 钓到了`,
          segment.at(ownerId),
          `的鱼雷！\n`,
          lineBreak.saved
            ? `🌊 河神的祝福护住了鱼线，只有耳朵嗡嗡作响！${refundMsg}`
            : `🧵 鱼线被炸断了！`,
          `${damageResult.msg}\n`,
          priceBoostApplied
            ? `😱 鱼雷爆炸引发恐慌！${torpedoLocation?.emoji || ""}【${torpedoLocation?.name || "当前钓点"}】接下来${Math.round(FISHING_BENEFIT_DURATION_SECONDS / 60)}分钟内鱼价×${TORPEDO_PRICE_BOOST_MULTIPLIER}！`
            : `😱 鱼雷爆炸了，但鱼价加成暂时没有生效。`,
        ]);

        return;
      }

      // 完美收竿：5 秒内操作，并且装备足以通过重量与难度判定，
      // 好运护符会跳过重量与困难度判定，但仍需在5秒内操作才算完美收竿。
      const lineBonus = fishingManager.getLineBonusFromMastery(userId, rodConfig.id);
      const lineCapacity = lineConfig.capacity + lineBonus;
      const effectiveControl = getEffectiveRodControl(fishingManager, userId, state, rodMastery);
      const qualifiesForPerfect = !isBossFish(fish) && isPerfectCatch({
        reelDelayMs: state.biteTime ? Date.now() - state.biteTime : Number.NaN,
        fishWeight: fish.effectiveWeight,
        fishDifficulty,
        lineCapacity,
        effectiveControl,
        hasAssist: state.hasLucky,
      });

      // 完美收竿只标记经验奖励；是否捕获仍由后续重量与难度判定决定。
      state.isPerfect = qualifiesForPerfect;

      if (!isBossFish(fish) && state.hasLucky) {
        await e.reply(`🍀 好运护符发挥了作用，轻松把鱼拉了上来！`);
        await this.finishSuccess(e, state, fishingManager);
        return;
      }

      if (state.isOverweight) {
        const fishWeight = fish.effectiveWeight;

        if (fishWeight > lineCapacity * 2) {
          const lineBreak = this.breakLineWithBlessing(state, fishingManager, userId, lineConfig);
          const refundMsg = lineBreak.saved ? this.grantRiverBlessRefund(e, state, fishingManager) : "";

          const damageResult = applyRodDamage(fishingManager, userId, rodConfig, 10);

          await this.finishFailedAttempt(e, state, { recordCatch: true, masteryGain: 1 });

          await e.reply([
            `🌊 巨大的力量传来！\n`,
            fish.isFortuneBag ? "" : `😱 这到底是个什么庞然大物！？(${fishWeight})\n`,
            lineBreak.saved
              ? `💥 鱼线发出濒死的悲鸣，却奇迹般撑住了！\n🌊 河神的祝福护住了【${lineConfig.name}】，但鱼还是跑了...${damageResult.msg}${refundMsg}`
              : `💥 啪！鱼线瞬间崩断了！\n🧵 【${lineConfig.name}】牺牲了...${damageResult.msg}`,
          ]);

          return;
        }

        const successRate = 1 - (fishWeight - lineCapacity) / lineCapacity;
        const isSuccess = Math.random() < successRate;

        if (!isSuccess) {
          const lineBreak = this.breakLineWithBlessing(state, fishingManager, userId, lineConfig);
          const refundMsg = lineBreak.saved ? this.grantRiverBlessRefund(e, state, fishingManager) : "";

          const damageResult = applyRodDamage(fishingManager, userId, rodConfig, 5);

          await this.finishFailedAttempt(e, state, { recordCatch: true, masteryGain: 1 });

          await e.reply([
            `💥 崩！\n`,
            `😫 还是没能坚持住，鱼脱钩了...\n`,
            fish.isFortuneBag ? "" : `👋 鱼大摇大摆地游走了(${fishWeight})\n`,
            lineBreak.saved
              ? `🌊 河神的祝福护住了【${lineConfig.name}】！${damageResult.msg}${refundMsg}`
              : `🧵 失去了【${lineConfig.name}】${damageResult.msg}`,
            formatShinyEscape(fish),
          ]);

          return;
        }

        const damageResult = applyRodDamage(fishingManager, userId, rodConfig, 5);

        if (damageResult.isBroken) {
          await this.finishFailedAttempt(e, state);
          await e.reply([
            `⚡ 鱼线竟然没断！但是...\n`,
            `💥 咔嚓一声！鱼竿承受不住压力折断了！\n`,
            `😭 你的【${rodConfig.name}】...`,
          ]);

          return;
        }

        await e.reply(`⚡ 鱼线紧绷！勉强撑住了！${damageResult.msg}`);
      }

      // 首领只复用重量判定；通过后跳过普通鱼的难度判定，直接进入战斗。
      if (isBossFish(fish)) {
        await this.startFightingPhase(e, state, { boss: true });
        return;
      }

      // 重量判定通过后、困难度判定之前抽遭遇；护符和首领已由前面的分支排除。
      if (rollFishingEncounter(state, this.appconfig?.fishingEncounterChance)) {
        await this.startFishingEncounter(e, state, fishingManager);
      } else {
        await this.resumeFishingDifficulty(e, state, fishingManager);
      }
      return;
    }

    if (state.phase === FISHING_PHASE.difficultyCheck) {
      if (state.confirmTimer) {
        clearTimeout(state.confirmTimer);
        state.confirmTimer = null;
      }

      if (action === FISHING_ACTION.forcePull) {
        const updatedControl = getEffectiveRodControl(fishingManager, userId, state, rodMastery);
        const successRate = calculateForcePullSuccessRate(fishDifficulty, updatedControl);
        const isSuccess = Math.random() < successRate;

        if (!isSuccess) {
          const lineBreak = this.breakLineWithBlessing(state, fishingManager, userId, lineConfig);
          await this.finishFailedAttempt(e, state, { recordCatch: true, masteryGain: 1 });

          await e.reply([
            `💥 啪！用力过猛了！\n`,
            `😫 鱼挣脱了，大力没能出奇迹...\n`,
            lineBreak.saved
              ? `🌊 河神的祝福护住了【${lineConfig.name}】！`
              : `🧵 鱼线应声而断，失去了【${lineConfig.name}】`,
            formatShinyEscape(fish),
          ]);
          return;
        }

        await e.reply(`💪 强行拉了上来！`);
        await this.finishSuccess(e, state, fishingManager);
        return;
      }

      if (action === FISHING_ACTION.startTug) {
        await this.startFightingPhase(e, state);
        return;
      }

      return;
    }

    if (state.phase === FISHING_PHASE.fighting) {
      const updatedControl = getEffectiveRodControl(fishingManager, userId, state, rodMastery);
      const fishStateLabel = formatFishFightState(state.fishState);
      const bossFight = isBossFish(fish);
      const contextSeconds = bossFight ? Math.ceil(getBossFightTimeoutMs(fish) / 1000) + 5 : 65;

      if (action === FISHING_ACTION.attack) {
        if (!bossFight) {
          await e.reply("🐟 普通渔获没有血条，用「拉」和「溜」就能应对。", 10);
          this.setContext("handleFishing", true, contextSeconds, false);
          return;
        }

        if (state.bossHp <= 0) {
          await e.reply(
            `💫 【${fish.name}】已经失去反抗能力，不需要继续攻击；发送「拉」完成捕获。\n` +
            formatBossCombatStatus(state, fishingManager, userId),
          );
          this.setContext("handleFishing", true, contextSeconds, false);
          return;
        }

        const now = Date.now();
        const cooldownRemaining = getBossAttackCooldownRemaining(
          state.bossLastPlayerAttackAt,
          now,
        );
        if (cooldownRemaining > 0) {
          await e.reply(
            `⏳ 「攻」还在冷却，请等待 ${(cooldownRemaining / 1000).toFixed(1)} 秒。\n` +
            formatBossCombatStatus(state, fishingManager, userId),
          );
          this.setContext("handleFishing", true, contextSeconds, false);
          return;
        }

        state.bossLastPlayerAttackAt = now;
        state.fightingRounds += 1;
        // 「攻」只读取当前鱼竿实际控制力，不叠加钓鱼等级隐藏战力。
        const damage = rollBossPlayerDamage(updatedControl);
        state.bossHp = Math.max(0, state.bossHp - damage);

        if (state.bossHp <= 0 && state.bossAttackTimer) {
          clearTimeout(state.bossAttackTimer);
          state.bossAttackTimer = null;
        }
        if (state.bossHp <= 0 && state.distance <= 0) {
          await e.reply(`⚔️ 最后一击造成 ${damage} 点伤害，首领轰然倒下！`);
          await this.finishSuccess(e, state, fishingManager);
          return;
        }

        const defeatHint = state.bossHp <= 0
          ? "\n💫 首领已经失去反抗能力！继续用「拉」把它拖到岸边。"
          : `\n⏳ 「攻」进入${BOSS_PLAYER_ATTACK_COOLDOWN_MS / 1000}秒冷却，期间继续兼顾距离和张力。`;
        await e.reply(
          `⚔️ 你对【${fish.name}】造成 ${damage} 点伤害！\n` +
          formatBossCombatStatus(state, fishingManager, userId) +
          defeatHint,
        );
        this.setContext("handleFishing", true, contextSeconds, false);
        return;
      }

      if (action === FISHING_ACTION.pull) {
        state.fightingRounds++;

        // 首领的「拉」与普通精准溜鱼完全共用同一套数值，只额外拥有血条和「攻」。
        const effects = calculateNormalTugActionEffects({
          fishDifficulty,
          effectiveControl: updatedControl,
          pressure: state.normalTugPressure,
          stateId: state.fishState,
          action: FISHING_ACTION.pull,
        });

        state.distance -= effects.distanceEffect;
        state.tension += effects.tensionEffect;

        let damageHint = "";
        if (state.isOverweight) {
          const damageResult = applyRodDamage(fishingManager, userId, rodConfig, 1);
          damageHint = damageResult.msg;

          if (damageResult.isBroken) {
            await this.finishFailedAttempt(e, state, { recordCatch: true });
            await e.reply([
              `💥 鱼竿断了！\n`,
              `🎣 失去了【${rodConfig.name}】\n`,
              `❌ 溜鱼失败... 鱼跑掉了`,
            ]);
            return;
          }
        }

        if (state.tension >= 100) {
          const lineBreak = this.breakLineWithBlessing(state, fishingManager, userId, lineConfig);
          await this.finishFailedAttempt(e, state, { recordCatch: true, masteryGain: 1 });

          await e.reply([
            `💥 崩！\n`,
            `⚡ 线绷得太紧，鱼趁机挣脱了！\n`,
            `😓 下次记得适时放松哦...\n`,
            lineBreak.saved
              ? `🌊 河神的祝福护住了【${lineConfig.name}】！`
              : `🧵 鱼线断掉了，失去了【${lineConfig.name}】`,
            formatShinyEscape(fish),
          ]);
          return;
        }

        if (state.distance <= 0) {
          if (bossFight && state.bossHp > 0) {
            state.distance = 5;
            await e.reply(
              `🔱 已经把【${fish.name}】逼到岸边，但它仍有 ${state.bossHp} 点生命，猛地撑住了！\n` +
              `⚔️ 用「攻」削减生命，同时继续控制张力。\n` +
              formatBossCombatStatus(state, fishingManager, userId),
            );
            this.setContext("handleFishing", true, contextSeconds, false);
            return;
          }
          if (bossFight) {
            state.distance = 0;
            await e.reply(`🏆 成功击败并拖回了【${fish.name}】！`);
            await this.finishSuccess(e, state, fishingManager);
            return;
          }
          await e.reply(`🎉 成功把鱼拉上来了！溜了 ${state.fightingRounds} 回合！`);
          await this.finishSuccess(e, state, fishingManager);
          return;
        }

        if (state.distance >= 100) {
          await this.finishFailedAttempt(e, state, FIGHT_ESCAPE_SETTLEMENT_OPTIONS);
          await e.reply([
            bossFight ? `🌊 首领冲回了水域深处！\n` : `🌊 鱼跑得太远了！\n`,
            `👋 只能目送它离开了...\n`,
            bossFight ? `❌ 首领挑战失败` : `❌ 鱼逃走了`,
          ]);

          return;
        }

        if (bossFight) {
          await e.reply([
            `💪 用力一拉！首领状态：${fishStateLabel}\n`,
            `${formatBossCombatStatus(state, fishingManager, userId)}${damageHint}`,
          ]);
        } else {
          const distanceBar = createProgressBar(state.distance, 100, 10);
          const tensionBar = createProgressBar(state.tension, 100, 10);
          await e.reply([
            `💪 用力一拉！\n`,
            `🐟状态：${fishStateLabel}\n`,
            `📏 距离：${distanceBar}\n`,
            `⚡ 张力：${tensionBar}${damageHint}`,
          ]);
        }

        this.setContext("handleFishing", true, contextSeconds, false);
        return;
      }

      if (action === FISHING_ACTION.loosen) {
        state.fightingRounds++;

        const effects = calculateNormalTugActionEffects({
          fishDifficulty,
          effectiveControl: updatedControl,
          pressure: state.normalTugPressure,
          stateId: state.fishState,
          action: FISHING_ACTION.loosen,
        });

        state.tension = Math.max(0, state.tension - effects.tensionEffect);
        state.distance += effects.distanceEffect;

        if (state.distance >= 100) {
          await this.finishFailedAttempt(e, state, FIGHT_ESCAPE_SETTLEMENT_OPTIONS);
          await e.reply([
            bossFight ? `🌊 首领冲回了水域深处！\n` : `🌊 鱼跑得太远了！\n`,
            `👋 只能目送它离开了...\n`,
            bossFight ? `❌ 首领挑战失败` : `❌ 鱼逃走了`,
          ]);

          return;
        }

        if (bossFight) {
          await e.reply([
            `🌊 放松鱼线... 首领状态：${fishStateLabel}\n`,
            formatBossCombatStatus(state, fishingManager, userId),
          ]);
        } else {
          const distanceBar = createProgressBar(state.distance, 100, 10);
          const tensionBar = createProgressBar(state.tension, 100, 10);
          await e.reply([
            `🌊 放松鱼线...\n`,
            `🐟状态：${fishStateLabel}\n`,
            `📏 距离：${distanceBar}\n`,
            `⚡ 张力：${tensionBar}`,
          ]);
        }

        this.setContext("handleFishing", true, contextSeconds, false);
        return;
      }

      return;
    }
    } finally {
      fishingSessions.releaseAction(stateKey, state.id);
      await this.runPendingEncounterInput(stateKey, state.id);
    }
  }

  async resumeFishingDifficulty(e, state, fishingManager) {
    const stateKey = this.buildFishingStateKey(e.group_id, e.user_id);
    if (fishingSessions.get(stateKey) !== state || state.settled) return false;
    state.phase = FISHING_PHASE.difficultyCheck;
    const rodMastery = fishingManager.getRodMastery(e.user_id, state.rodConfig.id);
    const control = getEffectiveRodControl(fishingManager, e.user_id, state, rodMastery);
    if (state.fish.difficulty <= control) return this.finishSuccess(e, state, fishingManager);
    await e.reply([
      `😵 这条鱼劲好大！完全拉不动！\n`,
      `⚠️ 看来是条暴脾气的鱼！\n`,
      `📝 怎么处理？\n`,
      `  「强拉」- 大力出奇迹！\n`,
      `  「溜鱼」- 和它比拼耐力！`,
    ]);
    this.setContext("handleFishing", true, 30);
    state.confirmTimer = setTimeout(() => {
      void this.handleFishingTimeout(e, stateKey, state.id, {
        expectedPhase: FISHING_PHASE.difficultyCheck,
        message: "⏰ 犹豫太久... 鱼挣脱了！",
      });
    }, 30_000);
    return true;
  }

  async startFishingEncounter(e, state, fishingManager) {
    const stateKey = this.buildFishingStateKey(e.group_id, e.user_id);
    const previousPhase = state.phase;
    state.phase = FISHING_PHASE.encounterPreparing;
    for (const name of ["waitingTimer", "totalTimer", "confirmTimer", "fishStateTimer", "bossAttackTimer"]) {
      if (state[name]) clearTimeout(state[name]);
      state[name] = null;
    }
    this.setContext("handleFishing", true, 180, true);
    try {
      const { map, image } = await createFishingEncounterImage();
      if (fishingSessions.get(stateKey) !== state || state.settled) return false;
      await e.reply("🌊 水路遭遇！鱼钻进了复杂的水道，请按接下来的地图把它引到终点。\n⏱️ 图片发出后有 60 秒，必须恰好用完规定行动数，发送完整操作串，只有一次作答机会。");
      if (fishingSessions.get(stateKey) !== state || state.settled) return false;
      state.encounter = { map, attempt: null, inputReceived: false, pendingInput: null };
      state.phase = FISHING_PHASE.encounter;
      // 提醒发出后再发图，取得图片发送回执后才开始 60 秒计时。
      const receipt = await e.reply(segment.image(image));
      if (!receipt || receipt.status === "failed" || (receipt.retcode != null && Number(receipt.retcode) !== 0)) {
        throw new Error("遭遇图片发送未成功");
      }
      if (fishingSessions.get(stateKey) !== state || state.settled) return false;
      // 正式进入水路遭遇后取消完美收竿，经验与提示都只按遭遇奖励计算。
      // 生图或发送失败没有实际进入遭遇，继续保留原来的收竿判定。
      state.isPerfect = false;
      state.encounter.attempt = createEncounterAttempt(map, Date.now());
      this.setContext("handleFishing", true, ENCOUNTER_TIME_LIMIT_MS / 1000 + 5, true);
      state.encounterTimer = setTimeout(() => {
        void this.handleFishingTimeout(e, stateKey, state.id, {
          expectedPhase: FISHING_PHASE.encounter,
          timerName: "encounterTimer",
          message: "⏰ 水路遭遇超时，鱼逃走了！",
        });
      }, ENCOUNTER_TIME_LIMIT_MS);
    } catch (err) {
      logger.warn(`[钓鱼] 遭遇生成或发图失败，按原奖励收鱼: ${err.stack || err}`);
      if (fishingSessions.get(stateKey) !== state || state.settled) return false;
      state.encounter = null;
      state.phase = previousPhase;
      // 基础设施故障不能算玩家答错；已抽过遭遇，不会再次生成。
      return this.resumeFishingDifficulty(e, state, fishingManager);
    }
    await this.runPendingEncounterInput(stateKey, state.id);
    return true;
  }

  async runPendingEncounterInput(stateKey, sessionId) {
    const state = fishingSessions.get(stateKey);
    if (!state || state.id !== sessionId || state.phase !== FISHING_PHASE.encounter ||
        !state.encounter?.attempt || !state.encounter.pendingInput ||
        !fishingSessions.claimAction(stateKey, sessionId)) return false;
    const { event: e, input, receivedAt } = state.encounter.pendingInput;
    state.encounter.pendingInput = null;
    try {
      return await eventStorage.run(e, async () => {
        // 客户端已看到图片但发送回执尚未返回时收到的答案按 0 秒处理。
        const result = submitEncounterAttempt(state.encounter.attempt, input, Math.max(receivedAt, state.encounter.attempt.startedAt));
        if (state.encounterTimer) clearTimeout(state.encounterTimer);
        state.encounterTimer = null;
        if (!result.success) {
          const settled = await this.finishFailedAttempt(e, state);
          if (settled) await e.reply(`🌊 水路遭遇失败：${result.reason}，鱼逃走了！${formatShinyEscape(state.fish)}`, false, true);
          return settled;
        }
        state.encounterResult = result;
        return this.resumeFishingDifficulty(e, state, new FishingManager(e.group_id));
      });
    } finally {
      fishingSessions.releaseAction(stateKey, sessionId);
    }
  }

  async finishFailedAttempt(e, state, { recordCatch = null, masteryGain = 0 } = {}) {
    const groupId = e.group_id;
    const userId = e.user_id;
    const stateKey = this.buildFishingStateKey(groupId, userId);
    const recordEncounter = recordCatch == null
      ? shouldRecordFishEncounter(state)
      : Boolean(recordCatch);
    if (!fishingSessions.beginSettlement(stateKey, state.id)) return false;

    try {
      const settlement = new FishingSettlementService(e);
      const result = state.fish?.isFortuneBag
        ? state.fortuneBagManager.settle({
          bagId: state.fish.fortuneBagId, sessionId: state.id, success: false,
          rodId: state.rodConfig?.id, masteryGain,
        })
        : settlement.settleAttempt({
        sessionId: state.id,
        fishId: state.fish?.id,
        success: false,
        earnings: 0,
        rodId: state.rodConfig?.id,
        masteryGain,
        recordCatch: recordEncounter,
      });
      if (!result.success && result.reason !== "duplicate") {
        logger.warn(`[钓鱼] 失败结算未完成: ${result.reason}`);
      }
      const debtMsg = formatGhostDebtSettlement(result);
      if (debtMsg) await e.reply(debtMsg.trimEnd(), false, true);
    } catch (err) {
      logger.error(`[钓鱼] 失败结算异常: ${err.stack || err}`);
    } finally {
      this.finish("handleFishing", true);
      try {
        await this.setCooldownAndIncrement(
          groupId,
          userId,
          state.hasTimeSand ? FISHING_TIME_SAND_COOLDOWN_SECONDS : FISHING_COOLDOWN_SECONDS,
        );
      } catch (err) {
        logger.error(`[钓鱼] 写入冷却失败: ${err.stack || err}`);
      } finally {
        if (state.cleanup) state.cleanup();
      }
    }
    return true;
  }

  async setCooldownAndIncrement(
    groupId,
    userId,
    cooldownSeconds = FISHING_COOLDOWN_SECONDS,
  ) {
    const cooldownKey = `sakura:fishing:cooldown:${groupId}:${userId}`;
    const dailyKey = `sakura:economy:daily_fishing_count:${groupId}:${userId}`;
    const now = Date.now();
    return await completeFishingAttempt(redis, {
      cooldownKey,
      dailyKey,
      nowSeconds: Math.floor(now / 1000),
      cooldownSeconds,
      dailyTtlSeconds: secondsUntilNextShanghaiDay(now),
    });
  }

  destroy() {
    dataCleanupGuards.delete(this.dataCleanupGuard);
    for (const [stateKey, state] of fishingSessions.entries()) {
      this.cleanupFishingSession(stateKey, state.id);
    }
    void closeFishingEncounterBrowser();
    super.destroy();
  }

  async applyNightmareEffect({
    e,
    state,
    fishingManager,
    economyManager,
    expGain,
  }) {
    const { fish, rodConfig } = state;
    const effect = fish.nightmare_effect || {};
    // 只放大本次新施加的惩罚；易伤自身不叠加，也不重算已有减益。
    const vulnerable = fishingManager.getNightmareStatus(e.user_id).vulnerable;
    const multiplier = effect.type !== "vulnerability" && vulnerable ? 2 : 1;
    const normalizePenalty = (value) => Math.max(
      1,
      Math.round(Number(value)),
    );
    let rodBroken = false;
    // 放贷这一竿不能立刻计息，否则玩家还没机会还就已经欠更多。
    let ghostLoanIssued = false;
    const fallbackRodDamage = (amount, prefix) => {
      const damage = normalizePenalty(amount) * multiplier;
      const result = applyRodDamage(fishingManager, e.user_id, rodConfig, damage);
      rodBroken ||= result.isBroken;
      return `${prefix}${result.msg}`;
    };
    let message = "💥 这是一个噩梦般的生物！";

    switch (effect.type) {
      case "vulnerability": {
        const result = fishingManager.applyNightmareVulnerability(e.user_id);
        message = result.applied
          ? "🪞 裂魂怨灵在你身上留下魂裂！此后遭遇其他噩梦时，其惩罚效果翻倍。"
          : "🪞 魂裂仍未愈合，易伤持续生效！";
        break;
      }

      case "rod_damage": {
        message = fallbackRodDamage(
          effect.amount || 20,
          "💥 它疯狂挣扎，严重损坏了你的鱼竿！",
        );
        break;
      }

      case "rod_damage_percent": {
        const { maxDurability } = fishingManager.getRodDurabilityInfo(e.user_id, rodConfig.id);
        const damage = calculateRodPercentDamage(maxDurability, effect.ratio);
        message = fallbackRodDamage(
          damage,
          multiplier > 1
            ? `🦈 骸骨鲨啃蚀鱼竿，损失 ${damage * multiplier} 点耐久！`
            : `🦈 骸骨鲨啃蚀鱼竿，损失最大耐久的 ${Math.round(effect.ratio * 100)}%！`,
        );
        break;
      }

      case "steal_coins_flat": {
        const currentCoins = economyManager.getCoins(e);
        if (currentCoins <= 0) {
          message = fallbackRodDamage(
            effect.fallback_rod_damage || 20,
            "💸 它想偷你的钱，却发现你身无分文，恼羞成怒地攻击了鱼竿！",
          );
          break;
        }
        const min = Math.max(1, Math.floor(Number(effect.min) || 1));
        const max = Math.max(min, Math.floor(Number(effect.max) || min));
        const baseAmount = Math.min(_.random(min, max), currentCoins);
        const stolenAmount = Math.min(normalizePenalty(baseAmount) * multiplier, currentCoins);
        economyManager.reduceCoins(e, stolenAmount, {
          type: "支出",
          note: `钓鱼事件：${fish.name}`,
        });
        message = `💸 趁你手忙脚乱之时，它偷走了你 ${stolenAmount} 樱花币！`;
        break;
      }

      case "steal_coins_percent": {
        const currentCoins = economyManager.getCoins(e);
        if (currentCoins <= 0) {
          message = fallbackRodDamage(
            effect.fallback_rod_damage || 20,
            "🌑 它想吞噬你的财富，却发现你空空如也，愤怒地破坏了鱼竿！",
          );
          break;
        }
        const minPercent = Math.max(1, Math.floor(Number(effect.min_percent) || 1));
        const maxPercent = Math.max(minPercent, Math.floor(Number(effect.max_percent) || minPercent));
        const percent = _.random(minPercent, maxPercent);
        const baseAmount = Math.max(1, Math.min(currentCoins, Math.round(currentCoins * percent / 100)));
        const stolenAmount = Math.min(normalizePenalty(baseAmount) * multiplier, currentCoins);
        economyManager.reduceCoins(e, stolenAmount, {
          type: "支出",
          note: `钓鱼事件：${fish.name}`,
        });
        message = `🌑 它按 ${percent}% ${multiplier > 1 ? "的双倍金额" : ""}吞噬你的财富……你丢失了 ${stolenAmount} 樱花币！`;
        break;
      }

      case "curse": {
        // 再遇骷髅追加本次诅咒层数，并恢复每竿 +1；易伤不放大逐竿累加。
        const total = fishingManager.addNightmareCurseLayers(e.user_id, (effect.layers || 1) * multiplier);
        message = `☠️ 诅咒附身！噩梦诅咒缠上了你，当前 ${total} 层。此后每抛一竿层数 +1，钓到其他噩梦后停止叠加`;
        break;
      }

      case "nightmare_weight_multiplier": {
        const result = fishingManager.applyBrideNightmareMultiplier(
          e.user_id,
          (effect.multiplier || 2) ** multiplier,
        );
        message = `💍 溺水花嫁留下了印记，当前 ${getBrideMarkLayers(result.total)} 层，` +
          `噩梦抽取权重变为 ${result.total} 倍。`;
        break;
      }

      case "steal_bait": {
        const result = fishingManager.convertHighestQualityBaitsToWorms(e.user_id, multiplier);
        if (result.total > 0) {
          const swapped = result.converted.map(({ bait, count }) => `【${bait.name}】×${count}`);
          message = `🐒 水猴把${swapped.join("、")}全部调包成了蚯蚓 ×${result.total}！`;
        } else {
          message = fallbackRodDamage(
            effect.fallback_rod_damage || 20,
            result.onlyWorms
              ? "🐒 水猴发现饵盒里只有蚯蚓，恼怒地抓伤了鱼竿！"
              : "🐒 水猴翻了个空饵盒，恼怒地抓伤了鱼竿！",
          );
        }
        break;
      }

      case "blindness": {
        const result = fishingManager.addBlindnessLayers(e.user_id, multiplier);
        message = `🌫️ 捞尸人的迷雾遮住了双眼，致盲增加 ${multiplier} 层，当前 ${result.layers} 层！` +
          `\n👁️ 此后收竿命中率 ${Number((result.hitRate * 100).toFixed(2))}%。`;
        break;
      }

      case "ghost_debt": {
        // 放贷当竿不计息，欠款达到阈值时由统一结算清债并叠加抽成印记。
        const principal = normalizePenalty(effect.amount || GHOST_DEBT_PRINCIPAL);
        economyManager.addCoins(e, principal, {
          type: "收入",
          note: `钓鱼事件：${fish.name}`,
        });
        const debtAdded = principal * multiplier;
        const result = fishingManager.addGhostDebt(e.user_id, debtAdded);
        ghostLoanIssued = true;
        message = `🚢 幽灵船塞给你一张亡者船票：到手 ${principal} 樱花币，` +
          `新增欠款 ${debtAdded} 樱花币，当前共欠 ${result.total} 樱花币。` +
          `\n💰 还清前，垂钓所得会全额抵债。` +
          `\n📈 从下一竿起，每竿未清部分涨到 ${GHOST_DEBT_INTEREST_RATE} 倍。` +
          `\n⏳ 放贷当竿不清算，下一竿先还款、再计息，最后判断是否转成印记。` +
          `\n🩸 滚到${GHOST_DEBT_MARK_THRESHOLD}仍未还清就勾销债务，代价是垂钓所得永远被抽走10%`;
        break;
      }

      case "deep_pressure": {
        const layers = normalizePenalty(effect.layers || 1) * multiplier;
        const result = fishingManager.addDeepPressureLayers(e.user_id, layers);
        message = `🔔 潜水钟敲响，施加 ${result.added} 层深压，当前 ${result.total} 层！`;
        break;
      }

      case "devour_inventory": {
        const devoured = [];
        const shopManager = new ShopManager();
        for (let index = 0; index < multiplier; index++) {
          const result = fishingManager.devourRandomInventoryItem(e.user_id);
          if (!result) break;
          // 背包删除已清理装备及竿状态，结算时也不能重新写入丢失鱼竿的熟练度。
          rodBroken ||= result.itemId === rodConfig.id;
          const item = shopManager.findItemById(result.itemId) || shopManager.findItemByName(result.itemId);
          devoured.push(`【${item?.name || result.itemId}】×1`);
        }
        if (devoured.length > 0) {
          message = `🌑 食星之影吞掉了${devoured.join("、")}！`;
        }
        break;
      }

      default:
        break;
    }

    if (multiplier > 1) message = `🪞 易伤生效，本次惩罚翻倍！\n${message}`;
    return { message, expGain, rodBroken, ghostLoanIssued };
  }

  async finishSuccess(e, state, fishingManager) {
    const groupId = e.group_id;
    const userId = e.user_id;
    const stateKey = this.buildFishingStateKey(groupId, userId);
    const { fish, rodConfig, lineConfig } = state;

    if (fishingSessions.get(stateKey) !== state || state.settled) return false;
    if ([FISHING_PHASE.encounterPreparing, FISHING_PHASE.encounter].includes(state.phase) && !state.encounterResult?.success) return false;

    // 鱼贩价达到 200 的普通渔获有概率碰上收藏家：先谈价，谈完（成交、走人或超时）再回到这里结算。
    if (!state.collector && canMeetCollector(fish) && rollCollectorEncounter()) {
      if (await this.startCollectorDeal(e, state, fishingManager)) return true;
    }

    if (!fishingSessions.beginSettlement(stateKey, state.id)) return false;
    this.finish("handleFishing", true);

    const rarity = RARITY_CONFIG[fish.rarity] || { color: "⚪", level: 0 };
    const fishWeight = fish.actualWeight;
    const isShiny = Boolean(fish.isShiny);
    // 异色优先取虹光/金色图；生成失败则回退原图。图片资源缺失时不带图，避免整条消息发送失败
    let fishImagePath = null;
    if (isShiny) {
      try {
        fishImagePath = await getShinyFishImagePath(fish.id);
      } catch (err) {
        logger.warn(`[钓鱼] 生成异色图失败，回退原图: ${err.message}`);
      }
    }
    if (!fishImagePath) fishImagePath = getFishImagePath(fish.id);
    const fishImageSegment = fs.existsSync(fishImagePath)
      ? segment.image(`file:///${fishImagePath}`)
      : "";
    const shinyNameTag = isShiny ? "🌈异色·" : "";
    const economyManager = new EconomyManager(e);
    const settlement = new FishingSettlementService(e);
    const isPerfect = Boolean(state.isPerfect);
    const bossVictory = isBossFish(fish);
    const bossReward = bossVictory ? calculateBossCatchReward(fish) : null;
    // 首领奖励独立于普通收益链：只允许异色 ×4，不吃其余经验加成。
    let expGain = bossVictory
      ? bossReward.expGain
      : Math.max(1, Math.round(
        rollFishExp(fish.rarity) *
        (isPerfect ? PERFECT_EXP_MULTIPLIER : 1) *
        (state.hasMonsterBait ? 3 : 1) *
        (isShiny ? SHINY_EXP_MULTIPLIER : 1) *
        (state.environment?.expMultiplier || 1),
      ));
    // 噩梦和宝藏也触发遭遇，但只增加经验；首领不会触发。
    const encounterMultiplier = !bossVictory && state.encounterResult?.success ? state.encounterResult.multiplier : 1;
    expGain = applyEncounterReward(expGain, encounterMultiplier);
    const encounterMsg = bossVictory ? "" : formatEncounterSuccess(state.encounterResult, {
      coins: fish.rarity !== "噩梦" && fish.rarity !== "宝藏" && !fish.isTreasure,
    });
    const weatherTag = Array.isArray(fish.weather) && fish.weather.length > 0
      ? `（${fish.weather.map((name) => `${WEATHER_CONFIG[name]?.emoji || ""}${name}`).join("/")}限定）`
      : "";

    try {
      if (fish.isFortuneBag) {
        const result = state.fortuneBagManager.settle({
          bagId: fish.fortuneBagId, sessionId: state.id, success: true,
          rodId: rodConfig.id, expGain, locationId: state.locationId,
        });
        if (!result.success) throw new Error(`福袋结算失败：${result.reason}`);
        const message = `🌊 鱼线拖出一只鼓鼓的福袋，袋口一松，樱花币叮当落下。\n🧧 ${fish.name}${fish.description ? `：${fish.description}` : ""}`;
        const bagStatus = result.ended ? "福袋已消失"
          : result.ownCatch ? "福袋已重置并回池" : "福袋已回池";
        const rewardMessage = `\n💰 获得 ${result.amount} 樱花币，${bagStatus}。${formatGhostDebtSettlement(result)}`;
        const reply = fish.image ? [message + "\n", segment.image(fish.image), rewardMessage] : [message + rewardMessage];
        if (result.wealthBuff) reply.push("\n🧧 财神降临！", segment.at(result.ownerId),
          ` 接下来35分钟，钓鱼收益 +${result.wealthBuff.bonus} 樱花币。`);
        await e.reply(reply);
        return true;
      }
      if (fish.rarity === "噩梦") {
        if (fish.nightmare_effect?.type !== "curse") {
          fishingManager.stopNightmareCurseAccrual(userId);
        }
        // 深渊猎手每次独立判定完整免疫；未触发时照常结算断线与噩梦效果。
        const immunity = fishingManager.rollNightmareImmunity(userId);
        const immunityTriggered = Boolean(immunity.immune);
        const lineSaved = immunityTriggered || Boolean(state.hasRiverBless);
        if (!lineSaved) {
          fishingManager.breakLine(userId, lineConfig.id);
        }

        const effectResult = immunityTriggered
          ? {
            message: "🛡️ 本次噩梦的伤害、偷取与附加状态全部未生效。",
            expGain,
            rodBroken: false,
            ghostLoanIssued: false,
          }
          : await this.applyNightmareEffect({
            e,
            state,
            fishingManager,
            economyManager,
            expGain,
          });
        const punishmentMsg = effectResult.message;
        expGain = effectResult.expGain;

        // 河神（而非猎魔守护）挡下噩梦断线时，同样把鱼线折现补偿——噩梦的惩罚照旧生效。
        const riverBlessSaved = !immunityTriggered && Boolean(state.hasRiverBless);
        const refundMsg = riverBlessSaved
          ? this.grantRiverBlessRefund(e, state, fishingManager)
          : "";
        const lineResultMsg = lineSaved
          ? (immunityTriggered
            ? `🗡️ 猎魔守护完全隔绝了这次噩梦，鱼线安然无恙！\n`
            : `🌊 河神的祝福护住了鱼线！${refundMsg}\n`)
          : `💥 崩！鱼线被扯断了！\n🧵 失去了【${lineConfig.name}】\n`;
        const settleResult = settlement.settleAttempt({
          sessionId: state.id,
          fishId: fish.id,
          success: true,
          earnings: 0,
          rodId: effectResult.rodBroken ? null : rodConfig.id,
          masteryGain: 1,
          expGain,
          weight: fish.actualWeight,
          accrueGhostInterest: !effectResult.ghostLoanIssued,
          ghostLoanIssued: effectResult.ghostLoanIssued,
        });
        const dexProgress = getDexProgress(fishingManager, userId, settleResult);

        await e.reply([
          `😱 钓到了... 糟糕！是【${fish.name}】！\n`,
          fishImageSegment,
          `📝 ${fish.description}\n`,
          `📊 稀有度：${rarity.color}${fish.rarity}${weatherTag}\n`,
          encounterMsg,
          lineResultMsg,
          // 高利贷结算段自带尾换行、formatCatchTail 自带首换行，若无结算段直接相接会多出空行。
          punishmentMsg +
            (() => {
              const ghostSettle = formatGhostDebtSettlement(settleResult).replace(/\n+$/, "");
              return ghostSettle ? "\n" + ghostSettle : "";
            })() +
            formatCatchTail(expGain, isPerfect, settleResult, dexProgress),
        ]);
        return true;
      }

      // 宝藏稀有度渔获＝钓点专属宝箱，整箱放进背包，之后用「#开宝箱」开启
      if (fish.isTreasure || fish.rarity === "宝藏") {
        const addResult = settlement.settleInventoryCatch({
          sessionId: state.id,
          fishId: fish.id,
          rodId: rodConfig.id,
          expGain,
          weight: fish.actualWeight,
        });
        const dexProgress = getDexProgress(fishingManager, userId, addResult);
        const newMastery = fishingManager.getRodMastery(userId, rodConfig.id);

        await e.reply([
          `🎉 钓到了【${fish.name}】！\n`,
          fishImageSegment,
          `📝 ${fish.description}\n`,
          `📊 稀有度：${rarity.color}${fish.rarity}${weatherTag}\n`,
          `📈 熟练度：${newMastery}\n`,
          encounterMsg,
          `🗝️ 宝箱已放入背包，发送「#开宝箱」开启它！${formatCatchTail(expGain, isPerfect, addResult, dexProgress)}`,
        ]);
        return true;
      }

      // 首领金币只由自身重量偏差决定；普通渔获走完整收益加成链，碰上收藏家时沿用谈价前算好的那份。
      const pricing = bossVictory
        ? { buffMultiplier: 1, merchantMultiplier: 1, wealthBonus: 0, finalPrice: applyEncounterReward(Math.round(bossReward.earnings), 1) }
        : state.coinPricing || await this.computeCoinCatchPrice(e, state, fishingManager);
      const { buffMultiplier, merchantMultiplier, wealthBonus } = pricing;
      const collectorDeal = bossVictory ? null : state.collectorDeal || null;
      const finalPrice = collectorDeal ? collectorDeal.amount : pricing.finalPrice;
      const collectorTag = !collectorDeal ? "" : collectorDeal.outcome === "walkaway" ? "（鱼贩压价）" : "（收藏家）";

      const bossTier = bossVictory ? getBossChallengeTierOfFish(fish) : null;
      const bossTierTag = bossTier?.level > 0 ? `（${bossTier.name}）` : "";
      const settleResult = settlement.settleCoinCatch({
        sessionId: state.id,
        fishId: fish.id,
        earnings: finalPrice,
        rodId: rodConfig.id,
        note: `钓鱼出售 ${isShiny ? "异色·" : ""}${fish.name}${bossTierTag}${collectorTag}`,
        expGain,
        weight: fish.actualWeight,
        shiny: isShiny,
        rewardItemId: bossReward?.rewardItemId || null,
        rewardItemCount: bossReward?.rewardItemCount || 0,
        bossTierLevel: bossTier?.level ?? null,
      });
      const dexProgress = getDexProgress(fishingManager, userId, settleResult);
      const newMastery = fishingManager.getRodMastery(userId, rodConfig.id);

      let priceBoostMsg = "";
      if (!bossVictory) {
        try {
          // 被钓中是 1.5、手动引爆是 1.25，播报要跟着实际生效的倍率走。
          const activeMultiplier = await fishingManager.getFishPriceMultiplier(state.locationId);
          if (activeMultiplier > 1) {
            priceBoostMsg = `😱 鱼雷恐慌中，鱼价×${activeMultiplier}！\n`;
          }
        } catch (err) {
          logger.warn(`[钓鱼] 获取鱼雷鱼价状态失败: ${err.message}`);
        }
      }

      const wealthMsg = wealthBonus > 0 ? `🧧 财神加成：+${wealthBonus} 樱花币！\n` : "";
      let buffMsg = "";
      if (buffMultiplier > 1) {
        buffMsg += `✨ 金币加成：×${buffMultiplier}！\n`;
      }

      let merchantMsg = "";
      if (merchantMultiplier > 1) {
        const bonusPercent = Math.round((merchantMultiplier - 1) * 100);
        merchantMsg = `💰 商人加成：+${bonusPercent}%！\n`;
      }

      const shinyMsg = isShiny
        ? `🌈 异色${bossVictory ? "首领" : "个体"}！金币 ×${SHINY_PRICE_MULTIPLIER}、经验 ×${SHINY_EXP_MULTIPLIER}！\n`
        : "";

      const rewardChest = bossVictory
        ? new ShopManager().findItemById(settleResult.rewardItemId)
        : null;
      const bossCoinStolen = bossVictory ? Math.max(0, Number(state.bossCoinStolen) || 0) : 0;
      // 普通首通看图鉴是否新收录，更高档位看结算是否刷新了最高档。
      const firstTierClear = bossVictory &&
        (bossTier.level > 0 ? settleResult.bossTierRaised : settleResult.newlyRecorded);
      const nextTier = firstTierClear ? getBossChallengeTierByLevel(bossTier.level + 1) : null;
      const tierClearMsg = firstTierClear
        ? `🏅 首次通关【${bossTier.name}】${nextTier ? `，已解锁【${nextTier.name}】：发送「#挑战首领 ${nextTier.name}」` : "，当前钓点首领已全部通关"}\n`
        : "";
      const bossRewardMsg = bossVictory
        ? `${bossCoinStolen > 0 ? `💸 本场被摸走 ${bossCoinStolen} 樱花币\n` : ""}🗝️ 当地宝箱：【${rewardChest?.name || settleResult.rewardItemId}】×${settleResult.rewardItemCount} 已放入背包\n${tierClearMsg}`
        : "";

      // 谈价结果单独发一条，渔获卡片里只留最终价值；谈完才揭晓他是哪种性格。
      const collectorName = collectorDeal
        ? `收藏家（${getCollectorPersonality(state.collector?.personality).name}）`
        : "";
      const collectorMsg = !collectorDeal ? ""
        : collectorDeal.outcome === "walkaway"
          ? `💢 ${formatCollectorReject(collectorDeal.ask, collectorDeal.hint)}${collectorName}拂袖而去，【${shinyNameTag}${fish.name}】只能压价卖给鱼贩：${finalPrice} 樱花币（原价 ${pricing.finalPrice}）`
          : collectorDeal.outcome === "timeout"
            ? `🎩 你没吭声，${collectorName}按开价 ${finalPrice} 樱花币买走了【${shinyNameTag}${fish.name}】（原价 ${pricing.finalPrice}）`
            : `🎩 成交！【${shinyNameTag}${fish.name}】卖给了${collectorName}：${finalPrice} 樱花币（原价 ${pricing.finalPrice}）`;

      const debtPenaltyMsg = settleResult.markDeducted > 0
        ? `🩸 亡者抽成先拿走 ${settleResult.markDeducted}：${settleResult.grossEarnings} → ${settleResult.earningsAfterMark}\n`
        : "";
      const debtMsg = formatGhostDebtSettlement(settleResult);
      const earningsMsg = settleResult.markDeducted > 0 || settleResult.debtPaid > 0
        ? `💰 价值：${finalPrice} 樱花币｜实际到账：${settleResult.earnings} 樱花币`
        : `💰 价值：${finalPrice} 樱花币`;

      const resultMsg = [
        bossVictory
          ? `🏆 单人讨伐成功！击败了${state.locationId ? "当前钓点的" : ""}首领【${shinyNameTag}${fish.name}】${bossTierTag}！\n`
          : `🎉 钓到了【${shinyNameTag}${fish.name}】！\n`,
        fishImageSegment,
        `📝 ${fish.description}\n`,
        bossVictory
          ? `🔱 类型：钓点首领｜🌀 ${fish.boss_mechanic.name}\n`
          : `📊 稀有度：${rarity.color}${fish.rarity}${weatherTag}\n`,
        `⚖️ 重量：${fishWeight}\n`,
        bossVictory
          ? `🎮 玩家操作：${state.fightingRounds} 次｜承受反击：${state.bossAttackRounds || 0} 次\n`
          : "",
        `📈 熟练度：${newMastery}\n`,
        shinyMsg,
        wealthMsg,
        priceBoostMsg,
        buffMsg,
        merchantMsg,
        encounterMsg,
        bossRewardMsg,
        debtPenaltyMsg,
        debtMsg,
        `${earningsMsg}${formatCatchTail(expGain, isPerfect, settleResult, dexProgress)}`,
      ];
      if (collectorMsg) {
        try {
          await e.reply(collectorMsg);
        } catch (err) {
          logger.warn(`[钓鱼] 收藏家结果发送失败: ${err.message}`);
        }
      }
      await e.reply(resultMsg);
      return true;
    } finally {
      try {
        await this.setCooldownAndIncrement(
          groupId,
          userId,
          state.hasTimeSand ? FISHING_TIME_SAND_COOLDOWN_SECONDS : FISHING_COOLDOWN_SECONDS,
        );
      } catch (err) {
        logger.error(`[钓鱼] 写入冷却失败: ${err.stack || err}`);
      } finally {
        if (state.cleanup) state.cleanup();
      }
    }
  }

  // 普通渔获卖给鱼贩的全部金额：鱼价 ×异色 + 财神，再乘金币卡/怪物诱饵、商人与遭遇倍率。
  async computeCoinCatchPrice(e, state, fishingManager) {
    const { fish } = state;
    const price = await calculateFishPrice(
      fish,
      fishingManager,
      state.environment?.priceMultiplier || 1,
      state.locationId,
    );
    const buffMultiplier = await this.getFishSellBuffMultiplier(e.group_id, e.user_id, state);
    const merchantMultiplier = fishingManager.getMerchantCoinMultiplier(e.user_id);
    const shinyMultiplier = fish.isShiny ? SHINY_PRICE_MULTIPLIER : 1;
    // 普通有价鱼及垃圾享受财神加钱，零价值垃圾同样参与后续金币倍率。
    const wealthBonus = !fish.isTorpedo && (fish.rarity === "垃圾" || (fish.base_price > 0 && price > 0))
      ? (state.wealthBonus || 0) : 0;
    const encounterMultiplier = state.encounterResult?.success ? state.encounterResult.multiplier : 1;
    // 异色属于鱼本身的价格，先乘异色再加财神，财神金额不吃异色倍率。
    const finalPrice = applyEncounterReward(
      Math.round((price * shinyMultiplier + wealthBonus) * buffMultiplier * merchantMultiplier),
      encounterMultiplier,
    );
    return { buffMultiplier, merchantMultiplier, wealthBonus, finalPrice };
  }

  // 鱼已到手但不结算：停掉钓鱼阶段的计时器，报出收藏家的开价，等玩家回复。
  async startCollectorDeal(e, state, fishingManager) {
    const stateKey = this.buildFishingStateKey(e.group_id, e.user_id);
    const pricing = await this.computeCoinCatchPrice(e, state, fishingManager);
    if (fishingSessions.get(stateKey) !== state || state.settled) return false;
    // 价格不够就照常结算，算好的价格留给结算沿用。
    state.coinPricing = pricing;
    if (!isCollectorPriceEnough(pricing.finalPrice)) return false;

    for (const timerName of ["waitingTimer", "totalTimer", "confirmTimer", "fishStateTimer", "bossAttackTimer", "encounterTimer"]) {
      if (state[timerName]) clearTimeout(state[timerName]);
      state[timerName] = null;
    }
    state.collector = createCollectorDeal(pricing.finalPrice);
    state.phase = FISHING_PHASE.collector;

    const { fish } = state;
    const rarity = RARITY_CONFIG[fish.rarity];
    const deal = state.collector;
    try {
      await e.reply(
        `🎩 刚把【${fish.isShiny ? "🌈异色·" : ""}${fish.name}】拖上岸，一位收藏家就凑了过来。\n` +
        `📊 ${rarity.color}${fish.rarity}｜⚖️ 重量 ${fish.actualWeight}\n` +
        `💬「${deal.line}」\n` +
        `📝 回复「成交」，或「还价 金额」。\n` +
        `⏰ ${COLLECTOR_TIMEOUT_MS / 1000} 秒不回，按他的开价成交。`,
      );
    } catch (err) {
      // 开价没发出去就不谈了，按鱼贩价正常结算。
      logger.warn(`[钓鱼] 收藏家开价发送失败，按鱼贩价结算: ${err.message}`);
      return false;
    }
    this.armCollectorTimer(e, state);
    return true;
  }

  armCollectorTimer(e, state) {
    const stateKey = this.buildFishingStateKey(e.group_id, e.user_id);
    if (state.confirmTimer) clearTimeout(state.confirmTimer);
    this.setContext("handleFishing", true, Math.ceil(COLLECTOR_TIMEOUT_MS / 1000) + 5);
    state.confirmTimer = setTimeout(() => {
      void eventStorage.run(e, () => this.handleCollectorTimeout(e, stateKey, state.id));
    }, COLLECTOR_TIMEOUT_MS);
  }

  async handleCollectorAction(e, state, fishingManager, action, msg) {
    const deal = state.collector;
    if (action === FISHING_ACTION.acceptOffer) {
      return this.closeCollectorDeal(e, state, fishingManager, { outcome: "accepted", amount: deal.offer });
    }
    const ask = parseCollectorAsk(msg);
    const result = resolveCollectorCounter(deal, ask);
    if (result.outcome === "invalid") return false;
    if (result.outcome === "accepted" || result.outcome === "walkaway") {
      return this.closeCollectorDeal(e, state, fishingManager, { ...result, ask });
    }
    deal.rejections = result.rejections;
    await e.reply(
      `💬 ${formatCollectorReject(ask, result.hint)}他还是只出 ${deal.offer} 樱花币。\n` +
      `⚠️ 再被拒 ${result.remaining} 次他就走了。回复「成交」或继续「还价 金额」，` +
      `${COLLECTOR_TIMEOUT_MS / 1000} 秒不回按 ${deal.offer} 成交。`,
    );
    this.armCollectorTimer(e, state);
    return true;
  }

  closeCollectorDeal(e, state, fishingManager, deal) {
    if (state.confirmTimer) clearTimeout(state.confirmTimer);
    state.confirmTimer = null;
    state.collectorDeal = deal;
    return this.finishSuccess(e, state, fishingManager);
  }

  async handleCollectorTimeout(e, stateKey, sessionId) {
    const state = fishingSessions.get(stateKey);
    if (!state || state.id !== sessionId || state.phase !== FISHING_PHASE.collector) return false;
    if (!fishingSessions.claimAction(stateKey, sessionId)) {
      // 正赶上在处理玩家刚发的还价，稍后再看。
      state.confirmTimer = setTimeout(() => {
        void eventStorage.run(e, () => this.handleCollectorTimeout(e, stateKey, sessionId));
      }, 1000);
      return false;
    }
    try {
      state.confirmTimer = null;
      return await this.closeCollectorDeal(e, state, new FishingManager(e.group_id), {
        outcome: "timeout",
        amount: state.collector.offer,
      });
    } catch (err) {
      logger.error(`[钓鱼] 收藏家超时成交失败: ${err.stack || err}`);
      return false;
    } finally {
      fishingSessions.releaseAction(stateKey, sessionId);
    }
  }

  async getFishSellBuffMultiplier(groupId, userId, buffSnapshot = null) {
    if (buffSnapshot) {
      return (buffSnapshot.hasDoubleCoin ? 2 : 1) *
        (buffSnapshot.hasMonsterBait ? 3 : 1);
    }

    const multiplierKeys = [
      `sakura:fishing:buff:item_card_double_coin:${groupId}:${userId}`,
      `sakura:fishing:buff:item_bait_monster:${groupId}:${userId}`,
    ];
    try {
      const [doubleCoin, monsterBait] = await Promise.all(
        multiplierKeys.map((key) => redis.get(key)),
      );
      return (doubleCoin ? 2 : 1) * (monsterBait ? 3 : 1);
    } catch (err) {
      logger.warn(`[钓鱼] 获取金币加成失败，按原价结算: ${err.message}`);
    }
    return 1;
  }

  fishingGuide = Command(/^#?钓鱼攻略$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;

    const lockKey = `sakura:fishing:guide:send:${e.group_id}`;
    const lockToken = randomUUID();
    let lockAcquired = false;
    const guideEntries = FISHING_GUIDE_IMAGES.map((entry) => ({
      ...entry,
      imagePath: getFishingGuideImagePath(entry.filename),
    }));

    try {
      lockAcquired = await acquireRedisLock(
        redis,
        lockKey,
        lockToken,
        FISHING_GUIDE_LOCK_TTL_SECONDS,
      );
      if (!lockAcquired) {
        logger.info(`[钓鱼攻略] 群 ${e.group_id} 正在发送攻略，本次重复指令已忽略`);
        return true;
      }

      const missing = guideEntries.filter((entry) => !fs.existsSync(entry.imagePath));
      if (missing.length > 0) {
        logger.error(
          `[钓鱼攻略] 缺少攻略图：${missing.map((entry) => entry.imagePath).join("、")}`,
        );
        await e.reply("钓鱼攻略图片暂不完整，请联系管理员重新生成。", 10);
        return true;
      }

      await e.sendForwardMsg(
        guideEntries.map((entry) => [
          `${entry.title}\n`,
          segment.image(pathToFileURL(entry.imagePath).href),
        ]),
        {
          source: "樱神社 · 钓鱼攻略",
          prompt: `🎣 点击查看钓鱼攻略（共 ${guideEntries.length} 张）`,
          summary: `共 ${guideEntries.length} 张钓鱼攻略图`,
          news: [
            { text: "⏰ 限定出没时间" },
            { text: "📍 限定出没地点与天气" },
            { text: "🗺️ 钓点解锁条件" },
            { text: "🎁 图鉴与等级奖励" },
            { text: "🌊 水路遭遇玩法" },
          ],
        },
      );
    } catch (err) {
      logger.error(`[钓鱼攻略] 合并转发失败: ${err.stack || err}`);
      await e.reply("钓鱼攻略发送失败，请稍后再试。", 10);
    } finally {
      if (lockAcquired) {
        await releaseRedisLock(redis, lockKey, lockToken).catch((err) => {
          logger.warn(`[钓鱼攻略] 释放发送锁失败: ${err.message}`);
        });
      }
    }
    return true;
  });


  pondWeatherForecast = Command(/^#?(鱼塘|钓鱼)天气$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const now = Date.now();
    const current = getWeatherByTime(now);
    const next = getNextWeatherByTime(now);
    const fishingManager = new FishingManager(e.group_id);
    const locationId = fishingManager.getFishingLocation(e.user_id);
    const location = getFishingLocationConfig(locationId);

    await e.reply([
      `🌤️ 当前天气观测\n`,
      `📍 当前钓点：${location.emoji}【${location.name}】\n`,
      `现在：${current.emoji}${current.name}\n`,
      `下一时段：${next.emoji}${next.name}`,
    ]);
    return true;
  });

  locationList = Command(/^#?钓点(列表)?$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const fishingManager = new FishingManager(e.group_id);
    const currentId = fishingManager.getFishingLocation(e.user_id);
    const unlocks = fishingManager.getFishingLocationUnlocks(e.user_id);
    const dexProgress = fishingManager.getLocationDexProgress(e.user_id);
    try {
      const image = await createFishingLocationImage({ currentId, unlocks, dexProgress });
      await e.reply(segment.image(image));
    } catch (err) {
      logger.error(`[钓点列表] 生成图片失败: ${err.stack || err}`);
      await e.reply("钓点图片生成失败，请稍后再试。", 10);
    }
    return true;
  });

  gotoLocation = Command(/^#?(前往|切换)钓点\s*(.+)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const targetName = e.msg.match(/^#?(前往|切换)钓点\s*(.+)$/)[2].trim();
    const fishingManager = new FishingManager(e.group_id);

    const entry = Object.entries(FISHING_LOCATIONS).find(
      ([, config]) => config.name === targetName,
    );
    if (!entry) {
      const validNames = Object.values(FISHING_LOCATIONS).map((config) => config.name).join("、");
      await e.reply(`找不到钓点【${targetName}】\n可选钓点：${validNames}`, 10);
      return true;
    }

    const [locationId, locationConfig] = entry;
    if (fishingManager.getFishingLocation(e.user_id) === locationId) {
      await e.reply(`你已经在${locationConfig.emoji}【${locationConfig.name}】了~`, 10);
      return true;
    }

    const unlockStatus = fishingManager.getFishingLocationUnlockStatus(e.user_id, locationId);
    if (!unlockStatus.unlocked) {
      const requiredLocation = FISHING_LOCATIONS[unlockStatus.requiredLocationId];
      await e.reply(
        `🔒 ${locationConfig.emoji}【${locationConfig.name}】尚未解锁\n` +
        `需要【${requiredLocation.name}】专属图鉴收录 ${unlockStatus.required} 种，当前 ${unlockStatus.collected}/${unlockStatus.required}\n` +
        `还差 ${unlockStatus.required - unlockStatus.collected} 种；通用鱼不计入。\n` +
        `发送「#钓鱼图鉴 ${requiredLocation.name}」查看缺失条目。`,
        10
      );
      return true;
    }

    const lockKey = this.buildFishingLockKey(e.group_id, e.user_id);
    if (await redis.exists(lockKey)) {
      await e.reply("钓鱼过程中不能切换钓点，请先完成本次钓鱼。", 10);
      return true;
    }

    if (!fishingManager.setFishingLocation(e.user_id, locationId)) {
      await e.reply("钓点尚未解锁，请发送「#钓点」查看专属图鉴进度。", 10);
      return true;
    }
    await e.reply(
      `🚶 收拾好装备，来到了${locationConfig.emoji}【${locationConfig.name}】\n` +
      `${locationConfig.description}\n` +
      `🎣 发送「钓鱼」开始垂钓吧~`
    );
    return true;
  });

  equipRod = Command(/^#?装备鱼竿\s*(.+)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    if (await this.rejectEquipmentChangeWhileFishing(e)) return true;
    const rodName = e.msg.match(/^#?装备鱼竿\s*(.+)$/)[1].trim();
    const fishingManager = new FishingManager(e.group_id);

    const rod = fishingManager.getAllRods().find((r) => r.name === rodName);
    if (!rod) {
      await e.reply(`找不到【${rodName}】，请检查名称~`, 10);
      return true;
    }

    if (!fishingManager.hasRod(e.user_id, rod.id)) {
      await e.reply(`您还没有【${rod.name}】，请先购买~`, 10);
      return true;
    }

    fishingManager.equipRod(e.user_id, rod.id);
    await e.reply(`🎣 装备更替！当前使用【${rod.name}】，祝满载而归！`);
    return true;
  });

  equipBait = Command(/^#?装备鱼饵\s*(.+)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    if (await this.rejectEquipmentChangeWhileFishing(e)) return true;
    const baitName = e.msg.match(/^#?装备鱼饵\s*(.+)$/)[1].trim();
    const fishingManager = new FishingManager(e.group_id);

    const bait = fishingManager.getAllBaits().find((b) => b.name === baitName);
    if (!bait) {
      await e.reply(`找不到【${baitName}】，请检查名称~`, 10);
      return true;
    }

    if (bait.boss_bait) {
      await e.reply(
        `🔱 【${bait.name}】不用装备。\n发送「#挑战首领」直接挑战当前钓点首领，可在后面加难度：${BOSS_CHALLENGE_TIERS.map((tier) => tier.name).join(" / ")}`,
        10,
      );
      return true;
    }

    const count = fishingManager.getBaitCount(e.user_id, bait.id);
    if (count <= 0) {
      await e.reply(`背包里没有【${bait.name}】了，请先补充库存~`, 10);
      return true;
    }

    fishingManager.equipBait(e.user_id, bait.id);
    await e.reply(`🪱 饵料挂好啦！当前使用【${bait.name}】，库存 ${count} 个。`);
    return true;
  });

  equipLine = Command(/^#?装备鱼线\s*(.+)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    if (await this.rejectEquipmentChangeWhileFishing(e)) return true;
    const lineName = e.msg.match(/^#?装备鱼线\s*(.+)$/)[1].trim();
    const fishingManager = new FishingManager(e.group_id);

    const line = fishingManager.getAllLines().find((l) => l.name === lineName);
    if (!line) {
      await e.reply(`找不到【${lineName}】，请检查名称~`, 10);
      return true;
    }

    if (!fishingManager.hasLine(e.user_id, line.id)) {
      await e.reply(`您还没有【${line.name}】，请先购买~`, 10);
      return true;
    }

    fishingManager.equipLine(e.user_id, line.id);
    await e.reply(`🧵 鱼线换好啦！当前使用【${line.name}】。`);
    return true;
  });

  fishingStatus = Command(/^#?钓鱼(状态|信息)$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const groupId = e.group_id;
    const userId = e.user_id;
    const fishingManager = new FishingManager(groupId);
    const locationId = fishingManager.getFishingLocation(userId);
    const locationConfig = getFishingLocationConfig(locationId);
    const now = Date.now();
    const weather = getWeatherByTime(now);
    const nextWeather = getNextWeatherByTime(now);
    const staminaStatus = fishingManager.getFishingStaminaStatus(userId);
    const equippedRodId = fishingManager.getEquippedRod(userId);
    const equippedLineId = fishingManager.getEquippedLine(userId);
    const equippedBaitId = fishingManager.getEquippedBait(userId);
    const equipment = [];

    const rodConfig = equippedRodId ? fishingManager.getRodConfig(equippedRodId) : null;
    if (rodConfig) {
      const mastery = fishingManager.getRodMastery(userId, equippedRodId);
      const durability = fishingManager.getRodDurabilityInfo(userId, equippedRodId);
      equipment.push({
        id: equippedRodId,
        name: rodConfig.name,
        handler: "fishing_rod",
        details: [
          `熟练度 ${mastery}`,
          `耐久 ${durability.currentDurability}/${durability.maxDurability}`,
        ],
      });
    } else {
      equipment.push({ name: "未装备鱼竿", handler: "fishing_rod", details: [] });
    }

    const lineConfig = equippedLineId ? fishingManager.getLineConfig(equippedLineId) : null;
    if (lineConfig) {
      equipment.push({
        id: equippedLineId,
        name: lineConfig.name,
        handler: "fishing_line",
        details: [],
      });
    } else {
      equipment.push({ name: "未装备鱼线", handler: "fishing_line", details: [] });
    }

    const baitConfig = equippedBaitId ? fishingManager.getBaitConfig(equippedBaitId) : null;
    if (baitConfig) {
      const baitCount = fishingManager.getBaitCount(userId, equippedBaitId);
      equipment.push({
        id: equippedBaitId,
        name: baitConfig.name,
        handler: "fishing_bait",
        details: [
          `库存 ${baitCount} 个`,
          baitConfig.boss_bait ? "下一竿必定呼出当前钓点首领" : "已准备就绪",
        ],
      });
    } else {
      equipment.push({ name: "未装备鱼饵", handler: "fishing_bait", details: [] });
    }

    const effects = [];
    const formatEffectTime = (ttl) => {
      const minutes = Math.max(1, Math.ceil(ttl / 60));
      if (minutes < 60) return `${minutes} 分钟`;
      const hours = Math.floor(minutes / 60);
      const remainingMinutes = minutes % 60;
      return remainingMinutes > 0
        ? `${hours} 小时 ${remainingMinutes} 分钟`
        : `${hours} 小时`;
    };

    const wealthBuff = new FortuneBagManager(e).getWealthBuff();
    if (wealthBuff) effects.push({
      icon: "🧧", name: "财神",
      detail: `钓鱼收益 +${wealthBuff.bonus} 樱花币 · 剩余 ${formatEffectTime((wealthBuff.expiresAt - Date.now()) / 1000)}`,
      tone: "positive",
    });
    // 道具 buff 来自 special_items.yaml，福袋触发的财神独立保存。
    const buffItems = new ShopManager().getAllItems().filter((item) => item.type === "buff");
    const buffTtls = await Promise.all(
      buffItems.map((item) =>
        redis.ttl(`sakura:fishing:buff:${item.id}:${groupId}:${userId}`).catch(() => 0),
      ),
    );
    let fogLampActive = false;
    for (const [index, item] of buffItems.entries()) {
      const ttl = buffTtls[index];
      if (ttl > 0) {
        if (item.id === "item_lamp_fog") fogLampActive = true;
        effects.push({
          icon: item.icon || "✨",
          name: item.name,
          detail: `剩余 ${formatEffectTime(ttl)}`,
          tone: "positive",
        });
      }
    }
    const statusWeather = fogLampActive
      ? { name: "雾（雾灯）", emoji: WEATHER_CONFIG["雾"].emoji }
      : weather;

    // 两种许愿都没有时限，挂着就一直等下一竿，可以同时存在。
    const { koiWish, starWish: wishRarity } = fishingManager.getPendingWishes(userId);
    if (koiWish) {
      effects.push({
        icon: "🎏",
        name: "锦鲤许愿",
        detail: "下一竿消耗，50% 让常规渔获异色",
        tone: "positive",
      });
    }
    if (RARITY_CONFIG[wishRarity]) {
      effects.push({
        icon: "🌠",
        name: "星愿",
        detail: `下一竿消耗，50% 指定为${wishRarity}`,
        tone: "positive",
      });
    }

    const nightmareStatus = fishingManager.getNightmareStatus(userId);
    const curseStatus = nightmareStatus.curse;
    if (curseStatus.actualLayers > 0) {
      effects.push({
        icon: "☠️",
        name: "诅咒",
        detail: `${curseStatus.actualLayers} 层 · 噩梦权重 +${curseStatus.actualLayers}`,
        tone: "danger",
      });
    }
    if (nightmareStatus.brideNightmareMultiplier > 1) {
      effects.push({
        icon: "💍",
        name: "花嫁印记",
        detail: `${getBrideMarkLayers(nightmareStatus.brideNightmareMultiplier)} 层` +
          ` · 噩梦抽取权重变为 ${nightmareStatus.brideNightmareMultiplier} 倍`,
        tone: "danger",
      });
    }
    if (nightmareStatus.ghostDebt > 0) {
      effects.push({
        icon: "🚢",
        name: "亡者高利贷",
        detail: `尚欠 ${nightmareStatus.ghostDebt} 樱花币`,
        tone: "warning",
      });
    }
    if (nightmareStatus.ghostMarked) {
      effects.push({
        icon: "🩸",
        name: "亡者抽成",
        detail: `${nightmareStatus.ghostMarkLayers} 层 · 垂钓所得 ×${Number(nightmareStatus.ghostMarkMultiplier.toFixed(6))}`,
        tone: "danger",
      });
    }
    if (nightmareStatus.deepPressureLayers > 0) {
      effects.push({
        icon: "🔔",
        name: "深压回响",
        detail: `${nightmareStatus.deepPressureLayers} 层 · 鱼竿实际控制力 ×${Number(nightmareStatus.deepPressureMultiplier.toFixed(3))}`,
        tone: "warning",
      });
    }
    if (nightmareStatus.blindnessLayers > 0) {
      effects.push({
        icon: "👁️",
        name: "致盲",
        detail: `${nightmareStatus.blindnessLayers} 层 · 收竿命中率 ${Number((nightmareStatus.reelHitRate * 100).toFixed(2))}%`,
        tone: "danger",
      });
    }
    if (nightmareStatus.vulnerable) {
      effects.push({
        icon: "🪞",
        name: "易伤",
        detail: "其他噩梦效果 ×2",
        tone: "danger",
      });
    }
    const nightmareImmunity = fishingManager.getNightmareImmunityStatus(userId);
    if (nightmareImmunity.active) {
      effects.push({
        icon: "🛡️",
        name: "猎魔守护",
        detail: formatNightmareImmunityDetail(nightmareImmunity),
        tone: "positive",
      });
    }

    const dailyKey = `sakura:economy:daily_fishing_count:${groupId}:${userId}`;
    const dailyCount = await redis.get(dailyKey);
    const todayCount = dailyCount ? parseInt(dailyCount) : 0;
    const userData = fishingManager.getUserData(userId);
    const fishingLevel = fishingManager.getUserFishingLevel(userId);
    const fishingExp = Math.max(0, Number(userData.fishing_exp) || 0);
    const professionInfo = fishingManager.getUserProfession(userId);
    const professionConfig = professionInfo.profession
      ? FishingManager.getProfessionConfig(professionInfo.profession)
      : null;
    const professionLevelConfig = professionConfig?.levels?.[professionInfo.level];
    const economyManager = new EconomyManager(e);
    const balance = economyManager.getCoins(e);

    const dangerousTorpedoes = fishingManager.getAvailableTorpedoCount(userId, locationId);
    // 每个钓点各能埋一枚，最多同时六枚，面板按「先埋的先到期」的顺序汇总。
    const deployedTorpedoes = fishingManager.getUserTorpedoes(userId).map((item) => ({
      locationName: getFishingLocationConfig(item.location)?.name || item.location,
      ready: Date.now() >= item.readyAt,
      countdown: formatDetonateCountdown(item.readyAt),
    }));
    const locationTorpedoes = fishingManager.getTotalTorpedoCount(locationId);
    let priceBoostActive = false;
    let priceBoostRemainingMinutes = 0;
    let priceBoostMultiplier = TORPEDO_PRICE_BOOST_MULTIPLIER;
    try {
      priceBoostActive = await fishingManager.isFishPriceBoostActive(locationId);
      priceBoostRemainingMinutes = priceBoostActive
        ? await fishingManager.getFishPriceBoostRemainingMinutes(locationId)
        : 0;
      if (priceBoostActive) {
        priceBoostMultiplier = await fishingManager.getFishPriceMultiplier(locationId);
      }
    } catch (err) {
      logger.warn(`[钓鱼状态] 读取鱼价加成失败: ${err.message}`);
    }

    try {
      const generator = new FishingUiImageGenerator();
      const image = await generator.generateFishingStatusImage({
        userId,
        nickname: e.sender?.card || e.sender?.nickname || String(userId),
        avatarUrl: `https://q1.qlogo.cn/g?b=qq&nk=${userId}&s=640`,
        balance,
        location: locationConfig,
        weather: statusWeather,
        nextWeather,
        level: fishingLevel,
        exp: {
          current: fishingExp,
          levelStart: getFishingLevelExp(fishingLevel),
          levelEnd: getFishingLevelExp(fishingLevel + 1),
        },
        profession: professionConfig
          ? {
            icon: professionConfig.icon,
            name: professionConfig.name,
            title: professionLevelConfig?.title || `Lv.${professionInfo.level}`,
          }
          : { icon: "🎓", name: "尚未选择职业", title: "发送 #钓鱼职业 查看" },
        stamina: staminaStatus,
        equipment,
        effects,
        torpedo: {
          dangerousCount: dangerousTorpedoes,
          deployedList: deployedTorpedoes,
          currentLocationName: locationConfig?.name || "当前钓点",
          locationCount: locationTorpedoes,
          priceBoostActive,
          priceBoostRemainingMinutes,
          priceBoostMultiplier,
        },
        stats: {
          todayCount,
          totalAttempts: userData.total_attempts || 0,
          totalCatch: userData.total_catch || 0,
          totalEarnings: userData.total_earnings || 0,
          torpedoHits: userData.torpedo_hits || 0,
        },
      });
      await e.reply(segment.image(image));
    } catch (err) {
      logger.error(`[钓鱼状态] 生成状态图片失败: ${err.stack || err}`);
      await e.reply("钓鱼状态图片生成失败，请稍后再试。", 10);
    }

    return true;
  });

  fishingDex = Command(/^#?钓鱼(图鉴|记录)\s*(.*)$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;

    if (fishData.length === 0) {
      await e.reply("钓鱼数据暂不可用，请联系管理员检查配置。", 10);
      return true;
    }

    // 可选钓点参数：筛选该钓点可见的鱼（通用+交叉+独占）；纯数字是旧版页码参数，忽略
    const dexArg = e.msg.replace(/^#?钓鱼(图鉴|记录)/, "").trim();
    let dexLocationId = null;
    if (dexArg && !/^\d+$/.test(dexArg)) {
      const entry = Object.entries(FISHING_LOCATIONS).find(
        ([, config]) => config.name === dexArg,
      );
      if (!entry) {
        const validNames = Object.values(FISHING_LOCATIONS).map((config) => config.name).join("、");
        await e.reply(`找不到钓点【${dexArg}】\n可选钓点：${validNames}`, 10);
        return true;
      }
      dexLocationId = entry[0];
    }
    const dexLocationConfig = dexLocationId ? getFishingLocationConfig(dexLocationId) : null;
    // 指定钓点时只列该钓点专属鱼（含跨钓点鱼），通用鱼哪儿都能钓到，不占钓点图鉴的分母。
    const dexFishData = dexLocationId ? getLocationExclusiveFish(dexLocationId) : fishData;

    const targetId = e.user_id;
    const fishingManager = new FishingManager(e.group_id);
    const history = fishingManager.getUserCatchHistory(targetId);

    if (history.length === 0) {
      await e.reply("空空如也... 图鉴一片空白，快去钓第一条鱼吧！", 10);
      return true;
    }

    let targetName = targetId;
    try {
      const info = await e.getInfo(targetId);
      if (info) {
        targetName = info.card || info.nickname || targetId;
      }
    } catch (err) { }

    // 按稀有度分区组装三态条目：未发现 / 目击（搏斗过但从未钓上）/ 已收录
    const historyMap = new Map(history.map((row) => [row.fishId, row]));
    const sections = Object.keys(RARITY_CONFIG)
      .map((rarity) => {
        const entries = dexFishData
          .filter((fish) => fish.rarity === rarity)
          .map((fish) => {
            const record = historyMap.get(fish.id);
            const successCount = record?.successCount || 0;
            const encounterCount = record?.count || 0;
            let status = "unknown";
            if (successCount > 0) status = "collected";
            else if (encounterCount > 0) status = "sighted";
            return {
              fishId: fish.id,
              name: isBossFish(fish) ? `🔱${fish.name}` : fish.name,
              rarity,
              status,
              successCount,
              escapeCount: Math.max(0, encounterCount - successCount),
              maxWeight: record?.maxWeight || 0,
              shinyCount: record?.shinyCount || 0,
            };
          });
        return {
          rarity,
          collected: entries.filter((entry) => entry.status === "collected").length,
          total: entries.length,
          entries,
        };
      })
      .filter((section) => section.total > 0);

    const collected = sections.reduce((sum, section) => sum + section.collected, 0);
    const sighted = sections.reduce(
      (sum, section) =>
        sum + section.entries.filter((entry) => entry.status === "sighted").length,
      0,
    );
    const shinyCollected = sections.reduce(
      (sum, section) =>
        sum + section.entries.filter((entry) => entry.shinyCount > 0).length,
      0,
    );
    const userData = fishingManager.getUserData(targetId);

    try {
      const generator = new FishingImageGenerator();
      const dexImageData = {
        targetName,
        targetId,
        userData,
        sections,
        collected,
        sighted,
        shinyCollected,
        total: dexFishData.length,
        locationLabel: dexLocationConfig
          ? `${dexLocationConfig.emoji}${dexLocationConfig.name}`
          : null,
      };

      if (dexLocationConfig) {
        const image = await generator.generateFishDex(dexImageData);
        await e.reply(segment.image(image));
      } else {
        const images = await generator.generateFishDexPages(dexImageData);
        await e.sendForwardMsg(
          images.map((image) => segment.image(image)),
          {
            source: `${targetName} 的钓鱼图鉴`,
            prompt: `📖 点击查看钓鱼图鉴（共 ${images.length} 页）`,
            news: [
              { text: `📖 已收录 ${collected}/${dexFishData.length}` },
              { text: `🌈 异色 ${shinyCollected}` },
              { text: `👀 目击 ${sighted}` },
              { text: `📚 共 ${images.length} 页` },
            ],
          },
        );
      }
    } catch (err) {
      logger.error(`生成钓鱼图鉴图片失败: ${err.stack || err}`);
    }

    return true;
  });

  deployFortuneBag = Command(/^#?(?:投放|放置)福袋\s*([\s\S]*)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    let locationId = new FishingManager(e.group_id).getFishingLocation(e.user_id);
    let message = (e.match?.[1] || "").trim();
    // 留言前的完整钓点名指定投放地点，省略时使用玩家当前钓点。
    const target = Object.entries(FISHING_LOCATIONS).find(([, config]) => message.startsWith(config.name));
    if (target) {
      locationId = target[0];
      message = message.slice(target[1].name.length).trim();
    }
    let image;
    try {
      image = await readFortuneBagImage(e);
    } catch (error) {
      const hint = /^(?:福袋图片不能|每个福袋最多|请使用有效的|图片读取失败)/u.test(error.message)
        ? error.message : "图片读取失败，请重新发送图片后再试。";
      await e.reply(hint, 10);
      return true;
    }
    const result = new FortuneBagManager(e).deploy(locationId, message, image);
    if (!result.success) {
      await e.reply(result.reason === "no_item"
        ? "没有福袋，可购买或开宝箱获得。"
        : `发送「#投放福袋 [钓点名] 留言」并可附一张2MB以内的图片；留言限${FORTUNE_BAG_MESSAGE_LIMIT}字，也可只放图片。`, 10);
      return true;
    }
    await e.reply(`🧧 福袋 F${result.id}已投放到${getFishingLocationConfig(locationId).name}。`);
    return true;
  });

  myFortuneBags = Command(/^#?(?:我的福袋|查询(?:我的)?福袋)$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const bags = new FortuneBagManager(e).listOwn();
    if (!bags.length) {
      await e.reply("你在本群没有尚未消失的福袋。", 10);
      return true;
    }
    const statuses = { active: "漂流中", hooked: "正在被钓" };
    try {
      const nodes = bags.map(bag => {
        const content = [
          `🧧 福袋 F${bag.id}\n📍 ${getFishingLocationConfig(bag.location).name} · ${statuses[bag.status] || bag.status}\n💰 面额：${bag.amount} 樱花币\n🎣 已钓起 ${bag.success_count} 次，累计发出 ${bag.total_paid} 樱花币\n📝 留言：${bag.message || "无"}`,
        ];
        if (bag.image) content.push(segment.image(bag.image));
        return { content };
      });
      await e.sendForwardMsg(nodes, {
        source: "我的福袋", prompt: "🧧 我的福袋", summary: `共 ${bags.length} 只福袋`,
        news: [{ text: `本群尚未消失的福袋：${bags.length} 只` }],
      });
    } catch (error) {
      logger.warn(`[福袋] 查询转发失败: ${error.message}`);
      await e.reply("福袋查询发送失败，请稍后重试。", 10);
    }
    return true;
  });

  deployTorpedo = Command(/^#?(投放|放置)鱼雷$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const groupId = e.group_id;
    const userId = e.user_id;

    const fishingManager = new FishingManager(groupId);
    const locationId = fishingManager.getFishingLocation(userId);
    const location = getFishingLocationConfig(locationId);
    const result = fishingManager.deployTorpedo(userId, locationId);

    if (result.success) {
      const locationTorpedoes = fishingManager.getTotalTorpedoCount(locationId);
      const ownTorpedoes = fishingManager.getUserTorpedoCount(userId);
      await e.reply([
        `💣 嘿嘿嘿... 鱼雷已悄悄投放到${location.emoji}【${location.name}】！\n`,
        `🎯 这 ${Math.round(TORPEDO_ARM_DURATION_MS / 3600000)} 小时里它是个陷阱，` +
        `被同钓点的其他人钓中就会当场炸开。\n`,
        `⏰ ${formatDetonateCountdown(result.readyAt)}后可发送「#引爆鱼雷」自行引爆。\n`,
        `📊 当前钓点共有 ${locationTorpedoes} 枚鱼雷潜伏中\n`,
        `🧭 你在所有钓点共埋了 ${ownTorpedoes} 枚鱼雷`,
      ]);
    } else {
      let message;
      if (result.reason === "not_owned") {
        message = "💣 你背包里没有鱼雷！\n快去「商店」购买吧~";
      } else {
        const ready = Date.now() >= result.readyAt;
        message = `💣 你在${location.emoji}【${location.name}】投放的鱼雷还没引爆！\n` +
          "每个钓点只能埋一枚，" +
          (ready
            ? "先发送「#引爆鱼雷」清掉它，或者换个钓点再埋~"
            : `等它炸了、${formatDetonateCountdown(result.readyAt)}后引爆，或者换个钓点再埋~`);
      }
      await e.reply(message, 10);
    }

    return true;
  });

  detonateTorpedo = Command(/^#?(引爆|起爆)鱼雷\s*(\S*)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const groupId = e.group_id;
    const userId = e.user_id;

    const fishingManager = new FishingManager(groupId);
    // 每个钓点各能埋一枚，所以得先定位炸哪一枚：带钓点名就炸那个（可远程），
    // 不带就炸自己当前所在钓点的，和「#投放鱼雷」埋在当前钓点是一对。
    const targetName = (e.msg.match(/^#?(引爆|起爆)鱼雷\s*(\S*)$/)?.[2] || "").trim();
    let targetLocationId;
    if (targetName) {
      const entry = Object.entries(FISHING_LOCATIONS).find(
        ([, config]) => config.name === targetName,
      );
      if (!entry) {
        const validNames = Object.values(FISHING_LOCATIONS).map((config) => config.name).join("、");
        await e.reply(`找不到钓点【${targetName}】\n可选钓点：${validNames}`, 10);
        return true;
      }
      targetLocationId = entry[0];
    } else {
      targetLocationId = fishingManager.getFishingLocation(userId);
    }

    const armedLocation = getFishingLocationConfig(targetLocationId);
    const armed = fishingManager.getUserTorpedo(userId, targetLocationId);
    if (!armed) {
      const others = fishingManager.getUserTorpedoes(userId);
      const hint = others.length
        ? `\n📍 你的鱼雷埋在：${others
          .map((item) => getFishingLocationConfig(item.location)?.name || item.location)
          .join("、")}\n发送「#引爆鱼雷 钓点名」可远程引爆。`
        : "\n先发送「#投放鱼雷」埋一枚吧！";
      await e.reply(
        `💣 ${armedLocation?.emoji || ""}【${armedLocation?.name || "该钓点"}】没有你的鱼雷~${hint}`,
        10,
      );
      return true;
    }
    if (Date.now() < armed.readyAt) {
      await e.reply(
        `💣 ${armedLocation?.emoji || ""}【${armedLocation?.name || "某个钓点"}】的鱼雷还没到引信时间~\n` +
        `⏰ 还需 ${formatDetonateCountdown(armed.readyAt)}；在此之前它仍可能被别人钓中。`,
        10,
      );
      return true;
    }

    const result = fishingManager.detonateTorpedo(userId, {
      location: armed.location,
    });

    if (!result.success) {
      const reasonMsg = {
        not_deployed: "💣 你的鱼雷刚刚被人钓走了，这次扑了个空~",
        not_armed: "💣 引信还没到时间，再等等~",
        gone: "💣 鱼雷刚刚被人钓走了，这次扑了个空~",
      }[result.reason] || "💣 引爆失败，请稍后再试~";
      await e.reply(reasonMsg, 10);
      return true;
    }

    let priceBoostApplied = true;
    try {
      await fishingManager.setFishPriceBoost(
        armed.location,
        TORPEDO_DETONATE_PRICE_MULTIPLIER,
      );
    } catch (err) {
      priceBoostApplied = false;
      logger.warn(`[钓鱼] 引爆鱼价加成写入失败: ${err.message}`);
    }

    await e.reply(
      `💥💥💥 轰！！！\n` +
      `😈 你亲手引爆了埋在${armedLocation?.emoji || ""}【${armedLocation?.name || "某个钓点"}】的鱼雷！\n` +
      (priceBoostApplied
        ? `📈 ${armedLocation?.name || "该钓点"}接下来 ${Math.round(FISHING_BENEFIT_DURATION_SECONDS / 60)} 分钟内鱼价 ×${TORPEDO_DETONATE_PRICE_MULTIPLIER}！`
        : "📈 但鱼价加成暂时没有生效。"),
    );
    return true;
  });

  fishingRanking = Command(/^#?钓鱼(排行|榜)$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const fishingManager = new FishingManager(e.group_id);
    const rankingList = fishingManager.getFishingRanking(10);

    if (rankingList.length === 0) {
      await e.reply("暂时还没有人上榜哦~ 快去钓鱼吧！", 10);
      return true;
    }

    const list = await Promise.all(
      rankingList.map(async (item, index) => {
        let nickname = item.userId;
        try {
          const info = await e.getInfo(item.userId);
          if (info) {
            nickname = info.card || info.nickname || item.userId;
          }
        } catch (err) { }

        return {
          rank: index + 1,
          userId: item.userId,
          nickname: String(nickname),
          avatarUrl: `https://q1.qlogo.cn/g?b=qq&nk=${item.userId}&s=640`,
          totalEarnings: item.totalEarnings,
          totalCatch: item.totalCatch,
        };
      })
    );

    const data = {
      title: "🎣 钓鱼排行榜",
      list,
    };

    try {
      const generator = new FishingImageGenerator();
      const image = await generator.generateFishingRankingImage(data);
      await e.reply(segment.image(image));
    } catch (err) {
      logger.error(`生成钓鱼排行榜图片失败: ${err}`);
    }
    return true;
  });


  viewProfession = Command(/^#?(钓鱼)?职业(列表|一览)?$/, { ack: true }, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const fishingManager = new FishingManager(e.group_id);
    const professionInfo = fishingManager.getUserProfession(e.user_id);
    const requirements = FishingManager.getUnlockRequirements();
    const professions = FishingManager.getAllProfessions();
    const fishingLevel = fishingManager.getUserFishingLevel(e.user_id);

    const msgs = [];

    if (!professionInfo.profession) {
      const canChoose = fishingManager.canChooseProfession(e.user_id);

      if (canChoose) {
        msgs.push([
          `🎓 你还没有选择职业！\n`,
          `📊 钓鱼等级: Lv.${fishingLevel} (已满足解锁条件)\n\n`,
          `📝 发送「#选择职业 职业名」来选择\n`,
          `   例如: #选择职业 宝藏猎人`
        ].join(''));
      } else {
        const remaining = requirements.choose_fishing_level - fishingLevel;
        msgs.push([
          `🎓 你还没有职业\n`,
          `📊 钓鱼等级: Lv.${fishingLevel}/Lv.${requirements.choose_fishing_level}\n`,
          `🔒 还需要提升 ${remaining} 级才能解锁职业选择！`
        ].join(''));
      }
    } else {
      const professionConfig = FishingManager.getProfessionConfig(professionInfo.profession);
      const currentLevel = professionInfo.level;
      const levelConfig = professionConfig.levels[currentLevel];
      const canAdvance = fishingManager.canAdvanceProfession(e.user_id);

      let advanceInfo = "";
      if (currentLevel < 2) {
        if (canAdvance) {
          const nextLevelConfig = professionConfig.levels[2];
          advanceInfo = `\n\n🆙 可以进阶到「${nextLevelConfig.title}」！发送「#进阶职业」`;
        } else {
          const remaining = requirements.advance_fishing_level - fishingLevel;
          advanceInfo = `\n\n📊 进阶需要: 钓鱼 Lv.${requirements.advance_fishing_level} (还差${remaining}级)`;
        }
      } else {
        advanceInfo = `\n\n🏆 已达到最高等级！`;
      }

      let bonusInfo = "";
      switch (professionInfo.profession) {
        case 'treasure_hunter':
          const treasureWeightMultiplier = fishingManager.getTreasureWeightMultiplier(e.user_id);
          bonusInfo = `\n💎 当前宝藏抽取权重倍率: ×${treasureWeightMultiplier}`;
          break;
        case 'fishing_master':
          const equippedRod = fishingManager.getEquippedRod(e.user_id);
          if (equippedRod) {
            const mastery = fishingManager.getRodMastery(e.user_id, equippedRod);
            const lineBonus = fishingManager.getLineBonusFromMastery(e.user_id, equippedRod);
            bonusInfo = `\n🎣 当前鱼竿熟练度: ${mastery}｜鱼线承重: +${lineBonus}`;
          } else {
            bonusInfo = `\n🎣 装备鱼竿后，职业强化会随熟练度生效`;
          }
          break;
        case 'merchant':
          const coinMultiplier = fishingManager.getMerchantCoinMultiplier(e.user_id);
          const bonusPercent = Math.round((coinMultiplier - 1) * 100);
          bonusInfo = `\n💰 当前金币收益加成: +${bonusPercent}%`;
          break;
        case 'abyss_hunter': {
          const immunity = fishingManager.getNightmareImmunityStatus(e.user_id);
          bonusInfo = `\n🛡️ 猎魔守护: ${formatNightmareImmunityDetail(immunity)}`;
          break;
        }
      }

      msgs.push([
        `🎓 我的职业\n\n`,
        `${professionConfig.icon}【${professionConfig.name}】\n`,
        `🏅 称号: ${levelConfig.title}\n`,
        `📝 ${professionConfig.description}\n`,
        bonusInfo,
        advanceInfo
      ].join(''));
    }

    for (const p of professions) {
      const level1 = p.levels[1];
      const level2 = p.levels[2];
      const isCurrentProfession = professionInfo.profession === p.id;
      const currentMark = isCurrentProfession ? ' ✅ 当前职业' : '';

      msgs.push([
        `${p.icon}【${p.name}】${currentMark}\n`,
        `📝 ${p.description}\n\n`,
        `⭐ 1级「${level1.title}」\n`,
        `   效果: ${level1.description}\n\n`,
        `⭐ 2级「${level2.title}」\n`,
        `   效果: ${level2.description}`
      ].join(''));
    }

    msgs.push([
      `📌 解锁条件\n\n`,
      `🔓 钓鱼 Lv.${requirements.choose_fishing_level} → 可选择1级职业\n`,
      `🆙 钓鱼 Lv.${requirements.advance_fishing_level} → 可进阶到2级\n\n`,
      `⚠️ 每人只能选择一个职业，选择后不可更换！`
    ].join(''));

    let statusText = "未选择职业";
    if (professionInfo.profession) {
      const config = FishingManager.getProfessionConfig(professionInfo.profession);
      const levelConfig = config.levels[professionInfo.level];
      statusText = `${config.icon}${levelConfig.title}`;
    }

    await e.sendForwardMsg(msgs, {
      prompt: "🎣 钓鱼职业系统",
      source: "钓鱼系统",
      news: [
        { text: `当前职业: ${statusText}` },
        { text: `可选职业: ${professions.length}个` }
      ]
    });

    return true;
  });

  chooseProfession = Command(/^#?选择职业\s*(.+)$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const professionName = e.msg.match(/^#?选择职业\s*(.+)$/)[1].trim();
    const fishingManager = new FishingManager(e.group_id);

    const professions = FishingManager.getAllProfessions();
    const targetProfession = professions.find(p => p.name === professionName);

    if (!targetProfession) {
      const validNames = professions.map(p => p.name).join('、');
      await e.reply(`❌ 找不到职业【${professionName}】\n可选职业: ${validNames}`, 10);
      return true;
    }

    const result = fishingManager.chooseProfession(e.user_id, targetProfession.id);

    if (result.success) {
      const levelConfig = targetProfession.levels[1];
      const requirements = FishingManager.getUnlockRequirements();
      await e.reply([
        `🎉 ${result.msg}\n\n`,
        `${targetProfession.icon}【${targetProfession.name}】\n`,
        `🏅 称号: ${levelConfig.title}\n`,
        `📝 ${targetProfession.description}\n`,
        `⭐ 效果: ${levelConfig.description}\n\n`,
        `💡 钓鱼达到 Lv.${requirements.advance_fishing_level} 后可以进阶！`
      ]);
    } else {
      await e.reply(`❌ ${result.msg}`, 10);
    }
    return true;
  });

  advanceProfession = Command(/^#?进阶职业$/, async (e) => {
    if (!this.checkWhitelist(e)) return false;
    const fishingManager = new FishingManager(e.group_id);

    const result = fishingManager.advanceProfession(e.user_id);

    if (result.success) {
      const professionConfig = result.profession;
      const levelConfig = professionConfig.levels[2];
      await e.reply([
        `🎉 ${result.msg}\n\n`,
        `${professionConfig.icon}【${professionConfig.name}】\n`,
        `🏅 称号: ${levelConfig.title}\n`,
        `📝 ${professionConfig.description}\n`,
        `⭐ 效果: ${levelConfig.description}\n\n`,
        `🏆 已达到最高等级！`
      ]);
    } else {
      await e.reply(`❌ ${result.msg}`, 10);
    }
    return true;
  });
}
