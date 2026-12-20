// 只在独立的内存库运行，绝不 import 会打开玩家库的 Database.js 单例。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import Database from "better-sqlite3";
import { GroupDataCleaner } from "../lib/GroupDataCleaner.js";
import { getFishData } from "../lib/fishing/fishData.js";
import { RARITY_CONFIG, WEATHER_CONFIG, resolveBossAttack, selectFishFromData, selectBossFromData } from "../lib/fishing/rules.js";
import { HOUR, DAY, DREAM_BAIT, TIDE_FISH, fishInfo } from "../lib/fishing/waters/catalog.js";
import { readProfile, readSea, withWaters, WatersError } from "../lib/fishing/waters/store.js";
import { activeIncidents, castSnapshot, fishingPool, incidentWeights, settleIncidents } from "../lib/fishing/waters/incidents.js";
import { settleWaters } from "../lib/fishing/waters/settlement.js";
import { expireSpecimens, journey, recallFish, takeFish } from "../lib/fishing/waters/journey.js";
import { aquarium, decorate, evolve, feed, historicSpecimen } from "../lib/fishing/waters/aquarium.js";
import { CLUES, castVote, claimSouvenir, resolveVote, revisit, votes } from "../lib/fishing/waters/story.js";
import { crewList, raidAction, sail } from "../lib/fishing/waters/raid.js";
import { craft, protectLine } from "../lib/fishing/waters/workshop.js";

const schema = fs.readFileSync(new URL("../lib/Database.js", import.meta.url), "utf8")
  .match(/this\.db\.exec\(`([\s\S]*?)`\)/)[1];
const start = Date.parse("2026-01-15T18:00:00+08:00");
function fixture(t) {
  const db = new Database(":memory:");
  db.exec(schema);
  t.after(() => db.close());
  const run = (fn, { now = start, user = 1, group = 100, roll = 0.99 } = {}) =>
    withWaters(db, { group_id: group, user_id: user }, fn, { now, random: () => roll });
  let session = 0;
  function catchFish(id, opts = {}) {
    const cast = run(ctx => castSnapshot(ctx, opts.site ?? "pond"), opts);
    cast.events = opts.events ?? [];
    return settleWaters(db, String(opts.group ?? 100), String(opts.user ?? 1), String(++session), {
      cast, fish: { ...fishInfo(id), actualWeight: opts.weight ?? fishInfo(id).weight[0], isShiny: true },
      crown: true,
    }, opts.coins ?? 0, { now: opts.now ?? start, random: () => opts.roll ?? 0.99 });
  }
  return { db, run, catchFish, profile: (user = 1) => readProfile(db, 100, user), sea: () => readSea(db, 100) };
}

test("隐藏钓点全时段覆盖八档许愿，事件与首领不漏入常规图鉴", () => {
  const data = getFishData();
  assert.ok(data.length && data.every(f => !f.id.startsWith("tide_")));
  for (const ending of ["归航", "沉眠", "第七人"]) {
    const pool = fishingPool(data, { location: "ferry", events: [], endings: [ending] });
    for (const forceRarity of Object.keys(RARITY_CONFIG)) {
      for (const weather of Object.keys(WEATHER_CONFIG)) {
        for (let hour = 0; hour < 24; hour++) {
          const fish = selectFishFromData(pool, { forceRarity, weather, hour, location: "ferry" });
          assert.equal(fish.rarity, forceRarity);
          assert.ok(!fish.is_boss);
        }
      }
    }
    assert.equal(pool.some(f => f.id === "tide_guide"), ending !== "沉眠");
    assert.equal(pool.some(f => f.id === "tide_hare"), ending !== "归航");
    assert.equal(selectFishFromData(pool, { forceRarity: "宝藏", location: "ferry" }).id, "chest_ferry");
    if (ending === "第七人") assert.equal(selectBossFromData(pool, { location: "ferry" }).id, "tide_shark");
    else assert.throws(() => selectBossFromData(pool, { location: "ferry" }), /没有可挑战的首领/);
  }
  const ids = new Set();
  for (let i = 0; i < 8 * 6; i++) {
    const now = start + i * 3 * HOUR;
    const events = activeIncidents("100", now);
    assert.deepEqual(events, activeIncidents("100", now + 1));
    const event = events[0];
    const pool = fishingPool(data, { location: event.location, events: [event] });
    assert.ok(pool.some(f => f.id === event.fishId && f.locations.includes(event.location)));
    ids.add(event.fishId);
  }
  assert.equal(ids.size, 6);
  assert.equal(TIDE_FISH.length, 11);
  const shark = fishInfo("tide_shark");
  assert.equal(resolveBossAttack(shark, Math.random, { tension: 50 }).distanceGain, 6);
  assert.equal(resolveBossAttack(shark, Math.random, { tension: 51 }).tensionGain, 8);
});

