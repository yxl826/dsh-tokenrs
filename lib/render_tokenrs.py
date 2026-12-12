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
  },
  "device": {"cpu", "cores", "memTotal", "memUsed", "uptime", "os", "arch", "node"}  # 可选，底部设备信息
}

输出 PNG 与背景壁纸同宽高比（默认 1300×2311 → 720×1280），
内容排布更宽松，底部可带设备信息（和 SurfCore Usage 一致）。
"""
import hashlib
import json
import os
import sys
import math
from urllib.parse import urlparse, unquote

from PIL import Image, ImageDraw, ImageFont, ImageFilter

W = 720          # 卡片内容宽度（main() 会按背景壁纸比例改写）
PAD = 40
OUT = 38         # 悬浮框外边距（背景露出的部分，越大悬浮感越强）
RADIUS = 30      # 悬浮框圆角
MAX_OUT_W = 720  # 输出图最大宽度（按壁纸比例缩放的上限）
MIN_OUT_H = 900  # 输出图最小高度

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


_MEM_BG_CACHE = {}
_MEM_BG_LIMIT = 6


def cached_background(spec, size, blur, theme):
    """返回 (底图 RGB, 已模糊 RGB)。命中磁盘缓存时直接读，跳过解码+缩放+模糊。"""
    key = _bg_cache_key(spec, size, blur) + "-" + theme
    # 进程内缓存：worker 模式常驻时，同一壁纸反复出图不用重复解码 PNG
    hit = _MEM_BG_CACHE.get(key)
    if hit is not None:
        return hit
    try:
        os.makedirs(_BG_CACHE_DIR, exist_ok=True)
    except Exception:
        pass
    sharp_path = os.path.join(_BG_CACHE_DIR, key + "-s.png")
    blur_path = os.path.join(_BG_CACHE_DIR, key + "-b.png")

    if os.path.exists(sharp_path) and os.path.exists(blur_path):
        try:
            pair = (Image.open(sharp_path).convert("RGB"), Image.open(blur_path).convert("RGB"))
            if len(_MEM_BG_CACHE) >= _MEM_BG_LIMIT:
                _MEM_BG_CACHE.clear()
            _MEM_BG_CACHE[key] = pair
            return pair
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
    if len(_MEM_BG_CACHE) >= _MEM_BG_LIMIT:
        _MEM_BG_CACHE.clear()
    _MEM_BG_CACHE[key] = (bg, blurred)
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
            _u = _urllib_request()
            req = _u.Request(s, headers={"User-Agent": "Mozilla/5.0 TokenRS/1.0"})
            with _u.urlopen(req, timeout=12) as resp:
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


_URLLIB = None


def _urllib_request():
    """惰性导入 urllib.request：只有真的用 http(s) 背景图时才付这 ~150ms。"""
    global _URLLIB
    if _URLLIB is None:
        import urllib.request as _u
        _URLLIB = _u
    return _URLLIB


def source_size(spec):
    """读取背景图原始尺寸，用于让输出图与壁纸同宽高比。失败回落到默认壁纸尺寸。"""
    s = str(spec).strip() if spec else ""
    path = s
    try:
        if not s:
            if os.path.exists(DEFAULT_BG):
                path = DEFAULT_BG
            else:
                return (1300, 2311)
        if s.lower().startswith("http://") or s.lower().startswith("https://"):
            _u = _urllib_request()
            req = _u.Request(s, headers={"User-Agent": "Mozilla/5.0 TokenRS/1.0"}, method="GET")
            with _u.urlopen(req, timeout=12) as resp:
                head = resp.read(256 * 1024)
            from io import BytesIO
            im = Image.open(BytesIO(head))
            return im.size
        if s.lower().startswith("file://"):
            path = unquote(urlparse(s).path)
            if os.name == "nt" and path.startswith("/") and len(path) > 2 and path[2] == ":":
                path = path[1:]
        im = Image.open(path)
        return im.size
    except Exception:
        return (1300, 2311)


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


BRAND_STYLE = {
    "AMD":   ((237, 28, 36),  "A"),
    "INTEL": ((0, 104, 181),  "i"),
    "APPLE": ((74, 74, 82),   ""),
    "ARM":   ((0, 148, 190),  "A"),
    "NVIDIA": ((118, 185, 0), "N"),
}


def brand_of(cpu):
    u = str(cpu or "").upper()
    if "AMD" in u:
        return "AMD"
    if "INTEL" in u:
        return "INTEL"
    if "APPLE" in u or "M1" in u or "M2" in u or "M3" in u or "M4" in u:
        return "APPLE"
    if "SNAPDRAGON" in u or "QUALCOMM" in u or "ARM" in u:
        return "ARM"
    return ""


def draw_brand_tile(d, x, y, size, brand):
    """画一个品牌色小块 + 白色字母，作为 CPU 品牌图标。"""
    color, letter = BRAND_STYLE.get(brand, ((128, 132, 158), ""))
    r = max(3, int(size * 0.24))
    d.rounded_rectangle([x, y, x + size, y + size], radius=r, fill=color)
    if brand == "APPLE":
        pad = size * 0.28
        d.ellipse([x + pad, y + pad, x + size - pad, y + size - pad], fill=(255, 255, 255))
        return
    if letter:
        f = font(max(9, int(round(size * 0.74))), True)
        bb = d.textbbox((0, 0), letter, font=f)
        tw, th = bb[2] - bb[0], bb[3] - bb[1]
        d.text((x + (size - tw) / 2 - bb[0], y + (size - th) / 2 - bb[1] - size * 0.04),
               letter, font=f, fill=(255, 255, 255))


def fmt_bytes(n):
    n = float(n or 0)
    for unit in ("B", "KB", "MB", "GB", "TB"):
        if abs(n) < 1024 or unit == "TB":
            if unit == "B":
                return "%d B" % int(n)
            return "%.1f %s" % (n, unit)
        n /= 1024
    return "%.1f TB" % n


def fmt_uptime(sec):
    sec = int(sec or 0)
    d, rem = divmod(sec, 86400)
    h, rem = divmod(rem, 3600)
    m = rem // 60
    if d:
        return "%d天 %d小时" % (d, h)
    if h:
        return "%d小时 %d分" % (h, m)
    return "%d分钟" % m


def fit_text(draw, text, fnt, max_w):
    s = str(text or "")
    bb = draw.textbbox((0, 0), s, font=fnt)
    if bb[2] - bb[0] <= max_w:
        return s
    lo, hi = 0, len(s)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        cand = s[:mid] + "…"
        bb = draw.textbbox((0, 0), cand, font=fnt)
        if bb[2] - bb[0] <= max_w:
            lo = mid
        else:
            hi = mid - 1
    return s[:lo] + "…"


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


def render_card(data, out_path):
    """渲染一张卡片。data 是已解析的 payload dict，out_path 是输出图片路径。"""

    t = data.get("totals") or {}
    accounts = data.get("accounts") or []
    # 柱状图固定按「最近 7 天」一周期显示，避免数据多时柱子挤成一团
    trend = (data.get("trend") or [])[-7:]
    claim = data.get("claim") or {}
    style = data.get("style") or {}
    device = data.get("device") or None

    # ---- 主题 ----
    global BG, CARD, CARD2, LINE, TEXT, SUB, ACCENT, ACCENT2, GOOD, WARN, BAD, TRACK
    theme_name = style.get("theme") or "light"
    theme_name = THEME_ALIASES.get(theme_name, theme_name)
    th = THEMES.get(theme_name) or THEMES["light"]
    theme_name = theme_name if theme_name in THEMES else "light"
    tint = th["tint"]
    panel_color = th["panel"]
    BG = tuple(max(0, min(255, int(c * 0.55))) for c in tint)
    # 卡片/进度条底色改为半透明：直接透出底下的模糊壁纸，不再是不透明的白色/黑色块。
    CARD = tuple(max(0, min(255, int(c + 12))) for c in panel_color) + (52,)
    CARD2 = tuple(max(0, min(255, int(c + 26))) for c in panel_color) + (72,)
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

    # ---- 输出画布：与背景壁纸同宽高比（默认壁纸 1300×2311 → 720×1280）----
    global W
    bw, bh = source_size(style.get("background"))
    out_w = min(bw, MAX_OUT_W)
    out_h = max(round(bh * out_w / bw), MIN_OUT_H)
    out_h = min(out_h, round(out_w * 2.2))   # 极端高壁纸封顶，避免底部空白过大
    W = out_w - 2 * OUT
    h_aspect = out_h - 2 * OUT

    shown = accounts[:7]
    extra = max(0, len(accounts) - len(shown))
    # 高度按内容铺开，且至少铺满壁纸比例；底部预留设备信息区
    dev_h = 182 if device else 52
    content_bottom = 586 + 56 * len(shown) + (28 if extra else 0)
    H = max(h_aspect, content_bottom + dev_h + 16)

    # ---- 先在透明层上画内容（沿用原有坐标体系）----
    # 关键：透明层底色要用「面板色 + alpha 0」，不能用纯黑透明。
    # PIL 画抗锯齿字体时会把字形与底色混合，底色是黑就会在字边缘留下暗色毛刺。
    # 内容层整块透明：卡片底色只由半透明 CARD 提供， Final 合成时透出模糊壁纸。
    panel = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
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

    y = 36
    dr.text((PAD, y), "tokenrs 用量", font=f_title, fill=WHITE)
    tw = text_w(dr, "tokenrs 用量", f_title)
    dr.text((PAD + tw + 14, y + 12), data.get("date", ""), font=f_body, fill=SUB)
    url = str(data.get("baseUrl", "tokenrs"))
    uw = text_w(dr, url, f_sub)
    dr.text((W - PAD - uw, y + 10), url, font=f_sub, fill=SUB)
    y += 60

    # 今日大数字卡片（加高到 158，左右分区之间留竖向分隔线）
    CARD_H = 158
    rounded(dr, (PAD, y, W - PAD, y + CARD_H), 16, CARD)
    dr.text((PAD + 24, y + 22), "今日消耗", font=f_sub, fill=SUB)
    dr.text((PAD + 24, y + 52), compact(t.get("todayTokens")), font=f_big, fill=ACCENT)
    nw = text_w(dr, compact(t.get("todayTokens")), f_big)
    dr.text((PAD + 24 + nw + 8, y + 84), "token", font=f_body, fill=SUB)
    dr.text((PAD + 24, y + 122), "%s 次调用 · 今日 ¥%.3f" % (t.get("todayCalls", 0), float(t.get("todayCost") or 0)),
            font=f_small, fill=SUB)
    # 竖向分隔线（浅色主题用半透明深线，深色主题用半透明亮线）
    sep_x = PAD + 316
    sep_color = tuple(int(c * 0.88) for c in panel_color) + (150,) if theme_name == "light" else tuple(min(255, int(c * 1.18)) for c in panel_color) + (150,)
    dr.line([(sep_x, y + 24), (sep_x, y + CARD_H - 24)], fill=sep_color, width=2)

    # 右侧累计
    rx = sep_x + 26
    dr.text((rx, y + 24), "累计消耗", font=f_sub, fill=SUB)
    dr.text((rx, y + 52), compact(t.get("totalTokens")), font=f_num, fill=WHITE)
    cw = text_w(dr, compact(t.get("totalTokens")), f_num)
    dr.text((rx + cw + 6, y + 62), "token", font=f_small, fill=SUB)
    dr.text((rx, y + 96), "%s 次 · ¥%.2f" % (t.get("calls", 0), float(t.get("cost") or 0)), font=f_small, fill=SUB)
    dr.text((rx, y + 122), "%s 天活跃" % t.get("activeDays", 0), font=f_small, fill=SUB)
    y += CARD_H + 34

    # 趋势：柱状图区域加大，数值放到柱子顶端，按最近 7 天显示
    dr.text((PAD, y), "近 %d 日消耗" % len(trend), font=f_body, fill=WHITE)
    y += 36
    chart_h = 232
    cw_total = W - PAD * 2
    rounded(dr, (PAD, y, W - PAD, y + chart_h), 14, CARD)
    if trend:
        maxv = max([1.0] + [float(p.get("tokens") or 0) for p in trend])
        inner_x, inner_y = PAD + 18, y + 40       # 顶部留出数值文字空间
        inner_w = cw_total - 36
        bar_h = 138                               # 柱子更高
        gap = 14
        bw = max(12.0, (inner_w - gap * (len(trend) - 1)) / len(trend))
        day_y = inner_y + bar_h + 8
        for i, p in enumerate(trend):
            v = float(p.get("tokens") or 0)
            r = v / maxv
            bx = inner_x + i * (bw + gap)
            bh = max(4, int(bar_h * r))
            is_last = i == len(trend) - 1
            bar_top = inner_y + bar_h - bh
            rounded(dr, (bx, bar_top, bx + bw, inner_y + bar_h), 5, ACCENT if r > 0.02 else CARD2)
            # 数值放到柱子顶端上方，7 天间隔足够，完整显示不再被截断
            lbl = compact_short(v)
            lw = text_w(dr, lbl, f_tiny)
            dr.text((bx + bw / 2 - lw / 2, bar_top - 22), lbl,
                    font=f_tiny, fill=ACCENT2 if is_last else SUB)
            # 日期在底部：完整显示月-日（如 12-04），间隔已足够宽
            lbl_d = str(p.get("day", ""))
            lwd = text_w(dr, lbl_d, f_date)
            dr.text((bx + bw / 2 - lwd / 2, day_y), lbl_d, font=f_date, fill=SUB)
    else:
        dr.text((PAD + 18, y + 38), "暂无趋势数据", font=f_body, fill=SUB)
    y += chart_h + 36

    # 账号表
    claimed = int(claim.get("claimedCount") or 0)
    total_acc = int(claim.get("total") or 0)
    dr.text((PAD, y), "用量（按账号）", font=f_body, fill=WHITE)
    sub = "每日额度 %d/%d 已领取 · 下次重置 %s%s" % (
        claimed, total_acc, claim.get("nextResetAt", "—"), " · 自动" if claim.get("autoClaim") else "")
    sw = text_w(dr, sub, f_small)
    dr.text((W - PAD - sw, y + 4), sub, font=f_small, fill=SUB)
    y += 36

    # 表头（数字列右对齐到同一条边线，与下面的数据行严格对齐）
    col_today = PAD + 200
    col_total = PAD + 320
    col_remain = PAD + 440
    col_chip = W - PAD - 16
    dr.text((PAD + 16, y), "账号", font=f_small, fill=SUB)
    text_right(dr, col_today, y, "今日", f_small, SUB)
    text_right(dr, col_total, y, "累计", f_small, SUB)
    text_right(dr, col_remain, y, "今日剩余", f_small, SUB)
    text_right(dr, col_chip - 16, y, "领取", f_small, SUB)
    y += 34

    for a in shown:
        rounded(dr, (PAD, y, W - PAD, y + 46), 10, CARD)
        name = str(a.get("name", "账号"))
        while text_w(dr, name, f_body) > 110 and len(name) > 2:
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
        y += 56

    if extra:
        dr.text((PAD + 16, y + 4), "…另有 %d 个账号" % extra, font=f_small, fill=SUB)

    # ---- 底部：原页脚 + 设备信息（仿 SurfCore Usage）----
    f_dev = font(16, True)
    if device:
        dy = H - dev_h + 12
        # 原有「更新于 / 数据来源」页脚移到设备区上方
        foot = "更新于 %s" % data.get("updatedAt", "—")
        dr.text((PAD, dy - 26), foot, font=f_small, fill=SUB)
        tip = "数据来自 tokenrs 网关 /api/v1/usage"
        tw2 = text_w(dr, tip, f_small)
        dr.text((W - PAD - tw2, dy - 26), tip, font=f_small, fill=SUB)

        right = W - PAD
        cores = int(device.get("cores") or 0)
        mem_t = int(device.get("memTotal") or 0)
        mem_u = int(device.get("memUsed") or 0)
        mem_pct = (mem_u / mem_t * 100) if mem_t else 0
        brand = brand_of(device.get("cpu"))
        icon_sz = 18
        cpu_x = PAD
        if brand:
            draw_brand_tile(dr, PAD, dy + 14, icon_sz, brand)
            cpu_x = PAD + icon_sz + 7
        cores_txt = "%d 核" % cores
        cores_w = text_w(dr, cores_txt, f_dev)
        cpu_avail = right - cores_w - 14 - cpu_x
        cpu = fit_text(dr, str(device.get("cpu") or "Unknown CPU"), f_small, cpu_avail)
        dr.text((cpu_x, dy + 12), cpu, font=f_small, fill=WHITE)
        dr.text((right - cores_w, dy + 12), cores_txt, font=f_dev, fill=SUB)
        dr.text((PAD, dy + 36), "内存 %s / %s  (%.0f%%)" % (fmt_bytes(mem_u), fmt_bytes(mem_t), mem_pct),
                font=f_dev, fill=SUB)
        up_txt = "运行 %s" % fmt_uptime(device.get("uptime"))
        up_w = text_w(dr, up_txt, f_dev)
        up_x = right - up_w
        if up_x < PAD + 200:
            f_dev2 = font(14, True)
            up_w = text_w(dr, up_txt, f_dev2)
            dr.text((right - up_w, dy + 38), up_txt, font=f_dev2, fill=SUB)
        else:
            dr.text((up_x, dy + 37), up_txt, font=f_dev, fill=SUB)
        dr.text((PAD, dy + 62), fit_text(dr, "%s  ·  %s  ·  Node %s" % (
            device.get("os") or "", device.get("arch") or "", device.get("node") or ""), f_dev, right - PAD),
                font=f_dev, fill=SUB)
        dr.text((PAD, dy + 92), "generated by tokenrs 用量", font=f_dev, fill=SUB)
    else:
        foot = "更新于 %s" % data.get("updatedAt", "—")
        dr.text((PAD, H - 44), foot, font=f_small, fill=SUB)
        tip = "数据来自 tokenrs 网关 /api/v1/usage"
        tw2 = text_w(dr, tip, f_small)
        dr.text((W - PAD - tw2, H - 44), tip, font=f_small, fill=SUB)

    # ---- 合成悬浮框 ----
    # 性能要点：背景、投影、毛玻璃全是「低频」视觉元素，本来就会糊掉，
    # 完全不需要按 S 倍分辨率算。这里整条背景链走逻辑分辨率（796×1356），
    # 只有文字层 panel 保持 S 倍超采样，最后缩回逻辑尺寸再贴上去。
    # 这样像素量从 ~370 万降到 ~110 万，实测从 ~2.5 秒降到 ~0.7 秒。
    LW, LH = W + OUT * 2, H + OUT * 2
    blocks = [(BX0, 10, BW, H - 20, 30)]

    bg, frosted = cached_background(
        style.get("background"), (LW, LH), max(0, blur), theme_name
    )
    canvas = bg.convert("RGBA")

    is_light = theme_name == "light"
    # 面板整体改成「直接透出模糊背景」：磨砂层降到很薄，让壁纸本身成为卡片底色；
    # 只有一丁点 tint 保底，避免纯壁纸在极端颜色下文字读不清。
    alpha = int(255 * panel_alpha * 0.35)
    hi_alpha = 46 if is_light else 32

    # 1)+2) 投影与高光：逻辑尺寸的 1/4 上一起画（都是低频效果），最后只放大一次
    ds = 4
    lw, lh = max(1, LW // ds), max(1, LH // ds)
    light_layer = Image.new("RGBA", (lw, lh), (0, 0, 0, 0))
    ld = ImageDraw.Draw(light_layer)
    for (bx, by, bw_, bh, br) in blocks:
        # 投影
        ld.rounded_rectangle(
            [(OUT + bx + 1) / ds, (OUT + by + 4) / ds,
             (OUT + bx + bw_ + 1) / ds, (OUT + by + bh + 4) / ds],
            radius=br / ds, fill=(0, 0, 0, 46),
        )
        # 高光条（贴着面板顶部）
        ld.rounded_rectangle(
            [(OUT + bx + 3) / ds, (OUT + by + 3) / ds,
             (OUT + bx + bw_ - 4) / ds, (OUT + by + min(bh - 4, 44)) / ds],
            radius=br / ds, fill=(255, 255, 255, hi_alpha),
        )
    light_layer = light_layer.filter(ImageFilter.GaussianBlur(max(1.0, 9 / ds)))
    canvas = Image.alpha_composite(
        canvas, light_layer.resize((LW, LH), Image.BILINEAR)
    )

    # 3) 逐块贴毛玻璃（逻辑坐标直接裁，零缩放）
    for (bx, by, bw_, bh, br) in blocks:
        x0, y0 = OUT + bx, OUT + by
        piece = frosted.crop((x0, y0, x0 + bw_, y0 + bh)).convert("RGBA")
        piece = Image.alpha_composite(piece, Image.new("RGBA", piece.size, panel_color + (alpha,)))

        block_mask = Image.new("L", piece.size, 0)
        ImageDraw.Draw(block_mask).rounded_rectangle(
            [0, 0, bw_ - 1, bh - 1], radius=br, fill=255
        )

        canvas.paste(piece, (x0, y0), block_mask)

    # 4) 文字/图形层（S 倍分辨率）缩回逻辑尺寸后贴上去，抗锯齿边缘由这一步保住
    if S != 1:
        panel = panel.resize((W, H), BOX)
    canvas.alpha_composite(panel, (OUT, OUT))

    # 5) 编码：JPEG 比 PNG 快 ~18 倍且体积只有 1/15（1MB → 68KB），
    # QQ 侧 base64 上传和处理也跟着快一个量级。文字锐度用 quality=92 保住。
    rgb = canvas.convert("RGB")
    low = out_path.lower()
    if low.endswith((".jpg", ".jpeg")):
        rgb.save(out_path, "JPEG", quality=92, optimize=False, subsampling=0)
    else:
        rgb.save(out_path, "PNG", compress_level=1)
    return out_path


def main():
    """CLI 模式：python render_tokenrs.py <payload.json> <out.png|.jpg>"""
    data = json.load(open(sys.argv[1], encoding="utf-8-sig"))
    print("SAVED " + render_card(data, sys.argv[2]))


def worker():
    """常驻模式：省掉每次渲染都新起解释器 + import PIL 的 ~0.5 秒固定开销。

    stdin 每行一个 JSON 请求 {"id": "...", "payload": {...}, "out": "path"}，
    stdout 每行一个响应 {"id": "...", "ok": true} 或 {"id": "...", "ok": false, "error": "..."}。
    插件进程长期存活，所以这个 worker 也长期存活，字体/背景缓存在进程内复用。
    """
    # 确保 stdout 立刻 flush（Node 侧是逐行读的）
    out = sys.stdout
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            if req.get("cmd") == "ping":
                out.write(json.dumps({"id": req_id, "ok": True, "pong": True}) + "\n")
                out.flush()
                continue
            if req.get("cmd") == "exit":
                break
            payload = req.get("payload")
            if isinstance(payload, str):
                payload = json.load(open(payload, encoding="utf-8-sig"))
            render_card(payload, req["out"])
            out.write(json.dumps({"id": req_id, "ok": True}) + "\n")
        except Exception as exc:
            out.write(json.dumps({"id": req_id, "ok": False,
                                  "error": "%s: %s" % (type(exc).__name__, exc)}) + "\n")
        out.flush()


if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--worker":
        worker()
    else:
        main()
