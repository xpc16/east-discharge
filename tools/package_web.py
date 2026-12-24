"""Build the offline demo and optionally stage a clean directory for the static site."""

import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

ROOT = Path(__file__).resolve().parents[1]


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
    args = parser.parse_args()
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
        "web/" + s + ".js" for s in "machine lsn usn dn lim torus player section signals app".split()
    ]
    files += [
        "data/" + c + b + ".csv" for c in ["lsn", "usn", "dn", "lim"] for b in ["", "-disruption"]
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
        (args.site / "README.md").write_text(public_readme(online=True))
        print(f"Website: {args.site}  {len(files)} files")


if __name__ == "__main__":
    main()
