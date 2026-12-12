/**
 * dsh-tokenrs —— tokenrs 用量统计（多 API key，只统计勾选模型）+ 每日免费额度自动领取（多账号）
 *
 * 关键事实（已实测 tokenrs.cc.cd 后端）：
 *   - /api/v1/usage/* 系列可以直接用 API key 当 Bearer 调用（不需要账号密码），
 *     所以用量按 key 统计、多 key 汇总。
 *   - /api/v1/rewards/drops 与 claim 只认账号 JWT（API key 会 401），
 *     所以领取必须用账号密码登录，支持多账号逐个领取。
 *
 * Host 侧职责：
 *   - 多 API key：拉每个 key 的 summary/daily，汇总今日、累计、近 14 天；
 *   - 多账号：登录、refresh_token 续期、每日额度检查与自动领取、领取记录；
 *   - 暴露设置页 API /dsh-tokenrs/api/* 和 agent 工具 tokenrs_usage。
 *
 * 数据目录：~/.dsh/plugins/.data/dsh-tokenrs/{config.json,state.json}
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAdapter, PROVIDER as TOKENRS_PROVIDER } from './provider.js';
import { cardModel, renderText, renderImage, disposeRenderer } from './lib/card.js';
import { createBot, loadTransport } from './lib/onebot.js';

const DEFAULT_BASE = 'https://tokenrs.cc.cd';
const DATA_DIR = path.join(os.homedir(), '.dsh', 'plugins', '.data', 'dsh-tokenrs');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const newId = () => Math.random().toString(36).slice(2, 10);

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, value) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
  } catch { /* 忽略 */ }
}
function errMsg(r) {
  return String(
    r?.json?.error?.message
    || r?.json?.message
    || (typeof r?.text === 'string' ? r.text.slice(0, 200) : '')
    || `HTTP ${r?.status}`,
  );
}
function jwtExp(token) {
  try {
    const part = String(token).split('.')[1] || '';
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const exp = JSON.parse(json)?.exp;
    return Number(exp) > 0 ? Number(exp) * 1000 : 0;
  } catch { return 0; }
}
const iso = (ms) => {
  const n = Number(ms);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null;
};
// 2026-12-07T16:00:00Z → 12-08 00:00（报错/提示里别再出现原始 ISO）
const fmtLocalDT = (value) => {
  const t = Date.parse(String(value || ''));
  if (!Number.isFinite(t)) return String(value || '未知');
  try {
    return new Date(t).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).replace(/\//g, '-');
  } catch { return String(value || '未知'); }
};
// 9.2e7 → 9200 万；QQ 纯文本里用，和卡片的口径一致
const fmtTokQq = (n) => {
  const v = Number(n) || 0;
  if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
  if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万';
  return String(Math.round(v));
};

const utcDate = () => new Date().toISOString().slice(0, 10);
const pad2 = (n) => String(n).padStart(2, '0');
/** 宿主机时区的本地日期（YYYY-MM-DD）。 */
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
/** 把 tokenrs 的小时级 timeseries 按「宿主机时区自然日」聚合成天。 */
function localDaysFromHourly(points) {
  const map = new Map();
  for (const p of Array.isArray(points) ? points : []) {
    const d = new Date(p?.datetime);
    if (Number.isNaN(d.getTime())) continue;
    const key = localDate(d);
    const cur = map.get(key) || { date: key, calls: 0, totalTokens: 0, cost: 0 };
    cur.calls += Number(p.calls) || 0;
    cur.totalTokens += Number(p.total_tokens) || 0;
    cur.cost += Number(p.cost) || 0;
    map.set(key, cur);
  }
  // tokenrs 的 timeseries 会把「今天剩下的整点」也补成 0，跨到本机明天的空桶要丢掉
  const cutoff = localDate();
  return [...map.values()]
    .filter((d) => d.date <= cutoff)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}
const maskKey = (key) => {
  const s = String(key || '');
  if (s.length <= 12) return s ? s.slice(0, 4) + '…' : '';
  return s.slice(0, 7) + '…' + s.slice(-4);
};

/** 命令名只保留安全字符（字母数字下划线连字符，允许中文），和 surfcore 插件保持一致的规则 */
function normalizeCmd(value, fallback) {
  const text = String(value ?? '').trim().replace(/^\/+/, '');
  if (!text) return fallback;
  if (!/^[\w\u4e00-\u9fa5-]{1,32}$/u.test(text)) return fallback;
  return text;
}

// 领取时刻：'HH:MM'；空字符串表示「不限时」
function normalizeClaimAt(v) {
  const t = String(v == null ? '' : v).trim();
  if (!t) return '';
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (!m) return '';
  const h = Number(m[1]);
  const mi = Number(m[2]);
  const se = Number(m[3] || 0);
  if (h > 23 || mi > 59 || se > 59) return '';
  return String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0');
}

function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const cfg = {
    baseUrl: String(src.baseUrl || DEFAULT_BASE).replace(/\/+$/, ''),
    autoClaim: src.autoClaim !== false,
    checkEveryMin: Math.min(60, Math.max(1, Number(src.checkEveryMin) || 5)),
    apiKeys: Array.isArray(src.apiKeys) ? src.apiKeys : [],
    accounts: Array.isArray(src.accounts) ? src.accounts : [],
    // null = 全部显示；数组 = 只显示勾选的模型 id
    models: Array.isArray(src.models) ? src.models.map((m) => String(m || '')).filter(Boolean) : null,
    // 卡片悬浮框样式（毛玻璃）
    background: String(src.background || '').trim(),
    theme: ['dark', 'light'].includes(src.theme) ? src.theme : 'light',
    cardOpacity: Number.isFinite(Number(src.cardOpacity)) ? Math.min(1, Math.max(0, Number(src.cardOpacity))) : 0.2,
    cardBlur: Number.isFinite(Number(src.cardBlur)) ? Math.min(24, Math.max(0, Math.round(Number(src.cardBlur)))) : 6,
    accentColor: String(src.accentColor || '').trim(),
    qq: {
      enabled: src?.qq?.enabled === true,
      cmdUsage: normalizeCmd(src?.qq?.cmdUsage, 'tokenrs'),
      cmdClaim: normalizeCmd(src?.qq?.cmdClaim, 'tokenrsclaim'),
    },
  };
  cfg.apiKeys = cfg.apiKeys
    .map((k) => ({ id: String(k?.id || newId()), label: String(k?.label || ''), key: String(k?.key || '').trim() }))
    .filter((k) => k.key);
  cfg.accounts = cfg.accounts
    .map((a) => ({
      id: String(a?.id || newId()),
      label: String(a?.label || ''),
      username: String(a?.username || '').trim(),
      password: String(a?.password || ''),
      // 自定义领取时刻（HH:MM，空 = 不限时，跟随全局检查节奏自动领取）
      claimAt: normalizeClaimAt(a?.claimAt),
    }))
    .filter((a) => a.username && a.password);
  return cfg;
}

const isDropClaimable = (d) => !!d && d.claimable === true
  && (d.daily_remaining === null || d.daily_remaining === undefined || d.daily_remaining > 0)
  && (!Array.isArray(d.gates) || d.gates.every((g) => g?.passed !== false));

function normalizeDrop(d) {
  return {
    id: d?.id ?? null,
    title: String(d?.title || ''),
    claimed: d?.claimed === true,
    claimable: d?.claimable === true,
    dailyLimit: d?.daily_limit ?? null,
    claimedToday: d?.claimed_today ?? 0,
    dailyRemaining: d?.daily_remaining ?? null,
    claimPeriod: String(d?.claim_period || ''),
    nextResetAt: d?.next_reset_at || null,
    stockOk: d?.stock_ok !== false,
    gates: Array.isArray(d?.gates)
      ? d.gates.map((g) => ({ title: String(g?.title || ''), kind: String(g?.kind || ''), passed: g?.passed === true }))
      : [],
    rewards: Array.isArray(d?.rewards)
      ? d.rewards.map((x) => ({
        kind: String(x?.kind || ''), title: String(x?.title || ''),
        tokens: Number(x?.tokens) || 0, validDays: Number(x?.valid_days) || 0,
        models: Array.isArray(x?.models) ? x.models.map((m) => String(m?.name || '')) : [],
      }))
      : [],
  };
}

function todaysPoint(points) {
  const key = localDate();
  const p = Array.isArray(points) ? points.find((x) => x?.date === key) : null;
  return {
    date: key,
    calls: Number(p?.calls) || 0,
    totalTokens: Number(p?.total_tokens) || 0,
    promptTokens: Number(p?.prompt_tokens) || 0,
    completionTokens: Number(p?.completion_tokens) || 0,
    cost: Number(p?.cost) || 0,
  };
}

export const inject = ['tools', 'webServer', 'llm'];

