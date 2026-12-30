"""Puts the built page into klima.py: one file to copy to the phone. Run after `bun run build`."""

import base64
import pathlib
import zlib

root = pathlib.Path(__file__).resolve().parent.parent
dist = root / "dist"
ui = {}
for file in sorted(f for f in dist.rglob("*") if f.is_file()):
    ui["/" + file.relative_to(dist).as_posix()] = base64.b64encode(zlib.compress(file.read_bytes(), 9)).decode()
source = (root / "iphone" / "klima.py").read_text("utf-8")
mark = "UI: dict[str, str] = {}  # path: zlib + base64, filled in by build.py\n"
if source.count(mark) != 1:
    raise SystemExit("klima.py has no place for the page.")
out = root / "build" / "klima.py"
out.parent.mkdir(exist_ok=True)
out.write_text(source.replace(mark, "UI = " + repr(ui) + "\n"), "utf-8")
print(out, out.stat().st_size, "bytes")
