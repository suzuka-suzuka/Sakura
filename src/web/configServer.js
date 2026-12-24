import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { pipeline as streamPipeline } from 'stream';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'url';
import si from 'systeminformation';
import Config from '../core/config.js';
import pluginConfigManager from '../core/pluginConfig.js';
import accountConfig from '../core/accountConfig.js';
import { logger } from '../utils/logger.js';
import { bot as botFacade, getBotSummaries } from '../api/client.js';
import { AVAILABLE_TOOL_OPTIONS } from '../../plugins/sakura-plugin/lib/AIUtils/tools/tools.js';
import { modelKey } from '../../plugins/sakura-plugin/lib/AIUtils/aiModels.js';
import { listOpenAITTSVoices } from '../../plugins/sakura-plugin/lib/voice/OpenAITTSClient.js';
import {
    getProviderModelDiscoveryFingerprint,
    listProviderModels,
    refreshProviderModelCatalog,
} from '../../plugins/sakura-plugin/lib/AIUtils/modelCatalog.js';
import {
    importVertexCredential,
    listVertexCredentials,
} from '../../plugins/sakura-plugin/lib/AIUtils/vertexCredentialStore.js';
import { getManagedVertexCredentialPath } from '../../plugins/sakura-plugin/lib/AIUtils/vertexAuth.js';
import { listServerDirectories } from './serverDirectories.js';
import {
    MAX_EDITABLE_FILE_SIZE,
    MAX_UPLOAD_FILE_SIZE,
    createServerEntry,
    deleteServerEntry,
    getServerDownload,
    getServerFileErrorStatus,
    listServerFiles,
    readServerTextFile,
    renameServerEntry,
    writeServerTextFile,
    writeServerUpload,
} from './serverFiles.js';
import { createDirectoryZipStream } from './zipStream.js';
let cachedStaticInfo = null;
let staticInfoTime = 0;
const STATIC_INFO_CACHE_TIME = 60000;
const WEB_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_PERSIST_MIN_INTERVAL_MS = 60 * 1000;
const MAX_REQUEST_BODY_SIZE = 1024 * 1024;
const FILE_DOWNLOAD_TICKET_TTL_MS = 60 * 1000;
const MAX_FILE_DOWNLOAD_TICKETS = 128;

async function getStaticSystemInfo() {
    const now = Date.now();
    if (cachedStaticInfo && (now - staticInfoTime) < STATIC_INFO_CACHE_TIME) {
        return cachedStaticInfo;
    }

    try {
        const [osInfo, cpu, graphics] = await Promise.all([
            si.osInfo(),
            si.cpu(),
            si.graphics(),
        ]);

        cachedStaticInfo = {
            os: {
                distro: osInfo.distro,
                release: osInfo.release,
                platform: osInfo.platform,
            },
            cpu: {
                brand: cpu.brand,
                manufacturer: cpu.manufacturer,
                physicalCores: cpu.physicalCores,
                cores: cpu.cores,
                speed: cpu.speed,
            },
            graphics: {
                controllers: (graphics.controllers || []).map((controller) => ({
                    model: controller.model,
                    vendor: controller.vendor,
                })),
            },
        };
        staticInfoTime = now;
        return cachedStaticInfo;
    } catch (e) {
        logger.error(`[ConfigServer] 获取静态系统信息失败: ${e}`);
        return null;
    }
}

let lastNetworkStats = null;
let lastNetworkTime = 0;

async function getDynamicSystemInfo() {
    try {
        const [currentLoad, mem, fsSize, networkStats, cpuCurrentSpeed, time] = await Promise.all([
            si.currentLoad(),
            si.mem(),
            si.fsSize(),
            si.networkStats('*'),
            si.cpuCurrentSpeed(),
            si.time(),
        ]);

        const now = Date.now();
        let networkStatsWithSpeed = networkStats;

        if (lastNetworkStats && lastNetworkTime > 0) {
            const timeDiff = (now - lastNetworkTime) / 1000;
            if (timeDiff > 0 && timeDiff < 10) {
                networkStatsWithSpeed = networkStats.map(current => {
                    const prev = lastNetworkStats.find(p => p.iface === current.iface);
                    if (prev) {
                        const rxDiff = current.rx_bytes - prev.rx_bytes;
                        const txDiff = current.tx_bytes - prev.tx_bytes;
                        return {
                            ...current,
                            rx_sec: current.rx_sec > 0 ? current.rx_sec : Math.max(0, rxDiff / timeDiff),
                            tx_sec: current.tx_sec > 0 ? current.tx_sec : Math.max(0, txDiff / timeDiff),
                        };
                    }
                    return current;
                });
            }
        }

        lastNetworkStats = networkStats.map(s => ({
            iface: s.iface,
            rx_bytes: s.rx_bytes,
            tx_bytes: s.tx_bytes
        }));
        lastNetworkTime = now;

        const networkSummary = networkStatsWithSpeed.reduce((summary, current) => ({
            rx_sec: summary.rx_sec + (current.rx_sec || 0),
            tx_sec: summary.tx_sec + (current.tx_sec || 0),
        }), { rx_sec: 0, tx_sec: 0 });

        const nodeProcess = {
            pid: process.pid,
            uptime: process.uptime(),
            version: process.version,
        };

        const actualUsedMemory = Number.isFinite(mem.active)
            ? mem.active
            : (Number.isFinite(mem.available) ? Math.max(0, mem.total - mem.available) : mem.used);

        return {
            currentLoad: {
                currentLoad: currentLoad.currentLoad,
            },
            mem: {
                total: mem.total,
                used: mem.used,
                actualUsed: actualUsedMemory,
                swaptotal: mem.swaptotal,
                swapused: mem.swapused,
            },
            fsSize: fsSize.map((current) => ({
                mount: current.mount,
                size: current.size,
                used: current.used,
                available: current.available,
            })),
            networkSummary,
            cpuCurrentSpeed: {
                avg: cpuCurrentSpeed.avg,
            },
            time: {
                uptime: time.uptime,
            },
            nodeProcess,
        };
    } catch (e) {
        logger.error(`[ConfigServer] 获取动态系统信息失败: ${e}`);
        return null;
    }
}

