import { getShanghaiDateKey } from "../../economy/time.js";
import { DAY, DECOR, THEMES, GEAR, TIDE_FISH, CULTIVATED, EVOLUTION, fishName, hasFerry, hasFerryBoss, locationName } from "./catalog.js";
import { LOCAL, activeIncidents, incidentStatus } from "./incidents.js";
import { CLUES, CLUE_TARGET, ENDINGS, ENDING_GIFTS, WHISPERS, heard, route, storyReady, votes } from "./story.js";
import { ENERGY_MAX, RAID_STAGES, ROLES, SEARCH_TARGET, crewList, suggested } from "./raid.js";
import { dateLabel, remaining } from "./store.js";
import { aquarium, GROWTH_NEEDED, NEED_LABELS } from "./aquarium.js";
import { DREAM_PRICE } from "./workshop.js";
import { fishLabel } from "./journey.js";

export function guidePanel() {
  return {
    title: "海域指南", subtitle: "从第一竿到星海深处", hero: "tide_comet", theme: "stars",
    rows: [
      ["tide_blossom", "追逐潮汐", "#钓点动态 查看事件，再用 #前往钓点 樱花池塘 切换。限定鱼计入 #海域图鉴。"],
      ["tide_salmon", "挂牌与回游", "钓起活鱼后 10 分钟内，可按到账价 #挂牌放生 小樱 或 #收藏渔获。只保留最新一尾。"],
      ["@moonscale", "重逢", "遇见挂牌鱼可 #收藏回游鱼 或 #再次放生。查 #我的放生记录、#回游履历 编号。"],
      ["trash_message_bottle", "第七个倒影", "#水域怪谈 查看群调查。六件遗物齐后 #怪谈投票 归航，结局解锁无灯渡。"],
      ["tide_hare", "水族馆", "#我的水族馆、#参观水族馆 @群友、#水族商店。可用 #制作标本 鲤鱼 展示旧纪录。"],
      ["@feed", "成长与进化", "#培育指南 查路线，#馆鱼详情 编号 查进度。满足条件后可 #鱼类进化 编号。"],
      ["tide_whale", "吞星巨鲸", "全群每轮有 24 小时。正常收鱼补行动力，#世界巨兽 查战况，#巨兽行动 按阶段作战。"],
      ["@dawn", "工坊与纪念", "#渔具工坊 查看图纸。#打造渔具 逆流、#装备挂件 逆流，竿饰和称号单独佩戴。"],
    ],
    footer: "普通垂钓无需额外操作。海域进度按群保存，不跨群计分。",
  };
}

export function eventPanel({ group, sea, profile, now }) {
  const icons = { wreck: "@wreck", blood: "tide_eclipse", kraken: "fantasy_kraken_tentacle", upwell: "fantasy_abyss_lantern" };
  const events = activeIncidents(group, now);
  const current = events[0];
  const next = activeIncidents(group, current.until)[0];
  return {
    title: "钓点动态", subtitle: `${dateLabel(now)}  ·  本群潮讯`, hero: current.fishId,
    rows: [
      ...events.map(event => [event.fishId || icons[event.key], `${locationName(event.location)} · ${event.name}`,
        [event.detail, incidentStatus(event, sea, profile)].filter(Boolean).join("\n"), `还剩 ${remaining(event.until - now)}`]),
      [next.fishId, `下一站 · ${locationName(next.location)}`, `${next.name}，${next.detail}`, dateLabel(current.until)],
      ["@pier", "无灯渡", hasFerryBoss(sea.story) ? "已通航。首领鱼饵可引出镜面鲛皇。" :
        hasFerry(sea.story) ? "已通航。达成「第七人」结局后可挑战镜面鲛皇。" : "跟随 #水域怪谈 解开六件遗物之谜。"],
    ],
    footer: `#前往钓点 ${locationName(current.location)}　·　#海域图鉴　·　#海域指南`,
  };
}

