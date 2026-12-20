import { getBlindReelHitRate } from "./rules.js";

// 一次咬钩只抽取一次；后续重试或重复消息沿用结果，不能重新抽签。
export function resolveBlindReel(state, layers, random = Math.random) {
  if (!state.reelAccuracy) {
    const safeLayers = Math.max(0, Math.floor(Number(layers) || 0));
    const hitRate = getBlindReelHitRate(safeLayers);
    state.reelAccuracy = { layers: safeLayers, hitRate, hit: safeLayers === 0 || random() < hitRate };
  }
  return state.reelAccuracy;
}

export const FISHING_PHASE = Object.freeze({
  starting: "starting",
  waiting: "waiting",
  weightCheck: "weight_check",
  difficultyCheck: "difficulty_check",
  fighting: "fighting",
  encounterPreparing: "encounter_preparing",
  encounter: "encounter",
  // 钓上来后碰到收藏家，等玩家成交或还价；此时鱼已到手、尚未结算。
  collector: "collector",
  settling: "settling",
});

export const FISHING_ACTION = Object.freeze({
  abandon: "abandon",
  reel: "reel",
  forcePull: "force_pull",
  startTug: "start_tug",
  pull: "pull",
  loosen: "loosen",
  attack: "attack",
  acceptOffer: "accept_offer",
  counterOffer: "counter_offer",
});

// 精准溜鱼中，无论最后一次选择“拉”还是“溜”，鱼逃远都采用同一结算口径。
export const FIGHT_ESCAPE_SETTLEMENT_OPTIONS = Object.freeze({
  recordCatch: true,
  masteryGain: 1,
});

export function parseFishingAction(phase, message) {
  const msg = String(message || "").trim();
  if (phase === FISHING_PHASE.weightCheck) {
    if (/^放弃$/.test(msg)) return FISHING_ACTION.abandon;
    if (/^(收|拉)(杆|竿)$/.test(msg)) return FISHING_ACTION.reel;
    return null;
  }
  if (phase === FISHING_PHASE.difficultyCheck) {
    if (/^强拉$/.test(msg)) return FISHING_ACTION.forcePull;
    if (/^溜鱼$/.test(msg)) return FISHING_ACTION.startTug;
    return null;
  }
  if (phase === FISHING_PHASE.collector) {
    if (/^成交$/.test(msg)) return FISHING_ACTION.acceptOffer;
    if (parseCollectorAsk(msg) != null) return FISHING_ACTION.counterOffer;
    return null;
  }
  if (phase === FISHING_PHASE.fighting) {
    if (/^拉$/.test(msg)) return FISHING_ACTION.pull;
    if (/^溜$/.test(msg)) return FISHING_ACTION.loosen;
    if (/^攻$/.test(msg)) return FISHING_ACTION.attack;
  }
  return null;
}

// 「还价 800」「还价800币」都认，只取正整数金额。
export function parseCollectorAsk(message) {
  const match = String(message || "").trim().match(/^还价\s*(\d{1,9})\s*(?:樱花币|币)?$/);
  if (!match) return null;
  const amount = Number(match[1]);
  return amount > 0 ? amount : null;
}

// 图鉴“遭遇”从鱼咬钩后开始计算；等待咬钩阶段与鱼雷事件不归入鱼类图鉴。
export function shouldRecordFishEncounter(state) {
  if (!state?.fish?.id || state.fish.isTorpedo || state.fish.isFortuneBag) return false;
  return [
    FISHING_PHASE.weightCheck,
    FISHING_PHASE.difficultyCheck,
    FISHING_PHASE.fighting,
    FISHING_PHASE.encounterPreparing,
    FISHING_PHASE.encounter,
  ].includes(state.phase);
}

export class FishingSessionStore {
  constructor({ clearTimer = clearTimeout } = {}) {
    this.clearTimer = clearTimer;
    this.sessions = new Map();
  }

  get(key) {
    return this.sessions.get(String(key)) || null;
  }

  entries() {
    return [...this.sessions.entries()];
  }

  create(key, values = {}) {
    const normalizedKey = String(key);
    if (this.sessions.has(normalizedKey)) return null;
    if (!values.id) throw new TypeError("钓鱼会话缺少 id");
    const session = {
      phase: FISHING_PHASE.starting,
      processing: false,
      settled: false,
      bossAttackProcessing: false,
      pendingBossAction: null,
      ...values,
    };
    this.sessions.set(normalizedKey, session);
    return session;
  }

  claimAction(key, sessionId) {
    const session = this.get(key);
    if (!session || session.id !== sessionId || session.processing || session.settled) {
      return false;
    }
    session.processing = true;
    return true;
  }

  releaseAction(key, sessionId) {
    const session = this.get(key);
    if (session && session.id === sessionId && !session.settled) {
      session.processing = false;
      return true;
    }
    return false;
  }

  queueBossAction(key, sessionId, event) {
    const session = this.get(key);
    if (!session || session.id !== sessionId || !session.processing ||
        !session.bossAttackProcessing || session.pendingBossAction || session.settled ||
        session.phase !== FISHING_PHASE.fighting) {
      return false;
    }
    session.pendingBossAction = event;
    return true;
  }

  takePendingBossAction(key, sessionId) {
    const session = this.get(key);
    if (!session || session.id !== sessionId || session.processing || session.settled ||
        session.phase !== FISHING_PHASE.fighting) {
      return null;
    }
    const event = session.pendingBossAction;
    session.pendingBossAction = null;
    return event;
  }

  beginSettlement(key, sessionId) {
    const session = this.get(key);
    if (!session || session.id !== sessionId || session.settled) return false;
    session.settled = true;
    session.phase = FISHING_PHASE.settling;
    session.pendingBossAction = null;
    return true;
  }

  finish(key, sessionId = null) {
    const normalizedKey = String(key);
    const session = this.sessions.get(normalizedKey);
    if (!session || (sessionId && session.id !== sessionId)) return null;

    session.pendingBossAction = null;

    for (const timerName of [
      "waitingTimer",
      "totalTimer",
      "confirmTimer",
      "fishStateTimer",
      "bossAttackTimer",
      "encounterTimer",
    ]) {
      if (session[timerName]) this.clearTimer(session[timerName]);
      session[timerName] = null;
    }
    this.sessions.delete(normalizedKey);
    return session;
  }

}
