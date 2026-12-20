import { DAY } from "./catalog.js";
import { readProfile, remaining, requireAction, saveProfile, unlock } from "./store.js";

export const ENERGY_MAX = 8;
export const SEARCH_TARGET = 4;
export const RAID_STAGES = ["搜寻", "缠绕", "破甲", "狂暴", "捕获", "凯旋"];
export const ROLES = {
  treasure_hunter: "宝藏猎人 · 侦察标记更多弱点，找到补给",
  fishing_master: "钓鱼大师 · 牵制、破甲、攻击和牵引更强",
  merchant: "精明商人 · 额外修复船体，补充火力",
  abyss_hunter: "深渊猎手 · 驱散时反击并延缓鲸歌",
};

export function crewList({ db, group, sea }) {
  return db.prepare(`SELECT * FROM fishing_crew WHERE group_id = ? AND voyage = ?
    ORDER BY contribution DESC, support DESC, user_id`).all(group, sea.raid.start ?? -1);
}

export function sail(ctx, notes) {
  const { db, group, user, actor, now, sea } = ctx;
  if (!sea.raid.until || now >= sea.raid.until) {
    sea.raid = { start: now, until: now + DAY, stage: 0, search: 0 };
  }
  const raid = sea.raid;
  if (raid.stage === 5) return;
  db.prepare(`INSERT INTO fishing_crew (group_id, user_id, actor, voyage, energy)
    VALUES (?, ?, ?, ?, 1) ON CONFLICT(group_id, user_id) DO UPDATE SET voyage = excluded.voyage,
    actor = excluded.actor,
    energy = CASE WHEN voyage = excluded.voyage THEN MIN(?, energy + 1) ELSE 1 END,
    contribution = CASE WHEN voyage = excluded.voyage THEN contribution ELSE 0 END,
    support = CASE WHEN voyage = excluded.voyage THEN support ELSE 0 END,
    last_action = CASE WHEN voyage = excluded.voyage THEN last_action ELSE 0 END`)
    .run(group, user, actor, raid.start, ENERGY_MAX);
  if (raid.stage === 0 && ++raid.search >= SEARCH_TARGET) {
    const size = crewList(ctx).length;
    const hp = 76 + 36 * (size - 1);
    Object.assign(raid, { stage: 1, size, rope: size + 1, armor: 24 + size * 8, hp, maxHp: hp,
      hull: 100, marks: 0, song: 0, supplies: 0, pull: 2 + size });
    notes.push("深海传来鲸歌！全群发现吞星巨鲸，发送 #世界巨兽 查看战况。");
  }
}

// 搜寻时按实际钓客定初值。后来者首次出手才扩容，避免只来钓一竿的过客压垮小队。
// 不重置已击破的部位，进入最后牵引后锁定规模。
function joinBattle(ctx, raid, member) {
  if (member.contribution || raid.stage >= 4 || raid.size >= 20) return;
  const participants = ctx.db.prepare(`SELECT COUNT(*) AS n FROM fishing_crew
    WHERE group_id = ? AND voyage = ? AND contribution > 0`).get(ctx.group, raid.start).n + 1;
  if (participants <= raid.size) return;
  raid.size++;
  raid.maxHp += 28;
  raid.hp += 28;
  raid.pull++;
  if (raid.stage === 1) raid.rope++;
  if (raid.stage <= 2) raid.armor += 6;
}

export function suggested(raid) {
  if (raid.stage === 1) return "牵制";
  if (raid.stage === 2) return "破甲";
  if (raid.stage === 4) return "牵引";
  if (raid.hull < 25) return "补给";
  return raid.song >= 2 ? "驱散" : "攻击";
}

function distribute(ctx, raid) {
  let count = 0;
  for (const row of crewList(ctx)) {
    if (row.contribution <= 0) continue;
    const p = row.user_id === ctx.user ? ctx.profile : readProfile(ctx.db, ctx.group, row.user_id);
    const reward = row.contribution >= 3 ? 2 : 1;
    p.scales += reward;
    p.lastWhale = { at: ctx.now, points: row.contribution, scales: reward };
    unlock(p.titles, "追鲸人");
    unlock(p.skins, "吞星流光");
    if (row.user_id !== ctx.user) saveProfile(ctx.db, ctx.group, row.user_id, p);
    count++;
  }
  raid.rewarded = count;
}

