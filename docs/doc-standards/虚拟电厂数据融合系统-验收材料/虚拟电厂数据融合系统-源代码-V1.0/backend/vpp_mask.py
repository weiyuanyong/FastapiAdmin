# -*- coding: utf-8 -*-
# ============================================================================
# 企业名称脱敏(user 角色可见版本)
# ----------------------------------------------------------------------------
# 旧实现的做法是「猜字号」——认定行政区划前缀之后紧跟的 2 个字即字号并遮去。
# 在真实名称上大面积失效(实测 2030 个在册名称:70.2% 脱敏后仍可在集合内唯一区分,
# 36 条原样返回未作任何遮蔽)。根因是中文行政区划为多级(省+市+区县),
# 第二、三级区划被当作字号遮掉,真正的字号反而留在外面:
#     台州市黄岩华丰纸业有限公司 → 台州市**华丰纸业有限公司   (遮掉区名"黄岩",留下字号"华丰")
#
# 本实现反向处理:不识别字号,只识别「可枚举的通用成分」,其余一律遮蔽。
#     行政区划(归并至地市级) + ██████ + 行业通用词 + 组织形式
# 通用成分是封闭集合,可靠;字号是开放集合,不可靠。
#
# 四条要点:
#   1. 区县级归并到所属地市——「台州市黄岩」+ 纸业 在全省可能仅一两家,区分度过高;
#      归并而非丢弃,是因为地市在记录里本就是独立字段(region/city),写进名称不增加边际暴露;
#   2. 括号地名(如「玛氏食品(嘉兴)有限公司」)按行政区划同等处理并前置;
#   3. 分公司专名与字号同等对待,两段都遮——分公司名往往比母公司字号更具识别性;
#   4. 保底分支:整条名称全由通用词构成时(宁波钢铁、嘉兴石化)无字号可遮,
#      退一步连行业词一并遮蔽,绝不原样返回。旧实现正是缺了这一步才漏掉 36 条。
#
# 底稿优先级:数仓 dwd_adjustable_capacity.desensitized_user_name 已给出一份脱敏名,
# 其「字号」识别显著优于规则推断(它认得出「浙江广欣金属制品」里的字号是「广欣」),
# 但保留了区县精度(台州市黄岩****纸业)。因此以该列为底稿、再套本模块的区划归并;
# 该列缺失时(它只存在于 dwd_adjustable_capacity 一张表)回退到纯规则推断。
# 映射表在进程启动时一次性载入,约两千条,常驻内存。
# ============================================================================
import re

_ORG = ["股份有限责任公司", "股份有限公司", "有限责任公司", "集团有限公司", "有限公司",
        "总公司", "分公司", "集团公司", "集团", "公司",
        "大学", "学院", "医院", "研究院", "设计院", "研究所",
        "管理局", "管理处", "供电局", "发电厂", "热电厂", "水厂", "电厂", "学校", "中心", "厂"]
_ORG_RE = re.compile("(" + "|".join(sorted(_ORG, key=len, reverse=True)) + ")$")

_PROV = ["浙江省", "浙江", "中国"]
_CITY = ["杭州", "宁波", "温州", "绍兴", "嘉兴", "金华", "台州", "湖州", "衢州", "丽水", "舟山"]

# 区县 → 所属地市。归并保留地市级,丢弃区县精度。
_D2C = {}
for _city, _ds in {
    "杭州": ["萧山", "余杭", "富阳", "临安", "建德", "桐庐", "淳安", "上城", "下城", "江干",
             "拱墅", "西湖", "滨江", "钱塘", "临平"],
    "宁波": ["镇海", "北仑", "鄞州", "慈溪", "余姚", "奉化", "象山", "宁海", "江北", "海曙"],
    "温州": ["龙湾", "瓯海", "瑞安", "乐清", "永嘉", "平阳", "苍南", "洞头", "文成", "泰顺", "鹿城"],
    "绍兴": ["柯桥", "上虞", "诸暨", "嵊州", "新昌", "越城"],
    "嘉兴": ["海宁", "桐乡", "平湖", "嘉善", "海盐", "秀洲", "南湖"],
    "金华": ["义乌", "永康", "东阳", "兰溪", "浦江", "武义", "磐安", "婺城", "金东"],
    "台州": ["黄岩", "路桥", "椒江", "温岭", "临海", "玉环", "天台", "仙居", "三门"],
    "湖州": ["德清", "长兴", "安吉", "吴兴", "南浔"],
    "衢州": ["江山", "常山", "开化", "龙游", "柯城", "衢江"],
    "丽水": ["青田", "缙云", "遂昌", "松阳", "云和", "庆元", "景宁", "莲都", "龙泉"],
    "舟山": ["定海", "普陀", "岱山", "嵊泗"],
}.items():
    for _d in _ds:
        _D2C[_d] = _city

