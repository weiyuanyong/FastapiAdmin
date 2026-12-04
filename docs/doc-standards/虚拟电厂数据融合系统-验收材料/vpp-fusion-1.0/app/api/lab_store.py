# -*- coding: utf-8 -*-
"""解算工作台的算例台账 —— 算例 / 分组 / 参数 / 归档结果 的持久化。

为什么用独立 SQLite 而不是写进 ClickHouse:
  算例是**应用状态**(用户攒的一组输入),不是数仓事实数据。它要频繁 UPDATE/DELETE,
  而 ClickHouse 的 MergeTree 系列做行级改删要绕 ReplacingMergeTree + OPTIMIZE,
  既慢又容易读到未合并的旧版本。同时 zhejiang_vpp_data 是甲方数仓,不该被应用状态污染。

  库文件与后端同目录,随后端一起备份;并发靠 WAL + 每次调用一条连接(HTTP 服务是多线程的)。

算法无关:每条记录带 algo 字段(sim-config / flex / agg / mobj / carbon / weight),
六个解算页共用这一套台账,不各写一份。
"""
import os, json, sqlite3, time, threading

DB = os.environ.get("LAB_DB") or os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab_cases.db")
_INIT_LOCK = threading.Lock()
_INITED = False

DDL = [
    """CREATE TABLE IF NOT EXISTS lab_group(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         algo TEXT NOT NULL, name TEXT NOT NULL,
         parent TEXT NOT NULL DEFAULT '', sort_no INTEGER NOT NULL DEFAULT 0,
         UNIQUE(algo, name, parent))""",
    """CREATE TABLE IF NOT EXISTS lab_case(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         algo TEXT NOT NULL, name TEXT NOT NULL,
         grp TEXT NOT NULL DEFAULT '', scene TEXT NOT NULL DEFAULT '',
         ver TEXT NOT NULL DEFAULT '', n_plan INTEGER NOT NULL DEFAULT 0,
         pub INTEGER NOT NULL DEFAULT 0,
         params TEXT NOT NULL DEFAULT '{}', note TEXT NOT NULL DEFAULT '',
         author TEXT NOT NULL DEFAULT '', seeded INTEGER NOT NULL DEFAULT 0,
         created TEXT NOT NULL, updated TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS lab_run(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         algo TEXT NOT NULL, case_id INTEGER NOT NULL DEFAULT 0,
         case_name TEXT NOT NULL DEFAULT '', ver TEXT NOT NULL DEFAULT '',
         ms INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 1,
         summary TEXT NOT NULL DEFAULT '{}', author TEXT NOT NULL DEFAULT '',
         created TEXT NOT NULL)""",
    """CREATE TABLE IF NOT EXISTS lab_ds(
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         kind TEXT NOT NULL, name TEXT NOT NULL,
         n_row INTEGER NOT NULL DEFAULT 0,
         cols TEXT NOT NULL DEFAULT '[]', rows TEXT NOT NULL DEFAULT '[]',
         note TEXT NOT NULL DEFAULT '', author TEXT NOT NULL DEFAULT '',
         created TEXT NOT NULL)""",
    "CREATE INDEX IF NOT EXISTS ix_ds_kind ON lab_ds(kind, id DESC)",
    "CREATE INDEX IF NOT EXISTS ix_case_algo ON lab_case(algo, id DESC)",
    "CREATE INDEX IF NOT EXISTS ix_run_algo  ON lab_run(algo, id DESC)",
]


def _conn():
    global _INITED
    c = sqlite3.connect(DB, timeout=8)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA journal_mode=WAL")
    c.execute("PRAGMA busy_timeout=8000")
    if not _INITED:
        with _INIT_LOCK:
            if not _INITED:
                for s in DDL:
                    c.execute(s)
                c.commit()
                _INITED = True
    return c


def _now():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def _ver():
    return "V" + time.strftime("%Y%m%d")


def _row(r):
    d = dict(r)
    if "params" in d:
        try: d["params"] = json.loads(d["params"] or "{}")
        except Exception: d["params"] = {}
    if "summary" in d:
        try: d["summary"] = json.loads(d["summary"] or "{}")
        except Exception: d["summary"] = {}
    return d


# ---------------- 分组 ----------------
def groups(algo):
    """返回分组树 + 每组算例数。顶层组的计数含其子组。"""
    c = _conn()
    try:
        gs = [dict(r) for r in c.execute(
            "SELECT id,name,parent,sort_no FROM lab_group WHERE algo=? ORDER BY sort_no,id", (algo,))]
        cnt = {}
        for r in c.execute("SELECT grp,count(*) n FROM lab_case WHERE algo=? GROUP BY grp", (algo,)):
            cnt[r["grp"]] = r["n"]
        total = sum(cnt.values())
        tops = [g for g in gs if not g["parent"]]
        out = []
        for g in tops:
            subs = [s for s in gs if s["parent"] == g["name"]]
            n = cnt.get(g["name"], 0) + sum(cnt.get(s["name"], 0) for s in subs)
            out.append({"id": g["id"], "name": g["name"], "count": n,
                        "sub": [{"id": s["id"], "name": s["name"], "count": cnt.get(s["name"], 0)} for s in subs]})
        return {"total": total, "groups": out}
    finally:
        c.close()


