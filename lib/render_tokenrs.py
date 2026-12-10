#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""tokenrs 用量卡片（独立于 SurfCore 卡片，按账号展示，不出现 API key）
用法: python render_tokenrs.py <payload.json> <out.png>
payload: {date, updatedAt, baseUrl, totals:{...}, accounts:[...], trend:[{day,tokens}], claim:{...}}
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W = 720
PAD = 40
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

FONT_CANDIDATES = [
    "C:/Windows/Fonts/msyh.ttc",
    "C:/Windows/Fonts/msyhbd.ttc",
    "C:/Windows/Fonts/simhei.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]


def pick_font(bold=False):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                if bold and p.endswith("msyh.ttc"):
                    return ImageFont.truetype(p, 1, index=1)
                return ImageFont.truetype(p, 1)
            except Exception:
                continue
    return ImageFont.load_default()


_FONT_INDEX = None


def font(size, bold=False):
    global _FONT_INDEX
    path = None
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            path = p
            break
    if path is None:
        return ImageFont.load_default()
    try:
        idx = 1 if (bold and "msyh" in path) else 0
        return ImageFont.truetype(path, size, index=idx)
    except Exception:
        try:
            return ImageFont.truetype(path, size)
        except Exception:
            return ImageFont.load_default()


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
    payload_path, out_path = sys.argv[1], sys.argv[2]
    with open(payload_path, "r", encoding="utf-8") as fh:
        d = json.load(fh)

    t = d.get("totals") or {}
    accounts = d.get("accounts") or []
    trend = d.get("trend") or []
    claim = d.get("claim") or {}

    shown = accounts[:7]
    extra = max(0, len(accounts) - len(shown))
    # 高度按账号行数自适应（保证页脚不被挤掉）
    H = 572 + 50 * len(shown) + (26 if extra else 0) + 64
    img = Image.new("RGB", (W, H), BG)
    dr = ImageDraw.Draw(img)

    # 顶部渐变条
    for i in range(6):
        dr.rectangle((0, i, W, i + 1), fill=(28 + i * 3, 34 + i * 3, 54 + i * 3))

    f_brand = font(19, True)
    f_title = font(30, True)
    f_big = font(46, True)
    f_num = font(22, True)
    f_body = font(17)
    f_sub = font(14)
    f_small = font(13)

    y = 30
    dr.text((PAD, y), "tokenrs 用量", font=f_title, fill=TEXT)
    tw = text_w(dr, "tokenrs 用量", f_title)
    dr.text((PAD + tw + 14, y + 10), d.get("date", ""), font=f_body, fill=SUB)
    url = str(d.get("baseUrl", "tokenrs"))
    uw = text_w(dr, url, f_sub)
    dr.text((W - PAD - uw, y + 8), url, font=f_sub, fill=SUB)
    y += 46

    # 今日大数字卡片
    rounded(dr, (PAD, y, W - PAD, y + 118), 16, CARD)
    dr.text((PAD + 24, y + 18), "今日消耗", font=f_sub, fill=SUB)
    dr.text((PAD + 24, y + 40), compact(t.get("todayTokens")), font=f_big, fill=ACCENT)
    nw = text_w(dr, compact(t.get("todayTokens")), f_big)
    dr.text((PAD + 24 + nw + 8, y + 62), "token", font=f_body, fill=SUB)
    dr.text((PAD + 24, y + 92), "%s 次调用 · 今日 ¥%.3f" % (t.get("todayCalls", 0), float(t.get("todayCost") or 0)),
            font=f_small, fill=SUB)

    # 右侧累计
    rx = W - PAD - 250
    dr.text((rx, y + 18), "累计消耗", font=f_sub, fill=SUB)
    dr.text((rx, y + 40), compact(t.get("totalTokens")), font=f_num, fill=TEXT)
    cw = text_w(dr, compact(t.get("totalTokens")), f_num)
    dr.text((rx + cw + 6, y + 48), "token", font=f_small, fill=SUB)
    dr.text((rx, y + 74), "%s 次 · ¥%.2f · %s 天" % (t.get("calls", 0), float(t.get("cost") or 0), t.get("activeDays", 0)),
            font=f_small, fill=SUB)
    y += 140

    # 趋势
    dr.text((PAD, y), "近 %d 日消耗" % len(trend), font=f_body, fill=TEXT)
    y += 28
    chart_h = 152
    cw_total = W - PAD * 2
    rounded(dr, (PAD, y, W - PAD, y + chart_h), 14, CARD)
    f_tiny = font(12, False)
    if trend:
        maxv = max([1.0] + [float(p.get("tokens") or 0) for p in trend])
        inner_x, inner_y = PAD + 18, y + 16
        inner_w = cw_total - 36
        bar_h = 84
        gap = 5
        bw = max(6.0, (inner_w - gap * (len(trend) - 1)) / len(trend))
        value_y = inner_y + bar_h + 10
        day_y = value_y + 18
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
        # 日期：每天一格（按天标注，不再只标首/中/尾）
        f_date = font(11, False)
        for i, p in enumerate(trend):
            lbl = str(p.get("day", ""))
            lw = text_w(dr, lbl, f_date)
            bx = inner_x + i * (bw + gap) + bw / 2 - lw / 2
            dr.text((max(PAD + 6, min(W - PAD - lw - 6, bx)), day_y), lbl, font=f_date, fill=SUB)
    else:
        dr.text((PAD + 18, y + 36), "暂无趋势数据", font=f_body, fill=SUB)
    y += chart_h + 26

    # 账号表
    claimed = int(claim.get("claimedCount") or 0)
    total_acc = int(claim.get("total") or 0)
    dr.text((PAD, y), "用量（按账号）", font=f_body, fill=TEXT)
    sub = "每日额度 %d/%d 已领取 · 下次重置 %s%s" % (
        claimed, total_acc, claim.get("nextResetAt", "—"), " · 自动" if claim.get("autoClaim") else "")
    sw = text_w(dr, sub, f_small)
    dr.text((W - PAD - sw, y + 3), sub, font=f_small, fill=SUB)
    y += 30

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
    y += 26
    y += 4

    shown_rows = accounts[:7]
    for a in shown_rows:
        rounded(dr, (PAD, y, W - PAD, y + 44), 10, CARD)
        name = str(a.get("name", "账号"))
        while text_w(dr, name, f_body) > 160 and len(name) > 2:
            name = name[:-1]
        if not a.get("ok", True):
            dr.text((PAD + 16, y + 12), name, font=f_body, fill=BAD)
            text_right(dr, col_today, y + 13, "拉取失败", f_small, BAD)
        else:
            dr.text((PAD + 16, y + 12), name, font=f_body, fill=TEXT)
            text_right(dr, col_today, y + 13, compact(a.get("todayTokens")), f_body, ACCENT2)
            text_right(dr, col_total, y + 13, compact(a.get("totalTokens")), f_body, TEXT)
            remain = float(a.get("remainingTokens") or 0)
            text_right(dr, col_remain, y + 13, compact_short(remain), f_body, GOOD if remain > 0 else SUB)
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
        rounded(dr, (cx, y + 11, cx + lw + 16, y + 33), 11, CARD2)
        dr.text((cx + 8, y + 15), label, font=f_small, fill=color)
        y += 50

    if extra:
        dr.text((PAD + 16, y + 2), "…另有 %d 个账号" % extra, font=f_small, fill=SUB)

    # 底部
    foot = "更新于 %s" % d.get("updatedAt", "—")
    dr.text((PAD, H - 40), foot, font=f_small, fill=SUB)
    tip = "数据来自 tokenrs 网关 /api/v1/usage"
    tw2 = text_w(dr, tip, f_small)
    dr.text((W - PAD - tw2, H - 40), tip, font=f_small, fill=SUB)

    img.save(out_path, "PNG")


if __name__ == "__main__":
    main()
