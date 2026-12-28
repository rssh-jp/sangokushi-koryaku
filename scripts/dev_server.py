import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent


class DevelopmentHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        target = Path(self.translate_path(self.path)).resolve()
        if target.is_dir():
            target = (target / "index.html").resolve()

        try:
            parts = target.relative_to(ROOT).parts
        except ValueError:
            self.send_error(404)
            return None

        root_file = len(parts) == 1 and parts[0] in {"index.html", "style.css"}
        title_file = (
            len(parts) == 2
            and parts[0].isdigit()
            and parts[1] in {"index.html", "style.css", "app.js"}
        )
        title_data = (
            len(parts) == 3
            and parts[0].isdigit()
            and parts[1] == "data"
            and parts[2].endswith(".js")
        )
        if not (root_file or title_file or title_data) or not target.is_file():
            self.send_error(404)
            return None
        return super().send_head()


def main():
    parser = argparse.ArgumentParser(description="Run the local development server.")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    with ThreadingHTTPServer(("127.0.0.1", args.port), DevelopmentHandler) as server:
        print(f"開発サーバー: http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
