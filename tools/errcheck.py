"""读 agent-browser errors --json 的输出，只打印此前没见过的报错。
agent-browser 的错误记录跨页面累积，所以用 /tmp/abyss-known-errors.txt 记住已经报过的。"""
import json, os, sys
KNOWN = "/tmp/abyss-known-errors.txt"
try:
    es = json.load(sys.stdin)["data"]["errors"]
except Exception as e:
    print("errors 输出无法解析：", e); sys.exit(0)
known = set(open(KNOWN).read().splitlines()) if os.path.exists(KNOWN) else set()
new = [e for e in es if e["text"].splitlines()[0] not in known]
print("errors total", len(es), "new", len(new))
for e in new:
    print(e["text"][:600])
    known.add(e["text"].splitlines()[0])
open(KNOWN, "w").write("\n".join(sorted(known)))
