"""Offline video rendering via Chromium and FFmpeg. No screen recording."""

import argparse
import base64
import functools
import os
import subprocess
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / ".work"


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path != "/index.html" and not self.path.startswith("/web/"):
            self.send_error(404)
            return
        super().do_GET()


def render(times, fps=30):
    WORK.mkdir(exist_ok=True)
    with (
        ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT)) as httpd,
        sync_playwright() as p,
    ):
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        b = p.chromium.launch(
            channel="chrome",
            args=["--enable-unsafe-swiftshader", "--disable-background-timer-throttling"],
        )
        pg = b.new_page(viewport={"width": 1920, "height": 1080}, device_scale_factor=1)
        pg.on("pageerror", lambda e: print("PAGE ERROR", e))
        pg.on("console", lambda m: print("JS", m.text[:280]) if m.type == "error" else None)
        pg.goto("http://127.0.0.1:%d/index.html" % httpd.server_port)
        pg.wait_for_function("Sim.ready")
        pg.add_script_tag(path=str(ROOT / "tools/movie.js"))
        duration = pg.evaluate("movie.duration")
        print("Duration", duration, "seconds")
        if times:
            for t in times:
                encoded = pg.evaluate('t=>movie.frame(t).toDataURL("image/png").split(",")[1]', t)
                path = WORK / ("film%g.png" % t)
                path.write_bytes(base64.b64decode(encoded))
                print(path)
        else:
            total = round(fps * duration)
            path = WORK / "film.mp4"
            command = [
                "ffmpeg",
                "-loglevel",
                "error",
                "-nostdin",
                "-y",
                "-f",
                "image2pipe",
                "-vcodec",
                "png",
                "-framerate",
                str(fps),
                "-i",
                "pipe:0",
                "-vf",
                "scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p",
                "-c:v",
                "libx264",
                "-crf",
                "15",
                "-preset",
                "fast",
                "-threads",
                "8",
                "-color_primaries",
                "bt709",
                "-colorspace",
                "bt709",
                "-color_trc",
                "bt709",
                "-an",
                "-movflags",
                "+faststart",
                "-metadata",
                "title=EAST · 托卡马克放电演化",
                str(path),
            ]
            proc = subprocess.Popen(command, stdin=subprocess.PIPE)
            start = time.monotonic()
            try:
                for i in range(total):
                    encoded = pg.evaluate(
                        't=>movie.frame(t).toDataURL("image/png").split(",")[1]', i / fps
                    )
                    proc.stdin.write(base64.b64decode(encoded))
                    if i % 150 == 0:
                        print(
                            "Frame", i, "/", total, round(time.monotonic() - start, 1), "s", flush=True
                        )
            finally:
                proc.stdin.close()
                rc = proc.wait()
            if rc:
                raise SystemExit(rc)
            os.replace(path, ROOT / "media/EAST.mp4")
            print("Done in", round(time.monotonic() - start, 1), "s")
        b.close()
        httpd.shutdown()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("times", nargs="*", type=float)
    parser.add_argument("--fps", type=int, default=30)
    args = parser.parse_args()
    render(args.times, args.fps)
