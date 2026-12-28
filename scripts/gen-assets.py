"""Generate pixel-perfect RemoFTP icons, hero banner, and UI preview screenshots using Edge headless + Pillow."""
import os
import subprocess
import tempfile
from PIL import Image

EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
LOGO_SVG = open(os.path.join(ROOT, "docs", "assets", "logo.svg"), "r", encoding="utf-8").read()

FONT_STACK = "'Segoe UI', Inter, system-ui, -apple-system, sans-serif"
MONO_STACK = "'Cascadia Code', 'JetBrains Mono', Consolas, monospace"


def render_html(html: str, out_path: str, width: int, height: int, transparent: bool = False) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
        f.write(html)
        tmp_html = f.name
    try:
        args = [
            EDGE,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--hide-scrollbars",
            f"--window-size={width},{height}",
            f"--screenshot={out_path}",
        ]
        if transparent:
            args.append("--default-background-color=00000000")
        args.append(f"file:///{tmp_html.replace(os.sep, '/')}")
        subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    finally:
        if os.path.exists(tmp_html):
            os.remove(tmp_html)


def build_icons() -> None:
    icon_html = f"""<!doctype html><html><head><meta charset="utf-8">
    <style>html,body{{margin:0;padding:0;width:512px;height:512px;background:transparent;overflow:hidden;display:flex;align-items:center;justify-content:center;}}
    svg{{width:512px;height:512px;display:block;}}</style></head><body>{LOGO_SVG}</body></html>"""
    icon_512 = os.path.join(ROOT, "build", "icon.png")
    render_html(icon_html, icon_512, 512, 512, transparent=True)
    img = Image.open(icon_512).convert("RGBA")
    img.resize((256, 256), Image.Resampling.LANCZOS).save(
        os.path.join(ROOT, "docs", "assets", "icon-256.png"), optimize=True
    )
    img.resize((180, 180), Image.Resampling.LANCZOS).save(
        os.path.join(ROOT, "docs", "assets", "apple-touch-icon.png"), optimize=True
    )
    sizes = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
    img.save(os.path.join(ROOT, "build", "icon.ico"), format="ICO", sizes=sizes)
    print("Generated build/icon.png, build/icon.ico, docs/assets/icon-256.png, apple-touch-icon.png")


