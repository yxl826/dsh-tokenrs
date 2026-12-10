#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tokenrs 用量卡片渲染器（毛玻璃悬浮框 / frosted-glass floating-frame）。

架构移植自 SurfCore Usage 插件的 render.py：背景模糊 + 半透明磨砂面板 +
圆角悬浮框 + 投影高光，内容层保持 tokenrs 专属布局（今日大数字、累计、
近 N 日柱状趋势、按账号表格含领取 chip、底部页脚、按账号行数的动态高度）。

用法: python render_tokenrs.py <payload.json> <out.png>

payload:
{
  "date": "2026-12-10",
  "updatedAt": "2026-12-10 21:40:00",
  "baseUrl": "tokenrs.cc.cd",
  "totals": {todayTokens, todayCalls, todayCost, totalTokens, calls, cost, activeDays},
  "accounts": [{name, ok, todayTokens, totalTokens, remainingTokens,
                claimAt, claimWindow, claimable, claimedToday, claimed}, ...],
  "trend": [{day, tokens}, ...],
  "claim": {claimedCount, total, nextResetAt, autoClaim},
  "style": {
    "background": "file://…|http(s)://…|本地路径（留空用自带壁纸，再退回渐变）",
    "theme": "light|dark|aero-light|aero-dark|status-pro",
    "opacity": 0.2,      # 磨砂层最低厚度（深色主题有 0.68 的下限）
    "blur": 6,           # 背景模糊半径 0..24
    "accent": "#rrggbb"  # 覆盖主题强调色
  }
}
"""
import hashlib
import json
import os
import sys
import math
import urllib.request
from urllib.parse import urlparse, unquote

from PIL import Image, ImageDraw, ImageFont, ImageFilter

W = 720          # 卡片内容宽度
PAD = 40
OUT = 38         # 悬浮框外边距（背景露出的部分，越大悬浮感越强）
RADIUS = 30      # 悬浮框圆角

S = 2   # 超采样倍率：按 2 倍分辨率出图，手机端放大时不发虚、字边无锯齿
try:
    BOX = Image.Resampling.BOX
except AttributeError:
    BOX = Image.BOX

# 主题定义：低饱和灰蓝紫。panel 是毛玻璃上叠加的磨砂色，
# panel_alpha 越低越透（真毛玻璃靠背景模糊透出，不靠纯色盖住）。
# 只保留两套毛玻璃主题：深色 / 浅色。
THEMES = {
    # light = 默认主题（白色毛玻璃）：深色字压在亮色磨砂上，任何壁纸都读得清
    "light": {"tint": (236, 240, 246), "panel": (252, 253, 255), "text": (18, 24, 40), "sub": (58, 68, 94),
              "accent": (52, 88, 168), "track": (206, 214, 228), "panel_alpha": 0.55},
    # dark = 夜间主题：磨砂层加厚到 0.68，避免壁纸过亮时白字发灰
    "dark":  {"tint": (44, 46, 62), "panel": (30, 32, 46), "text": (255, 255, 255), "sub": (224, 229, 244),
              "accent": (176, 170, 240), "track": (100, 102, 128), "panel_alpha": 0.68},
}
# 兼容旧配置里残留的主题名
THEME_ALIASES = {
    "aero-dark": "dark",
    "aero-light": "light",
    "status-pro": "dark",
}

# tokenrs 专属语义色：按主题派生可读变体（浅色主题加深保对比）。
SEMANTIC_COLORS = {
    "light": {"accent2": (16, 124, 116), "good": (22, 140, 84), "warn": (158, 104, 12), "bad": (190, 48, 64)},
    "dark":  {"accent2": (64, 200, 190), "good": (86, 204, 140), "warn": (240, 186, 80), "bad": (232, 100, 116)},
}

# 默认配色（主题切换时由 main() 覆盖这些全局变量）。
BG = (18, 22, 34)
CARD = (30, 36, 54)
CARD2 = (38, 45, 66)
LINE = (52, 62, 88)
TEXT = (232, 238, 250)
SUB = (150, 162, 186)
ACCENT = (86, 156, 255)
ACCENT2 = (64, 200, 190)
GOOD = (86, 204, 140)
WARN = (240, 186, 80)
BAD = (232, 100, 116)
TRACK = (100, 102, 128)

# 跨平台中文字体候选（按优先级）；自动挑第一个存在的。
FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyh.ttc",       # 微软雅黑
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",     # 黑体
    "C:/Windows/Fonts/simsun.ttc",     # 宋体
    "C:/Windows/Fonts/msjh.ttc",       # 微软雅黑（繁）
    "C:/Windows/Fonts/segoeui.ttf",
    "/System/Library/Fonts/PingFang.ttc",   # macOS
    "/System/Library/Fonts/STHeiti Light.ttc",
    "/usr/share/fonts/truetype/wqy/wqy-microhei.ttc",  # Linux 文泉驿
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def _pick_font_files():
    normal = None
    bold = None
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            if normal is None:
                normal = p
            if bold is None and ("bd" in p.lower() or "bold" in p.lower() or "黑" in p):
                bold = p
    if normal is None:
        normal = FONT_CANDIDATES[0]
    if bold is None:
        bold = normal
    return normal, bold


_FONT_NORMAL, _FONT_BOLD = _pick_font_files()
_FONT_CACHE = {}


def font(size, bold=False):
    """字体缓存：同一 (size, bold) 只从磁盘加载一次（反复 truetype 很慢）。"""
    px = max(1, int(round(size * S)))
    key = (px, bool(bold))
    hit = _FONT_CACHE.get(key)
    if hit is not None:
        return hit
    f = None
    for p in ([_FONT_BOLD, _FONT_NORMAL] if bold else [_FONT_NORMAL]):
        try:
            f = ImageFont.truetype(p, px)
            break
        except Exception:
            continue
    if f is None:
        f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


class ScaledDraw:
    """把逻辑坐标（720 宽的那套）自动乘以 S 画到高清画布上。

    布局代码仍然全部用逻辑单位书写，textbbox / textlength 会再除回 S，
    所以居中/对齐这些计算不用改。
    """

    __slots__ = ("_d", "_s")

    def __init__(self, draw, s):
        self._d = draw
        self._s = s

    def _pt(self, xy):
        s = self._s
        if xy and isinstance(xy[0], (list, tuple)):
            return [(x * s, y * s) for (x, y) in xy]
        return (xy[0] * s, xy[1] * s)

    def _box(self, box):
        s = self._s
        return [box[0] * s, box[1] * s, box[2] * s, box[3] * s]

    def text(self, xy, text, **kw):
        return self._d.text(self._pt(xy), text, **kw)

    def textbbox(self, xy, text, **kw):
        bb = self._d.textbbox(self._pt(xy), text, **kw)
        s = self._s
        return (bb[0] / s, bb[1] / s, bb[2] / s, bb[3] / s)

    def textlength(self, text, **kw):
        try:
            return self._d.textlength(text, **kw) / self._s
        except Exception:
            return len(str(text)) * 8

    def line(self, xy, **kw):
        kw = dict(kw)
        if kw.get("width"):
            kw["width"] = int(round(kw["width"] * self._s))
        return self._d.line(self._pt(xy), **kw)

    def arc(self, box, **kw):
        kw = dict(kw)
        if kw.get("width"):
            kw["width"] = int(round(kw["width"] * self._s))
        return self._d.arc(self._box(box), **kw)

    def ellipse(self, box, **kw):
        kw = dict(kw)
        if kw.get("width"):
            kw["width"] = int(round(kw["width"] * self._s))
        return self._d.ellipse(self._box(box), **kw)

    def rectangle(self, box, **kw):
        kw = dict(kw)
        if kw.get("width"):
            kw["width"] = int(round(kw["width"] * self._s))
        return self._d.rectangle(self._box(box), **kw)

    def rounded_rectangle(self, box, **kw):
        kw = dict(kw)
        if kw.get("width"):
            kw["width"] = int(round(kw["width"] * self._s))
        if kw.get("radius"):
            kw["radius"] = int(round(kw["radius"] * self._s))
        return self._d.rounded_rectangle(self._box(box), **kw)


DEFAULT_BG_NAME = "大肥鱼竖屏壁纸.jpg"
DEFAULT_BG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", DEFAULT_BG_NAME)


def _blur_fast(img, radius, downscale=2):
    """低分辨率模糊再放大：高斯模糊是低频效果，半分辨率做几乎无差别，但快 3~4 倍。"""
    radius = float(radius)
    if radius <= 0:
        return img
    w, h = img.size
    ds = max(1, int(downscale))
    sw, sh = max(1, w // ds), max(1, h // ds)
    small = img.resize((sw, sh), Image.BILINEAR)
    small = small.filter(ImageFilter.GaussianBlur(max(0.5, radius / ds)))
    return small.resize((w, h), Image.BILINEAR)


_BG_CACHE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tmp", "bgcache")


def _bg_cache_key(spec, size, blur):
    s = str(spec or "")
    # 空 spec 会回落到 DEFAULT_BG：缓存键必须带上默认壁纸的 mtime/size，
    # 否则「先无壁纸缓存了渐变、后补上壁纸」会一直命中旧渐变。
    stamp_path = s
    if not s:
        stamp_path = DEFAULT_BG if os.path.exists(DEFAULT_BG) else ""
    stamp = ""
    if stamp_path and not stamp_path.lower().startswith(("http://", "https://")):
        p = stamp_path
        if p.lower().startswith("file://"):
            p = unquote(urlparse(p).path)
            if os.name == "nt" and p.startswith("/") and len(p) > 2 and p[2] == ":":
                p = p[1:]
        try:
            st = os.stat(p)
            stamp = f"{st.st_mtime_ns}:{st.st_size}"
        except Exception:
            stamp = "missing"
    raw = f"{s}|{stamp}|{size[0]}x{size[1]}|{blur}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:20]


def cached_background(spec, size, blur, theme):
    """返回 (底图 RGB, 已模糊 RGB)。命中磁盘缓存时直接读，跳过解码+缩放+模糊。"""
    key = _bg_cache_key(spec, size, blur) + "-" + theme
    try:
        os.makedirs(_BG_CACHE_DIR, exist_ok=True)
    except Exception:
        pass
    sharp_path = os.path.join(_BG_CACHE_DIR, key + "-s.png")
    blur_path = os.path.join(_BG_CACHE_DIR, key + "-b.png")

    if os.path.exists(sharp_path) and os.path.exists(blur_path):
        try:
            return Image.open(sharp_path).convert("RGB"), Image.open(blur_path).convert("RGB")
        except Exception:
            pass

    bg = load_background(spec, size)
    if bg is None:
        bg = make_gradient(size, theme)
    bg = bg.convert("RGB")
    blurred = bg.filter(ImageFilter.GaussianBlur(float(blur))) if blur > 0 else bg
    try:
        bg.save(sharp_path, "PNG", compress_level=0)
        blurred.save(blur_path, "PNG", compress_level=0)
    except Exception:
        pass
    return bg, blurred


def load_background(spec, size):
    """按 file:// / http(s):// / 本地路径加载背景，cover 铺满；失败返回 None。

    spec 为空（用户没上传背景图）时，回落到插件自带的「大肥鱼竖屏壁纸」。
    """
    s = str(spec).strip() if spec else ""
    if not s:
        # 没配背景 → 用自带壁纸；壁纸也缺才回落到渐变
        if os.path.exists(DEFAULT_BG):
            s = DEFAULT_BG
        else:
            return None
    tmp = None
    try:
        if s.lower().startswith("http://") or s.lower().startswith("https://"):
            req = urllib.request.Request(s, headers={"User-Agent": "Mozilla/5.0 TokenRS/1.0"})
            with urllib.request.urlopen(req, timeout=12) as resp:
                raw = resp.read(12 * 1024 * 1024)
            from io import BytesIO
            src = Image.open(BytesIO(raw))
        else:
            if s.lower().startswith("file://"):
                p = unquote(urlparse(s).path)
                if os.name == "nt" and p.startswith("/") and len(p) > 2 and p[2] == ":":
                    p = p[1:]
            else:
                p = s
            if not os.path.exists(p):
                return None
            src = Image.open(p)
            # 大图先让解码器降采样（JPEG 走 draft，能省掉大部分解码/缩放时间）
            try:
                src.draft("RGB", size)
            except Exception:
                pass
        src = src.convert("RGB")
        sw, sh = src.size
        tw, th = size
        scale = max(tw / sw, th / sh)
        nw, nh = max(1, int(sw * scale)), max(1, int(sh * scale))
        # 放大用 BILINEAR（反正还要模糊），缩小到一半以下用 BOX（精确 2x2 均值且最快）
        if nw >= sw:
            filt = Image.BILINEAR
        elif sw >= nw * 2:
            filt = Image.BOX
        else:
            filt = Image.BILINEAR
        src = src.resize((nw, nh), filt)
        left, top = (nw - tw) // 2, (nh - th) // 2
        return src.crop((left, top, left + tw, top + th))
    except Exception:
        return None
    finally:
        if tmp:
            try:
                os.unlink(tmp)
            except Exception:
                pass


def make_gradient(size, theme):
    """无自定义背景时生成柔和渐变底图（numpy 向量化，比逐像素循环快约 100 倍）。"""
    w, h = size
    tint = THEMES[theme]["tint"]
    base = tuple(max(0, min(255, int(c * 0.55))) for c in tint)
    hi = tuple(max(0, min(255, int(c * 0.95 + 12))) for c in tint)
    try:
        import numpy as np
        t = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]      # (h,1)
        base_a = np.array(base, dtype=np.float32)                     # (3,)
        hi_a = np.array(hi, dtype=np.float32)
        rows = base_a[None, :] * (1 - t) + hi_a[None, :] * t          # (h,3)
        arr = np.repeat(rows[:, None, :], w, axis=1)                  # (h,w,3)
        return Image.fromarray(arr.astype(np.uint8), "RGB")
    except Exception:
        pass
    # 兜底：纯色（不逐像素循环，避免卡顿）
    return Image.new("RGB", size, base)


def parse_hex_color(s, fallback):
    if not s:
        return fallback
    s = str(s).strip().lstrip("#")
    if len(s) == 6:
        try:
            return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))
        except Exception:
            return fallback
    return fallback


def compact(n):
    v = float(n or 0)
    if v >= 1e9:
        return "%.2fB" % (v / 1e9)
    if v >= 1e6:
        return "%.2fM" % (v / 1e6)
    if v >= 1e3:
        return "%.1fK" % (v / 1e3)
    return "%d" % round(v)


def compact_short(n):
    """柱状图下方的紧凑数值：100M / 39.7M / 980K"""
    v = float(n or 0)
    if v >= 1e9:
        return "%.1fB" % (v / 1e9)
    if v >= 1e8:
        return "%.0fM" % (v / 1e6)
    if v >= 1e6:
        return "%.1fM" % (v / 1e6)
    if v >= 1e3:
        return "%.0fK" % (v / 1e3)
    return "%d" % round(v)


def rounded(draw, box, r, fill):
    draw.rounded_rectangle(box, radius=r, fill=fill)


def text_w(draw, s, f):
    try:
        return draw.textlength(s, font=f)
    except Exception:
        return len(s) * 8


def text_right(draw, right, y, s, f, fill):
    """右对齐：把字符串贴到 right 这条竖线上（数字列用，长短不一也能对齐）。"""
    dr_w = text_w(draw, s, f)
    draw.text((right - dr_w, y), s, font=f, fill=fill)


def bar(draw, x, y, w, h, ratio, color):
    ratio = max(0.0, min(1.0, float(ratio or 0)))
    rounded(draw, (x, y, x + w, y + h), h // 2, CARD2)
    if ratio > 0:
        rounded(draw, (x, y, x + max(h, int(w * ratio)), y + h), h // 2, color)


def main():
    data = json.load(open(sys.argv[1], encoding="utf-8-sig"))
    out_path = sys.argv[2]

    t = data.get("totals") or {}
    accounts = data.get("accounts") or []
    trend = data.get("trend") or []
    claim = data.get("claim") or {}
    style = data.get("style") or {}

    # ---- 主题 ----
    global BG, CARD, CARD2, LINE, TEXT, SUB, ACCENT, ACCENT2, GOOD, WARN, BAD, TRACK
    theme_name = style.get("theme") or "light"
    theme_name = THEME_ALIASES.get(theme_name, theme_name)
    th = THEMES.get(theme_name) or THEMES["light"]
    theme_name = theme_name if theme_name in THEMES else "light"
    tint = th["tint"]
    panel_color = th["panel"]
    BG = tuple(max(0, min(255, int(c * 0.55))) for c in tint)
    CARD = tuple(max(0, min(255, int(c + 12))) for c in panel_color)
    CARD2 = tuple(max(0, min(255, int(c + 26))) for c in panel_color)
    WHITE = th["text"]
    SUB = th["sub"]
    ACCENT = parse_hex_color(style.get("accent"), th["accent"])
    TRACK = th["track"]
    LINE = TRACK
    sem = SEMANTIC_COLORS[theme_name]
    ACCENT2 = sem["accent2"]
    GOOD = sem["good"]
    WARN = sem["warn"]
    BAD = sem["bad"]
    TEXT = WHITE

    # 用户设置的不透明度是「最低磨砂厚度」的下限；深色主题必须更厚，
    # 否则亮壁纸把面板推亮、白字发灰读不清（浅色主题没有这个限制）。
    want_alpha = style.get("opacity")
    want_alpha = float(want_alpha) if want_alpha is not None else float(th["panel_alpha"])
    floor_alpha = 0.68 if theme_name == "dark" else 0.0
    panel_alpha = max(floor_alpha, want_alpha)
    panel_alpha = max(0.0, min(1.0, panel_alpha))
    blur = int(style.get("blur") if style.get("blur") is not None else 6)
    blur = max(0, min(24, blur))

    shown = accounts[:7]
    extra = max(0, len(accounts) - len(shown))
    # 高度按账号行数自适应（字号放大后行距/间距同步放大，保证页脚不被挤掉）
    H = 568 + 52 * len(shown) + (28 if extra else 0)

    # ---- 先在透明层上画内容（沿用原有坐标体系）----
    # 关键：透明层底色要用「面板色 + alpha 0」，不能用纯黑透明。
    # PIL 画抗锯齿字体时会把字形与底色混合，底色是黑就会在字边缘留下暗色毛刺。
    panel = Image.new("RGBA", (W * S, H * S), panel_color + (0,))
    dr = ScaledDraw(ImageDraw.Draw(panel), S)

    # 正文/数字整体加大并加粗：中文 Regular 在缩图后笔画会糊，Bold 才锐利
    f_title = font(34, True)
    f_big = font(50, True)
    f_num = font(26, True)
    f_body = font(20, True)
    f_sub = font(18, True)
    f_small = font(16, True)
    f_tiny = font(16, True)   # 趋势数值（原 12 非粗体）
    f_date = font(16, True)   # 趋势日期轴（原 11 非粗体）

    BX0, BW = PAD - 10, W - 2 * (PAD - 10)   # 块宽：比内容略宽，留内边距

    y = 30
    dr.text((PAD, y), "tokenrs 用量", font=f_title, fill=WHITE)
    tw = text_w(dr, "tokenrs 用量", f_title)
    dr.text((PAD + tw + 14, y + 12), data.get("date", ""), font=f_body, fill=SUB)
    url = str(data.get("baseUrl", "tokenrs"))
    uw = text_w(dr, url, f_sub)
    dr.text((W - PAD - uw, y + 10), url, font=f_sub, fill=SUB)
    y += 52

    # 今日大数字卡片
    rounded(dr, (PAD, y, W - PAD, y + 126), 16, CARD)
    dr.text((PAD + 24, y + 20), "今日消耗", font=f_sub, fill=SUB)
    dr.text((PAD + 24, y + 44), compact(t.get("todayTokens")), font=f_big, fill=ACCENT)
    nw = text_w(dr, compact(t.get("todayTokens")), f_big)
    dr.text((PAD + 24 + nw + 8, y + 70), "token", font=f_body, fill=SUB)
    dr.text((PAD + 24, y + 102), "%s 次调用 · 今日 ¥%.3f" % (t.get("todayCalls", 0), float(t.get("todayCost") or 0)),
            font=f_small, fill=SUB)

    # 右侧累计
    rx = W - PAD - 260
    dr.text((rx, y + 20), "累计消耗", font=f_sub, fill=SUB)
    dr.text((rx, y + 44), compact(t.get("totalTokens")), font=f_num, fill=WHITE)
    cw = text_w(dr, compact(t.get("totalTokens")), f_num)
    dr.text((rx + cw + 6, y + 54), "token", font=f_small, fill=SUB)
    dr.text((rx, y + 84), "%s 次 · ¥%.2f · %s 天" % (t.get("calls", 0), float(t.get("cost") or 0), t.get("activeDays", 0)),
            font=f_small, fill=SUB)
    y += 148

    # 趋势
    dr.text((PAD, y), "近 %d 日消耗" % len(trend), font=f_body, fill=WHITE)
    y += 30
    chart_h = 156
    cw_total = W - PAD * 2
    rounded(dr, (PAD, y, W - PAD, y + chart_h), 14, CARD)
    if trend:
        maxv = max([1.0] + [float(p.get("tokens") or 0) for p in trend])
        inner_x, inner_y = PAD + 18, y + 16
        inner_w = cw_total - 36
        bar_h = 88
        gap = 5
        bw = max(6.0, (inner_w - gap * (len(trend) - 1)) / len(trend))
        value_y = inner_y + bar_h + 10
        day_y = value_y + 20
        for i, p in enumerate(trend):
            v = float(p.get("tokens") or 0)
            r = v / maxv
            bx = inner_x + i * (bw + gap)
            bh = max(3, int(bar_h * r))
            is_last = i == len(trend) - 1
            rounded(dr, (bx, inner_y + bar_h - bh, bx + bw, inner_y + bar_h), 4, ACCENT if r > 0.02 else CARD2)
            # 柱状图下方写用量
            lbl = compact_short(v)
            lw = text_w(dr, lbl, f_tiny)
            dr.text((bx + bw / 2 - lw / 2, value_y), lbl, font=f_tiny, fill=ACCENT2 if is_last else SUB)
        # 日期：每天一格；字号变大后窄柱降级为只显示「日」，过窄则隔格显示，避免挤成一团
        for i, p in enumerate(trend):
            if bw < 26 and i % 2 == 1:
                continue
            lbl = str(p.get("day", ""))
            if bw < 52 and len(lbl) > 2:
                lbl = lbl[-2:]
            lw = text_w(dr, lbl, f_date)
            bx = inner_x + i * (bw + gap) + bw / 2 - lw / 2
            dr.text((max(PAD + 6, min(W - PAD - lw - 6, bx)), day_y), lbl, font=f_date, fill=SUB)
    else:
        dr.text((PAD + 18, y + 38), "暂无趋势数据", font=f_body, fill=SUB)
    y += chart_h + 26

    # 账号表
    claimed = int(claim.get("claimedCount") or 0)
    total_acc = int(claim.get("total") or 0)
    dr.text((PAD, y), "用量（按账号）", font=f_body, fill=WHITE)
    sub = "每日额度 %d/%d 已领取 · 下次重置 %s%s" % (
        claimed, total_acc, claim.get("nextResetAt", "—"), " · 自动" if claim.get("autoClaim") else "")
    sw = text_w(dr, sub, f_small)
    dr.text((W - PAD - sw, y + 4), sub, font=f_small, fill=SUB)
    y += 32

    # 表头（数字列右对齐到同一条边线，与下面的数据行严格对齐）
    col_today = PAD + 252
    col_total = PAD + 372
    col_remain = PAD + 500
    col_chip = W - PAD - 16
    dr.text((PAD + 16, y), "账号", font=f_small, fill=SUB)
    text_right(dr, col_today, y, "今日", f_small, SUB)
    text_right(dr, col_total, y, "累计", f_small, SUB)
    text_right(dr, col_remain, y, "今日剩余", f_small, SUB)
    text_right(dr, col_chip - 16, y, "领取", f_small, SUB)
    y += 30

    for a in shown:
        rounded(dr, (PAD, y, W - PAD, y + 46), 10, CARD)
        name = str(a.get("name", "账号"))
        while text_w(dr, name, f_body) > 160 and len(name) > 2:
            name = name[:-1]
        if not a.get("ok", True):
            dr.text((PAD + 16, y + 13), name, font=f_body, fill=BAD)
            text_right(dr, col_today, y + 14, "拉取失败", f_small, BAD)
        else:
            dr.text((PAD + 16, y + 13), name, font=f_body, fill=WHITE)
            text_right(dr, col_today, y + 14, compact(a.get("todayTokens")), f_body, ACCENT2)
            text_right(dr, col_total, y + 14, compact(a.get("totalTokens")), f_body, WHITE)
            remain = float(a.get("remainingTokens") or 0)
            text_right(dr, col_remain, y + 14, compact_short(remain), f_body, GOOD if remain > 0 else SUB)
        # 额度状态 chip：结合自定义领取时刻（未到点显示「待 HH:MM」，到点未领才显示「可领取」）
        win = a.get("claimWindow") or {}
        why = win.get("why", "")
        if why == "already":
            label, color = "已领取", GOOD
        elif why == "waiting":
            label, color = "待 " + str(a.get("claimAt") or ""), SUB
        elif a.get("claimable"):
            label, color = "可领取", WARN
        elif int(a.get("claimedToday") or 0) > 0 or a.get("claimed"):
            label, color = "已领取", GOOD
        else:
            label, color = "—", SUB
        lw = text_w(dr, label, f_small)
        cx = col_chip - 16 - lw - 8
        rounded(dr, (cx, y + 12, cx + lw + 16, y + 36), 11, CARD2)
        dr.text((cx + 8, y + 17), label, font=f_small, fill=color)
        y += 52

    if extra:
        dr.text((PAD + 16, y + 4), "…另有 %d 个账号" % extra, font=f_small, fill=SUB)

    # 底部
    foot = "更新于 %s" % data.get("updatedAt", "—")
    dr.text((PAD, H - 44), foot, font=f_small, fill=SUB)
    tip = "数据来自 tokenrs 网关 /api/v1/usage"
    tw2 = text_w(dr, tip, f_small)
    dr.text((W - PAD - tw2, H - 44), tip, font=f_small, fill=SUB)

    # ---- 合成悬浮框（整张画布也按 S 倍超采样，最后统一缩回）----
    CWS, CHS = (W + OUT * 2) * S, (H + OUT * 2) * S
    OUTS = OUT * S

    blocks = [(BX0, 10, BW, H - 20, 30)]

    # 背景只承载「模糊后的低频信息」，直接按 1/S 分辨率载入即可，
    # 省掉两次全画布（≈320 万像素）的重采样。
    HW_, HH_ = max(1, CWS // S), max(1, CHS // S)
    bg_small, frosted_small = cached_background(
        style.get("background"), (HW_, HH_), max(0, blur), theme_name
    )

    is_light = theme_name == "light"
    canvas = bg_small.resize((CWS, CHS), Image.BILINEAR).convert("RGBA")

    alpha = int(255 * panel_alpha)
    hi_alpha = 46 if is_light else 32

    # 1)+2) 投影与高光：在 1/4 分辨率上一起画（都是低频效果），最后只放大一次
    ds = 4
    lw, lh = max(1, CWS // ds), max(1, CHS // ds)
    light_layer = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
    ld = ImageDraw.Draw(light_layer)
    for (bx, by, bw_, bh, br) in blocks:
        # 投影
        ld.rounded_rectangle(
            [(OUTS + (bx + 1) * S) / ds, (OUTS + (by + 4) * S) / ds,
             (OUTS + (bx + bw_ + 1) * S) / ds, (OUTS + (by + bh + 4) * S) / ds],
            radius=(br * S) / ds, fill=(0, 0, 0, 46),
        )
        # 高光条（贴着面板顶部）
        ld.rounded_rectangle(
            [(OUTS + (bx + 3) * S) / ds, (OUTS + (by + 3) * S) / ds,
             (OUTS + (bx + bw_ - 4) * S) / ds, (OUTS + (by + min(bh - 4, 44)) * S) / ds],
            radius=(br * S) / ds, fill=(255, 255, 255, hi_alpha),
        )
    light_layer = light_layer.filter(ImageFilter.GaussianBlur(max(1.0, 9 * S / ds)))
    canvas = Image.alpha_composite(
        canvas, light_layer.resize((CWS, CHS), Image.BILINEAR)
    )

    # 3) 逐块贴毛玻璃
    for (bx, by, bw_, bh, br) in blocks:
        x0, y0 = OUTS + bx * S, OUTS + by * S
        sw, sh = bw_ * S, bh * S
        hx, hy = x0 // S, y0 // S
        hw, hh = max(1, sw // S), max(1, sh // S)
        piece = frosted_small.crop((hx, hy, hx + hw, hy + hh)).resize((sw, sh), Image.BILINEAR).convert("RGBA")

        tint_layer = Image.new("RGBA", (sw, sh), panel_color + (alpha,))
        piece = Image.alpha_composite(piece, tint_layer)

        block_mask = Image.new("L", (sw, sh), 0)
        ImageDraw.Draw(block_mask).rounded_rectangle(
            [0, 0, sw - 1, sh - 1], radius=br * S, fill=255
        )

        canvas.paste(piece, (x0, y0), block_mask)

    # 4) 贴文字/图形层（已是 S 倍分辨率）
    canvas.alpha_composite(panel, (OUTS, OUTS))

    # 5) 缩回逻辑尺寸，得到干净的抗锯齿边缘
    if S != 1:
        canvas = canvas.resize((W + OUT * 2, H + OUT * 2),
                               BOX if S == int(S) else Image.LANCZOS)

    canvas.convert("RGB").save(out_path, "PNG", compress_level=1)
    print("SAVED " + out_path)


if __name__ == "__main__":
    main()
