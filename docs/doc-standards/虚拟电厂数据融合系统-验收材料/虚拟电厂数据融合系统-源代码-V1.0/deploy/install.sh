#!/usr/bin/env bash
# 虚拟电厂数据融合系统 V1.0 安装脚本
# 用法：  sudo ./install.sh                 按 install.conf 安装
#         sudo ./install.sh --dry-run       只做环境检查并打印将执行的动作
#         ./install.sh --user-test DIR      非 root 自检模式：仅解包程序与依赖到 DIR，不碰 systemd/Nginx/数据库
set -euo pipefail

PKG_DIR="$(cd "$(dirname "$0")" && pwd)"
VERSION="$(cat "$PKG_DIR/VERSION")"
MODE=install
USER_TEST_DIR=""
case "${1:-}" in
  --dry-run) MODE=dry ;;
  --user-test) MODE=usertest; USER_TEST_DIR="${2:?用法: ./install.sh --user-test <目录>}" ;;
  ""|--install) ;;
  -h|--help) sed -n '2,6p' "$0"; exit 0 ;;
  *) echo "未知参数: $1"; exit 1 ;;
esac

# shellcheck disable=SC1091
source "$PKG_DIR/install.conf"

info()  { printf '\033[32m[信息]\033[0m %s\n' "$*"; }
warn()  { printf '\033[33m[警告]\033[0m %s\n' "$*"; }
die()   { printf '\033[31m[错误]\033[0m %s\n' "$*"; exit 1; }
run()   { if [ "$MODE" = dry ]; then echo "  + $*"; else "$@"; fi; }
randpw(){ python3 -c 'import secrets,string,sys;a=string.ascii_letters+string.digits;print("".join(secrets.choice(a) for _ in range(int(sys.argv[1]))))' "${1:-16}"; }
ask()   { # ask VAR 提示 [secret]
  local __v="$1" __p="$2" __s="${3:-}" __in
  [ -n "${!__v:-}" ] && return 0
  [ "$MODE" = dry ] && { printf -v "$__v" '%s' '<dry-run>'; return 0; }
  if [ -n "$__s" ]; then read -r -s -p "$__p: " __in; echo; else read -r -p "$__p: " __in; fi
  printf -v "$__v" '%s' "$__in"
}

# ---------------- 0. 非 root 自检模式 ----------------
if [ "$MODE" = usertest ]; then
  mkdir -p "$USER_TEST_DIR"
  cp -a "$PKG_DIR/app/." "$USER_TEST_DIR/"
  PYTHONNOUSERSITE=1 python3 -m pip install -q --disable-pip-version-check --no-index --find-links "$PKG_DIR/deps/wheels" --target "$USER_TEST_DIR/pylib" reportlab
  info "已解包到 $USER_TEST_DIR （api/ ext/ etl/ algo/ web/ pylib/）"
  exit 0
fi

# ---------------- 1. 环境检查 ----------------
[ "$(id -u)" -eq 0 ] || [ "$MODE" = dry ] || die "请用 root 执行（sudo ./install.sh）"
info "虚拟电厂数据融合系统 V$VERSION 安装（模式：$MODE）"
[[ "$URL_PREFIX" =~ ^vpp[A-Za-z0-9_-]*$ ]] || die "URL_PREFIX 必须以 vpp 开头且只含字母数字下划线连字符：$URL_PREFIX"
for c in python3 nginx systemctl openssl curl flock; do command -v "$c" >/dev/null || die "缺少依赖命令：$c"; done
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' || die "需要 Python 3.9 及以上"
PYVER="$(python3 -c 'import sys;print("%d.%d"%sys.version_info[:2])')"
ARCH="$(uname -m)"
info "Python $PYVER / $ARCH / $(nginx -v 2>&1 | sed 's/.*\///')"
if [ "$ARCH" != aarch64 ] || [ "$PYVER" != 3.9 ]; then
  warn "随包离线依赖为 aarch64 + Python 3.9 版本；当前环境不匹配时 PDF 报告导出依赖需联网安装（pip install reportlab），其余功能不受影响"
fi
port_busy() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$1\$"; }
for p in "$WEB_PORT" "$API_PORT" "$EXT_PORT"; do
  if port_busy "$p"; then
    if systemctl is-active -q vpp-fusion-api 2>/dev/null; then warn "端口 $p 已占用（检测到已安装的 vpp-fusion，将按升级处理）"
    else die "端口 $p 已被占用，请在 install.conf 中修改"; fi
  fi
