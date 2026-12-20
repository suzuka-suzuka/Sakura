import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const MIGRATION = 'rollback_fishing_waters_ff26c85';
const CROWN_BACKFILL = 'fishing_crown_backfill';
const TABLES = ['fishing_specimens', 'fishing_journey', 'fishing_crew', 'fishing_explorers', 'fishing_waters'];
const FISH = [
  'tide_blossom', 'tide_salmon', 'tide_ray', 'tide_sail', 'tide_crab', 'tide_comet',
  'tide_eclipse', 'tide_guide', 'tide_hare', 'chest_ferry', 'tide_shark',
];

// 固定为 ff26c85 的配方和流水格式，不按当前商店价格或玩家背包推测开销。
const COSTS = new Map([
  ['水族馆布景 深海遗迹', [888]], ['水族馆布景 星月银河', [1288]],
  ['水族馆布景 摇曳水草', [90]], ['水族馆布景 赤珊瑚', [180]], ['水族馆布景 古沉船', [360]],
  ['渔具工坊 · 眠潮饵 ×3', [480]],
  ['渔具工坊 · 樱吹雪', [480, 'treasure_pond_sakura_amber']],
  ['渔具工坊 · 逆流', [480, 'treasure_river_golden_scale']],
  ['渔具工坊 · 雾中灯', [480, 'treasure_lake_bronze_mirror']],
  ['渔具工坊 · 贪欲之钩', [680, 'treasure_coast_black_pearl']],
  ['渔具工坊 · 不沉者', [680, 'treasure_abyss_dragon_ambergris']],
  ['渔具工坊 · 观星者', [880, 'treasure_mystic_star_fragment']],
  ['渔具工坊 · 破晓', [1288]],
]);

function checkDatabase(db) {
  const result = db.pragma('integrity_check', { simple: true });
  if (result !== 'ok') throw new Error(`[钓鱼回退] 数据库校验失败，已取消回退。${result}`);
}

// 主连接持有 IMMEDIATE 写锁。独立只读连接用 SQLite 自身的快照合并 WAL，
// 备份校验通过前不改玩家数据。备份包含整库，存放在私有数据目录内。
function backupDatabase(db, tables) {
  const source = fs.realpathSync(db.name);
  const root = path.join(path.dirname(source), 'backups');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = fs.mkdtempSync(path.join(root, `before-fishing-rollback-${stamp}-`));
  const backup = path.join(dir, 'sakura.sqlite');
  const reader = new Database(source, { readonly: true, fileMustExist: true });
  try {
    reader.prepare('VACUUM INTO ?').run(backup);
  } finally {
    reader.close();
  }
  fs.chmodSync(backup, 0o600);
  const fd = fs.openSync(backup, 'r+');
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const snapshot = new Database(backup, { readonly: true, fileMustExist: true });
  try {
    checkDatabase(snapshot);
    for (const table of tables) {
      const sql = `SELECT count(*) FROM ${table}`;
      if (snapshot.prepare(sql).pluck().get() !== db.prepare(sql).pluck().get()) {
        throw new Error(`[钓鱼回退] 备份记录数不符，已取消回退。${table}`);
      }
    }
  } finally {
    snapshot.close();
  }
  return backup;
}

