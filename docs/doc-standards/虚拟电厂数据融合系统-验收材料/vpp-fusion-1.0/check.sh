#!/usr/bin/env bash
# 虚拟电厂数据融合系统 部署自检：服务状态、页面、接口、登录
# 用法： sudo ./check.sh        （读取 install.conf；需能读取 CONF_DIR 下口令文件以验证登录）
set -uo pipefail
PKG_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck disable=SC1091
source "$PKG_DIR/install.conf"
BASE="https://127.0.0.1:${WEB_PORT}/${URL_PREFIX}"
ok=0; bad=0
pass(){ printf '  \033[32m通过\033[0m  %s\n' "$*"; ok=$((ok+1)); }
fail(){ printf '  \033[31m失败\033[0m  %s\n' "$*"; bad=$((bad+1)); }
code(){ curl -sk -o /dev/null -w '%{http_code}' --max-time 20 "$@"; }

echo "== 服务状态"
for u in vpp-fusion-api vpp-fusion-ext nginx; do
  systemctl is-active -q "$u" && pass "$u 运行中" || fail "$u 未运行"
done
echo "== 页面与接口"
c=$(code "$BASE/login.html"); [ "$c" = 200 ] && pass "登录页 $c" || fail "登录页 $c"
c=$(code "$BASE/api/sim/health"); [ "$c" = 200 ] && pass "主业务服务健康检查 $c" || fail "主业务服务健康检查 $c"
c=$(code "$BASE/api/lab/groups"); [ "$c" = 401 ] && pass "未登录访问受保护接口被拦截 $c" || fail "未登录访问受保护接口应返回 401，实际 $c"
c=$(code "$BASE/api/ext/master"); [ "$c" = 200 ] && pass "外部关联数据服务可达 $c" || fail "外部关联数据服务 $c"
if [ -r "$CONF_DIR/authpass" ]; then
  body=$(printf '{"username":"%s","password":"%s"}' "$ADMIN_USER" "$(cat "$CONF_DIR/authpass")")
  r=$(curl -sk --max-time 20 -H 'Content-Type: application/json' -d "$body" "$BASE/api/login")
  echo "$r" | grep -q '"token"' && pass "管理员登录" || fail "管理员登录：$(echo "$r" | head -c 120)"
else
  echo "  跳过  管理员登录（无权读取 $CONF_DIR/authpass，请用 sudo 执行）"
fi
echo "== 定时作业"
systemctl list-timers --all 2>/dev/null | grep -c vpp-fusion | xargs -I{} echo "  已注册 {} 个定时作业"
echo
echo "通过 $ok 项，失败 $bad 项"
[ "$bad" -eq 0 ]
