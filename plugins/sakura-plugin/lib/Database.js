import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { plugindata } from './path.js';
import { rollbackFishingWaters } from './migrations/rollbackFishingWaters.js';

class DB {
  constructor() {
    this.dbPath = path.join(plugindata, 'sakura.sqlite');

    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    // 先备份、退回海域专属支出，再交给旧版初始化和定时清理。
    let rollback;
    try {
      rollback = rollbackFishingWaters(this.db);
    } catch (err) {
      this.db.close();
      throw new Error(`[钓鱼回退] 备份或迁移失败，未提交任何回退变更。${err.message}`, { cause: err });
    }
    if (rollback) {
      const log = globalThis.logger ?? console;
      log.info(`[钓鱼回退] 完成，退款 ${rollback.refunds} 笔共 ${rollback.coins} 樱花币，归还藏品 ${rollback.materials} 件，封存鲸鳞 ${rollback.scales} 枚。备份 ${rollback.backup}`);
    }
    this.init();
  }

  init() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS economy (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        coins INTEGER DEFAULT 0,
        experience INTEGER DEFAULT 0,
        level INTEGER DEFAULT 1,
        bag_level INTEGER DEFAULT 1,
        PRIMARY KEY (group_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS economy_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        target_user_id TEXT,
        type TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance_after INTEGER,
        note TEXT,
        related_id TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_economy_transactions_user_time
      ON economy_transactions (group_id, user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS economy_daily_claims (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        claim_type TEXT NOT NULL,
        claim_date TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (group_id, user_id, claim_type, claim_date)
      );

      CREATE INDEX IF NOT EXISTS idx_economy_daily_claims_created_at
      ON economy_daily_claims (created_at);

      CREATE TABLE IF NOT EXISTS economy_one_time_claims (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        claim_type TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (group_id, user_id, claim_type)
      );

      CREATE TABLE IF NOT EXISTS red_packets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        mode TEXT NOT NULL DEFAULT 'lucky',
        total_amount INTEGER NOT NULL,
        total_count INTEGER NOT NULL,
        claimed_count INTEGER NOT NULL DEFAULT 0,
        shares TEXT NOT NULL,
        blessing TEXT,
        minted INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'active',
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_red_packets_group_status
      ON red_packets (group_id, status, created_at);

      CREATE INDEX IF NOT EXISTS idx_red_packets_status_expire
      ON red_packets (status, expires_at);

      CREATE TABLE IF NOT EXISTS red_packet_claims (
        packet_id INTEGER NOT NULL,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (packet_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS inventory (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        count INTEGER DEFAULT 0,
        PRIMARY KEY (group_id, user_id, item_id)
      );

      CREATE TABLE IF NOT EXISTS fishing_stats (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        rod TEXT,
        line TEXT,
        bait TEXT,
        total_attempts INTEGER DEFAULT 0,
        total_catch INTEGER DEFAULT 0,
        total_earnings INTEGER DEFAULT 0,
        torpedo_hits INTEGER DEFAULT 0,
        profession TEXT,
        profession_level INTEGER DEFAULT 0,
        fishing_exp INTEGER DEFAULT 0,
        fishing_stamina INTEGER DEFAULT 10,
        fishing_stamina_updated_at INTEGER DEFAULT 0,
        nightmare_curse_layers INTEGER DEFAULT 0,
        nightmare_curse_stopped INTEGER DEFAULT 0,
        nightmare_curse_prank_revealed INTEGER DEFAULT 0,
        bride_thread_layers INTEGER DEFAULT 0,
        bride_nightmare_multiplier REAL DEFAULT 1,
        lost_soul INTEGER DEFAULT 0,
        ghost_debt INTEGER DEFAULT 0,
        ghost_debt_turns_remaining INTEGER DEFAULT 0,
        ghost_debt_mark INTEGER DEFAULT 0,
        deep_pressure_layers INTEGER DEFAULT 0,
        blindness_layers INTEGER DEFAULT 0,
        nightmare_vulnerable INTEGER DEFAULT 0,
        nightmare_immunity_charges INTEGER DEFAULT 0,
        nightmare_immunity_updated_at INTEGER DEFAULT 0,
        koi_wish INTEGER DEFAULT 0,
        star_wish TEXT,
        location TEXT,
        PRIMARY KEY (group_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS fishing_counts (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        fish_id TEXT NOT NULL,
        count INTEGER DEFAULT 0,
        success_count INTEGER DEFAULT 0,
        max_weight REAL DEFAULT 0,
        shiny_count INTEGER DEFAULT 0,
        crown_count INTEGER DEFAULT 0,
        max_weight_at INTEGER,
        PRIMARY KEY (group_id, user_id, fish_id)
      );

      -- 一次性数据迁移的完成标记（如王冠补记），记过就不再重跑。
      CREATE TABLE IF NOT EXISTS data_migrations (
        name TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS fishing_location_unlocks (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        location TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        PRIMARY KEY (group_id, user_id, location)
      );

      CREATE TABLE IF NOT EXISTS fishing_attempts (
        session_id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        fish_id TEXT,
        success INTEGER NOT NULL DEFAULT 0,
        earnings INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fishing_attempts_created_at
      ON fishing_attempts (created_at);

      CREATE TABLE IF NOT EXISTS rod_stats (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        rod_id TEXT NOT NULL,
        damage INTEGER DEFAULT 0,
        mastery INTEGER DEFAULT 0,
        PRIMARY KEY (group_id, user_id, rod_id)
      );

      CREATE TABLE IF NOT EXISTS pond_torpedoes (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        timestamp INTEGER,
        location TEXT NOT NULL DEFAULT 'pond',
        PRIMARY KEY (group_id, user_id, location)
      );

      CREATE INDEX IF NOT EXISTS idx_pond_torpedoes_group_location
      ON pond_torpedoes (group_id, location);

      CREATE TABLE IF NOT EXISTS pond_fortune_bags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        location TEXT NOT NULL,
        message TEXT NOT NULL,
        image BLOB,
        amount INTEGER NOT NULL DEFAULT 10,
        status TEXT NOT NULL DEFAULT 'active',
        session_id TEXT UNIQUE,
        hook_until INTEGER,
        success_count INTEGER NOT NULL DEFAULT 0,
        total_paid INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_fortune_bags_group_location
      ON pond_fortune_bags (group_id, location, status);

      CREATE TABLE IF NOT EXISTS favorability (
        group_id TEXT NOT NULL,
        from_user_id TEXT NOT NULL,
        to_user_id TEXT NOT NULL,
        value INTEGER DEFAULT 0,
        PRIMARY KEY (group_id, from_user_id, to_user_id)
      );
      
      CREATE TABLE IF NOT EXISTS user_buffs (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        buff_id TEXT NOT NULL,
        name TEXT,
        effect TEXT,
        activated_at INTEGER,
        expire_time INTEGER,
        PRIMARY KEY (group_id, user_id, buff_id)
      );

      CREATE TABLE IF NOT EXISTS image_metadata (
        id TEXT PRIMARY KEY,
        hash TEXT NOT NULL UNIQUE,
        file_path TEXT,
        file_name TEXT,
        description TEXT,
        metadata TEXT,
        created_at INTEGER
      );

      -- 单次提醒。时间均为毫秒时间戳；group_id 为空串表示私聊。
      -- user_id 是设置人，也是提醒对象（AI 只能给用户自己设提醒）；用这个列名，群数据清理会在其离群、Bot 退群时一并删掉。
      -- status: pending 待发 / sending 发送中 / sent 已发 / cancelled 已取消 / failed 多次发送失败 / missed 错过太久不再补发
      CREATE TABLE IF NOT EXISTS once_reminders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        self_id TEXT NOT NULL,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '',
        source_message_id TEXT NOT NULL DEFAULT '',
        origin TEXT NOT NULL DEFAULT '',
        due_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        claimed_at INTEGER,
        finished_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_once_reminders_due
      ON once_reminders (status, due_at);

      -- 私聊 AI：每个 QQ 一行，用户在设置网页里填人设和自己的 OpenAI 兼容接口。
      -- api_key 是加密后的密文（见 lib/privateChat/secret.js）；history 是 getAI 格式的对话历史 JSON。
      -- 没有 group_id 列，群数据清理不会碰它。
      CREATE TABLE IF NOT EXISTS private_chat_users (
        user_id TEXT PRIMARY KEY,
        persona TEXT NOT NULL DEFAULT '',
        api_base_url TEXT NOT NULL DEFAULT '',
        api_model TEXT NOT NULL DEFAULT '',
        api_key TEXT NOT NULL DEFAULT '',
        history TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);

    // 图片随福袋持久保存，避免 QQ 临时链接失效；旧福袋仍保留纯文字内容。
    if (!this.db.pragma('table_info(pond_fortune_bags)').some(column => column.name === 'image')) {
      this.db.exec('ALTER TABLE pond_fortune_bags ADD COLUMN image BLOB');
    }

    // 为已有数据库补充期限字段，具体剩余竿数由放贷时初始化，不改写已有玩家状态。
    if (!this.db.pragma('table_info(fishing_stats)').some(column => column.name === 'ghost_debt_turns_remaining')) {
      this.db.exec('ALTER TABLE fishing_stats ADD COLUMN ghost_debt_turns_remaining INTEGER DEFAULT 0');
    }
    // 旧诅咒继续累加，直到更新后成功钓到一次非骷髅噩梦。
    if (!this.db.pragma('table_info(fishing_stats)').some(column => column.name === 'nightmare_curse_stopped')) {
      this.db.exec('ALTER TABLE fishing_stats ADD COLUMN nightmare_curse_stopped INTEGER DEFAULT 0');
    }
    // 新增易伤状态，旧玩家默认未受影响，重复初始化不重置状态。
    if (!this.db.pragma('table_info(fishing_stats)').some(column => column.name === 'nightmare_vulnerable')) {
      this.db.exec('ALTER TABLE fishing_stats ADD COLUMN nightmare_vulnerable INTEGER DEFAULT 0');
    }
    // 王冠次数与最大重量的创下时间。旧数据的王冠由钓鱼插件按最大重量补记一次（见 data_migrations）；
    // 创下时间留空，排序时视为最早，同重量仍由老纪录保持。
    if (!this.db.pragma('table_info(fishing_counts)').some(column => column.name === 'crown_count')) {
      this.db.exec('ALTER TABLE fishing_counts ADD COLUMN crown_count INTEGER DEFAULT 0');
    }
    if (!this.db.pragma('table_info(fishing_counts)').some(column => column.name === 'max_weight_at')) {
      this.db.exec('ALTER TABLE fishing_counts ADD COLUMN max_weight_at INTEGER');
    }
    // 本群纪录按「群＋鱼种」查保持者；主键是 (群, 用户, 鱼种)，只靠它要扫全群的行。
    this.db.exec('CREATE INDEX IF NOT EXISTS idx_fishing_counts_group_fish ON fishing_counts (group_id, fish_id)');
  }

  prepare(sql) {
    return this.db.prepare(sql);
  }

  transaction(fn) {
    return this.db.transaction(fn);
  }
}

export default new DB();
