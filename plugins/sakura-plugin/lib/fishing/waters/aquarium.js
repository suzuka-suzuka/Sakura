import { getShanghaiHour } from "../../economy/time.js";
import { getWeatherByTime } from "../rules.js";
import { getFishData } from "../fishData.js";
import { DAY, DECOR, EVOLUTION, HOUR, THEMES, TIDE_FISH, canKeep, fishInfo, fishName, isNight, locationName } from "./catalog.js";
import { charge, dateLabel, remaining, requireAction, unlock } from "./store.js";
import { cleanName, fishLabel, livingCount } from "./journey.js";

export const TANK_PAGE_SIZE = 6;
export const GROWTH_NEEDED = 6;
export const FEED_INTERVAL = 6 * HOUR;

function tankFish({ db, group, user }, id) {
  const row = db.prepare(`SELECT * FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND status = 'tank' AND id = ?`).get(group, user, id);
  requireAction(row, "你的水族馆中没有这个编号。");
  return row;
}

export function aquarium(ctx, page = 1) {
  const { db, group, user, profile, now } = ctx;
  const count = db.prepare(`SELECT COUNT(*) AS n FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND status = 'tank'`).get(group, user).n;
  const pages = Math.max(1, Math.ceil(count / TANK_PAGE_SIZE));
  requireAction(page <= pages, `水族馆共有 ${pages} 页。`);
  const rows = db.prepare(`SELECT * FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND status = 'tank' ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(group, user, TANK_PAGE_SIZE, (page - 1) * TANK_PAGE_SIZE);
  // 以三小时为一景，同一时段主人与访客看到的彩蛋相同。参观只读，不触发解锁。
  const tide = Math.floor(now / (3 * HOUR)) + Number(user.slice(-5));
  const moon = isNight(getShanghaiHour(now)) && livingCount(ctx, "fantasy_moonlight_carp") >= 2;
  const concert = livingCount(ctx, "fantasy_chime_fish") >= 3;
  const mimic = count > 0 && tide % 5 === 0 && Boolean(db.prepare(`SELECT 1 FROM fishing_counts
    WHERE group_id = ? AND user_id = ? AND fish_id = 'monster_mimic' AND success_count > 0`).get(group, user));
  return {
    rows, page, pages, count, moon, concert, mimic, title: profile.title,
    silhouette: tide % 3 === 0 && rows.some(row =>
      row.fish_id === "fantasy_leviathan_spawn" && !row.specimen && row.growth > 0),
    theme: THEMES.find(item => item.id === profile.theme) || THEMES[0],
    decor: DECOR.filter(item => profile.displayed.includes(item.id)),
  };
}

export function historicSpecimen(ctx, name) {
  const { db, group, user, now } = ctx;
  const fish = [...getFishData(), ...TIDE_FISH].find(f => f.name === name);
  requireAction(canKeep(fish), "请填写活鱼或首领的完整名称，例如 #制作标本 鲤鱼。");
  const record = db.prepare(`SELECT max_weight, max_weight_at FROM fishing_counts
    WHERE group_id = ? AND user_id = ? AND fish_id = ? AND success_count > 0 AND max_weight > 0`)
    .get(group, user, fish.id);
  requireAction(record, "图鉴里还没有这条鱼的成功重量记录。");
  const old = db.prepare(`SELECT id FROM fishing_specimens
    WHERE group_id = ? AND user_id = ? AND fish_id = ? AND specimen = 1`).get(group, user, fish.id);
  // 历史数据只有各字段汇总，不能据此推断异色与最大重量属于同一尾鱼。
  const origin = JSON.stringify({ id: fish.id, weight: record.max_weight });
  if (old) {
    db.prepare(`UPDATE fishing_specimens SET weight = ?, caught_at = ?, origin = ? WHERE id = ? AND group_id = ? AND user_id = ?`)
      .run(record.max_weight, record.max_weight_at || 0, origin, old.id, group, user);
  } else {
    db.prepare(`INSERT INTO fishing_specimens
      (group_id, user_id, status, fish_id, weight, location, caught_at, updated_at, origin, specimen)
      VALUES (?, ?, 'tank', ?, ?, '', ?, ?, ?, 1)`)
      .run(group, user, fish.id, record.max_weight, record.max_weight_at || 0, now, origin);
  }
  return `${fish.name} · ${record.max_weight} kg 的纪念标本已${old ? "更新" : "入馆"}。仅展示历史最大重量，不能喂养或放生。`;
}

export function renameFish(ctx, id, input) {
  const row = tankFish(ctx, id);
  const nickname = cleanName(input);
  ctx.db.prepare(`UPDATE fishing_specimens SET nickname = ? WHERE group_id = ? AND user_id = ? AND id = ?`)
    .run(nickname, ctx.group, ctx.user, id);
  return `${fishName(row.fish_id)}（${id}）现在叫「${nickname}」了。`;
}

export const NEED_LABELS = {
  水草: "布置摇曳水草", 沉船: "布置古沉船", 珊瑚: "布置赤珊瑚", 同伴: "馆内有另一条活鱼",
  夜晚: "夜间 18 时至次日 6 时", 晴日: "白天且天气晴朗", 星空: "使用星月银河或风铃夜曲背景",
};

function condition(ctx, row) {
  const [next, need] = EVOLUTION.get(row.fish_id) || [];
  if (!next || row.specimen) return null;
  const { profile, now } = ctx;
  const atNight = isNight(getShanghaiHour(now));
  const requirements = {
    水草: () => profile.displayed.includes("grass"),
    沉船: () => profile.displayed.includes("wreck"),
    珊瑚: () => profile.displayed.includes("coral"),
    同伴: () => livingCount(ctx) >= 2,
    夜晚: () => atNight,
    晴日: () => !atNight && getWeatherByTime(now).name === "晴",
    星空: () => ["stars", "concert"].includes(profile.theme),
  };
  return { next, label: NEED_LABELS[need], met: requirements[need](), wait: Math.max(0, row.updated_at + DAY - now) };
}

export function fishDetail(ctx, id) {
  const row = tankFish(ctx, id);
  const origin = JSON.parse(row.origin);
  const evolution = condition(ctx, row);
  const feedDelay = row.fed_at + FEED_INTERVAL - ctx.now;
  return [
    `${fishLabel(row)} · 编号 ${id}${row.specimen ? " · 纪念标本" : ""}`,
    `${dateLabel(row.caught_at, true)} · ${row.specimen ? "历史最大重量" : locationName(origin.location)} · ${fishName(origin.id)} ${origin.weight} kg`,
    `当前 ${row.weight} kg${origin.gold ? " · 金纹" : ""}${row.trips >= 3 ? " · 月痕" : ""} · 回游 ${row.trips} 次`,
    ...(origin.scale ? [`${dateLabel(origin.scale)} · 曾绕道无灯渡，带回一片月鳞。`] : []),
    ...(evolution ? [
      `成长 ${row.growth}/${GROWTH_NEEDED} → ${fishName(evolution.next)}`,
      `${evolution.met ? "✓" : "○"} ${evolution.label} · ${evolution.wait ? `再养 ${remaining(evolution.wait)}` : "已满 24 小时"}`,
      ...(row.growth < GROWTH_NEEDED
        ? [feedDelay > 0 ? `${remaining(feedDelay)} 后可喂食` : "普通饲料 30 币 +2 · 星砂 80 币 +3"]
        : evolution.met && !evolution.wait ? ["已满足进化条件。"] : []),
    ] : [row.specimen ? "仅展示历史纪录。" : "这种鱼已经是最终形态。"]),
  ].join("\n");
}

export function feed(ctx, id, special) {
  const row = tankFish(ctx, id);
  requireAction(condition(ctx, row), "标本或最终形态无需喂食。");
  requireAction(row.growth < GROWTH_NEEDED, "成长已满，无需继续喂食。");
  const delay = row.fed_at + FEED_INTERVAL - ctx.now;
  requireAction(delay <= 0, `它吃饱了，再过 ${remaining(delay)} 可以喂食。`);
  const price = special ? 80 : 30;
  charge(ctx, price, `水族馆喂食 ${fishName(row.fish_id)}`);
  const growth = Math.min(GROWTH_NEEDED, row.growth + (special ? 3 : 2));
  ctx.db.prepare(`UPDATE fishing_specimens SET growth = ?, fed_at = ?
    WHERE group_id = ? AND user_id = ? AND id = ?`).run(growth, ctx.now, ctx.group, ctx.user, id);
  return `喂食${special ? "星砂" : "普通饲料"}花费 ${price} 樱花币，成长 ${growth}/${GROWTH_NEEDED}。${growth >= GROWTH_NEEDED ? "成长已满。" : "6 小时后可再喂。"}`;
}

export function evolve(ctx, id) {
  const row = tankFish(ctx, id);
  const rule = condition(ctx, row);
  requireAction(rule, "这条鱼无法继续进化。");
  requireAction(row.growth >= GROWTH_NEEDED, `成长不足，当前 ${row.growth}/${GROWTH_NEEDED}。`);
  requireAction(!rule.wait, `还需饲养 ${remaining(rule.wait)}。`);
  requireAction(rule.met, `进化条件尚未满足，需${rule.label}。`);
  const [min, max] = fishInfo(row.fish_id).weight;
  const [low, high] = fishInfo(rule.next).weight;
  const progress = Math.max(0, Math.min(1, (row.weight - min) / (max - min)));
  const weight = Math.round((low + progress * (high - low)) * 100) / 100;
  const result = ctx.db.prepare(`UPDATE fishing_specimens SET fish_id = ?, growth = 0, updated_at = ?, weight = ?
    WHERE group_id = ? AND user_id = ? AND id = ? AND status = 'tank' AND fish_id = ? AND growth >= ?`)
    .run(rule.next, ctx.now, weight, ctx.group, ctx.user, id, row.fish_id, GROWTH_NEEDED);
  requireAction(result.changes, "进化已经处理过了。");
  unlock(ctx.profile.discoveries, rule.next);
  return `${fishName(row.fish_id)}进化为【${fishName(rule.next)}】！原始渔获仍保存在馆鱼详情，培育不会改写钓鱼纪录。`;
}

export function decorate(ctx, name, mode) {
  const { profile } = ctx;
  const item = [...THEMES, ...DECOR].find(item => item.name === name);
  requireAction(item, "水族商店没有这件布景。");
  const theme = THEMES.includes(item);
  const list = theme ? profile.themes : profile.decorations;
  if (mode === "购买") {
    requireAction(!list.includes(item.id), "已经拥有这件布景。");
    requireAction(!item.unlock, `需${item.unlock}后解锁。`);
    charge(ctx, item.cost, `水族馆布景 ${name}`);
    unlock(list, item.id);
  } else {
    requireAction(list.includes(item.id), `尚未拥有${name}。`);
    requireAction(theme === (mode === "更换"), theme ? `请用 #更换鱼缸 ${name}` : `请用 #布置鱼缸 ${name}`);
  }
  if (theme) profile.theme = item.id;
  else if (mode === "撤下") profile.displayed = profile.displayed.filter(key => key !== item.id);
  else unlock(profile.displayed, item.id);
  return `${mode === "购买" ? `花费 ${item.cost} 樱花币，` : ""}已${mode === "撤下" ? "撤下" : "布置"}${name}。`;
}
