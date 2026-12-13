# Merge modular sandboxes back into the main short folder, by owned files.
# Backs up main first (backup/<name>_<time>/), copies each sandbox's owned files, and reports missing/unchanged files.
# Usage: python3 templates/scripts/bridge_merge.py [--root .] [--name bridge] [cam,world,mat,char,post]
import argparse
import filecmp
import os
import shutil
import time

OWN = {
    "cam": ["story.ts"],
    "world": ["world.ts", "lights.ts", "shade.ts", "grade.ts"],
    "mat": ["paint.ts", "build.ts"],
    "char": ["toon.ts", "cast.ts", "cardshade.ts"],
    "post": ["ink.ts", "Bridge.tsx", "lensblur.ts"],
}

p = argparse.ArgumentParser(description="Merge owned sandbox files back into main video folder.")
p.add_argument("--root", default=os.environ.get("BRIDGE_PROJECT_ROOT", "."), help="Project root (default: .)")
p.add_argument("--name", default="bridge", help="Short folder name under src/videos/ (default: bridge)")
p.add_argument("boxes", nargs="?", default=",".join(OWN), help="Comma-separated sandbox roles")
args = p.parse_args()

ROOT = os.path.abspath(args.root)
MAIN = os.path.join(ROOT, "src/videos", args.name)
which = [b for b in args.boxes.split(",") if b]
bak = os.path.join(ROOT, "backup", time.strftime(f"{args.name}_%Y%m%d_%H%M%S"))
shutil.copytree(MAIN, bak)
print("backup ->", bak)
for box in which:
    src = os.path.join(ROOT, "src/videos", f"{args.name}_{box}")
    for f in OWN[box]:
        a, b = os.path.join(src, f), os.path.join(MAIN, f)
        if not os.path.exists(a):
            print(f"  {box}: {f} not in sandbox (skipped)")
            continue
        if os.path.exists(b) and filecmp.cmp(a, b, shallow=False):
            print(f"  {box}: {f} unchanged")
            continue
        shutil.copy2(a, b)
        print(f"  {box}: {f} -> main")