# 开发区一类:无法归并到具体地市,识别出来直接丢弃
_ZONE = ["经济技术开发区", "高新技术产业开发区", "经济开发区", "高新技术开发区",
         "高新区", "开发区", "工业园区", "产业园区", "工业区"]

# 匹配顺序:长的优先,避免「江山」被「江」之类截断
_REGION_TOKENS = sorted(
    _PROV + _CITY + list(_D2C.keys()) + _ZONE, key=len, reverse=True)
_SUFFIX = ("省", "市", "县", "区")

_IND = [
    "科技", "材料", "新材料", "印染", "实业", "纺织", "纺织品", "化纤", "水泥", "管理",
    "化工", "化学", "机械", "机电", "电子", "能源", "环境", "环保", "钢铁", "冶炼",
    "造纸", "纸业", "纸制品", "食品", "医药", "制药", "生物", "科学", "服装", "家具",
    "塑料", "塑胶", "橡胶", "玻璃", "陶瓷", "建材", "装备", "制造", "精密制造", "工业",
    "电器", "电气", "电力", "热电", "热力", "燃气", "供水", "排水", "供电", "轻工",
    "五金", "汽车", "汽配", "配件", "零部件", "乘用车", "半导体", "光学", "光电",
    "新材", "精密", "重工", "传动", "制品", "金属制品", "农业", "养殖", "水产", "饲料",
    "物流", "商贸", "贸易", "置业", "投资", "发展", "工贸", "工程", "建设", "运输",
    "港口", "机场", "银行", "百货", "超市", "酒店", "纤维", "染整", "针织", "皮革",
    "包装", "印刷", "模具", "轴承", "阀门", "泵业", "线缆", "电缆", "电机", "电池",
    "照明", "空调", "制冷", "锅炉", "钢管", "铝业", "铜业", "金属", "合金", "特材",
    "炼化", "石化", "油脂", "涂料", "颜料", "助剂", "铸钢", "铸造", "冷轧", "带钢",
    "耐磨", "输送", "智能", "自动化", "设备", "器材", "工艺", "织造", "面料", "家纺",
]
_IND_SET = set(_IND)
_IND_MAXLEN = max(len(w) for w in _IND)

_MASK = "**"
_BRACKET_RE = re.compile(r"[（(]([^)）]{1,6})[)）]")


def _eat_region(body):
    """从头部贪婪吃掉连续多级行政区划,返回 (保留的地市级前缀, 剩余)。"""
    keep = []
    while body:
        hit = None
        for r in _REGION_TOKENS:
            if body.startswith(r):
                hit = r
                break
        if not hit:
            break
        body = body[len(hit):]
        if body[:1] in _SUFFIX:          # 吃掉「市/县/区/省」后缀
            body = body[1:]
        if hit in _PROV or hit in _CITY:
            keep.append(hit)
        elif hit in _D2C:
            keep.append(_D2C[hit])       # 区县归并到地市
        # _ZONE:识别后丢弃
    # 去重且保序:「浙江杭州」保留两级,「杭州萧山」归并后只留一个「杭州」
    seen, out = set(), []
    for k in keep:
        if k not in seen:
            seen.add(k); out.append(k)
    return "".join(out), body


def _scan_city(raw):
    """在整条名称中扫描首个出现的地市/区县并归并到地市。
    用于名称并非以行政区划开头的情形(如「中石化宁波镇海炼化」)。
    地市在记录里本就是独立字段,写进脱敏名只为可读性,不增加边际暴露。"""
    best = None
    for tok in _REGION_TOKENS:
        if tok in _ZONE:
            continue
        i = raw.find(tok)
        if i >= 0 and (best is None or i < best[0]):
            best = (i, tok)
    if not best:
        return ""
    tok = best[1]
    return tok if (tok in _PROV or tok in _CITY) else _D2C.get(tok, "")


