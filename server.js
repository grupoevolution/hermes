// ============================================================
// HERMES — SERVER (Express + Telegram Bot API + Webhook Kirvano)
// ============================================================
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const axios = require('axios');
const FormData = require('form-data');
const { execSync } = require('child_process');

const db = require('./database');

const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
if (!process.env.SESSION_SECRET) console.warn('⚠️  SESSION_SECRET não definida — configure no env!');

const KIRVANO_WEBHOOK_TOKEN = process.env.KIRVANO_WEBHOOK_TOKEN || 'change-me-' + crypto.randomBytes(8).toString('hex');
const TELEGRAM_WEBHOOK_TOKEN = process.env.TELEGRAM_WEBHOOK_TOKEN || crypto.randomBytes(16).toString('hex');
const APP_URL = process.env.APP_URL || '';
const UPLOAD_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

db.init();

// Sincroniza admin com env vars sempre que o servidor inicia
const DEFAULT_ADMIN_USERNAME = process.env.DEFAULT_ADMIN_USERNAME || process.env.DEFAULT_ADMIN_EMAIL || 'admin';
const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || 'kVx9PqL2mNz4Bw7T';
const fakeEmail = DEFAULT_ADMIN_USERNAME.includes('@') ? DEFAULT_ADMIN_USERNAME : `${DEFAULT_ADMIN_USERNAME}@hermes.local`;
const passwordHash = bcrypt.hashSync(DEFAULT_ADMIN_PASSWORD, 10);
if (!db.hasAnyAdmin()) {
    db.createAdmin(fakeEmail, passwordHash);
    console.log('═══════════════════════════════════════════════════════');
    console.log('  🔐 ADMIN CRIADO');
    console.log(`  👤 Usuário: ${DEFAULT_ADMIN_USERNAME}`);
    console.log(`  🔑 Senha: ${DEFAULT_ADMIN_PASSWORD}`);
    console.log('═══════════════════════════════════════════════════════');
} else {
    // Banco já existe — força sincronização das credenciais das env vars
    db.upsertAdminFromEnv(fakeEmail, DEFAULT_ADMIN_USERNAME, passwordHash);
    console.log(`  🔄 Admin sincronizado: ${DEFAULT_ADMIN_USERNAME}`);
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb', verify: (req, res, buf) => {
    if (req.url && req.url.startsWith('/webhook/')) req.rawBody = buf;
}}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, secure: IS_PROD, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

// Upload
const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, UPLOAD_DIR),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        const random = crypto.randomBytes(8).toString('hex');
        cb(null, `${Date.now()}-${random}${ext}`);
    }
});
const upload = multer({
    storage, limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowed = /\.(jpg|jpeg|png|webp|gif|mp4|webm|mov|mp3|ogg|m4a|wav|opus)$/i;
        if (allowed.test(file.originalname)) cb(null, true);
        else cb(new Error('Tipo de arquivo não suportado'));
    }
});

// ============================================================
// HELPERS
// ============================================================
function requireAuth(req, res, next) {
    if (req.session && req.session.adminId) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Não autenticado' });
    return res.redirect('/login');
}