function reimburse(db, report, now) {
  const expenses = db.prepare(`SELECT id, group_id, user_id, -amount AS cost, note, related_id
    FROM economy_transactions WHERE type = '支出' AND amount < 0 AND target_user_id IS NULL
      AND (note GLOB '收藏渔获 ?*' OR note GLOB '挂牌放生 ?*' OR note GLOB '水族馆*' OR note GLOB '渔具工坊 · *')
    ORDER BY id`).all();
  const credit = db.prepare(`UPDATE economy SET coins = coins + ?
    WHERE group_id = ? AND user_id = ? RETURNING coins`);
  const receipt = db.prepare(`INSERT INTO economy_transactions
    (group_id, user_id, type, amount, balance_after, note, related_id, created_at)
    VALUES (?, ?, '退款', ?, ?, ?, ?, ?)`);
  const earnings = db.prepare(`UPDATE fishing_stats SET total_earnings = total_earnings + ?
    WHERE group_id = ? AND user_id = ?`);
  const attempt = db.prepare(`UPDATE fishing_attempts SET earnings = ?
    WHERE group_id = ? AND user_id = ? AND session_id = ? AND success = 1 AND earnings = 0`);
  const give = db.prepare(`INSERT INTO inventory (group_id, user_id, item_id, count) VALUES (?, ?, ?, 1)
    ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET count = count + 1`);
  const returnedScales = new Map();
  for (const { id, group_id: group, user_id: user, cost, note, related_id: session } of expenses) {
    const fish = Boolean(session) && /^(收藏渔获|挂牌放生) .+$/.test(note);
    const feed = /^水族馆喂食 .+$/.test(note) && (cost === 30 || cost === 80);
    const [price, item] = COSTS.get(note) ?? [];
    if (!fish && !feed && price !== cost) continue;
    const balance = credit.get(cost, group, user)?.coins;
    if (!Number.isSafeInteger(balance)) throw new Error(`[钓鱼回退] 无法核对流水 ${id} 的余额`);
    receipt.run(group, user, cost, balance, `海域回退 · ${note}`, `${MIGRATION}:${id}`, now);
    report.refunds++;
    report.coins += cost;
    // 只有收藏、放生同时扣减了钓鱼收入。结算去重记录可能已过两天保留期。
    if (fish) {
      earnings.run(cost, group, user);
      attempt.run(cost, group, user, session);
    }
    if (item) {
      give.run(group, user, item);
      report.materials++;
    }
    if (note === '渔具工坊 · 破晓') {
      const key = `${group}:${user}`;
      returnedScales.set(key, (returnedScales.get(key) ?? 0) + 3);
    }
  }

  // 旧版没有鲸鳞道具。把原余额与破晓返还额一起单列留存，避免占用背包格。
  const scales = [];
  for (const { group_id, user_id, profile } of db.prepare('SELECT group_id, user_id, profile FROM fishing_explorers').iterate()) {
    const owned = JSON.parse(profile).scales ?? 0;
    const key = `${group_id}:${user_id}`;
    const returned = returnedScales.get(key) ?? 0;
    returnedScales.delete(key);
    if (!Number.isSafeInteger(owned) || owned < 0) throw new Error('[钓鱼回退] 无法核对鲸鳞余额');
    if (owned + returned) scales.push({ group_id, user_id, owned, returned, total: owned + returned });
    report.scales += owned + returned;
  }
  if (returnedScales.size) throw new Error('[钓鱼回退] 缺少破晓持有者档案');
  if (scales.length) fs.writeFileSync(path.join(path.dirname(report.backup), 'whale-scales.json'),
    JSON.stringify(scales, null, 2), { mode: 0o600, flag: 'wx' });
}

