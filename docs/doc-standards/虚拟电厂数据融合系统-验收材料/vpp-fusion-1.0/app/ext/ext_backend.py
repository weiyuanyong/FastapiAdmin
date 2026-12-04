#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""可研3.2.1扩展 · 独立 ext 后端(部署到生产机,连本机 ClickHouse 只读)。
只服务 8 个 /api/ext/* 端点,供 nginx /vpp/api/ 反代。与既有 28890 后端完全隔离。
本机直连 CH(127.0.0.1:8123),无需隧道。凭据从环境变量读(systemd 注入)。
用法:CH_HOST=127.0.0.1:8123 CH_USER=vpp_ro CH_PASS=xxx PORT=28911 python3 ext_backend.py
"""
import http.server, json, os, socketserver, urllib.request, urllib.parse, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ext_endpoints as ext

CH_HOST = os.environ.get("CH_HOST", "127.0.0.1:8123")
CH_DB = os.environ.get("CH_DB", "zhejiang_vpp_data")
CH_USER = os.environ.get("CH_USER", "vpp_ro")
CH_PASS = os.environ.get("CH_PASS", "")

def ch_rows(sql):
    params = urllib.parse.urlencode({"database": CH_DB, "user": CH_USER, "password": CH_PASS,
                                     "default_format": "JSONEachRow"})
    req = urllib.request.Request("http://%s/?%s" % (CH_HOST, params), data=sql.encode("utf-8"))
    txt = urllib.request.urlopen(req, timeout=40).read().decode("utf-8")
    return [json.loads(l) for l in txt.splitlines() if l.strip()]
ext.bind(ch_rows)

class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0]
        if path == "/api/ext/health":
            return self._send({"ok": True})
        if path in ext.ROUTES:
            try:
                # P2 性能(2026-08-24)：原先每次请求都 reset_cache()，使 _meta 的
                # EXT_META_TTL(默认 5 秒)形同虚设——每个请求都要额外查一次 extend 库
                # 取参数，实测 /api/ext/master 因此常驻 300~400ms。
                # 保留 5 秒 TTL 已足够"改库后刷新页面即可见"(人工刷新间隔远大于 5 秒)，
                # 故不再每请求强制清缓存。需要立刻生效可置 EXT_META_TTL=0。
                pass
                self._send(ext.ROUTES[path]())
            except (BrokenPipeError, ConnectionError):
                pass   # 客户端(浏览器/curl)提前断开,静默,不再嵌套报错
            except Exception as e:
                try: self._send({"error": str(e)[:200]}, 500)
                except (BrokenPipeError, ConnectionError): pass
            return
        self._send({"error": "not found", "path": path}, 404)
    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers(); self.wfile.write(body)
        except (BrokenPipeError, ConnectionError):
            pass   # 客户端断连,忽略
    def log_message(self, *a): pass

class Srv(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True; allow_reuse_address = True
    # P2 性能(2026-08-24)：socketserver 默认 request_queue_size=5，并发一过 8
    # 新连接就在 accept 队列外排队/被拒，压测中三个端点的 p95 会齐刷刷卡在约 1 秒
    # (与查询本身耗时无关，加了 TTL 缓存后依旧如此)。与 28890 后端保持一致设为 256。
    request_queue_size = 256

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "28911"))
    print("[ext-backend] 监听 127.0.0.1:%d  CH=%s/%s  端点=%d" % (port, CH_HOST, CH_DB, len(ext.ROUTES)))
    Srv(("127.0.0.1", port), H).serve_forever()
