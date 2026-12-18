"""Loopback HTTP server for development without Docker or an AWS account."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from uuid import uuid4

from .handler import MAX_BODY_BYTES, SIZE_ERROR, json_response, lambda_handler
from .models import InvalidRequest


class LocalHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # The Lambda adapter logs a request ID. Avoid recording raw URLs.
        pass

    def read_body(self) -> bytes:
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or "Transfer-Encoding" in self.headers:
            raise InvalidRequest("body", "Specify a single Content-Length.")
        length = lengths[0]
        if not length.isascii() or not length.isdecimal() or len(length) > 20:
            raise InvalidRequest("body", "Invalid Content-Length.")
        size = int(length)
        if size > MAX_BODY_BYTES:
            raise InvalidRequest("body", SIZE_ERROR)
        body = self.rfile.read(size)
        if len(body) != size:
            raise InvalidRequest("body", "Incomplete request body.")
        return body

    def handle_route(self):
        path = urlsplit(self.path).path
        request_id = str(uuid4())
        event = {
            "routeKey": f"{self.command} {path}",
            "requestContext": {"requestId": request_id},
        }
        try:
            if event["routeKey"] == "POST /optimize":
                event["body"] = self.read_body()
            response = lambda_handler(event, None)
        except InvalidRequest as exc:
            response = json_response(request_id, 422, {"error": str(exc), "field": exc.field})
        body = response["body"].encode()
        self.send_response(response["statusCode"])
        for name, value in response["headers"].items():
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = handle_route


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8000), LocalHandler) as server:
        print("ShaadiOS API at http://127.0.0.1:8000", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