export function raidAction(ctx, input) {
  const { db, sea, group, user, now } = ctx;
  const raid = sea.raid;
  requireAction(raid.until > now, "当前没有航次，下一次成功垂钓会开启 24 小时搜寻。");
  requireAction(raid.stage > 0, `搜寻进度 ${raid.search}/${SEARCH_TARGET}，继续钓鱼寻找鲸群。`);
  requireAction(raid.stage < 5, `巨鲸已经捕获。${remaining(raid.until - now)} 后可开启新航次。`);
  const plate = input?.match(/^破甲\s*(背鳞|腹甲)$/)?.[1];
  const action = plate ? "破甲" : input || suggested(raid);
  const required = [null, "牵制", "破甲", "攻击", "牵引"][raid.stage];
  const support = ["侦察", "补给", "驱散"].includes(action);
  const allowed = raid.stage === 3 ? ["攻击", "补给", "侦察", "驱散"] :
    raid.stage === 2 ? ["破甲", "侦察"] : [required];
  requireAction(allowed.includes(action), `当前可用 ${allowed.join("、")}。发送 #巨兽行动 自动选择。`);
  const member = db.prepare("SELECT * FROM fishing_crew WHERE group_id = ? AND user_id = ? AND voyage = ?")
    .get(group, user, raid.start);
  requireAction(member?.energy > 0, "行动力不足，成功钓鱼一竿补充 1 点。");
  requireAction(!member.last_action || now - member.last_action >= 5000, "正在重新布置渔具，行动间隔 5 秒。");
  const stats = db.prepare("SELECT profession, profession_level FROM fishing_stats WHERE group_id = ? AND user_id = ?")
    .get(group, user);
  const bonus = role => stats?.profession === role ? Math.min(2, stats.profession_level) : 0;
  const master = bonus("fishing_master");
  const stage = raid.stage;
  const notes = [];
  joinBattle(ctx, raid, member);
  if (action === "牵制") {
    raid.rope = Math.max(0, raid.rope - 2 - master);
    notes.push(`收紧船索，还需 ${raid.rope} 点牵制。`);
    if (!raid.rope) raid.stage++;
  } else if (action === "侦察") {
    requireAction(!raid.marks, "已找到弱点，先用破甲或攻击消耗标记。");
    const level = bonus("treasure_hunter");
    raid.marks = 2 + level;
    if (level) raid.supplies = Math.min(3, raid.supplies + 1);
    notes.push(`发现弱点，接下来 ${raid.marks} 次破甲或攻击各增加 10 点。`);
  } else if (action === "补给") {
    requireAction(raid.hull < 100, "船体完好，无需补给。");
    const level = bonus("merchant");
    raid.hull = Math.min(100, raid.hull + 36 + level * 14);
    raid.supplies = Math.min(3, raid.supplies + 1 + level);
    notes.push(`公共船体恢复至 ${raid.hull}/100，备好 ${raid.supplies} 份增伤补给。`);
  } else if (action === "驱散") {
    requireAction(raid.song > 0, "鲸歌尚未响起，先发动攻击。");
    const level = bonus("abyss_hunter");
    raid.song = -level;
    raid.hp = Math.max(0, raid.hp - level * 6);
    notes.push(`打断鲸歌！${level ? `猎手反击 ${level * 6} 点，延缓 ${level} 次攻击。` : ""}`);
  } else if (action === "牵引") {
    raid.pull = Math.max(0, raid.pull - 2 - master);
    notes.push(`距离收网还差 ${raid.pull} 米。`);
    if (!raid.pull) raid.stage++;
  } else {
    requireAction(raid.hull > 0, "船体受损，先发送 #巨兽行动 补给。");
    const hit = (action === "破甲" ? 17 : 21 + (raid.plate === "腹甲" ? 5 : 0)) + master * 4 +
      (raid.marks > 0 ? 10 : 0) + (raid.supplies > 0 ? 8 : 0);
    raid.marks = Math.max(0, raid.marks - 1);
    raid.supplies = Math.max(0, raid.supplies - 1);
    if (action === "破甲") {
      requireAction(!plate || !raid.plate || raid.plate === plate, `本航次已在集中破坏${raid.plate}，请继续破甲。`);
      raid.plate ??= plate || "背鳞";
      raid.armor = Math.max(0, raid.armor - hit);
      notes.push(`击中${raid.plate}，消耗 ${hit} 点护甲，剩余 ${raid.armor}。`);
      if (!raid.armor) {
        notes.push(raid.plate === "腹甲" ? "腹甲碎裂，攻击额外造成 5 点伤害。" : "背鳞脱落，鲸歌对船体的伤害降低 10 点。");
        raid.stage++;
      }
    } else {
      raid.hp = Math.max(0, raid.hp - hit);
      notes.push(`对吞星巨鲸造成 ${hit} 点伤害，剩余 ${raid.hp}/${raid.maxHp}。`);
      if (raid.hp && ++raid.song >= 3) {
        raid.song = 0;
        raid.hull = Math.max(0, raid.hull - (raid.plate === "背鳞" ? 25 : 35));
        notes.push(`鲸歌掀起巨浪，船体剩余 ${raid.hull}/100。`);
      }
    }
  }
  if (raid.stage === 3 && raid.hp === 0) raid.stage++;
  const result = db.prepare(`UPDATE fishing_crew SET energy = energy - 1, contribution = contribution + 1,
    support = support + ?, last_action = ? WHERE group_id = ? AND user_id = ? AND voyage = ? AND energy > 0`)
    .run(Number(support), now, group, user, raid.start);
  requireAction(result.changes === 1, "行动力不足。");
  if (stage !== raid.stage) notes.push(`进入【${RAID_STAGES[raid.stage]}】阶段。`);
  if (stage === 1 && raid.stage === 2) notes.push("首次破甲可选「破甲 背鳞」减伤，或「破甲 腹甲」增伤。");
  if (raid.stage === 5) {
    distribute(ctx, raid);
    notes.push(`全群合力捕获吞星巨鲸！已向 ${raid.rewarded} 位船员发放吞星鲸鳞、追鲸人称号和吞星流光竿饰。`);
  } else {
    notes.push(`行动力 ${member.energy - 1}/${ENERGY_MAX} · 贡献 ${member.contribution + 1} · 推荐 #巨兽行动 ${suggested(raid)}`);
  }
  return notes.join("\n");
}