def _eat_industry(body):
    """从尾部剥离行业通用词(最多连剥两个,如「特材科技」「精密制造」)。"""
    ind = ""
    for _ in range(2):
        got = None
        for L in range(_IND_MAXLEN, 1, -1):
            if len(body) > L and body[-L:] in _IND_SET:
                got = body[-L:]
                break
        if not got:
            break
        ind = got + ind
        body = body[:-len(got)]
    return body, ind


def mask_name(s):
    """企业名称脱敏。已含遮蔽标记的输入原样返回(幂等,避免二次遮蔽)。"""
    s = (s or "").strip()
    if not s:
        return s
    if _MASK in s:
        return s
    if len(s) <= 2:
        return _MASK

    m = _ORG_RE.search(s)
    org = m.group(1) if m else ""
    body = s[:len(s) - len(org)] if org else s

    # 括号地名先摘出来当区划,并从正文剔除:玛氏食品(嘉兴)有限公司 → 嘉兴**食品有限公司
    bracket_keep = ""
    bm = _BRACKET_RE.search(body)
    if bm:
        inner = bm.group(1)
        bk, rest = _eat_region(inner)
        if bk and not rest:              # 括号内确为纯地名才采纳
            bracket_keep = bk
            body = (body[:bm.start()] + body[bm.end():]).strip()
        else:
            body = (body[:bm.start()] + body[bm.end():]).strip()

    keep, body = _eat_region(body)
    if bracket_keep and bracket_keep not in keep:
        keep = (keep + bracket_keep) if keep else bracket_keep

    body, ind = _eat_industry(body)
    core = body                          # 剩余即字号(可能含分公司专名)

    if not keep:                         # 名称未以区划开头时,全名扫一次地市(见 _scan_city)
        keep = _scan_city(s)

    if core:
        return keep + _MASK + ind + org
    # 保底:整条皆通用词,无字号可遮 → 连行业词一并遮蔽,绝不原样返回
    if keep:
        return keep + _MASK + org
    return _MASK + org if org else _MASK


_NAME_KEYS = ("user_name", "userName", "uname", "custName", "cust_name")
# 部分端点同时给出 maskName(脱敏别名),前端多写成 `maskName || userName`,即别名优先。
# 因此两个角色都要处理这个键:admin 去掉它以回落到真名,user 让它与遮蔽后的 userName 一致。
_ALIAS_KEYS = ("maskName", "mask_name", "desensitized_user_name")


def mask_tree(obj):
    """递归遮蔽响应对象里的企业名字段(user 角色)。
    户号(userNo/user_no)按既定口径全角色可见,不在处理范围内。"""
    if isinstance(obj, dict):
        raw = None
        for k in _NAME_KEYS:
            v = obj.get(k)
            if isinstance(v, str) and v:
                raw = v
                break
        out = {}
        for k, v in obj.items():
            if k in _NAME_KEYS and isinstance(v, str):
                out[k] = mask_name(v)
            elif k in _ALIAS_KEYS and isinstance(v, str):
                # 别名统一取自同一条原名,避免同一行出现两套遮蔽写法
                out[k] = mask_name(raw) if raw else mask_name(v)
            else:
                out[k] = mask_tree(v)
        return out
    if isinstance(obj, list):
        return [mask_tree(x) for x in obj]
    return obj


def drop_alias(obj):
    """admin 角色:摘掉脱敏别名键,使前端 `maskName || userName` 回落到真实名称。"""
    if isinstance(obj, dict):
        return {k: drop_alias(v) for k, v in obj.items() if k not in _ALIAS_KEYS}
    if isinstance(obj, list):
        return [drop_alias(x) for x in obj]
    return obj


def apply_role(obj, is_admin):
    """响应出口的统一入口:admin 见真值,其余一律脱敏。"""
    return drop_alias(obj) if is_admin else mask_tree(obj)


