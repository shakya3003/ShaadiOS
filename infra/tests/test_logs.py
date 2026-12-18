import unittest
from infra.verify_logs import reports


class LogTests(unittest.TestCase):
    def test_links_application_events_to_reports_by_stream(self):
        def row(stream, text):
            return {"logStreamName": stream, "message": text}

        events = [
            row("one", "START RequestId: A"),
            row("one", '{"request_id":"1","status":200,"duration_ms":42}'),
            row("two", '{"request_id":"2","status":200,"duration_ms":65}'),
            row("two", "REPORT RequestId: B Duration: 67 ms"),
            row("one", "REPORT RequestId: A Duration: 44 ms Init Duration: 900.5 ms"),
        ]
        measured = reports(events, {"1":42, "2":65})
        self.assertEqual(measured["1"], {"start_type":"cold", "init_ms":900.5})
        self.assertEqual(measured["2"], {"start_type":"warm", "init_ms":None})
        with self.assertRaises(ValueError):
            reports(events, {"missing":20})
        with self.assertRaises(ValueError):
            reports(events, {"1":43})
        events[1]["message"] = '{"request_id":"1","status":200,"duration_ms":42,"guests":[]}'
        with self.assertRaises(ValueError):
            reports(events, {"1":42})
