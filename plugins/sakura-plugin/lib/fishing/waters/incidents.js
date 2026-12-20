import { getShanghaiHour, getStartOfShanghaiDay } from "../../economy/time.js";
import { BLOOD_EEL, DAY, DREAM_BAIT, HOUR, canKeep, fishInfo, hasFerryBoss, locationName } from "./catalog.js";
import { giveItem, readProfile, saveProfile, unlock } from "./store.js";

// 每三小时一个地方事件，另有一个全日事件。按群和时段推导，不写定时器，不主动发群消息。
export const LOCAL = [
  ["blossom", "樱花满开", "pond", "tide_blossom", "普通池出现樱灯金鱼"],
  ["salmon", "鲑鱼大洄游", "river", "tide_salmon", "精品池出现归潮绯鲑，收鱼有机会多带一尾鲑鱼"],
  ["mist", "迷雾失踪案", "lake", "tide_ray", "稀有池出现雾帆幽鳐，调查进度额外 +2"],
  ["gold", "黄金潮汐", "coast", "tide_sail", "史诗池出现金缕旗鱼，其他鱼也可能染上金纹"],
  ["crab", "螃蟹泛滥", "abyss", "tide_crab", "普通池涌入蓝灯寄居蟹和迷路的寄居蟹"],
  ["meteor", "流星雨", "mystic", "tide_comet", "稀有池出现星陨彗鱼，收鱼偶有装着星河碎片的陨星宝匣"],
];
const SHARED = [
  ["wreck", "沉船浮现", "本群前 5 次成功打捞各得一只当地宝箱，每人一次"],
  ["upwell", "深海上涌", "深海鱼游入浅水，稀有池可以钓到深渊提灯鱼"],
  ["kraken", "克拉肯入侵", "合力收鱼 6 次击退触手，参与者和后续来此收鱼的钓客各得一份修理工具箱"],
  ["blood", "血月", "噩梦权重翻倍。首次噩梦免罚并得净化圣水，另可反猎噬月鳗解锁称号"],
];

export function activeIncidents(group, now) {
  const dayStart = getStartOfShanghaiDay(now);
  const day = Math.floor((dayStart + 8 * HOUR) / DAY);
  const slot = Math.floor((now - dayStart) / (3 * HOUR));
  const seed = [...String(group)].reduce((n, char) => (n * 31 + char.charCodeAt(0)) >>> 0, 0);
  // 每天错开一格。即使只在每天同一时段上线，六天内也能轮齐六种地方事件。
  const index = ((slot - day + seed) % LOCAL.length + LOCAL.length) % LOCAL.length;
  const [key, name, location, fishId, detail] = LOCAL[index];
  // 大事件在早六点轮换，血月只出现在后半场，跨午夜仍算同一次狩猎。
  const sharedDay = day - Number(now < dayStart + 6 * HOUR);
  const until = dayStart + (sharedDay - day + 1) * DAY + 6 * HOUR;
  const [type, title, effect] = SHARED[(sharedDay + seed) % SHARED.length];
  const places = type === "upwell" ? ["pond", "river", "coast"] : LOCAL.map(row => row[2]);
  const site = places[(Math.floor(sharedDay / SHARED.length) + seed) % places.length];
  const events = [{ key, name, location, fishId, detail, until: dayStart + (slot + 1) * 3 * HOUR }];
  if (type !== "blood" || now >= until - 12 * HOUR) {
    events.push({ key: type, name: title, location: site, detail: effect, until });
  }
  return events;
}

export function incidentStatus(event, sea, profile) {
  const state = sea.incidents[event.until] ?? {};
  const claimed = profile.eventRewards?.includes(event.until) ? " · 已领取" : "";
  if (event.key === "wreck") return `还剩 ${5 - (state.salvage || 0)} 箱${claimed}`;
  if (event.key === "kraken") return `击退进度 ${state.tentacles || 0}/6${claimed}`;
  if (event.key === "blood" && claimed) return "今晚已狩猎";
  return "";
}

export function castSnapshot({ profile, sea, group, now }, location, baitId) {
  const events = activeIncidents(group, now).filter(event => event.location === location);
  const gear = profile.equipped;
  const blood = events.find(event => event.key === "blood");
  return {
    location, events, gear, skin: profile.skin, title: profile.title, hour: getShanghaiHour(now), baitId,
    endings: sea.story.endings ?? [],
    hunt: Boolean(blood && !profile.eventRewards?.includes(blood.until)),
  };
}

export function fishingPool(fishData, cast) {
  const pool = [...fishData];
  const add = (id, weight = 1, overrides = {}) => {
    const candidate = { ...fishInfo(id), locations: [cast.location], ...overrides };
    for (let n = 0; n < weight; n++) pool.push(candidate);
  };
  const lure = cast.baitId === DREAM_BAIT ? 3 : 1;
  if (cast.location === "ferry") {
    add("chest_ferry");
    // 所有结局都有当地物种。重访可永久补全另外一条路线。
    if (cast.endings.includes("归航") || hasFerryBoss(cast)) add("tide_guide", lure);
    if (cast.endings.includes("沉眠") || hasFerryBoss(cast)) add("tide_hare", lure);
    if (hasFerryBoss(cast)) add("tide_shark");
  }
  // 重复候选仅影响同稀有度内部的权重，天气、时段、许愿和首领的独立路径照旧。
  if (cast.gear === "current") {
    pool.push(...fishData.filter(fish => fish.locations?.length > 1 && canKeep(fish)));
  }
  for (const event of cast.events) {
    if (event.fishId) add(event.fishId, 5 * lure);
    if (event.key === "crab") add("fish_hermit_crab", 4);
    // 上涌时浅水区也避光，仅此次临时副本全天开放。
    if (event.key === "upwell") add("fantasy_abyss_lantern", 4, { active_hours: [[0, 24]] });
    if (event.key === "blood") add(BLOOD_EEL.id, 3);
  }
  return pool;
}