def build_banner() -> None:
    html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
    *{{box-sizing:border-box;margin:0;padding:0;}}
    body{{width:1280px;height:640px;font-family:{FONT_STACK};color:#f1f5f9;overflow:hidden;
      background:radial-gradient(circle at 16% 22%,rgba(99,102,241,0.34),transparent 46%),
                 radial-gradient(circle at 86% 78%,rgba(6,182,212,0.28),transparent 48%),
                 linear-gradient(135deg,#070a12 0%,#0b1020 55%,#071422 100%);
      position:relative;display:flex;align-items:center;padding:56px 72px;gap:48px;}}
    .grid-bg{{position:absolute;inset:0;background-image:linear-gradient(rgba(148,163,184,0.05) 1px,transparent 1px),
      linear-gradient(90deg,rgba(148,163,184,0.05) 1px,transparent 1px);background-size:44px 44px;}}
    .left{{flex:1.1;position:relative;z-index:2;}}
    .brand-row{{display:flex;align-items:center;gap:18px;margin-bottom:22px;}}
    .logo{{width:72px;height:72px;flex-shrink:0;filter:drop-shadow(0 12px 32px rgba(34,211,238,0.35));}}
    .logo svg{{width:72px;height:72px;display:block;}}
    .badge{{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;font-size:13px;font-weight:600;
      background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.38);color:#6ee7b7;letter-spacing:0.3px;}}
    h1{{font-size:74px;font-weight:800;letter-spacing:-2.2px;line-height:1.02;
      background:linear-gradient(100deg,#ffffff 0%,#bae6fd 52%,#22d3ee 100%);-webkit-background-clip:text;color:transparent;}}
    .tagline{{margin-top:16px;font-size:24px;font-weight:500;line-height:1.45;color:#cbd5e1;max-width:560px;}}
    .pills{{display:flex;flex-wrap:wrap;gap:10px;margin-top:28px;}}
    .pill{{font-size:13px;font-weight:600;padding:8px 14px;border-radius:10px;background:rgba(15,23,42,0.75);
      border:1px solid rgba(148,163,184,0.22);color:#e2e8f0;}}
    .pill.accent{{border-color:rgba(34,211,238,0.45);color:#67e8f9;}}
    .url{{margin-top:30px;font-family:{MONO_STACK};font-size:15px;color:#38bdf8;letter-spacing:0.2px;}}
    .right{{flex:0.95;position:relative;z-index:2;}}
    .mock{{background:rgba(11,16,32,0.9);border:1px solid rgba(148,163,184,0.22);border-radius:20px;overflow:hidden;
      box-shadow:0 36px 80px rgba(0,0,0,0.65),0 0 0 1px rgba(99,102,241,0.12);}}
    .mock-top{{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:rgba(15,23,42,0.9);
      border-bottom:1px solid rgba(148,163,184,0.14);}}
    .dots{{display:flex;gap:7px;}} .dot{{width:10px;height:10px;border-radius:50%;}}
    .mock-body{{padding:18px;display:flex;flex-direction:column;gap:12px;}}
    .host-row{{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-radius:12px;
      background:rgba(30,41,59,0.55);border:1px solid rgba(34,211,238,0.24);}}
    .host-name{{font-weight:700;font-size:14px;}} .host-sub{{font-family:{MONO_STACK};font-size:11px;color:#94a3b8;margin-top:2px;}}
    .chip{{font-size:10px;font-weight:700;padding:3px 8px;border-radius:6px;text-transform:uppercase;}}
    .chip.green{{background:rgba(16,185,129,0.18);color:#6ee7b7;border:1px solid rgba(16,185,129,0.35);}}
    .chip.amber{{background:rgba(245,158,11,0.18);color:#fcd34d;border:1px solid rgba(245,158,11,0.35);}}
    .chip.rose{{background:rgba(244,63,94,0.18);color:#fda4af;border:1px solid rgba(244,63,94,0.35);}}
    .chip.cyan{{background:rgba(6,182,212,0.18);color:#67e8f9;border:1px solid rgba(6,182,212,0.35);}}
    .pair{{padding:12px 14px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(148,163,184,0.14);}}
    .pair-head{{display:flex;justify-content:space-between;font-size:13px;font-weight:600;margin-bottom:6px;}}
    .file-row{{display:flex;justify-content:space-between;align-items:center;font-family:{MONO_STACK};font-size:11.5px;padding:5px 0;color:#cbd5e1;
      border-top:1px solid rgba(148,163,184,0.08);}}
    .btn-row{{display:flex;gap:8px;margin-top:4px;}}
    .btn{{flex:1;text-align:center;padding:9px;border-radius:10px;font-size:12px;font-weight:700;}}
    .btn.primary{{background:linear-gradient(90deg,#6366f1,#06b6d4);color:#fff;}}
    .btn.ghost{{background:rgba(30,41,59,0.85);color:#cbd5e1;border:1px solid rgba(148,163,184,0.2);}}
    </style></head><body><div class="grid-bg"></div>
    <div class="left">
      <div class="brand-row"><div class="logo">{LOGO_SVG}</div>
      <span class="badge">● Zero-Plaintext · Open-Source MIT · Zero Telemetry</span></div>
      <h1>RemoFTP</h1>
      <p class="tagline">Modern, Git-aware FTP / FTPS / SFTP desktop client for Windows — built with DPAPI security &amp; 1-click Undo rollback.</p>
      <div class="pills">
        <span class="pill accent">DPAPI Vault</span>
        <span class="pill">Git Deploy Sync</span>
        <span class="pill">Folder Pairs</span>
        <span class="pill">TLS/SSH Pinning</span>
        <span class="pill">EN / فارسی RTL</span>
      </div>
      <div class="url">remoftp.github.io · github.com/remoftp/remoftp</div>
    </div>
    <div class="right"><div class="mock">
      <div class="mock-top"><div class="dots"><span class="dot" style="background:#f43f5e"></span><span class="dot" style="background:#f59e0b"></span><span class="dot" style="background:#10b981"></span></div>
      <span style="font-family:{MONO_STACK};font-size:11px;color:#94a3b8;">RemoFTP v1.0.0 · DPAPI Protected</span></div>
      <div class="mock-body">
        <div class="host-row"><div><div class="host-name">Production API Host</div><div class="host-sub">sftp://deploy@api.example.com:22</div></div><span class="chip rose">PROD Guard</span></div>
        <div class="pair">
          <div class="pair-head"><span>src/ ↔ /var/www/app</span><span class="chip cyan">3 committed</span></div>
          <div class="file-row"><span>src/auth/jwt.ts</span><span class="chip green">Committed</span></div>
          <div class="file-row"><span>src/routes/sync.ts</span><span class="chip amber">Modified</span></div>
          <div class="file-row"><span>.env.production</span><span class="chip rose">Shielded</span></div>
        </div>
        <div class="btn-row"><div class="btn primary">Deploy Committed (3)</div><div class="btn ghost">Compare Diff</div></div>
      </div>
    </div></div></body></html>"""
    out = os.path.join(ROOT, "docs", "assets", "banner.png")
    render_html(html, out, 1280, 640)
    print("Generated docs/assets/banner.png")


def build_previews() -> None:
    base_css = f"""
    *{{box-sizing:border-box;margin:0;padding:0;}}
    body{{font-family:{FONT_STACK};color:#e2e8f0;background:radial-gradient(circle at 18% 12%,rgba(99,102,241,0.22),transparent 42%),
      radial-gradient(circle at 85% 88%,rgba(6,182,212,0.18),transparent 42%),#080c16;overflow:hidden;padding:34px;}}
    .win{{height:100%;background:rgba(12,17,31,0.96);border:1px solid rgba(148,163,184,0.2);border-radius:18px;
      display:flex;flex-direction:column;overflow:hidden;box-shadow:0 30px 70px rgba(0,0,0,0.6);}}
    .bar{{height:42px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;
      background:#0e1526;border-bottom:1px solid rgba(148,163,184,0.14);font-size:12px;color:#94a3b8;}}
    .dots{{display:flex;gap:7px;}} .dots i{{display:block;width:10px;height:10px;border-radius:50%;}}
    .mono{{font-family:{MONO_STACK};}}
    .badge{{font-size:10.5px;font-weight:700;padding:3px 9px;border-radius:999px;display:inline-flex;align-items:center;gap:4px;}}
    .g{{background:rgba(16,185,129,0.15);color:#6ee7b7;border:1px solid rgba(16,185,129,0.35);}}
    .c{{background:rgba(6,182,212,0.15);color:#67e8f9;border:1px solid rgba(6,182,212,0.35);}}
    .a{{background:rgba(245,158,11,0.15);color:#fcd34d;border:1px solid rgba(245,158,11,0.35);}}
    .r{{background:rgba(244,63,94,0.15);color:#fda4af;border:1px solid rgba(244,63,94,0.35);}}
    .i{{background:rgba(99,102,241,0.18);color:#a5b4fc;border:1px solid rgba(99,102,241,0.38);}}
    .card{{background:rgba(19,27,46,0.85);border:1px solid rgba(148,163,184,0.14);border-radius:14px;padding:16px;}}
    """

    overview_html = f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
    body{{width:1200px;height:760px;}}
    .body{{flex:1;display:flex;}}
    .side{{width:240px;background:#0a0f1d;border-right:1px solid rgba(148,163,184,0.12);padding:16px;display:flex;flex-direction:column;gap:8px;}}
    .site{{padding:10px 12px;border-radius:10px;font-size:12.5px;border:1px solid transparent;}}
    .site.active{{background:rgba(99,102,241,0.16);border-color:rgba(99,102,241,0.4);}}
    .main{{flex:1;padding:22px;display:flex;flex-direction:column;gap:16px;}}
    .stats{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;}}
    .stat-num{{font-size:28px;font-weight:800;margin-top:4px;}}
    .tabs{{display:flex;gap:8px;}} .tab{{padding:8px 16px;border-radius:10px;font-size:12.5px;font-weight:600;background:#131b2e;color:#94a3b8;}}
    .tab.on{{background:linear-gradient(90deg,#6366f1,#06b6d4);color:#fff;}}
    .row{{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:10px;background:#0f172a;margin-top:8px;font-size:12px;}}
    </style></head><body><div class="win">
      <div class="bar"><div class="dots"><i style="background:#f43f5e"></i><i style="background:#f59e0b"></i><i style="background:#10b981"></i></div>
      <div class="tabs"><div class="tab on">Overview</div><div class="tab">Sync Center</div><div class="tab">Dual Explorer</div></div>
      <span class="badge g">🔒 DPAPI Vault Active</span></div>
      <div class="body">
        <div class="side">
          <div style="font-size:11px;text-transform:uppercase;color:#64748b;font-weight:700;padding:4px 6px;">Saved Hosts</div>
          <div class="site active"><div style="font-weight:700;">Acme Web Prod</div><div class="mono" style="font-size:10px;color:#67e8f9;margin-top:2px;">FTPS · main · 5 changed</div></div>
          <div class="site"><div style="font-weight:600;">Cloud API Staging</div><div class="mono" style="font-size:10px;color:#94a3b8;margin-top:2px;">SFTP · dev · synced</div></div>
          <div class="site"><div style="font-weight:600;">Docs Static Host</div><div class="mono" style="font-size:10px;color:#94a3b8;margin-top:2px;">SFTP · main · 2 new</div></div>
        </div>
        <div class="main">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <div><h2 style="font-size:22px;font-weight:800;">Acme Web Prod <span class="badge r" style="vertical-align:middle;">PROD</span></h2>
            <div class="mono" style="font-size:12px;color:#94a3b8;margin-top:4px;">ftps://deploy@acme.example.com:21 · Git: main @ 9c4e21a</div></div>
            <div style="display:flex;gap:8px;"><span class="badge i" style="padding:10px 14px;font-size:12px;">Scan Folder Pairs</span><span class="badge c" style="padding:10px 14px;font-size:12px;background:linear-gradient(90deg,#6366f1,#06b6d4);color:#fff;border:none;">Deploy Committed (3)</span></div>
          </div>
          <div class="stats">
            <div class="card"><div style="font-size:11px;color:#94a3b8;">Committed Unsynced</div><div class="stat-num" style="color:#67e8f9;">3</div></div>
            <div class="card"><div style="font-size:11px;color:#94a3b8;">Modified Local</div><div class="stat-num" style="color:#fcd34d;">2</div></div>
            <div class="card"><div style="font-size:11px;color:#94a3b8;">Conflicts</div><div class="stat-num" style="color:#fda4af;">0</div></div>
            <div class="card"><div style="font-size:11px;color:#94a3b8;">Sensitive Shielded</div><div class="stat-num" style="color:#6ee7b7;">2</div></div>
          </div>
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;"><strong style="font-size:14px;">Folder Pair: <span class="mono">public/ ↔ /public_html</span></strong><span class="badge g">Scoped Scan Active</span></div>
            <div class="row"><span class="mono">assets/app.min.js</span><span class="badge c">Committed · Upload</span></div>
            <div class="row"><span class="mono">includes/auth.php</span><span class="badge c">Committed · Upload</span></div>
            <div class="row"><span class="mono">templates/header.php</span><span class="badge a">Modified · Compare Diff</span></div>
            <div class="row"><span class="mono">.env.production</span><span class="badge r">Blocked by Sensitive File Shield</span></div>
            <div class="row"><span class="mono">keys/service-account.json</span><span class="badge r">Blocked by Sensitive File Shield</span></div>
          </div>
          <div class="card" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;">
            <span style="font-size:12px;color:#94a3b8;">Undo Snapshot ready before overwrite · Last transfer: <strong style="color:#e2e8f0;">4.8 MB/s</strong></span>
            <span class="badge g">Atomic Download · TLS 1.3 Verified</span>
          </div>
        </div>
      </div>
    </div></body></html>"""
    render_html(overview_html, os.path.join(ROOT, "docs", "assets", "preview-overview.png"), 1200, 760)

    security_html = f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
    body{{width:1200px;height:760px;}}
    .pad{{padding:26px;display:flex;flex-direction:column;gap:18px;flex:1;}}
    .grid4{{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;}}
    .row{{display:flex;justify-content:space-between;align-items:center;padding:11px 14px;border-radius:10px;background:#0f172a;font-size:12px;margin-top:8px;}}
    </style></head><body><div class="win">
      <div class="bar"><div class="dots"><i style="background:#f43f5e"></i><i style="background:#f59e0b"></i><i style="background:#10b981"></i></div>
      <strong style="color:#f8fafc;">RemoFTP Security Center</strong><span class="badge g">Zero Telemetry · MIT</span></div>
      <div class="pad">
        <div class="grid4">
          <div class="card" style="border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.08);"><div style="font-size:11px;color:#6ee7b7;">Credential Vault</div><div style="font-size:20px;font-weight:800;color:#ecfdf5;margin-top:4px;">Active</div><div style="font-size:11px;color:#a7f3d0;margin-top:4px;">Windows DPAPI (safeStorage)</div></div>
          <div class="card" style="border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.08);"><div style="font-size:11px;color:#6ee7b7;">Electron Sandbox</div><div style="font-size:20px;font-weight:800;color:#ecfdf5;margin-top:4px;">Enforced</div><div style="font-size:11px;color:#a7f3d0;margin-top:4px;">contextIsolation · no node</div></div>
          <div class="card" style="border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.08);"><div style="font-size:11px;color:#6ee7b7;">Strict CSP</div><div style="font-size:20px;font-weight:800;color:#ecfdf5;margin-top:4px;">Locked</div><div style="font-size:11px;color:#a7f3d0;margin-top:4px;">default-src 'self' · no localhost</div></div>
          <div class="card" style="border-color:rgba(6,182,212,0.35);background:rgba(6,182,212,0.08);"><div style="font-size:11px;color:#67e8f9;">Master Lock</div><div style="font-size:20px;font-weight:800;color:#ecfeff;margin-top:4px;">scrypt N=32k</div><div style="font-size:11px;color:#a5f3fc;margin-top:4px;">Brute-Force Lockout · 5m Auto</div></div>
        </div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:14px;">Pinned TLS Certificates &amp; SSH Host Keys (TOFU + TOCTOU)</strong><span class="badge c">2 Pinned</span></div>
          <div class="row"><div><div class="mono" style="font-weight:700;">FTPS · acme.example.com:21</div><div class="mono" style="font-size:10.5px;color:#67e8f9;margin-top:2px;">SHA-256: 4A:91:7C:E0:B3:2D:88:1F:6A:05:C9:3E:71:D4:55:B2</div></div><span class="badge r">Revoke</span></div>
          <div class="row"><div><div class="mono" style="font-weight:700;">SFTP · api.example.com:22</div><div class="mono" style="font-size:10.5px;color:#67e8f9;margin-top:2px;">SHA-256: 9F:08:31:AA:62:C4:19:DE:84:7B:21:60:EE:4D:09:F3</div></div><span class="badge r">Revoke</span></div>
        </div>
        <div class="card" style="flex:1;">
          <div style="display:flex;justify-content:space-between;align-items:center;"><strong style="font-size:14px;">Redacted Security Audit Log</strong><span class="badge i">Export JSON</span></div>
          <div class="row"><span><span class="badge g" style="margin-right:8px;">SECURITY</span>RemoFTP started (Windows DPAPI safeStorage)</span><span class="mono" style="color:#64748b;">13:24:02</span></div>
          <div class="row"><span><span class="badge g" style="margin-right:8px;">SECURITY</span>Imported 4 FileZilla sites into encrypted DPAPI vault</span><span class="mono" style="color:#64748b;">13:25:18</span></div>
          <div class="row"><span><span class="badge a" style="margin-right:8px;">SHIELD</span>Blocked upload of .env.production (Sensitive File Shield)</span><span class="mono" style="color:#64748b;">13:27:41</span></div>
          <div class="row"><span><span class="badge c" style="margin-right:8px;">ROLLBACK</span>Saved pre-overwrite snapshot for /public_html/includes/auth.php</span><span class="mono" style="color:#64748b;">13:28:05</span></div>
          <div class="row"><span><span class="badge i" style="margin-right:8px;">CONNECT</span>FTPS TLSv1.3 verified — PASS [REDACTED]</span><span class="mono" style="color:#64748b;">13:29:14</span></div>
        </div>
      </div>
    </div></body></html>"""
    render_html(security_html, os.path.join(ROOT, "docs", "assets", "preview-security.png"), 1200, 760)

    explorer_html = f"""<!doctype html><html><head><meta charset="utf-8"><style>{base_css}
    body{{width:1280px;height:660px;}}
    .split{{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:18px;}}
    .pane{{background:#0d1424;border:1px solid rgba(148,163,184,0.16);border-radius:14px;overflow:hidden;display:flex;flex-direction:column;}}
    .phead{{padding:10px 14px;background:#131b2e;border-bottom:1px solid rgba(148,163,184,0.12);font-size:12px;display:flex;justify-content:space-between;}}
    .line{{padding:6px 14px;font-family:{MONO_STACK};font-size:12px;display:flex;gap:14px;}}
    .add{{background:rgba(16,185,129,0.14);color:#a7f3d0;}}
    .rem{{background:rgba(244,63,94,0.14);color:#fecdd3;}}
    .same{{color:#94a3b8;}}
    .fitem{{display:flex;justify-content:space-between;padding:8px 14px;font-family:{MONO_STACK};font-size:12px;border-bottom:1px solid rgba(148,163,184,0.07);}}
    </style></head><body><div class="win">
      <div class="bar"><div class="dots"><i style="background:#f43f5e"></i><i style="background:#f59e0b"></i><i style="background:#10b981"></i></div>
      <strong style="color:#f8fafc;">Dual-Pane Explorer &amp; Built-in Unified Text Diff</strong><span class="badge c">Live Edit Safe-Mode</span></div>
      <div class="split">
        <div class="pane">
          <div class="phead"><strong>Local Computer · <span class="mono">D:\\sites\\acme\\public</span></strong><span class="badge g">Synced</span></div>
          <div class="fitem"><span>📁 assets/</span><span style="color:#64748b;">dir</span></div>
          <div class="fitem"><span>📁 includes/</span><span style="color:#64748b;">dir</span></div>
          <div class="fitem" style="background:rgba(6,182,212,0.09);"><span>📄 includes/auth.php</span><span class="badge c">Modified</span></div>
          <div class="fitem"><span>📄 index.php</span><span class="badge g">Match</span></div>
          <div class="fitem"><span>📄 .env.production</span><span class="badge r">Shielded</span></div>
          <div class="phead" style="margin-top:auto;"><strong>Remote Host · <span class="mono">/public_html</span></strong><span class="badge i">FTPS 0644</span></div>
          <div class="fitem"><span>📄 includes/auth.php</span><span style="color:#94a3b8;">0644 · 4.2 KB</span></div>
          <div class="fitem"><span>📄 index.php</span><span style="color:#94a3b8;">0644 · 8.1 KB</span></div>
          <div class="fitem"><span>📄 robots.txt</span><span style="color:#94a3b8;">0644 · 214 B</span></div>
        </div>
        <div class="pane">
          <div class="phead"><strong>Unified Diff: <span class="mono">includes/auth.php</span></strong><span class="badge g">+3 / -2</span></div>
          <div class="line same"><span>14</span><span>14</span><span>&nbsp; function verifySession($token) {{</span></div>
          <div class="line rem"><span>15</span><span>&nbsp;</span><span>-   if ($token == $_COOKIE['sid']) {{</span></div>
          <div class="line add"><span>&nbsp;</span><span>15</span><span>+   $expected = hash('sha256', $_COOKIE['sid'] ?? '');</span></div>
          <div class="line add"><span>&nbsp;</span><span>16</span><span>+   if (hash_equals($expected, $token)) {{</span></div>
          <div class="line same"><span>16</span><span>17</span><span>&nbsp;     return true;</span></div>
          <div class="line same"><span>17</span><span>18</span><span>&nbsp;   }}</span></div>
          <div class="line rem"><span>18</span><span>&nbsp;</span><span>-   error_log("bad token: " . $token);</span></div>
          <div class="line add"><span>&nbsp;</span><span>19</span><span>+   error_log("session verification failed");</span></div>
          <div class="line same"><span>19</span><span>20</span><span>&nbsp;   return false;</span></div>
          <div class="line same"><span>20</span><span>21</span><span>&nbsp; }}</span></div>
          <div style="margin-top:auto;padding:12px 14px;border-top:1px solid rgba(148,163,184,0.14);display:flex;justify-content:space-between;align-items:center;font-size:12px;">
            <span style="color:#94a3b8;">Comparing Local vs Remote Host · Pre-upload Snapshot ON</span>
            <span class="badge c" style="background:linear-gradient(90deg,#6366f1,#06b6d4);color:#fff;border:none;padding:7px 14px;">Upload &amp; Backup</span>
          </div>
        </div>
      </div>
    </div></body></html>"""
    render_html(explorer_html, os.path.join(ROOT, "docs", "assets", "preview-explorer.png"), 1280, 660)
    print("Generated preview-overview.png, preview-security.png, preview-explorer.png")


if __name__ == "__main__":
    build_icons()
    build_banner()
    build_previews()
