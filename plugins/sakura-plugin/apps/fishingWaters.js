import db from "../lib/Database.js";
import Setting from "../lib/setting.js";
import { WatersError, actorName, requireAction, withWaters } from "../lib/fishing/waters/store.js";
import { expireSpecimens, journey, recallFish, releasedFish, takeFish } from "../lib/fishing/waters/journey.js";
import { decorate, evolve, feed, fishDetail, historicSpecimen, renameFish } from "../lib/fishing/waters/aquarium.js";
import { castVote, claimSouvenir, resolveVote, revisit } from "../lib/fishing/waters/story.js";
import { raidAction } from "../lib/fishing/waters/raid.js";
import { craft, equip } from "../lib/fishing/waters/workshop.js";
import {
  breedingPanel, dexPanel, eventPanel, guidePanel, panelText, raidPanel, shopPanel, storyPanel, tankPanel, workshopPanel,
} from "../lib/fishing/waters/panels.js";
import { renderPanel } from "../lib/fishing/waters/cards.js";

function number(value) {
  const id = Number(value);
  requireAction(Number.isSafeInteger(id) && id > 0 && id <= 1_000_000_000, "请填写有效的正整数编号或页码。");
  return id;
}

async function tankName(e, user) {
  try {
    const info = String(e.user_id) === user ? e.sender : await e.getInfo(user);
    return actorName(info?.card || info?.nickname) || user;
  } catch {
    return user;
  }
}

// 所有新指令沿用原钓鱼白名单。仅参观命令可以切换查看对象，写操作始终归发送者。
function waterCommand(pattern, run, { visit = false } = {}) {
  return Command(pattern, async e => {
    const groups = Setting.getConfig("economy")?.gamegroups || [];
    if (!e.group_id || !groups.some(id => String(id) === String(e.group_id))) return false;
    try {
      const user = String(visit ? e.at ?? "" : e.user_id);
      requireAction(/^[1-9]\d*$/.test(user), "发送 #参观水族馆 并 @一位群友。");
      const match = e.match || e.msg.match(pattern);
      const result = withWaters(db, { group_id: e.group_id, user_id: user, sender: visit ? null : e.sender }, ctx => {
        const ending = resolveVote(ctx);
        expireSpecimens(db, ctx.now, ctx.group);
        if (ending && run === castVote) return ending;
        return run(ctx, ...match.slice(1).map(s => s?.trim()));
      });
      if (typeof result === "string") {
        await e.reply(result);
      } else {
        if (result.tank) {
          const name = await tankName(e, user);
          result.tank.owner = `${result.tank.title ? `【${result.tank.title}】` : ""}${name}`;
          result.title = `${result.tank.owner}的水族馆`;
        }
        let content;
        try {
          content = segment.image(await renderPanel(result));
        } catch (err) {
          logger.warn(`[海域] 图片渲染失败，改发文字：${err.message}`);
          content = panelText(result);
        }
        await e.reply(content);
      }
    } catch (error) {
      if (error instanceof WatersError) await e.reply(error.message, 10);
      else {
        logger.error(`[海域] 指令处理失败：${error.stack || error}`);
        await e.reply("海域操作遇到异常，请先查看当前进度。", 10);
      }
    }
    return true;
  });
}

export default class FishingWaters extends plugin {
  constructor() {
    // 比通用经济商店先匹配，避免无空格的「购买布景赤珊瑚」被当作购买普通商品。
    super({ name: "钓鱼海域", event: "message.group", priority: 1134 });
  }

  guide = waterCommand(/^#?海域指南$/, guidePanel);
  events = waterCommand(/^#?钓点动态$/, eventPanel);
  journal = waterCommand(/^#?海域图鉴$/, dexPanel);
  breeding = waterCommand(/^#?培育指南$/, breedingPanel);
  keep = waterCommand(/^#?收藏渔获$/, ctx => takeFish(ctx));
  tag = waterCommand(/^#?挂牌放生\s*(.*)$/, (ctx, name) => takeFish(ctx, { name, release: true }));
  adopt = waterCommand(/^#?收藏回游鱼$/, ctx => takeFish(ctx, { visitor: true }));
  sendBack = waterCommand(/^#?再次放生$/, ctx => takeFish(ctx, { visitor: true, release: true }));
  recall = waterCommand(/^#?召回挂牌鱼\s*(\d+)$/, (ctx, id) => recallFish(ctx, number(id)));
  releaseFromTank = waterCommand(/^#?放生馆鱼\s*(\d+)$/, (ctx, id) =>
    takeFish(ctx, { tankId: number(id), release: true }));
  releases = waterCommand(/^#?我的放生记录(?:\s*(\d+))?$/, (ctx, page = "1") => releasedFish(ctx, number(page)));
  history = waterCommand(/^#?回游履历\s*(\d+)(?:\s+(\d+))?$/, (ctx, id, page = "1") => journey(ctx, number(id), number(page)));

  story = waterCommand(/^#?(?:水域怪谈|怪谈线索)$/, storyPanel);
  choose = waterCommand(/^#?怪谈投票\s*(.*)$/, castVote);
  reward = waterCommand(/^#?领取怪谈纪念$/, claimSouvenir);
  restart = waterCommand(/^#?重访怪谈$/, revisit);

  tank = waterCommand(/^#?(?:我的)?水族馆(?:\s*(\d+))?$/, (ctx, page = "1") => tankPanel(ctx, number(page)));
  visit = waterCommand(/^#?参观水族馆\s*(\d*)$/, (ctx, page) => tankPanel(ctx, number(page || 1)), { visit: true });
  display = waterCommand(/^#?制作标本\s*(.*)$/, historicSpecimen);
  detail = waterCommand(/^#?馆鱼详情\s*(\d+)$/, (ctx, id) => fishDetail(ctx, number(id)));
  rename = waterCommand(/^#?鱼类改名\s*(\d+)\s+(.+)$/, (ctx, id, name) => renameFish(ctx, number(id), name));
  feed = waterCommand(/^#?喂鱼\s*(\d+)(?:\s*(星砂))?$/, (ctx, id, special) => feed(ctx, number(id), Boolean(special)));
  evolve = waterCommand(/^#?鱼类进化\s*(\d+)$/, (ctx, id) => evolve(ctx, number(id)));
  store = waterCommand(/^#?水族商店$/, shopPanel);
  scenery = waterCommand(/^#?(购买布景|更换鱼缸|布置鱼缸|撤下装饰)\s*(.+)$/, (ctx, verb, name) =>
    decorate(ctx, name, verb.slice(0, 2)));

  whale = waterCommand(/^#?(?:世界巨兽|巨兽战况)$/, raidPanel);
  act = waterCommand(/^#?巨兽行动\s*(.*)$/, raidAction);
  workshop = waterCommand(/^#?渔具工坊$/, workshopPanel);
  forge = waterCommand(/^#?打造渔具\s*(.*)$/, craft);
  wear = waterCommand(/^#?(装备挂件|更换竿饰|佩戴称号)\s*(.*)$/, (ctx, cmd, name) => equip(ctx, cmd.slice(2), name));
  remove = waterCommand(/^#?卸下挂件$/, ctx => equip(ctx, "挂件", "无"));
}
