#!/usr/bin/env bash
# 业务数据迁移（ClickHouse Native 格式，逐表导出/导入）
# 导出： CH_USER=xx CH_PASS=xx ./data_migrate.sh export <目录> [库名...]
# 导入： CH_USER=xx CH_PASS=xx ./data_migrate.sh import <目录>
# 默认库：zhejiang_vpp_data zhejiang_vpp_data_extend；导入前目标库表结构需已由 install.sh 建好。
set -euo pipefail
act="${1:?export|import}"; dir="${2:?目录}"; shift 2
CH_HOST="${CH_HOST:-127.0.0.1}"
chc(){ CLICKHOUSE_PASSWORD="${CH_PASS:-}" clickhouse-client --host "$CH_HOST" --user "${CH_USER:-default}" "$@"; }
case "$act" in
  export)
    mkdir -p "$dir"
    dbs=("$@"); [ ${#dbs[@]} -gt 0 ] || dbs=(zhejiang_vpp_data zhejiang_vpp_data_extend)
    for db in "${dbs[@]}"; do
      for t in $(chc -q "SELECT name FROM system.tables WHERE database='$db' AND engine LIKE '%MergeTree' AND name NOT LIKE '%bak%' ORDER BY name"); do
        echo "导出 $db.$t"
        chc -q "SELECT * FROM $db.$t FORMAT Native" | gzip -1 > "$dir/$db.$t.native.gz"
      done
    done ;;
  import)
    for f in "$dir"/*.native.gz; do
      n="$(basename "$f" .native.gz)"
      echo "导入 $n"
      zcat "$f" | chc -q "INSERT INTO $n FORMAT Native"
    done
    echo "导入完成。如导入的是 ODS 原始数据，请执行一次数仓构建： sudo systemctl start vpp-fusion-dwh.service" ;;
  *) echo "用法见脚本头部"; exit 1 ;;
esac
