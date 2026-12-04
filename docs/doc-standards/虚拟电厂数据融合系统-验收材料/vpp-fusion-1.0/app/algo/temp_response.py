#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""E1 温度响应模型(离线,负荷预测最大外生杠杆)。
用真实 2023-2025 数据,对每个有气象的地市拟合 日峰负荷 ~ 日最高温 的二次曲线
(L = a + b*T + c*T^2,捕捉夏季制冷/冬季制热双向抬升的 U 型)。出:
- R²(温度能解释多少日峰负荷方差)
- 舒适温度 T0=-b/2c(负荷最低点)、夏季灵敏度(T=33°C 处 dL/dT)、冬季灵敏度(T=3°C)
存 vpp_algo_params(module='temp_response',各城市系数)。**实时预测需未来气象feed**(阻塞);
本模型先建好,feed 到位后:预测=相似日基线 + 温度系数×(预报温度-常态温度)。无第三方依赖。"""
import json, urllib.request, urllib.parse, os, datetime

CH = os.environ.get("CH_URL", "http://127.0.0.1:8123")
DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
USER = os.environ.get("CH_USER", ""); PASS = os.environ.get("CH_PASS", "")
LOG = os.environ.get("TR_LOG", "/opt/vpp_algo/temp_response.log")
REPORT_ONLY = os.environ.get("TR_REPORT_ONLY", "") == "1"

def q(sql):
    qs = urllib.parse.urlencode({"database": DB, "user": USER, "password": PASS})
    return urllib.request.urlopen(urllib.request.Request(CH + "/?" + qs, data=sql.encode()), timeout=120).read().decode()

def rows(sql):
    return [json.loads(l) for l in q(sql + " FORMAT JSONEachRow").splitlines() if l.strip()]

def log(m):
    line = "[%s] %s" % (datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), m); print(line)
    try:
        with open(LOG, "a") as f: f.write(line + "\n")
    except Exception: pass

def load_data():
    # 真实 2023-2025:每(城市,日)日最高温 + 日峰负荷(万kW)+ 该城-年均峰(去逐年增长趋势)
    sql = ("SELECT w.city city, w.tmax tmax, l.peak peak, l.ym ym FROM "
           "(SELECT city, toDate(data_date_time) d, max(toFloat64(temperature)) tmax FROM ods_weather_data "
           "  WHERE toYear(data_date_time) BETWEEN 2023 AND 2025 GROUP BY city,d) w "
           "INNER JOIN (SELECT city, data_date d, toYear(data_date) ym, max(toFloat64(current_load))/1e4 peak "
           "  FROM ads_province_city_15min WHERE toYear(data_date) BETWEEN 2023 AND 2025 GROUP BY city,d,ym) l "
           "ON w.city=l.city AND w.d=l.d WHERE l.peak>0 AND w.tmax>-20 AND w.tmax<48")
    raw = {}; cym = {}; cym_n = {}
    for r in rows(sql):
        c = r["city"]; T = float(r["tmax"]); pk = float(r["peak"]); ym = r["ym"]
        raw.setdefault(c, []).append((T, pk, ym))
        k = (c, ym); cym[k] = cym.get(k, 0.0) + pk; cym_n[k] = cym_n.get(k, 0) + 1
    by = {}; meanpk = {}
    for c, lst in raw.items():
        # 去增长:峰/该城-年均峰 → 归一(均值≈1),再×该城整体均峰还原成万kW 量纲
        allm = sum(p for _, p, _ in lst) / len(lst); meanpk[c] = allm
        norm = [(T, pk / (cym[(c, ym)] / cym_n[(c, ym)]) * allm, ym) for T, pk, ym in lst]
        by[c] = [(T, pk) for T, pk, _ym in norm]
    return by, meanpk

def quad_ols(pts):
    """L = a + b T + c T^2 闭式最小二乘 (3x3 正规方程)。返回 (a,b,c,r2)。"""
    n = len(pts)
    if n < 30: return None
    Sx=Sx2=Sx3=Sx4=Sy=Sxy=Sx2y=0.0
    for T, L in pts:
        Sx+=T; Sx2+=T*T; Sx3+=T**3; Sx4+=T**4; Sy+=L; Sxy+=T*L; Sx2y+=T*T*L
    # 解 [[n,Sx,Sx2],[Sx,Sx2,Sx3],[Sx2,Sx3,Sx4]] [a,b,c]=[Sy,Sxy,Sx2y]
    M=[[n,Sx,Sx2,Sy],[Sx,Sx2,Sx3,Sxy],[Sx2,Sx3,Sx4,Sx2y]]
    for i in range(3):
        p=M[i][i]
        if abs(p)<1e-12: return None
        for j in range(i,4): M[i][j]/=p
        for k in range(3):
            if k!=i:
                f=M[k][i]
                for j in range(i,4): M[k][j]-=f*M[i][j]
    a,b,c=M[0][3],M[1][3],M[2][3]
    my=Sy/n; sst=sum((L-my)**2 for _,L in pts); sse=sum((L-(a+b*T+c*T*T))**2 for T,L in pts)
    r2=1-sse/sst if sst>0 else 0
    return a,b,c,r2

def main():
    t0=datetime.datetime.now()
    by,meanpk=load_data(); log("载入 %d 个有气象城市(已按城-年均峰去增长趋势)" % len(by))
    out={}
    rep=[]
    for city,pts in by.items():
        r=quad_ols(pts)
        if not r: continue
        a,b,c,r2=r
        t0c=(-b/(2*c)) if abs(c)>1e-9 else None     # 舒适温度(负荷最低点)
        if t0c is not None and not (-10 <= t0c <= 42): t0c=None  # 曲率弱→顶点外推无意义,置空
        cool=b+2*c*33.0    # 夏季 33°C 处 dL/dT
        heat=b+2*c*3.0     # 冬季 3°C 处 dL/dT(负=降温增负荷)
        out[city]={"a":round(a,2),"b":round(b,3),"c":round(c,4),"r2":round(r2,3),
                   "comfort_t":(round(t0c,1) if t0c else None),
                   "summer_sens":round(cool,3),"winter_sens":round(heat,3),"n":len(pts)}
        rep.append((city,r2,t0c,cool,heat,len(pts)))
    rep.sort(key=lambda x:-x[1])
    if not REPORT_ONLY and out:
        rr=rows("SELECT version FROM vpp_algo_params WHERE module='temp_response' ORDER BY version DESC LIMIT 1")
        vv=(int(rr[0]["version"])+1) if rr else 1
        lib={"desc":"日峰负荷~日最高温 二次响应模型(真实2023-2025);feed到位后用预报温度修正基线",
             "cities":out,"built_at":datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}
        avg_r2=sum(v["r2"] for v in out.values())/len(out)
        q("INSERT INTO vpp_algo_params (module,params,metric,version) FORMAT JSONEachRow\n"+
          json.dumps({"module":"temp_response","params":json.dumps(lib,ensure_ascii=False),
                      "metric":round(avg_r2,4),"version":vv},ensure_ascii=False))
        log("写库 temp_response v%d(平均R² %.3f)" % (vv,avg_r2))
    log("=== E1 温度响应模型(%d城市,%ds)===" % (len(out),(datetime.datetime.now()-t0).seconds))
    for city,r2,t0c,cool,heat,n in rep:
        log("  %-4s R²=%.2f 舒适温%s°C 夏季+%.1f万kW/°C 冬季%.1f万kW/°C(%d天)"
            % (city,r2,(("%.0f"%t0c) if t0c else "—"),cool,heat,n))

if __name__=="__main__":
    main()