done
if [ "$INIT_DB" = yes ] || [ "$CREATE_CH_USERS" = yes ]; then
  command -v clickhouse-client >/dev/null || die "INIT_DB/CREATE_CH_USERS=yes 需要 clickhouse-client"
fi

ask CH_RO_PASS "ClickHouse 只读账号 $CH_RO_USER 的口令" s
ask CH_RW_PASS "ClickHouse 读写账号 $CH_RW_USER 的口令" s
if [ "$INIT_DB" = yes ] || [ "$CREATE_CH_USERS" = yes ]; then
  ask CH_ADMIN_PASS "ClickHouse 管理账号 $CH_ADMIN_USER 的口令（仅本次初始化使用，不保存）" s
fi
GEN_ADMIN=""; GEN_VIEW=""
[ -n "$ADMIN_PASS" ] || { ADMIN_PASS="$(randpw 14)"; GEN_ADMIN=1; }
[ -n "$VIEW_PASS" ]  || { VIEW_PASS="$(randpw 14)";  GEN_VIEW=1; }

CH_HOSTNAME="${CH_HOST%%:*}"
chc() { # 以管理账号执行 SQL（口令经环境变量传入，不出现在进程参数中）
  CLICKHOUSE_PASSWORD="$CH_ADMIN_PASS" clickhouse-client --host "$CH_HOSTNAME" --user "$CH_ADMIN_USER" "$@"
}

# ---------------- 2. 数据库 ----------------
if [ "$CREATE_CH_USERS" = yes ]; then
  info "创建 ClickHouse 账号并授权（已存在则跳过）"
  if [ "$MODE" != dry ]; then
    chc -q "CREATE USER IF NOT EXISTS $CH_RO_USER IDENTIFIED WITH sha256_password BY '$CH_RO_PASS'"
    chc -q "CREATE USER IF NOT EXISTS $CH_RW_USER IDENTIFIED WITH sha256_password BY '$CH_RW_PASS'"
  else echo "  + CREATE USER $CH_RO_USER / $CH_RW_USER"; fi
fi
if [ "$INIT_DB" = yes ]; then
  info "初始化数据库结构"
  for f in 00_create_databases.sql 01_zhejiang_vpp_data.sql 02_zhejiang_vpp_data_extend.sql; do
    run chc --multiquery --queries-file "$PKG_DIR/db/$f"
  done
  if [ "$MODE" != dry ]; then
    n="$(chc -q "SELECT count() FROM $CH_EXT_DB.dim_meta_param")"
    if [ "$n" = 0 ]; then info "导入扩展库初始化数据"; chc --multiquery --queries-file "$PKG_DIR/db/03_extend_seed.sql"
    else info "扩展库已有数据（$n 行），跳过初始化数据导入"; fi
  fi
fi
if [ "$CREATE_CH_USERS" = yes ]; then
  run chc -q "GRANT SELECT ON $CH_DB.* TO $CH_RO_USER"
  run chc -q "GRANT SELECT ON $CH_EXT_DB.* TO $CH_RO_USER"
  run chc -q "GRANT ALL ON $CH_DB.* TO $CH_RW_USER"   # ETL 需建临时表、EXCHANGE TABLES、OPTIMIZE 等
  run chc -q "GRANT SELECT ON $CH_EXT_DB.* TO $CH_RW_USER"
fi

# ---------------- 3. 程序文件 ----------------
info "安装程序到 $INSTALL_PREFIX"
id "$RUN_USER" >/dev/null 2>&1 || run useradd --system --no-create-home --shell /sbin/nologin "$RUN_USER"
run mkdir -p "$INSTALL_PREFIX" "$INSTALL_PREFIX/data" "$CONF_DIR" "$LOG_DIR"
for d in api ext etl algo; do
  run rm -rf "${INSTALL_PREFIX:?}/$d"; run cp -a "$PKG_DIR/app/$d" "$INSTALL_PREFIX/$d"
done
run rm -rf "${INSTALL_PREFIX:?}/web"; run mkdir -p "$INSTALL_PREFIX/web"
run cp -a "$PKG_DIR/app/web" "$INSTALL_PREFIX/web/$URL_PREFIX"
info "安装离线依赖（reportlab，用于 PDF 报告导出）"
run rm -rf "$INSTALL_PREFIX/pylib"
if ! run env PYTHONNOUSERSITE=1 python3 -m pip install -q --disable-pip-version-check --no-index --find-links "$PKG_DIR/deps/wheels" --target "$INSTALL_PREFIX/pylib" reportlab; then
  warn "离线依赖安装失败，PDF 报告导出不可用；其余功能不受影响"
