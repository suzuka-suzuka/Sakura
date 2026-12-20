import { DAY, HOUR, canKeep, fishInfo, fishName, locationName } from "./catalog.js";
import { charge, dateLabel, remaining, requireAction, unlock } from "./store.js";

export const HOLD_MS = 10 * 60_000;
export const TRAVEL_PAGE_SIZE = 8;

export function cleanName(value) {
  const name = String(value ?? "").trim().normalize("NFC");
  requireAction(name && [...name].length <= 12 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\[\]<>]/u.test(name),
    "鱼名请写 1～12 个字，不能含换行、隐藏字符或括号标签。");
  return name;
}

export function fishLabel(row) {
  return `${row.nickname ? `「${row.nickname}」` : ""}${row.shiny ? "异色·" : ""}${fishName(row.fish_id)}${row.crown ? " 👑" : ""}`;
}

function remember({ db, group, user, actor, now }, row, action) {
  db.prepare(`INSERT INTO fishing_journey (group_id, user_id, actor, fish_no, action, location, weight, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(group, user, actor, row.id, action, row.location, row.weight, now);
}

export function livingCount({ db, group, user }, fishId = null) {
  return db.prepare(`SELECT COUNT(*) AS n FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND status = 'tank' AND specimen = 0 AND (? IS NULL OR fish_id = ?)`)
    .get(group, user, fishId, fishId).n;
}

function tankBonus(ctx, row) {
  if (row.fish_id !== "fantasy_chime_fish" || livingCount(ctx, row.fish_id) < 3) return "";
  return unlock(ctx.profile.themes, "concert") ? "\n三声铃响！已解锁 #更换鱼缸 风铃夜曲" : "";
}

export function expireSpecimens(db, now, group = null) {
  const scope = group == null ? "" : " AND group_id = ?";
  const args = group == null ? [now] : [now, group];
  db.prepare(`DELETE FROM fishing_specimens WHERE status = 'offer' AND expires_at <= ?${scope}`).run(...args);
  // 无人接手时到点自动回水。按原到期时间计算下一次迁徙，重启不会延长留置。
  db.prepare(`UPDATE fishing_specimens SET status = 'pool', updated_at = MIN(?, expires_at),
    expires_at = 0, target_user_id = NULL
    WHERE status = 'visitor' AND (expires_at <= ? OR target_user_id IS NULL)${scope}`).run(now, ...args);
}

export function offerCatch(ctx, { fish, cast, sessionId, crown }, coins) {
  if (!canKeep(fish)) return;
  const { db, group, user, now } = ctx;
  const origin = { id: fish.id, location: cast.location, weight: fish.actualWeight, gold: Boolean(fish.gilded) };
  db.prepare("DELETE FROM fishing_specimens WHERE group_id = ? AND user_id = ? AND status = 'offer'").run(group, user);
  db.prepare(`INSERT INTO fishing_specimens
    (group_id, user_id, status, fish_id, weight, shiny, crown, location, caught_at, updated_at, expires_at, cost, session_id, origin)
    VALUES (?, ?, 'offer', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(group, user, fish.id, fish.actualWeight, Number(Boolean(fish.isShiny)), Number(Boolean(crown)),
      cast.location, now, now, now + HOLD_MS, coins, sessionId, JSON.stringify(origin));
}

// 原生跨水域种按半天往返；通用鱼、外来物种和渡口鱼留在放生地。
export function travelLocation(row, now) {
  const sites = fishInfo(row.fish_id)?.locations;
  if (sites?.length !== 2 || !sites.includes(row.location)) return row.location;
  const step = Math.floor(Math.max(0, now - row.updated_at) / (12 * HOUR));
  return sites[(sites.indexOf(row.location) + step) % sites.length];
}

// 回游鱼是随竿遇见的旧个体，不覆盖主渔获，不再发币、加经验或刷新图鉴纪录。
export function meetTraveler(ctx, { cast, fish }, notes) {
  const { db, group, user, now, random } = ctx;
  if (!canKeep(fish) || fish.is_boss || random() >= (cast.gear === "current" ? 0.4 : 0.2)) return null;
  if (db.prepare(`SELECT 1 FROM fishing_specimens WHERE group_id = ? AND target_user_id = ? AND status = 'visitor'`)
    .get(group, user)) return null;
  const candidates = db.prepare(`SELECT id, fish_id, location, updated_at FROM fishing_specimens s
    WHERE group_id = ? AND status = 'pool' AND user_id <> ? AND updated_at <= ?
    AND NOT EXISTS (SELECT 1 FROM fishing_journey j WHERE j.group_id = s.group_id AND j.fish_no = s.id
      AND j.user_id = ? AND j.action = '相遇' AND j.created_at > ?) ORDER BY updated_at, id`)
    .all(group, user, now - 5 * 60_000, user, now - 6 * HOUR)
    .filter(row => travelLocation(row, now) === cast.location);
  if (!candidates.length) return null;
  const choice = candidates[Math.floor(random() * candidates.length)];
  const fishRow = db.prepare("SELECT * FROM fishing_specimens WHERE group_id = ? AND id = ?").get(group, choice.id);
  const max = fishInfo(fishRow.fish_id).weight[1];
  const rate = Math.min(0.15, (now - fishRow.updated_at) / (24 * HOUR) * 0.02);
  const weight = Math.max(fishRow.weight, Math.min(max, Math.round(fishRow.weight * (1 + rate) * 100) / 100));
  // 长途回游第一次穿越两地时，个体会途经隐藏渡口。故事标记跟随这条鱼，不能反复触发。
  const origin = JSON.parse(fishRow.origin);
  const foundScale = !origin.scale && cast.location !== fishRow.location;
  if (foundScale) origin.scale = now;
  // 临时持有人未明确接手前保留原放生者，逾期或访客退群时仍可回到原池。
  const row = db.prepare(`UPDATE fishing_specimens SET status = 'visitor', target_user_id = ?, location = ?,
    weight = ?, updated_at = ?, expires_at = ?, trips = trips + 1, origin = ?
    WHERE group_id = ? AND id = ? AND status = 'pool' RETURNING *`)
    .get(user, cast.location, weight, now, now + HOLD_MS, JSON.stringify(origin), group, choice.id);
  if (!row) return null;
  if (foundScale) remember(ctx, { ...row, location: "ferry" }, "拾得月鳞");
  remember(ctx, row, "相遇");
  const first = db.prepare(`SELECT user_id, actor, created_at, weight, location FROM fishing_journey
    WHERE group_id = ? AND fish_no = ? AND action = '放生' ORDER BY id LIMIT 1`).get(group, row.id);
  const history = first ? `${dateLabel(first.created_at)} 由 ${first.actor || first.user_id} 在${locationName(first.location)}放生，${first.weight} kg → ${weight} kg` :
    `来自${locationName(origin.location)}，现在 ${weight} kg`;
  notes.push(`🏷️ 身旁还跟着 ${fishLabel(row)} · 编号 ${row.id}\n${history}，第 ${row.trips} 次回游。` +
    (foundScale ? "\n它绕道无灯渡带回一片月鳞。贴近时，能听见第七支桨的声音。" : "") +
    (row.trips === 3 ? "\n它的鳞片上浮出一弯银月，获得「月痕」外观。" : "") +
    `\n10 分钟内 #收藏回游鱼 或 #再次放生，逾时自动回水。#回游履历 ${row.id}`);
  return { ...row, foundScale };
}

export function takeFish(ctx, { visitor = false, release = false, name = "", tankId = null } = {}) {
  const { db, group, user, now } = ctx;
  const status = tankId !== null ? "tank" : visitor ? "visitor" : "offer";
  const owner = status === "visitor" ? "target_user_id" : "user_id";
  const row = db.prepare(`SELECT * FROM fishing_specimens WHERE group_id = ? AND ${owner} = ? AND status = ?
    AND (status = 'tank' OR expires_at > ?) AND (? IS NULL OR id = ?)`).get(group, user, status, now, tankId, tankId);
  requireAction(row, status === "tank" ? "没有这条馆鱼。" : visitor ? "目前没有待接手的回游鱼。" :
    "没有可赎回的渔获。成功钓到活鱼后 10 分钟内可操作，仅保留最新一条。");
  requireAction(!row.specimen, "纪念标本不能放生。");
  requireAction(!tankId || release, "这条鱼已在馆内。");
  const nickname = name ? cleanName(name) : row.nickname;
  if (release) {
    requireAction(!fishInfo(row.fish_id)?.cultivated && JSON.parse(row.origin).id === row.fish_id,
      "进化后的馆鱼只能留在水族馆。");
    // 暂时被人遇见的鱼还可能回到原主名下，正式接手时才转移名额。
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM fishing_specimens
      WHERE group_id = ? AND user_id = ? AND status IN ('pool', 'visitor')`).get(group, user);
    requireAction(n < 12, "你已有 12 条挂牌鱼在外旅行。满一天可 #召回挂牌鱼 编号 回馆。" +
      (visitor ? "本次相遇可选择 #收藏回游鱼，或等它自动回水。" : ""));
  }
  if (status === "offer") {
    // 已出售渔获只退回实际到账款。亡者抽成、还债和经验仍按原结算，不能被反复触发。
    charge(ctx, row.cost, `${release ? "挂牌放生" : "收藏渔获"} ${fishName(row.fish_id)}`, row.session_id);
    db.prepare(`UPDATE fishing_stats SET total_earnings = MAX(0, total_earnings - ?)
      WHERE group_id = ? AND user_id = ?`).run(row.cost, group, user);
    db.prepare(`UPDATE fishing_attempts SET earnings = 0 WHERE group_id = ? AND user_id = ? AND session_id = ?`)
      .run(group, user, row.session_id);
  }
  const result = db.prepare(`UPDATE fishing_specimens SET status = ?, nickname = ?, cost = 0, updated_at = ?,
    user_id = ?, target_user_id = NULL, expires_at = 0, session_id = NULL
    WHERE group_id = ? AND ${owner} = ? AND id = ? AND status = ?`)
    .run(release ? "pool" : "tank", nickname, now, user, group, user, row.id, status);
  requireAction(result.changes === 1, "这条鱼已处理。");
  remember(ctx, row, release ? "放生" : "入馆");
  const paid = row.cost ? `已退回本次到账的 ${row.cost} 樱花币。` : "";
  return `${paid}${nickname || fishName(row.fish_id)}（编号 ${row.id}）` +
    (release ? `在${locationName(row.location)}挂牌放生了。\n#回游履历 ${row.id}` :
      "已入住水族馆。发送 #我的水族馆 查看。" + tankBonus(ctx, row));
}

export function recallFish(ctx, id) {
  const { db, user, group, now } = ctx;
  const row = db.prepare(`SELECT * FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND id = ? AND status = 'pool'`).get(group, user, id);
  requireAction(row, "该鱼已被接手、正在相遇，或不属于你的挂牌鱼。");
  const wait = row.updated_at + DAY - now;
  requireAction(wait <= 0, `回水满一天才能召回，还需 ${remaining(wait)}。`);
  const location = travelLocation(row, now);
  db.prepare(`UPDATE fishing_specimens SET status = 'tank', location = ?, updated_at = ?
    WHERE group_id = ? AND user_id = ? AND id = ? AND status = 'pool'`).run(location, now, group, user, id);
  remember(ctx, { ...row, location }, "召回");
  return `${fishLabel(row)} 已从${locationName(location)}回到水族馆。${tankBonus(ctx, row)}`;
}

export function releasedFish(ctx, page = 1) {
  const { db, group, user, now } = ctx;
  const rows = db.prepare(`SELECT s.* FROM fishing_specimens s JOIN
    (SELECT fish_no, MAX(id) AS last FROM fishing_journey WHERE group_id = ? AND user_id = ? AND action = '放生'
     GROUP BY fish_no) h ON h.fish_no = s.id WHERE s.group_id = ? ORDER BY h.last DESC LIMIT ? OFFSET ?`)
    .all(group, user, group, TRAVEL_PAGE_SIZE + 1, (page - 1) * TRAVEL_PAGE_SIZE);
  if (!rows.length) return "这一页还没有记录。钓到鱼后发送 #挂牌放生 小樱 试试。";
  return [`🏷️ 我的放生记录 · 第 ${page} 页`, ...rows.slice(0, TRAVEL_PAGE_SIZE).map(row => {
    const where = row.status === "pool" ? locationName(travelLocation(row, now)) :
      row.status === "tank" ? "水族馆" : "遇到钓客";
    return `${row.id} · ${fishLabel(row)} · ${where} · 回游 ${row.trips} 次`;
  }), `#回游履历 编号 · 回水满一天可 #召回挂牌鱼 编号${rows.length > TRAVEL_PAGE_SIZE ? ` · #我的放生记录 ${page + 1}` : ""}`].join("\n");
}

export function journey(ctx, id, page = 1) {
  const { db, group } = ctx;
  const row = db.prepare(`SELECT * FROM fishing_specimens WHERE group_id = ? AND id = ? AND status <> 'offer'`).get(group, id);
  requireAction(row, "本群找不到这个编号的鱼。");
  const history = db.prepare(`SELECT * FROM fishing_journey WHERE group_id = ? AND fish_no = ?
    ORDER BY id DESC LIMIT ? OFFSET ?`).all(group, id, TRAVEL_PAGE_SIZE + 1, (page - 1) * TRAVEL_PAGE_SIZE);
  const origin = JSON.parse(row.origin);
  return [`${fishLabel(row)} · 编号 ${id} · 回游 ${row.trips} 次`,
    `${dateLabel(row.caught_at, true)} · ${locationName(origin.location)} · ${fishName(origin.id)} ${origin.weight} kg`,
    ...history.slice(0, TRAVEL_PAGE_SIZE).map(h => `${dateLabel(h.created_at, true)} · ${h.actor || h.user_id} · ${locationName(h.location)}${h.action} · ${h.weight} kg`),
    history.length > TRAVEL_PAGE_SIZE ? `#回游履历 ${id} ${page + 1}` : "已到旅途的起点。"].join("\n");
}