test("固定时段六天轮齐地方事件。血月跨午夜不重发，克拉肯补发离线参与者，深海鱼全天上涌", t => {
  const { db, run, catchFish, profile } = fixture(t);
  const days = Array.from({ length: 6 }, (_, i) => start + DAY * i);
  const events = days.map(now => activeIncidents(100, now));
  assert.equal(new Set(events.map(([local]) => local.key)).size, 6);
  const [, blood] = events.find(([, e]) => e.key === "blood");
  assert.equal(activeIncidents(100, blood.until - 1)[1].until, blood.until);
  assert.notEqual(activeIncidents(100, blood.until)[1]?.key, "blood");
  const cast = run(ctx => castSnapshot(ctx, blood.location), { now: blood.until - 8 * HOUR });
  assert.equal(cast.hunt, true);
  const modifiers = incidentWeights({ ...cast, gear: "greed" }, { 宝藏: 2, 噩梦: 0.5 });
  assert.deepEqual(modifiers, { 宝藏: 3, 噩梦: 1.5 });
  for (const now of [blood.until - 8 * HOUR, blood.until - 1]) {
    run(ctx => settleIncidents(ctx, { cast, fish: fishInfo("tide_eclipse"), hunt: true }, []), { now });
  }
  assert.equal(run(ctx => castSnapshot(ctx, blood.location), { now: blood.until - 1 }).hunt, false);
  assert.deepEqual(profile().titles, ["逐月者"]);
  assert.equal(db.prepare("SELECT count FROM inventory WHERE item_id='item_holy_water'").get().count, 1);
  const [, upwell] = events.find(([, e]) => e.key === "upwell");
  const pool = fishingPool(getFishData(), { location: upwell.location, events: [upwell] });
  const fish = selectFishFromData(pool, { forceRarity: "稀有", weather: "晴", hour: 12, location: upwell.location, random: () => 0.9999 });
  assert.equal(fish.id, "fantasy_abyss_lantern");
  assert.deepEqual(fishInfo(fish.id).active_hours, [[18, 24], [0, 6]]);
  const [, kraken] = events.find(([, e]) => e.key === "kraken");
  for (const user of [1, 1, 2, 2, 3, 4, 1, 5]) {
    catchFish("fish_carp", { user, now: kraken.until - HOUR, events: [kraken] });
  }
  const rewards = db.prepare("SELECT count FROM inventory WHERE item_id='item_toolkit_repair'").all();
  assert.deepEqual(rewards.map(r => r.count), [1, 1, 1, 1, 1]);
});