export function incidentWeights(cast, existing) {
  const factor = cast.gear === "greed" ? 1.5 : 1;
  const blood = cast.events.some(event => event.key === "blood") ? 2 : 1;
  return {
    ...existing,
    宝藏: (existing?.宝藏 ?? 1) * factor,
    噩梦: (existing?.噩梦 ?? 1) * factor * blood,
  };
}

export function applyTideAppearance(fish, cast, random = Math.random) {
  if (!canKeep(fish) || fish.is_boss || fish.isShiny) return;
  const gold = cast.events.some(event => event.key === "gold");
  if (gold && random() < 0.12) fish.gilded = true;
}

export function salmonBonus(fish, cast, random = Math.random) {
  return canKeep(fish) && !fish.is_boss && cast.events.some(event => event.key === "salmon") &&
    random() < 0.15 ? fishInfo("fish_salmon").base_price : 0;
}

// 击退时给先前出力的成员补发奖励。参与标记随个人档案清除，群事件中不保留成员编号。
function rewardDefenders(ctx, until) {
  const { db, group, user } = ctx;
  const helpers = db.prepare(`SELECT user_id FROM fishing_explorers WHERE group_id = ?
    AND user_id <> ? AND json_extract(profile, '$.krakenUntil') = ?`).all(group, user, until);
  for (const { user_id } of helpers) {
    const profile = readProfile(db, group, user_id);
    delete profile.krakenUntil;
    if (!unlock(profile.eventRewards ??= [], until)) continue;
    giveItem({ db, group, user: user_id }, "item_toolkit_repair");
    saveProfile(db, group, user_id, profile);
  }
}

export function settleIncidents(ctx, { cast, fish, perfect, baitId, hunt }, notes) {
  const { profile, sea, now, random } = ctx;
  // 保留一竿的跨日宽限，旧事件不会占用下一次活动的限额。
  for (const until of Object.keys(sea.incidents)) {
    if (Number(until) + HOUR < now) delete sea.incidents[until];
  }
  if (profile.eventRewards) profile.eventRewards = profile.eventRewards.filter(until => until + HOUR >= now);
  if (profile.krakenUntil + HOUR < now) delete profile.krakenUntil;
  if (cast.gear === "petal" && perfect && baitId && !fish.is_boss && random() < 0.2) {
    giveItem(ctx, baitId);
    notes.push("樱吹雪飘落，本竿鱼饵已返还背包。");
  }
  if (fish.is_boss) return;
  if (fish.id === BLOOD_EEL.id && unlock(profile.titles, "逐月者")) {
    notes.push("噬月鳗松口，月亮重新浮上海面。解锁称号「逐月者」。");
  }
  for (const event of cast.events) {
    if (event.key === "meteor" && canKeep(fish) && random() < 0.015) {
      giveItem(ctx, "treasure_mystic_star_fragment");
      profile.starChest = now;
      notes.push("陨星宝匣在钓篓里裂开，获得星河碎片 ×1。");
    }
    if (!["wreck", "kraken", "blood"].includes(event.key)) continue;
    const state = sea.incidents[event.until] ??= {};
    if (event.key === "kraken" && !(state.tentacles >= 6)) {
      state.tentacles = (state.tentacles || 0) + 1;
      if (state.tentacles === 6) {
        delete profile.krakenUntil;
        rewardDefenders(ctx, event.until);
        notes.push("克拉肯退回了海沟！参与者已获修理工具箱，其他人还可在此收鱼领取。");
      } else {
        profile.krakenUntil = event.until;
        notes.push(`击退触手 ${state.tentacles}/6`);
      }
    }
    if (profile.eventRewards?.includes(event.until)) continue;
    if (event.key === "wreck" && !(state.salvage >= 5)) {
      state.salvage = (state.salvage || 0) + 1;
      giveItem(ctx, `chest_${event.location}`);
      notes.push(`从沉船中打捞出${locationName(event.location)}宝箱 ×1，船舱还剩 ${5 - state.salvage} 箱。`);
    } else if (event.key === "kraken" && state.tentacles >= 6) {
      giveItem(ctx, "item_toolkit_repair");
      notes.push("领取护航物资，修理工具箱 ×1。");
    } else if (event.key === "blood" && fish.rarity === "噩梦" && hunt) {
      giveItem(ctx, "item_holy_water");
      notes.push("血月狩猎成功，获得净化圣水 ×1。");
    } else continue;
    (profile.eventRewards ??= []).push(event.until);
  }
}