fi
run chown -R root:root "$INSTALL_PREFIX"
run chown -R "$RUN_USER:$RUN_USER" "$INSTALL_PREFIX/data" "$INSTALL_PREFIX/etl" "$LOG_DIR"
run chmod 755 "$INSTALL_PREFIX"

# ---------------- 4. 配置与口令 ----------------
info "写入配置 $CONF_DIR（口令文件 640 root:$RUN_USER）"
wfile() { # wfile 路径 内容
  if [ "$MODE" = dry ]; then echo "  + write $1"; return; fi
  umask 027; printf '%s\n' "$2" > "$1"; chown "root:$RUN_USER" "$1"; chmod 640 "$1"
}
run chown "root:$RUN_USER" "$CONF_DIR"; run chmod 750 "$CONF_DIR"
wfile "$CONF_DIR/authpass" "$ADMIN_PASS"
wfile "$CONF_DIR/viewpass" "$VIEW_PASS"
[ -s "$CONF_DIR/tokensecret" ] || wfile "$CONF_DIR/tokensecret" "$(randpw 48)"
wfile "$CONF_DIR/api.env" "CH_HOST=$CH_HOST
CH_DB=$CH_DB
CH_USER=$CH_RO_USER
CH_PASS=$CH_RO_PASS
PORT=$API_PORT
AUTH_USER=$ADMIN_USER
VIEW_USER=$VIEW_USER
AUTH_PASS_FILE=$CONF_DIR/authpass
VIEW_PASS_FILE=$CONF_DIR/viewpass
VPP_TOKEN_SECRET_FILE=$CONF_DIR/tokensecret
FRONTEND_DIR=$INSTALL_PREFIX/web/$URL_PREFIX
LAB_DB=$INSTALL_PREFIX/data/lab_cases.db
SNAP_SEED=0
PYTHONPATH=$INSTALL_PREFIX/pylib"
wfile "$CONF_DIR/ext.env" "CH_HOST=$CH_HOST
CH_DB=$CH_DB
EXT_DB=$CH_EXT_DB
CH_USER=$CH_RO_USER
CH_PASS=$CH_RO_PASS
PORT=$EXT_PORT"
wfile "$CONF_DIR/job.env" "CH_URL=http://$CH_HOST
CH_DB=$CH_DB
CH_USER=$CH_RW_USER
CH_PASS=$CH_RW_PASS"

# ---------------- 5. systemd ----------------
info "安装 systemd 服务与定时作业"
render() { sed -e "s#@PREFIX@#$INSTALL_PREFIX#g" -e "s#@CONF@#$CONF_DIR#g" -e "s#@LOG@#$LOG_DIR#g" \
               -e "s#@USER@#$RUN_USER#g" "$1"; }
UNITS=(vpp-fusion-api.service vpp-fusion-ext.service vpp-fusion-dwh.service vpp-fusion-dwh.timer
       vpp-fusion-weather.service vpp-fusion-weather.timer)
for u in "${UNITS[@]}"; do
  if [ "$MODE" = dry ]; then echo "  + /etc/systemd/system/$u"; else render "$PKG_DIR/conf/systemd/$u" > "/etc/systemd/system/$u"; fi
done
# 算法参数拟合作业：名称|脚本|日志变量|调度
ALGO_JOBS="fcst-hier|forecast_hier.py|FH_LOG|*-*-* 03:17:00
cbl|cbl_potential.py|CBL_LOG|*-*-* 03:40:00
gapalloc|gap_allocate.py|GA_LOG|*-*-* 03:50:00
ultrashort|ultrashort_fit.py|US_LOG|*-*-* 04:00:00
cluster|cluster_users.py|CL_LOG|Sun *-*-* 04:10:00
d2synth|d2_synth.py|D2_LOG|Sun *-*-* 04:25:00
tempresp|temp_response.py|TR_LOG|Sun *-*-* 04:35:00
algo-opt|optimize_algos.py|ALGO_OPT_LOG|*-*-* *:33:00"
TIMERS=(vpp-fusion-dwh.timer)
[ "$ENABLE_WEATHER" = yes ] && TIMERS+=(vpp-fusion-weather.timer)
while IFS='|' read -r name script logvar cal; do
  u="vpp-fusion-$name"
  if [ "$MODE" = dry ]; then echo "  + /etc/systemd/system/$u.{service,timer}  ($script, $cal)"
  else
    render "$PKG_DIR/conf/systemd/vpp-fusion-algo.service.tpl" | sed -e "s#@SCRIPT@#$script#g" -e "s#@LOGVAR@#$logvar#g" \
      -e "s#@NAME@#$name#g" > "/etc/systemd/system/$u.service"
    render "$PKG_DIR/conf/systemd/vpp-fusion-algo.timer.tpl" | sed -e "s#@CAL@#$cal#g" -e "s#@NAME@#$name#g" \
      > "/etc/systemd/system/$u.timer"
  fi
  TIMERS+=("$u.timer")