async function getBotInfo() {
    try {
        const onlineAccounts = getBotSummaries();
        const onlineSelfIds = new Set(
            onlineAccounts
                .map((account) => Number(account.self_id))
                .filter((selfId) => Number.isFinite(selfId) && selfId > 0)
        );
        const pluginScopedIds = pluginConfigManager
            .getConfiguredSelfIds('sakura-plugin')
            .filter((selfId) => onlineSelfIds.has(Number(selfId)));
        const configuredAccountIds = accountConfig
            .listConfiguredSelfIds()
            .filter((selfId) => onlineSelfIds.has(Number(selfId)));
        const configuredSelfIds = [...new Set([...pluginScopedIds, ...configuredAccountIds])];
        const accountMap = new Map();

        for (const account of onlineAccounts) {
            const id = Number(account.self_id);
            if (!id) continue; // 过滤 selfId=0 或无效账号
            accountMap.set(id, {
                ...account,
                status: account.status || 'online',
            });
        }

        const accounts = Array.from(accountMap.values());
        if (accounts.length === 0) {
            return null;
        }

        // 仅返回在线账号的配置作用域，离线账号不进入配置页。
        return {
            accounts,
            total: accounts.length,
            online: onlineAccounts.length,
            configuredAccountIds,
            configuredScopeIds: configuredSelfIds,
        };
    } catch (e) {
        logger.error(`[ConfigServer] 获取 Bot 信息失败: ${e}`);
        return null;
    }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const SESSION_STORE_PATH = path.join(__dirname, '../../data/web-sessions.json');

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
};

const wsClients = new Set();
const authSessions = new Map();
const fileDownloadTickets = new Map();
let sessionSaveTimer = null;
let sessionsLoaded = false;
let currentWebPassword = Config.get('web.password') || 'admin';

function cleanupFileDownloadTickets(now = Date.now()) {
    for (const [ticket, record] of fileDownloadTickets.entries()) {
        if (record.expiresAt <= now) fileDownloadTickets.delete(ticket);
    }
}

function createFileDownloadTicket(filePath) {
    cleanupFileDownloadTickets();
    while (fileDownloadTickets.size >= MAX_FILE_DOWNLOAD_TICKETS) {
        fileDownloadTickets.delete(fileDownloadTickets.keys().next().value);
    }

    const ticket = crypto.randomBytes(24).toString('hex');
    const expiresAt = Date.now() + FILE_DOWNLOAD_TICKET_TTL_MS;
    fileDownloadTickets.set(ticket, { path: filePath, expiresAt });
    return { ticket, expiresAt };
}

function consumeFileDownloadTicket(ticket) {
    cleanupFileDownloadTickets();
    const record = fileDownloadTickets.get(ticket);
    if (!record) return null;
    fileDownloadTickets.delete(ticket);
    return record.path;
}


function cleanupExpiredSessions(now = Date.now(), { persist = true } = {}) {
    let changed = false;
    for (const [tokenHash, session] of authSessions.entries()) {
        if ((session?.expiresAt || 0) <= now) {
            authSessions.delete(tokenHash);
            changed = true;
        }
    }
    if (changed && persist) {
        schedulePersistSessions();
    }
}

async function getSystemOverview() {
    const [staticInfo, dynamicInfo, botInfo] = await Promise.all([
        getStaticSystemInfo(),
        getDynamicSystemInfo(),
        getBotInfo(),
    ]);

    return {
        static: staticInfo,
        dynamic: dynamicInfo,
        bot: botInfo,
    };
}

async function getSystemRuntime() {
    const [dynamicInfo, botInfo] = await Promise.all([
        getDynamicSystemInfo(),
        getBotInfo(),
    ]);

    return {
        dynamic: dynamicInfo,
        bot: botInfo,
    };
}

function closeAllWsClients(reason = 'Session reset') {
    for (const client of wsClients) {
        try {
            client.close(1008, reason);
        } catch {
        }
    }
    wsClients.clear();
}

function clearAuthSessions(reason = 'Session reset') {
    authSessions.clear();
    fileDownloadTickets.clear();
    sessionsLoaded = true;
    if (sessionSaveTimer) {
        clearTimeout(sessionSaveTimer);
        sessionSaveTimer = null;
    }
    removeSessionStoreFile();
    closeAllWsClients(reason);
}

function createSessionToken() {
    return `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomBytes(16).toString('hex')}`;
}

function hashSessionToken(token) {
    return crypto
        .createHmac('sha256', String(currentWebPassword || 'admin'))
        .update(String(token))
        .digest('hex');
}

function normalizeSessionRecord(record) {
    if (!record || typeof record !== 'object') return null;
    const tokenHash = String(record.tokenHash || '');
    const expiresAt = Number(record.expiresAt);
    if (!/^[a-f0-9]{64}$/i.test(tokenHash) || !Number.isFinite(expiresAt)) {
        return null;
    }

    return {
        tokenHash,
        session: {
            createdAt: Number.isFinite(Number(record.createdAt)) ? Number(record.createdAt) : Date.now(),
            lastUsedAt: Number.isFinite(Number(record.lastUsedAt)) ? Number(record.lastUsedAt) : Date.now(),
            expiresAt,
            persistedExpiresAt: expiresAt,
        },
    };
}

