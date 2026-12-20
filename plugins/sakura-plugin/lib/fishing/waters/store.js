// 海域动作都在短同步事务内执行。渲染、查群名片和发消息必须在提交后进行。
export class WatersError extends Error {}
export function requireAction(ok, message) {
  if (!ok) throw new WatersError(message);
}

export function readSea(db, group) {
  const row = db.prepare("SELECT * FROM fishing_waters WHERE group_id = ?").get(String(group));
  return {
    story: JSON.parse(row?.story ?? "{}"),
    raid: JSON.parse(row?.raid ?? "{}"),
    incidents: JSON.parse(row?.incidents ?? "{}"),
  };
}

export function readProfile(db, group, user) {
  const row = db.prepare("SELECT profile FROM fishing_explorers WHERE group_id = ? AND user_id = ?")
    .get(String(group), String(user));
  return {
    owned: [], equipped: null, themes: ["pond"], theme: "pond", decorations: [], displayed: [],
    skins: [], titles: [], scales: 0, discoveries: [], ...JSON.parse(row?.profile ?? "{}"),
  };
}

export function saveProfile(db, group, user, profile) {
  db.prepare(`INSERT INTO fishing_explorers (group_id, user_id, profile) VALUES (?, ?, ?)
    ON CONFLICT(group_id, user_id) DO UPDATE SET profile = excluded.profile`)
    .run(group, user, JSON.stringify(profile));
}

export function unlock(list, value) {
  if (list.includes(value)) return false;
  list.push(value);
  return true;
}

// 群名片是玩家输入。履历以纯文本展示名字，不能借名片插入 CQ 码或额外的消息行。
export function actorName(value) {
  return Array.from(String(value || "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\[\]<>]/gu, "").trim()).slice(0, 20).join("");
}

export function withWaters(db, e, action, { now = Date.now(), random = Math.random } = {}) {
  const group = String(e.group_id);
  const user = String(e.user_id);
  const actor = actorName(e.sender?.card || e.sender?.nickname);
  return db.transaction(() => {
    const sea = readSea(db, group);
    const profile = readProfile(db, group, user);
    const originalSea = JSON.stringify(sea);
    const originalProfile = JSON.stringify(profile);
    const result = action({ db, group, user, actor, sea, profile, now, random });
    if (result?.then) throw new TypeError("海域事务不允许异步回调");
    if (JSON.stringify(sea) !== originalSea) {
      db.prepare(`INSERT INTO fishing_waters (group_id, story, raid, incidents) VALUES (?, ?, ?, ?)
        ON CONFLICT(group_id) DO UPDATE SET story = excluded.story, raid = excluded.raid, incidents = excluded.incidents`)
        .run(group, JSON.stringify(sea.story), JSON.stringify(sea.raid), JSON.stringify(sea.incidents));
    }
    if (JSON.stringify(profile) !== originalProfile) saveProfile(db, group, user, profile);
    return result;
  }).immediate();
}

export function charge({ db, group, user, now }, cost, note, related = null) {
  if (!Number.isSafeInteger(cost) || cost < 0) throw new TypeError("海域消费金额异常");
  if (cost === 0) return;
  const result = db.prepare(`UPDATE economy SET coins = coins - ?
    WHERE group_id = ? AND user_id = ? AND coins >= ? RETURNING coins`).get(cost, group, user, cost);
  requireAction(result, `需要 ${cost} 樱花币，余额不足。`);
  db.prepare(`INSERT INTO economy_transactions
    (group_id, user_id, type, amount, balance_after, note, related_id, created_at)
    VALUES (?, ?, '支出', ?, ?, ?, ?, ?)`).run(group, user, -cost, result.coins, note, related, now);
}

export function giveItem({ db, group, user }, item, count = 1) {
  db.prepare(`INSERT INTO inventory (group_id, user_id, item_id, count) VALUES (?, ?, ?, ?)
    ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET count = count + excluded.count`)
    .run(group, user, item, count);
}

export function remaining(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  return mins < 60 ? `${mins} 分钟` : `${Math.floor(mins / 60)} 小时` + (mins % 60 ? ` ${mins % 60} 分` : "");
}

export function dateLabel(timestamp, full = false) {
  if (!timestamp) return "早期记录";
  return new Date(timestamp + 8 * 3_600_000).toISOString().slice(full ? 0 : 5, 16).replace("T", " ");
}
