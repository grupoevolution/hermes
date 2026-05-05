// ============================================================
// HERMES — DATABASE (SQLite via better-sqlite3)
// ============================================================
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'hermes.db');
const DB_DIR = path.dirname(DB_PATH);
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });

let db = null;
function getDb() {
    if (!db) {
        db = new Database(DB_PATH);
        db.pragma('journal_mode = WAL');
        db.pragma('foreign_keys = ON');
    }
    return db;
}

function init() {
    const d = getDb();

    // ============ ADMIN / AUTH ============
    d.exec(`CREATE TABLE IF NOT EXISTS admins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        last_login TEXT
    )`);
    // Garante coluna username (migração retrocompatível)
    try { d.exec(`ALTER TABLE admins ADD COLUMN username TEXT`); } catch(e) {}
    // Garante colunas de boas-vindas na tabela chats
    try { d.exec(`ALTER TABLE chats ADD COLUMN welcome_enabled INTEGER DEFAULT 0`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN welcome_messages TEXT`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN welcome_bot_count INTEGER DEFAULT 4`); } catch(e) {}
    // Garante colunas de moderação na tabela chats
    try { d.exec(`ALTER TABLE chats ADD COLUMN moderator_bot_id INTEGER`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN blacklist_words TEXT`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN blacklist_soft TEXT`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN blacklist_hard TEXT`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN max_warnings INTEGER DEFAULT 2`); } catch(e) {}
    try { d.exec(`ALTER TABLE chats ADD COLUMN warning_message TEXT`); } catch(e) {}

    // ============ WARNINGS DE MODERAÇÃO ============
    d.exec(`CREATE TABLE IF NOT EXISTS user_warnings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_user_id INTEGER NOT NULL,
        chat_id INTEGER NOT NULL,
        warning_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(telegram_user_id, chat_id),
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    )`);

    // ============ BOTS ============
    d.exec(`CREATE TABLE IF NOT EXISTS bots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT UNIQUE NOT NULL,
        token TEXT UNIQUE NOT NULL,
        idade INTEGER,
        cidade TEXT,
        signo TEXT,
        profissao TEXT,
        hobbies TEXT,
        vibe TEXT,
        avatar_url TEXT,
        bio TEXT,
        ativo INTEGER DEFAULT 1,
        is_main_bot INTEGER DEFAULT 0,
        is_outreach INTEGER DEFAULT 0,
        health_status TEXT DEFAULT 'unknown',
        last_check TEXT,
        telegram_username TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // ============ GRUPOS / CANAIS ============
    d.exec(`CREATE TABLE IF NOT EXISTS chats (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        chat_id TEXT UNIQUE NOT NULL,
        type TEXT DEFAULT 'channel',
        description TEXT,
        ativo INTEGER DEFAULT 1,
        member_count INTEGER DEFAULT 0,
        invite_link TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // ============ CICLOS DE MENSAGENS ============
    d.exec(`CREATE TABLE IF NOT EXISTS cycles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        total_days INTEGER DEFAULT 15,
        cycle_start TEXT,
        chat_id INTEGER NOT NULL,
        type TEXT DEFAULT 'channel',
        description TEXT,
        ativo INTEGER DEFAULT 1,
        shuffle_minutes INTEGER DEFAULT 5,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    )`);

    // ============ MENSAGENS DOS CICLOS ============
    d.exec(`CREATE TABLE IF NOT EXISTS cycle_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cycle_id INTEGER NOT NULL,
        day_num INTEGER NOT NULL,
        time_hhmm TEXT NOT NULL,
        bot_id INTEGER,
        type TEXT DEFAULT 'text',
        text TEXT,
        media_url TEXT,
        media_id INTEGER,
        variations TEXT,
        poll_options TEXT,
        poll_question TEXT,
        buttons TEXT,
        order_idx INTEGER DEFAULT 0,
        ativo INTEGER DEFAULT 1,
        last_sent_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (cycle_id) REFERENCES cycles(id) ON DELETE CASCADE,
        FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL,
        FOREIGN KEY (media_id) REFERENCES media_library(id) ON DELETE SET NULL
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_cm_cycle ON cycle_messages(cycle_id, day_num, time_hhmm)`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_cm_active ON cycle_messages(ativo, day_num)`);

    // ============ LOG DE ENVIOS ============
    d.exec(`CREATE TABLE IF NOT EXISTS sent_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cycle_message_id INTEGER,
        cycle_id INTEGER,
        bot_id INTEGER,
        chat_id INTEGER,
        cycle_day_num INTEGER,
        variation_used TEXT,
        status TEXT,
        error TEXT,
        telegram_msg_id INTEGER,
        sent_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_sent_at ON sent_messages(sent_at)`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_sent_msg ON sent_messages(cycle_message_id, sent_at)`);

    // ============ BIBLIOTECA DE MÍDIAS ============
    d.exec(`CREATE TABLE IF NOT EXISTS media_library (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        type TEXT,
        url TEXT NOT NULL,
        local_path TEXT,
        bot_id INTEGER,
        category TEXT,
        tags TEXT,
        duration INTEGER,
        size_bytes INTEGER,
        used_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE SET NULL
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_media_type ON media_library(type, bot_id)`);

    // ============ FUNIS (atendimento privado) ============
    d.exec(`CREATE TABLE IF NOT EXISTS funnels (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        bot_id INTEGER NOT NULL,
        trigger_type TEXT DEFAULT 'start_command',
        trigger_data TEXT,
        description TEXT,
        ativo INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    )`);

    // ============ PASSOS DO FUNIL ============
    d.exec(`CREATE TABLE IF NOT EXISTS funnel_steps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        funnel_id INTEGER NOT NULL,
        order_idx INTEGER NOT NULL,
        type TEXT NOT NULL,
        text TEXT,
        media_url TEXT,
        media_id INTEGER,
        delay_seconds INTEGER DEFAULT 0,
        typing_seconds INTEGER DEFAULT 0,
        buttons TEXT,
        variable_name TEXT,
        variable_value TEXT,
        next_funnel_id INTEGER,
        condition_var TEXT,
        condition_value TEXT,
        ativo INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (funnel_id) REFERENCES funnels(id) ON DELETE CASCADE
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_fs_funnel ON funnel_steps(funnel_id, order_idx)`);

    // ============ CONVERSAS (estado por usuário/bot) ============
    d.exec(`CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bot_id INTEGER NOT NULL,
        telegram_user_id TEXT NOT NULL,
        username TEXT,
        first_name TEXT,
        last_name TEXT,
        current_funnel_id INTEGER,
        current_step_idx INTEGER DEFAULT 0,
        variables TEXT,
        status TEXT DEFAULT 'active',
        paid_at TEXT,
        amount_paid REAL,
        last_interaction_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(bot_id, telegram_user_id)
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_conv_status ON conversations(status, last_interaction_at)`);

    // ============ KIRVANO WEBHOOK ============
    d.exec(`CREATE TABLE IF NOT EXISTS kirvano_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id TEXT,
        event_type TEXT,
        customer_name TEXT,
        customer_phone TEXT,
        customer_email TEXT,
        customer_telegram_id TEXT,
        amount_gross REAL,
        amount_net REAL,
        product_name TEXT,
        payload_json TEXT,
        processed INTEGER DEFAULT 0,
        granted_chats TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_kirvano_sale ON kirvano_events(sale_id, event_type)`);

    // ============ ABORDAGEM DIRETA ============
    d.exec(`CREATE TABLE IF NOT EXISTS outreach_leads (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_user_id TEXT NOT NULL,
        username TEXT,
        first_name TEXT,
        joined_chat_id INTEGER,
        joined_at TEXT,
        outreach_bot_id INTEGER,
        outreach_funnel_id INTEGER,
        outreach_status TEXT DEFAULT 'pending',
        attempted_at TEXT,
        replied_at TEXT,
        paid_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(telegram_user_id, joined_chat_id)
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_outreach_status ON outreach_leads(outreach_status, joined_at)`);

    // ============ POLLS ============
    d.exec(`CREATE TABLE IF NOT EXISTS poll_results (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        cycle_message_id INTEGER,
        telegram_poll_id TEXT,
        chat_id INTEGER,
        option_idx INTEGER,
        option_text TEXT,
        voter_id TEXT,
        voted_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // ============ CHAINS DO GRUPO VIVO ============
    d.exec(`CREATE TABLE IF NOT EXISTS chains (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        chat_id INTEGER,
        description TEXT,
        ativo INTEGER DEFAULT 1,
        weight INTEGER DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
    )`);

    // ============ MENSAGENS DAS CHAINS ============
    d.exec(`CREATE TABLE IF NOT EXISTS chain_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chain_id INTEGER NOT NULL,
        bot_id INTEGER NOT NULL,
        order_idx INTEGER NOT NULL,
        delay_seconds INTEGER DEFAULT 60,
        type TEXT DEFAULT 'text',
        text TEXT,
        media_url TEXT,
        variations TEXT,
        ativo INTEGER DEFAULT 1,
        FOREIGN KEY (chain_id) REFERENCES chains(id) ON DELETE CASCADE,
        FOREIGN KEY (bot_id) REFERENCES bots(id) ON DELETE CASCADE
    )`);

    // ============ AGENDAMENTO DE CHAINS ============
    d.exec(`CREATE TABLE IF NOT EXISTS chain_schedules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        chain_id INTEGER NOT NULL,
        time_hhmm TEXT NOT NULL,
        days_of_week TEXT DEFAULT '1,2,3,4,5,6,7',
        ativo INTEGER DEFAULT 1,
        last_run_at TEXT,
        FOREIGN KEY (chain_id) REFERENCES chains(id) ON DELETE CASCADE
    )`);

    // ============ SETTINGS ============
    d.exec(`CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // ============ SYSTEM LOGS ============
    d.exec(`CREATE TABLE IF NOT EXISTS system_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT,
        message TEXT,
        meta TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    d.exec(`CREATE INDEX IF NOT EXISTS idx_logs_type ON system_logs(type, created_at)`);

    // ============ STATS DIÁRIOS ============
    d.exec(`CREATE TABLE IF NOT EXISTS daily_stats (
        date TEXT PRIMARY KEY,
        messages_sent INTEGER DEFAULT 0,
        messages_failed INTEGER DEFAULT 0,
        new_conversations INTEGER DEFAULT 0,
        kirvano_sales INTEGER DEFAULT 0,
        kirvano_revenue REAL DEFAULT 0,
        outreach_attempts INTEGER DEFAULT 0,
        outreach_replies INTEGER DEFAULT 0
    )`);

    console.log('✅ Banco Hermes inicializado');
    return db;
}

// ============================================================
// HELPERS
// ============================================================
function todayBR() {
    const now = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return now.toISOString().split('T')[0];
}

function recordSystemLog(type, message, meta = null) {
    try {
        getDb().prepare('INSERT INTO system_logs (type, message, meta) VALUES (?, ?, ?)').run(
            type, message, meta ? JSON.stringify(meta) : null
        );
    } catch(e) {}
}

function incrementDailyStat(field, amount = 1) {
    const date = todayBR();
    try {
        getDb().prepare(`INSERT INTO daily_stats (date, ${field}) VALUES (?, ?)
            ON CONFLICT(date) DO UPDATE SET ${field} = ${field} + ?`).run(date, amount, amount);
    } catch(e) {}
}

// ============================================================
// AUTH
// ============================================================
function createAdmin(email, hash) {
    const username = email.split('@')[0];
    return getDb().prepare('INSERT INTO admins (email, username, password_hash) VALUES (?, ?, ?)').run(email, username, hash);
}
function getAdminByEmail(email) {
    return getDb().prepare('SELECT * FROM admins WHERE email = ?').get(email);
}
function getAdminByUsername(username) {
    return getDb().prepare('SELECT * FROM admins WHERE username = ? OR email = ?').get(username, username);
}
function getAdminById(id) {
    return getDb().prepare('SELECT * FROM admins WHERE id = ?').get(id);
}
function updateAdminLastLogin(id) {
    getDb().prepare("UPDATE admins SET last_login = CURRENT_TIMESTAMP WHERE id = ?").run(id);
}
function updateAdminPassword(id, h) {
    getDb().prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(h, id);
}
function hasAnyAdmin() {
    return getDb().prepare('SELECT COUNT(*) as c FROM admins').get().c > 0;
}

// ============================================================
// MODERAÇÃO — WARNINGS
// ============================================================
function getWarning(telegramUserId, chatId) {
    return getDb().prepare('SELECT * FROM user_warnings WHERE telegram_user_id = ? AND chat_id = ?').get(telegramUserId, chatId);
}
function incrementWarning(telegramUserId, chatId) {
    const d = getDb();
    const existing = d.prepare('SELECT id, warning_count FROM user_warnings WHERE telegram_user_id = ? AND chat_id = ?').get(telegramUserId, chatId);
    if (existing) {
        d.prepare('UPDATE user_warnings SET warning_count = warning_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(existing.id);
        return existing.warning_count + 1;
    } else {
        d.prepare('INSERT INTO user_warnings (telegram_user_id, chat_id, warning_count) VALUES (?, ?, 1)').run(telegramUserId, chatId);
        return 1;
    }
}
function getWarningCount(telegramUserId, chatId) {
    const r = getDb().prepare('SELECT warning_count FROM user_warnings WHERE telegram_user_id = ? AND chat_id = ?').get(telegramUserId, chatId);
    return r ? r.warning_count : 0;
}
function upsertAdminFromEnv(email, username, hash) {
    const d = getDb();
    const existing = d.prepare('SELECT id FROM admins LIMIT 1').get();
    if (existing) {
        d.prepare('UPDATE admins SET email = ?, username = ?, password_hash = ? WHERE id = ?')
            .run(email, username, hash, existing.id);
    }
}

// ============================================================
// BOTS
// ============================================================
function listBots() {
    return getDb().prepare('SELECT * FROM bots ORDER BY is_main_bot DESC, name ASC').all();
}
function getBotById(id) {
    return getDb().prepare('SELECT * FROM bots WHERE id = ?').get(id);
}
function getBotByToken(token) {
    return getDb().prepare('SELECT * FROM bots WHERE token = ?').get(token);
}
function getActiveBots() {
    return getDb().prepare('SELECT * FROM bots WHERE ativo = 1').all();
}
function getMainBot() {
    return getDb().prepare('SELECT * FROM bots WHERE is_main_bot = 1 AND ativo = 1 LIMIT 1').get();
}
function getOutreachBots() {
    return getDb().prepare('SELECT * FROM bots WHERE is_outreach = 1 AND ativo = 1').all();
}
function createBot(data) {
    const r = getDb().prepare(`INSERT INTO bots (name, token, idade, cidade, signo, profissao, hobbies, vibe, avatar_url, bio, is_main_bot, is_outreach, telegram_username)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.name, data.token, data.idade || null, data.cidade || null,
        data.signo || null, data.profissao || null, data.hobbies || null,
        data.vibe || null, data.avatar_url || null, data.bio || null,
        data.is_main_bot ? 1 : 0, data.is_outreach ? 1 : 0, data.telegram_username || null
    );
    return getBotById(r.lastInsertRowid);
}
function updateBot(id, data) {
    const fields = [], values = [];
    const allowed = ['name','token','idade','cidade','signo','profissao','hobbies','vibe','avatar_url','bio','ativo','is_main_bot','is_outreach','telegram_username','health_status','last_check'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return getBotById(id);
    values.push(id);
    getDb().prepare(`UPDATE bots SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getBotById(id);
}
function deleteBot(id) {
    getDb().prepare('DELETE FROM bots WHERE id = ?').run(id);
}

// ============================================================
// CHATS (grupos/canais)
// ============================================================
function listChats() {
    return getDb().prepare('SELECT * FROM chats ORDER BY name ASC').all();
}
function getChatById(id) {
    return getDb().prepare('SELECT * FROM chats WHERE id = ?').get(id);
}
function getChatByTelegramId(chatId) {
    return getDb().prepare('SELECT * FROM chats WHERE chat_id = ?').get(String(chatId));
}
function createChat(data) {
    const r = getDb().prepare(`INSERT INTO chats (name, chat_id, type, description, member_count, invite_link)
        VALUES (?, ?, ?, ?, ?, ?)`).run(
        data.name, String(data.chat_id), data.type || 'channel', data.description || null,
        data.member_count || 0, data.invite_link || null
    );
    return getChatById(r.lastInsertRowid);
}
function updateChat(id, data) {
    const fields = [], values = [];
    const allowed = [
        'name','type','description','ativo','member_count','invite_link',
        'welcome_enabled','welcome_messages','welcome_bot_count',
        'moderator_bot_id','blacklist_words',
        'blacklist_soft','blacklist_hard','max_warnings','warning_message'
    ];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return getChatById(id);
    values.push(id);
    getDb().prepare(`UPDATE chats SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getChatById(id);
}
function deleteChat(id) {
    getDb().prepare('DELETE FROM chats WHERE id = ?').run(id);
}

// ============================================================
// CICLOS
// ============================================================
function listCycles() {
    return getDb().prepare(`
        SELECT c.*, ch.name as chat_name, ch.chat_id as chat_telegram_id, ch.member_count,
            (SELECT COUNT(*) FROM cycle_messages WHERE cycle_id = c.id AND ativo = 1) as total_messages,
            (SELECT COUNT(DISTINCT day_num) FROM cycle_messages WHERE cycle_id = c.id AND ativo = 1) as days_with_messages
        FROM cycles c
        LEFT JOIN chats ch ON ch.id = c.chat_id
        ORDER BY c.ativo DESC, c.name ASC
    `).all();
}
function getCycleById(id) {
    const r = getDb().prepare(`
        SELECT c.*, ch.name as chat_name, ch.chat_id as chat_telegram_id
        FROM cycles c LEFT JOIN chats ch ON ch.id = c.chat_id
        WHERE c.id = ?
    `).get(id);
    if (r) {
        r.total_messages = getDb().prepare('SELECT COUNT(*) as c FROM cycle_messages WHERE cycle_id = ? AND ativo = 1').get(id).c;
    }
    return r;
}
function createCycle(data) {
    const r = getDb().prepare(`INSERT INTO cycles (name, total_days, cycle_start, chat_id, type, description, shuffle_minutes)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
        data.name, data.total_days || 15, data.cycle_start || new Date().toISOString(),
        data.chat_id, data.type || 'channel', data.description || null, data.shuffle_minutes || 5
    );
    return getCycleById(r.lastInsertRowid);
}
function updateCycle(id, data) {
    const fields = [], values = [];
    const allowed = ['name','total_days','cycle_start','chat_id','type','description','ativo','shuffle_minutes'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return getCycleById(id);
    values.push(id);
    getDb().prepare(`UPDATE cycles SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getCycleById(id);
}
function deleteCycle(id) {
    getDb().prepare('DELETE FROM cycles WHERE id = ?').run(id);
}

// Calcula qual é o dia atual do ciclo
function getCurrentDayOfCycle(cycle) {
    if (!cycle.cycle_start) return 1;
    const startMs = new Date(cycle.cycle_start).getTime();
    const nowBR = Date.now() - 3 * 60 * 60 * 1000;
    const diffDays = Math.floor((nowBR - startMs) / (24 * 60 * 60 * 1000));
    return ((diffDays % cycle.total_days) + cycle.total_days) % cycle.total_days + 1;
}

// ============================================================
// CYCLE MESSAGES
// ============================================================
function listCycleMessages(cycleId, dayNum = null) {
    const sql = dayNum
        ? `SELECT cm.*, b.name as bot_name FROM cycle_messages cm
           LEFT JOIN bots b ON b.id = cm.bot_id
           WHERE cm.cycle_id = ? AND cm.day_num = ? AND cm.ativo = 1
           ORDER BY cm.time_hhmm ASC, cm.order_idx ASC`
        : `SELECT cm.*, b.name as bot_name FROM cycle_messages cm
           LEFT JOIN bots b ON b.id = cm.bot_id
           WHERE cm.cycle_id = ? AND cm.ativo = 1
           ORDER BY cm.day_num ASC, cm.time_hhmm ASC`;
    return dayNum
        ? getDb().prepare(sql).all(cycleId, dayNum)
        : getDb().prepare(sql).all(cycleId);
}
function getCycleMessageById(id) {
    return getDb().prepare('SELECT * FROM cycle_messages WHERE id = ?').get(id);
}
function createCycleMessage(data) {
    const r = getDb().prepare(`INSERT INTO cycle_messages
        (cycle_id, day_num, time_hhmm, bot_id, type, text, media_url, media_id, variations, poll_options, poll_question, buttons, order_idx)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.cycle_id, data.day_num, data.time_hhmm, data.bot_id || null,
        data.type || 'text', data.text || null, data.media_url || null, data.media_id || null,
        data.variations ? JSON.stringify(data.variations) : null,
        data.poll_options ? JSON.stringify(data.poll_options) : null,
        data.poll_question || null,
        data.buttons ? JSON.stringify(data.buttons) : null,
        data.order_idx || 0
    );
    return getCycleMessageById(r.lastInsertRowid);
}
function updateCycleMessage(id, data) {
    const fields = [], values = [];
    const allowed = ['day_num','time_hhmm','bot_id','type','text','media_url','media_id','poll_question','order_idx','ativo'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (data.variations !== undefined) { fields.push('variations = ?'); values.push(JSON.stringify(data.variations)); }
    if (data.poll_options !== undefined) { fields.push('poll_options = ?'); values.push(JSON.stringify(data.poll_options)); }
    if (data.buttons !== undefined) { fields.push('buttons = ?'); values.push(JSON.stringify(data.buttons)); }
    if (!fields.length) return getCycleMessageById(id);
    values.push(id);
    getDb().prepare(`UPDATE cycle_messages SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getCycleMessageById(id);
}
function deleteCycleMessage(id) {
    getDb().prepare('DELETE FROM cycle_messages WHERE id = ?').run(id);
}
// Busca mensagens que devem ser enviadas neste minuto
function getCycleMessagesForCurrentMinute(cycle, dayNum, currentHHMM) {
    return getDb().prepare(`SELECT cm.*, b.token as bot_token, b.name as bot_name, ch.chat_id as chat_telegram_id
        FROM cycle_messages cm
        LEFT JOIN bots b ON b.id = cm.bot_id
        LEFT JOIN chats ch ON ch.id = ?
        WHERE cm.cycle_id = ? AND cm.day_num = ? AND cm.time_hhmm = ? AND cm.ativo = 1`)
        .all(cycle.chat_id, cycle.id, dayNum, currentHHMM);
}

// Duplica todas as mensagens de um dia pra outro
function duplicateDay(cycleId, fromDay, toDay) {
    const messages = getDb().prepare('SELECT * FROM cycle_messages WHERE cycle_id = ? AND day_num = ? AND ativo = 1').all(cycleId, fromDay);
    const stmt = getDb().prepare(`INSERT INTO cycle_messages
        (cycle_id, day_num, time_hhmm, bot_id, type, text, media_url, media_id, variations, poll_options, poll_question, buttons, order_idx)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    let count = 0;
    for (const m of messages) {
        stmt.run(cycleId, toDay, m.time_hhmm, m.bot_id, m.type, m.text, m.media_url, m.media_id,
            m.variations, m.poll_options, m.poll_question, m.buttons, m.order_idx);
        count++;
    }
    return count;
}

// ============================================================
// SENT MESSAGES (log)
// ============================================================
function recordSentMessage(data) {
    getDb().prepare(`INSERT INTO sent_messages
        (cycle_message_id, cycle_id, bot_id, chat_id, cycle_day_num, variation_used, status, error, telegram_msg_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.cycle_message_id || null, data.cycle_id || null, data.bot_id || null,
        data.chat_id || null, data.cycle_day_num || null, data.variation_used || null,
        data.status, data.error || null, data.telegram_msg_id || null
    );
}
function markCycleMessageSent(id) {
    getDb().prepare("UPDATE cycle_messages SET last_sent_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
}
function getRecentSentMessages(limit = 50) {
    return getDb().prepare(`SELECT s.*, b.name as bot_name, c.name as cycle_name, ch.name as chat_name
        FROM sent_messages s
        LEFT JOIN bots b ON b.id = s.bot_id
        LEFT JOIN cycles c ON c.id = s.cycle_id
        LEFT JOIN chats ch ON ch.id = s.chat_id
        ORDER BY s.sent_at DESC LIMIT ?`).all(limit);
}

// ============================================================
// MEDIA LIBRARY
// ============================================================
function listMedia(filters = {}) {
    let where = '1=1';
    const params = [];
    if (filters.type) { where += ' AND type = ?'; params.push(filters.type); }
    if (filters.bot_id) { where += ' AND bot_id = ?'; params.push(filters.bot_id); }
    if (filters.category) { where += ' AND category = ?'; params.push(filters.category); }
    return getDb().prepare(`SELECT m.*, b.name as bot_name FROM media_library m
        LEFT JOIN bots b ON b.id = m.bot_id
        WHERE ${where} ORDER BY m.created_at DESC`).all(...params);
}
function getMediaById(id) {
    return getDb().prepare('SELECT * FROM media_library WHERE id = ?').get(id);
}
function createMedia(data) {
    const r = getDb().prepare(`INSERT INTO media_library
        (name, type, url, local_path, bot_id, category, tags, duration, size_bytes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.name || null, data.type, data.url, data.local_path || null,
        data.bot_id || null, data.category || null,
        data.tags ? JSON.stringify(data.tags) : null,
        data.duration || null, data.size_bytes || null
    );
    return getMediaById(r.lastInsertRowid);
}
function updateMedia(id, data) {
    const fields = [], values = [];
    const allowed = ['name','category','bot_id'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (data.tags !== undefined) { fields.push('tags = ?'); values.push(JSON.stringify(data.tags)); }
    if (!fields.length) return getMediaById(id);
    values.push(id);
    getDb().prepare(`UPDATE media_library SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getMediaById(id);
}
function deleteMedia(id) {
    getDb().prepare('DELETE FROM media_library WHERE id = ?').run(id);
}
function incrementMediaUsed(id) {
    try { getDb().prepare('UPDATE media_library SET used_count = used_count + 1 WHERE id = ?').run(id); } catch(e) {}
}

// ============================================================
// FUNNELS
// ============================================================
function listFunnels(botId = null) {
    return botId
        ? getDb().prepare('SELECT * FROM funnels WHERE bot_id = ? ORDER BY name').all(botId)
        : getDb().prepare(`SELECT f.*, b.name as bot_name FROM funnels f
            LEFT JOIN bots b ON b.id = f.bot_id ORDER BY f.name`).all();
}
function getFunnelById(id) {
    return getDb().prepare('SELECT * FROM funnels WHERE id = ?').get(id);
}
function getFunnelByTrigger(botId, triggerType, triggerData = null) {
    return getDb().prepare(`SELECT * FROM funnels WHERE bot_id = ? AND trigger_type = ?
        AND (trigger_data = ? OR trigger_data IS NULL) AND ativo = 1 ORDER BY trigger_data IS NULL LIMIT 1`)
        .get(botId, triggerType, triggerData);
}
function createFunnel(data) {
    const r = getDb().prepare(`INSERT INTO funnels (name, bot_id, trigger_type, trigger_data, description)
        VALUES (?, ?, ?, ?, ?)`).run(
        data.name, data.bot_id, data.trigger_type || 'start_command',
        data.trigger_data || null, data.description || null
    );
    return getFunnelById(r.lastInsertRowid);
}
function updateFunnel(id, data) {
    const fields = [], values = [];
    const allowed = ['name','trigger_type','trigger_data','description','ativo'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return getFunnelById(id);
    values.push(id);
    getDb().prepare(`UPDATE funnels SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getFunnelById(id);
}
function deleteFunnel(id) {
    getDb().prepare('DELETE FROM funnels WHERE id = ?').run(id);
}

// ============================================================
// FUNNEL STEPS
// ============================================================
function listFunnelSteps(funnelId) {
    return getDb().prepare('SELECT * FROM funnel_steps WHERE funnel_id = ? ORDER BY order_idx ASC').all(funnelId);
}
function getFunnelStepById(id) {
    return getDb().prepare('SELECT * FROM funnel_steps WHERE id = ?').get(id);
}
function createFunnelStep(data) {
    const r = getDb().prepare(`INSERT INTO funnel_steps
        (funnel_id, order_idx, type, text, media_url, media_id, delay_seconds, typing_seconds, buttons, variable_name, variable_value, next_funnel_id, condition_var, condition_value)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.funnel_id, data.order_idx || 0, data.type, data.text || null,
        data.media_url || null, data.media_id || null,
        data.delay_seconds || 0, data.typing_seconds || 0,
        data.buttons ? JSON.stringify(data.buttons) : null,
        data.variable_name || null, data.variable_value || null,
        data.next_funnel_id || null, data.condition_var || null, data.condition_value || null
    );
    return getFunnelStepById(r.lastInsertRowid);
}
function updateFunnelStep(id, data) {
    const fields = [], values = [];
    const allowed = ['order_idx','type','text','media_url','media_id','delay_seconds','typing_seconds','variable_name','variable_value','next_funnel_id','condition_var','condition_value','ativo'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (data.buttons !== undefined) { fields.push('buttons = ?'); values.push(JSON.stringify(data.buttons)); }
    if (!fields.length) return getFunnelStepById(id);
    values.push(id);
    getDb().prepare(`UPDATE funnel_steps SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getFunnelStepById(id);
}
function deleteFunnelStep(id) {
    getDb().prepare('DELETE FROM funnel_steps WHERE id = ?').run(id);
}

// ============================================================
// CONVERSATIONS
// ============================================================
function getOrCreateConversation(botId, telegramUserId, info = {}) {
    let c = getDb().prepare('SELECT * FROM conversations WHERE bot_id = ? AND telegram_user_id = ?')
        .get(botId, String(telegramUserId));
    if (!c) {
        getDb().prepare(`INSERT INTO conversations (bot_id, telegram_user_id, username, first_name, last_name)
            VALUES (?, ?, ?, ?, ?)`).run(
            botId, String(telegramUserId), info.username || null,
            info.first_name || null, info.last_name || null
        );
        c = getDb().prepare('SELECT * FROM conversations WHERE bot_id = ? AND telegram_user_id = ?')
            .get(botId, String(telegramUserId));
    }
    return c;
}
function updateConversation(id, data) {
    const fields = [], values = [];
    const allowed = ['current_funnel_id','current_step_idx','status','paid_at','amount_paid','last_interaction_at'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (data.variables !== undefined) { fields.push('variables = ?'); values.push(JSON.stringify(data.variables)); }
    if (!fields.length) return null;
    values.push(id);
    getDb().prepare(`UPDATE conversations SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getDb().prepare('SELECT * FROM conversations WHERE id = ?').get(id);
}
function listConversations(filters = {}) {
    let where = '1=1';
    const params = [];
    if (filters.bot_id) { where += ' AND bot_id = ?'; params.push(filters.bot_id); }
    if (filters.status) { where += ' AND status = ?'; params.push(filters.status); }
    return getDb().prepare(`SELECT c.*, b.name as bot_name FROM conversations c
        LEFT JOIN bots b ON b.id = c.bot_id
        WHERE ${where} ORDER BY c.last_interaction_at DESC LIMIT 200`).all(...params);
}

// ============================================================
// KIRVANO EVENTS
// ============================================================
function recordKirvanoEvent(data) {
    const r = getDb().prepare(`INSERT INTO kirvano_events
        (sale_id, event_type, customer_name, customer_phone, customer_email, customer_telegram_id,
         amount_gross, amount_net, product_name, payload_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.sale_id || null, data.event_type, data.customer_name || null,
        data.customer_phone || null, data.customer_email || null, data.customer_telegram_id || null,
        data.amount_gross || 0, data.amount_net || 0, data.product_name || null,
        data.payload_json || null
    );
    return r.lastInsertRowid;
}
function markKirvanoProcessed(id, grantedChats) {
    getDb().prepare(`UPDATE kirvano_events SET processed = 1, granted_chats = ? WHERE id = ?`)
        .run(grantedChats ? JSON.stringify(grantedChats) : null, id);
}
function listKirvanoEvents(limit = 100) {
    return getDb().prepare('SELECT * FROM kirvano_events ORDER BY created_at DESC LIMIT ?').all(limit);
}

// ============================================================
// OUTREACH
// ============================================================
function recordOutreachLead(data) {
    try {
        const r = getDb().prepare(`INSERT INTO outreach_leads
            (telegram_user_id, username, first_name, joined_chat_id, joined_at)
            VALUES (?, ?, ?, ?, ?)`).run(
            String(data.telegram_user_id), data.username || null, data.first_name || null,
            data.joined_chat_id, data.joined_at || new Date().toISOString()
        );
        return r.lastInsertRowid;
    } catch(e) { return null; } // duplicado é ok
}
function listPendingOutreach(limit = 50) {
    return getDb().prepare(`SELECT * FROM outreach_leads
        WHERE outreach_status = 'pending' ORDER BY joined_at ASC LIMIT ?`).all(limit);
}
function updateOutreachLead(id, data) {
    const fields = [], values = [];
    const allowed = ['outreach_bot_id','outreach_funnel_id','outreach_status','attempted_at','replied_at','paid_at'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return;
    values.push(id);
    getDb().prepare(`UPDATE outreach_leads SET ${fields.join(', ')} WHERE id = ?`).run(...values);
}

// ============================================================
// CHAINS (grupo vivo)
// ============================================================
function listChains(chatId = null) {
    return chatId
        ? getDb().prepare('SELECT * FROM chains WHERE chat_id = ? AND ativo = 1 ORDER BY name').all(chatId)
        : getDb().prepare(`SELECT c.*, ch.name as chat_name,
            (SELECT COUNT(*) FROM chain_messages WHERE chain_id = c.id AND ativo = 1) as total_messages
            FROM chains c LEFT JOIN chats ch ON ch.id = c.chat_id ORDER BY c.name`).all();
}
function getChainById(id) {
    return getDb().prepare('SELECT * FROM chains WHERE id = ?').get(id);
}
function createChain(data) {
    const r = getDb().prepare(`INSERT INTO chains (name, chat_id, description, weight)
        VALUES (?, ?, ?, ?)`).run(data.name, data.chat_id, data.description || null, data.weight || 1);
    return getChainById(r.lastInsertRowid);
}
function updateChain(id, data) {
    const fields = [], values = [];
    const allowed = ['name','description','ativo','weight','chat_id'];
    for (const f of allowed) {
        if (data[f] !== undefined) { fields.push(`${f} = ?`); values.push(data[f]); }
    }
    if (!fields.length) return getChainById(id);
    values.push(id);
    getDb().prepare(`UPDATE chains SET ${fields.join(', ')} WHERE id = ?`).run(...values);
    return getChainById(id);
}
function deleteChain(id) {
    getDb().prepare('DELETE FROM chains WHERE id = ?').run(id);
}
// Chain messages
function listChainMessages(chainId) {
    return getDb().prepare(`SELECT cm.*, b.name as bot_name FROM chain_messages cm
        LEFT JOIN bots b ON b.id = cm.bot_id
        WHERE chain_id = ? ORDER BY order_idx ASC`).all(chainId);
}
function createChainMessage(data) {
    const r = getDb().prepare(`INSERT INTO chain_messages
        (chain_id, bot_id, order_idx, delay_seconds, type, text, media_url, variations)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
        data.chain_id, data.bot_id, data.order_idx || 0, data.delay_seconds || 60,
        data.type || 'text', data.text || null, data.media_url || null,
        data.variations ? JSON.stringify(data.variations) : null
    );
    return getDb().prepare('SELECT * FROM chain_messages WHERE id = ?').get(r.lastInsertRowid);
}
function deleteChainMessage(id) {
    getDb().prepare('DELETE FROM chain_messages WHERE id = ?').run(id);
}

// ============================================================
// SETTINGS
// ============================================================
function getSetting(key, defaultValue = null) {
    const r = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return r ? r.value : defaultValue;
}
function setSetting(key, value) {
    getDb().prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)`)
        .run(key, String(value));
}
function getAllSettings() {
    return getDb().prepare('SELECT key, value FROM settings').all().reduce((acc, r) => {
        acc[r.key] = r.value;
        return acc;
    }, {});
}

// ============================================================
// STATS / DASHBOARD
// ============================================================
function getDashboardStats() {
    const today = todayBR();
    const stats = getDb().prepare('SELECT * FROM daily_stats WHERE date = ?').get(today) || {
        date: today, messages_sent: 0, messages_failed: 0, new_conversations: 0,
        kirvano_sales: 0, kirvano_revenue: 0, outreach_attempts: 0, outreach_replies: 0
    };
    const totalBots = getDb().prepare('SELECT COUNT(*) as c FROM bots WHERE ativo = 1').get().c;
    const totalChats = getDb().prepare('SELECT COUNT(*) as c FROM chats WHERE ativo = 1').get().c;
    const totalCycles = getDb().prepare('SELECT COUNT(*) as c FROM cycles WHERE ativo = 1').get().c;
    const totalConvs = getDb().prepare('SELECT COUNT(*) as c FROM conversations').get().c;
    const totalPending = getDb().prepare("SELECT COUNT(*) as c FROM outreach_leads WHERE outreach_status = 'pending'").get().c;
    const upcoming = getDb().prepare(`SELECT cm.*, c.name as cycle_name, b.name as bot_name, ch.name as chat_name
        FROM cycle_messages cm
        LEFT JOIN cycles c ON c.id = cm.cycle_id
        LEFT JOIN bots b ON b.id = cm.bot_id
        LEFT JOIN chats ch ON ch.id = c.chat_id
        WHERE cm.ativo = 1 ORDER BY cm.time_hhmm ASC LIMIT 5`).all();
    return {
        ...stats, total_bots: totalBots, total_chats: totalChats, total_cycles: totalCycles,
        total_conversations: totalConvs, pending_outreach: totalPending, upcoming_messages: upcoming
    };
}

function getStatsRange(days = 7) {
    return getDb().prepare(`SELECT * FROM daily_stats
        WHERE date >= date('now', '-' || ? || ' days') ORDER BY date DESC`).all(days);
}

module.exports = {
    init, getDb, todayBR, recordSystemLog, incrementDailyStat,
    // auth
    createAdmin, getAdminByEmail, getAdminByUsername, getAdminById, updateAdminLastLogin, updateAdminPassword, hasAnyAdmin, upsertAdminFromEnv,
    getWarning, incrementWarning, getWarningCount,
    // bots
    listBots, getBotById, getBotByToken, getActiveBots, getMainBot, getOutreachBots,
    createBot, updateBot, deleteBot,
    // chats
    listChats, getChatById, getChatByTelegramId, createChat, updateChat, deleteChat,
    // cycles
    listCycles, getCycleById, createCycle, updateCycle, deleteCycle, getCurrentDayOfCycle,
    // cycle messages
    listCycleMessages, getCycleMessageById, createCycleMessage, updateCycleMessage,
    deleteCycleMessage, getCycleMessagesForCurrentMinute, duplicateDay,
    // sent
    recordSentMessage, markCycleMessageSent, getRecentSentMessages,
    // media
    listMedia, getMediaById, createMedia, updateMedia, deleteMedia, incrementMediaUsed,
    // funnels
    listFunnels, getFunnelById, getFunnelByTrigger, createFunnel, updateFunnel, deleteFunnel,
    listFunnelSteps, getFunnelStepById, createFunnelStep, updateFunnelStep, deleteFunnelStep,
    // conversations
    getOrCreateConversation, updateConversation, listConversations,
    // kirvano
    recordKirvanoEvent, markKirvanoProcessed, listKirvanoEvents,
    // outreach
    recordOutreachLead, listPendingOutreach, updateOutreachLead,
    // chains
    listChains, getChainById, createChain, updateChain, deleteChain,
    listChainMessages, createChainMessage, deleteChainMessage,
    // settings
    getSetting, setSetting, getAllSettings,
    // stats
    getDashboardStats, getStatsRange
};