function loadPersistedSessions() {
    if (sessionsLoaded) return;
    sessionsLoaded = true;

    try {
        if (!fs.existsSync(SESSION_STORE_PATH)) {
            return;
        }

        const raw = JSON.parse(fs.readFileSync(SESSION_STORE_PATH, 'utf8') || '{}');
        const records = Array.isArray(raw?.sessions) ? raw.sessions : (Array.isArray(raw) ? raw : []);
        const now = Date.now();

        for (const record of records) {
            const normalized = normalizeSessionRecord(record);
            if (!normalized || normalized.session.expiresAt <= now) {
                continue;
            }
            authSessions.set(normalized.tokenHash, normalized.session);
        }

        cleanupExpiredSessions(now, { persist: false });
    } catch (error) {
        logger.warn(`[ConfigServer] 加载网页登录状态失败，已忽略旧状态: ${error.message || error}`);
    }
}

function ensureSessionStoreDir() {
    fs.mkdirSync(path.dirname(SESSION_STORE_PATH), { recursive: true });
}

function removeSessionStoreFile() {
    try {
        if (fs.existsSync(SESSION_STORE_PATH)) {
            fs.unlinkSync(SESSION_STORE_PATH);
        }
    } catch (error) {
        logger.warn(`[ConfigServer] 清理网页登录状态失败: ${error.message || error}`);
    }
}

function persistSessionsNow() {
    if (sessionSaveTimer) {
        clearTimeout(sessionSaveTimer);
        sessionSaveTimer = null;
    }

    const now = Date.now();
    const sessions = [];

    for (const [tokenHash, session] of authSessions.entries()) {
        if ((session?.expiresAt || 0) <= now) {
            authSessions.delete(tokenHash);
            continue;
        }

        sessions.push({
            tokenHash,
            createdAt: session.createdAt || now,
            lastUsedAt: session.lastUsedAt || now,
            expiresAt: session.expiresAt,
        });
    }

    try {
        if (sessions.length === 0) {
            removeSessionStoreFile();
            return;
        }

        ensureSessionStoreDir();
        const payload = {
            version: 1,
            updatedAt: now,
            ttlMs: WEB_SESSION_TTL_MS,
            sessions,
        };
        const tempPath = `${SESSION_STORE_PATH}.tmp`;
        fs.writeFileSync(tempPath, JSON.stringify(payload, null, 2), 'utf8');
        fs.renameSync(tempPath, SESSION_STORE_PATH);

        for (const { tokenHash, expiresAt } of sessions) {
            const session = authSessions.get(tokenHash);
            if (session) {
                session.persistedExpiresAt = expiresAt;
            }
        }
    } catch (error) {
        logger.warn(`[ConfigServer] 保存网页登录状态失败: ${error.message || error}`);
    }
}

function schedulePersistSessions() {
    if (sessionSaveTimer) return;
    sessionSaveTimer = setTimeout(() => {
        persistSessionsNow();
    }, 1000);
    sessionSaveTimer.unref?.();
}

function createSession() {
    loadPersistedSessions();
    cleanupExpiredSessions();
    const now = Date.now();
    const token = createSessionToken();
    const expiresAt = now + WEB_SESSION_TTL_MS;
    authSessions.set(hashSessionToken(token), {
        createdAt: now,
        lastUsedAt: now,
        expiresAt,
        persistedExpiresAt: 0,
    });
    persistSessionsNow();
    return { token, expiresAt };
}

function safeCompareText(left, right) {
    const leftBuffer = Buffer.from(String(left ?? ''));
    const rightBuffer = Buffer.from(String(right ?? ''));
    if (leftBuffer.length !== rightBuffer.length) {
        return false;
    }
    return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function verifySessionToken(token, { touch = false } = {}) {
    if (!token) return null;

    loadPersistedSessions();
    cleanupExpiredSessions();
    const tokenHash = hashSessionToken(token);
    const session = authSessions.get(tokenHash);
    if (!session) return null;

    if (touch) {
        const now = Date.now();
        session.lastUsedAt = now;
        session.expiresAt = now + WEB_SESSION_TTL_MS;
        if (session.expiresAt - (session.persistedExpiresAt || 0) >= SESSION_PERSIST_MIN_INTERVAL_MS) {
            schedulePersistSessions();
        }
    }

    return {
        token,
        expiresAt: session.expiresAt,
    };
}

function getBearerToken(req) {
    const auth = req.headers.authorization;
    if (!auth) return null;
    const match = auth.match(/^Bearer\s+(.+)$/i);
    return match ? match[1].trim() : null;
}

function getWsToken(req) {
    try {
        const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        return url.searchParams.get('token');
    } catch {
        return null;
    }
}

function getAllowedOrigin(req) {
    const origin = req?.headers?.origin;
    if (!origin) return null;

    try {
        const originUrl = new URL(origin);
        return originUrl.host === req.headers.host ? origin : null;
    } catch {
        return null;
    }
}

function buildResponseHeaders(req, extraHeaders = {}) {
    const headers = {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...extraHeaders,
    };

    const allowedOrigin = getAllowedOrigin(req);
    if (allowedOrigin) {
        headers['Access-Control-Allow-Origin'] = allowedOrigin;
        headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, DELETE, OPTIONS';
        headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
        headers.Vary = 'Origin';
    }

    return headers;
}


function parseBody(req, maxSize = MAX_REQUEST_BODY_SIZE) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalSize = 0;
        let settled = false;

        const finishResolve = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };

        const finishReject = (error) => {
            if (settled) return;
            settled = true;
            reject(error);
        };

        req.on('data', (chunk) => {
            totalSize += chunk.length;
            if (totalSize > maxSize) {
                finishReject(new Error('Payload too large'));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                const body = Buffer.concat(chunks).toString('utf8');
                finishResolve(body ? JSON.parse(body) : {});
            } catch {
                finishReject(new Error('Invalid JSON'));
            }
        });
        req.on('error', finishReject);
    });
}