export function storyPanel(ctx) {
  const { story } = ctx.sea;
  const marks = story.clues || CLUES.map(() => 0);
  const done = marks.filter(n => n === CLUE_TARGET).length;
  const echoCount = heard(story);
  const counts = votes(ctx);
  const rows = CLUES.map(([id, , , text], i) => [
    id, fishName(id), marks[i] === CLUE_TARGET ? text : `${route(i)} · 在两端钓鱼调查更快`,
    marks[i] === CLUE_TARGET ? "已解读" : `${marks[i]} / ${CLUE_TARGET}`,
  ]);
  rows.push(["nightmare_abyss_diving_bell", `水下回声 · ${echoCount}/3`,
    [...WHISPERS.slice(0, echoCount), ...(echoCount < 3 ? ["寻找捞尸人、幽灵船与潜水钟，或继续钓鱼。"] : [])].join("\n")]);
  let footer = "任何钓点都能推进，捞到对应遗物直接解读。\n六件遗物齐后可表决，三段回声全部听完解锁第三结局。";
  if (story.ending) {
    rows.push(["@pier", `结局 · ${story.ending}`, ENDINGS[story.ending]]);
    const wait = story.closedAt + DAY - ctx.now;
    footer = `#领取怪谈纪念　·　#前往钓点 无灯渡\n${wait > 0 ? `${remaining(wait)} 后可` : "可以"} #重访怪谈，保留已达成的结局。`;
  } else if (storyReady(story)) {
    for (const [name, gift] of Object.entries(ENDING_GIFTS)) {
      if (name === "第七人" && echoCount < 3) continue;
      rows.push([{ 归航: "tide_guide", 沉眠: "tide_hare", 第七人: "tide_shark" }[name], name, gift, `${counts[name] || 0} 票`]);
    }
    footer = `#怪谈投票 结局名　·　${story.voteUntil ? `还剩 ${remaining(story.voteUntil - ctx.now)}` : "首票开启 30 分钟表决"}\n本轮钓到过渔获即可投票，截止前可以改票。`;
  }
  return {
    title: "第七个倒影", subtitle: `第 ${story.round || 1} 轮　·　线索 ${done}/6　·　已达成 ${story.endings?.join("、") || "无"}`,
    theme: "ferry", map: marks, rows, footer,
  };
}

export function raidPanel(ctx) {
  const { raid } = ctx.sea;
  const active = raid.until > ctx.now;
  const stage = active ? raid.stage : 0;
  const crew = active ? crewList(ctx) : [];
  const member = crew.find(row => row.user_id === ctx.user);
  const profession = ctx.db.prepare("SELECT profession FROM fishing_stats WHERE group_id = ? AND user_id = ?")
    .get(ctx.group, ctx.user)?.profession;
  const stageInfo = [
    `全群正常钓鱼寻找巨鲸　${active ? raid.search : 0} / ${SEARCH_TARGET}`,
    `发送牵制收紧船索 · 还需 ${raid.rope} 点`,
    raid.plate ? `${raid.plate}剩余 ${raid.armor} · 继续破甲或侦察标记弱点` :
      `甲片剩余 ${raid.armor} · 首击决定全群目标\n#巨兽行动 破甲 背鳞 减伤，或 #巨兽行动 破甲 腹甲 增伤。`,
    `${raid.plate === "腹甲" ? "腹甲已破，攻击 +5" : "背鳞已破，船体减伤 10"}\n攻击、驱散、侦察或补给。鲸歌蓄满会损伤船体。`,
    `最终牵引 · 距收网还有 ${raid.pull} 米`,
    `已为 ${raid.rewarded} 名船员发放纪念和鲸鳞。本轮结束后可再启航。`,
  ];
  const rows = [
    ["@skiff", `${RAID_STAGES[stage]} · ${crew.length} 位钓客`, stageInfo[stage]],
    ["@anchor", "我的航次", `${ROLES[profession] || "所有职业和新手都能完成普通及辅助行动"}\n贡献 ${member?.contribution || 0} · 辅助 ${member?.support || 0} · 成功收鱼恢复 1 点行动力`, `行动力 ${member?.energy || 0}/${ENERGY_MAX}`],
  ];
  if (stage === 3 || stage === 2) rows.push(["@lantern", "甲板讯息", `弱点标记 ${raid.marks} 次 · 增伤补给 ${raid.supplies} 份${raid.song < 0 ? ` · 鲸歌延缓 ${-raid.song} 次` : ""}`]);
  const ranking = crew.filter(m => m.contribution > 0).slice(0, 5);
  if (ranking.length) rows.push(["@astral", "本航次贡献", ranking.map((m, i) =>
    `${i + 1}. ${m.actor || m.user_id}　${m.contribution} 点（含辅助 ${m.support}）`).join("\n")]);
  rows.push(["@scale", `吞星鲸鳞 ×${ctx.profile.scales}`,
    "贡献 1 点得鲸鳞 ×1，满 3 点得 ×2。辅助同分。\n捕获后赠追鲸人称号和吞星流光竿饰。"]);
  return {
    title: "吞星巨鲸", subtitle: active ? `本轮还剩 ${remaining(raid.until - ctx.now)}` : "下一次成功垂钓开启 24 小时航次",
    hero: "tide_whale", theme: "voyage", stage, rows,
    meters: stage === 3 ? [["巨鲸生命", raid.hp, raid.maxHp], ["船体", raid.hull, 100], ["鲸歌", Math.max(0, raid.song), 3]] : [],
    footer: stage && stage < 5 ? `推荐 #巨兽行动 ${suggested(raid)}　·　省略动作自动选择　·　每人间隔 5 秒` : "#钓鱼　·　#渔具工坊　·　#海域指南",
  };
}

