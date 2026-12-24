"""Build the offline demo and optionally stage a clean directory for the static site."""

import argparse
import base64
import json
import re
import shutil
import subprocess
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
CASES = ("lsn", "usn", "dn", "lim")


def pack_contours(path):
    """Decorrelate uint16 coordinates in time and around the contour, losslessly."""
    import numpy as np

    name = path.stem.upper()
    prefix = f"window.{name}="
    source = path.read_text().strip()
    if not source.startswith(prefix) or not source.endswith(";"):
        raise ValueError(f"Unexpected case data in {path}")
    case = json.loads(source[len(prefix) : -1])
    points = [
        np.frombuffer(base64.b64decode(frame.pop("paths"), validate=True), dtype="<u2")
        for frame in case["frames"]
        if frame["gs"]
    ]
    coords = np.stack(points).reshape(len(points), -1, 2).astype(np.int32)
    change = np.diff(coords, axis=0, prepend=0)
    # Differences are modulo 65536. Zigzag makes small negative values compact too.
    delta = np.diff(change, axis=1, prepend=0).astype(np.int16)
    zigzag = ((delta << 1) ^ (delta >> 15)).astype("<u2")
    # Separating the largely zero high bytes improves both gzip and zstd.
    planes = zigzag.view(np.uint8).reshape(-1, 2).T.tobytes()
    case["pathDeltas"] = base64.b64encode(planes).decode("ascii")
    path.write_text(prefix + json.dumps(case, separators=(",", ":"), allow_nan=False) + ";\n")


def build_stream(directory):
    """Create a seekable, bandwidth-limited HLS copy without changing the download."""
    original = (directory / "media/EAST.mp4").resolve()
    dest = directory / "media/stream"
    dest.mkdir()
    subprocess.run(
        [
            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-n", "-i", str(original),
            "-map", "0:v:0", "-an", "-c:v", "libx264", "-preset", "fast", "-threads", "6",
            "-crf", "19", "-maxrate", "1650k", "-bufsize", "2500k", "-pix_fmt", "yuv420p",
            "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
            "-color_primaries", "bt709", "-colorspace", "bt709", "-color_trc", "bt709",
            "-f", "hls", "-hls_time", "2", "-hls_playlist_type", "vod", "-hls_list_size", "0",
            "-hls_segment_type", "fmp4", "-hls_flags", "independent_segments",
            "-hls_segment_filename", "part%03d.m4s", "EAST.m3u8",
        ],
        cwd=dest,
        check=True,
    )
    manifest = (dest / "EAST.m3u8").read_text().splitlines()
    parts = [line for line in manifest if not line.startswith("#")]
    if (
        not parts
        or manifest[-1] != "#EXT-X-ENDLIST"
        or '#EXT-X-MAP:URI="init.mp4"' not in manifest
        or parts != [f"part{i:03d}.m4s" for i in range(len(parts))]
        or {p.name for p in dest.iterdir()} != {"init.mp4", "EAST.m3u8", *parts}
        or any(p.is_symlink() or not p.is_file() or not p.stat().st_size for p in dest.iterdir())
    ):
        raise ValueError("Invalid or incomplete HLS release")


def prepare_site(directory, hls):
    (directory / "README.md").write_text(public_readme(online=True))
    index = directory / "index.html"
    html = index.read_text()
    for case in CASES:
        pack_contours(directory / "web" / f"{case}.js")
        if case != "lsn":
            # The online player fetches these in the background after the first view.
            tag = f'    <script src="web/{case}.js"></script>\n'
            if html.count(tag) != 1:
                raise ValueError(f"Expected one script tag for {case}")
            html = html.replace(tag, "")
    if hls:
        build_stream(directory)
        app = '<main id="app">'
        if html.count(app) != 1:
            raise ValueError("Missing the video stream mount point")
        html = html.replace(app, '<main id="app" data-hls="media/stream/EAST.m3u8">')
    index.write_text(html)


def public_readme(online=False):
    title, _, body = (ROOT / "README.md").read_text().split("\n\n", 2)
    body, marker, _ = body.partition("网页在本地解码")
    if not marker:
        raise ValueError("Cannot locate the end of the public model documentation")
    body = re.sub(r"\[([^\]]+)\]\(model/[^)]+\)", r"\1", body).strip()
    intro = (
        "[返回演示](./) · [播放视频](media/EAST.mp4)"
        if online
        else "解压后保持目录结构，双击 [index.html](index.html) 即可离线查看演示和 [视频](media/EAST.mp4)。"
    )
    return f"{title}\n\n{intro}\n\n{body}\n\n三维视图使用 [Three.js](web/THREE-LICENSE.txt)。\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, help="Create a new, public-only directory for Caddy")
    parser.add_argument("--hls", action="store_true", help="Add a segmented web video with FFmpeg")
    args = parser.parse_args()
    if args.hls and (not args.site or not shutil.which("ffmpeg")):
        parser.error("--hls requires both --site and FFmpeg")
    if args.site and (args.site.exists() or args.site.is_symlink()):
        parser.error("Choose a new directory so unpublished files cannot be left in the release")
    target = ROOT / "EAST-离线演示.zip"
    files = [
        "index.html",
        "README.md",
        "media/EAST.mp4",
        "web/east.svg",
        "web/style.css",
        "web/THREE-LICENSE.txt",
        "data/LICENSE",
        "data/validation.json",
        "data/resolution.json",
        "data/reference.json",
        "data/pf_active.xml",
        "data/wall.xml",
    ]
    files += [
        "web/" + s + ".js" for s in ("machine", *CASES, "torus", "player", "section", "signals", "app")
    ]
    files += [
        "data/" + c + b + ".csv" for c in CASES for b in ["", "-disruption"]
    ]
    with ZipFile(target.with_suffix(".part"), "w", compression=ZIP_DEFLATED, compresslevel=7) as out:
        for name in files:
            f = ROOT / name
            if f.resolve() != f or not f.is_file() or not f.stat().st_size:
                raise ValueError(f"Not a regular, nonempty release file: {name}")
            if name == "README.md":
                out.writestr(name, public_readme())
            elif f.suffix == ".mp4":
                out.write(f, name, compress_type=ZIP_STORED)
            else:
                out.write(f, name)
    with ZipFile(target.with_suffix(".part")) as z:
        assert z.testzip() is None
        assert set(z.namelist()) == set(files)
        for s in re.findall(r'(?:src|href)="([^"]+)"', z.read("index.html").decode()):
            assert s in files, s
        assert len(json.loads(z.read("data/validation.json"))["cases"]) == 4
    target.with_suffix(".part").replace(target)
    print(f"{target.name}  {len(files)} files  {target.stat().st_size / 1e6:.1f} MB")
    if args.site:
        args.site.mkdir(parents=True, exist_ok=False)
        with ZipFile(target) as z:
            z.extractall(args.site, members=files)
        prepare_site(args.site, args.hls)
        count = sum(p.is_file() for p in args.site.rglob("*"))
        print(f"Website: {args.site}  {count} files")


if __name__ == "__main__":
    main()
