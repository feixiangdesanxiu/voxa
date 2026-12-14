#!/usr/bin/env python3
"""Start a local-only VOXA server and open it in the default browser."""

from __future__ import annotations

import http.server
import pathlib
import sys
import threading
import webbrowser
import argparse

ROOT = pathlib.Path(__file__).resolve().parent
START_PORT = 5173


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):
        # Keep the console quiet; print only startup info.
        return


class LocalServer(http.server.ThreadingHTTPServer):
    # On Windows, SO_REUSEADDR allows a second socket to bind an in-use port.
    # Keep it off so an existing VOXA/server instance is detected and skipped.
    allow_reuse_address = False
    daemon_threads = True


def make_server(start_port=START_PORT):
    import functools
    import socket

    for port in range(start_port, start_port + 30):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError:
                continue
        handler = functools.partial(Handler, directory=str(ROOT))
        try:
            server = LocalServer(("127.0.0.1", port), handler)
            return port, server
        except OSError:
            continue
    raise OSError("没有找到可用的本地端口")


def main():
    parser = argparse.ArgumentParser(description="VOXA 本地静态服务器")
    parser.add_argument("--port", type=int, default=START_PORT, help="起始端口（默认 5173）")
    parser.add_argument("--no-browser", action="store_true", help="不自动打开浏览器")
    args = parser.parse_args()
    try:
        port, server = make_server(args.port)
    except OSError as error:
        print(f"无法启动本地服务：{error}")
        return 1
    url = f"http://127.0.0.1:{port}/"
    print("")
    print("  VOXA · 流行声乐教练")
    print(f"  本机地址：{url}")
    print("  按 Ctrl+C 停止服务。录音只会在本机处理。")
    print("")
    if not args.no_browser:
        threading.Timer(0.7, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止 VOXA 本地服务。")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
