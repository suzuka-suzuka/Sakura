import db from "../Database.js";
import {
  calculateGhostDebtPayment,
  FISHING_STAMINA_MAX,
  getFishingLevelByExp,
  getFishingStaminaMax,
} from "./rules.js";

import { FORTUNE_BAG_OWNER_EXP } from "../economy/fortuneBagRules.js";
import { getGroupRecordHolder } from "./records.js";
import { settleWaters } from "./waters/settlement.js";
import { expireSpecimens } from "./waters/journey.js";

function normalizeNonNegativeInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

// 重量是图鉴附加信息，非法值按 0 处理而不阻断结算
function normalizeWeight(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

export default class FishingSettlementService {
  static cleanupAttempts(retentionDays = 2) {
    expireSpecimens(db, Date.now());
    const days = Math.max(1, Number(retentionDays) || 2);
    const result = db.prepare(`
        DELETE FROM fishing_attempts
        WHERE created_at < ?
    `).run(Date.now() - days * 24 * 60 * 60 * 1000);
    return result.changes || 0;
  }

  constructor(e) {
    this.groupId = String(e.group_id);
    this.userId = String(e.user_id);
  }

  _ensureRows() {
    db.prepare(`
        INSERT OR IGNORE INTO economy (group_id, user_id, coins, experience, level, bag_level)
        VALUES (?, ?, 0, 0, 1, 1)
    `).run(this.groupId, this.userId);
    db.prepare(`
        INSERT OR IGNORE INTO fishing_stats
        (group_id, user_id, total_catch, total_earnings, torpedo_hits, profession, profession_level, fishing_stamina, fishing_stamina_updated_at)
        VALUES (?, ?, 0, 0, 0, NULL, 0, ?, 0)
    `).run(this.groupId, this.userId, FISHING_STAMINA_MAX);
  }

  _claimSession({ sessionId, fishId, success, earnings }) {
    const result = db.prepare(`
        INSERT OR IGNORE INTO fishing_attempts
        (session_id, group_id, user_id, fish_id, success, earnings, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(sessionId),
      this.groupId,
      this.userId,
      fishId || null,
      success ? 1 : 0,
      earnings,
      Date.now(),
    );
    if (result.changes !== 1) return false;
    db.prepare(`
        UPDATE fishing_stats
        SET total_attempts = total_attempts + 1
        WHERE group_id = ? AND user_id = ?
    `).run(this.groupId, this.userId);
    return true;
  }

  _recordCatch({
    fishId,
    success,
    earnings,
    rodId,
    masteryGain,
    recordCatch,
    weight,
    shiny = false,
    crown = false,
    trackRecord = false,
  }) {
    let newlyRecorded = false;
    let newlyShiny = false;
    let newlyCrowned = false;
    // 本次重量刷新了本群纪录时为 { previous, firstCatch }：previous 是原保持者，
    // 没有带重量的旧纪录时为 null；firstCatch 表示本群从没有人成功钓起过这个鱼种。
    let groupRecord = null;
    if (recordCatch) {
      const successIncrement = success ? 1 : 0;
      db.prepare(`
          UPDATE fishing_stats
          SET total_catch = total_catch + ?,
              total_earnings = total_earnings + ?
          WHERE group_id = ? AND user_id = ?
      `).run(successIncrement, earnings, this.groupId, this.userId);

      if (fishId) {
        // 异色只在成功捕获时计入图鉴
        const shinyIncrement = success && shiny ? 1 : 0;
        // 图鉴口径：仅成功渔获刷新最大重量；新收录 = success_count 首次由 0 变正
        const recordedWeight = success ? normalizeWeight(weight) : 0;
        // 王冠同样只认成功捕获，判定由调用方按鱼种重量区间给出
        const crownIncrement = success && crown && recordedWeight > 0 ? 1 : 0;
        if (success) {
          const previous = db.prepare(`
              SELECT success_count, shiny_count, crown_count FROM fishing_counts
              WHERE group_id = ? AND user_id = ? AND fish_id = ?
          `).get(this.groupId, this.userId, fishId);
          newlyRecorded = !(previous?.success_count > 0);
          newlyShiny = shinyIncrement > 0 && !(previous?.shiny_count > 0);
          newlyCrowned = crownIncrement > 0 && !(previous?.crown_count > 0);
          // 保持者必须在写入本次重量之前读：严格超过才算刷新，同重量仍归先创下者。
          if (trackRecord && recordedWeight > 0) {
            const holder = getGroupRecordHolder(this.groupId, fishId);
            if (holder && recordedWeight > holder.weight) {
              groupRecord = { previous: holder, firstCatch: false };
            } else if (!holder) {
              // 很早期的行只有捕获次数、没有重量，这种鱼种不能算本群首次钓获。
              const caughtBefore = db.prepare(`
                  SELECT 1 FROM fishing_counts
                  WHERE group_id = ? AND fish_id = ? AND success_count > 0
                  LIMIT 1
              `).get(this.groupId, fishId);
              groupRecord = { previous: null, firstCatch: !caughtBefore };
            }
          }
        }
        const now = Date.now();
        // SET 里的列引用读的都是更新前的值，所以创下时间按旧的 max_weight 比较。
        db.prepare(`
            INSERT INTO fishing_counts
            (group_id, user_id, fish_id, count, success_count, max_weight, shiny_count, crown_count, max_weight_at)
            VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
            ON CONFLICT(group_id, user_id, fish_id)
            DO UPDATE SET count = count + 1,
                          success_count = success_count + ?,
                          max_weight_at = CASE WHEN ? > COALESCE(max_weight, 0) THEN ? ELSE max_weight_at END,
                          max_weight = MAX(COALESCE(max_weight, 0), ?),
                          shiny_count = COALESCE(shiny_count, 0) + ?,
                          crown_count = COALESCE(crown_count, 0) + ?
        `).run(
          this.groupId,
          this.userId,
          fishId,
          successIncrement,
          recordedWeight,
          shinyIncrement,
          crownIncrement,
          recordedWeight > 0 ? now : null,
          successIncrement,
          recordedWeight,
          now,
          recordedWeight,
          shinyIncrement,
          crownIncrement,
        );
      }
    }

    if (rodId && masteryGain > 0) {
      db.prepare(`
          INSERT INTO rod_stats (group_id, user_id, rod_id, damage, mastery)
          VALUES (?, ?, ?, 0, ?)
          ON CONFLICT(group_id, user_id, rod_id)
          DO UPDATE SET mastery = mastery + ?
      `).run(this.groupId, this.userId, rodId, masteryGain, masteryGain);
    }
    return { newlyRecorded, newlyShiny, newlyCrowned, groupRecord };
  }

  // 抽成印记连乘后全额抵债，未清部分利滚利；欠款达到阈值则勾销并叠一层印记。
  // 每条抛竿路径都走这里，空军和宝箱竿同样计息。
  // 算与写分开：重复结算会在 _claimSession 处被挡下，此时不能已经把利息写进去。
  _calcGhostDebt(earnings, { accrueInterest = true, deferWriteOff = false } = {}) {
    const row = db.prepare(`
        SELECT ghost_debt, ghost_debt_mark FROM fishing_stats
        WHERE group_id = ? AND user_id = ?
    `).get(this.groupId, this.userId);
    const debtBefore = Math.max(0, Number(row?.ghost_debt) || 0);
    const markLayersBefore = Math.max(0, Math.floor(Number(row?.ghost_debt_mark) || 0));
    return {
      ...calculateGhostDebtPayment(earnings, debtBefore, {
        ghostMarkLayers: markLayersBefore,
        accrueInterest,
        deferWriteOff,
      }),
      debtBefore,
      markLayersBefore,
    };
  }

  _persistGhostDebt(result) {
    if (result.remainingDebt === result.debtBefore &&
        result.ghostMarkLayers === result.markLayersBefore) return;
    db.prepare(`
        UPDATE fishing_stats
        SET ghost_debt = ?,
            ghost_debt_mark = ?
        WHERE group_id = ? AND user_id = ?
    `).run(
      result.remainingDebt,
      result.ghostMarkLayers,
      this.groupId,
      this.userId,
    );
  }

  // 发放钓鱼经验并检测升级，仅在成功渔获时由结算方法调用
  _grantExp(expGain) {
    if (!(expGain > 0)) return null;
    const before = db.prepare(`
        SELECT fishing_exp FROM fishing_stats WHERE group_id = ? AND user_id = ?
    `).get(this.groupId, this.userId)?.fishing_exp || 0;
    const after = before + expGain;
    const fromLevel = getFishingLevelByExp(before);
    const toLevel = getFishingLevelByExp(after);
    if (toLevel > fromLevel) {
      const staminaResetTo = getFishingStaminaMax(toLevel);
      db.prepare(`
          UPDATE fishing_stats
          SET fishing_exp = ?,
              fishing_stamina = ?,
              fishing_stamina_updated_at = ?
          WHERE group_id = ? AND user_id = ?
      `).run(after, staminaResetTo, Date.now(), this.groupId, this.userId);
      return { from: fromLevel, to: toLevel, staminaResetTo };
    }
    db.prepare(`
        UPDATE fishing_stats
        SET fishing_exp = ?
        WHERE group_id = ? AND user_id = ?
    `).run(after, this.groupId, this.userId);
    return null;
  }

  settleAttempt({
    sessionId,
    fishId,
    success = false,
    earnings = 0,
    rodId = null,
    masteryGain = 0,
    recordCatch = success,
    expGain = 0,
    weight = 0,
    shiny = false,
    accrueGhostInterest = true,
    ghostLoanIssued = false,
    waters = null,
  }) {
    const safeEarnings = normalizeNonNegativeInteger(earnings);
    const safeMastery = normalizeNonNegativeInteger(masteryGain);
    const safeExpGain = normalizeNonNegativeInteger(expGain);
    if (!sessionId || safeEarnings == null || safeMastery == null || safeExpGain == null) {
      return { success: false, reason: "invalid" };
    }

    return db.transaction(() => {
      this._ensureRows();
      if (!this._claimSession({ sessionId, fishId, success, earnings: safeEarnings })) {
        return { success: false, reason: "duplicate" };
      }
      // 这条路径不发放金币，只让债务照常计息。
      const debtResult = this._calcGhostDebt(0, {
        // 放贷当竿保留全部债务，下一竿先抵债、再计息，最后检查印记阈值。
        accrueInterest: !ghostLoanIssued && accrueGhostInterest,
        deferWriteOff: ghostLoanIssued,
      });
      this._persistGhostDebt(debtResult);
      const { newlyRecorded, newlyShiny } = this._recordCatch({
        fishId,
        success,
        earnings: safeEarnings,
        rodId,
        masteryGain: safeMastery,
        recordCatch: Boolean(recordCatch),
        weight,
        shiny: Boolean(shiny),
      });
      const levelUp = this._grantExp(safeExpGain);
      const watersMsg = success ? settleWaters(db, this.groupId, this.userId, sessionId, waters) : "";
      return { success: true, ...debtResult, levelUp, newlyRecorded, newlyShiny, watersMsg };
    })();
  }

  // 福袋按面额发钱；本竿债务照常计息，但不从福袋奖励抵债或抽成。
  settleFortuneBagCatch({ sessionId, bagId, amount, ownerId, rodId, expGain = 0 }) {
    const coins = normalizeNonNegativeInteger(amount);
    const experience = normalizeNonNegativeInteger(expGain);
    if (!sessionId || !Number.isSafeInteger(bagId) || coins == null || coins <= 0 || experience == null) {
      return { success: false, reason: "invalid" };
    }
    return db.transaction(() => {
      this._ensureRows();
      if (!this._claimSession({ sessionId, success: true, earnings: coins })) {
        return { success: false, reason: "duplicate" };
      }
      const debtResult = this._calcGhostDebt(0);
      this._persistGhostDebt(debtResult);
      db.prepare("UPDATE economy SET coins = coins + ? WHERE group_id = ? AND user_id = ?")
        .run(coins, this.groupId, this.userId);
      const balance = db.prepare("SELECT coins FROM economy WHERE group_id = ? AND user_id = ?")
        .get(this.groupId, this.userId).coins;
      db.prepare(`INSERT INTO economy_transactions
        (group_id, user_id, type, amount, balance_after, note, related_id, created_at)
        VALUES (?, ?, '福袋收入', ?, ?, ?, ?, ?)`)
        .run(this.groupId, this.userId, coins, balance, `福袋 F${bagId}`, `fortune_bag:${bagId}`, Date.now());
      db.prepare(`UPDATE fishing_stats SET total_catch = total_catch + 1, total_earnings = total_earnings + ?
        WHERE group_id = ? AND user_id = ?`).run(coins, this.groupId, this.userId);
      this._recordCatch({ rodId, masteryGain: 1, recordCatch: false });
      const levelUp = this._grantExp(experience);
      const owner = new FishingSettlementService({ group_id: this.groupId, user_id: ownerId });
      owner._ensureRows();
      owner._grantExp(FORTUNE_BAG_OWNER_EXP);
      return { success: true, ...debtResult, earnings: coins, levelUp };
    })();
  }

  settleCoinCatch({
    sessionId,
    fishId,
    earnings,
    rodId,
    note,
    expGain = 0,
    weight = 0,
    shiny = false,
    crown = false,
    trackRecord = false,
    rewardItemId = null,
    rewardItemCount = 0,
    waters = null,
  }) {
    const safeEarnings = normalizeNonNegativeInteger(earnings);
    const safeExpGain = normalizeNonNegativeInteger(expGain);
    const safeRewardItemCount = normalizeNonNegativeInteger(rewardItemCount);
    const safeRewardItemId = typeof rewardItemId === "string" && rewardItemId.trim()
      ? rewardItemId.trim()
      : null;
    if (
      !sessionId ||
      safeEarnings == null ||
      safeExpGain == null ||
      safeRewardItemCount == null ||
      (safeRewardItemCount > 0 && !safeRewardItemId)
    ) {
      return { success: false, reason: "invalid" };
    }

    return db.transaction(() => {
      this._ensureRows();
      const debtResult = this._calcGhostDebt(safeEarnings);
      if (!this._claimSession({
        sessionId,
        fishId,
        success: true,
        earnings: debtResult.earnings,
      })) {
        return { success: false, reason: "duplicate" };
      }
      this._persistGhostDebt(debtResult);

      if (debtResult.earnings > 0) {
        db.prepare(`
            UPDATE economy
            SET coins = coins + ?
            WHERE group_id = ? AND user_id = ?
        `).run(debtResult.earnings, this.groupId, this.userId);
        const balance = db.prepare(`
            SELECT coins FROM economy WHERE group_id = ? AND user_id = ?
        `).get(this.groupId, this.userId).coins;
        db.prepare(`
            INSERT INTO economy_transactions
            (group_id, user_id, target_user_id, type, amount, balance_after, note, related_id, created_at)
            VALUES (?, ?, NULL, '收入', ?, ?, ?, ?, ?)
        `).run(
          this.groupId,
          this.userId,
          debtResult.earnings,
          balance,
          note || `钓鱼出售 ${fishId || "渔获"}`,
          String(sessionId),
          Date.now(),
        );
      }

      // 首领鱼饵在开战时已经消耗一个背包空间；胜利宝箱在同一结算事务中补回。
      if (safeRewardItemId && safeRewardItemCount > 0) {
        db.prepare(`
            INSERT INTO inventory (group_id, user_id, item_id, count)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(group_id, user_id, item_id)
            DO UPDATE SET count = count + excluded.count
        `).run(this.groupId, this.userId, safeRewardItemId, safeRewardItemCount);
      }

      const { newlyRecorded, newlyShiny, newlyCrowned, groupRecord } = this._recordCatch({
        fishId,
        success: true,
        earnings: debtResult.earnings,
        rodId,
        masteryGain: 1,
        recordCatch: true,
        weight,
        shiny: Boolean(shiny),
        crown: Boolean(crown),
        trackRecord: Boolean(trackRecord),
      });
      const levelUp = this._grantExp(safeExpGain);
      return {
        success: true,
        ...debtResult,
        levelUp,
        newlyRecorded,
        newlyShiny,
        newlyCrowned,
        groupRecord,
        watersMsg: settleWaters(db, this.groupId, this.userId, sessionId, waters, debtResult.earnings),
        rewardItemId: safeRewardItemId,
        rewardItemCount: safeRewardItemCount,
      };
    })();
  }

  settleInventoryCatch({ sessionId, fishId, rodId, expGain = 0, weight = 0, waters = null }) {
    const safeExpGain = normalizeNonNegativeInteger(expGain);
    if (!sessionId || !fishId || safeExpGain == null) {
      return { success: false, reason: "invalid" };
    }

    return db.transaction(() => {
      this._ensureRows();
      if (!this._claimSession({ sessionId, fishId, success: true, earnings: 0 })) {
        return { success: false, reason: "duplicate" };
      }

      // 钓获的宝藏宝箱属于系统强制奖励，即使背包已满或已经超限也必须入包。
      db.prepare(`
          INSERT INTO inventory (group_id, user_id, item_id, count)
          VALUES (?, ?, ?, 1)
          ON CONFLICT(group_id, user_id, item_id)
          DO UPDATE SET count = count + 1
      `).run(this.groupId, this.userId, fishId);

      // 宝箱不产生金币，但这一竿同样让债务计息。
      const debtResult = this._calcGhostDebt(0);
      this._persistGhostDebt(debtResult);

      const { newlyRecorded, newlyShiny } = this._recordCatch({
        fishId,
        success: true,
        earnings: 0,
        rodId,
        masteryGain: 1,
        recordCatch: true,
        weight,
      });
      const levelUp = this._grantExp(safeExpGain);
      const watersMsg = settleWaters(db, this.groupId, this.userId, sessionId, waters);
      return { success: true, added: true, ...debtResult, levelUp, newlyRecorded, newlyShiny, watersMsg };
    })();
  }
}
