import { DAY, DREAM_BAIT, HOUR, fishName, locationName } from "./catalog.js";
import { giveItem, remaining, requireAction, unlock } from "./store.js";

export const CLUES = [
  ["trash_newspaper", "pond", "river", "旧报纸上的遇难者名单被雨水洗掉了，只剩一句「六人平安归来」。"],
  ["trash_message_bottle", "river", "coast", "「救生艇上只有六人，水里怎么有七个倒影？」信纸背面画着一盏灯。"],
  ["trash_diving_helmet", "coast", "abyss", "铜盔里有三声轻响。旧港的潜水员这样告诉同伴，自己还活着。"],
  ["trash_rune_slate", "abyss", "mystic", "石板记录着一次交换。一个人将影子留在水底，换来六张回程的船票。"],
  ["trash_fog_lantern", "mystic", "lake", "灯芯里卷着半张船票。那道月牙形齿痕，和湖里的面具鲛鱼一模一样。"],
  ["trash_umbrella", "lake", "pond", "伞柄刻着渡工的名字。每年落樱的夜里，岸边总有人为他撑着这把伞。"],
];
export const CLUE_TARGET = 8;
export const WHISPERS = [
  "捞尸人的长钩从不碰活人。他一直在替渡工找回沉下去的影子。",
  "催债铃每响六次，幽灵船便空等一次。第七张票没有人来领。",
  "舱门上的抓痕从里面延伸到外面。渡工逃出来了，面具下正是他的倒影。",
];
export const ENDINGS = {
  归航: "你们把灯挂上伞尖。六个倒影靠岸后，第七个留在了水面，为迷路的鱼照亮回家的路。",
  沉眠: "铜盔与旧灯一起沉入湖心。铃声停了。水底有一只海兔，抱着最后一张船票睡着了。",
  第七人: "你们没有数人，而是数了桨。第七支桨还在动。面具落水，渡工第一次坐到了乘客那一边。",
};
export const ENDING_GIFTS = {
  归航: "引航灯鱼、樱灯归航竿饰",
  沉眠: "眠潮海兔、眠潮饵 ×3 及其制作配方",
  第七人: "镜面鲛皇、两种渡口鱼、第七人称号",
};
const ECHOES = new Set(["nightmare_lake_corpse_fisher", "nightmare_coast_ghost_ship", "nightmare_abyss_diving_bell"]);

function startChapter(round, endings) {
  return { round, endings, clues: CLUES.map(() => 0), echoes: 0, leads: 0 };
}
export const storyReady = story => story.clues?.every(value => value >= CLUE_TARGET);
export const heard = story => Math.min(WHISPERS.length, Math.floor((story.echoes || 0) / 12));
export const route = i => CLUES[i].slice(1, 3).map(locationName).join(" ↔ ");

export function votes({ db, group, sea }) {
  const rows = db.prepare(`SELECT vote, COUNT(*) AS n FROM fishing_explorers
    WHERE group_id = ? AND vote_round = ? GROUP BY vote`).all(group, sea.story.round || 1);
  return Object.fromEntries(rows.map(row => [row.vote, row.n]));
}

// 有效投票到期才结局。成员全退群时取消空白表决，允许后来者续投。
export function resolveVote(ctx) {
  const { story } = ctx.sea;
  if (!story.voteUntil || story.ending || ctx.now < story.voteUntil) return "";
  const counts = votes(ctx);
  const choices = Object.keys(ENDINGS).filter(name => counts[name] > 0);
  if (!choices.length) {
    delete story.voteUntil;
    return "";
  }
  choices.sort((a, b) => counts[b] - counts[a] ||
    Number(story.endings.includes(a)) - Number(story.endings.includes(b)) ||
    Number(b === "第七人") - Number(a === "第七人"));
  story.ending = choices[0];
  story.closedAt = story.voteUntil;
  unlock(story.endings, story.ending);
  return `【第七个倒影 · ${story.ending}】${ENDINGS[story.ending]}\n无灯渡已开放。发送 #领取怪谈纪念`;
}