def group_save(algo, name, parent="", gid=None):
    name = (name or "").strip()
    if not name:
        raise ValueError("分组名称不能为空")
    c = _conn()
    try:
        if gid:
            old = c.execute("SELECT name FROM lab_group WHERE id=? AND algo=?", (gid, algo)).fetchone()
            if not old:
                raise ValueError("分组不存在")
            c.execute("UPDATE lab_group SET name=?,parent=? WHERE id=?", (name, parent or "", gid))
            # 改名要把算例上的归属一起改，否则算例会挂到一个不存在的组上
            c.execute("UPDATE lab_case SET grp=? WHERE algo=? AND grp=?", (name, algo, old["name"]))
            c.execute("UPDATE lab_group SET parent=? WHERE algo=? AND parent=?", (name, algo, old["name"]))
        else:
            c.execute("INSERT OR IGNORE INTO lab_group(algo,name,parent,sort_no) VALUES(?,?,?,?)",
                      (algo, name, parent or "", int(time.time()) % 100000))
            gid = c.execute("SELECT id FROM lab_group WHERE algo=? AND name=? AND parent=?",
                            (algo, name, parent or "")).fetchone()["id"]
        c.commit()
        return {"ok": True, "id": gid}
    finally:
        c.close()


def group_delete(algo, gid):
    """删组不删算例：组内算例回到「未分组」，避免误删连带丢数据。"""
    c = _conn()
    try:
        g = c.execute("SELECT name FROM lab_group WHERE id=? AND algo=?", (gid, algo)).fetchone()
        if not g:
            raise ValueError("分组不存在")
        n = c.execute("SELECT count(*) n FROM lab_case WHERE algo=? AND grp=?", (algo, g["name"])).fetchone()["n"]
        c.execute("UPDATE lab_case SET grp='' WHERE algo=? AND grp=?", (algo, g["name"]))
        c.execute("UPDATE lab_group SET parent='' WHERE algo=? AND parent=?", (algo, g["name"]))
        c.execute("DELETE FROM lab_group WHERE id=?", (gid,))
        c.commit()
        return {"ok": True, "moved": n}
    finally:
        c.close()


# ---------------- 算例 ----------------
def _where(algo, group, q, scene, pub, dfrom, dto):
    w, a = ["algo=?"], [algo]
    if group and group not in ("全部", ""):
        w.append("(grp=? OR grp IN (SELECT name FROM lab_group WHERE algo=? AND parent=?))")
        a += [group, algo, group]
    if q:
        w.append("name LIKE ?"); a.append("%" + q + "%")
    if scene:
        w.append("scene=?"); a.append(scene)
    if pub in ("0", "1", 0, 1):
        w.append("pub=?"); a.append(int(pub))
    if dfrom:
        w.append("created>=?"); a.append(dfrom + " 00:00:00")
    if dto:
        w.append("created<=?"); a.append(dto + " 23:59:59")
    return " AND ".join(w), a


