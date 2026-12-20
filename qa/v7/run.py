"""Run from the V7 repository root with loopback previews on 3000 and 4188."""

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from common import output_dir

out = output_dir()
(out / "logs").mkdir(exist_ok=True)
summary = {}
for port in (3000, 4188):
    with urllib.request.urlopen(
        f"http://127.0.0.1:{port}/api/v1/health", timeout=5
    ) as r:
        health = json.load(r)
        assert health["ok"] and (health.get("mode") == "public-demo") == (port == 3000)
for suite in sorted(Path("server").glob("test-*.js")):
    name = suite.stem
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    env = {
        k: v for k, v in os.environ.items() if not k.startswith(("MILAD_", "PORTAL_"))
    }
    port = 3000 if "preview-route" in name else 4188
    env.update(
        HOST="127.0.0.1",
        PORTAL_PREVIEW_URL=f"http://127.0.0.1:{port}",
        MILAD_AUDIO_LIVE_APPROVED="false",
    )
    for key in ["ASTRA", "PREVIEW", "COVER_ART"]:
        env[key + "_SCREENSHOT_DIR"] = str(out / "before" / key)
    start = time.monotonic()
    # Upstream writes five PNGs to a fixed location even with COVER_ART_SCREENSHOT_DIR set.
    shots = []
    if name == "test-cover-art-responsive":
        for size in ("1920x1080", "1440x900", "1080x1920", "390x844", "360x800"):
            file = Path("reports/music-intake") / f"MUSIC-INTAKE-{size}.png"
            if file.is_symlink():
                raise RuntimeError(f"Cannot safely overwrite {file}")
            shots.append((file, file.read_bytes() if file.exists() else None))
    try:
        with (out / "logs" / (name + ".log")).open("wb") as log:
            proc = subprocess.run(
                ["node", str(suite)],
                check=False,
                env=env,
                stdout=log,
                stderr=subprocess.STDOUT,
                timeout=240,
            )
    finally:
        for file, original in shots:
            if file.exists() and file.read_bytes() != original:
                target = out / "before" / "intake" / file.name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(file.read_bytes())
                if original is not None:
                    file.write_bytes(original)
                else:
                    file.unlink()
    summary[name] = {
        "exit": proc.returncode,
        "seconds": round(time.monotonic() - start, 2),
    }
    print(name, summary[name], flush=True)
    (
        out / ("suite-results.json" if not sys.argv[1:] else "repeat-results.json")
    ).write_text(json.dumps(summary, indent=2))
sys.exit(int(not summary or any(x["exit"] for x in summary.values())))
