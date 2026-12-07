// 极简 OneBot 客户端：直接复用 dsh-surfcore-usage 插件已经配好的连接参数
// （~/.dsh/surfcore-usage/config.json 里的 wsUrl/httpUrl/accessToken/wsAccessToken/ownerQQ），
// 因此本插件不需要重复配置机器人连接，只要求对方插件存在。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SURFCORE_CONFIG = path.join(os.homedir(), '.dsh', 'surfcore-usage', 'config.json');

/** 读取 surfcore 插件的 OneBot 连接参数；没装或没配置返回 null */
export function loadTransport() {
  try {
    const raw = JSON.parse(fs.readFileSync(SURFCORE_CONFIG, 'utf8'));
    const wsUrl = String(raw.wsUrl || '').trim();
    const httpUrl = String(raw.httpUrl || '').trim().replace(/\/+$/, '');
    if (!wsUrl || !httpUrl) return null;
    return {
      wsUrl,
      httpUrl,
      accessToken: String(raw.accessToken || '').trim(),
      wsAccessToken: String(raw.wsAccessToken || '').trim(),
      ownerQQ: String(raw.ownerQQ || '').trim(),
    };
  } catch {
    return null;
  }
}

function withToken(url, token) {
  if (!token) return url;
  try {
    const u = new URL(url);
    if (!u.searchParams.has('access_token')) u.searchParams.set('access_token', token);
    return u.toString();
  } catch {
    return url;
  }
}

async function resolveWebSocket() {
  // Electron 的 Chromium WebSocket 连 OneBot 会在握手阶段 1006，必须用裸 TCP 实现
  try {
    const mod = await import('./ws-min.js');
    if (typeof mod.MiniWebSocket === 'function') return mod.MiniWebSocket;
  } catch { /* 继续 */ }
  return typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : null;
}

/**
 * @param {{ onMessage: (kind:'group'|'private', id:string, text:string, userId:string, selfId:string) => Promise<void>, log?: Function, logErr?: Function }} opts
 */
