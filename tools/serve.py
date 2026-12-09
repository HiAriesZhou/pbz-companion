"""本地静态预览服务器：支持 HTTP/1.1 长连接、大连接队列与禁缓存，避免并发刷新掉包或命中旧缓存。"""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class PreviewHandler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.webmanifest': 'application/manifest+json'}

    def end_headers(self) -> None:
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class PreviewServer(ThreadingHTTPServer):
    request_queue_size = 64
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description='红绿灯玩家手册本地预览服务器')
    parser.add_argument('--bind', default='127.0.0.1', help='监听地址（默认 127.0.0.1）')
    parser.add_argument('--port', type=int, default=4173, help='监听端口（默认 4173）')
    parser.add_argument('--directory', default=str(ROOT / 'dist'), help='静态站点目录（默认 dist）')
    args = parser.parse_args()

    handler = partial(PreviewHandler, directory=args.directory)
    with PreviewServer((args.bind, args.port), handler) as httpd:
        print(f'Serving {args.directory} at http://{args.bind}:{args.port}/ (HTTP/1.1, no-store)', flush=True)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
