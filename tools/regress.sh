#!/bin/bash
# 浏览器整局回归：每步把界面交给驱动脚本处理，结果写进日志；遇到不认识的界面就停。
cd "$(dirname "$0")/.."
source tools/ab.sh
ensure_game
LOG=${LOG:-/tmp/abyss-regress.log}; : > "$LOG"
MAX=${1:-600}
for i in $(seq 1 "$MAX"); do
  out=$($AB eval "$(cat tools/drive.js)" 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | tr -d '"' | head -3 | tr '\n' ' ')
  echo "$i $out" >> "$LOG"
  if [ "$out" = "$prev" ]; then same=$((same + 1)); else same=0; prev=$out; fi      # 同一步重复太多次就是卡住了（比如软锁在某个面板里）
  if [ "$same" -ge 12 ]; then echo "STOP at step $i: no progress ($out)"; tail -3 "$LOG"; exit 1; fi
  case "$out" in *STUCK*|*end*|*Error*|*error*|*timed\ out*|"") echo "STOP at step $i: $out"; tail -5 "$LOG"; exit 1;; esac
  $AB wait 300 >/dev/null 2>&1
done
echo "reached max steps"; tail -3 "$LOG"
