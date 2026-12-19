import io
import json
import os
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock, patch

from backend import bedrock_rules as rules
from backend.handler import lambda_handler
from backend.local import LocalHandler

REQUEST = {
    "input_revision": 7,
    "lines": ["have @1 share a table with @2", "@1 aur @2 ko alag bithao", "@1 needs a warm table"],
}
ACCESS = {
    "authorizationStatus": "AUTHORIZED",
    "regionAvailability": "AVAILABLE",
    "entitlementAvailability": "AVAILABLE",
    "agreementAvailability": {"status": "AVAILABLE"},
}


def reply(text='["together","separate","warm"]', stop="end_turn"):
    return {"stopReason": stop, "output": {"message": {"content": [{"text": text}]}}}


class SuggestionTests(unittest.TestCase):
    def setUp(self):
        self.control = Mock()
        self.runtime = Mock()
        self.control.get_foundation_model_availability.return_value = ACCESS
        self.control.get_model_invocation_logging_configuration.return_value = {}
        self.runtime.converse.return_value = reply()
        self.client = self.enterContext(patch.object(rules, "_client", side_effect={
            "bedrock": self.control, "bedrock-runtime": self.runtime,
        }.__getitem__))
        self.enterContext(patch.object(rules, "_attempts_left", 20))
        self.enterContext(patch.dict(os.environ, VITE_BEDROCK_RULES="true"))

    def post(self, status, event=REQUEST, origin="http://127.0.0.1:5177", mime="application/json"):
        body = event if isinstance(event, bytes) else json.dumps(event).encode()
        header = (f"POST /suggest-rules HTTP/1.0\r\nOrigin: {origin}\r\nContent-Type: {mime}\r\n"
                  f"Content-Length: {len(body)}\r\n\r\n")
        connection = Mock()
        connection.makefile.return_value = io.BytesIO(header.encode() + body)
        with redirect_stdout(io.StringIO()) as logs:
            LocalHandler(connection, ("127.0.0.1", 1234), None)
        stream = b"".join(call.args[0] for call in connection.sendall.call_args_list)
        head, payload = stream.split(b"\r\n\r\n")
        self.assertEqual(int(head.split()[1]), status)
        self.assertIn(b"cache-control: no-store", head.lower())
        self.assertNotIn(b"Access-Control-Allow-Origin", head)
        self.assertEqual(set(json.loads(logs.getvalue())), {"request_id", "status", "duration_ms"})
        self.assertNotIn("private", (logs.getvalue() + payload.decode()).lower())
        self.assertNotIn("@1", logs.getvalue() + payload.decode())
        result = json.loads(payload)
        if status != 200:
            self.assertNotIn("intents", result)
        return result

    def test_deployed_handler_has_no_route_even_with_opt_in(self):
        with redirect_stdout(io.StringIO()):
            result = lambda_handler({"routeKey": "POST /suggest-rules", "body": json.dumps(REQUEST)}, None)
        self.assertEqual(result["statusCode"], 404)
        self.client.assert_not_called()

    def test_disabled_or_cross_origin_requests_never_reach_aws(self):
        with patch.dict(os.environ, VITE_BEDROCK_RULES="false"):
            self.post(404)
        self.post(403, origin="https://example.org")
        self.post(403, origin="null")
        self.post(403, mime="text/plain")
        self.client.assert_not_called()

    def test_rejects_unmasked_names_unsupported_words_bad_markers_and_bounds_before_aws(self):
        for body in [
            b"not-json", b"x" * (rules.MAX_BYTES + 1),
            {**REQUEST, "input_revision": True}, {**REQUEST, "input_revision": -1},
            {**REQUEST, "assignments": {}}, {**REQUEST, "guests": []},
        ]:
            with self.subTest(body=type(body)):
                self.post(422, body)
        for lines in [
            [], ["@1 and @2 together"] * 9, ["@1 " + "warm " * 100 + "table"], [2],
            ["@1", "@2"], ["@1 and @1 apart"], ["@2 and @1 sit together"],
            ["@1 @2 @3"], ["@1 and private together"], ["@1 prefers warmth"], ["@1 sit at w1"],
        ]:
            with self.subTest(lines=len(lines)):
                self.post(422, {**REQUEST, "lines": lines})
        self.client.assert_not_called()

    def test_unavailable_or_unverified_access_blocks_inference(self):
        for key, value in [("authorizationStatus", "NOT_AUTHORIZED"), ("regionAvailability", None),
                           ("entitlementAvailability", "NOT_AVAILABLE"), ("agreementAvailability", {})]:
            with self.subTest(key=key):
                self.control.get_foundation_model_availability.return_value = {**ACCESS, key: value}
                self.post(503)
        self.control.get_model_invocation_logging_configuration.assert_not_called()
        self.runtime.converse.assert_not_called()

    def test_text_logging_and_failed_preflight_block_inference(self):
        logging = self.control.get_model_invocation_logging_configuration
        for config in [{"textDataDeliveryEnabled": True}, {}]:
            logging.return_value = {"loggingConfig": config}
            self.post(503)
        logging.side_effect = RuntimeError("private SDK credentials")
        self.post(503)
        self.runtime.converse.assert_not_called()

    def test_classifies_only_the_masked_lines_once_and_issues_no_assignments(self):
        result = self.post(200)
        self.assertEqual(set(result), {"input_revision", "intents", "request_id"})
        self.assertEqual(result["input_revision"], 7)
        self.assertEqual(result["intents"], [
            {"type": "together"}, {"type": "separate"}, {"type": "allowed_zone", "zone": "warm"},
        ])
        self.control.get_foundation_model_availability.assert_called_once_with(modelId=rules.MODEL)
        self.runtime.converse.assert_called_once()
        kwargs = self.runtime.converse.call_args.kwargs
        self.assertEqual(kwargs["modelId"], "amazon.nova-lite-v1:0")
        self.assertEqual(kwargs["inferenceConfig"], {"maxTokens": 128, "temperature": 0})
        self.assertEqual(json.loads(kwargs["messages"][0]["content"][0]["text"]), REQUEST["lines"])

    def test_invalid_partial_or_unexpected_model_replies_do_not_escape(self):
        for response in [
            reply(stop="max_tokens"), reply("private response"), reply("[]"), reply('{"assignments":{}}'),
            reply('["unknown","separate","warm"]'), reply('["warm","separate","warm"]'),
            reply('["together","separate","together"]'), reply('["together","separate",{"zone":"warm"}]'),
            {"stopReason": "end_turn", "output": {"message": {"content": [{"text": "[]"}, {}]}}},
        ]:
            self.runtime.converse.return_value = response
            self.post(503)
        self.runtime.converse.side_effect = TimeoutError("private credentials")
        self.post(503)

    def test_all_three_zones_and_local_budget(self):
        with rules._lock:
            self.post(429)
        rules._attempts_left = 1
        self.runtime.converse.return_value = reply('["warm", "neutral", "cold"]')
        zones = ["warm", "neutral", "cold"]
        result = self.post(200, {**REQUEST, "lines": [f"@1 needs a {zone} table" for zone in zones]})
        self.assertEqual([row["zone"] for row in result["intents"]], zones)
        self.post(429)
        self.runtime.converse.assert_called_once()