function rand(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pickVariation(text, variationsJson) {
    if (!variationsJson) return text;
    try {
        const list = JSON.parse(variationsJson);
        if (Array.isArray(list) && list.length) {
            return rand([text, ...list].filter(Boolean));
        }
    } catch(e) {}
    return text;
}
function resolveTextVars(text, conv, bot) {
    if (!text) return '';
    let r = text;
    const nome = conv?.first_name || 'amor';
    r = r.replace(/\{nome\}/g, nome);
    if (conv?.username) r = r.replace(/\{username\}/g, conv.username);
    if (bot?.name) r = r.replace(/\{bot_nome\}/g, bot.name);
    if (bot?.cidade) r = r.replace(/\{cidade\}/g, bot.cidade);
    return r;
}

function nowHHMM() {
    const now = new Date(Date.now() - 3 * 60 * 60 * 1000);
    return String(now.getUTCHours()).padStart(2, '0') + ':' + String(now.getUTCMinutes()).padStart(2, '0');
}

function addLog(type, msg, meta) {
    const time = new Date().toLocaleTimeString('pt-BR');
    console.log(`[${time}] [${type}] ${msg}`);
    db.recordSystemLog(type, msg, meta);
}

// ============================================================
// TELEGRAM API CLIENT
// ============================================================
async function tgRequest(token, method, params = {}) {
    const url = `https://api.telegram.org/bot${token}/${method}`;
    try {
        const r = await axios.post(url, params, { timeout: 15000 });
        return r.data.result;
    } catch(e) {
        const errMsg = e.response?.data?.description || e.message;
        throw new Error(errMsg);
    }
}

async function tgSendMessage(token, chatId, text, options = {}) {
    return tgRequest(token, 'sendMessage', {
        chat_id: chatId, text, parse_mode: options.parse_mode || 'HTML',
        reply_markup: options.reply_markup, disable_web_page_preview: options.disable_preview || false
    });
}
async function tgSendPhoto(token, chatId, photoUrl, caption = '', options = {}) {
    return tgRequest(token, 'sendPhoto', {
        chat_id: chatId, photo: photoUrl, caption, parse_mode: 'HTML',
        reply_markup: options.reply_markup
    });
}
async function tgSendVideo(token, chatId, videoUrl, caption = '', options = {}) {
    return tgRequest(token, 'sendVideo', {
        chat_id: chatId, video: videoUrl, caption, parse_mode: 'HTML',
        reply_markup: options.reply_markup
    });
}
async function tgSendVoice(token, chatId, voiceUrl, options = {}) {
    return tgRequest(token, 'sendVoice', {
        chat_id: chatId, voice: voiceUrl, caption: options.caption || '', parse_mode: 'HTML'
    });
}
async function tgSendAudio(token, chatId, audioUrl, options = {}) {
    return tgRequest(token, 'sendAudio', {
        chat_id: chatId, audio: audioUrl, caption: options.caption || '', parse_mode: 'HTML'
    });
}
async function tgSendPoll(token, chatId, question, options, settings = {}) {
    return tgRequest(token, 'sendPoll', {
        chat_id: chatId, question,
        options: JSON.stringify(options),
        is_anonymous: settings.anonymous !== false,
        allows_multiple_answers: settings.multiple || false
    });
}
async function tgSendChatAction(token, chatId, action) {
    return tgRequest(token, 'sendChatAction', { chat_id: chatId, action }).catch(() => {});
}
async function tgGetMe(token) {
    return tgRequest(token, 'getMe');
}
async function tgDeleteMessage(token, chatId, messageId) {
    return tgRequest(token, 'deleteMessage', { chat_id: chatId, message_id: messageId });
}
async function tgBanChatMember(token, chatId, userId) {
    return tgRequest(token, 'banChatMember', { chat_id: chatId, user_id: userId });
}
async function tgGetChat(token, chatId) {
    return tgRequest(token, 'getChat', { chat_id: chatId });
}
async function tgSetWebhook(token, url) {
    return tgRequest(token, 'setWebhook', { url, allowed_updates: ['message','callback_query','my_chat_member','chat_member'] });
}
async function tgInviteToChat(token, chatId, userId) {
    // Telegram não tem "invite direto", mas podemos gerar link
    return tgRequest(token, 'createChatInviteLink', { chat_id: chatId, member_limit: 1, name: `Lead ${userId}` });
}

// Envia mensagem genérica de mídia/texto (usado pelo worker e pelo funil)
async function sendCycleMessage(msg, ctx = {}) {
    const token = msg.bot_token;
    const chatId = ctx.chat_id || msg.chat_telegram_id;
    if (!token || !chatId) throw new Error('Bot ou chat ausente');

    const text = pickVariation(msg.text, msg.variations);
    const replyMarkup = msg.buttons ? buildReplyMarkup(msg.buttons) : undefined;

    try {
        let result;
        switch (msg.type) {
            case 'photo':
                result = await tgSendPhoto(token, chatId, msg.media_url, text || '', { reply_markup: replyMarkup });
                break;
            case 'video':
                result = await tgSendVideo(token, chatId, msg.media_url, text || '', { reply_markup: replyMarkup });
                break;
            case 'voice':
                result = await tgSendVoice(token, chatId, msg.media_url);
                break;
            case 'audio':
                result = await tgSendAudio(token, chatId, msg.media_url, { caption: text || '' });
                break;
            case 'poll':
                let opts = [];
                try { opts = JSON.parse(msg.poll_options || '[]'); } catch(e) {}
                result = await tgSendPoll(token, chatId, msg.poll_question || text || 'Enquete', opts);
                break;
            default: // text
                result = await tgSendMessage(token, chatId, text, { reply_markup: replyMarkup });
        }
        return { success: true, telegram_msg_id: result?.message_id };
    } catch(e) {
        return { success: false, error: e.message };
    }
}

function buildReplyMarkup(buttonsJson) {
    if (!buttonsJson) return undefined;
    let buttons;
    try { buttons = typeof buttonsJson === 'string' ? JSON.parse(buttonsJson) : buttonsJson; }
    catch(e) { return undefined; }
    if (!Array.isArray(buttons) || !buttons.length) return undefined;
    // Cada botão pode ser { text, url } ou { text, callback_data }
    const inline = buttons.map(b => {
        if (Array.isArray(b)) return b; // já é uma row
        return [b];
    });
    return { inline_keyboard: inline };
}

// ============================================================
// WORKER: ENVIO DE CICLOS A CADA MINUTO
// ============================================================
let lastWorkerHHMM = null;
async function workerTick() {
    const currentHHMM = nowHHMM();
    if (currentHHMM === lastWorkerHHMM) return;
    lastWorkerHHMM = currentHHMM;

    try {
        const cycles = db.listCycles().filter(c => c.ativo);
        for (const cycle of cycles) {
            const dayNum = db.getCurrentDayOfCycle(cycle);
            const messages = db.getCycleMessagesForCurrentMinute(cycle, dayNum, currentHHMM);
            for (const msg of messages) {
                if (!msg.bot_token) {
                    addLog('CYCLE_SKIP', `Mensagem ${msg.id} sem bot configurado`, { cycle: cycle.name });
                    continue;
                }
                const result = await sendCycleMessage(msg);
                db.recordSentMessage({
                    cycle_message_id: msg.id, cycle_id: cycle.id,
                    bot_id: msg.bot_id, chat_id: cycle.chat_id, cycle_day_num: dayNum,
                    variation_used: pickVariation(msg.text, msg.variations),
                    status: result.success ? 'success' : 'error',
                    error: result.error || null,
                    telegram_msg_id: result.telegram_msg_id || null
                });
                if (result.success) {
                    db.markCycleMessageSent(msg.id);
                    db.incrementDailyStat('messages_sent');
                    addLog('SENT', `${msg.type} → ${msg.bot_name} → ${msg.chat_telegram_id}`, { cycle: cycle.name, day: dayNum, time: currentHHMM });
                } else {
                    db.incrementDailyStat('messages_failed');
                    addLog('SEND_ERR', `Falha: ${result.error}`, { msg_id: msg.id });
                }
            }
        }

        // Worker chains do grupo vivo
        await workerChains(currentHHMM);
    } catch(e) {
        addLog('WORKER_ERR', e.message);
    }
}
setInterval(workerTick, 30 * 1000); // checa a cada 30s

// Worker de chains (conversas entre bots)
async function workerChains(currentHHMM) {
    try {
        const schedules = db.getDb().prepare(`SELECT cs.*, c.name as chain_name FROM chain_schedules cs
            JOIN chains c ON c.id = cs.chain_id
            WHERE cs.ativo = 1 AND cs.time_hhmm = ? AND c.ativo = 1`).all(currentHHMM);

        for (const sched of schedules) {
            // Já rodou hoje?
            const today = db.todayBR();
            if (sched.last_run_at && sched.last_run_at.startsWith(today)) continue;

            db.getDb().prepare('UPDATE chain_schedules SET last_run_at = CURRENT_TIMESTAMP WHERE id = ?').run(sched.id);

            const messages = db.listChainMessages(sched.chain_id);
            const chain = db.getChainById(sched.chain_id);
            if (!chain || !messages.length) continue;

            addLog('CHAIN_START', `${chain.name} → ${messages.length} mensagens`, { chain_id: chain.id });

            // Dispara em sequência (assíncrono, não bloqueia)
            (async () => {
                let cumDelay = 0;
                for (const cm of messages) {
                    const baseDelay = (cm.delay_seconds || 60) * 1000;
                    const variance = Math.floor(baseDelay * 0.2 * (Math.random() - 0.5) * 2); // ±20%
                    cumDelay += baseDelay + variance;
                    setTimeout(async () => {
                        const bot = db.getBotById(cm.bot_id);
                        const chat = db.getChatById(chain.chat_id);
                        if (!bot || !chat) return;
                        const fakeMsg = {
                            bot_token: bot.token, chat_telegram_id: chat.chat_id,
                            type: cm.type, text: cm.text, media_url: cm.media_url,
                            variations: cm.variations
                        };
                        const result = await sendCycleMessage(fakeMsg);
                        if (result.success) {
                            db.incrementDailyStat('messages_sent');
                            addLog('CHAIN_MSG', `${chain.name} · ${bot.name}: ${(cm.text || cm.type).substring(0, 40)}`);
                        }
                    }, cumDelay);
                }
            })();
        }
    } catch(e) {
        addLog('CHAINS_ERR', e.message);
    }
}

// ============================================================
// FUNIL EXECUTOR (atendimento privado)
// ============================================================
const activeFunnelExecutions = new Map(); // chave: bot_id:user_id

async function executeFunnel(bot, conv, funnel, fromStep = 0) {
    const key = `${bot.id}:${conv.telegram_user_id}`;
    if (activeFunnelExecutions.has(key)) return; // já rodando
    activeFunnelExecutions.set(key, true);

    try {
        const steps = db.listFunnelSteps(funnel.id);
        for (let i = fromStep; i < steps.length; i++) {
            const step = steps[i];
            if (!step.ativo) continue;

            // Atualiza estado da conversa
            db.updateConversation(conv.id, {
                current_funnel_id: funnel.id,
                current_step_idx: i,
                last_interaction_at: new Date().toISOString()
            });

            // Aplica delay
            if (step.delay_seconds > 0) {
                await new Promise(r => setTimeout(r, step.delay_seconds * 1000));
            }
            // Aplica typing
            if (step.typing_seconds > 0) {
                await tgSendChatAction(bot.token, conv.telegram_user_id, 'typing');
                await new Promise(r => setTimeout(r, step.typing_seconds * 1000));
            }

            // Resolve texto com variáveis
            const text = resolveTextVars(step.text, conv, bot);
            const replyMarkup = step.buttons ? buildReplyMarkup(step.buttons) : undefined;

            try {
                switch (step.type) {
                    case 'photo':
                        await tgSendPhoto(bot.token, conv.telegram_user_id, step.media_url, text || '', { reply_markup: replyMarkup });
                        break;
                    case 'video':
                        await tgSendVideo(bot.token, conv.telegram_user_id, step.media_url, text || '', { reply_markup: replyMarkup });
                        break;
                    case 'voice':
                        await tgSendVoice(bot.token, conv.telegram_user_id, step.media_url);
                        break;
                    case 'audio':
                        await tgSendAudio(bot.token, conv.telegram_user_id, step.media_url, { caption: text || '' });
                        break;
                    case 'typing':
                        await tgSendChatAction(bot.token, conv.telegram_user_id, 'typing');
                        await new Promise(r => setTimeout(r, (step.typing_seconds || 3) * 1000));
                        break;
                    case 'set_var':
                        const vars = JSON.parse(conv.variables || '{}');
                        vars[step.variable_name] = step.variable_value;
                        db.updateConversation(conv.id, { variables: vars });
                        break;
                    case 'goto_funnel':
                        if (step.next_funnel_id) {
                            const nextFunnel = db.getFunnelById(step.next_funnel_id);
                            if (nextFunnel) {
                                activeFunnelExecutions.delete(key);
                                return executeFunnel(bot, conv, nextFunnel, 0);
                            }
                        }
                        break;
                    case 'wait_reply':
                        // Pausa esperando resposta — funnel continua quando msg do user chegar
                        addLog('FUNNEL_WAIT', `${bot.name} aguardando resposta de ${conv.first_name}`);
                        return; // sai do loop, aguarda
                    default: // text
                        if (text) await tgSendMessage(bot.token, conv.telegram_user_id, text, { reply_markup: replyMarkup });
                }
            } catch(e) {
                addLog('FUNNEL_ERR', `Step ${step.id}: ${e.message}`);
            }
        }
        // Funil terminou
        db.updateConversation(conv.id, { current_step_idx: steps.length, last_interaction_at: new Date().toISOString() });
        addLog('FUNNEL_END', `${funnel.name} → ${conv.first_name}`);
    } finally {
        activeFunnelExecutions.delete(key);
    }
}

// ============================================================
// MODERAÇÃO DE GRUPO
// ============================================================
async function moderateMessage(bot, dbChat, msg) {
    const text = (msg.text || msg.caption || '').toLowerCase();
    if (!text) return;

    const userId = msg.from.id;
    const firstName = msg.from.first_name || 'amor';
    const maxWarnings = parseInt(dbChat.max_warnings) || 2;

    // Categoria SILENCIOSA — só apaga, sem aviso nem ban
    let softWords = [];
    try { softWords = JSON.parse(dbChat.blacklist_soft || '[]'); } catch(e) {}
    const softFound = softWords.some(w => w && text.includes(w.toLowerCase().trim()));
    if (softFound) {
        try { await tgDeleteMessage(bot.token, msg.chat.id, msg.message_id); } catch(e) {}
        addLog('MOD_SOFT', `Mensagem silenciosa removida de ${firstName} em ${dbChat.name}`);
        return;
    }

    // Categoria PROGRESSIVA — apaga + warning + ban após N chances
    let hardWords = [];
    try { hardWords = JSON.parse(dbChat.blacklist_hard || dbChat.blacklist_words || '[]'); } catch(e) {}
    const hardFound = hardWords.some(w => w && text.includes(w.toLowerCase().trim()));
    if (!hardFound) return;

    // Apaga imediatamente
    try { await tgDeleteMessage(bot.token, msg.chat.id, msg.message_id); } catch(e) {}

    const prevCount = db.getWarningCount(userId, dbChat.id);
    const newCount = db.incrementWarning(userId, dbChat.id);
    const restantes = maxWarnings - newCount;

    if (restantes > 0) {
        // Ainda tem chances — envia aviso no PV
        const defaultMsg = `⚠️ Oi {nome}, sua mensagem foi removida pois continha conteúdo não permitido no grupo.\n\nVocê ainda tem {chances_restantes} chance(s) antes de ser removido permanentemente.`;
        const template = dbChat.warning_message || defaultMsg;
        const avisoText = template
            .replace(/\{nome\}/g, firstName)
            .replace(/\{chances_restantes\}/g, String(restantes));
        try {
            await tgSendMessage(bot.token, String(userId), avisoText);
        } catch(e) {
            addLog('MOD_DM_ERR', `Não conseguiu enviar aviso para ${firstName}: ${e.message}`);
        }
        addLog('MOD_WARN', `${firstName} (${userId}) aviso ${newCount}/${maxWarnings} em ${dbChat.name}`);
    } else {
        // Esgotou as chances — ban silencioso
        try { await tgBanChatMember(bot.token, msg.chat.id, userId); } catch(e) {}
        addLog('MOD_BAN', `${firstName} (${userId}) banido após ${newCount} infrações em ${dbChat.name}`);
    }
}

// ============================================================
// BOAS-VINDAS NO GRUPO
// ============================================================
async function sendGroupWelcome(dbChat, newUser) {
    const nome = newUser.first_name || 'amor';
    let messages = [];
    try { messages = JSON.parse(dbChat.welcome_messages || '[]'); } catch(e) {}
    if (!messages.length) {
        messages = [
            'Bem-vindo(a) {nome}! 🔥 Que bom ter você aqui!',
            'Oi {nome}! Seja bem-vindo(a) 😍',
            'Oii {nome}! Aqui é sempre animado, vai adorar 🥰',
            'Bem-vindo(a) {nome}! Se apresenta aí pra gente 📸',
            'Boa vinda {nome}! 🎉 De onde você é?'
        ];
    }

    const allBots = db.getActiveBots();
    if (!allBots.length) return;

    const count = Math.min(dbChat.welcome_bot_count || 4, messages.length, allBots.length);

    // Embaralha bots e pega N sem repetição
    const shuffledBots = allBots.sort(() => Math.random() - 0.5).slice(0, count);

    for (let i = 0; i < count; i++) {
        const bot = shuffledBots[i];
        const text = messages[i].replace(/\{nome\}/g, nome).replace(/\{username\}/g, newUser.username || nome);
        const delay = i === 0 ? 2000 : (5000 + Math.random() * 8000); // 2s no primeiro, 5-13s nos demais
        await new Promise(r => setTimeout(r, delay));
        try {
            await tgSendMessage(bot.token, String(dbChat.chat_id), text);
            addLog('WELCOME_SENT', `${bot.name} deu boas-vindas a ${nome} em ${dbChat.name}`);
        } catch(e) {
            addLog('WELCOME_ERR', `${bot.name}: ${e.message}`);
        }
    }
}

// ============================================================
// WEBHOOK TELEGRAM (cada bot tem webhook próprio)
// ============================================================
app.post('/webhook/telegram/:botId', async (req, res) => {
    const botId = parseInt(req.params.botId);
    const token = req.query.token;
    if (token !== TELEGRAM_WEBHOOK_TOKEN) return res.status(401).send('Invalid token');
    res.json({ ok: true }); // responde rápido pra Telegram

    try {
        const bot = db.getBotById(botId);
        if (!bot || !bot.ativo) return;
        const update = req.body;

        // Mensagens de grupo — moderação
        if (update.message && ['group', 'supergroup'].includes(update.message.chat.type)) {
            const msg = update.message;
            if (msg.from && !msg.from.is_bot) {
                const dbChat = db.getChatByTelegramId(String(msg.chat.id));
                if (dbChat && parseInt(dbChat.moderator_bot_id) === bot.id && (dbChat.blacklist_soft || dbChat.blacklist_hard || dbChat.blacklist_words)) {
                    moderateMessage(bot, dbChat, msg).catch(e => addLog('MOD_ERR', e.message));
                }
            }
        }

        // /start ou mensagem privada
        if (update.message && update.message.chat.type === 'private') {
            const msg = update.message;
            const conv = db.getOrCreateConversation(bot.id, msg.from.id, {
                username: msg.from.username, first_name: msg.from.first_name, last_name: msg.from.last_name
            });

            if (msg.text === '/start') {
                const funnel = db.getFunnelByTrigger(bot.id, 'start_command');
                if (funnel) {
                    db.updateConversation(conv.id, { current_funnel_id: funnel.id, current_step_idx: 0 });
                    executeFunnel(bot, conv, funnel, 0);
                }
            } else if (conv.current_funnel_id) {
                // Tem funil ativo aguardando resposta?
                const funnel = db.getFunnelById(conv.current_funnel_id);
                if (funnel) {
                    executeFunnel(bot, conv, funnel, conv.current_step_idx + 1);
                }
            }
        }

        // Callback de botão inline
        if (update.callback_query) {
            const cq = update.callback_query;
            const conv = db.getOrCreateConversation(bot.id, cq.from.id, {
                username: cq.from.username, first_name: cq.from.first_name, last_name: cq.from.last_name
            });
            // Responde callback (remove "loading")
            await tgRequest(bot.token, 'answerCallbackQuery', { callback_query_id: cq.id }).catch(() => {});

            // callback_data = funnel_id ou ação
            const data = cq.data;
            if (data && data.startsWith('funnel:')) {
                const fid = parseInt(data.split(':')[1]);
                const funnel = db.getFunnelById(fid);
                if (funnel) {
                    db.updateConversation(conv.id, { current_funnel_id: fid, current_step_idx: 0 });
                    executeFunnel(bot, conv, funnel, 0);
                }
            }
        }

        // Detecta entrada em chat (outreach + boas-vindas)
        if (update.chat_member && update.chat_member.new_chat_member?.status === 'member') {
            const newUser = update.chat_member.new_chat_member.user;
            if (newUser.is_bot) return; // ignora bots entrando
            const chatId = update.chat_member.chat.id;
            const dbChat = db.getChatByTelegramId(String(chatId));
            if (dbChat) {
                db.recordOutreachLead({
                    telegram_user_id: newUser.id,
                    username: newUser.username,
                    first_name: newUser.first_name,
                    joined_chat_id: dbChat.id
                });
                addLog('OUTREACH_NEW', `${newUser.first_name} entrou em ${dbChat.name}`);
                // Boas-vindas automáticas
                if (dbChat.welcome_enabled) {
                    sendGroupWelcome(dbChat, newUser).catch(e => addLog('WELCOME_ERR', e.message));
                }
            }
        }
    } catch(e) {
        addLog('TG_WEBHOOK_ERR', e.message);
    }
});

// ============================================================
// WEBHOOK KIRVANO
// ============================================================
app.post('/webhook/kirvano', async (req, res) => {
    const token = req.query.token;
    if (token !== KIRVANO_WEBHOOK_TOKEN) return res.status(401).json({ error: 'Token inválido' });
    try {
        const data = req.body;
        const event = String(data.event || '').toUpperCase();
        const isApproved = event.includes('APPROVED') || event.includes('PAID');

        const eventId = db.recordKirvanoEvent({
            sale_id: data.sale_id || data.checkout_id,
            event_type: event,
            customer_name: data.customer?.name,
            customer_phone: data.customer?.phone_number,
            customer_email: data.customer?.email,
            amount_gross: parseFloat(data.fiscal?.total_value || data.total_price || 0),
            amount_net: parseFloat(data.fiscal?.commission || data.commission || 0),
            product_name: data.products?.[0]?.name || data.product_name,
            payload_json: JSON.stringify(data)
        });

        if (isApproved) {
            db.incrementDailyStat('kirvano_sales');
            const amount = parseFloat(data.fiscal?.commission || 0);
            db.incrementDailyStat('kirvano_revenue', amount);

            // Disparar fluxo pós-pagamento (se configurado)
            const mainBot = db.getMainBot();
            if (mainBot && data.customer?.telegram_id) {
                // Cliente já interagiu com bot? Manda mensagem de boas-vindas VIP
                const conv = db.getDb().prepare('SELECT * FROM conversations WHERE bot_id = ? AND telegram_user_id = ?')
                    .get(mainBot.id, String(data.customer.telegram_id));
                if (conv) {
                    db.updateConversation(conv.id, { status: 'paid', paid_at: new Date().toISOString(), amount_paid: amount });
                    const paidFunnel = db.getFunnelByTrigger(mainBot.id, 'kirvano_paid');
                    if (paidFunnel) {
                        executeFunnel(mainBot, conv, paidFunnel, 0);
                    }
                }
            }
            addLog('KIRVANO_PAID', `${data.customer?.name} R$ ${amount}`, { sale_id: data.sale_id });
        } else {
            addLog('KIRVANO', `${event} — ${data.customer?.name}`);
        }

        res.json({ success: true, event_id: eventId });
    } catch(e) {
        addLog('KIRVANO_ERR', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ============================================================
// AUTH
// ============================================================
app.post('/api/auth/login', async (req, res) => {
    const { username, email, password } = req.body;
    const login = username || email;
    if (!login || !password) return res.status(400).json({ error: 'Usuário e senha obrigatórios' });
    const admin = db.getAdminByUsername(login);
    if (!admin) return res.status(401).json({ error: 'Credenciais inválidas' });
    const valid = await bcrypt.compare(password, admin.password_hash);
    if (!valid) return res.status(401).json({ error: 'Credenciais inválidas' });
    db.updateAdminLastLogin(admin.id);
    req.session.adminId = admin.id;
    req.session.adminEmail = admin.email;
    res.json({ success: true });
});
app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ success: true })));
app.get('/api/auth/me', requireAuth, (req, res) => {
    const admin = db.getAdminById(req.session.adminId);
    res.json({ email: req.session.adminEmail, username: admin?.username || req.session.adminEmail });
});
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ error: 'Mínimo 6 caracteres' });
    const admin = db.getAdminById(req.session.adminId);
    if (!await bcrypt.compare(currentPassword, admin.password_hash)) return res.status(401).json({ error: 'Senha atual incorreta' });
    db.updateAdminPassword(admin.id, await bcrypt.hash(newPassword, 10));
    res.json({ success: true });
});