# ── 数仓底稿:原名 → 数仓脱敏名 ─────────────────────────────────────────
_DSN_MAP = {}
_DSN_MARK_RE = re.compile(r"\*{2,}")


def load_dsn_map(pairs):
    """进程启动时载入数仓脱敏底稿。pairs 为 (原名, 数仓脱敏名) 可迭代对象。"""
    n = 0
    for raw, dsn in pairs:
        raw = (raw or "").strip()
        dsn = (dsn or "").strip()
        if raw and dsn and dsn != raw:
            _DSN_MAP[raw] = dsn
            n += 1
    return n


# 分公司:数仓底稿只遮母公司字号,分公司专名原样保留(如「…股份有限公司镇海炼化分公司」),
# 而分公司专名往往比母公司字号更具识别性,故整段一并遮蔽。
_BRANCH_RE = re.compile(r"^(.*?(?:有限公司|股份公司|集团|总公司|公司))(.+?)(分公司)$")


def _generalize(dsn, raw=""):
    """对数仓底稿做行政区划归并:区县→地市、括号地名前置、分公司专名遮蔽、标记统一为 **。"""
    dsn = _DSN_MARK_RE.sub(_MASK, dsn)

    # 分公司专名整段遮蔽
    bm2 = _BRANCH_RE.match(dsn)
    if bm2 and _MASK not in bm2.group(2):
        dsn = bm2.group(1) + _MASK + bm2.group(3)

    m = _ORG_RE.search(dsn)
    org = m.group(1) if m else ""
    body = dsn[:len(dsn) - len(org)] if org else dsn

    bracket_keep = ""
    bm = _BRACKET_RE.search(body)
    if bm:
        bk, rest = _eat_region(bm.group(1))
        if bk and not rest:
            bracket_keep = bk
        body = (body[:bm.start()] + body[bm.end():]).strip()

    keep, body = _eat_region(body)
    if bracket_keep and bracket_keep not in keep:
        keep = (keep + bracket_keep) if keep else bracket_keep

    # 数仓底稿有时把地市一并当作字号遮掉(宁波钢铁→****钢铁、中石化宁波镇海炼化→****炼化),
    # 而地市在记录里本就是独立字段(region/city),据原名找回,只为可读性,不增加边际暴露。
    # 先按前缀取,取不到再在全名中扫首个出现的地市/区县(区县同样归并到地市)。
    if not keep and raw:
        rk, _ = _eat_region(raw)
        if not rk:
            rk = _scan_city(raw)
        if rk:
            keep = rk

    if not body.startswith(_MASK):        # 归并后正文若未以遮蔽标记开头,补上
        body = _MASK + body.lstrip("*")
    return keep + body + org


_rule_mask = mask_name          # 保留纯规则实现,作为底稿缺失时的回退


def mask_name(s):               # noqa: F811 —— 以「数仓底稿优先」的版本覆盖
    s = (s or "").strip()
    if not s:
        return s
    if _MASK in s:
        return _DSN_MARK_RE.sub(_MASK, s)
    base = _DSN_MAP.get(s)
    return _generalize(base, s) if base else _rule_mask(s)


def bootstrap(ch_host, ch_db, ch_user, ch_pass, table="dwd_adjustable_capacity"):
    """启动时从数仓载入脱敏底稿。失败不阻断启动——回退纯规则推断即可,只是可读性略降。"""
    import urllib.request, urllib.parse, base64
    sql = ("SELECT DISTINCT user_name, desensitized_user_name FROM %s "
           "WHERE length(desensitized_user_name)>0 FORMAT TSV" % table)
    url = "http://%s/?database=%s" % (ch_host, urllib.parse.quote(ch_db))
    req = urllib.request.Request(url, data=sql.encode("utf-8"))
    if ch_user:
        cred = base64.b64encode(("%s:%s" % (ch_user, ch_pass)).encode()).decode()
        req.add_header("Authorization", "Basic " + cred)
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            rows = r.read().decode("utf-8", "replace").split("\n")
    except Exception as e:
        return 0, str(e)[:120]
    pairs = []
    for line in rows:
        if not line.strip():
            continue
        parts = line.split("\t")
        if len(parts) >= 2:
            pairs.append((parts[0], parts[1]))
    return load_dsn_map(pairs), ""