export function workshopPanel({ profile, db, group, user, sea, now }) {
  const items = db.prepare("SELECT item_id, count FROM inventory WHERE group_id = ? AND user_id = ?")
    .all(group, user);
  const rows = GEAR.map(item => {
    const owned = profile.owned.includes(item.id);
    const count = item.scales ? profile.scales : items.find(row => row.item_id === item.item)?.count || 0;
    const material = `${item.material} ${count}/${item.scales || 1}　·　${item.cost} 币`;
    const used = item.id === "anchor" && profile.savedLine === getShanghaiDateKey(now);
    return [`@${item.id}`, item.name, `${item.effect}${used ? "（今日已用）" : ""}`,
      profile.equipped === item.id ? "装备中" : owned ? "已拥有" : material];
  });
  rows.push(["bait_dream", "眠潮饵 ×3", "同品质下，地方事件限定鱼及渡口鱼权重变为三倍",
    sea.story.endings?.includes("沉眠") ? `${DREAM_PRICE} 币` : "需结局「沉眠」"]);
  rows.push([profile.skin === "吞星流光" ? "tide_rod_cosmos" : "tide_rod_sakura", "纪念收藏",
    `竿饰　${profile.skins.join("、") || "尚未收集"}\n称号　${profile.titles.join("、") || "尚未收集"}`]);
  return {
    title: "渔具工坊", subtitle: `挂件只能装备一件　·　持有鲸鳞 ${profile.scales} 枚`, hero: "@greed", theme: "ruins",
    rows, footer: "#打造渔具 名称　·　#装备挂件 名称　·　#卸下挂件\n#更换竿饰 名称　·　#佩戴称号 名称（填「无」卸下）",
  };
}

export function shopPanel(ctx) {
  const { profile } = ctx;
  return {
    title: "水族商店", subtitle: "背景单选，装饰可同时摆放。购买后自动布置。", hero: "@coral",
    rows: [
      ...THEMES.map(item => [`%${item.id}`, item.name, item.unlock || "主题鱼缸",
        profile.theme === item.id ? "使用中" : profile.themes.includes(item.id) ? "已拥有" : item.unlock ? "待解锁" : `${item.cost} 币`]),
      ...DECOR.map(item => [`@${item.id}`, item.name, "水底装饰",
        profile.displayed.includes(item.id) ? "已布置" : profile.decorations.includes(item.id) ? "已拥有" : `${item.cost} 币`]),
      ["@feed", "成长饲料", "普通饲料 30 币 +2，星砂 80 币 +3。间隔 6 小时，喂食时购买。"],
    ],
    footer: "#购买布景 名称　·　#更换鱼缸 名称　·　#布置鱼缸 名称　·　#撤下装饰 名称",
  };
}

