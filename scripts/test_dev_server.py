import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

from dev_server import DevelopmentHandler


class DevelopmentServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), DevelopmentHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.thread.join()
        cls.server.server_close()

    def request_status(self, path, method="GET"):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        try:
            connection.request(method, path)
            response = connection.getresponse()
            response.read()
            return response.status
        finally:
            connection.close()

    def test_public_pages_and_assets_are_available(self):
        for path in ("/", "/style.css", "/14/", "/14/app.js", "/14/data/officers.encrypted.js"):
            with self.subTest(path=path):
                self.assertEqual(self.request_status(path), 200)

    def test_private_files_and_directory_listings_are_not_served(self):
        for path in ("/tmp/officers-key.bin", "/.git/config", "/14/scripts/", "/14/../tmp/officers-key.bin"):
            for method in ("GET", "HEAD"):
                with self.subTest(path=path, method=method):
                    self.assertEqual(self.request_status(path, method), 404)

    def test_index_symlink_cannot_escape_public_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            root = base / "site"
            root.mkdir()
            secret = base / "private"
            secret.write_text("private", encoding="utf-8")
            (root / "index.html").symlink_to(secret)
            with patch("dev_server.ROOT", root):
                self.assertEqual(self.request_status("/"), 404)


if __name__ == "__main__":
    unittest.main()