export function createBot(opts) {
  const log = opts.log || (() => {});
  const logErr = opts.logErr || (() => {});
  const onEvent = opts.onEvent || (() => {});
  let handler = opts.onMessage;
  const status = {
    enabled: false,
    connected: false,
    selfId: '',
    wsUrl: '',
    httpUrl: '',
    lastError: '',
    lastMessageAt: 0,
    sent: 0,
    received: 0,
    frames: 0,
    sockets: 0,
    socketSeq: 0,
    samples: [],
  };
  let ws = null;
  let closed = true;
  let retryTimer = null;
  let attempt = 0;
  const seen = new Set();

  const remember = (key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > 400) {
      const first = seen.values().next().value;
      seen.delete(first);
    }
    return true;
  };

  async function callApi(action, payload, transport) {
    const headers = { 'Content-Type': 'application/json' };
    if (transport.accessToken) headers.Authorization = `Bearer ${transport.accessToken}`;
    const res = await fetch(`${transport.httpUrl}/${action}`, {
      method: 'POST', headers, body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (json?.status === 'failed' || json?.retcode) {
      throw new Error(`OneBot ${action} 失败：${json?.retcode ?? ''} ${json?.message ?? json?.wording ?? ''}`.trim());
    }
    return json;
  }

  async function send(kind, id, message) {
    const transport = loadTransport();
    if (!transport) throw new Error('还没有可用的 surfcore 连接参数');
    const action = kind === 'group' ? 'send_group_msg' : 'send_private_msg';
    const target = kind === 'group' ? { group_id: Number(id) } : { user_id: Number(id) };
    const out = await callApi(action, { ...target, message }, transport);
    status.sent += 1;
    return out;
  }

  async function connect() {
    if (closed) return;
    const transport = loadTransport();
    if (!transport) {
      status.lastError = '未检测到 dsh-surfcore-usage 的连接配置（~/.dsh/surfcore-usage/config.json）';
      schedule(15000);
      return;
    }
    status.wsUrl = transport.wsUrl;
    status.httpUrl = transport.httpUrl;
    const WSImpl = await resolveWebSocket();
    if (!WSImpl) {
      status.lastError = '没有可用的 WebSocket 实现';
      schedule(15000);
      return;
    }
    let socket;
    try {
      socket = new WSImpl(withToken(transport.wsUrl, transport.wsAccessToken || transport.accessToken));
    } catch (error) {
      status.lastError = String(error?.message || error);
      schedule(15000);
      return;
    }
    ws = socket;
    socket.on('open', () => {
      attempt = 0;
      status.connected = true;
      status.sockets = Number(status.sockets || 0) + 1;
      status.socketSeq = Number(status.socketSeq || 0) + 1;
      socket._seq = status.socketSeq;
      status.lastError = '';
      log('QQ 查询通道已连接', transport.wsUrl, 'socket#' + socket._seq, 'open=' + status.sockets);
      try { onEvent({ type: 'ws-open', socket: socket._seq, open: status.sockets }); } catch { /* 忽略 */ }
      // 主动问一次登录号，供消息自过滤使用
      try { socket.send(JSON.stringify({ action: 'get_login_info', params: {}, echo: 'dsh-tokenrs-boot' })); } catch { /* 忽略 */ }
    });
    socket.on('message', (data) => { void onPayload(data); });
    socket.on('close', () => {
      status.sockets = Math.max(0, Number(status.sockets || 0) - 1);
      status.connected = status.sockets > 0;
      log('QQ 通道断开', 'socket#' + (socket._seq || '?'), 'open=' + status.sockets);
      try { onEvent({ type: 'ws-close', socket: socket._seq, open: status.sockets }); } catch { /* 忽略 */ }
      if (!closed) schedule();
    });
    socket.on('error', (error) => {
      status.connected = false;
      status.lastError = String(error?.message || error);
      if (!closed) schedule();
    });
  }

  function schedule(delay) {
    if (closed || retryTimer) return;
    attempt += 1;
    const wait = delay || Math.min(30000, 3000 * attempt);
    retryTimer = setTimeout(() => { retryTimer = null; void connect(); }, wait);
    if (retryTimer.unref) retryTimer.unref();
  }

  async function onPayload(raw) {
    // ws-min 的 'message' 事件会给 { data: '{"..."}' }；直接字符串/对象也要兼容
    const payload = raw && typeof raw === 'object' && raw.data !== undefined ? raw.data : raw;
    let data;
    try {
      if (typeof payload === 'string') data = JSON.parse(payload);
      else if (payload && typeof payload === 'object') data = payload;
      else if (typeof Buffer !== 'undefined' && Buffer.isBuffer(payload)) data = JSON.parse(payload.toString('utf8'));
      else return;
    } catch { return; }
    status.frames += 1;
    if (status.samples.length < 8) {
      status.samples.push({
        post_type: data?.post_type,
        message_type: data?.message_type,
        user_id: data?.user_id,
        preview: String(raw).slice(0, 200),
      });
    }
    if (data?.echo === 'dsh-tokenrs-boot') {
      const id = data?.data?.user_id;
      if (id) status.selfId = String(id);
      return;
    }
    if (data?.post_type !== 'message' && data?.post_type !== 'message_sent') return;
    if (data?.post_type === 'message_sent') return; // 自己发出去的不处理
    const kind = data.message_type === 'group' ? 'group' : 'private';
    const userId = String(data.user_id ?? '');
    const selfId = String(data.self_id ?? status.selfId ?? '');
    if (!status.selfId && selfId) status.selfId = selfId;
    if (selfId && userId === selfId) return;
    const msgId = String(data.message_id ?? '');
    if (msgId && !remember(`${kind}:${msgId}`)) return;
    const seqKey = `${kind}:${data.group_id ?? ''}:${userId}:${data.time ?? ''}:${data.raw_message ?? ''}`;
    if (!msgId && !remember(seqKey)) return;
    const text = String(data.raw_message ?? extractText(data.message) ?? '').trim();
    if (!text) return;
    status.received += 1;
    status.lastMessageAt = Date.now();
    const id = kind === 'group' ? String(data.group_id ?? '') : userId;
    try {
      await handler(kind, id, text, userId, selfId || status.selfId);
    } catch (error) {
      logErr('处理 QQ 消息失败', String(error?.message || error));
    }
  }

  function extractText(message) {
    if (typeof message === 'string') return message;
    if (!Array.isArray(message)) return '';
    return message.filter((seg) => seg?.type === 'text').map((seg) => seg?.data?.text ?? '').join('');
  }

  return {
    status,
    setHandler(fn) { handler = fn; },
    start() {
      closed = false;
      status.enabled = true;
      void connect();
    },
    stop() {
      closed = true;
      status.enabled = false;
      status.connected = false;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      try { ws?.close?.(); } catch { /* 忽略 */ }
      ws = null;
    },
    restart() {
      this.stop();
      this.start();
    },
    sendText: (kind, id, text) => send(kind, id, [{ type: 'text', data: { text } }]),
    sendImage: (kind, id, b64, caption) => {
      const message = [{ type: 'image', data: { file: `base64://${b64}` } }];
      if (caption) message.push({ type: 'text', data: { text: `\n${caption}` } });
      return send(kind, id, message);
    },
  };
}