function readRequestBuffer(req, maxSize) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let totalSize = 0;
        let tooLarge = false;

        req.on('data', (chunk) => {
            totalSize += chunk.length;
            if (totalSize > maxSize) {
                tooLarge = true;
                chunks.length = 0;
                return;
            }
            if (!tooLarge) chunks.push(chunk);
        });
        req.on('end', () => {
            if (tooLarge) {
                const error = new Error(`上传文件不能超过 ${Math.floor(maxSize / 1024 / 1024)} MB`);
                error.statusCode = 413;
                error.code = 'FILE_TOO_LARGE';
                reject(error);
                return;
            }
            resolve(Buffer.concat(chunks));
        });
        req.on('error', reject);
    });
}

function parseSelfIdParam(url) {
    const raw = url.searchParams.get('selfId');
    if (raw == null || raw === '') return null;
    const selfId = Number(raw);
    return Number.isFinite(selfId) ? selfId : null;
}

function sendJson(res, data, status = 200) {
    res.writeHead(status, buildResponseHeaders(res._sakuraReq, {
        'Content-Type': 'application/json; charset=utf-8',
    }));
    res.end(JSON.stringify(data));
}

function sendServerFileError(res, error, action) {
    sendJson(res, {
        success: false,
        error: `${action}失败：${error.message || error}`,
        code: error?.code || 'FILE_OPERATION_FAILED',
    }, getServerFileErrorStatus(error));
}

