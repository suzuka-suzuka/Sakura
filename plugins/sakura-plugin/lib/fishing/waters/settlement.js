import { expireSpecimens, meetTraveler, offerCatch } from "./journey.js";
import { settleIncidents } from "./incidents.js";
import { investigate, resolveVote } from "./story.js";
import { sail } from "./raid.js";
import { unlock, withWaters } from "./store.js";
import { canKeep } from "./catalog.js";

// 只在成功渔获的原结算事务中调用，且必须已抢到 fishing_attempts 的会话主键。
// 这里不触发网络请求、渲染或独立结算。重复上报和失败竿不会推进剧情或重复发奖。
export function settleWaters(db, group, user, sessionId, catchData, coins = 0, options) {
  if (!catchData?.cast) return "";
  return withWaters(db, { group_id: group, user_id: user, sender: catchData.sender }, ctx => {
    const notes = [];
    const { fish } = catchData;
    const ending = resolveVote(ctx);
    if (ending) notes.push(ending);
    expireSpecimens(db, ctx.now, group);
    offerCatch(ctx, { ...catchData, sessionId }, coins);
    const visitor = meetTraveler(ctx, catchData, notes);
    settleIncidents(ctx, catchData, notes);
    investigate(ctx, catchData, notes, visitor);
    sail(ctx, notes);
    if (fish.id === "tide_shark" && unlock(ctx.profile.titles, "无灯守渡人")) {
      notes.push("面具化成碎片，获得称号「无灯守渡人」。");
    }
    if (canKeep(fish)) notes.push(`10 分钟内可退回 ${coins} 币 · #收藏渔获 或 #挂牌放生 名字（仅最新一尾）`);
    return notes.length ? "\n" + notes.join("\n") : "";
  }, options);
}