def cases(algo, group=None, q=None, scene=None, pub=None, dfrom=None, dto=None, page=1, size=10):
    page = max(1, int(page or 1)); size = max(1, min(200, int(size or 10)))
    w, a = _where(algo, group, q, scene, pub, dfrom, dto)
    c = _conn()
    try:
        total = c.execute("SELECT count(*) n FROM lab_case WHERE " + w, a).fetchone()["n"]
        rows = [_row(r) for r in c.execute(
            "SELECT id,algo,name,grp,scene,ver,n_plan,pub,note,author,seeded,created,updated "
            "FROM lab_case WHERE " + w + " ORDER BY id DESC LIMIT ? OFFSET ?", a + [size, (page - 1) * size])]
        return {"rows": rows, "total": total, "page": page, "size": size,
                "pages": max(1, (total + size - 1) // size)}
    finally:
        c.close()


def case_get(cid):
    c = _conn()
    try:
        r = c.execute("SELECT * FROM lab_case WHERE id=?", (cid,)).fetchone()
        return _row(r) if r else None
    finally:
        c.close()


def case_save(d, author=""):
    name = (d.get("name") or "").strip()
    if not name:
        raise ValueError("算例名称不能为空")
    algo = d.get("algo") or ""
    if not algo:
        raise ValueError("缺少 algo")
    params = json.dumps(d.get("params") or {}, ensure_ascii=False)
    c = _conn()
    try:
        cid = d.get("id")
        if cid:
            old = c.execute("SELECT id FROM lab_case WHERE id=? AND algo=?", (cid, algo)).fetchone()
            if not old:
                raise ValueError("算例不存在")
            c.execute("UPDATE lab_case SET name=?,grp=?,scene=?,ver=?,n_plan=?,pub=?,params=?,note=?,updated=? "
                      "WHERE id=?",
                      (name, d.get("grp") or "", d.get("scene") or "", _ver(),
                       int(d.get("n_plan") or 0), int(d.get("pub") or 0), params,
                       d.get("note") or "", _now(), cid))
        else:
            now = _now()
            c.execute("INSERT INTO lab_case(algo,name,grp,scene,ver,n_plan,pub,params,note,author,seeded,created,updated)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,0,?,?)",
                      (algo, name, d.get("grp") or "", d.get("scene") or "", _ver(),
                       int(d.get("n_plan") or 0), int(d.get("pub") or 0), params,
                       d.get("note") or "", author, now, now))
            cid = c.execute("SELECT last_insert_rowid() i").fetchone()["i"]
        c.commit()
        return {"ok": True, "id": cid, "ver": _ver()}
    finally:
        c.close()


def case_copy(cid, author="", name=None):
    c = _conn()
    try:
        r = c.execute("SELECT * FROM lab_case WHERE id=?", (cid,)).fetchone()
        if not r:
            raise ValueError("算例不存在")
        base = name or (r["name"] + " 副本")
        # 同名再复制就加序号，不让台账里出现两条一模一样的名字
        nm, k = base, 2
        while c.execute("SELECT 1 FROM lab_case WHERE algo=? AND name=?", (r["algo"], nm)).fetchone():
            nm = "%s %d" % (base, k); k += 1
        now = _now()
        c.execute("INSERT INTO lab_case(algo,name,grp,scene,ver,n_plan,pub,params,note,author,seeded,created,updated)"
                  " VALUES(?,?,?,?,?,?,0,?,?,?,0,?,?)",
                  (r["algo"], nm, r["grp"], r["scene"], _ver(), r["n_plan"],
                   r["params"], r["note"], author, now, now))
        cid2 = c.execute("SELECT last_insert_rowid() i").fetchone()["i"]
        c.commit()
        return {"ok": True, "id": cid2, "name": nm}
    finally:
        c.close()


def case_delete(cid):
    c = _conn()
    try:
        r = c.execute("SELECT seeded,name FROM lab_case WHERE id=?", (cid,)).fetchone()
        if not r:
            raise ValueError("算例不存在")
        c.execute("DELETE FROM lab_case WHERE id=?", (cid,))
        c.commit()
        return {"ok": True, "name": r["name"]}
    finally:
        c.close()


def case_publish(cid, pub):
    c = _conn()
    try:
        c.execute("UPDATE lab_case SET pub=?,updated=? WHERE id=?", (1 if int(pub) else 0, _now(), cid))
        c.commit()
        return {"ok": True}
    finally:
        c.close()


def seed(algo, gs, cs):
    """首次装载:该 algo 一条算例都没有时,把页面自带的预置算例写进台账。
    已有数据则原样返回,不覆盖用户攒的东西。"""
    c = _conn()
    try:
        n = c.execute("SELECT count(*) n FROM lab_case WHERE algo=?", (algo,)).fetchone()["n"]
        if n:
            return {"ok": True, "seeded": 0, "existing": n}
        now = _now()
        for i, g in enumerate(gs or []):
            c.execute("INSERT OR IGNORE INTO lab_group(algo,name,parent,sort_no) VALUES(?,?,?,?)",
                      (algo, g.get("name") or "", g.get("parent") or "", i))
        k = 0
        for d in (cs or []):
            c.execute("INSERT INTO lab_case(algo,name,grp,scene,ver,n_plan,pub,params,note,author,seeded,created,updated)"
                      " VALUES(?,?,?,?,?,?,?,?,?,?,1,?,?)",
                      (algo, d.get("name") or "", d.get("grp") or "", d.get("scene") or "",
                       d.get("ver") or _ver(), int(d.get("n_plan") or 0), int(d.get("pub") or 0),
                       json.dumps(d.get("params") or {}, ensure_ascii=False),
                       d.get("note") or "", "预置", d.get("created") or now, now))
            k += 1
        c.commit()
        return {"ok": True, "seeded": k}
    finally:
        c.close()


# ---------------- 归档结果 ----------------
def run_archive(d, author=""):
    c = _conn()
    try:
        c.execute("INSERT INTO lab_run(algo,case_id,case_name,ver,ms,ok,summary,author,created)"
                  " VALUES(?,?,?,?,?,?,?,?,?)",
                  (d.get("algo") or "", int(d.get("case_id") or 0), d.get("case_name") or "",
                   d.get("ver") or "", int(d.get("ms") or 0), 1 if d.get("ok", True) else 0,
                   json.dumps(d.get("summary") or {}, ensure_ascii=False), author, _now()))
        rid = c.execute("SELECT last_insert_rowid() i").fetchone()["i"]
        c.commit()
        return {"ok": True, "id": rid}
    finally:
        c.close()


def runs(algo, case_id=None, limit=50):
    c = _conn()
    try:
        if case_id:
            rows = c.execute("SELECT * FROM lab_run WHERE algo=? AND case_id=? ORDER BY id DESC LIMIT ?",
                             (algo, int(case_id), int(limit)))
        else:
            rows = c.execute("SELECT * FROM lab_run WHERE algo=? ORDER BY id DESC LIMIT ?", (algo, int(limit)))
        return {"rows": [_row(r) for r in rows]}
    finally:
        c.close()


# ---------------- 导入的数据集 ----------------
# 平台自己初始化的那批对象(用户/运营商/负荷类型/因子/场景)是建库时灌进去的,
# 后续新增的靠这里:前端按类型解析 CSV,校验合格后整批存一条记录。
# 行存 JSON,因为各类型的列不一样,而且导进来的东西是「原样留档」,不该被拆成宽表 ——
# 真要进模型时由各页按 kind 自己取用,存储层不猜语义。
DS_MAX_ROW = 20000          # 单批行数上限
DS_MAX_BYTES = 8 * 1024 * 1024


def ds_list(kind=""):
    c = _conn()
    try:
        if kind:
            rows = c.execute("SELECT id,kind,name,n_row,note,author,created FROM lab_ds"
                             " WHERE kind=? ORDER BY id DESC", (kind,))
        else:
            rows = c.execute("SELECT id,kind,name,n_row,note,author,created FROM lab_ds"
                             " ORDER BY id DESC")
        rs = [dict(r) for r in rows]
        cnt = {}
        for r in c.execute("SELECT kind,count(*) b,sum(n_row) n FROM lab_ds GROUP BY kind"):
            cnt[r["kind"]] = {"batch": r["b"], "rows": r["n"] or 0}
        return {"rows": rs, "count": cnt}
    finally:
        c.close()


def ds_rows(did, limit=500, offset=0):
    c = _conn()
    try:
        r = c.execute("SELECT * FROM lab_ds WHERE id=?", (int(did),)).fetchone()
        if not r:
            raise ValueError("数据集不存在")
        d = dict(r)
        try: cols = json.loads(d["cols"] or "[]")
        except Exception: cols = []
        try: rows = json.loads(d["rows"] or "[]")
        except Exception: rows = []
        off, lim = int(offset), int(limit)
        return {"id": d["id"], "kind": d["kind"], "name": d["name"], "created": d["created"],
                "n_row": d["n_row"], "cols": cols, "rows": rows[off:off + lim]}
    finally:
        c.close()


def ds_save(d, author=""):
    kind = (d.get("kind") or "").strip()
    name = (d.get("name") or "").strip()
    rows = d.get("rows") or []
    cols = d.get("cols") or []
    if not kind:
        raise ValueError("缺少数据类型")
    if not name:
        name = _now()
    if not isinstance(rows, list) or not rows:
        raise ValueError("没有可导入的数据行")
    if len(rows) > DS_MAX_ROW:
        raise ValueError("单批最多 %d 行,本次 %d 行" % (DS_MAX_ROW, len(rows)))
    sr = json.dumps(rows, ensure_ascii=False)
    if len(sr.encode("utf8")) > DS_MAX_BYTES:
        raise ValueError("单批数据过大,请拆分后再导入")
    c = _conn()
    try:
        c.execute("INSERT INTO lab_ds(kind,name,n_row,cols,rows,note,author,created)"
                  " VALUES(?,?,?,?,?,?,?,?)",
                  (kind, name, len(rows), json.dumps(cols, ensure_ascii=False), sr,
                   (d.get("note") or "")[:200], author, _now()))
        did = c.execute("SELECT last_insert_rowid() i").fetchone()["i"]
        c.commit()
        return {"ok": True, "id": did, "n": len(rows)}
    finally:
        c.close()


def ds_delete(did):
    c = _conn()
    try:
        r = c.execute("SELECT name,n_row FROM lab_ds WHERE id=?", (int(did),)).fetchone()
        if not r:
            raise ValueError("数据集不存在")
        c.execute("DELETE FROM lab_ds WHERE id=?", (int(did),))
        c.commit()
        return {"ok": True, "id": int(did), "name": r["name"], "n": r["n_row"]}
    finally:
        c.close()
