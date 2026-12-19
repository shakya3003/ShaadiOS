"""Loopback HTTP server for development without Docker or an AWS account."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from time import perf_counter
from urllib.parse import urlsplit
from uuid import uuid4

from .handler import MAX_BODY_BYTES, SIZE_ERROR, json_response, lambda_handler
from .models import InvalidRequest


class LocalHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # The Lambda adapter logs a request ID. Avoid recording raw URLs.
        pass

    def read_body(self, limit: int = MAX_BODY_BYTES) -> bytes:
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or "Transfer-Encoding" in self.headers:
            raise InvalidRequest("body", "Specify a single Content-Length.")
        length = lengths[0]
        if not length.isascii() or not length.isdecimal() or len(length) > 20:
            raise InvalidRequest("body", "Invalid Content-Length.")
        size = int(length)
        if size > limit:
            raise InvalidRequest("body", SIZE_ERROR if limit == MAX_BODY_BYTES else "Request too large.")
        body = self.rfile.read(size)
        if len(body) != size:
            raise InvalidRequest("body", "Incomplete request body.")
        return body

    def suggest_rules(self, request_id: str):
        from .bedrock_rules import MAX_BYTES, suggest

        if (self.headers.get_all("Origin") != ["http://127.0.0.1:5177"]
                or self.headers.get_content_type() != "application/json"):
            return json_response(request_id, 403, {"error": "Use the local planner."})
        started = perf_counter()
        status, result = suggest(self.read_body(MAX_BYTES))
        return json_response(request_id, status, result, round((perf_counter() - started) * 1000))

    def handle_route(self):
        path = urlsplit(self.path).path
        request_id = str(uuid4())
        event = {
            "routeKey": f"{self.command} {path}",
            "requestContext": {"requestId": request_id},
        }
        try:
            if event["routeKey"] == "POST /suggest-rules" and os.getenv("VITE_BEDROCK_RULES") == "true":
                response = self.suggest_rules(request_id)
            else:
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