export function breedingPanel() {
  const advanced = new Set([...EVOLUTION.values()].map(([next]) => next));
  const rows = [...EVOLUTION].filter(([base]) => !advanced.has(base)).map(([base, [middle, first]]) => {
    const [last, second] = EVOLUTION.get(middle);
    return [last, [base, middle, last].map(fishName).join("  →  "),
      `第一阶段　${NEED_LABELS[first]}\n第二阶段　${NEED_LABELS[second]}`];
  });
  rows.push(["@feed", "每阶段的成长条件", `成长满 ${GROWTH_NEEDED} 点、养满 24 小时并满足上方条件。每 6 小时可喂一次，普通饲料 30 币 +2，星砂 80 币 +3。忘记喂也不会掉成长。`]);
  return {
    title: "培育指南", subtitle: "五条进化路线　·　培育只改变馆鱼，不改写渔获纪录", hero: "tide_froglet", theme: "concert",
    rows, footer: "#喂鱼 编号 [星砂]　·　#馆鱼详情 编号　·　#鱼类进化 编号\n#水族商店　·　#我的水族馆　·　进化后的馆鱼无法再放生",
  };
}

export function dexPanel({ db, group, user, profile }) {
  const records = db.prepare(`SELECT * FROM fishing_counts WHERE group_id = ? AND user_id = ?
    AND (fish_id GLOB 'tide_*' OR fish_id = 'chest_ferry') AND success_count > 0`).all(group, user);
  const rows = TIDE_FISH.map((fish, i) => {
    const record = records.find(r => r.fish_id === fish.id);
    const hint = i < LOCAL.length ? `${locationName(LOCAL[i][2])} · ${LOCAL[i][1]}` : {
      tide_eclipse: "血月 · 限定狩猎", tide_guide: "无灯渡 · 归航或第七人",
      tide_hare: "无灯渡 · 沉眠或第七人", tide_shark: "第七人 · 无灯渡首领", chest_ferry: "无灯渡 · 直接钓获",
    }[fish.id];
    return [fish.id, fish.name, `${fish.rarity} · ${hint}`, record ?
      `${record.max_weight} kg${record.shiny_count ? " · 异色" : ""}${record.crown_count ? " · 王冠" : ""}` : "未收录"];
  });
  for (const species of CULTIVATED) {
    const [base] = [...EVOLUTION].find(([, [next]]) => next === species.id);
    rows.push([species.id, species.name, `水族馆 · 由${fishName(base)}进化`,
      profile.discoveries.includes(species.id) ? "已培育" : "未培育"]);
  }
  rows.push(["@starchest", "陨星宝匣", "星辉秘境 · 流星雨", profile.starChest ? "已打捞" : "未打捞"]);
  rows.push(["tide_whale", "吞星巨鲸", "全群远征 · #世界巨兽", profile.lastWhale ? "已捕获" : "未捕获"]);
  return {
    title: "海域图鉴", subtitle: `垂钓 ${records.length}/${TIDE_FISH.length}　·　培育 ${CULTIVATED.filter(f => profile.discoveries.includes(f.id)).length}/${CULTIVATED.length}　·　奇遇 ${Number(Boolean(profile.lastWhale)) + Number(Boolean(profile.starChest))}/2`,
    compact: true, theme: "ruins", hero: "tide_hare", rows,
    footer: "海域图鉴独立收藏，不改变常规图鉴的收录奖励。　#钓点动态　·　#水域怪谈",
  };
}

export function tankPanel(ctx, page) {
  const tank = aquarium(ctx, page);
  return {
    title: "水族馆", subtitle: `${tank.theme.name} · 馆藏 ${tank.count} 尾 · ${tank.page} / ${tank.pages} 页`,
    tank, theme: tank.theme.id, rows: tank.rows.map(r => [r.fish_id, fishLabel(r), `编号 ${r.id} · ${r.weight} kg${r.specimen ? " · 标本" : ""}`]),
    footer: tank.rows.length ? "#馆鱼详情 编号　·　#鱼类改名 编号 名字　·　#我的水族馆 页码　·　#水族商店" :
      "成功收鱼后发送 #收藏渔获，或用 #制作标本 鲤鱼 展示历史纪录。　#水族商店",
  };
}

export function panelText(panel) {
  const meters = (panel.meters || []).map(([label, n, max]) => `${label} ${n}/${max}`);
  return [panel.title, panel.subtitle, ...meters, ...panel.rows.map(([, ...fields]) => fields.filter(Boolean).join(" · ")), panel.footer].join("\n");
}