function encodeContentDispositionFileName(fileName) {
    const fallback = String(fileName || 'download')
        .replace(/[^\x20-\x7e]/g, '_')
        .replace(/["\\]/g, '_');
    const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (char) => (
        `%${char.charCodeAt(0).toString(16).toUpperCase()}`
    ));
    return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function requireAuth(req, res) {
    const token = getBearerToken(req);
    if (!token) {
        sendJson(res, { success: false, error: '未登录' }, 401);
        return false;
    }
    const session = verifySessionToken(token, { touch: true });
    if (!session) {
        sendJson(res, { success: false, error: 'Token 无效' }, 401);
        return false;
    }
    req.authSession = session;
    return true;
}

function parsePluginPath(pathname) {
    const match = pathname.match(/^\/api\/plugins\/([^/]+)(?:\/([^/]+))?(?:\/([^/]+))?$/);
    if (!match) return null;
    const [, pluginName, second, third] = match;

    if (third === 'config') {

        return { pluginName, moduleName: second, action: 'config' };
    }
    if (second === 'schema') {
        return { pluginName, action: 'schema' };
    }
    if (second === 'config') {
        return { pluginName, action: 'allConfig' };
    }

    return { pluginName, action: second || 'info' };
}

async function handleApi(req, res) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const pathname = url.pathname;


    if (req.method === 'OPTIONS') {
        res.writeHead(204, buildResponseHeaders(req, {
            'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        }));
        res.end();
        return true;
    }


    if (pathname === '/api/bot/groups' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            if (!botFacade) {
                sendJson(res, { success: false, error: 'Bot 未连接' });
                return true;
            }
            const selfId = parseSelfIdParam(url);
            const targetBot = selfId != null ? botFacade.getBot?.(selfId) : botFacade;
            if (!targetBot) {
                sendJson(res, { success: false, error: `Account ${selfId} is offline` });
                return true;
            }

            const result = selfId != null
                ? await targetBot.getGroupList()
                : await botFacade.getGroupList();
            const groups = Array.isArray(result) ? result : [];
            const list = groups.map(g => ({
                group_id: g.group_id,
                group_name: g.group_name || String(g.group_id),
                bots: selfId != null
                    ? [{ self_id: selfId, nickname: targetBot.nickname || String(selfId) }]
                    : (g.bots || []),
            }));
            sendJson(res, { success: true, data: list });
        } catch (e) {
            logger.error(`[ConfigServer] 获取群列表失败: ${e}`);
            sendJson(res, { success: false, error: '获取群列表失败' });
        }
        return true;
    }


    if (pathname === '/api/bot/info' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const botInfo = await getBotInfo();
            if (!botInfo) {
                sendJson(res, { success: false, error: 'Bot 未连接' });
                return true;
            }
            sendJson(res, { success: true, data: botInfo });
        } catch (e) {
            logger.error(`[ConfigServer] 获取 Bot 信息失败: ${e}`);
            sendJson(res, { success: false, error: '获取 Bot 信息失败' });
        }
        return true;
    }

    if (pathname === '/api/system/static' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const staticInfo = await getStaticSystemInfo();
            if (!staticInfo) {
                sendJson(res, { success: false, error: '获取系统信息失败' });
                return true;
            }
            sendJson(res, { success: true, data: staticInfo });
        } catch (e) {
            logger.error(`[ConfigServer] 获取静态系统信息失败: ${e}`);
            sendJson(res, { success: false, error: '获取系统信息失败' });
        }
        return true;
    }


    if (pathname === '/api/system/dynamic' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const dynamicInfo = await getDynamicSystemInfo();
            if (!dynamicInfo) {
                sendJson(res, { success: false, error: '获取系统信息失败' });
                return true;
            }
            sendJson(res, { success: true, data: dynamicInfo });
        } catch (e) {
            logger.error(`[ConfigServer] 获取动态系统信息失败: ${e}`);
            sendJson(res, { success: false, error: '获取系统信息失败' });
        }
        return true;
    }

    if (pathname === '/api/system/runtime' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const runtimeInfo = await getSystemRuntime();
            sendJson(res, {
                success: true,
                data: runtimeInfo,
            });
        } catch (e) {
            logger.error(`[ConfigServer] Failed to get system runtime info: ${e}`);
            sendJson(res, { success: false, error: '获取系统信息失败' });
        }
        return true;
    }


    if (pathname === '/api/system/all' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const overview = await getSystemOverview();
            sendJson(res, {
                success: true,
                data: overview,
            });
        } catch (e) {
            logger.error(`[ConfigServer] 获取系统信息失败: ${e}`);
            sendJson(res, { success: false, error: '获取系统信息失败' });
        }
        return true;
    }


    if (pathname === '/api/login' && req.method === 'POST') {
        const body = await parseBody(req);
        const webConfig = Config.get('web') || {};
        const password = webConfig.password || 'admin';

        if (safeCompareText(body.password, password)) {
            const session = createSession();
            sendJson(res, {
                success: true,
                token: session.token,
                expiresAt: session.expiresAt,
                ttlMs: WEB_SESSION_TTL_MS,
            });
        } else {
            sendJson(res, { success: false, error: '密码错误' });
        }
        return true;
    }




    if (pathname === '/api/schema' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        sendJson(res, { success: true, data: Config.getSchema() });
        return true;
    }

    // ===== 分账号基本配置 =====

    if (pathname === '/api/account-schema' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        sendJson(res, { success: true, data: accountConfig.getSchema() });
        return true;
    }

    if (pathname === '/api/account-config' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        const selfId = parseSelfIdParam(url);
        sendJson(res, { success: true, data: accountConfig.getRuntimeConfig(selfId) });
        return true;
    }

    if (pathname === '/api/system/directories' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const result = listServerDirectories(url.searchParams.get('path'), PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendJson(res, {
                success: false,
                error: `无法读取服务器文件夹：${error.message || error}`,
            }, 400);
        }
        return true;
    }

    if (pathname === '/api/files' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const result = listServerFiles(url.searchParams.get('path'), PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '读取文件夹');
        }
        return true;
    }

    if (pathname === '/api/files/content' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const result = readServerTextFile(url.searchParams.get('path'), PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '读取文件');
        }
        return true;
    }

    if (pathname === '/api/files/content' && req.method === 'PUT') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req, MAX_EDITABLE_FILE_SIZE * 3);
            const result = writeServerTextFile(
                body.path,
                body.content,
                body.expectedMtimeMs,
                PROJECT_ROOT,
                { force: body.force === true },
            );
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '保存文件');
        }
        return true;
    }

    if (pathname === '/api/files/download-ticket' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req);
            const download = getServerDownload(body.path, PROJECT_ROOT);
            const ticket = createFileDownloadTicket(download.path);
            sendJson(res, {
                success: true,
                data: { ...ticket, name: download.name },
            });
        } catch (error) {
            sendServerFileError(res, error, '准备下载');
        }
        return true;
    }

    if (pathname === '/api/files/download' && req.method === 'GET') {
        try {
            const ticket = url.searchParams.get('ticket');
            let requestedPath;
            if (ticket) {
                requestedPath = consumeFileDownloadTicket(ticket);
                if (!requestedPath) {
                    sendJson(res, { success: false, error: '下载链接已失效，请重新下载' }, 410);
                    return true;
                }
            } else {
                if (!requireAuth(req, res)) return true;
                requestedPath = url.searchParams.get('path');
            }

            const download = getServerDownload(requestedPath, PROJECT_ROOT);
            if (download.type === 'directory') {
                let skipped = 0;
                const zipStream = createDirectoryZipStream(download.path, download.rootName, {
                    onSkip: (name, error) => {
                        skipped += 1;
                        logger.warn(`[ConfigServer] 打包时跳过 ${name}: ${error.message}`);
                    },
                });
                res.writeHead(200, buildResponseHeaders(req, {
                    'Content-Type': download.contentType,
                    'Content-Disposition': encodeContentDispositionFileName(download.name),
                }));
                streamPipeline(zipStream, res, (error) => {
                    if (error && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
                        logger.warn(`[ConfigServer] 打包下载中断: ${error.message}`);
                    } else if (!error && skipped > 0) {
                        logger.warn(`[ConfigServer] ${download.name} 打包完成，跳过了 ${skipped} 个无法读取的项目`);
                    }
                });
                return true;
            }

            const stream = fs.createReadStream(download.path);
            stream.on('error', (error) => {
                logger.warn(`[ConfigServer] 下载文件流中断: ${error.message}`);
                res.destroy(error);
            });
            res.writeHead(200, buildResponseHeaders(req, {
                'Content-Type': download.contentType,
                'Content-Length': download.size,
                'Content-Disposition': encodeContentDispositionFileName(download.name),
            }));
            stream.pipe(res);
        } catch (error) {
            sendServerFileError(res, error, '下载文件');
        }
        return true;
    }

    if (pathname === '/api/files/entry' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req);
            const result = createServerEntry(body.directory, body.name, body.type, PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '新建项目');
        }
        return true;
    }

    if (pathname === '/api/files/rename' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req);
            const result = renameServerEntry(body.path, body.name, PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '重命名');
        }
        return true;
    }

    if (pathname === '/api/files' && req.method === 'DELETE') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req);
            const result = deleteServerEntry(body.path, PROJECT_ROOT);
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '删除');
        }
        return true;
    }

    if (pathname === '/api/files/upload' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        try {
            const buffer = await readRequestBuffer(req, MAX_UPLOAD_FILE_SIZE);
            const result = writeServerUpload(
                url.searchParams.get('directory'),
                url.searchParams.get('name'),
                buffer,
                url.searchParams.get('overwrite') === 'true',
                PROJECT_ROOT,
            );
            sendJson(res, { success: true, data: result });
        } catch (error) {
            sendServerFileError(res, error, '上传文件');
        }
        return true;
    }

    if (pathname === '/api/account-config' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        const selfId = parseSelfIdParam(url);
        const body = await parseBody(req);
        const result = accountConfig.setRuntimeConfig(selfId, body.data || body);
        if (result.success) {
            sendJson(res, { success: true, message: '保存成功' });
        } else {
            sendJson(res, { success: false, error: '配置验证失败', errors: result.errors });
        }
        return true;
    }


    if (pathname === '/api/config' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        sendJson(res, {
            success: true,
            data: Config.get(),
            errors: Config.getValidationErrors(),
        });
        return true;
    }


    if (pathname === '/api/config' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        const body = await parseBody(req);
        const result = Config.update(body.data || body);
        if (result.success) {
            sendJson(res, { success: true, message: '保存成功' });
        } else {
            sendJson(res, {
                success: false,
                error: '配置验证失败',
                errors: result.errors,
            });
        }
        return true;
    }





    if (pathname === '/api/ai/vertex-credentials' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        sendJson(res, { success: true, data: listVertexCredentials() });
        return true;
    }

    if (pathname === '/api/ai/vertex-credentials' && req.method === 'POST') {
        if (!requireAuth(req, res)) return true;
        try {
            const body = await parseBody(req);
            const metadata = await importVertexCredential(body.credential ?? body);
            sendJson(res, { success: true, data: metadata });
        } catch (error) {
            logger.warn(`[ConfigServer] Vertex 服务账号导入失败: ${error.message}`);
            sendJson(res, { success: false, error: error.message }, 422);
        }
        return true;
    }

    if (pathname === '/api/ai/voices' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        const selfId = parseSelfIdParam(url);
        const name = url.searchParams.get('model')?.trim();
        if (!name) {
            sendJson(res, { success: false, error: '请先选择语音模型。' }, 400);
            return true;
        }
        const models = pluginConfigManager.getConfig('sakura-plugin', 'Models', { selfId });
        const model = models?.models?.find(item => item.type === 'tts' && modelKey(item) === name);
        const providers = pluginConfigManager.getConfig('sakura-plugin', 'Providers', { selfId });
        const provider = providers?.providers?.find(item => item.name === model?.provider && item.protocol === 'openai');
        if (!provider) {
            sendJson(res, { success: false, error: '请先保存语音模型和对应的 OpenAI 兼容供应商。' }, 404);
            return true;
        }
        try {
            const voices = await listOpenAITTSVoices(provider);
            sendJson(res, { success: true, data: { voices } });
        } catch (error) {
            sendJson(res, { success: false, error: error.message }, 502);
        }
        return true;
    }

    if (pathname === '/api/ai/models' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const selfId = parseSelfIdParam(url);
            const providerId = url.searchParams.get('providerId')?.trim();
            if (!providerId) {
                sendJson(res, { success: false, error: '缺少 providerId' }, 400);
                return true;
            }

            const providersConfig = pluginConfigManager.getConfig(
                'sakura-plugin',
                'Providers',
                { selfId }
            );
            const provider = providersConfig?.providers?.find(
                (item) => item.name === providerId
            );
            if (!provider) {
                sendJson(res, { success: false, error: `未找到供应商：${providerId}` }, 404);
                return true;
            }

            const result = await listProviderModels(provider, {
                scopeKey: selfId == null ? 'default' : String(selfId),
                force: url.searchParams.get('refresh') === '1',
            });
            sendJson(res, { success: true, data: result });
        } catch (error) {
            logger.warn(`[ConfigServer] 拉取 AI 模型列表失败: ${error.message}`);
            sendJson(res, { success: false, error: error.message }, 502);
        }
        return true;
    }

    if (pathname === '/api/dynamic-options' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const selfId = parseSelfIdParam(url);
            const dynamicConfig = pluginConfigManager.getDynamicOptionsConfig('sakura-plugin');

            if (!dynamicConfig) {
                sendJson(res, { success: true, data: { config: {}, options: {} } });
                return true;
            }

            const options = {};
            const details = {};


            for (const [uiType, config] of Object.entries(dynamicConfig)) {
                const values = [];
                const valueDetails = {};

                for (const source of config.sources || []) {
                    const moduleConfig = pluginConfigManager.getConfig('sakura-plugin', source.module, { selfId });
                    if (!moduleConfig) continue;

                    const arr = source.path.split('.').reduce((obj, key) => obj?.[key], moduleConfig);
                    if (!Array.isArray(arr)) continue;

                    for (const item of arr) {
                        // valueKey 可以是字段数组：取第一个非空字段（例如模型的 别名 → 模型名）
                        const value = Array.isArray(source.valueKey)
                            ? source.valueKey.map((key) => String(item?.[key] ?? '').trim()).find(Boolean)
                            : source.valueKey ? item?.[source.valueKey] : item;
                        if (value && !values.includes(value)) {
                            values.push(value);
                        }
                        if (value && Array.isArray(source.detailKeys)) {
                            const selectedDetails = {};
                            for (const key of source.detailKeys) {
                                const detailValue = item?.[key];
                                if (
                                    detailValue == null
                                    || ['string', 'number', 'boolean'].includes(typeof detailValue)
                                ) {
                                    selectedDetails[key] = detailValue;
                                }
                            }
                            valueDetails[value] = {
                                ...(valueDetails[value] || {}),
                                ...selectedDetails,
                            };
                        }
                    }
                }

                options[uiType] = values;
                details[uiType] = valueDetails;
            }

            sendJson(res, {
                success: true,
                data: {
                    config: dynamicConfig,
                    options,
                    details,
                },
            });
        } catch (e) {
            logger.error(`[ConfigServer] 获取动态选项失败: ${e}`);
            sendJson(res, { success: false, error: '获取动态选项失败' });
        }
        return true;
    }


    if (pathname === '/api/command-names' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            const schemaPath = path.join(__dirname, '../../plugins/sakura-plugin/configSchema.js');
            const schemaUrl = `file:///${schemaPath.replace(/\\/g, '/')}?t=${Date.now()}`;
            const schemaMod = await import(schemaUrl);
            const autoCommands = Object.values(schemaMod.commandNames || {});
            const manualCommands = schemaMod.manualCommandNames || [];
            const allCommands = [...new Set([...autoCommands, ...manualCommands])];
            sendJson(res, { success: true, data: allCommands });
        } catch (e) {
            logger.error(`[ConfigServer] 获取指令映射失败: ${e}`);
            sendJson(res, { success: false, error: '获取指令映射失败' });
        }
        return true;
    }

    if (pathname === '/api/available-tools' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        try {
            sendJson(res, { success: true, data: AVAILABLE_TOOL_OPTIONS || [] });
        } catch (e) {
            logger.error(`[ConfigServer] 获取可用工具列表失败: ${e}`);
            sendJson(res, { success: false, error: '获取可用工具列表失败' });
        }
        return true;
    }




    if (pathname === '/api/plugins' && req.method === 'GET') {
        if (!requireAuth(req, res)) return true;
        sendJson(res, { success: true, data: pluginConfigManager.getRegisteredPlugins() });
        return true;
    }


    if (pathname.startsWith('/api/plugins/')) {
        if (!requireAuth(req, res)) return true;

        const parsed = parsePluginPath(pathname);
        if (!parsed) {
            sendJson(res, { success: false, error: '无效的路径' }, 400);
            return true;
        }

        const { pluginName, moduleName, action } = parsed;
        const selfId = parseSelfIdParam(url);


        if (action === 'schema' && req.method === 'GET') {
            const metadata = pluginConfigManager.getAllSchemaMetadata(pluginName);
            if (!metadata) {
                sendJson(res, { success: false, error: `插件 ${pluginName} 未注册` }, 404);
            } else {
                sendJson(res, { success: true, data: metadata });
            }
            return true;
        }


        if (action === 'allConfig' && req.method === 'GET') {
            const configs = pluginConfigManager.getAll(pluginName, { selfId });
            if (!configs) {
                sendJson(res, { success: false, error: `插件 ${pluginName} 未注册` }, 404);
            } else {
                sendJson(res, { success: true, data: configs });
            }
            return true;
        }


        if (action === 'config' && moduleName && req.method === 'GET') {
            const config = pluginConfigManager.getConfig(pluginName, moduleName, { selfId });
            if (config === null) {
                sendJson(res, { success: false, error: `模块 ${moduleName} 不存在` }, 404);
            } else {
                sendJson(res, { success: true, data: config });
            }
            return true;
        }


        if (action === 'config' && moduleName && req.method === 'POST') {
            const body = await parseBody(req);
            const isProvidersConfig = pluginName === 'sakura-plugin' && moduleName === 'Providers';
            const proposedConfig = body.data ?? body;
            if (isProvidersConfig) {
                const missingReferences = (proposedConfig?.providers || []).flatMap((provider, providerIndex) =>
                    provider?.protocol === 'gemini' && provider?.vertex === true
                        ? (provider.serviceAccounts || [])
                            .map((reference, referenceIndex) => ({
                                reference,
                                path: ['providers', providerIndex, 'serviceAccounts', referenceIndex],
                            }))
                            .filter((item) => item.reference && !getManagedVertexCredentialPath(item.reference))
                        : []
                );
                if (missingReferences.length > 0) {
                    sendJson(res, {
                        success: false,
                        error: 'Vertex 服务账号配置无效',
                        errors: missingReferences.map((item) => ({
                            path: item.path,
                            message: item.reference
                                ? `未找到服务账号：${item.reference}`
                                : '请选择已验证的服务账号',
                        })),
                    }, 422);
                    return true;
                }
            }
            const previousProviders = isProvidersConfig
                ? pluginConfigManager.getConfig(pluginName, moduleName, { selfId })?.providers || []
                : [];
            const previousDiscoveryFingerprint = isProvidersConfig
                ? getProviderModelDiscoveryFingerprint(previousProviders)
                : null;
            const result = pluginConfigManager.setConfig(pluginName, moduleName, proposedConfig, { selfId });
            if (result.success) {
                if (isProvidersConfig) {
                    const providersConfig = pluginConfigManager.getConfig(pluginName, moduleName, { selfId });
                    const providers = providersConfig?.providers || [];
                    const nextDiscoveryFingerprint = getProviderModelDiscoveryFingerprint(providers);
                    if (nextDiscoveryFingerprint !== previousDiscoveryFingerprint) {
                        const scopeKey = selfId == null ? 'default' : String(selfId);
                        void refreshProviderModelCatalog(providers, { scopeKey }).then((refreshResults) => {
                            refreshResults.forEach((refreshResult, index) => {
                                if (refreshResult.status === 'rejected') {
                                    logger.warn(
                                        `[ConfigServer] 供应商 ${providers[index]?.name || index + 1} 自动刷新模型失败: ${refreshResult.reason?.message || refreshResult.reason}`
                                    );
                                }
                            });
                        });
                    }
                }

                sendJson(res, {
                    success: true,
                    message: result.removedFields?.length > 0
                        ? `保存成功，已移除 ${result.removedFields.length} 个废弃字段`
                        : '保存成功',
                    ...(result.removedFields?.length > 0 && { removedFields: result.removedFields }),
                });
            } else {
                sendJson(res, {
                    success: false,
                    error: '配置验证失败',
                    errors: result.errors,
                });
            }
            return true;
        }
    }

    return false;
}



