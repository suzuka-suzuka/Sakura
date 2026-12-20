import { getFishData } from "../fishData.js";
import { BOSS_BASE_DIFFICULTY, FISHING_DESTINATIONS } from "../rules.js";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
export const locationName = id => FISHING_DESTINATIONS[id]?.name ?? "旧水域";

// 只在当期事件或渡口临时加入候选池，永远不改常规图鉴分母和六地开图条件。
function species(id, name, rarity, base_price, difficulty, weight, description) {
  return { id, name, rarity, base_price, difficulty, weight, description, active_hours: [[0, 24]] };
}
const EVENT_FISH = [
  species("tide_blossom", "樱灯金鱼", "普通", 15, 10, [0.8, 3.2], "捧在手心时，尾巴上的花瓣还会一片片张开。"),
  species("tide_salmon", "归潮绯鲑", "精品", 36, 30, [3.3, 15], "每一条浪纹，都记着它曾经逆流而上的一段水路。"),
  species("tide_ray", "雾帆幽鳐", "稀有", 81, 72, [12, 35], "雾里一片小帆，靠岸才发现船底是空的。"),
  species("tide_sail", "金缕旗鱼", "史诗", 144, 113, [28, 78], "背鳍割开暮色，身后留下一线金光。"),
  species("tide_crab", "蓝灯寄居蟹", "普通", 16, 9, [1, 4], "它把打捞来的旧灯挂在背上，替漆黑的海沟守夜。"),
  species("tide_comet", "星陨彗鱼", "稀有", 86, 69, [8, 26], "它游过时，水下也会有人合起双手许愿。"),
];
export const BLOOD_EEL = species("tide_eclipse", "噬月鳗", "噩梦", 0, 76, [16, 28],
  "它在替海面吞下血月。取下口中的红珠，就能将这场噩梦封进一滴水里。");
export const FERRY_FISH = [
  species("tide_guide", "引航灯鱼", "精品", 34, 33, [3, 16], "六盏暖灯归港，最后一盏为没能上船的人长明。"),
  species("tide_hare", "眠潮海兔", "普通", 14, 8, [0.6, 3.5], "两只耳朵贴着水底，在听很远很远的摇篮曲。"),
  species("chest_ferry", "月影星匣", "宝藏", 0, 20, [6.5, 9], "打捞上来的匣子没有锁孔。把它举到水面上，倒影中的锁才会打开。"),
  {
    ...species("tide_shark", "镜面鲛皇", "传说", 800, BOSS_BASE_DIFFICULTY, [140, 205],
      "它曾背负一整船人的倒影。面具裂开时，船底传来三声敲击。"),
    locations: ["ferry"], is_boss: true, hp: 180, attack: 8, boss_exp: 200,
    reward_chest_id: "chest_ferry", fight_timeout_seconds: 60,
    boss_mechanic: { type: "mirror_tide", name: "镜潮反照", threshold: 50, tension: 8, distance: 4,
      description: "反击时张力超过 50，倒影会缠线，张力再升 8 点。否则它潜入镜面，额外游远 4 点。" },
  },
];
export const TIDE_FISH = [...EVENT_FISH, BLOOD_EEL, ...FERRY_FISH];
export const DREAM_BAIT = "bait_dream";
export const hasFerryBoss = story => Boolean(story?.endings?.includes("第七人"));

export const CULTIVATED = [
  ["tide_froglet", "星辉幼蛙", [1, 4]], ["tide_moonfrog", "星月灵蛙", [4, 15]],
  ["tide_leviathan", "深海利维坦", [125, 215]], ["tide_flame", "焰心锦鲤", [8, 15]],
  ["tide_meteor", "流星鱼", [4, 12]], ["tide_nebula", "星云巨鲸", [60, 175]],
].map(([id, name, weight]) => ({ id, name, weight, cultivated: true }));
const fishById = new Map([...getFishData(), ...TIDE_FISH, ...CULTIVATED].map(fish => [fish.id, fish]));
export const fishInfo = id => fishById.get(id);
export const fishName = id => fishInfo(id)?.name ?? "未知渔获";
export const canKeep = fish => Boolean(fish && !fish.cultivated && !fish.isTorpedo && !fish.isFortuneBag &&
  !["垃圾", "宝藏", "噩梦"].includes(fish.rarity) && fishById.has(fish.id));

export const THEMES = [
  { id: "pond", name: "樱花浅池", cost: 0 },
  { id: "ruins", name: "深海遗迹", cost: 888 },
  { id: "stars", name: "星月银河", cost: 1288 },
  { id: "concert", name: "风铃夜曲", unlock: "馆内集齐三条活体风铃鱼" },
];
export const DECOR = [
  { id: "grass", name: "摇曳水草", cost: 90 },
  { id: "coral", name: "赤珊瑚", cost: 180 },
  { id: "wreck", name: "古沉船", cost: 360 },
];
export const EVOLUTION = new Map([
  ["fish_gray_koi", ["fish_nishiki_koi", "水草"]],
  ["fish_nishiki_koi", ["fish_golden_koi", "同伴"]],
  ["fantasy_glow_tadpole", ["tide_froglet", "水草"]],
  ["tide_froglet", ["tide_moonfrog", "夜晚"]],
  ["fantasy_leviathan_spawn", ["tide_leviathan", "沉船"]],
  ["tide_leviathan", ["fantasy_eclipse_leviathan", "夜晚"]],
  ["fantasy_ember_koi", ["tide_flame", "珊瑚"]],
  ["tide_flame", ["fantasy_phoenix_koi", "晴日"]],
  ["fantasy_starlet", ["tide_meteor", "夜晚"]],
  ["tide_meteor", ["tide_nebula", "星空"]],
]);

export const GEAR = [
  { id: "petal", name: "樱吹雪", item: "treasure_pond_sakura_amber", material: "百年樱珀", cost: 480, effect: "完美收竿有 20% 返还本竿非首领鱼饵" },
  { id: "current", name: "逆流", item: "treasure_river_golden_scale", material: "河神金鳞", cost: 480, effect: "跨水域鱼权重翻倍，回游相遇率翻倍" },
  { id: "lantern", name: "雾中灯", item: "treasure_lake_bronze_mirror", material: "雾湖古镜", cost: 480, effect: "调查进度 +1，额外照亮一段暗线" },
  { id: "greed", name: "贪欲之钩", item: "treasure_coast_black_pearl", material: "暮潮黑珍珠", cost: 680, effect: "宝藏与噩梦的抽取权重各 +50%" },
  { id: "anchor", name: "不沉者", item: "treasure_abyss_dragon_ambergris", material: "深海龙涎香", cost: 680, effect: "每天保住一次本会断掉的鱼线" },
  { id: "astral", name: "观星者", item: "treasure_mystic_star_fragment", material: "星河碎片", cost: 880, effect: "夜间自然异色概率提高至 2%" },
  { id: "dawn", name: "破晓", material: "吞星鲸鳞", scales: 3, cost: 1288, effect: "首领攻击伤害 +25%，非首领控制力 −10%" },
];
export const gearInfo = id => GEAR.find(gear => gear.id === id);
export const isNight = hour => hour >= 18 || hour < 6;
export const hasFerry = story => Boolean(story?.endings?.length);
