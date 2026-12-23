"""Contact sheet for looking at many renders at once: sheet.py out.png height file..."""
import os, subprocess, sys
out, height, *files = sys.argv[1:]
n = len(files)
pad = os.environ.get("PAD", "red")
args = ["ffmpeg", "-loglevel", "error", "-y"]
for f in files: args += ["-i", f]
chain = "".join(f"[{i}]scale=-2:{height},pad=iw+12:ih+12:6:6:{pad}[v{i}];" for i in range(n))
joined = "".join(f"[v{i}]" for i in range(n)) + f"hstack=inputs={n}" if n > 1 else "[v0]copy"
subprocess.run(args + ["-filter_complex", chain + joined, out], check=True)