done <<< "$ALGO_JOBS"
run systemctl daemon-reload
run systemctl enable --now vpp-fusion-api.service vpp-fusion-ext.service
if [ "$MODE" = dry ]; then echo "  + systemctl restart vpp-fusion-api vpp-fusion-ext"
else systemctl restart vpp-fusion-api.service vpp-fusion-ext.service; fi
if [ "$ENABLE_TIMERS" = yes ]; then run systemctl enable --now "${TIMERS[@]}"; fi

# ---------------- 6. Nginx ----------------
info "配置 Nginx（HTTPS $WEB_PORT，访问路径 /$URL_PREFIX/）"
if [ -z "$SSL_CERT" ]; then
  SSL_CERT=/etc/nginx/ssl/vpp-fusion.crt; SSL_KEY=/etc/nginx/ssl/vpp-fusion.key
  if [ ! -s "$SSL_CERT" ]; then
    run mkdir -p /etc/nginx/ssl
    run openssl req -x509 -nodes -newkey rsa:2048 -days 3650 -subj "/CN=vpp-fusion" \
        -keyout "$SSL_KEY" -out "$SSL_CERT"
    run chmod 600 "$SSL_KEY"
    info "已生成自签名证书 $SSL_CERT（正式环境建议替换为受信任证书）"
  fi
fi
NGX=/etc/nginx/conf.d/vpp-fusion.conf
if [ "$MODE" = dry ]; then echo "  + write $NGX"; else
  sed -e "s#@WEB_PORT@#$WEB_PORT#g" -e "s#@SERVER_NAME@#$SERVER_NAME#g" -e "s#@SSL_CERT@#$SSL_CERT#g" \
      -e "s#@SSL_KEY@#$SSL_KEY#g" -e "s#@PREFIX_URL@#$URL_PREFIX#g" -e "s#@WEBROOT@#$INSTALL_PREFIX/web#g" \
      -e "s#@API_PORT@#$API_PORT#g" -e "s#@EXT_PORT@#$EXT_PORT#g" "$PKG_DIR/conf/nginx/vpp-fusion.conf.tpl" > "$NGX"
fi
# SELinux 为 Enforcing 时：允许 Nginx 读取静态目录并反向代理到本机端口
if command -v getenforce >/dev/null && [ "$(getenforce)" = Enforcing ]; then
  run chcon -R -t httpd_sys_content_t "$INSTALL_PREFIX/web"
  run setsebool -P httpd_can_network_connect 1
fi
run nginx -t
run systemctl reload nginx

# ---------------- 7. 自检 ----------------
if [ "$MODE" = dry ]; then info "dry-run 结束，未做任何修改"; exit 0; fi
sleep 3
WEB_PORT="$WEB_PORT" URL_PREFIX="$URL_PREFIX" CONF_DIR="$CONF_DIR" ADMIN_USER="$ADMIN_USER" "$PKG_DIR/check.sh" || warn "自检未全部通过，请查看 $LOG_DIR 下日志"

echo
info "安装完成：https://<服务器地址>:$WEB_PORT/$URL_PREFIX/"
[ -n "$GEN_ADMIN" ] && info "管理员 $ADMIN_USER 初始口令：$ADMIN_PASS （已写入 $CONF_DIR/authpass，请妥善保管并及时修改）"
[ -n "$GEN_VIEW" ]  && info "只读账号 $VIEW_USER 初始口令：$VIEW_PASS （已写入 $CONF_DIR/viewpass）"
info "业务数据：新环境需将 $CH_DB 的 ODS 原始数据导入后执行一次数仓构建，见《安装部署说明》第 5 节"
