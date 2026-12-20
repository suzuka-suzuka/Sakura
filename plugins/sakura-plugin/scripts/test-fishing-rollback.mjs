// 用独立的临时 WAL 数据库验证回退，不能导入会初始化玩家库的 Database.js。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { rollbackFishingWaters } from '../lib/migrations/rollbackFishingWaters.js';

const schema = fs.readFileSync(new URL('../lib/Database.js', import.meta.url), 'utf8')
  .match(/this\.db\.exec\(\x60([\s\S]*?)\x60\)/)[1];

function fixture(t, { waters = true } = {}) {
  const root = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, 'sakura-rollback-'));
  const db = new Database(path.join(dir, 'sakura.sqlite'));
  t.after(() => {
    db.close();
    if (path.dirname(fs.realpathSync(dir)) === root && !fs.lstatSync(dir).isSymbolicLink()) {
      fs.rmSync(dir, { recursive: true });
    }
  });
  db.pragma('journal_mode = WAL');
  db.exec(schema);
  assert.equal(rollbackFishingWaters(db), null);
  assert.ok(!fs.existsSync(path.join(dir, 'backups')));
  if (!waters) return { db, dir };
  db.exec(`
    CREATE TABLE fishing_waters (group_id TEXT);
    CREATE TABLE fishing_specimens (id INTEGER PRIMARY KEY);
    CREATE TABLE fishing_journey (fish_no INTEGER);
    CREATE TABLE fishing_crew (group_id TEXT);
    CREATE TABLE fishing_explorers (group_id TEXT, user_id TEXT, profile TEXT);
    INSERT INTO fishing_explorers VALUES ('1','2','{"scales":4}');
    INSERT INTO fishing_specimens VALUES (7);
    INSERT INTO economy (group_id, user_id, coins) VALUES ('1','2',100), ('9','2',650);
    INSERT INTO fishing_stats (group_id, user_id, total_earnings, fishing_exp, location, bait)
      VALUES ('1','2',50,77,'ferry','bait_dream'), ('9','2',99,12,'lake','bait_worm');
    INSERT INTO fishing_attempts VALUES ('a','1','2','tide_guide',1,0,10);
    INSERT INTO fishing_counts (group_id,user_id,fish_id,count,success_count)
      VALUES ('1','2','fish_carp',6,5), ('1','2','tide_guide',1,1);
    INSERT INTO inventory VALUES ('1','2','treasure_pond_sakura_amber',2),
      ('1','2','bait_dream',4), ('1','2','bait_boss',1), ('1','2','chest_ferry',2), ('1','2','chest_lake',1);
    INSERT INTO pond_torpedoes VALUES ('1','2',1,'pond'), ('1','2',2,'ferry');
    INSERT INTO pond_fortune_bags (group_id,owner_id,location,message,image,status,amount,created_at)
      VALUES ('1','2','ferry','旧福袋',X'ABCD','hooked',80,1);
    INSERT INTO economy_transactions (group_id,user_id,type,amount,note,related_id,created_at) VALUES
      ('1','2','收入',146,'钓鱼出售 引航灯鱼','a',1),
      ('1','2','支出',-146,'收藏渔获 引航灯鱼','a',2),
      ('1','2','支出',-30,'挂牌放生 鲤鱼','已清理的会话',3),
      ('1','2','支出',-80,'水族馆喂食 灰锦鲤',NULL,4),
      ('1','2','支出',-480,'渔具工坊 · 樱吹雪',NULL,5),
      ('1','2','支出',-1288,'渔具工坊 · 破晓',NULL,6),
      ('1','2','支出',-90,'水族馆布景 摇曳水草',NULL,7),
      ('9','2','支出',-8,'购买 蚯蚓',NULL,8),
      ('9','2','支出',-5,'渔具工坊 · 樱吹雪',NULL,9),
      ('9','2','支出',-12,'收藏渔获 鲤鱼',NULL,10);
  `);
  return { db, dir };
}

