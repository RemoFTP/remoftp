"""Generate a crisp 256x256 PNG icon for RemoFTP using Python stdlib only."""
import math
import os
import struct
import zlib

SIZE = 256

def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else hi if v > hi else v

def lerp(a, b, t):
    return a + (b - a) * t

def smoothstep(edge0, edge1, x):
    t = clamp((x - edge0) / (edge1 - edge0))
    return t * t * (3.0 - 2.0 * t)

def rounded_rect_sdf(px, py, cx, cy, hw, hh, r):
    dx = abs(px - cx) - (hw - r)
    dy = abs(py - cy) - (hh - r)
    outside = math.hypot(max(dx, 0.0), max(dy, 0.0))
    inside = min(max(dx, dy), 0.0)
    return outside + inside - r

def dist_to_segment(px, py, x1, y1, x2, y2):
    vx, vy = x2 - x1, y2 - y1
    wx, wy = px - x1, py - y1
    c1 = vx * wx + vy * wy
    if c1 <= 0:
        return math.hypot(px - x1, py - y1)
    c2 = vx * vx + vy * vy
    if c2 <= c1:
        return math.hypot(px - x2, py - y2)
    b = c1 / c2
    return math.hypot(px - (x1 + b * vx), py - (y1 + b * vy))

def blend(dst, src_rgb, alpha):
    a = clamp(alpha)
    return (
        lerp(dst[0], src_rgb[0], a),
        lerp(dst[1], src_rgb[1], a),
        lerp(dst[2], src_rgb[2], a),
        max(dst[3], a * 255.0),
    )

def main():
    os.makedirs("build", exist_ok=True)
    raw = bytearray()

    for y in range(SIZE):
        raw.append(0)  # PNG filter type None
        for x in range(SIZE):
            px = x + 0.5
            py = y + 0.5
            u = px / SIZE
            v = py / SIZE

            # Rounded squircle background
            bg_d = rounded_rect_sdf(px, py, 128.0, 128.0, 114.0, 114.0, 52.0)
            bg_a = smoothstep(1.2, -1.2, bg_d)
            if bg_a <= 0.0:
                raw.extend((0, 0, 0, 0))
                continue

            # Deep obsidian base + indigo/cyan ambient radial glow
            r = lerp(11.0, 19.0, v)
            g = lerp(14.0, 22.0, v)
            b = lerp(24.0, 42.0, v)

            g1 = math.exp(-((u - 0.25) ** 2 + (v - 0.2) ** 2) / 0.16)
            g2 = math.exp(-((u - 0.8) ** 2 + (v - 0.82) ** 2) / 0.18)
            r += g1 * 62.0 + g2 * 16.0
            g += g1 * 64.0 + g2 * 125.0
            b += g1 * 185.0 + g2 * 175.0

            col = (clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255), bg_a * 255.0)

            # Subtle glass rim highlight
            rim = smoothstep(3.2, 0.4, abs(bg_d + 2.0)) * (0.45 - 0.25 * v)
            col = blend(col, (148, 210, 255), rim)

            # Stylized shield ring outline (Security-first)
            cx, cy = 128.0, 128.0
            rad = math.hypot(px - cx, py - cy)
            ang = math.atan2(py - cy, px - cx)

            # Two glowing opposing sync arcs
            arc_band = smoothstep(11.5, 9.2, abs(rad - 66.0))
            in_top_arc = smoothstep(-2.45, -2.35, ang) * smoothstep(-0.25, -0.35, ang)
            in_bot_arc = smoothstep(0.69, 0.79, ang) * smoothstep(2.89, 2.79, ang)
            arc_mix = max(in_top_arc, in_bot_arc) * arc_band

            # Gradient across arcs: cyan -> indigo
            gt = clamp((u + (1.0 - v)) * 0.5)
            arc_rgb = (lerp(129, 34, gt), lerp(140, 211, gt), lerp(248, 238, gt))
            col = blend(col, arc_rgb, arc_mix)

            # Top arrow head (push)
            a1 = dist_to_segment(px, py, 191.0, 108.0, 178.0, 86.0)
            a2 = dist_to_segment(px, py, 191.0, 108.0, 166.0, 109.0)
            # Bottom arrow head (pull)
            b1 = dist_to_segment(px, py, 65.0, 148.0, 78.0, 170.0)
            b2 = dist_to_segment(px, py, 65.0, 148.0, 90.0, 147.0)
            arrow_a = smoothstep(9.5, 7.0, min(a1, a2, b1, b2))
            col = blend(col, (56, 224, 244), arrow_a)

            # Center crisp diamond / shield lock core
            d_core = abs(px - 128.0) * 0.92 + abs(py - 128.0) * 0.92
            core_a = smoothstep(25.0, 22.0, d_core)
            col = blend(col, (240, 248, 255), core_a)
            dot_a = smoothstep(9.5, 7.5, math.hypot(px - 128.0, py - 128.0))
            col = blend(col, (99, 102, 241), dot_a)

            raw.extend((int(round(col[0])), int(round(col[1])), int(round(col[2])), int(round(col[3]))))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
    out = os.path.join("build", "icon.png")
    with open(out, "wb") as f:
        f.write(png)
    print(f"Generated {out} ({len(png)} bytes)")

if __name__ == "__main__":
    main()