// ============================================================
// API: BOTS
// ============================================================
app.get('/api/bots', requireAuth, (req, res) => res.json(db.listBots()));
app.get('/api/bots/:id', requireAuth, (req, res) => {
    const b = db.getBotById(parseInt(req.params.id));
    if (!b) return res.status(404).json({ error: 'Não encontrado' });
    res.json(b);
});
app.post('/api/bots', requireAuth, async (req, res) => {
    try {
        // Valida token: chama getMe
        const me = await tgGetMe(req.body.token);
        const data = { ...req.body, telegram_username: me.username };
        if (!data.name) data.name = me.first_name || me.username;
        const bot = db.createBot(data);
        // Configura webhook
        if (APP_URL) {
            try {
                await tgSetWebhook(bot.token, `${APP_URL.replace(/\/$/, '')}/webhook/telegram/${bot.id}?token=${TELEGRAM_WEBHOOK_TOKEN}`);
                db.updateBot(bot.id, { health_status: 'up', last_check: new Date().toISOString() });
            } catch(e) { addLog('WEBHOOK_SET_ERR', e.message); }
        }
        res.json(bot);
    } catch(e) {
        res.status(400).json({ error: 'Token inválido: ' + e.message });
    }
});
app.put('/api/bots/:id', requireAuth, (req, res) => {
    try { res.json(db.updateBot(parseInt(req.params.id), req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/bots/:id', requireAuth, (req, res) => {
    db.deleteBot(parseInt(req.params.id));
    res.json({ success: true });
});
app.post('/api/bots/:id/healthcheck', requireAuth, async (req, res) => {
    const b = db.getBotById(parseInt(req.params.id));
    if (!b) return res.status(404).json({ error: 'Não encontrado' });
    try {
        const me = await tgGetMe(b.token);
        db.updateBot(b.id, { health_status: 'up', last_check: new Date().toISOString(), telegram_username: me.username });
        res.json({ success: true, status: 'up', username: me.username });
    } catch(e) {
        db.updateBot(b.id, { health_status: 'down', last_check: new Date().toISOString() });
        res.json({ success: false, status: 'down', error: e.message });
    }
});
app.post('/api/bots/:id/replace-token', requireAuth, async (req, res) => {
    const b = db.getBotById(parseInt(req.params.id));
    if (!b) return res.status(404).json({ error: 'Bot não encontrado' });
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Token obrigatório' });
    try {
        // Valida o novo token
        const me = await tgGetMe(token);
        // Atualiza no banco
        db.updateBot(b.id, { token, telegram_username: me.username, health_status: 'up', last_check: new Date().toISOString() });
        // Re-registra webhook com novo token
        if (APP_URL) {
            await tgSetWebhook(token, `${APP_URL.replace(/\/$/, '')}/webhook/telegram/${b.id}?token=${TELEGRAM_WEBHOOK_TOKEN}`);
        }
        addLog('BOT_TOKEN_REPLACED', `Token do bot ${b.name} substituído → @${me.username}`);
        res.json({ success: true, username: me.username });
    } catch(e) {
        res.status(400).json({ error: 'Token inválido: ' + e.message });
    }
});
app.post('/api/bots/:id/setup-webhook', requireAuth, async (req, res) => {
    const b = db.getBotById(parseInt(req.params.id));
    if (!b) return res.status(404).json({ error: 'Não encontrado' });
    if (!APP_URL) return res.status(400).json({ error: 'APP_URL não configurada no env' });
    try {
        await tgSetWebhook(b.token, `${APP_URL.replace(/\/$/, '')}/webhook/telegram/${b.id}?token=${TELEGRAM_WEBHOOK_TOKEN}`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ============================================================
// API: CHATS (grupos/canais)
// ============================================================
app.get('/api/chats', requireAuth, (req, res) => res.json(db.listChats()));
app.post('/api/chats', requireAuth, (req, res) => {
    try { res.json(db.createChat(req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/chats/:id', requireAuth, (req, res) => {
    try { res.json(db.updateChat(parseInt(req.params.id), req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/chats/:id', requireAuth, (req, res) => {
    db.deleteChat(parseInt(req.params.id));
    res.json({ success: true });
});
// Detecta info do chat via algum bot
app.post('/api/chats/detect', requireAuth, async (req, res) => {
    const { bot_id, chat_id } = req.body;
    const bot = db.getBotById(bot_id);
    if (!bot) return res.status(404).json({ error: 'Bot não encontrado' });
    try {
        const info = await tgGetChat(bot.token, chat_id);
        res.json({ success: true, info });
    } catch(e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// API: CYCLES
// ============================================================
app.get('/api/cycles', requireAuth, (req, res) => {
    const cycles = db.listCycles().map(c => ({
        ...c, current_day: db.getCurrentDayOfCycle(c)
    }));
    res.json(cycles);
});
app.get('/api/cycles/:id', requireAuth, (req, res) => {
    const c = db.getCycleById(parseInt(req.params.id));
    if (!c) return res.status(404).json({ error: 'Não encontrado' });
    c.current_day = db.getCurrentDayOfCycle(c);
    res.json(c);
});
app.post('/api/cycles', requireAuth, (req, res) => {
    try { res.json(db.createCycle(req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/cycles/:id', requireAuth, (req, res) => {
    try { res.json(db.updateCycle(parseInt(req.params.id), req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/cycles/:id', requireAuth, (req, res) => {
    db.deleteCycle(parseInt(req.params.id));
    res.json({ success: true });
});

// ============================================================
// API: CYCLE MESSAGES
// ============================================================
app.get('/api/cycles/:id/messages', requireAuth, (req, res) => {
    const day = req.query.day ? parseInt(req.query.day) : null;
    res.json(db.listCycleMessages(parseInt(req.params.id), day));
});
app.post('/api/cycles/:id/messages', requireAuth, (req, res) => {
    try {
        const data = { ...req.body, cycle_id: parseInt(req.params.id) };
        res.json(db.createCycleMessage(data));
    } catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/messages/:id', requireAuth, (req, res) => {
    try { res.json(db.updateCycleMessage(parseInt(req.params.id), req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/messages/:id', requireAuth, (req, res) => {
    db.deleteCycleMessage(parseInt(req.params.id));
    res.json({ success: true });
});
app.post('/api/cycles/:id/duplicate-day', requireAuth, (req, res) => {
    const { from_day, to_day } = req.body;
    if (!from_day || !to_day) return res.status(400).json({ error: 'from_day e to_day obrigatórios' });
    const count = db.duplicateDay(parseInt(req.params.id), parseInt(from_day), parseInt(to_day));
    res.json({ success: true, duplicated: count });
});
app.post('/api/messages/:id/test-send', requireAuth, async (req, res) => {
    const m = db.getCycleMessageById(parseInt(req.params.id));
    if (!m) return res.status(404).json({ error: 'Não encontrado' });
    const bot = m.bot_id ? db.getBotById(m.bot_id) : null;
    const cycle = db.getCycleById(m.cycle_id);
    const chat = cycle ? db.getChatById(cycle.chat_id) : null;
    if (!bot || !chat) return res.status(400).json({ error: 'Bot ou chat ausente' });
    const result = await sendCycleMessage({
        ...m, bot_token: bot.token, chat_telegram_id: chat.chat_id
    });
    res.json(result);
});

// ============================================================
// API: MEDIA LIBRARY
// ============================================================
app.get('/api/media', requireAuth, (req, res) => {
    res.json(db.listMedia({
        type: req.query.type, bot_id: req.query.bot_id, category: req.query.category
    }));
});
app.post('/api/media/upload', requireAuth, upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Sem arquivo' });
    const ext = path.extname(req.file.filename).toLowerCase();
    let type = 'photo';
    const isAudioFile = /\.(mp3|m4a|wav|aac|ogg|opus|webm|flac)$/i.test(ext);
    if (/\.(mp4|webm|mov)$/i.test(ext)) type = 'video';
    else if (isAudioFile) type = 'audio';

    const requestedType = (req.body.type || '').toLowerCase();

    // ============ CONVERSÃO AUTOMÁTICA PRA VOICE NOTE ============
    // Se usuário pediu "voice" OU se for áudio (default vira voice pra Telegram aceitar como gravado)
    // Converte pra OGG/Opus mono 48kHz que é o formato exato que o Telegram exige pra voice note
    if (isAudioFile && (requestedType === 'voice' || (!requestedType && type === 'audio'))) {
        try {
            const oldPath = req.file.path;
            const baseName = req.file.filename.replace(/\.[^.]+$/, '');
            const newFilename = `${baseName}-voice.ogg`;
            const newPath = path.join(UPLOAD_DIR, newFilename);

            // ffmpeg: converte pra Opus mono 48kHz, formato voice note do Telegram
            execSync(
                `ffmpeg -i "${oldPath}" -vn -c:a libopus -b:a 64k -ac 1 -ar 48000 -vbr on -y "${newPath}"`,
                { stdio: 'pipe', timeout: 120000 }
            );

            // Remove original e usa o convertido
            try { fs.unlinkSync(oldPath); } catch(e) {}
            req.file.filename = newFilename;
            req.file.path = newPath;
            req.file.size = fs.statSync(newPath).size;
            type = 'voice';
            addLog('AUDIO_CONVERT', `Convertido pra voice OGG/Opus: ${newFilename}`);
        } catch(e) {
            addLog('FFMPEG_ERR', `Falha na conversão: ${e.message}`);
            // Se falhar, segue com o arquivo original
        }
    }

    const url = (APP_URL ? APP_URL.replace(/\/$/, '') : '') + `/uploads/${req.file.filename}`;
    const media = db.createMedia({
        name: req.body.name || req.file.originalname,
        type: type === 'voice' ? 'voice' : (requestedType || type),
        url, local_path: req.file.path,
        bot_id: req.body.bot_id ? parseInt(req.body.bot_id) : null,
        category: req.body.category || null,
        size_bytes: req.file.size
    });
    res.json(media);
});

// Endpoint pra reconverter mídia existente (caso queira recuperar áudio antigo)
app.post('/api/media/:id/reconvert-voice', requireAuth, (req, res) => {
    const m = db.getMediaById(parseInt(req.params.id));
    if (!m || !m.local_path) return res.status(404).json({ error: 'Mídia não encontrada' });
    if (!fs.existsSync(m.local_path)) return res.status(404).json({ error: 'Arquivo físico não encontrado no servidor' });

    try {
        const baseName = path.basename(m.local_path).replace(/\.[^.]+$/, '');
        const newFilename = `${baseName}-voice-${Date.now()}.ogg`;
        const newPath = path.join(UPLOAD_DIR, newFilename);

        execSync(
            `ffmpeg -i "${m.local_path}" -vn -c:a libopus -b:a 64k -ac 1 -ar 48000 -vbr on -y "${newPath}"`,
            { stdio: 'pipe', timeout: 120000 }
        );

        const newUrl = (APP_URL ? APP_URL.replace(/\/$/, '') : '') + `/uploads/${newFilename}`;
        const newMedia = db.createMedia({
            name: (m.name || 'audio') + ' (voice)',
            type: 'voice',
            url: newUrl,
            local_path: newPath,
            bot_id: m.bot_id,
            category: m.category,
            size_bytes: fs.statSync(newPath).size
        });
        addLog('AUDIO_RECONVERT', `Reconvertido: ${m.name} → voice OGG/Opus`);
        res.json(newMedia);
    } catch(e) {
        res.status(500).json({ error: 'Falha na conversão: ' + e.message });
    }
});
app.put('/api/media/:id', requireAuth, (req, res) => {
    res.json(db.updateMedia(parseInt(req.params.id), req.body));
});
app.delete('/api/media/:id', requireAuth, (req, res) => {
    const m = db.getMediaById(parseInt(req.params.id));
    if (m && m.local_path) { try { fs.unlinkSync(m.local_path); } catch(e) {} }
    db.deleteMedia(parseInt(req.params.id));
    res.json({ success: true });
});

// ============================================================
// API: FUNNELS (atendimento privado)
// ============================================================
app.get('/api/funnels', requireAuth, (req, res) => {
    const botId = req.query.bot_id ? parseInt(req.query.bot_id) : null;
    res.json(db.listFunnels(botId));
});
app.get('/api/funnels/:id', requireAuth, (req, res) => {
    const f = db.getFunnelById(parseInt(req.params.id));
    if (!f) return res.status(404).json({ error: 'Não encontrado' });
    f.steps = db.listFunnelSteps(f.id);
    res.json(f);
});
app.post('/api/funnels', requireAuth, (req, res) => {
    try { res.json(db.createFunnel(req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/funnels/:id', requireAuth, (req, res) => {
    res.json(db.updateFunnel(parseInt(req.params.id), req.body));
});
app.delete('/api/funnels/:id', requireAuth, (req, res) => {
    db.deleteFunnel(parseInt(req.params.id));
    res.json({ success: true });
});
app.post('/api/funnels/:id/steps', requireAuth, (req, res) => {
    try {
        const data = { ...req.body, funnel_id: parseInt(req.params.id) };
        res.json(db.createFunnelStep(data));
    } catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/steps/:id', requireAuth, (req, res) => {
    res.json(db.updateFunnelStep(parseInt(req.params.id), req.body));
});
app.delete('/api/steps/:id', requireAuth, (req, res) => {
    db.deleteFunnelStep(parseInt(req.params.id));
    res.json({ success: true });
});

// ============================================================
// API: CONVERSAS
// ============================================================
app.get('/api/conversations', requireAuth, (req, res) => {
    res.json(db.listConversations({
        bot_id: req.query.bot_id ? parseInt(req.query.bot_id) : null,
        status: req.query.status
    }));
});

// ============================================================
// API: KIRVANO
// ============================================================
app.get('/api/kirvano/events', requireAuth, (req, res) => {
    res.json(db.listKirvanoEvents(parseInt(req.query.limit) || 100));
});

// ============================================================
// API: OUTREACH
// ============================================================
app.get('/api/outreach/pending', requireAuth, (req, res) => {
    res.json(db.listPendingOutreach(parseInt(req.query.limit) || 50));
});

// ============================================================
// API: CHAINS (grupo vivo)
// ============================================================
app.get('/api/chains', requireAuth, (req, res) => {
    res.json(db.listChains(req.query.chat_id ? parseInt(req.query.chat_id) : null));
});
app.get('/api/chains/:id', requireAuth, (req, res) => {
    const c = db.getChainById(parseInt(req.params.id));
    if (!c) return res.status(404).json({ error: 'Não encontrado' });
    c.messages = db.listChainMessages(c.id);
    res.json(c);
});
app.post('/api/chains', requireAuth, (req, res) => {
    try { res.json(db.createChain(req.body)); }
    catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/chains/:id', requireAuth, (req, res) => {
    res.json(db.updateChain(parseInt(req.params.id), req.body));
});
app.delete('/api/chains/:id', requireAuth, (req, res) => {
    db.deleteChain(parseInt(req.params.id));
    res.json({ success: true });
});
app.post('/api/chains/:id/messages', requireAuth, (req, res) => {
    try {
        const data = { ...req.body, chain_id: parseInt(req.params.id) };
        res.json(db.createChainMessage(data));
    } catch(e) { res.status(400).json({ error: e.message }); }
});
app.delete('/api/chain-messages/:id', requireAuth, (req, res) => {
    db.deleteChainMessage(parseInt(req.params.id));
    res.json({ success: true });
});

// ============================================================
// API: IMPORT / EXPORT
// ============================================================

// --- EXPORT ---
app.get('/api/funnels/:id/export', requireAuth, (req, res) => {
    const f = db.getFunnelById(parseInt(req.params.id));
    if (!f) return res.status(404).json({ error: 'Não encontrado' });
    const steps = db.listFunnelSteps(f.id).map(s => ({
        order: s.order_idx,
        message_type: s.type,
        content: s.text || '',
        delay_seconds: s.delay_seconds || 0,
        typing_seconds: s.typing_seconds || 0,
        media_filename: s.media_url ? s.media_url.split('/').pop() : null,
        buttons: s.buttons ? JSON.parse(s.buttons) : null,
        variable_name: s.variable_name || null,
        variable_value: s.variable_value || null,
        next_funnel_id: s.next_funnel_id || null
    }));
    const bot = f.bot_id ? db.getBotById(f.bot_id) : null;
    const payload = {
        type: 'funnel',
        name: f.name,
        trigger: f.trigger_type,
        bot_username: bot?.telegram_username || null,
        description: f.description || '',
        steps
    };
    res.setHeader('Content-Disposition', `attachment; filename="funil-${f.name.replace(/\s+/g,'-')}.json"`);
    res.json(payload);
});

app.get('/api/chains/:id/export', requireAuth, (req, res) => {
    const c = db.getChainById(parseInt(req.params.id));
    if (!c) return res.status(404).json({ error: 'Não encontrado' });
    const msgs = db.listChainMessages(c.id).map(m => {
        const bot = m.bot_id ? db.getBotById(m.bot_id) : null;
        return {
            order: m.order_idx,
            bot_username: bot?.telegram_username || null,
            message_type: m.type,
            content: m.text || '',
            delay_seconds: m.delay_seconds || 60,
            media_filename: m.media_url ? m.media_url.split('/').pop() : null,
            variations: m.variations ? JSON.parse(m.variations) : []
        };
    });
    const chat = c.chat_id ? db.getChatById(c.chat_id) : null;
    const payload = {
        type: 'chain',
        name: c.name,
        description: c.description || '',
        group_chat_id: chat?.chat_id || null,
        steps: msgs
    };
    res.setHeader('Content-Disposition', `attachment; filename="chain-${c.name.replace(/\s+/g,'-')}.json"`);
    res.json(payload);
});

app.get('/api/cycles/:id/export', requireAuth, (req, res) => {
    const c = db.getCycleById(parseInt(req.params.id));
    if (!c) return res.status(404).json({ error: 'Não encontrado' });
    const allMsgs = db.listCycleMessages(c.id);
    // Agrupa por dia
    const byDay = {};
    for (const m of allMsgs) {
        if (!byDay[m.day_num]) byDay[m.day_num] = [];
        const bot = m.bot_id ? db.getBotById(m.bot_id) : null;
        byDay[m.day_num].push({
            time: m.time_hhmm,
            bot_username: bot?.telegram_username || null,
            message_type: m.type,
            content: m.text || '',
            media_filename: m.media_url ? m.media_url.split('/').pop() : null,
            variations: m.variations ? JSON.parse(m.variations) : []
        });
    }
    const chat = c.chat_id ? db.getChatById(c.chat_id) : null;
    const payload = {
        type: 'cycle',
        name: c.name,
        description: c.description || '',
        total_days: c.total_days,
        group_chat_id: chat?.chat_id || null,
        days: Object.keys(byDay).sort((a,b)=>a-b).map(d => ({
            day: parseInt(d),
            messages: byDay[d]
        }))
    };
    res.setHeader('Content-Disposition', `attachment; filename="ciclo-${c.name.replace(/\s+/g,'-')}.json"`);
    res.json(payload);
});

// --- IMPORT ---
function resolveMediaUrl(filename) {
    if (!filename) return null;
    const media = db.listMedia().find(m => m.url && m.url.split('/').pop() === filename);
    return media ? media.url : null;
}
function resolveBotByUsername(username) {
    if (!username) return null;
    const bots = db.listBots();
    return bots.find(b => b.telegram_username === username || b.telegram_username === username.replace('@','')) || null;
}
function resolveChatByTelegramId(chatId) {
    if (!chatId) return null;
    return db.getChatByTelegramId(String(chatId));
}

app.post('/api/funnels/import', requireAuth, (req, res) => {
    try {
        const payload = req.body;
        if (payload.type !== 'funnel') return res.status(400).json({ error: 'Arquivo não é um funil' });
        const bot = resolveBotByUsername(payload.bot_username) || db.listBots()[0];
        if (!bot) return res.status(400).json({ error: 'Nenhum bot cadastrado. Adicione um bot primeiro na seção Bots.' });
        const funnel = db.createFunnel({
            name: payload.name + ' (importado)',
            bot_id: bot.id,
            trigger_type: payload.trigger || 'manual',
            description: payload.description || ''
        });
        for (const s of (payload.steps || [])) {
            db.createFunnelStep({
                funnel_id: funnel.id,
                order_idx: s.order,
                type: s.message_type || 'text',
                text: s.content || '',
                delay_seconds: s.delay_seconds || 0,
                typing_seconds: s.typing_seconds || 0,
                media_url: resolveMediaUrl(s.media_filename),
                buttons: s.buttons ? JSON.stringify(s.buttons) : null,
                variable_name: s.variable_name || null,
                variable_value: s.variable_value || null
            });
        }
        res.json({ success: true, funnel_id: funnel.id, name: funnel.name });
    } catch(e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/chains/import', requireAuth, (req, res) => {
    try {
        const payload = req.body;
        if (payload.type !== 'chain') return res.status(400).json({ error: 'Arquivo não é uma chain' });
        const chat = resolveChatByTelegramId(payload.group_chat_id);
        const chain = db.createChain({
            name: payload.name + ' (importado)',
            chat_id: chat?.id || null,
            description: payload.description || ''
        });
        for (const s of (payload.steps || [])) {
            const bot = resolveBotByUsername(s.bot_username);
            db.createChainMessage({
                chain_id: chain.id,
                bot_id: bot?.id || null,
                order_idx: s.order,
                type: s.message_type || 'text',
                text: s.content || '',
                delay_seconds: s.delay_seconds || 60,
                media_url: resolveMediaUrl(s.media_filename),
                variations: s.variations?.length ? JSON.stringify(s.variations) : null
            });
        }
        res.json({ success: true, chain_id: chain.id, name: chain.name });
    } catch(e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/cycles/import', requireAuth, (req, res) => {
    try {
        const payload = req.body;
        if (payload.type !== 'cycle') return res.status(400).json({ error: 'Arquivo não é um ciclo' });
        const chat = resolveChatByTelegramId(payload.group_chat_id) || db.listChats()[0];
        if (!chat) return res.status(400).json({ error: 'Nenhum grupo/canal cadastrado. Adicione um destino primeiro na seção Chats.' });
        const cycle = db.createCycle({
            name: payload.name + ' (importado)',
            total_days: payload.total_days || 30,
            chat_id: chat.id,
            description: payload.description || ''
        });
        for (const day of (payload.days || [])) {
            for (const m of (day.messages || [])) {
                const bot = resolveBotByUsername(m.bot_username);
                db.createCycleMessage({
                    cycle_id: cycle.id,
                    day_num: day.day,
                    time_hhmm: m.time || '00:00',
                    bot_id: bot?.id || null,
                    type: m.message_type || 'text',
                    text: m.content || '',
                    media_url: resolveMediaUrl(m.media_filename),
                    variations: m.variations?.length ? JSON.stringify(m.variations) : null
                });
            }
        }
        res.json({ success: true, cycle_id: cycle.id, name: cycle.name });
    } catch(e) { res.status(400).json({ error: e.message }); }
});

// ============================================================
// API: BROADCAST
// ============================================================
app.post('/api/broadcast', requireAuth, async (req, res) => {
    const { type = 'text', text, media_url, buttons, bot_id, chat_id, send_private, send_group } = req.body;
    if (type === 'text' && !text) return res.status(400).json({ error: 'Mensagem obrigatória' });
    if (type !== 'text' && !media_url) return res.status(400).json({ error: 'Mídia obrigatória' });

    const replyMarkup = buttons ? buildReplyMarkup(JSON.stringify(buttons)) : undefined;

    async function sendByType(token, chatId, resolvedText) {
        switch(type) {
            case 'photo': return tgSendPhoto(token, chatId, media_url, resolvedText, { reply_markup: replyMarkup });
            case 'video': return tgSendVideo(token, chatId, media_url, resolvedText, { reply_markup: replyMarkup });
            case 'audio': return tgSendAudio(token, chatId, media_url, { caption: resolvedText });
            case 'voice': return tgSendVoice(token, chatId, media_url);
            default:      return tgSendMessage(token, chatId, resolvedText, { reply_markup: replyMarkup });
        }
    }

    // Broadcast privado
    if (send_private && bot_id) {
        const bot = db.getBotById(parseInt(bot_id));
        if (!bot) return res.status(404).json({ error: 'Bot não encontrado' });
        const conversations = db.listConversations({ bot_id: parseInt(bot_id) });
        res.json({ ok: true, total: conversations.length, message: 'Broadcast iniciado em background' });

        let sent = 0, errors = 0;
        (async () => {
            for (const conv of conversations) {
                try {
                    const resolvedText = (text || '').replace(/\{nome\}/g, conv.first_name || 'amor').replace(/\{username\}/g, conv.username || 'amor');
                    await sendByType(bot.token, String(conv.telegram_user_id), resolvedText);
                    sent++;
                    await new Promise(r => setTimeout(r, 200));
                } catch(e) { errors++; }
            }
            addLog('BROADCAST_DONE', `Privado [${type}]: ${sent} enviados, ${errors} erros`);
        })();
        return;
    }

    // Broadcast no grupo
    if (send_group && chat_id && bot_id) {
        const bot = db.getBotById(parseInt(bot_id));
        const chat = db.getChatById(parseInt(chat_id));
        if (!bot || !chat) return res.status(404).json({ error: 'Bot ou grupo não encontrado' });
        try {
            await sendByType(bot.token, String(chat.chat_id), text || '');
            addLog('BROADCAST_GROUP', `${bot.name} enviou broadcast [${type}] em ${chat.name}`);
            return res.json({ ok: true, group: true });
        } catch(e) {
            return res.status(500).json({ error: e.message });
        }
    }

    res.status(400).json({ error: 'Informe o destino' });
});

// ============================================================
// API: DASHBOARD / STATS
// ============================================================
app.get('/api/dashboard', requireAuth, (req, res) => {
    res.json(db.getDashboardStats());
});
app.get('/api/stats/range', requireAuth, (req, res) => {
    res.json(db.getStatsRange(parseInt(req.query.days) || 7));
});
app.get('/api/sent-recent', requireAuth, (req, res) => {
    res.json(db.getRecentSentMessages(parseInt(req.query.limit) || 50));
});
app.get('/api/system-logs', requireAuth, (req, res) => {
    const limit = parseInt(req.query.limit) || 100;
    res.json(db.getDb().prepare('SELECT * FROM system_logs ORDER BY created_at DESC LIMIT ?').all(limit));
});

// ============================================================
// API: SETTINGS (incluindo tema dia/noite)
// ============================================================
app.get('/api/settings', requireAuth, (req, res) => {
    res.json(db.getAllSettings());
});
app.post('/api/settings', requireAuth, (req, res) => {
    const data = req.body;
    for (const k in data) db.setSetting(k, data[k]);
    res.json({ success: true });
});

// ============================================================
// WEBHOOK INFO (mostra URLs/tokens pra config)
// ============================================================
app.get('/api/webhook-info', requireAuth, (req, res) => {
    const base = APP_URL || `http://localhost:${PORT}`;
    res.json({
        kirvano_url: `${base}/webhook/kirvano?token=${KIRVANO_WEBHOOK_TOKEN}`,
        telegram_token: TELEGRAM_WEBHOOK_TOKEN,
        app_url: APP_URL
    });
});

// ============================================================
// STATIC + ROUTES
// ============================================================
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/login', (req, res) => {
    if (req.session.adminId) return res.redirect('/');
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.get('/', (req, res) => {
    if (!req.session.adminId) return res.redirect('/login');
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============================================================
// START
// ============================================================
app.listen(PORT, () => {
    console.log('═══════════════════════════════════════════════════════');
    console.log('  ⚡ HERMES rodando');
    console.log(`  📍 http://localhost:${PORT}`);
    console.log(`  🔐 Admin: http://localhost:${PORT}/login`);
    console.log(`  🤖 Webhook Telegram: /webhook/telegram/:botId?token=${TELEGRAM_WEBHOOK_TOKEN}`);
    console.log(`  💰 Webhook Kirvano: /webhook/kirvano?token=${KIRVANO_WEBHOOK_TOKEN}`);
    console.log('═══════════════════════════════════════════════════════');
});

// Worker inicial
setTimeout(workerTick, 5000);
