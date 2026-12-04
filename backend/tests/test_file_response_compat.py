import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import BackgroundTasks, FastAPI
from starlette.applications import Starlette
from starlette.routing import Route
from starlette.testclient import TestClient

from app.common.response import UploadFileResponse
from app.core.router_class import OperationLogRoute


class FileResponseCompatibilityTest(unittest.TestCase):
    def test_operation_log_preserves_download_cleanup(self):
        events = []
        app = FastAPI()
        app.router.route_class = OperationLogRoute

        @app.post("/download")
        async def download(background_tasks: BackgroundTasks):
            background_tasks.add_task(events.append, "cleanup")
            return {"ok": True}

        async def record_log(data):
            events.append("audit")

        with patch("app.core.router_class._write_operation_log_async", record_log), TestClient(app) as client:
            self.assertEqual(client.post("/download").status_code, 200)
        self.assertEqual(events, ["cleanup", "audit"])

    def test_download_bytes_and_attachment_name(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "check.txt"
            path.write_bytes(b"migration-check")

            async def download(request):
                return UploadFileResponse(str(path), "check.txt")

            with TestClient(Starlette(routes=[Route("/file", download)])) as client:
                response = client.get("/file")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.content, b"migration-check")
                self.assertIn('filename="check.txt"', response.headers["content-disposition"])


if __name__ == "__main__":
    unittest.main()