function addRecordFields(db) {
  db.exec(`
    ALTER TABLE fishing_counts ADD COLUMN crown_count INTEGER DEFAULT 0;
    ALTER TABLE fishing_counts ADD COLUMN max_weight_at INTEGER;
    CREATE INDEX idx_fishing_counts_group_fish ON fishing_counts (group_id, fish_id);
    INSERT INTO data_migrations VALUES ('fishing_crown_backfill', 1);
    INSERT INTO fishing_counts
      (group_id,user_id,fish_id,count,success_count,max_weight,shiny_count,crown_count,max_weight_at)
      VALUES ('7','8','fish_carp',13,11,72.25,2,4,123456);
  `);
}

test('只有王冠的旧库也先备份，删除旧字段和专用索引，保留个人图鉴及其他迁移标记', t => {
  const { db, dir } = fixture(t, { waters: false });
  addRecordFields(db);
  db.exec("INSERT INTO data_migrations VALUES ('rollback_fishing_waters_ff26c85', 2)");
  const result = rollbackFishingWaters(db);
  assert.equal(result.waters, false);
  assert.equal(result.records, true);
  const backup = new Database(result.backup, { readonly: true, fileMustExist: true });
  try {
    assert.deepEqual(backup.prepare('SELECT crown_count, max_weight_at FROM fishing_counts').raw().get(), [4, 123456]);
  } finally {
    backup.close();
  }
  assert.deepEqual(db.prepare('SELECT * FROM fishing_counts').get(), {
    group_id: '7', user_id: '8', fish_id: 'fish_carp', count: 13, success_count: 11, max_weight: 72.25, shiny_count: 2,
  });
  assert.ok(!db.pragma('index_list(fishing_counts)').some(row => row.name === 'idx_fishing_counts_group_fish'));
  assert.deepEqual(db.prepare('SELECT * FROM data_migrations').raw().all(), [['rollback_fishing_waters_ff26c85', 2]]);
  assert.equal(rollbackFishingWaters(db), null);
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
});

test('尚未建立迁移表、仅存在部分旧字段时也可以安全清理', t => {
  const { db } = fixture(t, { waters: false });
  db.exec('DROP TABLE data_migrations; ALTER TABLE fishing_counts ADD COLUMN max_weight_at INTEGER');
  assert.equal(rollbackFishingWaters(db).records, true);
  assert.ok(!db.pragma('table_info(fishing_counts)').some(row => row.name === 'max_weight_at'));
  assert.equal(rollbackFishingWaters(db), null);
});

test('删列失败时连同海域退款和已删除的列一起回滚，修复后只退一次', t => {
  const { db } = fixture(t);
  addRecordFields(db);
  db.exec('CREATE INDEX test_dependency ON fishing_counts(max_weight_at)');
  assert.throws(() => rollbackFishingWaters(db), /test_dependency/);
  assert.deepEqual(db.prepare("SELECT crown_count, max_weight_at FROM fishing_counts WHERE group_id='7'").raw().get(), [4, 123456]);
  assert.ok(db.pragma('index_list(fishing_counts)').some(row => row.name === 'idx_fishing_counts_group_fish'));
  assert.equal(db.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 100);
  assert.equal(db.prepare('SELECT id FROM fishing_specimens').pluck().get(), 7);
  assert.deepEqual(db.prepare('SELECT name FROM data_migrations').pluck().all(), ['fishing_crown_backfill']);
  db.exec('DROP INDEX test_dependency');
  const result = rollbackFishingWaters(db);
  assert.equal(result.refunds, 6);
  assert.equal(result.records, true);
  assert.equal(db.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 2214);
  assert.equal(rollbackFishingWaters(db), null);
});

