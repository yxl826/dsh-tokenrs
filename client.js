window.__ModuleLoader__.load({
  id: 'dsh-tokenrs',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const API = '/dsh-tokenrs/api';

    const FONT = 'var(--dsw-alias-label-primary, #1f2328)';
    const SUB = 'var(--dsw-alias-label-secondary, #5b6472)';
    const BORDER = 'var(--dsw-alias-border-l2, #d0d5dd)';
    const BRAND = 'var(--dsw-alias-brand-primary, #2f6fed)';
    const OK = 'var(--dsw-alias-state-success-primary, #2fbf71)';
    const WARN = 'var(--dsw-alias-state-warning-primary, #d97706)';
    const ERR = 'var(--dsw-alias-state-error-primary, #e5484d)';
    const SURFACE = 'rgba(127,127,127,.06)';
    const SURFACE2 = 'rgba(127,127,127,.12)';

    const S = {
      wrap: { padding: '2px 0 28px', maxWidth: 900, color: FONT },
      head: { fontSize: 17, fontWeight: 600, margin: '0 0 6px', color: FONT },
      hint: { fontSize: 12.5, margin: '0 0 18px', color: SUB, lineHeight: 1.75 },
      card: { border: '1px solid ' + BORDER, borderRadius: 12, padding: '14px 16px', background: SURFACE, marginBottom: 14 },
      cardTitle: { fontSize: 14.5, fontWeight: 600, marginBottom: 3 },
      sectionTitle: { fontSize: 13.5, fontWeight: 650, margin: '26px 0 10px', paddingTop: 14, borderTop: '1px solid ' + BORDER },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      between: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
      label: { display: 'block', fontSize: 12.5, fontWeight: 500, color: SUB, marginBottom: 6 },
      desc: { fontSize: 12, color: SUB, marginTop: 4, lineHeight: 1.65 },
      input: { width: '100%', boxSizing: 'border-box', padding: '8px 11px', borderRadius: 8, border: '1px solid ' + BORDER, background: 'transparent', color: FONT, fontSize: 13, outline: 'none', fontFamily: 'inherit' },
      formRow: { display: 'grid', gridTemplateColumns: '1fr 1.6fr auto', gap: 10, alignItems: 'end' },
      formRow2: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: 10, alignItems: 'end' },
      timeInput: { width: 96, boxSizing: 'border-box', padding: '4px 7px', borderRadius: 7, border: '1px solid ' + BORDER, background: 'transparent', color: FONT, fontSize: 12, fontFamily: 'inherit' },
      btn: { padding: '8px 16px', borderRadius: 8, border: 'none', background: BRAND, color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
      btnSmall: { padding: '5px 12px', borderRadius: 7, border: 'none', background: BRAND, color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
      ghost: { padding: '7px 13px', borderRadius: 8, border: '1px solid ' + BORDER, background: 'transparent', color: SUB, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit' },
      ghostSmall: { padding: '4px 10px', borderRadius: 7, border: '1px solid ' + BORDER, background: 'transparent', color: SUB, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' },
      ghostOn: { padding: '7px 13px', borderRadius: 8, border: '1px solid ' + BRAND, background: 'rgba(47,111,237,.10)', color: BRAND, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 },
      metrics: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, marginBottom: 14 },
      metric: { border: '1px solid ' + BORDER, borderRadius: 10, padding: '10px 12px', background: SURFACE },
      metricLabel: { fontSize: 11.5, color: SUB, marginBottom: 6 },
      metricValue: { fontSize: 19, fontWeight: 650, color: FONT, lineHeight: 1.15, wordBreak: 'break-word' },
      metricSub: { fontSize: 11.5, color: SUB, marginTop: 4 },
      chip: { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5, padding: '2px 9px', borderRadius: 999, border: '1px solid ' + BORDER, color: SUB, whiteSpace: 'nowrap' },
      bars: { display: 'flex', alignItems: 'flex-end', gap: 6, height: 92, marginTop: 14, paddingBottom: 18, position: 'relative' },
      barWrap: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', position: 'relative' },
      barDay: { position: 'absolute', bottom: -18, fontSize: 10, color: SUB, whiteSpace: 'nowrap', transform: 'scale(.92)' },
      listRow: { display: 'flex', alignItems: 'center', gap: 12, padding: '9px 4px', borderTop: '1px solid ' + (BORDER) },
      listMain: { flex: 1, minWidth: 0 },
      listName: { fontSize: 13, fontWeight: 600, color: FONT, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
      listSub: { fontSize: 11.5, color: SUB, marginTop: 3, wordBreak: 'break-all' },
      num: { fontSize: 12.5, color: FONT, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
      numLabel: { fontSize: 10.5, color: SUB },
      err: { fontSize: 12.5, color: ERR, lineHeight: 1.6, marginTop: 8 },
      okMsg: { fontSize: 12.5, color: OK, lineHeight: 1.6, marginTop: 8 },
      track: { height: 8, borderRadius: 999, background: SURFACE2, overflow: 'hidden', margin: '10px 0 6px' },
      // 悬浮框样式（毛玻璃）
      rangeRow: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 },
      rangeLabel: { fontSize: 12.5, color: FONT, minWidth: 76 },
      range: { flex: 1, accentColor: BRAND, cursor: 'pointer' },
      rangeVal: { fontSize: 12, color: SUB, minWidth: 52, textAlign: 'right' },
      select: { padding: '7px 10px', borderRadius: 8, border: '1px solid ' + BORDER, background: 'transparent', color: FONT, fontSize: 13, fontFamily: 'inherit' },
    };

    // 原生控件（select 下拉、input[type=time] 选择器）的弹出层不受 inline style 控制，
    // 只跟随 CSS color-scheme。直接读 DSH 自己的主题变量判断明暗：
    // --dsw-alias-label-primary 在深色主题是浅色字、浅色主题是深色字，必随主题翻转。
    const rgbLuma = (c) => {
      const s = String(c || '').trim();
      let r, g, b;
      const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
      if (hex) {
        const h = hex[1].length === 3 ? hex[1].split('').map((x) => x + x).join('') : hex[1];
        r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
      } else {
        const m = s.match(/[\d.]+/g);
        if (!m || m.length < 3) return null;
        [r, g, b] = m.map(Number);
      }
      return 0.299 * r + 0.587 * g + 0.114 * b;
    };
    function detectColorScheme() {
      try {
        const root = getComputedStyle(document.documentElement);
        const l = rgbLuma(root.getPropertyValue('--dsw-alias-label-primary'));
        if (l !== null) return l > 128 ? 'dark' : 'light';
        const scheme = (root.colorScheme || '').toLowerCase();
        if (scheme.includes('dark')) return 'dark';
        if (scheme.includes('light')) return 'light';
      } catch { /* 忽略 */ }
      return 'light';
    }

    const pad2 = (n) => String(n).padStart(2, '0');
    const fmtInt = (n) => (Number(n) || 0).toLocaleString('en-US');
    function fmtTok(n) {
      const v = Number(n) || 0;
      if (v >= 1e8) return (v / 1e8).toFixed(2) + ' 亿';
      if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
      if (v >= 1e4) return (v / 1e4).toFixed(1) + ' 万';
      return fmtInt(v);
    }
    // 同一行里的「剩余 / 总额度」用同一个单位，避免出现「98.5M / 1.20 亿」这种两边单位不一致
    function fmtTokPair(a, b) {
      const x = Number(a) || 0;
      const y = Number(b) || 0;
      const m = Math.max(x, y);
      if (m >= 1e8) return [(x / 1e8).toFixed(2) + ' 亿', (y / 1e8).toFixed(2) + ' 亿'];
      if (m >= 1e6) return [(x / 1e6).toFixed(1) + 'M', (y / 1e6).toFixed(1) + 'M'];
      if (m >= 1e4) return [(x / 1e4).toFixed(1) + ' 万', (y / 1e4).toFixed(1) + ' 万'];
      return [fmtInt(x), fmtInt(y)];
    }
    function fmtDT(value) {
      if (!value) return '—';
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return '—';
      return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    }
    function fmtCountdown(ms) {
      if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
      if (ms <= 0) return '即将重置';
      const s = Math.floor(ms / 1000);
      return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
    }

    // 把后端给的 claimWindow 描述成人话
    function claimWindowText(a) {
      const w = a.claimWindow;
      if (!a.claimAt) return '能领就领';
      if (!w) return '';
      if (w.why === 'already') return '今天已领取 · 明天 ' + a.claimAt;
      if (w.why === 'waiting') return w.nextAt ? '等待 ' + fmtDT(w.nextAt) + '（' + fmtCountdown(Date.parse(w.nextAt) - Date.now()) + ' 后）' : '等待到点';
      if (w.why === 'due') return '已到点，准备领取';
      return '';
    }

    function Metric(props) {
      return h('div', { style: S.metric },
        h('div', { style: S.metricLabel }, props.label),
        h('div', { style: S.metricValue }, props.value),
        props.sub ? h('div', { style: S.metricSub }, props.sub) : null,
      );
    }

    function SectionInner() {
      const [snap, setSnap] = useState(null);
      const [err, setErr] = useState('');
      const [notice, setNotice] = useState('');
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState('');
      const [now, setNow] = useState(Date.now());
      const [keyForm, setKeyForm] = useState({ label: '', key: '' });
      const [accForm, setAccForm] = useState({ label: '', username: '', password: '', claimAt: '' });
      const [pendingRemove, setPendingRemove] = useState('');
      const [claimDraft, setClaimDraft] = useState({});
      const pollRef = useRef(null);

      const load = useCallback(async () => {
        try {
          const res = await fetch(API + '/state', { headers: { Accept: 'application/json' } });
          const data = await res.json();
          setSnap(data);
          if (data?.ok) setErr('');
          else setErr(String(data?.error || '查询失败'));
        } catch (e) {
          setErr(String(e?.message || e));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        load();
        pollRef.current = setInterval(() => { load(); }, 30000);
        const clock = setInterval(() => setNow(Date.now()), 1000);
        return () => { clearInterval(pollRef.current); clearInterval(clock); };
      }, [load]);

      const post = async (p, body) => {
        const res = await fetch(API + p, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body || {}),
        });
        return res.json();
      };

      const usage = snap?.usage || null;
      const totals = usage?.totals || null;
      const series = (usage?.last14 || []).slice(-14);
      const maxBar = series.reduce((m, p) => Math.max(m, p.totalTokens || 0), 0) || 1;
      const keys = usage?.keys || [];
      const accounts = snap?.accounts || [];
      const autoOn = !!snap?.auto?.enabled;
      const claimableIds = snap?.claimableAccountIds || [];
      const resetMs = snap?.nextResetAt ? Date.parse(snap.nextResetAt) - now : null;

      const [prov, setProv] = useState(null);
      const [provBusy, setProvBusy] = useState(false);
      const [modelData, setModelData] = useState(null);
      const [modelChecked, setModelChecked] = useState(null);
      // 默认收起：模型目录很长，展开会把下面所有卡片都顶下去
      const [modelOpen, setModelOpen] = useState(false);
      // 账号列表可收起（默认展开，避免隐藏领取入口）
      const [accountsOpen, setAccountsOpen] = useState(true);
      const [modelBusy, setModelBusy] = useState(false);

      const loadModelList = useCallback(async () => {
        try {
          const res = await fetch(API + '/models', { headers: { Accept: 'application/json' } });
          const data = await res.json();
          setModelData(data);
          if (Array.isArray(data?.selected)) setModelChecked(data.selected);
        } catch { /* 忽略 */ }
      }, []);

      useEffect(() => {
        if (!snap || modelData) return;
        loadModelList();
      }, [snap, modelData, loadModelList]);

      const toggleModel = (id) => {
        setModelChecked((prev) => {
          const list = Array.isArray(prev) ? [...prev] : (modelData?.models || []).map((m) => m.id);
          return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
        });
      };

      const onSaveModels = async () => {
        setModelBusy(true); setErr(''); setNotice('');
        try {
          const list = Array.isArray(modelChecked) ? modelChecked : (modelData?.models || []).map((m) => m.id);
          await post('/config', { models: list });
          setNotice(`已保存：模型列表只显示 ${list.length} 个模型`);
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setModelBusy(false); }
      };
      const onLoadProvider = async () => {
        setProvBusy(true); setErr('');
        try {
          const res = await fetch(API + '/provider/models', { headers: { Accept: 'application/json' } });
          setProv(await res.json());
        } catch (e) { setErr(String(e?.message || e)); } finally { setProvBusy(false); }
      };

      // ── 悬浮框样式（自定义背景图 + 毛玻璃，与 surfcore-usage 一致）──
      const styleCfg = snap?.style || {};
      const [styleForm, setStyleForm] = useState(null);
      useEffect(() => {
        if (styleForm || !snap) return;
        setStyleForm({
          theme: styleCfg.theme || 'light',
          background: styleCfg.background || '',
          cardOpacity: Number.isFinite(Number(styleCfg.opacity)) ? Number(styleCfg.opacity) : 0.2,
          cardBlur: Number.isFinite(Number(styleCfg.blur)) ? Number(styleCfg.blur) : 6,
          accentColor: styleCfg.accent || '',
        });
      }, [snap, styleForm, styleCfg.theme, styleCfg.background, styleCfg.opacity, styleCfg.blur, styleCfg.accent]);
      const formStyle = styleForm || {
        theme: 'light', background: '', cardOpacity: 0.2, cardBlur: 6, accentColor: '',
      };
      const setStyle = (patch) => { setStyleForm({ ...formStyle, ...patch }); setNotice(''); };
      const onSaveStyle = async () => {
        setBusy('style'); setErr(''); setNotice('');
        try {
          const data = await post('/config', {
            theme: formStyle.theme,
            cardOpacity: Number(formStyle.cardOpacity),
            cardBlur: Number(formStyle.cardBlur),
            accentColor: formStyle.accentColor,
          });
          if (!data.ok) setErr(String(data.error || '保存失败'));
          else { setNotice('卡片样式已保存，立即生效'); await load(); }
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };
      const onPickBackground = async (ev) => {
        const file = ev?.target?.files?.[0];
        if (!file) return;
        if (file.size > 16 * 1024 * 1024) { setErr('图片不能超过 16MB'); return; }
        setBusy('bg'); setErr(''); setNotice('正在上传背景图…');
        try {
          const buf = await file.arrayBuffer();
          const res = await fetch(API + '/background', {
            method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: buf,
          });
          const data = await res.json();
          if (data.ok) {
            setStyleForm({ ...formStyle, background: data.background || '' });
            setNotice('背景图已上传（点「预览卡片」看效果）');
          } else setErr('上传失败：' + String(data.error || res.status));
        } catch (e) { setErr(String(e?.message || e)); } finally {
          setBusy('');
          if (ev?.target) { try { ev.target.value = ''; } catch { /* 忽略 */ } }
        }
      };
      const onRemoveBackground = async () => {
        setBusy('bg'); setErr(''); setNotice('');
        try {
          const res = await fetch(API + '/background', { method: 'DELETE' });
          const data = await res.json();
          if (data.ok) {
            setStyleForm({ ...formStyle, background: '' });
            setNotice('已清除背景图');
          } else setErr('清除失败：' + String(data.error || res.status));
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      // ── QQ 内查询（复用 surfcore 的 OneBot 连接）──
      const qq = snap?.qq || {};
      const [qqForm, setQqForm] = useState(null);
      const [cardImg, setCardImg] = useState('');
      const [cardBusy, setCardBusy] = useState(false);
      useEffect(() => {
        if (qqForm || !snap) return;
        setQqForm({ enabled: !!qq.enabled, cmdUsage: qq.cmdUsage || 'tokenrs', cmdClaim: qq.cmdClaim || 'tokenrsclaim' });
      }, [snap, qqForm, qq.enabled, qq.cmdUsage, qq.cmdClaim]);
      const qqState = qqForm || { enabled: !!qq.enabled, cmdUsage: qq.cmdUsage || 'tokenrs', cmdClaim: qq.cmdClaim || 'tokenrsclaim' };
      const setQq = (patch) => setQqForm({ ...qqState, ...patch });
      const onToggleQq = async () => {
        setBusy('qq'); setErr(''); setNotice('');
        try {
          const next = { ...qqState, enabled: !qqState.enabled };
          const data = await post('/config', { qq: next });
          if (!data.ok) setErr(String(data.error || '保存失败'));
          else setNotice(next.enabled ? '已开启 QQ 内查询用量' : '已关闭 QQ 内查询用量');
          setQqForm(next);
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };
      const onSaveQqCmds = async () => {
        setBusy('qqcmd'); setErr(''); setNotice('');
        try {
          const data = await post('/config', { qq: { ...qqState, enabled: qqState.enabled } });
          if (!data.ok) setErr(String(data.error || '保存失败'));
          else setNotice('QQ 命令已保存');
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      // 预览卡片：静态 GET 一次 /qq/preview，把 base64 直接塞进 <img>
      const onPreviewCard = async () => {
        setCardBusy(true); setErr(''); setNotice('');
        try {
          const res = await fetch(API + '/qq/preview', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              background: formStyle.background, theme: formStyle.theme,
              cardOpacity: Number(formStyle.cardOpacity), cardBlur: Number(formStyle.cardBlur),
              accentColor: formStyle.accentColor,
            }),
          });
          const data = await res.json();
          if (data && data.image) setCardImg('data:image/png;base64,' + data.image);
          else if (data && data.text) setNotice('出图失败，已回退文本：' + String(data.text).split('\n')[0]);
          else setErr('预览失败：' + String((data && data.error) || '没有返回图片'));
        } catch (e) { setErr(String(e?.message || e)); } finally { setCardBusy(false); }
      };

      const onAddKey = async () => {
        setBusy('addkey'); setErr(''); setNotice('');
        try {
          const data = await post('/keys', { action: 'add', label: keyForm.label, key: keyForm.key });
          if (data.ok) { setNotice('已添加 API key'); setKeyForm({ label: '', key: '' }); }
          else setErr(String(data.error || '添加失败'));
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onRemoveKey = async (id) => {
        if (pendingRemove !== 'key:' + id) { setPendingRemove('key:' + id); return; }
        setPendingRemove(''); setBusy('rmkey:' + id); setErr(''); setNotice('');
        try {
          const data = await post('/keys', { action: 'remove', id });
          if (!data.ok) setErr(String(data.error || '删除失败'));
          else setNotice('已移除 API key');
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onAddAccount = async () => {
        setBusy('addacc'); setErr(''); setNotice('');
        try {
          const data = await post('/accounts', { action: 'add', label: accForm.label, username: accForm.username, password: accForm.password, claimAt: accForm.claimAt || '' });
          if (data.ok) { setNotice('账号已添加并登录成功'); setAccForm({ label: '', username: '', password: '', claimAt: '' }); }
          else setErr(String(data.error || '添加失败'));
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onRemoveAccount = async (id) => {
        if (pendingRemove !== 'acc:' + id) { setPendingRemove('acc:' + id); return; }
        setPendingRemove(''); setBusy('rmacc:' + id); setErr(''); setNotice('');
        try {
          const data = await post('/accounts', { action: 'remove', id });
          if (!data.ok) setErr(String(data.error || '删除失败'));
          else setNotice('账号已移除');
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onSetClaimAt = async (id, value) => {
        setBusy('claimat:' + id); setErr(''); setNotice('');
        try {
          const data = await post('/accounts', { action: 'claimAt', id, claimAt: value });
          if (!data.ok) setErr(String(data.error || '保存失败'));
          else setNotice(data.claimAt ? `已设为每天 ${data.claimAt} 自动领取` : '已改为不限时（能领就领）');
          setClaimDraft((d) => { const n = { ...d }; delete n[id]; return n; });
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onClaim = async (accountId) => {
        setBusy(accountId || 'all'); setErr(''); setNotice('');
        try {
          const data = await post('/claim', accountId ? { accountId } : {});
          if (data.snapshot) setSnap(data.snapshot);
          const results = data.results || [];
          if (data.ok) {
            setNotice(results.filter((r) => r.ok).map((r) => `${r.account}：领取成功`).join('；'));
          } else {
            const failed = results.find((r) => !r.ok);
            if (failed && failed.code === 'not_claimable') setNotice(`${failed.account}：${failed.reason || '今天已经领过了'}`);
            else setErr(failed ? `${failed.account}：${failed.reason || failed.code}` : '没有可领取的账号');
          }
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      const onToggleAuto = async () => {
        setBusy('auto'); setErr(''); setNotice('');
        try {
          const data = await post('/config', { autoClaim: !autoOn });
          if (data.snapshot) setSnap(data.snapshot);
          setNotice(!autoOn ? '已开启自动领取' : '已关闭自动领取');
          await load();
        } catch (e) { setErr(String(e?.message || e)); } finally { setBusy(''); }
      };

      // 额度汇总：新快照直接带 quota；旧快照就按账号自己加一遍（每日 quota card 之和）
      const quotaTotal = Number(snap?.quota?.tokens) || accounts.reduce((s, a) => s + (Number(a.quotaTokens) || 0), 0);
      const quotaLeft = snap?.quota?.remainingTokens != null
        ? Number(snap.quota.remainingTokens)
        : accounts.reduce((s, a) => s + (a.remainingTokens == null ? Math.max(0, (Number(a.quotaTokens) || 0) - (Number(a.todayTokens) || 0)) : Number(a.remainingTokens)), 0);

      const metrics = h('div', { style: S.metrics },
        h(Metric, { label: '今日消耗（本机时区）', value: fmtTok(totals?.todayTokens), sub: `${fmtInt(totals?.todayCalls)} 次请求` }),
        h(Metric, { label: `${keys.length} 个 key 累计`, value: fmtTok(totals?.totalTokens), sub: `${fmtInt(totals?.calls)} 次请求` }),
        h(Metric, { label: '近 7 天', value: fmtTok((usage?.last7 || []).reduce((s, p) => s + (p.totalTokens || 0), 0)), sub: '合计 tokens' }),
        h(Metric, {
          label: '今日剩余 · DeepSeek-V4.1-flash',
          value: fmtTok(quotaLeft),
          sub: `${fmtTok(quotaTotal)} 额度 · ${accounts.length} 个账号`,
        }),
      );

      const chart = series.length ? h('div', { style: S.card },
        h('div', { style: S.cardTitle }, '最近 14 天用量（勾选模型 · 所有 key 汇总）'),
        h('div', { style: S.desc }, '按本机时区的自然日统计（每天 0 点分日）；只统计设置页勾选的模型，数据来自 tokenrs 的小时级用量，聚合到本机时区。'),
        h('div', { style: S.bars },
          series.map((p, i) => {
            const pct = (p.totalTokens || 0) / maxBar;
            return h('div', { key: p.date || i, style: S.barWrap, title: `${p.date}\n${fmtInt(p.totalTokens)} tokens / ${fmtInt(p.calls)} 次` },
              h('div', { style: { width: '100%', minHeight: 2, height: Math.max(2, Math.round(pct * 74)) + 'px', background: p.totalTokens > 0 ? BRAND : SURFACE2, borderRadius: 4, opacity: p.totalTokens > 0 ? 0.35 + 0.65 * pct : 1 } }),
              h('div', { style: S.barDay }, (p.date || '').slice(5)),
            );
          }),
        ),
      ) : null;

      const providerRoute = snap?.config?.provider?.route || 'tokenrs-account';
      const providerRegistered = !!snap?.config?.provider?.registered;
      const providerCard = h('div', { style: S.card },
        h('div', { style: S.between },
          h('div', { style: { flex: '1 1 320px' } },
            h('div', { style: S.cardTitle }, '模型提供商'),
            h('div', { style: S.desc },
              '已把 tokenrs 注册成 DSH 的模型提供商 ' + providerRoute + '：在模型选择里选它，就用这个插件里账号的 API key 调用；某个账号额度用完会自动换下一个账号。'),
          ),
          h('div', { style: S.row },
            h('span', { style: { ...S.chip, color: providerRegistered ? OK : WARN } }, providerRegistered ? '已注册' : '未注册'),
            h('button', { style: S.ghostSmall, disabled: provBusy, onClick: onLoadProvider }, provBusy ? '读取中…' : '查看模型目录'),
          ),
        ),
        prov ? h('div', { style: { marginTop: 12 } },
          h('div', { style: S.listSub },
            `共 ${prov.count || 0} 个模型` + (prov.models?.length ? '，例如：' + prov.models.slice(0, 6).map((m) => m.name).join('、') : '')),
          h('div', { style: S.listSub }, '目录来自 tokenrs /api/v1/catalog/models（按账号登录态拉取）。'),
        ) : null,
      );

      const allModelIds = (modelData?.models || []).map((m) => m.id);
      const checkedIds = Array.isArray(modelChecked) ? modelChecked : allModelIds;
      const modelCard = h('div', { style: S.card },
        h('div', { style: S.between },
          h('div', { style: { flex: '1 1 320px' } },
            h('div', { style: S.cardTitle }, '模型列表（勾选显示）'),
            h('div', { style: S.desc }, '只显示勾选的模型；不勾选的不会出现在 DSH 的模型选择器里，用量面板也不会统计它们的调用。全部不勾选等于隐藏这个提供商。'),
          ),
          h('div', { style: S.row },
            h('span', { style: S.chip }, `已选 ${checkedIds.length}/${allModelIds.length || '—'}`),
            h('button', { style: S.ghostSmall, disabled: modelBusy, onClick: onSaveModels }, modelBusy ? '保存中…' : '保存勾选'),
            h('button', { style: S.ghostSmall, onClick: () => setModelOpen((v) => !v) }, modelOpen ? '收起列表' : '展开列表'),
          ),
        ),
        !modelOpen
          ? h('div', { style: { ...S.listSub, marginTop: 8 } }, `列表已收起 · 已选 ${checkedIds.length}/${allModelIds.length || '—'} 个模型`)
          : modelData?.models?.length
          ? h('div', { style: { marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 } },
              modelData.models.map((m) => h('label', { key: m.id, style: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '6px 8px', borderRadius: 8, background: SURFACE2 } },
                h('input', {
                  type: 'checkbox', checked: checkedIds.includes(m.id),
                  onChange: () => toggleModel(m.id),
                  style: { width: 16, height: 16, accentColor: BRAND, cursor: 'pointer' },
                }),
                h('span', { style: { fontSize: '1em', color: FONT } }, m.id),
                h('span', { style: { fontSize: '.85em', color: SUB } },
                  [m.vendor, m.contextWindow ? Math.round(m.contextWindow / 1000) + 'K 上下文' : '', (m.modalities || []).join('/')].filter(Boolean).join(' · ')),
              )),
            )
          : h('div', { style: S.desc }, '还没有读取到模型目录（需要至少一个账号能登录）。'),
      );

      const keyRows = keys.length ? keys.map((k) => h('div', { key: k.id, style: S.listRow },
        h('div', { style: S.listMain },
          h('div', { style: S.listName },
            k.account || k.label || k.masked,
            h('span', { style: S.chip }, k.account ? (k.label || k.masked) : k.masked),
            k.ok ? null : h('span', { style: { ...S.chip, color: ERR, borderColor: ERR } }, '拉取失败'),
          ),
          h('div', { style: S.listSub }, k.ok
            ? `${fmtInt(k.total?.calls)} 次请求 · 累计 ${fmtInt(k.total?.totalTokens)} tokens · 活跃 ${k.total?.activeDays || 0} 天 · ¥${(k.total?.cost || 0).toFixed(3)}`
            : String(k.error || '')),
        ),
        h('div', { style: { textAlign: 'right' } },
          h('div', { style: S.num }, fmtTok(k.today?.totalTokens)),
          h('div', { style: S.numLabel }, '今日'),
        ),
        h('button', { style: S.ghostSmall, disabled: busy === 'rmkey:' + k.id, onClick: () => onRemoveKey(k.id) },
          pendingRemove === 'key:' + k.id ? '确认移除？' : '移除'),
      )) : h('div', { style: S.desc }, '还没有添加 API key。tokenrs 的用量接口可以直接用 API key 当 Bearer 调用，所以多个 key 可以一起统计。');

      const providerBlock = h('div', { style: { display: 'flex', flexDirection: 'column', gap: 16 } }, providerCard, modelCard);

      const accountRows = accounts.length ? accounts.map((a) => {
        const isClaimable = !!a.claimable;
        const chip = !a.ok
          ? h('span', { style: { ...S.chip, color: ERR, borderColor: ERR } }, '连接失败')
          : isClaimable
            ? h('span', { style: { ...S.chip, color: OK, borderColor: OK } }, '● 今天可领取')
            : a.claimedToday > 0
              ? h('span', { style: { ...S.chip, color: SUB } }, '今日已领取')
              : h('span', { style: { ...S.chip, color: WARN, borderColor: WARN } }, '暂不可领');
        const resetIn = a.nextResetAt ? fmtCountdown(Date.parse(a.nextResetAt) - now) : '—';
        const [remainTxt, quotaTxt] = fmtTokPair(a.remainingTokens, a.quotaTokens || 0);
        return h('div', { key: a.id, style: { ...S.listRow, alignItems: 'flex-start', flexWrap: 'wrap' } },
          h('div', { style: S.listMain },
            h('div', { style: S.listName }, a.username || a.label, chip,
              a.gatesPending?.length ? h('span', { style: S.chip }, '待完成：' + a.gatesPending.join('、')) : null,
              a.lastError ? h('span', { style: { ...S.chip, color: ERR, borderColor: ERR } }, a.lastError) : null,
            ),
            h('div', { style: S.listSub },
              a.ok
                ? `今日 ${a.claimedToday}/${a.dailyLimit ?? '—'} · 下次重置 ${fmtDT(a.nextResetAt)}（${resetIn}）· 剩余 ${a.remainingTokens == null ? '—' : remainTxt} / ${quotaTxt}`
                : `登录/查询失败${a.error ? '：' + a.error : ''}`),
            h('div', { style: S.listSub },
              a.apiKey?.ready
                ? `模型 key：${a.apiKey.masked}（已就绪）`
                : '模型 key：未创建（第一次用到模型或重新保存账号时自动创建）'),
            a.lastClaim ? h('div', { style: S.listSub },
              `上次领取：${a.lastClaim.ok ? '成功' : '失败' + (a.lastClaim.reason ? '（' + a.lastClaim.reason + '）' : '')} · ${fmtDT(a.lastClaim.time)}`) : null,
            h('div', { style: { ...S.row, marginTop: 7 } },
              h('span', { style: S.numLabel }, '每日领取时刻'),
              h('input', {
                style: S.timeInput,
                type: 'time',
                value: claimDraft[a.id] !== undefined ? claimDraft[a.id] : (a.claimAt || ''),
                onChange: (e) => setClaimDraft((d) => ({ ...d, [a.id]: e.target.value })),
              }),
              h('button', {
                style: S.ghostSmall,
                disabled: busy === 'claimat:' + a.id,
                onClick: () => onSetClaimAt(a.id, claimDraft[a.id] !== undefined ? claimDraft[a.id] : (a.claimAt || '')),
              }, busy === 'claimat:' + a.id ? '保存中…' : '保存'),
              a.claimAt ? h('button', {
                style: S.ghostSmall,
                disabled: busy === 'claimat:' + a.id,
                onClick: () => onSetClaimAt(a.id, ''),
              }, '清除（不限时）') : null,
              h('span', { style: S.numLabel }, claimWindowText(a)),
            ),
          ),
          h('button', { style: S.btnSmall, disabled: !!busy, onClick: () => onClaim(a.id) },
            busy === a.id ? '领取中…' : '领取'),
          h('button', { style: S.ghostSmall, disabled: busy === 'rmacc:' + a.id, onClick: () => onRemoveAccount(a.id) },
            pendingRemove === 'acc:' + a.id ? '确认移除？' : '移除'),
        );
      }) : h('div', { style: S.desc }, '还没有添加 tokenrs 账号。领取每日免费额度（DeepSeek-V4.1-flash）必须用账号登录，API key 不行；多个账号会依次领取。');

      return h('div', { style: { ...S.wrap, colorScheme: detectColorScheme() } },
        h('div', { style: S.head }, 'tokenrs 用量与每日领取'),
        h('div', { style: S.hint },
          '用量按 API key 统计（可添加多个 key 一起汇总），只统计上面勾选的模型；每日免费额度（DeepSeek-V4.1-flash，tokenrs 当前发放 1 亿+ tokens）要用账号登录才能领取，可添加多个账号。插件每 '
          + (snap?.auto?.checkEveryMin || 5) + ' 分钟检查一次额度，可领就自动领取。',
        ),
        loading ? h('div', { style: S.desc }, '加载中…') : null,

        !loading ? h('div', null,
          h('div', { style: S.sectionTitle }, '用量 · 按 API key 统计'),
          metrics,
          chart,
          providerBlock,
          h('div', { style: S.card },
            h('div', { style: S.cardTitle }, 'API keys'),
            h('div', { style: S.desc, marginBottom: 10 }, '用量接口接受 API key 作为 Bearer，添加后立即开始统计；同一个 key 不要重复添加。'),
            h('div', { style: S.formRow },
              h('div', null, h('label', { style: S.label }, '备注名（可选）'), h('input', {
                style: S.input, value: keyForm.label, placeholder: '例如 tokenrs / tokenrs-2',
                onChange: (e) => setKeyForm({ ...keyForm, label: e.target.value }),
              })),
              h('div', null, h('label', { style: S.label }, 'API key'), h('input', {
                style: S.input, value: keyForm.key, placeholder: 'sk-…', type: 'password',
                onChange: (e) => setKeyForm({ ...keyForm, key: e.target.value }),
                onKeyDown: (e) => { if (e.key === 'Enter') onAddKey(); },
              })),
              h('button', { style: S.btn, disabled: busy === 'addkey', onClick: onAddKey }, busy === 'addkey' ? '验证中…' : '添加并统计'),
            ),
            keys.length ? h('div', { style: { marginTop: 14 } }, keyRows) : null,
          ),

          h('div', { style: S.sectionTitle }, '领取 · 按账号登录'),
          h('div', { style: S.card },
            h('div', { style: S.between },
              h('div', null,
                h('div', { style: S.cardTitle }, '每日额度'),
                h('div', { style: S.desc },
                  `每日 DeepSeek-V4.1-flash 免费额度（以 tokenrs 实际发放为准，目前 1 亿+ tokens）的 quota card，每天重置一次${snap?.nextResetAt ? '；下次重置 ' + fmtDT(snap.nextResetAt) + '（' + fmtCountdown(resetMs) + '）' : ''}。`),
              ),
              h('div', { style: S.row },
                h('button', { style: autoOn ? S.ghostOn : S.ghost, disabled: !!busy, onClick: onToggleAuto }, autoOn ? '自动领取：开' : '自动领取：关'),
                h('button', { style: S.btnSmall, disabled: !!busy, onClick: () => onClaim() },
                  busy === 'all' ? '领取中…' : `全部领取${claimableIds.length ? '（' + claimableIds.length + '）' : ''}`),
                h('button', { style: S.ghostSmall, onClick: () => setAccountsOpen((v) => !v) },
                  accountsOpen ? '收起账号' : `展开账号（${accounts.length}）`),
              ),
            ),
            accounts.length
              ? (accountsOpen ? h('div', { style: { marginTop: 14 } }, accountRows) : null)
              : h('div', { style: { ...S.desc, marginTop: 10 } }, '还没有添加账号。'),
            h('div', { style: { ...S.formRow2, gridTemplateColumns: '1fr 1.2fr 1.2fr .7fr auto', marginTop: 16, paddingTop: 14, borderTop: '1px solid ' + BORDER } },
              h('div', null, h('label', { style: S.label }, '备注名（可选）'), h('input', {
                style: S.input, value: accForm.label, placeholder: '例如 主号',
                onChange: (e) => setAccForm({ ...accForm, label: e.target.value }),
              })),
              h('div', null, h('label', { style: S.label }, '用户名 / 邮箱'), h('input', {
                style: S.input, value: accForm.username, placeholder: 'tokenrs 用户名',
                onChange: (e) => setAccForm({ ...accForm, username: e.target.value }),
              })),
              h('div', null, h('label', { style: S.label }, '密码'), h('input', {
                style: S.input, type: 'password', value: accForm.password, placeholder: 'tokenrs 密码',
                onChange: (e) => setAccForm({ ...accForm, password: e.target.value }),
                onKeyDown: (e) => { if (e.key === 'Enter') onAddAccount(); },
              })),
              h('div', null, h('label', { style: S.label }, '领取时刻（可选）'), h('input', {
                style: S.input, type: 'time', value: accForm.claimAt || '',
                onChange: (e) => setAccForm({ ...accForm, claimAt: e.target.value }),
              })),
              h('button', { style: S.btn, disabled: busy === 'addacc', onClick: onAddAccount }, busy === 'addacc' ? '登录中…' : '添加账号'),
            ),
            h('div', { style: S.desc }, '账号密码只保存在本机 ~/.dsh/plugins/.data/dsh-tokenrs/config.json，用于换取 access_token（15 分钟自动续期）。'),
          ),

          h('div', { style: S.sectionTitle }, '卡片样式 · 毛玻璃'),
          h('div', { style: S.card },
            h('div', { style: S.between },
              h('div', null,
                h('div', { style: S.cardTitle }, 'QQ 用量卡片外观'),
                h('div', { style: S.desc }, '自定义背景图 + 毛玻璃模糊，浅/深主题都可读。改完点「预览卡片」看效果，满意后点「保存样式」。'),
              ),
              h('button', { style: S.btnSmall, disabled: busy === 'style', onClick: onSaveStyle },
                busy === 'style' ? '保存中…' : '保存样式'),
            ),
            h('div', { style: { ...S.row, marginTop: 12 } },
              h('div', { style: { flex: '1 1 200px' } },
                h('label', { style: S.label }, '主题'),
                h('select', { style: S.select, value: formStyle.theme, onChange: (e) => setStyle({ theme: e.target.value }) },
                  h('option', { value: 'light' }, '浅色毛玻璃（默认，深色字）'),
                  h('option', { value: 'dark' }, '深色毛玻璃（夜间用）'))),
            ),
            h('div', { style: { ...S.row, marginTop: 12 } },
              h('div', { style: { flex: '1 1 260px' } },
                h('label', { style: S.label }, '背景图'),
                h('input', {
                  type: 'file', accept: 'image/*', style: { ...S.input, padding: '6px', fontSize: 12 },
                  disabled: busy === 'bg', onChange: onPickBackground,
                }),
                h('div', { style: S.desc }, formStyle.background
                  ? '当前：' + formStyle.background
                  : '上传一张图铺满并模糊作为毛玻璃底（PNG/JPG/WebP/GIF/BMP，≤16MB）。不传则用内置默认壁纸。'),
                formStyle.background
                  ? h('button', { style: S.ghostSmall, disabled: busy === 'bg', onClick: onRemoveBackground }, '清除背景图')
                  : null,
              ),
            ),
            h('div', { style: { ...S.rangeRow, marginTop: 12 } },
              h('span', { style: S.rangeLabel }, '不透明度'),
              h('input', {
                type: 'range', min: '0.2', max: '1', step: '0.02', style: S.range,
                value: Number(formStyle.cardOpacity), onChange: (e) => setStyle({ cardOpacity: Number(e.target.value) }),
              }),
              h('span', { style: S.rangeVal }, Math.round(Number(formStyle.cardOpacity) * 100) + '%')),
            h('div', { style: S.rangeRow },
              h('span', { style: S.rangeLabel }, '毛玻璃模糊'),
              h('input', {
                type: 'range', min: '0', max: '24', step: '1', style: S.range,
                value: Number(formStyle.cardBlur), onChange: (e) => setStyle({ cardBlur: Number(e.target.value) }),
              }),
              h('span', { style: S.rangeVal }, Number(formStyle.cardBlur) + ' px')),
            h('div', { style: { ...S.row, marginTop: 6 } },
              h('div', null,
                h('label', { style: S.label }, '强调色（留空用主题默认）'),
                h('input', {
                  type: 'color', style: { ...S.select, width: 76, height: 36, padding: '3px 5px' },
                  value: formStyle.accentColor || '#6c5ce7',
                  onChange: (e) => setStyle({ accentColor: e.target.value }),
                }),
                formStyle.accentColor
                  ? h('button', { style: S.ghostSmall, onClick: () => setStyle({ accentColor: '' }) }, '用默认')
                  : null,
              ),
            ),
          ),

          h('div', { style: S.sectionTitle }, 'QQ 内查询'),
          h('div', { style: S.card },
            h('div', { style: S.between },
              h('div', null,
                h('div', { style: S.cardTitle }, 'QQ 内查询用量'),
                h('div', { style: S.desc }, '需要先安装 surfcore：本插件直接复用 surfcore 已经配好的 OneBot 连接（snowluma 段）和主人 QQ，不单独连机器人。'),
                h('div', { style: S.desc },
                  qq.available === false
                    ? '没检测到 surfcore 的连接配置（surfcore/config.json 的 snowluma 段），先让 surfcore 把 QQ 桥接跑起来。'
                    : (qq.connected ? '机器人连接：已连接' : '机器人连接：未连接（检查 surfcore / SnowLuma 的 OneBot 是否在线）')),
              ),
              h('button', { style: qqState.enabled ? S.ghostOn : S.ghost, disabled: busy === 'qq', onClick: onToggleQq },
                busy === 'qq' ? '保存中…' : (qqState.enabled ? 'QQ 内查询：开' : 'QQ 内查询：关')),
            ),
            qqState.enabled ? h('div', { style: { marginTop: 14, paddingTop: 12, borderTop: '1px solid ' + BORDER } },
              h('div', { style: S.formRow2 },
                h('div', null, h('label', { style: S.label }, '查询用量命令'), h('input', {
                  style: S.input, value: qqState.cmdUsage, placeholder: 'tokenrs',
                  onChange: (e) => setQq({ cmdUsage: e.target.value }),
                })),
                h('div', null, h('label', { style: S.label }, '领取额度命令'), h('input', {
                  style: S.input, value: qqState.cmdClaim, placeholder: 'tokenrsclaim',
                  onChange: (e) => setQq({ cmdClaim: e.target.value }),
                })),
                h('button', { style: S.btn, disabled: busy === 'qqcmd', onClick: onSaveQqCmds },
                  busy === 'qqcmd' ? '保存中…' : '保存命令'),
              ),
              h('div', { style: { ...S.desc, marginTop: 8 } },
                `用法：QQ 里给机器人发 /${qqState.cmdUsage} 出用量图（后面加 refresh 强制刷新，只统计勾选的模型）；发 /${qqState.cmdClaim} 领取每日 DeepSeek-V4.1-flash 免费额度。只响应 surfcore 里配置的主人 QQ。`),
            ) : null,
            h('div', { style: { ...S.row, marginTop: 12 } },
              h('button', { style: S.ghostSmall, disabled: cardBusy, onClick: onPreviewCard },
                cardBusy ? '生成中…' : '预览卡片'),
              h('div', { style: S.desc }, '不经过 QQ，直接看机器人会发出去的那张图。'),
            ),
            cardImg ? h('div', { style: { marginTop: 12 } },
              h('img', { src: cardImg, alt: 'tokenrs 用量卡片预览', style: { width: '100%', maxWidth: 720, borderRadius: 12, display: 'block' } }),
            ) : null,
          ),

          notice ? h('div', { style: S.okMsg }, notice) : null,
          err ? h('div', { style: S.err }, err) : null,
          // 底部持久展示所有账号的自动领取时刻（有几个号就显示几个，不再只显示刚设置的那一个）
          accounts.length ? h('div', { style: { ...S.card, marginTop: 16 } },
            h('div', { style: S.cardTitle }, '自动领取时刻 · 全部账号'),
            accounts.map((a) => h('div', { key: a.id, style: { ...S.listSub, marginTop: 5 } },
              `${a.username || a.label || '账号'}：${a.claimAt ? '已设为每天 ' + a.claimAt + ' 自动领取' : '不限时（能领就领）'}`,
            )),
          ) : null,
          h('div', { style: { fontSize: 12, color: SUB, marginTop: 18, paddingTop: 12, borderTop: '1px solid ' + BORDER } },
            `用量更新于 ${fmtDT(usage?.updatedAt)} · 数据目录 ~/.dsh/plugins/.data/dsh-tokenrs`,
          ),
        ) : null,
      );
    }


    const hasClassComponent = typeof React.Component === 'function';
    let SectionBoundary = null;
    if (hasClassComponent) {
      SectionBoundary = class extends React.Component {
        constructor(props) { super(props); this.state = { err: null }; }
        static getDerivedStateFromError(e) { return { err: e }; }
        componentDidCatch(e, info) {
          try {
            fetch(API + '/client-error', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ message: String(e && e.message || e), stack: String(e && e.stack || ''), info: String(info && info.componentStack || '') }),
            });
          } catch { /* 忽略 */ }
        }
        render() {
          if (this.state.err) {
            return h('div', { style: { ...S.card, borderColor: ERR } },
              h('div', { style: { ...S.cardTitle, color: ERR } }, 'tokenrs 面板出错'),
              h('pre', { style: { fontSize: 11, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: SUB, margin: '6px 0 0' } },
                String((this.state.err && this.state.err.stack) || this.state.err)));
          }
          return this.props.children;
        }
      };
    }

    function Section() {
      if (!SectionBoundary) return h(SectionInner);
      return h(SectionBoundary, null, h(SectionInner));
    }

    return {
      inject: ['slots'],
      apply: function (ctx) {
        ctx.effect(
          function () {
            return ctx.slots.inject('settings.section', function () {
              return ctx.slots.register(
                { name: 'settings.section', id: 'dsh-tokenrs', order: 10, label: function () { return 'tokenrs 用量'; } },
                Section,
              );
            }, 'dsh-tokenrs: settings section');
          },
          'dsh-tokenrs: settings section',
        );
      },
    };
  },
});