test("同一尾鱼只赎回一次，原结算款足额扣回。跨群隔离、半日迁徙、相遇逾时回水、退群不误删接手者", t => {
  const { db, run, catchFish } = fixture(t);
  db.exec("INSERT INTO economy (group_id,user_id,coins) VALUES ('100','1',44)");
  catchFish("fish_rice_eel", { coins: 45, weight: 2 });
  assert.throws(() => run(ctx => takeFish(ctx)), WatersError);
  assert.equal(db.prepare("SELECT coins FROM economy").get().coins, 44);
  db.exec("UPDATE economy SET coins = 45");
  run(ctx => takeFish(ctx, { release: true, name: "暖暖" }));
  assert.equal(db.prepare("SELECT coins FROM economy").get().coins, 0);
  assert.throws(() => run(ctx => takeFish(ctx)), WatersError);
  assert.throws(() => run(ctx => journey(ctx, 1), { group: 200 }), WatersError);
  assert.doesNotMatch(catchFish("fish_carp", { now: start + HOUR, roll: 0 }), /暖暖/);
  assert.doesNotMatch(catchFish("fish_carp", { now: start + HOUR, site: "river", user: 2, roll: 0 }), /暖暖/);
  const time = start + 13 * HOUR;
  assert.match(catchFish("fish_carp", { now: time, site: "river", user: 2, roll: 0 }), /暖暖/);
  assert.match(run(ctx => journey(ctx, 1)), /无灯渡拾得月鳞/);
  assert.doesNotMatch(catchFish("fish_carp", { now: time, site: "river", user: 3, roll: 0 }), /暖暖/);
  expireSpecimens(db, time + HOUR);
  expireSpecimens(db, time + HOUR, "100");
  assert.deepEqual(db.prepare("SELECT user_id, created_at FROM fishing_journey WHERE action='自动回水'").all(),
    [{ user_id: "2", created_at: time + 10 * 60_000 }]);
  assert.throws(() => run(ctx => takeFish(ctx, { visitor: true }), { user: 2, now: time + HOUR }), WatersError);
  assert.match(catchFish("fish_carp", { now: time + HOUR, site: "river", user: 3, roll: 0 }), /暖暖/);
  run(ctx => takeFish(ctx, { visitor: true }), { user: 3, now: time + HOUR });
  const fish = run(ctx => aquarium(ctx), { user: 3 }).rows[0];
  assert.equal(fish.id, 1);
  assert.equal(fish.trips, 2);
  assert.ok(fish.shiny && fish.crown && fish.weight >= 2 && fish.weight <= fishInfo(fish.fish_id).weight[1]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM economy_transactions").get().n, 1);
  const cleaner = new GroupDataCleaner(db, { getBots: () => [] });
  cleaner.deleteData(100, 1);
  assert.ok(run(ctx => aquarium(ctx), { user: 3 }).count);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fishing_journey WHERE user_id='1'").get().n, 0);
  cleaner.deleteData(100, 3);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fishing_journey").get().n, 0);
});

test("临时遇见者退群后原主仍能召回，放生次数和成长记录没有复制", t => {
  const { run, db, catchFish } = fixture(t);
  catchFish("fish_carp");
  run(ctx => takeFish(ctx, { release: true, name: "涟漪" }));
  const now = start + HOUR;
  assert.match(catchFish("fish_carp", { now, user: 2, roll: 0 }), /涟漪/);
  assert.throws(() => run(ctx => recallFish(ctx, 1), { now }), WatersError);
  new GroupDataCleaner(db, { getBots: () => [] }).deleteData(100, 2);
  expireSpecimens(db, now, "100");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fishing_journey WHERE user_id='2'").get().n, 0);
  assert.throws(() => run(ctx => recallFish(ctx, 1), { now: now + DAY - 1 }), WatersError);
  assert.throws(() => run(ctx => recallFish(ctx, 1), { now: now + DAY, user: 3 }), WatersError);
  run(ctx => recallFish(ctx, 1), { now: now + DAY });
  assert.throws(() => run(ctx => recallFish(ctx, 1), { now: now + DAY }), WatersError);
  const result = run(ctx => aquarium(ctx));
  assert.equal(result.rows[0].nickname, "涟漪");
  assert.equal(result.rows[0].trips, 1);
  assert.equal(result.count, 1);
});

test("布景、喂食冷却、成长和标本不改写图鉴，不凭合计记录制造异色王冠", t => {
  const { db, run, catchFish } = fixture(t);
  db.exec(`INSERT INTO economy (group_id,user_id,coins) VALUES ('100','1',1000);
    INSERT INTO fishing_counts (group_id,user_id,fish_id,success_count,max_weight,shiny_count,crown_count)
    VALUES ('100','1','fish_carp',3,4.57,1,1)`);
  run(ctx => historicSpecimen(ctx, "鲤鱼"));
  run(ctx => historicSpecimen(ctx, "鲤鱼"));
  const sample = run(ctx => aquarium(ctx)).rows[0];
  assert.ok(sample.specimen && !sample.shiny && !sample.crown);
  assert.throws(() => run(ctx => takeFish(ctx, { tankId: sample.id, release: true })), WatersError);
  catchFish("fish_gray_koi");
  run(ctx => takeFish(ctx));
  const id = run(ctx => aquarium(ctx)).rows[0].id;
  run(ctx => feed(ctx, id, true));
  assert.throws(() => run(ctx => feed(ctx, id, true)), WatersError);
  run(ctx => feed(ctx, id, true), { now: start + 6 * HOUR });
  assert.throws(() => run(ctx => evolve(ctx, id), { now: start + DAY }), WatersError);
  run(ctx => decorate(ctx, "摇曳水草", "购买"));
  assert.throws(() => run(ctx => evolve(ctx, id)), WatersError);
  run(ctx => evolve(ctx, id), { now: start + DAY });
  assert.equal(run(ctx => aquarium(ctx)).rows[0].fish_id, "fish_nishiki_koi");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fishing_counts").get().n, 1);
  assert.equal(db.prepare("SELECT coins FROM economy").get().coins, 750);
});

test("职业不限制参与。六件遗物加速，投票改票和补完结局不重复发纪念", t => {
  const { run, catchFish, sea, db } = fixture(t);
  for (const [id] of CLUES) catchFish(id);
  assert.throws(() => run(ctx => castVote(ctx, "第七人")), WatersError);
  for (let i = 0; i < 3; i++) catchFish("nightmare_coast_ghost_ship", { user: 2 });
  run(ctx => castVote(ctx, "归航"));
  run(ctx => castVote(ctx, "沉眠"));
  assert.deepEqual(run(votes), { 沉眠: 1 });
  run(ctx => castVote(ctx, "沉眠"), { user: 2 });
  run(resolveVote, { now: start + HOUR });
  assert.equal(sea().story.ending, "沉眠");
  run(claimSouvenir);
  assert.throws(() => run(claimSouvenir), WatersError);
  assert.equal(db.prepare("SELECT count FROM inventory WHERE item_id=?").get(DREAM_BAIT).count, 3);
  const cast = { location: "ferry", events: [], endings: sea().story.endings, baitId: DREAM_BAIT };
  assert.equal(fishingPool(getFishData(), cast).filter(f => f.id === "tide_hare").length, 3);
  const now = start + 2 * DAY;
  run(revisit, { now });
  for (let i = 0; i < 48; i++) catchFish("fish_carp", { now });
  run(ctx => castVote(ctx, "第七人"), { now });
  run(resolveVote, { now: now + HOUR });
  assert.deepEqual(sea().story.endings, ["沉眠", "第七人"]);
});

test("巨兽同一航次只发一次奖励，提供支援可领奖，跨日重开清空行动力", t => {
  const { db, run, profile, sea } = fixture(t);
  const act = (action, n, user = 1) => run(ctx => raidAction(ctx, action), { user, now: start + 5000 * n });
  for (let i = 0; i < 12; i++) run(ctx => sail(ctx, []));
  run(ctx => sail(ctx, []), { user: 2 });
  act("牵制", 0);
  assert.throws(() => act("破甲", 0), WatersError);
  act("侦察", 1, 2);
  for (let i = 2; i < 25 && sea().raid.stage !== 5; i++) {
    run(ctx => sail(ctx, []), { now: start + i * 5000 });
    act("", i);
  }
  assert.equal(sea().raid.stage, 5);
  assert.equal(profile().scales, 2);
  assert.equal(profile(2).scales, 1);
  assert.throws(() => act("", 26), WatersError);
  assert.equal(profile(2).scales, 1);
  run(ctx => sail(ctx, []), { now: start + DAY });
  assert.deepEqual(run(crewList).map(r => [r.energy, r.contribution]), [[1, 0]]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM fishing_crew").get().n, 2);
});

test("工坊材料与钱同进退，限量沉船不被重复领取，保线按上海日重置", t => {
  const { run, db, profile } = fixture(t);
  db.exec(`INSERT INTO inventory VALUES ('100','1','treasure_pond_sakura_amber',1);
    INSERT INTO economy (group_id,user_id,coins) VALUES ('100','1',479)`);
  assert.throws(() => run(ctx => craft(ctx, "樱吹雪")), WatersError);
  assert.equal(db.prepare("SELECT count FROM inventory").get().count, 1);
  db.exec("UPDATE economy SET coins = 480");
  run(ctx => craft(ctx, "樱吹雪"));
  assert.deepEqual(profile().owned, ["petal"]);
  assert.equal(db.prepare("SELECT coins FROM economy").get().coins, 0);
  assert.throws(() => run(ctx => craft(ctx, "樱吹雪")), WatersError);
  for (const user of [1, 1, 2, 3, 4, 5, 6]) {
    run(ctx => settleIncidents(ctx, {
      cast: { events: [{ key: "wreck", location: "pond", until: start + HOUR }] }, fish: fishInfo("fish_carp"),
    }, []), { user });
  }
  assert.equal(db.prepare("SELECT SUM(count) n FROM inventory WHERE item_id='chest_pond'").get().n, 5);
  assert.ok(run(protectLine));
  assert.equal(run(protectLine), false);
  assert.ok(run(protectLine, { now: start + 6 * HOUR }));
});
