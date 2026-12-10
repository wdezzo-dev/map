"""Dev-only static server with HTTP Range support for .pmtiles files.

PMTiles requires Range requests; Python's http.server does not support them.
Usage: python tools/range_server.py [port] [root]
"""
import mimetypes
import os
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def parse_byte_range(header, size):
    if not header or size <= 0:
        return None
    header = header.strip()
    if not header.startswith("bytes="):
        return None
    start_text, sep, end_text = header[len("bytes="):].partition("-")
    if not sep or "-" in end_text:
        return None

    def digits(text):
        return bool(text) and all("0" <= ch <= "9" for ch in text)

    if not start_text:
        if not digits(end_text):
            return None
        suffix = int(end_text)
        if suffix <= 0 or suffix > size:
            return None
        return (size - suffix, size - 1)
    if not digits(start_text):
        return None
    start = int(start_text)
    if start >= size:
        return None
    if not end_text:
        return (start, size - 1)
    end = int(end_text)
    if end < start or end >= size:
        return None
    return (start, end)


class RangeHandler(BaseHTTPRequestHandler):
    root = Path(".")

    def log_message(self, fmt, *args):
        if os.environ.get("SP_VERBOSE"):
            super().log_message(fmt, *args)

    def do_GET(self):
        rel = urllib.parse.unquote(self.path.split("?", 1)[0]).lstrip("/")
        root = self.root.resolve()
        target = (root / rel).resolve()
        if target != root and root not in target.parents:
            self.send_error(403)
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self.send_error(404)
            return
        size = target.stat().st_size
        content_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
        byte_range = parse_byte_range(self.headers.get("Range"), size) if target.suffix == ".pmtiles" else None
        if byte_range is None:
            start, end, status, content_range = 0, size - 1, 200, None
        else:
            start, end = byte_range
            status = 206
            content_range = "bytes %d-%d/%d" % (start, end, size)
        length = max(0, end - start + 1) if size else 0
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        if content_range:
            self.send_header("Content-Range", content_range)
        self.send_header("Content-Length", str(length))
        self.end_headers()
        if not length:
            return
        remaining = length
        with open(target, "rb") as handle:
            handle.seek(start)
            while remaining > 0:
                chunk = handle.read(min(64 * 1024, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    port = int(argv[0]) if argv else 8765
    root = Path(argv[1]) if len(argv) > 1 else Path(".")
    RangeHandler.root = root.resolve()
    server = ThreadingHTTPServer(("127.0.0.1", port), RangeHandler)
    print("Serving %s at http://127.0.0.1:%d/" % (RangeHandler.root, port), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