test('海域回退先保存含 WAL 的整库，仅退可核对的支出，恢复旧物品和收益，重复启动不重发', t => {
  const { db, dir } = fixture(t);
  const result = rollbackFishingWaters(db);
  const backup = new Database(result.backup, { readonly: true, fileMustExist: true });
  try {
    assert.equal(backup.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 100);
    assert.equal(backup.prepare('SELECT id FROM fishing_specimens').pluck().get(), 7);
    assert.equal(backup.prepare('SELECT COUNT(*) FROM economy_transactions').pluck().get(), 10);
    assert.equal(backup.pragma('integrity_check', { simple: true }), 'ok');
  } finally {
    backup.close();
  }
  assert.equal(result.refunds, 6);
  assert.equal(result.coins, 2114);
  assert.deepEqual(db.prepare('SELECT coins FROM economy ORDER BY group_id').pluck().all(), [2214, 650]);
  assert.deepEqual(db.prepare("SELECT balance_after FROM economy_transactions WHERE type='退款' ORDER BY id").pluck().all(),
    [246, 276, 356, 836, 2124, 2214]);
  assert.deepEqual(db.prepare('SELECT total_earnings, fishing_exp, location, bait FROM fishing_stats ORDER BY group_id').raw().all(),
    [[226, 77, 'pond', null], [99, 12, 'lake', 'bait_worm']]);
  assert.deepEqual(db.prepare('SELECT fish_id, earnings FROM fishing_attempts').raw().all(), [[null, 146]]);
  assert.deepEqual(db.prepare('SELECT fish_id, success_count FROM fishing_counts').raw().all(), [['fish_carp', 5]]);
  assert.deepEqual(Object.fromEntries(db.prepare('SELECT item_id, count FROM inventory').raw().all()),
    { bait_boss: 1, chest_lake: 3, torpedo: 1, treasure_pond_sakura_amber: 3 });
  assert.deepEqual(db.prepare('SELECT location, timestamp FROM pond_torpedoes').raw().all(), [['pond', 1]]);
  assert.deepEqual(db.prepare('SELECT location, amount, status, hex(image) FROM pond_fortune_bags').raw().all(),
    [['pond', 80, 'active', 'ABCD']]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(path.dirname(result.backup), 'whale-scales.json'), 'utf8'))[0].total, 7);
  assert.equal(rollbackFishingWaters(db), null);
  assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
  assert.equal(db.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 2214);
});

test('备份目录不可用时不改余额、库存、海域表或迁移标记', t => {
  const { db, dir } = fixture(t);
  fs.writeFileSync(path.join(dir, 'backups'), '');
  assert.throws(() => rollbackFishingWaters(db), /EEXIST|ENOTDIR|EPERM/);
  assert.equal(db.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 100);
  assert.equal(db.prepare("SELECT count FROM inventory WHERE item_id='bait_dream'").pluck().get(), 4);
  assert.equal(db.prepare('SELECT id FROM fishing_specimens').pluck().get(), 7);
  assert.equal(db.prepare('SELECT COUNT(*) FROM data_migrations').pluck().get(), 0);
});

test('最后一步失败会回滚全部退款、物品和删表操作，修复后可安全重试', t => {
  const { db } = fixture(t);
  db.exec("CREATE TRIGGER fail_marker BEFORE INSERT ON data_migrations BEGIN SELECT RAISE(ABORT, 'test rollback'); END");
  assert.throws(() => rollbackFishingWaters(db), /test rollback/);
  assert.equal(db.prepare("SELECT coins FROM economy WHERE group_id='1'").pluck().get(), 100);
  assert.equal(db.prepare("SELECT count FROM inventory WHERE item_id='treasure_pond_sakura_amber'").pluck().get(), 2);
  assert.equal(db.prepare('SELECT id FROM fishing_specimens').pluck().get(), 7);
  assert.equal(db.prepare('SELECT COUNT(*) FROM economy_transactions').pluck().get(), 10);
  db.exec('DROP TRIGGER fail_marker');
  assert.equal(rollbackFishingWaters(db).refunds, 6);
  assert.equal(rollbackFishingWaters(db), null);
});