export function investigate(ctx, { fish, cast }, notes, visitor) {
  const { sea, profile } = ctx;
  if (!sea.story.round) sea.story = startChapter(1, []);
  const story = sea.story;
  if (story.ending) return;
  profile.storyRound = story.round;
  if (++story.leads === 1) {
    notes.push("一只旧瓶撞上船舷。「救生艇只有六个人，水里怎么有七个倒影？」本群开启 #水域怪谈");
  }
  const index = CLUES.findIndex(([id]) => fish.id === id);
  const previous = heard(story);
  const twilight = cast.gear === "lantern";
  story.echoes = Math.min(36, story.echoes + 1 + (twilight ? 1 : 0) +
    (visitor?.foundScale ? 12 : visitor ? 4 : 0) + (ECHOES.has(fish.id) ? 12 : 0));
  for (let i = previous; i < heard(story); i++) notes.push(`水下回声 ${i + 1}/3 · ${WHISPERS[i]}`);
  if (storyReady(story)) return;

  // 任一钓点都可推进。就近调查更快，实物直接解开对应的线索。
  const advance = (i, points) => {
    if (i < 0 || story.clues[i] >= CLUE_TARGET) return;
    story.clues[i] = Math.min(CLUE_TARGET, story.clues[i] + points);
    if (story.clues[i] === CLUE_TARGET) {
      notes.push(`线索 · ${fishName(CLUES[i][0])}\n${CLUES[i][3]}`);
    }
  };
  advance(index, CLUE_TARGET);
  const near = CLUES.findIndex((entry, i) => story.clues[i] < CLUE_TARGET &&
    entry.slice(1, 3).includes(cast.location));
  const target = near >= 0 ? near : story.clues.findIndex(value => value < CLUE_TARGET);
  advance(target, (near >= 0 ? 2 : 1) + (twilight ? 1 : 0) +
    (cast.events.some(event => event.key === "mist") ? 2 : 0));
  if (storyReady(story)) notes.push("六件遗物已齐！查看 #水域怪谈，投票选择结局。");
}

export function castVote(ctx, choice) {
  const { story } = ctx.sea;
  requireAction(storyReady(story) && !story.ending, "本轮尚未进入表决或已经结局，发送 #水域怪谈 查看进度。");
  requireAction(ctx.profile.storyRound === story.round, "本轮成功钓鱼一次就可以投票。");
  requireAction(Object.hasOwn(ENDINGS, choice), "可选 归航、沉眠、第七人。");
  requireAction(choice !== "第七人" || heard(story) === 3, "还没听完三段水下回声，继续垂钓或寻找捞尸人、幽灵船和潜水钟。");
  story.voteUntil ??= ctx.now + HOUR / 2;
  ctx.db.prepare(`UPDATE fishing_explorers SET vote_round = ?, vote = ? WHERE group_id = ? AND user_id = ?`)
    .run(story.round, choice, ctx.group, ctx.user);
  return `已投给【${choice}】。还有 ${remaining(story.voteUntil - ctx.now)}，截止前可以改票。`;
}

export function revisit({ sea, now }) {
  const { story } = sea;
  requireAction(story.ending, "本轮调查还未结束。");
  requireAction(now >= story.closedAt + DAY, `再过 ${remaining(story.closedAt + DAY - now)} 才能重访。`);
  sea.story = startChapter(story.round + 1, story.endings);
  return "新一轮【第七个倒影】已开始。渡口和所有已解锁结局都已保留。";
}

export function claimSouvenir(ctx) {
  const { profile, sea } = ctx;
  const gifts = [];
  profile.souvenirs ??= [];
  for (const name of sea.story.endings || []) {
    if (!unlock(profile.souvenirs, name)) continue;
    if (name === "归航") {
      unlock(profile.skins, "樱灯归航");
      gifts.push("竿饰「樱灯归航」");
    } else if (name === "沉眠") {
      giveItem(ctx, DREAM_BAIT, 3);
      gifts.push("眠潮饵 ×3，发送 #装备鱼饵 眠潮饵");
    } else if (name === "第七人") {
      unlock(profile.titles, "第七人");
      gifts.push("称号「第七人」");
    }
  }
  requireAction(gifts.length, "还没有新的结局纪念可以领取。");
  return `怪谈纪念已领取 · ${gifts.join("、")}\n#前往钓点 无灯渡 · #更换竿饰 名称 · #佩戴称号 名称`;
}