export function apply(ctx, config = {}) {
  const log = (...a) => { try { console.log('[tokenrs]', ...a); } catch { /* 忽略 */ } };
  const logErr = (...a) => { try { console.error('[tokenrs]', ...a); } catch { /* 忽略 */ } };

  // ── 配置与状态 ───────────────────────────────────────────────────
  const boot = { ...(readJson(CONFIG_FILE, {}) || {}), ...(config && typeof config === 'object' ? config : {}) };
  let cfg = normalizeConfig(boot);
  if (!fs.existsSync(CONFIG_FILE)) writeJson(CONFIG_FILE, cfg);
  const saveConfig = () => writeJson(CONFIG_FILE, cfg);

  const loadedState = readJson(STATE_FILE, {}) || {};
  let state = { accounts: {}, ...(loadedState && typeof loadedState === 'object' ? loadedState : {}) };
  if (!state.accounts || typeof state.accounts !== 'object') state.accounts = {};
  const saveState = () => writeJson(STATE_FILE, state);

  // 用量只统计设置页勾选的模型；cfg.models === null 表示全部模型都统计
  const selectedModels = () => (Array.isArray(cfg.models) ? new Set(cfg.models.map((m) => String(m || ''))) : null);
  // /usage/timeseries?model=xxx 实测会被忽略，必须加 group_by=model 再按点过滤
  const filterModelPoints = (points) => {
    const set = selectedModels();
    const list = Array.isArray(points) ? points : [];
    return set ? list.filter((p) => set.has(String(p?.model || ''))) : list;
  };
  // 每日免费额度只覆盖 deepseek-v4.1-flash；同批发下来的 agnes 15 天卡不算「今日剩余」
  const DAILY_QUOTA_MODEL = 'deepseek-v4.1-flash';
  const isDailyQuotaCard = (card) => {
    if (!card) return false;
    const models = Array.isArray(card.models) ? card.models : [];
    if (models.some((m) => String(m?.name || m || '') === DAILY_QUOTA_MODEL)) return true;
    return String(card.title || '') === DAILY_QUOTA_MODEL;
  };

  // ── QQ 内查询（复用 surfcore 插件的 OneBot 连接）────────────────
  let dbgRef = () => {};
  // 进程级单例：插件重载（HMR / set_bundle）时只换消息处理器，绝不新建第二条 WS，
  // 否则旧实例的连接会泄漏，同一条命令被多个连接各回一遍。
  const BOT_KEY = Symbol.for('dsh-tokenrs.qq.bot');
  const GEN_KEY = Symbol.for('dsh-tokenrs.qq.gen');
  let bot = globalThis[BOT_KEY];
  if (!bot) {
    bot = createBot({ onMessage: handleQqMessage, log, logErr, onEvent: (ev) => dbgRef(ev) });
    globalThis[BOT_KEY] = bot;
  } else {
    bot.setHandler(handleQqMessage);
    if (bot.status.enabled && !bot.status.connected) {
      try { bot.start(); } catch { /* 忽略 */ }
    }
  }
  const myGen = Number(globalThis[GEN_KEY] || 0) + 1;
  globalThis[GEN_KEY] = myGen;
  ctx.effect(() => () => {
    // 只有没有被更新实例接管时才真正断开
    if (Number(globalThis[GEN_KEY] || 0) === myGen) {
      try { bot.stop(); } catch { /* 忽略 */ }
      try { if (globalThis[BOT_KEY] === bot) delete globalThis[BOT_KEY]; } catch { /* 忽略 */ }
    }
  });

  const QQ_DEBUG = path.join(DATA_DIR, 'qq-debug.log');
  function dbg(entry) {
    try {
      fs.appendFileSync(QQ_DEBUG, JSON.stringify({ t: new Date().toISOString(), ...entry }) + '\n');
    } catch { /* 忽略 */ }
  }
  dbgRef = dbg;
  function sendOnce(key) {
    const map = (globalThis[Symbol.for('dsh-tokenrs.qq.sent')] ||= new Map());
    const now = Date.now();
    const prev = map.get(key) || 0;
    map.set(key, now);
    for (const [k, v] of map) if (now - v > 60000) map.delete(k);
    return now - prev > 30000; // 30 秒内同一 chat 的同一条回复只发一次
  }

  function qqSnapshot() {
    const t = loadTransport();
    return {
      enabled: cfg.qq.enabled,
      connected: Boolean(t) && bot.status.connected,
      available: Boolean(t),
      transportFrom: t ? (t.source || 'surfcore') : '',
      ownerQQ: String(bot.status.ownerQQ || (t && t.ownerQQ) || ''),
      cmdUsage: cfg.qq.cmdUsage,
      cmdClaim: cfg.qq.cmdClaim,
      wsUrl: bot.status.wsUrl || (t && t.wsUrl) || '',
      lastError: bot.status.lastError,
      lastMessageAt: bot.status.lastMessageAt || 0,
      frames: bot.status.frames || 0,
      samples: bot.status.samples || [],
      selfId: bot.status.selfId || '',
      sockets: bot.status.sockets || 0,
      socketSeq: bot.status.socketSeq || 0,
      sent: bot.status.sent,
      received: bot.status.received,
    };
  }

  function refreshQq() {
    try {
      if (!cfg.qq.enabled) { bot.stop(); return; }
      bot.stop();
      bot.start();
    } catch (error) {
      logErr('QQ 通道启动失败', String(error?.message || error));
    }
  }

  async function handleQqMessage(kind, id, text, userId) {
    if (!cfg.qq.enabled) return;
    const transport = loadTransport();
    const owner = String(cfg.qq.ownerQQ || (transport && transport.ownerQQ) || '').trim();
    // 只响应主人（surfcore 里配的 ownerQQ），群里别人发同名命令不处理
    if (owner && String(userId) !== owner) return;
    const m = /^\/([^\s]+)(?:\s+(\S+))?$/.exec(String(text || '').trim());
    if (!m) return;
    const cmd = m[1].toLowerCase();
    const arg = String(m[2] || '').toLowerCase();
    dbg({ type: 'recv', kind, id, userId, cmd, text: String(text || '').slice(0, 120) });
    const dedupeKey = `${kind}|${id}|${cmd}|${arg}`;
    const seen = (globalThis[Symbol.for('dsh-tokenrs.qq.seen')] ||= new Map());
    const now = Date.now();
    if (now - (seen.get(dedupeKey) || 0) < 6000) {
      log('QQ 去重：忽略 6 秒内的重复命令', dedupeKey);
      return;
    }
    seen.set(dedupeKey, now);

    if (cmd === cfg.qq.cmdUsage.toLowerCase()) {
      // 回复风格与 SurfCore 的 /use 一致：不先发「正在统计」，直接出图
      // arg === 'refresh' 时跳过 45 秒用量缓存，强制打一次 tokenrs
      const force = arg === 'refresh';
      const snap = await fullSnapshot({ force }).catch(() => null);
      const model = cardModel(snap);
      if (!model) { await bot.sendText(kind, id, '读取 tokenrs 数据失败：请到设置页看看插件是否正常。').catch(() => {}); return; }
      const b64 = await renderImage(model).catch(() => null);
      if (b64) {
        const sendKey = `${kind}|${id}|tokenrs-image`;
        if (!sendOnce(sendKey) && arg !== 'refresh') {
          dbg({ type: 'skip-dup-image', kind, id });
          log('QQ 去重：30 秒内已发过同一条用量图，跳过');
          return;
        }
        // 与 SurfCore /use 一致的说明文字；放在图片消息里一起发出
        const caption = `tokenrs 用量 ${localDate()}`;
        dbg({ type: 'send-image', kind, id, bytes: Math.round(b64.length * 0.75), caption });
        await bot.sendImage(kind, id, b64, caption)
          .catch((e) => bot.sendText(kind, id, '出图失败：' + String(e?.message || e)).catch(() => {}));
      }
      else await bot.sendText(kind, id, renderText(model)).catch(() => {});
      return;
    }

    if (cmd === cfg.qq.cmdClaim.toLowerCase()) {
      if (!cfg.accounts.length) { await bot.sendText(kind, id, '还没有配置 tokenrs 账号，无法领取。').catch(() => {}); return; }
      const results = await claimAll().catch(() => []);
      const lines = ['━━ tokenrs 每日额度 ━━━', ''];
      for (const r of results) lines.push(`${r.ok ? '✓' : '·'} ${r.account || r.accountId || '账号'}：${r.ok ? '领取成功' : (r.reason || r.code || '未领取')}`);
      await bot.sendText(kind, id, lines.join('\n')).catch(() => {});
      return;
    }
  }

  const accountState = (id) => {
    if (!state.accounts[id]) state.accounts[id] = { tokens: {}, claims: [], lastError: '', lastCheckAt: 0 };
    const s = state.accounts[id];
    if (!Array.isArray(s.claims)) s.claims = [];
    return s;
  };

  // ── HTTP ─────────────────────────────────────────────────────────
  async function http(method, p, { body, token } = {}) {
    const url = cfg.baseUrl + p;
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { status: res.status, json, text };
  }

  // ── 账号登录与续期（领取用）──────────────────────────────────────
  function setTokens(id, t) {
    if (!t?.access_token) return;
    const s = accountState(id);
    s.tokens = {
      access: t.access_token,
      refresh: t.refresh_token || s.tokens?.refresh || '',
      exp: jwtExp(t.access_token) || Date.now() + 840000,
    };
    s.lastError = '';
    saveState();
  }

  async function loginAccount(acc) {
    const r = await http('POST', '/api/v1/auth/login', { body: { username: acc.username, password: acc.password } });
    if (r.status >= 400 || !r.json?.access_token) throw new Error(`登录失败：${errMsg(r)}`);
    setTokens(acc.id, r.json);
    return accountState(acc.id).tokens.access;
  }

  const refreshing = new Map();
  async function accountToken(acc, force = false) {
    const s = accountState(acc.id);
    const t = s.tokens || {};
    if (!force && t.access && Number(t.exp) - 60000 > Date.now()) return t.access;
    if (refreshing.has(acc.id)) return refreshing.get(acc.id);
    const job = (async () => {
      if (t.refresh) {
        try {
          const r = await http('POST', '/api/v1/auth/refresh', { body: { refresh_token: t.refresh } });
          if (r.status < 400 && r.json?.access_token) {
            setTokens(acc.id, r.json);
            return accountState(acc.id).tokens.access;
          }
        } catch { /* 落到重新登录 */ }
      }
      return loginAccount(acc);
    })().finally(() => { refreshing.delete(acc.id); });
    refreshing.set(acc.id, job);
    return job;
  }

  async function accountApi(acc, p, { method = 'GET', body } = {}) {
    let token = await accountToken(acc);
    let r = await http(method, p, { body, token });
    if (r.status === 401) {
      token = await accountToken(acc, true);
      r = await http(method, p, { body, token });
    }
    if (r.status >= 400) {
      const e = new Error(`${p} → HTTP ${r.status}：${errMsg(r)}`);
      e.status = r.status;
      e.body = r.json;
      throw e;
    }
    return r.json;
  }

  // ── key → 账号名称 映射（用量图/卡片里显示账号名，不显示 key）──────
  // 用每个已登录账号的 /api/v1/keys，把 key 的 prefix+suffix 对上账号名。
  const ownerCache = new Map(); // accountId -> { at, owners: Map<sig, name> }
  const keySig = (key) => `${String(key).slice(0, 9)}|${String(key).slice(-4)}`;
  async function accountKeyOwners(acc) {
    const hit = ownerCache.get(acc.id);
    if (hit && Date.now() - hit.at < 10 * 60000) return hit.owners;
    const owners = new Map();
    try {
      const r = await accountApi(acc, '/api/v1/keys');
      for (const k of (Array.isArray(r?.keys) ? r.keys : [])) {
        if (!k?.key_prefix || !k?.key_suffix) continue;
        owners.set(`${k.key_prefix}|${k.key_suffix}`, String(acc.username || acc.label || acc.id));
      }
    } catch { /* 取不到就退回用 label */ }
    ownerCache.set(acc.id, { at: Date.now(), owners });
    return owners;
  }
  async function resolveKeyOwners() {
    const all = new Map();
    const pairs = await Promise.all(cfg.accounts.map(async (a) => [a.id, await accountKeyOwners(a)]));
    for (const [id, m] of pairs) for (const [sig, name] of m) if (!all.has(sig)) all.set(sig, name);
    return all;
  }

  // ── 用量统计（多 API key）────────────────────────────────────────
  async function fetchKeyUsage(k) {
    const [summaryR, seriesR] = await Promise.all([
      http('GET', '/api/v1/usage/summary', { token: k.key }),
      // group_by=model 才会按模型拆点；只传 model= 参数实测会被后端忽略
      http('GET', '/api/v1/usage/timeseries?granularity=hour&group_by=model', { token: k.key }),
    ]);
    const bad = [summaryR, seriesR].find((r) => r.status >= 400);
    if (bad) throw new Error(errMsg(bad));
    const summary = summaryR.json?.total || summaryR.json?.consumed || null;
    const modelSet = selectedModels();
    const allowed = (name) => !modelSet || modelSet.has(String(name || ''));
    // 累计也按模型过滤：summary.by_model 有分模型明细，不能用 total 的全量
    const byModel = Array.isArray(summary?.by_model) ? summary.by_model.filter((m) => allowed(m?.model)) : [];
    const fromRows = (rows) => ({
      calls: rows.reduce((s, m) => s + (Number(m.calls) || 0), 0),
      totalTokens: rows.reduce((s, m) => s + (Number(m.total_tokens) || 0), 0),
      promptTokens: rows.reduce((s, m) => s + (Number(m.prompt_tokens) || 0), 0),
      completionTokens: rows.reduce((s, m) => s + (Number(m.completion_tokens) || 0), 0),
      cost: rows.reduce((s, m) => s + (Number(m.cost) || 0), 0),
      activeDays: Number(summary?.active_days) || 0,
      peakTokens: Number(summary?.peak_tokens) || 0,
    });
    const total = modelSet
      ? (byModel.length ? fromRows(byModel) : null)
      : (summary ? {
        calls: Number(summary.calls) || 0,
        totalTokens: Number(summary.total_tokens) || 0,
        promptTokens: Number(summary.prompt_tokens) || 0,
        completionTokens: Number(summary.completion_tokens) || 0,
        cost: Number(summary.cost) || 0,
        activeDays: Number(summary.active_days) || 0,
        peakTokens: Number(summary.peak_tokens) || 0,
      } : null);
    // 以宿主机时区自然日为准（tokenrs 原始数据是 UTC 小时点）
    const days = localDaysFromHourly(filterModelPoints(seriesR.json?.points));
    const todayKey = localDate();
    const todayRow = days.find((d) => d.date === todayKey) || { date: todayKey, calls: 0, totalTokens: 0, cost: 0 };
    return {
      id: k.id,
      label: k.label,
      masked: maskKey(k.key),
      total,
      today: todayRow,
      last14: days.slice(-14),
      ok: true,
    };
  }

  let usageCache = { at: 0, data: null };
  const USAGE_TTL = 45000;
  async function getUsage(force = false) {
    if (!force && usageCache.data && Date.now() - usageCache.at < USAGE_TTL) return usageCache.data;
    // 手填的 key + 每个账号自动创建的 provider key（按前缀/后缀去重，避免同一把 key 算两次）
    const keys = cfg.apiKeys.slice();
    const seen = new Set(keys.map((k) => keySig(k.key)));
    for (const acc of cfg.accounts) {
      const stored = state.accounts?.[acc.id]?.apiKey;
      if (!stored?.key) continue;
      const sig = keySig(stored.key);
      if (seen.has(sig)) continue;
      seen.add(sig);
      keys.push({ id: 'acc-' + acc.id, label: acc.username || acc.label || acc.id, key: stored.key });
    }
    const [owners, rows] = await Promise.all([
      resolveKeyOwners().catch(() => new Map()),
      Promise.all(keys.map(async (k) => {
        try { return await fetchKeyUsage(k); } catch (e) {
          return { id: k.id, label: k.label, masked: maskKey(k.key), ok: false, error: String(e?.message || e), total: null, today: todaysPoint([]), last14: [] };
        }
      })),
    ]);
    for (let i = 0; i < rows.length; i += 1) rows[i].account = owners.get(keySig(keys[i].key)) || null;
    // tokenrs 的 /usage 是「账号级」的：同一账号下的不同 key 返回同一份用量。
    // 所以按账号去重，只保留第一行（手填 key 在前，优先），否则会把同一份用量重复累加。
    const dedupAccount = new Set();
    const deduped = [];
    for (const r of rows) {
      if (r.account) {
        if (dedupAccount.has(r.account)) continue;
        dedupAccount.add(r.account);
      }
      deduped.push(r);
    }
    rows.length = 0;
    rows.push(...deduped);
    const good = rows.filter((r) => r.ok);
    const sum = (fn) => good.reduce((s, r) => s + (Number(fn(r)) || 0), 0);
    const byDate = new Map();
    for (const r of good) {
      for (const p of r.last14) {
        const cur = byDate.get(p.date) || { date: p.date, calls: 0, totalTokens: 0, cost: 0 };
        cur.calls += p.calls || 0;
        cur.totalTokens += p.totalTokens || 0;
        cur.cost += p.cost || 0;
        byDate.set(p.date, cur);
      }
    }
    const series = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-14);
    // 按账号名聚合（同一账号多个 key 会合并；取不到账号名时退回 key 的 label）
    const accMap = new Map();
    for (const r of good) {
      const name = r.account || r.label || r.masked;
      const cur = accMap.get(name) || { name, keys: 0, todayTokens: 0, todayCalls: 0, totalTokens: 0, calls: 0, cost: 0, activeDays: 0 };
      cur.keys += 1;
      cur.todayTokens += Number(r.today?.totalTokens) || 0;
      cur.todayCalls += Number(r.today?.calls) || 0;
      cur.totalTokens += Number(r.total?.totalTokens) || 0;
      cur.calls += Number(r.total?.calls) || 0;
      cur.cost += Number(r.total?.cost) || 0;
      cur.activeDays = Math.max(cur.activeDays, Number(r.total?.activeDays) || 0);
      accMap.set(name, cur);
    }
    const byAccount = [...accMap.values()].sort((a, b) => b.totalTokens - a.totalTokens);
    const data = {
      updatedAt: Date.now(),
      keys: rows,
      byAccount,
      totals: {
        calls: sum((r) => r.total?.calls),
        totalTokens: sum((r) => r.total?.totalTokens),
        cost: sum((r) => r.total?.cost),
        activeDays: Math.max(0, ...good.map((r) => Number(r.total?.activeDays) || 0)),
        todayTokens: sum((r) => r.today?.totalTokens),
        todayCalls: sum((r) => r.today?.calls),
      },
      last7: series.slice(-7),
      last14: series,
    };
    usageCache = { at: Date.now(), data };
    return data;
  }

  // ── 领取（多账号）───────────────────────────────────────────────
  const dropsCache = new Map(); // accountId -> {at, drops}
  const cardsCache = new Map(); // accountId -> {at, cards}
  const DROPS_TTL = 30000;
  const ME_TTL = 20000;

  async function getDrops(acc, force = false) {
    const hit = dropsCache.get(acc.id);
    if (!force && hit && Date.now() - hit.at < DROPS_TTL) return hit.drops;
    const res = await accountApi(acc, '/api/v1/rewards/drops');
    const drops = (Array.isArray(res?.data) ? res.data : []).map(normalizeDrop);
    dropsCache.set(acc.id, { at: Date.now(), drops });
    return drops;
  }

  // 额度卡的真实余额只能从 /rewards/cards 拿：drops 里的 tokens 是「发放量」，
  // 不是「剩余量」（卡可能已过期/已消耗一部分）。取最近一次领取发出的那批 active 卡，
  // 把它们的 tokens_remaining 加起来，才是「今日剩余」的准确值。
  async function getCards(acc, force = false) {
    const hit = cardsCache.get(acc.id);
    if (!force && hit && Date.now() - hit.at < DROPS_TTL) return hit.cards;
    try {
      const res = await accountApi(acc, '/api/v1/rewards/cards?page_size=100');
      const cards = Array.isArray(res?.data) ? res.data : [];
      cardsCache.set(acc.id, { at: Date.now(), cards });
      return cards;
    } catch {
      return null; // 拿不到就退回旧的「额度 - 今日用量」估算
    }
  }

  function activeCardRemaining(cards) {
    if (!Array.isArray(cards)) return null;
    const active = cards.filter((c) => c && isDailyQuotaCard(c) && c.status === 'active' && (Number(c.tokens_remaining) || 0) > 0);
    if (!active.length) return 0;
    // 只算最近一次领取的那批卡（valid_from 相同），避免把 15 天有效的 agnes 卡重复累加
    const latestFrom = active.reduce((m, c) => (!m || String(c.valid_from || '') > m ? String(c.valid_from || '') : m), '');
    return active
      .filter((c) => String(c.valid_from || '') === latestFrom)
      .reduce((s, c) => s + (Number(c.tokens_remaining) || 0), 0);
  }

  const claimsOf = (acc) => accountState(acc.id).claims;
  const lastClaimOf = (acc) => {
    const list = claimsOf(acc);
    return list.length ? list[list.length - 1] : null;
  };

  function recordClaim(acc, drop, result) {
    const s = accountState(acc.id);
    s.claims.push({
      ts: Date.now(),
      time: new Date().toISOString(),
      date: localDate(),
      dropId: drop?.id ?? null,
      title: drop?.title || '',
      ok: result.ok === true,
      code: result.code || '',
      reason: result.reason || '',
      response: result.response ?? null,
    });
    if (s.claims.length > 120) s.claims = s.claims.slice(-120);
    saveState();
  }

  const claiming = new Map();
  async function claimAccount(acc) {
    if (claiming.has(acc.id)) return claiming.get(acc.id);
    const job = (async () => {
      let drops;
      try { drops = await getDrops(acc, true); } catch (e) {
        return { accountId: acc.id, account: acc.username, ok: false, code: 'network', reason: String(e?.message || e) };
      }
      const cand = drops.find(isDropClaimable);
      if (!cand) {
        const d = drops[0] || null;
        const reason = d?.claimedToday && d?.dailyLimit
          ? `今天已经领过了（${d.claimedToday}/${d.dailyLimit}），下次重置 ${fmtLocalDT(d.nextResetAt)}`
          : (d && d.gates?.length ? `领取条件未满足：${d.gates.filter((g) => !g.passed).map((g) => g.title || g.kind).join('、')}` : '当前没有可领取的额度');
        return { accountId: acc.id, account: acc.username, ok: false, code: 'not_claimable', reason, drops };
      }
      try {
        let token = await accountToken(acc);
        let r = await http('POST', `/api/v1/rewards/drops/${cand.id}/claim`, { body: {}, token });
        if (r.status === 401) {
          token = await accountToken(acc, true);
          r = await http('POST', `/api/v1/rewards/drops/${cand.id}/claim`, { body: {}, token });
        }
        if (r.status >= 400) {
          const result = { accountId: acc.id, account: acc.username, ok: false, code: String(r.json?.error?.code || `http_${r.status}`), reason: errMsg(r), drop: cand };
          recordClaim(acc, cand, result);
          dropsCache.delete(acc.id);
          return result;
        }
        const result = { accountId: acc.id, account: acc.username, ok: true, code: 'claimed', reason: '', drop: cand, response: r.json };
        recordClaim(acc, cand, result);
        // 之前因为「没额度」被 402 打上冷却的号，领到额度后必须立刻解除，
        // 否则 providerCandidates 仍会跳过它 → 明明有额度却没号可用。
        const st = accountState(acc.id);
        if (st.providerIssueAt) { st.providerIssueAt = 0; st.lastError = ''; saveState(); }
        cardsCache.delete(acc.id); // 额度变了，缓存的余额作废，下次按真实余额排序
        dropsCache.delete(acc.id);
        log('领取成功', acc.username, JSON.stringify(r.json).slice(0, 200));
        return result;
      } catch (e) {
        const result = { accountId: acc.id, account: acc.username, ok: false, code: 'exception', reason: String(e?.message || e), drop: cand };
        recordClaim(acc, cand, result);
        return result;
      }
    })().finally(() => { claiming.delete(acc.id); });
    claiming.set(acc.id, job);
    return job;
  }

  async function claimAll(filterAccountId) {
    const list = filterAccountId
      ? cfg.accounts.filter((a) => a.id === filterAccountId)
      : cfg.accounts;
    const results = [];
    for (const acc of list) results.push(await claimAccount(acc)); // 串行，避免 tokenrs 风控
    return results;
  }

  // 卡片/预览会连续取快照，/auth/me 没必要每次真打；余额和用户名 20 秒内不会变
  const meCache = new Map();
  async function accountMe(acc, force = false) {
    const hit = meCache.get(acc.id);
    if (!force && hit && Date.now() - hit.at < ME_TTL) return hit.data;
    const data = await accountApi(acc, '/api/v1/auth/me');
    meCache.set(acc.id, { at: Date.now(), data });
    return data;
  }

  async function accountSnapshot(acc, force = false) {
    const s = accountState(acc.id);
    const keyInfo = s.apiKey?.key
      ? { ready: true, masked: s.apiKey.masked || maskKey(s.apiKey.key), id: s.apiKey.id }
      : { ready: false, masked: '', id: null };
    try {
      const [me, drops, cards] = await Promise.all([
        accountMe(acc, force),
        getDrops(acc, force),
        getCards(acc, force),
      ]);
      const drop = drops[0] || null;
      // 每日免费额度只算 DeepSeek-V4.1-flash 对应的卡，不混入 agnes 等其它模型的卡
      const quotaTokens = drop
        ? (drop.rewards || []).filter((r) => r.kind === 'quota_card' && isDailyQuotaCard(r)).reduce((sum, r) => sum + (Number(r.tokens) || 0), 0)
        : 0;
      // 真实可用额度：最近一批 active 卡的 tokens_remaining 之和（比「额度 - 今日用量」准）
      const cardRemaining = activeCardRemaining(cards);
      s.lastError = '';
      return {
        id: acc.id,
        label: acc.label,
        username: String(me?.user?.username || acc.username),
        email: String(me?.user?.email || ''),
        balance: Number(me?.balance) || 0,
        ok: true,
        drop,
        drops,
        claimedToday: drop?.claimedToday ?? 0,
        dailyLimit: drop?.dailyLimit ?? null,
        claimable: !!(drop && isDropClaimable(drop)),
        nextResetAt: drop?.nextResetAt || null,
        quotaTokens,
        cardRemaining,
        todayTokens: 0,
        remainingTokens: null,
        gatesPending: drop ? drop.gates.filter((g) => !g.passed).map((g) => g.title || g.kind) : [],
        lastClaim: lastClaimOf(acc),
        lastCheckAt: iso(s.lastCheckAt),
        lastError: '',
        claimAt: acc.claimAt || '',
        claimWindow: claimWindowInfo(acc),
        apiKey: keyInfo,
      };
    } catch (e) {
      s.lastError = String(e?.message || e);
      saveState();
      return {
        id: acc.id, label: acc.label, username: acc.username, email: '', balance: 0, ok: false,
        error: s.lastError, claimable: false, claimedToday: 0, dailyLimit: null,
        nextResetAt: null, gatesPending: [], lastClaim: lastClaimOf(acc),
        lastCheckAt: iso(s.lastCheckAt), lastError: s.lastError,
        claimAt: acc.claimAt || '', claimWindow: claimWindowInfo(acc),
      };
    }
  }

  async function fullSnapshot(opts = {}) {
    const [usage, accounts] = await Promise.all([
      getUsage(Boolean(opts && opts.force)).catch((e) => ({ ok: false, error: String(e?.message || e), keys: [], totals: null, last7: [], last14: [], updatedAt: Date.now() })),
      Promise.all(cfg.accounts.map((a) => accountSnapshot(a, Boolean(opts && opts.force)))),
    ]);
    // 每日免费额度是「额度 - 今日已用」；今日用量在 usage.byAccount 里按账号名聚合
    const todayByName = new Map(
      (Array.isArray(usage?.byAccount) ? usage.byAccount : []).map((x) => [String(x.name || ''), Number(x.todayTokens) || 0]),
    );
    for (const a of accounts) {
      const today = todayByName.get(String(a.username || a.label || '')) || 0;
      a.todayTokens = today;
      // 优先用 tokenrs /rewards/cards 的真实剩余；拿不到再退回「额度 - 今日用量」估算
      a.remainingTokens = a.cardRemaining != null
        ? Math.max(0, Number(a.cardRemaining))
        : (a.quotaTokens ? Math.max(0, a.quotaTokens - today) : null);
    }
    const quotaTotal = accounts.reduce((s, a) => s + (Number(a.quotaTokens) || 0), 0);
    const remainingTotal = accounts.reduce((s, a) => s + (a.remainingTokens == null ? 0 : Number(a.remainingTokens)), 0);
    const resets = accounts
      .map((a) => Date.parse(a.nextResetAt || ''))
      .filter((n) => Number.isFinite(n) && n > Date.now());
    return {
      ok: true,
      usage,
      accounts,
      balance: accounts.reduce((s, a) => s + (Number(a.balance) || 0), 0),
      quota: { tokens: quotaTotal, remainingTokens: remainingTotal, claimed: accounts.filter((a) => (a.claimedToday || 0) > 0).length },
      claimableAccountIds: accounts.filter((a) => a.claimable).map((a) => a.id),
      nextResetAt: resets.length ? iso(Math.min(...resets)) : null,
      auto: {
        enabled: cfg.autoClaim !== false,
        checkEveryMin: cfg.checkEveryMin,
      },
      server: { now: Date.now(), baseUrl: cfg.baseUrl, keyCount: cfg.apiKeys.length, accountCount: cfg.accounts.length },
      style: {
        background: cfg.background || '',
        theme: cfg.theme || 'light',
        opacity: Number(cfg.cardOpacity ?? 0.2),
        blur: Number(cfg.cardBlur ?? 6),
        accent: cfg.accentColor || '',
      },
      config: {
        apiKeys: cfg.apiKeys.map((k) => ({ id: k.id, label: k.label, masked: maskKey(k.key) })),
        accounts: cfg.accounts.map((a) => ({ id: a.id, label: a.label, username: a.username, claimAt: a.claimAt || '' })),
        autoClaim: cfg.autoClaim !== false,
        checkEveryMin: cfg.checkEveryMin,
        models: cfg.models,
        provider: { route: TOKENRS_PROVIDER, registered: !!providerAdapter },
      },
    };
  }

  // ── 模型提供商：把 tokenrs 注册成 DSH 的 llm provider ─────────────
  // 每个账号自动持有/创建一个 API key（名字 dsh-plugin-<username>），
  // 请求时按「今日用量少的账号优先」挑 key；401/402/429/额度错误自动换下一个账号。
  const keyCache = new Map(); // accountId → { id, name, key, masked, at }
  let catalogCache = { at: 0, data: [] };

  async function ensureAccountKey(acc, force = false) {
    const cached = keyCache.get(acc.id);
    if (!force && cached && cached.key && Date.now() - cached.at < 600000) return cached;
    const s = accountState(acc.id);
    if (!force && s.apiKey?.key) {
      const entry = { ...s.apiKey, at: Date.now() };
      keyCache.set(acc.id, entry);
      return entry;
    }
    const token = await accountToken(acc);
    const keyName = 'dsh-plugin-' + (acc.username || acc.id);
    const list = await http('GET', '/api/v1/keys', { token });
    if (list.status >= 400) throw new Error(`读取 API key 失败：${errMsg(list)}`);
    let found = (list.json?.keys || []).find(
      (k) => k?.is_active !== false && (k.name === keyName || k.id === s.apiKey?.id),
    );
    if (found && !found.key) {
      // 列表接口不回明文 key；若状态里缓存的正是这把 key 则复用，否则新建一把。
      if (s.apiKey?.key && s.apiKey.id === found.id) found = { ...found, key: s.apiKey.key };
    }
    if (!found?.key) {
      const created = await http('POST', '/api/v1/keys', { token, body: { name: keyName } });
      if (created.status >= 400 || !created.json?.key?.key) throw new Error(`创建 API key 失败：${errMsg(created)}`);
      found = created.json.key;
      log('已为账号创建 API key', acc.username, found.id);
    }
    const entry = {
      id: found.id,
      name: found.name,
      key: found.key,
      masked: found.masked || found.key_masked || maskKey(found.key),
      at: Date.now(),
    };
    s.apiKey = { id: entry.id, name: entry.name, key: entry.key, masked: entry.masked };
    saveState();
    keyCache.set(acc.id, entry);
    return entry;
  }

  async function providerCandidates() {
    const out = [];
    for (const acc of cfg.accounts) {
      const s = accountState(acc.id);
      if (s.providerIssueAt && Date.now() - Number(s.providerIssueAt) < 10 * 60_000) continue;
      let entry;
      try {
        entry = await ensureAccountKey(acc);
      } catch (e) {
        s.providerIssueAt = Date.now();
        s.lastError = String(e?.message || e).slice(0, 200);
        continue;
      }
      // 真实剩余额度：从 /rewards/cards 拿活跃卡的 tokens_remaining。
      // 拿不到就记 null（未知），不因为接口抖动误杀账号。
      let remainingTokens = null;
      try {
        remainingTokens = activeCardRemaining(await getCards(acc));
      } catch { /* 额度查不到交给排序降级处理 */ }
      let todayTokens = 0;
      try {
        const r = await http('GET', '/api/v1/usage/timeseries?granularity=hour&group_by=model', { token: entry.key });
        const days = localDaysFromHourly(filterModelPoints(r.json?.points));
        todayTokens = days.find((d) => d.date === localDate())?.totalTokens || 0;
      } catch { /* 用量查不到不阻塞换号 */ }
      out.push({ accountId: acc.id, username: acc.username, key: entry.key, todayTokens, remainingTokens });
    }
    // 优先级：确认有额度(2) > 未知(1) > 确认无额度(0)。
    // 「今日用量为 0」往往意味着「今天还没领额度」，正是 402 的根源，不能当好事排第一。
    // 同档位内：有额度的按剩余额度降序，让最充裕的号先上。
    const rank = (c) => (c.remainingTokens === null ? 1 : (c.remainingTokens > 0 ? 2 : 0));
    out.sort((a, b) => {
      if (rank(a) !== rank(b)) return rank(b) - rank(a);
      if (rank(a) === 2 && a.remainingTokens !== b.remainingTokens) return b.remainingTokens - a.remainingTokens;
      return a.todayTokens - b.todayTokens;
    });
    return out;
  }

  const providerStore = {
    baseUrl: () => cfg.baseUrl,
    enabledModelIds: () => cfg.models,
    async catalog() {
      if (Date.now() - catalogCache.at < 300000 && catalogCache.data.length) return catalogCache.data;
      const acc = cfg.accounts[0];
      if (!acc) return catalogCache.data;
      const token = await accountToken(acc);
      const r = await http('GET', '/api/v1/catalog/models', { token });
      if (r.status < 400 && Array.isArray(r.json?.data)) catalogCache = { at: Date.now(), data: r.json.data };
      return catalogCache.data;
    },
    adapterCandidates: providerCandidates,
    markAccountIssue(id, message) {
      const s = accountState(id);
      s.providerIssueAt = Date.now();
      s.lastError = String(message || '').slice(0, 200);
      saveState();
    },
  };

  let providerAdapter = null;
  try {
    providerAdapter = createAdapter(providerStore, { warn: (...a) => logErr(...a) });
    if (typeof ctx.llm?.registerAdapter === 'function') {
      const dispose = ctx.llm.registerAdapter([TOKENRS_PROVIDER], providerAdapter);
      ctx.effect(() => () => { try { dispose?.(); } catch { /* 忽略 */ } });
      log('模型提供商已注册：' + TOKENRS_PROVIDER);
    } else {
      logErr('ctx.llm.registerAdapter 不可用，模型列表不会出现 tokenrs');
    }
  } catch (e) {
    logErr('注册模型提供商失败：' + String(e?.message || e));
  }

  // 启动后为已有账号准备 provider key（用于模型列表 + 用量归属），失败不影响其它功能
  if (cfg.accounts.length) {
    setTimeout(() => {
      for (const acc of cfg.accounts) {
        ensureAccountKey(acc).then(() => { usageCache = { at: 0, data: null }; }).catch((e) => {
          logErr('为账号准备 API key 失败', acc.username, String(e?.message || e));
        });
      }
    }, 2500);
  }

  // ── 供其它插件在进程内复用（例如 surfcore-usage 的取值）──────────
  try {
    globalThis[Symbol.for('dsh-tokenrs.bridge')] = {
      snapshot: (opts = {}) => fullSnapshot(opts || {}),
      claimAll: (accountId) => claimAll(accountId),
      usage: (force = false) => getUsage(force),
    };
  } catch { /* 忽略 */ }
  ctx.effect(() => () => { try { delete globalThis[Symbol.for('dsh-tokenrs.bridge')]; } catch { /* 忽略 */ } });

  // ── 定时检查 ────────────────────────────────────────────────────
  // 每个账号可以配一个 HH:MM 的领取时刻。有时刻的账号只在「到点后、当天还没领到」时出手，
  // 这样 24 小时有效的额度卡到期时刻会彼此错开，不会所有账号同时失效。
  function claimWindowInfo(acc) {
    const at = String(acc?.claimAt || '');
    if (!at) return { at: '', armed: true, nextAt: null, why: 'unlimited' };
    const nowD = new Date();
    const [hh, mm] = at.split(':').map(Number);
    const target = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), hh, mm, 0, 0);
    const s = accountState(acc.id);
    const today = localDate();
    const claimedToday = s.claims.some((c) => c.ok && c.date === today);
    if (target.getTime() > nowD.getTime()) {
      return { at, armed: false, nextAt: target.toISOString(), why: claimedToday ? 'already' : 'waiting' };
    }
    if (claimedToday) return { at, armed: false, nextAt: null, why: 'already' };
    return { at, armed: true, nextAt: null, why: 'due' };
  }

  let timer = null;
  let firstTimer = null;
  async function autoCheck(reason = 'timer') {
    if (!cfg.accounts.length) return { ok: false, code: 'no_account', reason: '还没有添加上账号' };
    for (const acc of cfg.accounts) {
      const s = accountState(acc.id);
      const win = claimWindowInfo(acc);
      // 未到自定义领取时刻（或今天已经领到）就跳过，连额度接口都不打；
      // 到点后如果领取失败，armed 会一直为 true，按检查间隔持续重试直到成功
      if (!win.armed && (win.why === 'waiting' || win.why === 'already')) continue;
      s.lastCheckAt = Date.now();
      try {
        const drops = await getDrops(acc, true);
        const cand = drops.find(isDropClaimable);
        s.lastError = '';
        if (cand) {
          log('发现可领取额度', acc.username, 'trigger=' + reason);
          await claimAccount(acc);
        }
      } catch (e) {
        s.lastError = String(e?.message || e);
        logErr('自动检查失败', acc.username, s.lastError);
      }
    }
    saveState();
    return { ok: true, claimed: true };
  }

  // 最近一个「自定义领取时刻」还有多久（毫秒）；没有配置的时刻返回 Infinity
  function msUntilNextClaimAt() {
    const nowD = new Date();
    let best = Infinity;
    for (const acc of cfg.accounts) {
      const at = String(acc.claimAt || '');
      if (!at) continue;
      const parts = at.split(':').map(Number);
      let t = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), parts[0], parts[1] || 0, 0, 0).getTime();
      if (t <= nowD.getTime()) t += 86400000;
      const d = t - nowD.getTime();
      if (d < best) best = d;
    }
    return best;
  }

  // 自己排下一次：到点的账号精确唤醒，其余账号仍按 checkEveryMin 轮询
  function startTimers() {
    stopTimers();
    firstTimer = setTimeout(() => {
      autoCheck('startup').catch(() => {}).finally(() => scheduleNext());
    }, 6000);
    firstTimer.unref?.();
  }
  function scheduleNext() {
    if (timer) { clearTimeout(timer); timer = null; }
    const intervalMs = Math.max(1, cfg.checkEveryMin) * 60000;
    const due = msUntilNextClaimAt();
    const delay = Math.max(1000, Math.min(intervalMs, Number.isFinite(due) ? due + 2000 : intervalMs));
    timer = setTimeout(() => {
      autoCheck('schedule').catch(() => {}).finally(() => scheduleNext());
    }, delay);
    timer.unref?.();
  }
  function stopTimers() {
    if (firstTimer) clearTimeout(firstTimer);
    if (timer) clearTimeout(timer);
    firstTimer = null; timer = null;
  }
  ctx.effect(() => () => stopTimers());
  // 常驻渲染 worker 也要跟着插件一起收掉，别留孤儿 python 进程
  ctx.effect(() => () => { try { disposeRenderer(); } catch { /* 忽略 */ } });
  startTimers();

  // ── agent 工具 ───────────────────────────────────────────────────
  const tools = ctx.tools ?? ctx.get?.('tools');
  if (tools?.register) {
    ctx.effect(() => tools.register({
      name: 'tokenrs_usage',
      description: '查询 tokenrs 的 token 用量（按 API key 汇总，只统计设置页勾选的模型：今日、累计、近 7 天）与多账号每日 DeepSeek-V4.1-flash 免费额度领取状态；action=claim 时立即给所有账号领取。',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['status', 'claim'], description: 'status=只看状态（默认）；claim=立即给所有账号领取。' },
        },
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: { ok: { type: 'boolean' }, text: { type: 'string' }, error: { type: 'string' } },
          required: ['ok', 'text'],
          additionalProperties: true,
        },
        render: (_a, v) => [{ type: 'text', text: String(v?.text || v?.error || '') }],
      },
      execute: async (args) => {
        const action = String(args?.action || 'status');
        try {
          if (action === 'claim') {
            const results = await claimAll();
            if (!results.length) return { ok: false, text: '还没有配置 tokenrs 账号，无法领取。' };
            const text = results.map((r) => `${r.account}：${r.ok ? '领取成功' : '未领取（' + (r.reason || r.code) + '）'}`).join('\n');
            return { ok: results.some((r) => r.ok), text };
          }
          const snap = await fullSnapshot();
          const t = snap.usage?.totals;
          const lines = [
            `用量（${snap.server.keyCount} 个 API key 汇总）`,
            `  累计：${(t?.totalTokens || 0).toLocaleString('en-US')} tokens / ${t?.calls || 0} 次请求 / ¥${(t?.cost || 0).toFixed(3)}`,
            `  今日（本机时区）：${(t?.todayTokens || 0).toLocaleString('en-US')} tokens / ${t?.todayCalls || 0} 次请求`,
            ...(snap.usage?.keys || []).map((k) => `  · ${k.label || k.masked}：今日 ${(k.today?.totalTokens || 0).toLocaleString('en-US')} / 累计 ${(k.total?.totalTokens || 0).toLocaleString('en-US')}${k.ok ? '' : '（拉取失败：' + k.error + '）'}`),
            `每日额度（DeepSeek-V4.1-flash，${snap.server.accountCount} 个账号，今日剩余 ${fmtTokQq(snap.quota?.remainingTokens || 0)} / ${fmtTokQq(snap.quota?.tokens || 0)} tokens）`,
            ...(snap.accounts || []).map((a) => `  · ${a.username || a.label || a.id}：${a.ok ? (a.claimable ? '今天可领取' : `今日 ${a.claimedToday}/${a.dailyLimit ?? '?'} 已领取`) + (a.nextResetAt ? '，下次重置 ' + a.nextResetAt : '') : '登录/查询失败：' + a.error}${a.claimAt ? '（每日 ' + a.claimAt + ' 领取）' : ''}`),
            `自动领取：${snap.auto.enabled ? '开' : '关'}（每 ${snap.auto.checkEveryMin} 分钟）`,
          ];
          return { ok: true, text: lines.join('\n') };
        } catch (e) {
          return { ok: false, text: `查询 tokenrs 失败：${String(e?.message || e)}`, error: String(e?.message || e) };
        }
      },
    }));
  }

  // ── 设置页 API ───────────────────────────────────────────────────
  const web = ctx.get?.('webServer') ?? ctx.webServer;
  let lastState = null;
  let lastStateAt = 0;
  // 任何改动用量/账号/配置的操作后必须失效 /state 的 30 秒缓存，
  // 否则前端增删后立刻 load() 会拿到还含旧数据的缓存快照，表现为「移除没生效」。
  const invalidateState = () => { lastState = null; lastStateAt = 0; };

  const API = '/dsh-tokenrs/api';
  if (web?.register) {
    const readBody = (req) => new Promise((resolve) => {
      let data = '';
      req.on('data', (c) => { data += c; if (data.length > 1024 * 1024) { data = ''; req.destroy(); } });
      req.on('end', () => resolve(data));
      req.on('error', () => resolve(''));
    });
    // 二进制 body（背景图上传，上限 16MB）
    const readBodyBuffer = (req, limit = 16 * 1024 * 1024) => new Promise((resolve) => {
      const chunks = [];
      let size = 0;
      let over = false;
      req.on('data', (c) => {
        if (over) return;
        size += c.length;
        if (size > limit) { over = true; try { req.destroy(); } catch { /* 忽略 */ } return; }
        chunks.push(c);
      });
      req.on('end', () => resolve(over ? null : Buffer.concat(chunks)));
      req.on('error', () => resolve(null));
    });
    // 按文件头判断图片类型（PNG/JPG/WebP/GIF/BMP）
    const sniffImage = (buf) => {
      if (!buf || buf.length < 12) return null;
      const b = buf;
      if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png' };
      if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg' };
      if (b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp' };
      if (b.slice(0, 3).toString('ascii') === 'GIF') return { ext: 'gif' };
      if (b[0] === 0x42 && b[1] === 0x4d) return { ext: 'bmp' };
      return null;
    };
    const send = (res, code, body) => {
      try {
        res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify(body));
      } catch { /* 忽略 */ }
    };

    ctx.effect(() => web.register({
      kind: 'prefix',
      path: API,
      handler: async (req, res) => {
        const site = String(req?.headers?.['sec-fetch-site'] || '');
        if (site === 'cross-site') { send(res, 403, { ok: false, error: 'forbidden: cross-site' }); return; }
        const origin = String(req?.headers?.origin || '');
        if (origin && !/^(https?:\/\/(127\.0\.0\.1|localhost|\[::1\])|dsh-app:|file:)/i.test(origin)) {
          send(res, 403, { ok: false, error: 'forbidden: origin' });
          return;
        }

        let pathname = '';
        try { pathname = new URL(req.url, 'http://127.0.0.1').pathname; } catch { /* 忽略 */ }
        const readJsonBody = async () => {
          try { return JSON.parse(await readBody(req)); } catch { return {}; }
        };

        try {
          // 前端渲染错误上报（排查设置页白屏）
          if (pathname === `${API}/client-error` && req.method === 'POST') {
            try {
              const body = await readJsonBody();
              const line = JSON.stringify({ at: new Date().toISOString(), message: body?.message, stack: body?.stack, info: body?.info }) + '\n';
              fs.appendFileSync(path.join(DATA_DIR, 'client-errors.log'), line);
            } catch { /* 忽略 */ }
            send(res, 200, { ok: true });
            return;
          }

          // 全量状态（30 秒内直接回缓存；任何异常都回最后一次成功的快照，避免整页 500）
          if (pathname === `${API}/state` && req.method === 'GET') {
            const nowMs = Date.now();
            if (lastState && nowMs - lastStateAt < 30000) {
              send(res, 200, { ...lastState, cached: true });
              return;
            }
            try {
              const snap = await fullSnapshot();
              lastState = { ...snap, qq: qqSnapshot() };
              lastStateAt = Date.now();
              send(res, 200, lastState);
            } catch (error) {
              const message = String(error?.message || error);
              logErr('state 接口异常', message);
              const fallback = lastState || { ok: true, usage: null, accounts: [], balance: null, note: `首次加载失败：${message}` };
              send(res, 200, { ...fallback, error: message, qq: qqSnapshot() });
            }
            return;
          }

          // API key 管理
          if (pathname === `${API}/keys` && req.method === 'POST') {
            const body = await readJsonBody();
            const action = String(body?.action || 'add');
            if (action === 'remove') {
              cfg.apiKeys = cfg.apiKeys.filter((k) => k.id !== String(body?.id || ''));
              saveConfig();
              usageCache = { at: 0, data: null };
              invalidateState();
              send(res, 200, { ok: true });
              return;
            }
            const key = String(body?.key || '').trim();
            if (!/^sk-/.test(key)) { send(res, 200, { ok: false, error: 'API key 格式不对（应以 sk- 开头）' }); return; }
            if (cfg.apiKeys.some((k) => k.key === key)) { send(res, 200, { ok: false, error: '这个 key 已经在列表里了' }); return; }
            // 先用 summary 验证 key 真的能统计
            const probe = await http('GET', '/api/v1/usage/summary', { token: key });
            if (probe.status >= 400) { send(res, 200, { ok: false, error: '这个 key 拉不到用量：' + errMsg(probe) }); return; }
            const item = { id: newId(), label: String(body?.label || '').trim(), key };
            cfg.apiKeys.push(item);
            saveConfig();
            usageCache = { at: 0, data: null };
            invalidateState();
            send(res, 200, { ok: true, item: { id: item.id, label: item.label, masked: maskKey(item.key) } });
            return;
          }

          // 账号管理
          if (pathname === `${API}/accounts` && req.method === 'POST') {
            const body = await readJsonBody();
            const action = String(body?.action || 'add');
            if (action === 'remove') {
              const id = String(body?.id || '');
              cfg.accounts = cfg.accounts.filter((a) => a.id !== id);
              delete state.accounts[id];
              dropsCache.delete(id);
              refreshing.delete(id);
              saveConfig();
              saveState();
              startTimers();
              invalidateState();
              send(res, 200, { ok: true });
              return;
            }
            if (action === 'claimAt') {
              const id = String(body?.id || '');
              const acc = cfg.accounts.find((a) => a.id === id);
              if (!acc) { send(res, 200, { ok: false, error: '找不到这个账号' }); return; }
              acc.claimAt = normalizeClaimAt(body?.claimAt);
              saveConfig();
              startTimers();
              invalidateState();
              send(res, 200, { ok: true, claimAt: acc.claimAt, claimWindow: claimWindowInfo(acc) });
              return;
            }
            const username = String(body?.username || '').trim();
            const password = String(body?.password || '');
            if (!username || !password) { send(res, 200, { ok: false, error: '用户名和密码都要填' }); return; }
            if (cfg.accounts.some((a) => a.username === username)) { send(res, 200, { ok: false, error: '这个账号已经在列表里了' }); return; }
            const acc = {
              id: newId(),
              label: String(body?.label || '').trim(),
              username,
              password,
              claimAt: normalizeClaimAt(body?.claimAt),
            };
            try {
              await loginAccount(acc);
            } catch (e) {
              send(res, 200, { ok: false, error: String(e?.message || e) });
              return;
            }
            cfg.accounts.push(acc);
            saveConfig();
            startTimers();
            invalidateState();
            let apiKey = null;
            let keyError = '';
            try {
              const entry = await ensureAccountKey(acc, true);
              apiKey = { id: entry.id, name: entry.name, masked: entry.masked };
            } catch (e) {
              keyError = String(e?.message || e);
            }
            send(res, 200, {
              ok: true,
              item: { id: acc.id, label: acc.label, username: acc.username },
              apiKey,
              ...(keyError ? { warning: '账号已添加，但自动创建 API key 失败：' + keyError } : {}),
            });
            return;
          }

          // 领取
          if (pathname === `${API}/claim` && req.method === 'POST') {
            const body = await readJsonBody();
            const results = await claimAll(body?.accountId ? String(body.accountId) : undefined);
            const snap = await fullSnapshot();
            lastState = { ...snap, qq: qqSnapshot() };
            lastStateAt = Date.now();
            send(res, 200, { ok: results.some((r) => r.ok), results, snapshot: snap });
            return;
          }

          // 配置
          if (pathname === `${API}/config` && req.method === 'POST') {
            const body = await readJsonBody();
            if (typeof body?.autoClaim === 'boolean') cfg.autoClaim = body.autoClaim;
            if (body?.checkEveryMin !== undefined) cfg.checkEveryMin = Math.min(60, Math.max(1, Number(body.checkEveryMin) || 5));
            if (typeof body?.baseUrl === 'string' && /^https?:\/\//.test(body.baseUrl)) cfg.baseUrl = body.baseUrl.replace(/\/+$/, '');
            if (body?.models === null) cfg.models = null;
            else if (Array.isArray(body?.models)) cfg.models = body.models.map((m) => String(m || '')).filter(Boolean);
            if (body?.qq && typeof body.qq === 'object') {
              if (typeof body.qq.enabled === 'boolean') cfg.qq.enabled = body.qq.enabled;
              if (body.qq.cmdUsage !== undefined) cfg.qq.cmdUsage = normalizeCmd(body.qq.cmdUsage, 'tokenrs');
              if (body.qq.cmdClaim !== undefined) cfg.qq.cmdClaim = normalizeCmd(body.qq.cmdClaim, 'tokenrsclaim');
              if (body.qq.cmdUsage !== undefined && cfg.qq.cmdUsage === cfg.qq.cmdClaim) cfg.qq.cmdClaim = 'tokenrsclaim';
            }
            // 卡片悬浮框样式
            if (typeof body.background === 'string') cfg.background = body.background.trim();
            if (['dark', 'light'].includes(body.theme)) cfg.theme = body.theme;
            if (body.cardOpacity !== undefined) {
              const o = Number(body.cardOpacity);
              if (Number.isFinite(o)) cfg.cardOpacity = Math.min(1, Math.max(0, o));
            }
            if (body.cardBlur !== undefined) {
              const b = Number(body.cardBlur);
              if (Number.isFinite(b)) cfg.cardBlur = Math.min(24, Math.max(0, Math.round(b)));
            }
            if (typeof body.accentColor === 'string') cfg.accentColor = body.accentColor.trim();
            saveConfig();
            refreshQq();
            startTimers();
            usageCache = { at: 0, data: null };
            dropsCache.clear();
            invalidateState();
            const snap = await fullSnapshot();
            send(res, 200, { ok: true, snapshot: snap });
            return;
          }

          // 背景图上传：二进制 body，存到插件数据目录，配置记绝对路径
          if (pathname === `${API}/background` && req.method === 'POST') {
            try {
              const buf = await readBodyBuffer(req);
              if (!buf || !buf.length) { send(res, 400, { ok: false, error: '空文件' }); return; }
              if (buf.length > 16 * 1024 * 1024) { send(res, 413, { ok: false, error: '图片不能超过 16MB' }); return; }
              const kind = sniffImage(buf);
              if (!kind) { send(res, 400, { ok: false, error: '不是有效图片（支持 PNG/JPG/WebP/GIF/BMP）' }); return; }
              const dir = path.join(DATA_DIR, 'assets');
              fs.mkdirSync(dir, { recursive: true });
              const file = path.join(dir, 'background.' + kind.ext);
              fs.writeFileSync(file, buf);
              for (const e of ['png', 'jpg', 'webp', 'gif', 'bmp']) {
                const old = path.join(dir, 'background.' + e);
                if (old !== file && fs.existsSync(old)) { try { fs.unlinkSync(old); } catch { /* 忽略 */ } }
              }
              cfg.background = file;
              saveConfig();
              invalidateState();
              send(res, 200, { ok: true, background: file, bytes: buf.length, config: { background: cfg.background, theme: cfg.theme, cardOpacity: cfg.cardOpacity, cardBlur: cfg.cardBlur, accentColor: cfg.accentColor } });
            } catch (e) {
              send(res, 500, { ok: false, error: String(e?.message || e) });
            }
            return;
          }
          if (pathname === `${API}/background` && req.method === 'DELETE') {
            const dir = path.join(DATA_DIR, 'assets');
            for (const e of ['png', 'jpg', 'webp', 'gif', 'bmp']) {
              const old = path.join(dir, 'background.' + e);
              if (fs.existsSync(old)) { try { fs.unlinkSync(old); } catch { /* 忽略 */ } }
            }
            cfg.background = '';
            saveConfig();
            invalidateState();
            send(res, 200, { ok: true, config: { background: '', theme: cfg.theme, cardOpacity: cfg.cardOpacity, cardBlur: cfg.cardBlur, accentColor: cfg.accentColor } });
            return;
          }
          // 预览卡片：可用 POST body 临时覆盖样式（不落盘，渲染后恢复）
          if (pathname === `${API}/qq/preview` && req.method === 'POST') {
            let override = {};
            try { override = JSON.parse(await readBody(req)) || {}; } catch { /* 忽略 */ }
            const savedStyle = { background: cfg.background, theme: cfg.theme, cardOpacity: cfg.cardOpacity, cardBlur: cfg.cardBlur, accentColor: cfg.accentColor };
            if (override.theme && ['dark', 'light'].includes(override.theme)) cfg.theme = override.theme;
            if (override.cardOpacity !== undefined && Number.isFinite(Number(override.cardOpacity))) cfg.cardOpacity = Math.min(1, Math.max(0, Number(override.cardOpacity)));
            if (override.cardBlur !== undefined && Number.isFinite(Number(override.cardBlur))) cfg.cardBlur = Math.min(24, Math.max(0, Number(override.cardBlur)));
            if (typeof override.background === 'string') cfg.background = override.background.trim();
            if (typeof override.accentColor === 'string') cfg.accentColor = override.accentColor.trim();
            let result;
            try {
              const snap = await fullSnapshot({ force: true }).catch(() => null);
              const model = cardModel(snap);
              const b64 = await renderImage(model).catch(() => null);
              result = { ok: Boolean(b64), model, text: renderText(model), image: b64 || null };
            } finally {
              Object.assign(cfg, savedStyle);
            }
            send(res, 200, result);
            return;
          }

          // 诊断：尝试补注册 adapter，返回真实错误（用于排查模型列表看不到）
          if (pathname === API + '/provider/register-now') {
            const before = (ctx.llm?.listProviders?.() || []).map((p) => p.id);
            const out = { before, same: ctx.llm === ctx.get?.('llm'), hasFn: typeof ctx.llm?.registerAdapter === 'function', tried: false, error: null, after: [] };
            if (!before.includes(TOKENRS_PROVIDER) && out.hasFn && providerAdapter) {
              out.tried = true;
              try {
                const dispose = ctx.llm.registerAdapter([TOKENRS_PROVIDER], providerAdapter);
                out.disposeType = typeof dispose;
              } catch (error) {
                out.error = { message: String(error?.message || error), code: error?.code || null };
              }
            }
            out.after = (ctx.llm?.listProviders?.() || []).map((p) => p.id);
            send(res, 200, out);
            return;
          }

          // 诊断：直接用宿主 llm 运行时读取注册结果，定位"模型列表里看不到"的原因
          if (pathname === API + '/provider/registry') {
            const out = { providers: [], registered: false, modelCount: 0, sample: [], listError: null, resolveError: null };
            try {
              const reg = ctx.llm?.listProviders?.() || [];
              out.providers = reg.map((p) => p.id);
              out.registered = reg.some((p) => p.id === TOKENRS_PROVIDER);
              if (out.registered) {
                const models = await ctx.llm.listModels(TOKENRS_PROVIDER);
                out.modelCount = models.length;
                out.sample = models.slice(0, 5).map((m) => ({ id: m.id, provider: m.provider, modalities: m.inputModalities || null }));
                try {
                  const info = await ctx.llm.resolveModelInfo(TOKENRS_PROVIDER, out.sample[0]?.id || 'deepseek-v4.1-flash');
                  out.resolved = { id: info.id, contextWindow: info.context?.contextWindow ?? null, defaultMaxTokens: info.defaultMaxTokens ?? null };
                } catch (error) {
                  out.resolveError = { message: String(error?.message || error), code: error?.code || null };
                }
              }
            } catch (error) {
              out.listError = { message: String(error?.message || error), code: error?.code || null };
            }
            send(res, 200, out);
            return;
          }

          // 模型列表：目录 + 当前勾选（设置页编辑用）
          if (pathname === `${API}/models`) {
            try {
              const data = providerAdapter ? await providerAdapter.loadModels(false) : await providerStore.catalog();
              const models = (data || [])
                .map((m) => ({
                  id: m.id || m.name,
                  name: m.name || m.id,
                  vendor: m.description || '',
                  contextWindow: m.contextWindow || m.context_window || null,
                  modalities: m.inputModalities || m.input_modalities || ['text'],
                }));
              send(res, 200, { ok: true, selected: cfg.models, models });
            } catch (error) {
              send(res, 500, { ok: false, error: String(error?.message || error) });
            }
            return;
          }

          // 模型提供商：目录 + 连通性自测
          if (pathname === API + '/provider/models') {
            if (!providerAdapter) { send(res, 503, { ok: false, error: 'provider 未注册' }); return; }
            const models = await providerAdapter.loadModels(true);
            send(res, 200, { ok: true, provider: TOKENRS_PROVIDER, models: models.slice(0, 200), count: models.length });
            return;
          }

          if (pathname === API + '/provider/test' && req.method === 'POST') {
            if (!providerAdapter) { send(res, 503, { ok: false, error: 'provider 未注册' }); return; }
            const body = await readJsonBody();
            const prompt = String(body?.prompt || '用一句话介绍你自己');
            const model = String(body?.model || 'deepseek-v4.1-flash');
            const started = Date.now();
            let text = '';
            let reasoning = '';
            let usage = null;
            let finish = null;
            const chunks = [];
            try {
              for await (const chunk of providerAdapter.stream({
                provider: TOKENRS_PROVIDER,
                model,
                messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
                maxTokens: Number(body?.maxTokens) || 64,
              })) {
                chunks.push(chunk.type);
                if (chunk.type === 'text-delta') text += chunk.text;
                else if (chunk.type === 'reasoning-delta') reasoning += chunk.text;
                else if (chunk.type === 'usage') usage = chunk.usage;
                else if (chunk.type === 'finish') finish = chunk.reason;
              }
              send(res, 200, {
                ok: true, model, ms: Date.now() - started, text: text || reasoning,
                usage, finish, chunks: chunks.length, sequence: chunks.slice(0, 40),
              });
            } catch (e) {
              send(res, 502, { ok: false, model, ms: Date.now() - started, error: String(e?.message || e), text });
            }
            return;
          }

          // QQ 内查询：状态 / 预览图 / 重连 / 测试发消息
          if (pathname === API + '/qq/status' && req.method === 'GET') {
            send(res, 200, { ok: true, qq: qqSnapshot() });
            return;
          }

          if (pathname === API + '/qq/preview' && req.method === 'GET') {
            // ?refresh=1 跳过用量缓存，面板上的「预览卡片」用这个拿最新数字
            const force = /[?&](refresh|force)=1\b/.test(String(req.url || ''));
            const snap = await fullSnapshot({ force }).catch(() => null);
            const model = cardModel(snap);
            const b64 = await renderImage(model).catch(() => null);
            send(res, 200, { ok: Boolean(b64), model, text: renderText(model), image: b64 || null });
            return;
          }

          if (pathname === API + '/qq/restart' && req.method === 'POST') {
            refreshQq();
            send(res, 200, { ok: true, qq: qqSnapshot() });
            return;
          }

          if (pathname === API + '/qq/send' && req.method === 'POST') {
            const body = await readJsonBody();
            const kind = body?.kind === 'group' ? 'group' : 'private';
            const targetId = String(body?.id || '').trim();
            const message = String(body?.message || '').trim();
            if (!targetId || !message) { send(res, 200, { ok: false, error: '需要 id 和 message' }); return; }
            try {
              await bot.sendText(kind, targetId, message);
              send(res, 200, { ok: true });
            } catch (error) {
              send(res, 200, { ok: false, error: String(error?.message || error) });
            }
            return;
          }

          send(res, 404, { ok: false, error: 'not found' });
        } catch (e) {
          send(res, 500, { ok: false, error: String(e?.message || e) });
        }
      },
    }));

    log('设置页 API 已注册：' + API);
  }

  if (cfg.qq.enabled) refreshQq();

  log('已加载', { baseUrl: cfg.baseUrl, autoClaim: cfg.autoClaim, keys: cfg.apiKeys.length, accounts: cfg.accounts.length });
}
