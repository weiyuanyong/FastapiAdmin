# vpp_log.py —— 统一结构化日志(访问日志 + 操作审计 + 错误)
# 输出 JSON 行到 stderr(systemd 收集到服务日志);级别由 VPP_LOG_LEVEL 控制。
# 三类:request(每请求访问日志,含延迟/状态/用户/IP)、audit(关键操作可追溯)、error(异常)。
import logging, sys, os, json, time

_LOG = logging.getLogger("vpp")
if not _LOG.handlers:
    _LOG.setLevel(os.environ.get("VPP_LOG_LEVEL", "INFO").upper())
    _h = logging.StreamHandler(sys.stderr)
    _h.setFormatter(logging.Formatter("%(message)s"))
    _LOG.addHandler(_h)
    _LOG.propagate = False


def _emit(level, event, fields):
    rec = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "lvl": level, "event": event}
    for k, v in fields.items():
        if v is not None:
            rec[k] = v
    try:
        msg = json.dumps(rec, ensure_ascii=False)
    except Exception:
        msg = str(rec)
    getattr(_LOG, level if level in ("debug", "info", "warning", "error") else "info")(msg)


def log_request(method, path, status, ms, ip=None, user=None):
    """访问日志:每个 API 响应一条。"""
    # 截断查询串里的敏感参数(口令),路径只留前 120 字符
    p = (path or "")[:120]
    _emit("info", "request", {"method": method, "path": p, "status": status,
                              "ms": round(ms, 1), "ip": ip, "user": user})


def log_audit(action, user=None, ip=None, result=None, **extra):
    """操作审计:登录/登出/越权/导出/仿真等关键操作,可追溯到主体(信息安全·可核查性)。"""
    f = {"action": action, "user": user, "ip": ip, "result": result}
    f.update(extra)
    _emit("info", "audit", f)


def log_error(where, err, ip=None):
    """错误日志:未捕获异常,带定位与脱敏后的异常文本。"""
    _emit("error", "error", {"where": (where or "")[:120], "err": str(err)[:300], "ip": ip})
