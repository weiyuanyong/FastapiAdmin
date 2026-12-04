#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""数仓重建 ETL · dwd_adjustable_capacity 增量补齐(幂等)。

背景:本表被后端引用最多(历史实绩日历/月度趋势/事件列表/用户参与次数),
但此前【没有任何脚本在维护】——它是一次性导入的存量。2026 年 ODS 由 build_sim2026.py
延伸后,DWD 原地不动,形成整整一年的断层,历史实绩页因"近365天窗口内无正值实绩"整页为空。

口径(已按存量逐行验证:DWD 28254 行 == ODS(≤2025) ⋈ 档案 28254 行,一行不多一行不少):
  DWD = ods_adjustable_capacity ⋈ 用户属性
  事件级字段(user_name/plan_*/actual_load_kw/adjust_type/data_date)取自 ODS;
  用户级字段(province/city/county/standard_county/station/device_type/industry0~3
  + desensitized_user_name)按 user_no 沿用 DWD 存量——存量内这些字段每户唯一,无歧义。
  档案表没有 standard_county 与 desensitized_user_name 两列,故新用户只能留空并告警。

做法:比对两侧逐日行数,只对不一致的日期做「删该日 + 重插该日」,其余日期不动。
"""
import os, sys, urllib.request

CH = os.environ.get("CH_URL", "http://100.116.130.126:8123"); DB = "zhejiang_vpp_data"
_HDR = {"X-ClickHouse-User": os.environ.get("CH_USER", "default"),
        "X-ClickHouse-Key": os.environ.get("CH_PASS", "")}
ATTR = "_dwd_user_attr"   # 用户属性临时表


def x(sql, t=300):
    r = urllib.request.Request(CH + "/?database=%s&max_execution_time=%d" % (DB, t),
                               data=sql.encode(), headers=_HDR)
    try:
        return urllib.request.urlopen(r, timeout=t + 20).read().decode()
    except urllib.error.HTTPError as e:
        print("CH ERR:", e.read().decode()[:400]); raise


def counts(tbl):
    out = {}
    for ln in x("SELECT toString(data_date), count() FROM %s GROUP BY data_date FORMAT TSV" % tbl).splitlines():
        if not ln.strip():
            continue
        d, n = ln.split("\t")
        out[d] = int(n)
    return out


COLS = ("user_no, user_name, data_date, province, city, county, standard_county, station, device_type, "
        "industry0, industry1, industry2, industry3, plan_name, plan_type, plan_start_time, plan_end_time, "
        "actual_load_kw, adjust_type, update_time, desensitized_user_name")

SEL = """SELECT a.user_no, a.user_name, a.data_date,
       u.province, u.city, u.county, u.standard_county, u.station, u.device_type,
       u.industry0, u.industry1, u.industry2, u.industry3,
       a.plan_name, a.plan_type, a.plan_start_time, a.plan_end_time,
       a.actual_load_kw, a.adjust_type, now(), u.desensitized_user_name
FROM ods_adjustable_capacity a INNER JOIN %s u ON a.user_no = u.user_no
WHERE a.data_date IN (%s)"""


def build_attr():
    """用户属性表:DWD 存量优先;存量没有的户退档案表(标准区划/脱敏名无源,留空)。"""
    x("DROP TABLE IF EXISTS %s" % ATTR)
    x("""CREATE TABLE %s (user_no String, province String, city String, county String,
         standard_county String, station String, device_type String, industry0 String,
         industry1 String, industry2 String, industry3 String, desensitized_user_name String)
         ENGINE = MergeTree ORDER BY user_no""" % ATTR)
    x("""INSERT INTO %s SELECT user_no, any(province), any(city), any(county), any(standard_county),
         any(station), any(device_type), any(industry0), any(industry1), any(industry2),
         any(industry3), any(desensitized_user_name)
         FROM dwd_adjustable_capacity GROUP BY user_no""" % ATTR)
    # 存量里没有的户:退档案表(行业列沿用与存量一致的门类前缀清洗)
    RE = (r"^([（(][一二三四五六七八九十0-9]+[）)]|[0-9]+\.|[一二三四五六七八九十]+、|"
          r"[⑴⑵⑶⑷⑸⑹⑺⑻⑼⑽⑾⑿①②③④⑤⑥⑦⑧⑨⑩]+)\s*")
    n = x("""INSERT INTO %s SELECT p.user_no, p.province, p.city, p.county, '', p.station, p.device_type,
             p.industry0,
             replaceRegexpOne(p.industry1,'%s',''),
             replaceRegexpOne(p.industry2,'%s',''),
             replaceRegexpOne(p.industry3,'%s',''), ''
             FROM ods_user_profile_data p
             WHERE p.user_no IN (SELECT DISTINCT user_no FROM ods_adjustable_capacity)
               AND p.user_no NOT IN (SELECT user_no FROM dwd_adjustable_capacity)""" % (ATTR, RE, RE, RE))
    miss = int(x("SELECT count() FROM %s WHERE desensitized_user_name='' FORMAT TSV" % ATTR).strip() or 0)
    if miss:
        print("  ! %d 户在 DWD 存量中不存在,脱敏名与标准区划留空(档案表无此二列)" % miss)


if __name__ == "__main__":
    print("== dwd_adjustable_capacity 增量补齐 ==")
    ods, dwd = counts("ods_adjustable_capacity"), counts("dwd_adjustable_capacity")
    bad = sorted(d for d, n in ods.items() if dwd.get(d) != n)
    extra = sorted(d for d in dwd if d not in ods)
    if extra:
        print("  ! DWD 有 %d 个日期在 ODS 中已不存在(不自动删除,请人工确认): %s"
              % (len(extra), ", ".join(extra[:5]) + ("…" if len(extra) > 5 else "")))
    if not bad:
        print("  逐日行数一致(%d 天),无需补齐" % len(ods)); sys.exit(0)
    print("  待补齐 %d 天,共 %d 行" % (len(bad), sum(ods[d] for d in bad)))
    build_attr()
    for i in range(0, len(bad), 200):          # 分批,避免 IN 列表与分区数过大
        chunk = bad[i:i + 200]
        lst = ",".join("toDate('%s')" % d for d in chunk)
        x("ALTER TABLE dwd_adjustable_capacity DELETE WHERE data_date IN (%s)" % lst, t=180)
    x("SELECT 1")  # 让上面的 mutation 有机会落地
    for i in range(0, len(bad), 200):
        chunk = bad[i:i + 200]
        lst = ",".join("toDate('%s')" % d for d in chunk)
        x("INSERT INTO dwd_adjustable_capacity (%s) %s" % (COLS, SEL % (ATTR, lst)), t=300)
    x("DROP TABLE IF EXISTS %s" % ATTR)
    o2, d2 = counts("ods_adjustable_capacity"), counts("dwd_adjustable_capacity")
    still = [d for d, n in o2.items() if d2.get(d) != n]
    print("  完成:ODS %d 行 / DWD %d 行%s"
          % (sum(o2.values()), sum(d2.values()), "" if not still else "  !! 仍有 %d 天不一致" % len(still)))
    if still:
        sys.exit(1)
