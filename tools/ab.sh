#!/bin/bash
# 浏览器测试辅助：沙箱 Chromium 是多会话共享的，别的会话可能把标签页导航走或切到后台。
# 每次操作前：找到游戏所在的标签页并切到前台 → 校验 URL → 需要时新开标签页。
# 用法：source tools/ab.sh && ensure_game && $AB eval 'G.debug.state()'
export AGENT_BROWSER_SESSION=abyss
AB="timeout 90 agent-browser"
URL=http://localhost:51036/abyss-corridor/index.html
strip() { sed 's/\x1b\[[0-9;]*m//g'; }
ensure_game() {
  local idx u
  idx=$($AB tab list 2>/dev/null | strip | sed -n 's/.*\[\([0-9]*\)\].*abyss-corridor.*/\1/p' | head -1)
  if [ -n "$idx" ]; then $AB tab "$idx" >/dev/null 2>&1; fi
  u=$($AB get url 2>/dev/null | strip)
  if [[ "$u" != *"/abyss-corridor/"* ]]; then
    echo "[ab] 当前页不是游戏（$u），新开标签页"
    $AB tab new "$URL" >/dev/null 2>&1
    $AB wait 2500 >/dev/null 2>&1
  fi
}
# 带时间戳重新导航，避免脚本缓存
reload() {
  $AB open "$URL?_=$(date +%s)" >/dev/null 2>&1; $AB wait 2500 >/dev/null 2>&1; ensure_game
  # 浏览器会按「上次修改时间的 10%」启发式缓存脚本：刚改完就刷新，可能还在用旧版。
  # 所以先强制重新校验每个脚本和样式表，再刷一次页面。
  $AB eval '(async () => { const u = [...document.scripts].map(s => s.src).filter(Boolean).concat([...document.styleSheets].map(s => s.href).filter(Boolean)); await Promise.all(u.map(x => fetch(x, { cache: "reload" }).then(r => r.text()).catch(() => 0))); location.reload(); return u.length; })()' >/dev/null 2>&1
  $AB wait 3000 >/dev/null 2>&1; ensure_game
}
