#!/usr/bin/env bash
# 虚拟电厂数据融合系统 卸载：停止并移除服务、定时作业、Nginx 配置与程序目录
# 用法： sudo ./uninstall.sh           保留配置口令、日志、算例台账数据与数据库
#        sudo ./uninstall.sh --purge   同时删除配置、日志与算例台账数据（数据库始终保留，需要时由 DBA 手工删除）
set -euo pipefail
PKG_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck disable=SC1091
source "$PKG_DIR/install.conf"
[ "$(id -u)" -eq 0 ] || { echo "请用 root 执行"; exit 1; }
units=$(systemctl list-unit-files 'vpp-fusion-*' --no-legend 2>/dev/null | awk '{print $1}')
for u in $units; do systemctl disable --now "$u" 2>/dev/null || true; rm -f "/etc/systemd/system/$u"; done
systemctl daemon-reload
rm -f /etc/nginx/conf.d/vpp-fusion.conf && nginx -t && systemctl reload nginx
if [ "${1:-}" = --purge ]; then
  rm -rf "${INSTALL_PREFIX:?}" "${CONF_DIR:?}" "${LOG_DIR:?}"
  echo "已卸载并清除程序、配置、日志（数据库保留）"
else
  find "${INSTALL_PREFIX:?}" -mindepth 1 -maxdepth 1 ! -name data -exec rm -rf {} +
  echo "已卸载；保留 $INSTALL_PREFIX/data、$CONF_DIR、$LOG_DIR 与数据库"
fi
