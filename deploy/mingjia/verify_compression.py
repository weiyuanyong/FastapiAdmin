"""Check deployed asset content negotiation without retaining credentials."""
import gzip
import re
import urllib.request

BASE = "http://mingjia.youzhi.tech"


def fetch(path, encoding):
    request = urllib.request.Request(BASE + path, headers={"Accept-Encoding": encoding})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.headers, response.read()


html = fetch("/web/", "identity")[1].decode()
asset = re.search(r'src="(/web/js/[^\"]+\.js)"', html).group(1)
headers, compressed = fetch(asset, "gzip")
assert headers.get("Content-Encoding") == "gzip", "JavaScript is delivered uncompressed"
assert "accept-encoding" in headers.get("Vary", "").lower()
_, plain = fetch(asset, "identity")
assert gzip.decompress(compressed) == plain, "Compressed and original assets differ"
assert len(compressed) < len(plain) * 0.5, "Compression does not reduce transfer size enough"
print(f"PASS {asset}: {len(plain)} -> {len(compressed)} bytes; identical content")