function broadcastPluginConfigChanged(pluginName, moduleName, selfId = null) {
    const config = pluginConfigManager.getConfig(pluginName, moduleName, { selfId });
    broadcastWsMessage({
        type: 'plugin_config_changed',
        pluginName,
        moduleName,
        data: config,
        selfId,
        timestamp: Date.now(),
    });
}

function broadcastWsMessage(payload) {
    const message = typeof payload === 'string' ? payload : JSON.stringify(payload);

    for (const client of wsClients) {
        try {
            if (client.readyState !== 1) {
                continue;
            }
            if (!verifySessionToken(client.sessionToken)) {
                client.close(1008, 'Session expired');
                wsClients.delete(client);
                continue;
            }
            client.send(message);
        } catch {
            wsClients.delete(client);
        }
    }
}


function serveStatic(req, res) {
    const url = new URL(req.url, `http://${req.headers.host}`);
    let pathname = url.pathname;


    let filePath = path.join(PUBLIC_DIR, pathname);

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not Found');
        return;
    }

    const ext = path.extname(filePath);
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    const content = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(content);
}



export function startConfigServer() {
    const port = Config.get('web.port') || 3457;
    const server = http.createServer(async (req, res) => {
        try {
            res._sakuraReq = req;

            if (req.url.startsWith('/api/')) {
                const handled = await handleApi(req, res);
                if (handled) return;
            }

            serveStatic(req, res);
        } catch (e) {
            logger.error(`[ConfigServer] 请求处理失败: ${e}`);
            sendJson(res, { success: false, error: '服务器内部错误' }, 500);
        }
    });


    const wss = new WebSocketServer({ server });

    wss.on('connection', (ws, req) => {
        const token = getWsToken(req);
        const session = verifySessionToken(token, { touch: true });
        if (!session) {
            ws.close(1008, 'Unauthorized');
            return;
        }

        ws.sessionToken = token;
        ws.authSession = session;
        wsClients.add(ws);
        logger.debug('[ConfigServer] WebSocket 客户端已连接');

        ws.on('close', () => {
            wsClients.delete(ws);
        });

        ws.on('error', (err) => {
            logger.error(`[ConfigServer] WebSocket 错误: ${err}`);
            wsClients.delete(ws);
        });
    });


    Config.onChange((newConfig) => {
        const nextPassword = newConfig?.web?.password || 'admin';
        if (nextPassword !== currentWebPassword) {
            currentWebPassword = nextPassword;
            clearAuthSessions('Password updated');
        }

        broadcastWsMessage({
            type: 'config_changed',
            data: newConfig,
            timestamp: Date.now(),
        });
    });

    const plugins = pluginConfigManager.getRegisteredPlugins();
    for (const pluginName of Object.keys(plugins)) {
        pluginConfigManager.onChange(pluginName, (moduleName, newConfig, meta = {}) => {
            broadcastWsMessage({
                type: 'plugin_config_changed',
                pluginName,
                moduleName,
                data: newConfig,
                selfId: meta.selfId ?? null,
                timestamp: Date.now(),
            });
        });
    }

    server.listen(port, '0.0.0.0', () => {
        logger.info(`[ConfigServer] 配置面板已启动:`);
        logger.info(`  ➜ 本地: http://localhost:${port}`);


        try {
            const nets = os.networkInterfaces();
            for (const name of Object.keys(nets || {})) {
                for (const net of nets[name] || []) {
                    if (net.family === 'IPv4' && !net.internal) {
                        logger.info(`  ➜ 局域网: http://${net.address}:${port}`);
                    }
                }
            }
        } catch (e) {
            logger.warn(`[ConfigServer] 无法获取网卡地址，跳过局域网地址展示: ${e.message || e}`);
        }


        try {
            const req = http.get('http://api.ipify.org', (resp) => {
                let data = '';
                resp.on('data', (chunk) => { data += chunk; });
                resp.on('error', () => {
                    // Ignore public IP probe failures in restricted environments.
                });
                resp.on('end', () => {
                    const ip = data.trim();
                    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
                        logger.info(`  ➜ 公网: http://${ip}:${port}`);
                    }
                });
            });

            req.on('error', () => {
                // Ignore public IP probe failures in restricted environments.
            });


            req.setTimeout(2000, () => {
                req.destroy();
            });
        } catch (e) {
            // Ignore public IP probe failures in restricted environments.
        }
    });

    return server;
}
