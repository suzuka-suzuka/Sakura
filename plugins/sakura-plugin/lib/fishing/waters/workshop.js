import { getShanghaiDateKey } from "../../economy/time.js";
import { DREAM_BAIT, GEAR, gearInfo } from "./catalog.js";
import { charge, giveItem, requireAction, unlock } from "./store.js";

export const DREAM_PRICE = 480;

export function craft(ctx, name) {
  const { db, group, user, profile } = ctx;
  if (name === "眠潮饵") {
    requireAction(ctx.sea.story.endings?.includes("沉眠"), "本群达成「沉眠」结局后解锁眠潮饵配方。");
    charge(ctx, DREAM_PRICE, "渔具工坊 · 眠潮饵 ×3");
    giveItem(ctx, DREAM_BAIT, 3);
    return `消耗 ${DREAM_PRICE} 樱花币，制成眠潮饵 ×3。发送 #装备鱼饵 眠潮饵`;
  }
  const gear = GEAR.find(item => item.name === name);
  requireAction(gear, "没有这张图纸，发送 #渔具工坊 查看。");
  requireAction(!profile.owned.includes(gear.id), "已经拥有这个挂件，无需重复打造。");
  if (gear.scales) {
    requireAction(profile.scales >= gear.scales, `需要吞星鲸鳞 ×${gear.scales}，可参与 #世界巨兽 获得。`);
    profile.scales -= gear.scales;
  } else {
    const spent = db.prepare(`UPDATE inventory SET count = count - 1
      WHERE group_id = ? AND user_id = ? AND item_id = ? AND count >= 1`).run(group, user, gear.item);
    requireAction(spent.changes, `缺少${gear.material} ×1，可在当地宝箱中找到。`);
    db.prepare("DELETE FROM inventory WHERE group_id = ? AND user_id = ? AND item_id = ? AND count = 0")
      .run(group, user, gear.item);
  }
  charge(ctx, gear.cost, `渔具工坊 · ${gear.name}`);
  unlock(profile.owned, gear.id);
  return `消耗 ${gear.cost} 樱花币和${gear.material} ×${gear.scales || 1}，打造成功！\n#装备挂件 ${gear.name}`;
}

export function equip({ profile }, type, name) {
  const key = { 挂件: "equipped", 竿饰: "skin", 称号: "title" }[type];
  if (name === "无" || name === "卸下") {
    profile[key] = null;
    return `已卸下${type}。`;
  }
  const choices = type === "挂件" ? profile.owned.map(id => gearInfo(id)?.name) :
    type === "竿饰" ? profile.skins : profile.titles;
  requireAction(choices.includes(name), `尚未拥有该${type}。已拥有 ${choices.join("、") || "无"}。`);
  profile[key] = type === "挂件" ? GEAR.find(item => item.name === name).id : name;
  return `已装备${type}【${name}】，从下一竿开始生效。`;
}

// 河神和猎手已保线时不消耗每日次数；此挂件本身不发河神折现。
export function protectLine({ profile, now }) {
  const day = getShanghaiDateKey(now);
  if (profile.savedLine === day) return false;
  profile.savedLine = day;
  return true;
}