function restoreLegacyFishing(db) {
  // 无灯渡的福袋保留发放进度和内容，原鱼雷直接退回，避免与池塘已有的鱼雷冲突。
  db.exec(`
    UPDATE fishing_stats SET location = 'pond' WHERE location = 'ferry';
    DELETE FROM fishing_location_unlocks WHERE location = 'ferry';
    UPDATE pond_fortune_bags SET location = 'pond', session_id = NULL, hook_until = NULL,
      status = CASE WHEN status = 'hooked' THEN 'active' ELSE status END WHERE location = 'ferry';
    INSERT INTO inventory (group_id, user_id, item_id, count)
      SELECT group_id, user_id, 'torpedo', 1 FROM pond_torpedoes WHERE location = 'ferry'
      ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET count = count + 1;
    DELETE FROM pond_torpedoes WHERE location = 'ferry';

    -- 未开的月影星匣并入同样产出雾湖古镜的旧宝箱。眠潮饵的制作费用已单独退款。
    INSERT INTO inventory (group_id, user_id, item_id, count)
      SELECT group_id, user_id, 'chest_lake', count FROM inventory WHERE item_id = 'chest_ferry' AND count > 0
      ON CONFLICT(group_id, user_id, item_id) DO UPDATE SET count = count + excluded.count;
    DELETE FROM inventory WHERE item_id IN ('chest_ferry', 'bait_dream');
    UPDATE fishing_stats SET bait = (
      SELECT item_id FROM inventory WHERE group_id = fishing_stats.group_id AND user_id = fishing_stats.user_id
        AND count > 0 AND item_id IN ('bait_worm','bait_shrimp','bait_premium','bait_magic','bait_divine','bait_treasure')
      ORDER BY CASE item_id WHEN 'bait_worm' THEN 1 WHEN 'bait_shrimp' THEN 2 WHEN 'bait_premium' THEN 3
        WHEN 'bait_magic' THEN 4 WHEN 'bait_divine' THEN 5 ELSE 6 END LIMIT 1
    ) WHERE bait = 'bait_dream';
  `);
  // 保留已结算会话和收入，防止同一竿再次结算。仅移除海域独有的图鉴项。
  const ids = FISH.map(() => '?').join(',');
  db.prepare(`UPDATE fishing_attempts SET fish_id = NULL WHERE fish_id IN (${ids})`).run(...FISH);
  db.prepare(`DELETE FROM fishing_counts WHERE fish_id IN (${ids})`).run(...FISH);
  for (const table of TABLES) db.exec(`DROP TABLE ${table}`);
}

// 王冠早于海域上线，只有王冠的旧库甚至可能没有迁移表。按实际结构判断，
// 旧字段、索引和补记标记清完即完成，不依赖海域退款的完成标记。
function pendingRollback(db) {
  const hasTable = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?");
  const applied = hasTable.get('data_migrations') && db.prepare('SELECT 1 FROM data_migrations WHERE name = ?');
  const waters = !!hasTable.get('fishing_waters') && !applied?.get(MIGRATION);
  const columns = db.pragma('table_info(fishing_counts)').map(row => row.name);
  const obsolete = ['crown_count', 'max_weight_at'].filter(name => columns.includes(name));
  const index = db.pragma('index_list(fishing_counts)').some(row => row.name === 'idx_fishing_counts_group_fish');
  const backfill = !!applied?.get(CROWN_BACKFILL);
  if (!waters && !obsolete.length && !index && !backfill) return null;
  const tables = waters ? [...TABLES, 'economy_transactions'] : [];
  if (columns.length) tables.push('fishing_counts');
  if (applied) tables.push('data_migrations');
  return { waters, obsolete, index, backfill, tables };
}

export function rollbackFishingWaters(db) {
  if (!pendingRollback(db)) return null;
  return db.transaction(() => {
    const plan = pendingRollback(db);
    if (!plan) return null;
    const report = {
      backup: backupDatabase(db, plan.tables), waters: plan.waters,
      records: !!(plan.obsolete.length || plan.index || plan.backfill),
      refunds: 0, coins: 0, materials: 0, scales: 0,
    };
    if (plan.waters) {
      const now = Date.now();
      reimburse(db, report, now);
      restoreLegacyFishing(db);
      db.prepare('INSERT INTO data_migrations (name, applied_at) VALUES (?, ?)').run(MIGRATION, now);
    }
    if (plan.index) db.exec('DROP INDEX idx_fishing_counts_group_fish');
    for (const name of plan.obsolete) db.exec(`ALTER TABLE fishing_counts DROP COLUMN ${name}`);
    if (plan.backfill) db.prepare('DELETE FROM data_migrations WHERE name = ?').run(CROWN_BACKFILL);
    checkDatabase(db);
    return report;
  }).immediate();
}
