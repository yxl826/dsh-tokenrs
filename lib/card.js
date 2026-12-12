// tokenrs 用量卡片：宿主插件内部模块。数据由 index.js 直接传入快照（不再跨插件读桥）。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_HOME = path.join(os.homedir(), '.dsh', 'plugins', '.data', 'dsh-tokenrs');
const CACHE_MS = 60_000;

let cache = { at: 0, data: null };

function bridge() {
  try { return globalThis[Symbol.for('dsh-tokenrs.bridge')] || null; } catch { return null; }
}

export function available() { return Boolean(bridge()); }

/** 取 tokenrs 快照（60s 内存缓存） */
export async function snapshot(force = false) {
  if (!force && cache.data && Date.now() - cache.at < CACHE_MS) return cache.data;
  const b = bridge();
  if (!b) return null;
  const data = await b.snapshot({});
  cache = { at: Date.now(), data };
  return data;
}

// ── 格式化 ──────────────────────────────────────────────────────────
export function fmtM(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return String(Math.round(v));
}

function beijingTime(iso) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '—';
  try {
    return new Date(t).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).replace(/\//g, '-');
  } catch { return '—'; }
}

function dayLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[2]}-${m[3]}` : String(iso || '');
}

function todayKey() {
  // tokenrs 按 UTC 自然日切（北京 08:00 换日）；这里跟随，保证和面板一致
  return new Date().toISOString().slice(0, 10);
}

/** 把 tokenrs 快照整理成「按账号」的卡片模型（适配 dsh-tokenrs 的 /state 结构） */
export function cardModel(snap) {
  if (!snap) return null;
  const usage = snap.usage || {};
  const keys = Array.isArray(usage.keys) ? usage.keys : [];
  const byAccount = Array.isArray(usage.byAccount) ? usage.byAccount : [];
  const accounts = (snap.accounts || []).map((acc) => {
    const name = acc.username || acc.label || '账号';
    const u = byAccount.find((x) => x.name === name) || {};
    const drop = acc.drop || {};
    // 每日额度是好几张 quota card 叠出来的（7000 万 + 3000 万 = 1 亿），不能只取第一张
    const cards = (drop.rewards || []).filter((r) => r.kind === 'quota_card');
    const reward = cards[0] || {};
    const quotaTokens = Number(acc.quotaTokens) || cards.reduce((s, r) => s + (Number(r.tokens) || 0), 0);
    return {
      name,
      ok: acc.ok !== false,
      error: acc.ok === false ? String(acc.error || '拉取失败') : '',
      disabled: Boolean(acc.disabled),
      todayTokens: Number(u.todayTokens || 0),
      todayCalls: Number(u.todayCalls || 0),
      totalTokens: Number(u.totalTokens || 0),
      calls: Number(u.calls || 0),
      cost: Number(u.cost || 0),
      keyCount: keys.filter((k) => k.account === name).length,
      claimable: Boolean(acc.claimable),
      claimed: Boolean(drop.claimed),
      claimedToday: Number(acc.claimedToday ?? drop.claimedToday ?? 0),
      dailyLimit: Number(acc.dailyLimit ?? drop.dailyLimit ?? 0),
      claimAt: String(acc.claimAt || ''),
      claimWindow: acc.claimWindow || null,
      quotaTokens,
      // 快照里已经算好了就用它（0 也是有效值，不能当成「没有」）
      remainingTokens: acc.remainingTokens == null
        ? Math.max(0, (quotaTokens || 1e8) - Number(u.todayTokens || 0))
        : Math.max(0, Number(acc.remainingTokens)),
      dropTitle: String(reward.title || drop.title || ''),
      nextResetAt: String(acc.nextResetAt || drop.nextResetAt || snap.nextResetAt || ''),
      balance: Number(acc.balance) || 0,
    };
  });
  // 没有映射到账号的 key 归到一行「未标记 key」
  const orphans = keys.filter((k) => !k.account);
  if (orphans.length) {
    accounts.push({
      name: '未标记 key', ok: true, error: '', disabled: false,
      todayTokens: orphans.reduce((s, k) => s + Number((k.today && k.today.totalTokens) || 0), 0),
      todayCalls: orphans.reduce((s, k) => s + Number((k.today && k.today.calls) || 0), 0),
      totalTokens: orphans.reduce((s, k) => s + Number((k.total && k.total.totalTokens) || 0), 0),
      calls: orphans.reduce((s, k) => s + Number((k.total && k.total.calls) || 0), 0),
      cost: orphans.reduce((s, k) => s + Number((k.total && k.total.cost) || 0), 0),
      remainingTokens: 0,
      keyCount: orphans.length, claimable: false, claimed: false,
      claimedToday: 0, dailyLimit: 0, quotaTokens: 0, dropTitle: '', nextResetAt: '', balance: 0,
    });
  }
  const last14 = Array.isArray(usage.last14) ? usage.last14 : [];
  const trend = last14.slice(-14).map((d) => ({
    day: dayLabel(d.date),
    tokens: Number(d.totalTokens || 0),
    calls: Number(d.calls || 0),
  }));
  const totals = usage.totals || {};
  const todayCost = keys.reduce((s, k) => s + Number((k.today && k.today.cost) || 0), 0);
  const claimedCount = accounts.filter((a) => (a.claimWindow && a.claimWindow.why === 'already') || a.claimedToday > 0 || a.claimed).length;
  const nextReset = snap.nextResetAt || (accounts.find((a) => a.nextResetAt) || {}).nextResetAt || '';
  const date = (last14.length && last14[last14.length - 1].date) || todayKey();
  return {
    date,
    updatedAt: beijingTime(new Date(Number(usage.updatedAt) || snap.server?.now || Date.now()).toISOString()),
    totals: {
      todayTokens: Number(totals.todayTokens || 0),
      todayCalls: Number(totals.todayCalls || 0),
      totalTokens: Number(totals.totalTokens || 0),
      calls: Number(totals.calls || 0),
      cost: Number(totals.cost || 0),
      activeDays: Number(totals.activeDays || 0),
      todayCost,
      peakTokens: keys.reduce((s, k) => Math.max(s, Number((k.total && k.total.peakTokens) || 0)), 0),
    },
    accounts: accounts.sort((a, b) => b.totalTokens - a.totalTokens),
    trend,
    claim: {
      claimedCount,
      total: accounts.length,
      nextResetAt: beijingTime(nextReset),
      autoClaim: Boolean(snap.auto && snap.auto.enabled),
    },
    style: snap.style || null,
    baseUrl: String(snap.server && snap.server.baseUrl || 'tokenrs.cc.cd').replace(/^https?:\/\//, ''),
  };
}

/** 文本卡片（图片渲染不可用时的回退） */
export function renderText(model) {
  if (!model) return '━━ tokenrs 用量 ━━━━━━━━━━━\n\n读取 tokenrs 数据失败。\n请到「设置 → 插件 → tokenrs 用量」看看账号和网络是否正常。';
  const t = model.totals;
  const lines = [`━━ tokenrs 用量 · ${model.date} ━━━━━━━━━━━`, ''];
  lines.push(`◉ 今日  ${fmtM(t.todayTokens)} token · ${t.todayCalls} 次调用`);
  lines.push(`  累计  ${fmtM(t.totalTokens)} token · ${t.calls} 次 · ¥${t.cost.toFixed(2)}`);
  if (t.activeDays) lines.push(`  活跃 ${t.activeDays} 天 · 单日峰值 ${fmtM(t.peakTokens)} token`);
  lines.push(`  每日额度领取 ${model.claim.claimedCount}/${model.claim.total}${model.claim.autoClaim ? ' · 自动' : ''} · 下次重置 ${model.claim.nextResetAt}`);
  lines.push('');
  lines.push('── 用量（按账号）──────────────');
  for (const a of model.accounts) {
    let state;
    if (a.claimWindow && a.claimWindow.why === 'already') state = '已领取';
    else if (a.claimWindow && a.claimWindow.why === 'waiting') state = '待 ' + a.claimAt;
    else if (a.claimable) state = '可领取';
    else if (a.claimedToday > 0 || a.claimed) state = '已领取';
    else state = '—';
    lines.push(`${a.name.padEnd(14)} 今日 ${fmtM(a.todayTokens).padStart(8)} · 累计 ${fmtM(a.totalTokens).padStart(8)} · ${state}`);
  }
  if (model.trend.length > 1) {
    const max = Math.max(1, ...model.trend.map((d) => d.tokens));
    const blocks = '▁▂▃▄▅▆▇█';
    lines.push('');
    lines.push(`近${model.trend.length}日 ${model.trend.map((d) => blocks[Math.min(7, Math.round((d.tokens / max) * 7))]).join('')} 合计 ${fmtM(model.trend.reduce((s, d) => s + d.tokens, 0))} token`);
  }
  lines.push('');
  lines.push(`更新于 ${model.updatedAt} · ${model.baseUrl}`);
  return lines.join('\n');
}

// ── 图片渲染 ─────────────────────────────────────────────────────────
// 解析出来的 python 缓存起来：每次探测都要新起进程跑 `import PIL`，实测 0.7 秒，
// 而插件进程是长期存活的，没必要每次渲染都付这笔钱。
let cachedPython;
function findPython() {
  if (cachedPython === undefined) cachedPython = probePython();
  return cachedPython;
}

function probePython() {
  const cands = [];
  // 当前版本 DSH 把运行时放在 ~/.dsh/dsh-runtimes/<名字>/dependencies/python
  try {
    const rtRoot = path.join(os.homedir(), '.dsh', 'dsh-runtimes');
    const preferred = path.join(rtRoot, 'dsh-primary-runtime');
    const names = fs.readdirSync(rtRoot).sort((a, b) => (b === 'dsh-primary-runtime') - (a === 'dsh-primary-runtime'));
    for (const name of [path.basename(preferred), ...names]) {
      const dir = path.join(rtRoot, name, 'dependencies', 'python');
      cands.push(path.join(dir, 'python.exe'), path.join(dir, 'bin', 'python3'));
    }
  } catch { /* 没有 ~/.dsh/dsh-runtimes 就跳过 */ }
  // 旧版本 DSH 的安装目录
  if (process.env.LOCALAPPDATA) {
    cands.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe'));
  }
  if (process.env.PYTHON) cands.unshift(process.env.PYTHON);
  cands.push('python', 'python3');
  const seen = new Set();
  for (const p of cands) {
    if (seen.has(p)) continue;
    seen.add(p);
    try {
      if (p === 'python' || p === 'python3' || fs.existsSync(p)) {
        execFileSync(p, ['-c', 'import PIL'], { stdio: 'ignore', timeout: 8000 });
        return p;
      }
    } catch { /* 继续 */ }
  }
  return null;
}

/** 采集设备信息（状态卡底部展示用；纯本地读取，不联网） */
function deviceInfo() {
  try {
    const cpus = os.cpus() || [];
    const total = os.totalmem();
    const free = os.freemem();
    return {
      cpu: cpus[0]?.model || 'Unknown CPU',
      cores: cpus.length,
      memTotal: total,
      memFree: free,
      memUsed: Math.max(0, total - free),
      uptime: os.uptime(),
      host: os.hostname(),
      os: `${os.type()} ${os.release()}`,
      arch: os.arch(),
      node: process.version,
    };
  } catch {
    return null;
  }
}

// ── 常驻渲染 worker ──────────────────────────────────────────────────
// 每次出图都新起 python 进程，要白付 ~0.67 秒（解释器 0.12 + import PIL 0.4 +
// urllib 0.15）。插件进程长期存活，所以也保持一个 worker 常驻：
// 第一次渲染后，之后每次只要 ~0.6 秒（比 CLI 的 1.25 秒快一倍）。
// worker 崩了/超时就杀掉重建，单次失败仍回退到 CLI 模式，不影响出图。
let workerState = null; // { proc, py, script, seq, pending: Map }

function startWorker(py, script) {
  const proc = spawn(py, [script, '--worker'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const state = { proc, py, script, seq: 0, pending: new Map(), buf: '' };

  const onLine = (line) => {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    const entry = state.pending.get(msg.id);
    if (!entry) return;
    state.pending.delete(msg.id);
    clearTimeout(entry.timer);
    if (msg.ok) entry.resolve(true);
    else entry.reject(new Error(msg.error || 'render failed'));
  };

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    state.buf += chunk;
    let idx;
    while ((idx = state.buf.indexOf('\n')) >= 0) {
      const line = state.buf.slice(0, idx);
      state.buf = state.buf.slice(idx + 1);
      onLine(line);
    }
  });
  proc.stderr.resume(); // 丢到 /dev/null，避免管道写满卡住
  const failAll = () => {
    for (const [, entry] of state.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error('worker died'));
    }
    state.pending.clear();
    if (workerState === state) workerState = null;
  };
  proc.on('exit', failAll);
  proc.on('error', failAll);
  return state;
}

function stopWorker() {
  const state = workerState;
  workerState = null;
  if (!state) return;
  for (const [, entry] of state.pending) {
    clearTimeout(entry.timer);
    entry.reject(new Error('worker stopped'));
  }
  state.pending.clear();
  try { state.proc.kill(); } catch { /* 忽略 */ }
}

/** 通过常驻 worker 渲染；失败抛错（调用方回退 CLI） */
function renderViaWorker(py, script, payload, outFile, timeoutMs = 25000) {
  if (!workerState) workerState = startWorker(py, script);
  const state = workerState;
  const id = String(++state.seq);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      state.pending.delete(id);
      reject(new Error('worker timeout'));
      // 超时说明卡死了，直接换一个新的
      if (workerState === state) stopWorker();
    }, timeoutMs);
    state.pending.set(id, { resolve, reject, timer });
    try {
      state.proc.stdin.write(JSON.stringify({ id, payload, out: outFile }) + '\n');
    } catch (error) {
      clearTimeout(timer);
      state.pending.delete(id);
      reject(error);
    }
  });
}

let workerBroken = false;

/** 生成 tokenrs 卡片图片 base64；失败返回 null（调用方回退文本） */
export async function renderImage(model) {
  if (!model) return null;
  let py;
  try { py = findPython(); } catch { return null; }
  if (!py) return null;
  const script = path.join(MODULE_DIR, 'render_tokenrs.py');
  if (!fs.existsSync(script)) return null;

  const dir = path.join(PLUGIN_HOME, 'tmp');
  try { fs.mkdirSync(dir, { recursive: true }); } catch { return null; }
  const stamp = `${process.pid}-${Date.now()}`;
  // 用 JPEG：渲染端实测比 PNG 快 ~18 倍（126ms → 7ms），体积 1MB → 68KB，
  // base64 后给 QQ 的传输量也少一个量级。
  const pngFile = path.join(dir, `tokenrs-${stamp}.jpg`);
  const payload = { ...model, device: deviceInfo() };

  // ① 常驻 worker（快路径）
  if (!workerBroken) {
    try {
      await renderViaWorker(py, script, payload, pngFile);
      const b64 = fs.readFileSync(pngFile).toString('base64');
      try { fs.rmSync(pngFile, { force: true }); } catch { /* 忽略 */ }
      return b64;
    } catch {
      // worker 起不来或稳定失败 → 本进程内不再尝试，全部走 CLI
      stopWorker();
      workerBroken = true;
    }
  }

  // ② CLI 兜底（慢但稳）
  const jsonFile = path.join(dir, `tokenrs-${stamp}.json`);
  try {
    fs.writeFileSync(jsonFile, JSON.stringify(payload), 'utf8');
    execFileSync(py, [script, jsonFile, pngFile], { timeout: 30000, stdio: 'ignore' });
    const b64 = fs.readFileSync(pngFile).toString('base64');
    try { fs.rmSync(jsonFile, { force: true }); fs.rmSync(pngFile, { force: true }); } catch { /* 忽略 */ }
    return b64;
  } catch {
    try { fs.rmSync(jsonFile, { force: true }); fs.rmSync(pngFile, { force: true }); } catch { /* 忽略 */ }
    return null;
  }
}

/** 插件卸载/停用时调用，避免留下孤儿 python 进程 */
export function disposeRenderer() {
  stopWorker();
}
