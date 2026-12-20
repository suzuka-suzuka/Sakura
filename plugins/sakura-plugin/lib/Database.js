import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { plugindata } from './path.js';

class DB {
  constructor() {
    this.dbPath = path.join(plugindata, 'sakura.sqlite');

    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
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

      -- 群共享剧情、巨兽和限量事件。身份、投票和贡献按成员分开存，退群时可以逐人清除。
      CREATE TABLE IF NOT EXISTS fishing_waters (
        group_id TEXT NOT NULL PRIMARY KEY,
        story TEXT NOT NULL DEFAULT '{}',
        raid TEXT NOT NULL DEFAULT '{}',
        incidents TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE IF NOT EXISTS fishing_explorers (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        profile TEXT NOT NULL DEFAULT '{}',
        vote_round INTEGER DEFAULT 0,
        vote TEXT,
        PRIMARY KEY (group_id, user_id)
      );
      CREATE TABLE IF NOT EXISTS fishing_crew (
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT '',
        voyage INTEGER NOT NULL,
        energy INTEGER NOT NULL DEFAULT 0,
        contribution INTEGER NOT NULL DEFAULT 0,
        support INTEGER NOT NULL DEFAULT 0,
        last_action INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (group_id, user_id)
      );

      -- 每尾鱼只保留一个实体。待赎回、回游、临时留置、入缸之间原地转移，编号不变。
      CREATE TABLE IF NOT EXISTS fishing_specimens (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        target_user_id TEXT,
        status TEXT NOT NULL,
        fish_id TEXT NOT NULL,
        nickname TEXT NOT NULL DEFAULT '',
        weight REAL NOT NULL,
        shiny INTEGER NOT NULL DEFAULT 0,
        crown INTEGER NOT NULL DEFAULT 0,
        location TEXT NOT NULL,
        caught_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL DEFAULT 0,
        cost INTEGER NOT NULL DEFAULT 0,
        session_id TEXT,
        origin TEXT NOT NULL DEFAULT '{}',
        growth INTEGER NOT NULL DEFAULT 0,
        fed_at INTEGER NOT NULL DEFAULT 0,
        trips INTEGER NOT NULL DEFAULT 0,
        specimen INTEGER NOT NULL DEFAULT 0
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_fishing_specimens_offer
      ON fishing_specimens (group_id, user_id) WHERE status = 'offer';
      CREATE UNIQUE INDEX IF NOT EXISTS idx_fishing_specimens_visitor
      ON fishing_specimens (group_id, target_user_id) WHERE status = 'visitor';
      CREATE INDEX IF NOT EXISTS idx_fishing_specimens_owner
      ON fishing_specimens (group_id, user_id, status, id);
      CREATE INDEX IF NOT EXISTS idx_fishing_specimens_pool
      ON fishing_specimens (group_id, status, updated_at);
      CREATE TABLE IF NOT EXISTS fishing_journey (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        group_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        actor TEXT NOT NULL DEFAULT '',
        fish_no INTEGER NOT NULL,
        action TEXT NOT NULL,
        location TEXT NOT NULL,
        weight REAL NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_fishing_journey_history
      ON fishing_journey (group_id, fish_no, id);
      CREATE INDEX IF NOT EXISTS idx_fishing_journey_user
      ON fishing_journey (group_id, user_id, action, fish_no);
      CREATE TRIGGER IF NOT EXISTS fishing_specimens_cleanup AFTER DELETE ON fishing_specimens
      BEGIN
        DELETE FROM fishing_journey WHERE group_id = OLD.group_id AND fish_no = OLD.id;
      END;
      -- 定时清理和玩家指令都可能触发到期回水。与状态变化一起记一笔，时间按原截止点计算。
      CREATE TRIGGER IF NOT EXISTS fishing_specimens_auto_return AFTER UPDATE OF status ON fishing_specimens
      WHEN OLD.status = 'visitor' AND NEW.status = 'pool' AND OLD.target_user_id IS NOT NULL
        AND NEW.updated_at >= OLD.expires_at
      BEGIN
        INSERT INTO fishing_journey (group_id, user_id, actor, fish_no, action, location, weight, created_at)
        SELECT group_id, user_id, actor, fish_no, '自动回水', OLD.location, OLD.weight, OLD.expires_at
        FROM fishing_journey WHERE group_id = OLD.group_id AND fish_no = OLD.id
          AND user_id = OLD.target_user_id AND action = '相遇' ORDER BY id DESC LIMIT 1;
      END;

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
