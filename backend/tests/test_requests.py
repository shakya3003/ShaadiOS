import base64
import io
import json
import unittest
from contextlib import redirect_stdout
from copy import deepcopy
from pathlib import Path
from unittest.mock import Mock, patch

from ortools.sat.python import cp_model

from backend.handler import MAX_BODY_BYTES, lambda_handler
from backend.local import LocalHandler
from backend.models import InvalidRequest, parse_request
from backend.solver import new_solver
from backend.validator import score_plan


SAMPLE = (Path(__file__).resolve().parents[2] / "fixtures" / "eight-guests.json").read_bytes()
PLAN_FIELDS = {"plan_id", "prior_plan_id", "assignments", "validation", "metrics", "moved_guests"}


class RequestTests(unittest.TestCase):
    def setUp(self):
        self.event = json.loads(SAMPLE)

    def post(self, expected_status, *, body=None, encoded=False, context=None):
        event = {
            "routeKey": "POST /optimize",
            "requestContext": {"requestId": "req-1"},
            "body": json.dumps(self.event) if body is None else body,
            "isBase64Encoded": encoded,
        }
        with redirect_stdout(io.StringIO()) as logs:
            response = lambda_handler(event, context)
        self.assertEqual(response["statusCode"], expected_status)
        self.assertEqual(response["headers"]["cache-control"], "no-store")
        self.assertEqual(response["headers"]["content-type"], "application/json")
        record = json.loads(logs.getvalue())
        self.assertEqual(set(record), {"request_id", "status", "duration_ms"})
        self.assertEqual(record["status"], expected_status)
        self.assertEqual(record["request_id"], "req-1")
        self.assertGreaterEqual(record["duration_ms"], 0)
        result = json.loads(response["body"])
        self.assertEqual(result["request_id"], "req-1")
        self.assertNotIn("Asha", response["body"])
        if expected_status == 200:
            self.assertEqual(result["input_revision"], self.event["input_revision"])
            self.assertEqual(result["duration_ms"], record["duration_ms"])
            self.assertGreaterEqual(result["solver_ms"], 0)
            self.assertIn(result["status"], {"OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"})
        if result.get("status") in {"OPTIMAL", "FEASIBLE"}:
            self.assertEqual(expected_status, 200)
            self.assertTrue(PLAN_FIELDS.issubset(result))
            self.assertTrue(result["plan_id"])
            self.assertEqual(result["prior_plan_id"], self.event.get("prior_plan_id"))
            self.assertEqual(result["validation"]["hard_violations"], 0)
            score = score_plan(self.event, result["assignments"])
            self.assertEqual(result["metrics"], score["metrics"])
            self.assertEqual(result["moved_guests"], score["moved_guests"])
        else:
            self.assertTrue(PLAN_FIELDS.isdisjoint(result))
        return result

    def test_initial_solve_returns_a_new_verified_plan_for_each_request(self):
        self.assertEqual(parse_request(SAMPLE), self.event)
        del self.event["previous_assignments"]
        del self.event["prior_plan_id"]
        self.event["input_revision"] = 17
        first = self.post(200)
        self.assertEqual(first["status"], "OPTIMAL")
        self.assertEqual(first["metrics"]["preference_penalty"], 1)
        self.assertEqual(first["moved_guests"], [])
        self.assertNotEqual(first["plan_id"], self.post(200)["plan_id"])

    def test_base64_closure_returns_only_the_two_forced_moves(self):
        self.event["tables"][2]["available"] = False
        payload = base64.b64encode(json.dumps(self.event).encode()).decode()
        result = self.post(200, body=payload, encoded=True)
        self.assertEqual(result["status"], "OPTIMAL")
        self.assertEqual(result["prior_plan_id"], "sample-v1")
        self.assertNotEqual(result["plan_id"], result["prior_plan_id"])
        expected = self.event["previous_assignments"] | {"G": "N", "H": "N"}
        self.assertEqual(result["assignments"], expected)
        self.assertEqual(result["moved_guests"], [
            {"guest_id": "G", "old_table_id": "K", "new_table_id": "N"},
            {"guest_id": "H", "old_table_id": "K", "new_table_id": "N"},
        ])

    def test_strict_fields_and_row_paths(self):
        for collection, key, value, field in [
            ("guests", "status", "waiting", "guests.0.status"),
            ("guests", "requires_accessible", "false", "guests.0.requires_accessible"),
            ("guests", "display_name", "  ", "guests.0.display_name"),
            ("guests", "id", "B", "guests.1.id"),
            ("tables", "id", "N", "tables.1.id"),
            ("tables", "capacity", "4", "tables.0.capacity"),
            ("tables", "capacity", 0, "tables.0.capacity"),
            ("tables", "accessible_slots", -1, "tables.0.accessible_slots"),
            ("tables", "accessible_slots", 5, "tables.0.accessible_slots"),
            ("rules", "id", "r2", "rules.1.id"),
            ("rules", "type", "other", "rules.0.type"),
            ("rules", "guest_ids", ["A"], "rules.0.guest_ids"),
            ("rules", "guest_ids", ["A", "A"], "rules.0.guest_ids"),
            ("rules", "guest_ids", ["A", "missing"], "rules.0.guest_ids"),
        ]:
            with self.subTest(collection=collection, key=key, value=value):
                self.event = json.loads(SAMPLE)
                self.event[collection][0][key] = value
                self.assertEqual(self.post(422)["field"], field)

    def test_conflicting_pair_in_reverse_order_and_cancelled_guest(self):
        self.event["rules"].append({"id": "r4", "type": "separate", "guest_ids": ["B", "A"]})
        self.assertEqual(self.post(422)["field"], "rules.3.guest_ids")
        self.event["guests"][0]["status"] = "cancelled"
        self.assertNotIn("A", self.post(200)["assignments"])

    def test_zone_rules_are_required_for_one_guest(self):
        self.event["rules"].append({**self.event["rules"][1], "id": "r4", "zone": "cold"})
        self.assertEqual(self.post(422)["field"], "rules.3.zone")
        self.event["rules"][3]["guest_ids"] = ["B", "C"]
        self.assertEqual(self.post(422)["field"], "rules.3.guest_ids")

    def test_unknown_fields_and_untrusted_keys_stay_out_of_errors(self):
        self.event["guests"][0]["private-field"] = "private-value"
        result = self.post(422)
        self.assertEqual(result["field"], "guests.0")
        self.assertNotIn("private-", json.dumps(result))
        self.event = json.loads(SAMPLE)
        self.event["previous_assignments"]["private-id"] = 42
        result = self.post(422)
        self.assertEqual(result["field"], "previous_assignments")
        self.assertNotIn("private-id", json.dumps(result))

    def test_only_confirmed_guests_and_open_tables_count(self):
        self.event["tables"][0]["available"] = False
        self.event["tables"][2]["available"] = False
        self.event["guests"][7]["status"] = "cancelled"
        result = self.post(200)
        self.assertEqual(result["status"], "INFEASIBLE")
        self.assertEqual(result["shortages"], {"seats": 3, "accessible_slots": 1})
        self.assertIn("3 seats and 1 accessible slot", result["message"])
        self.assertEqual(result["input_revision"], 1)
        self.assertEqual(result["solver_ms"], 0)
        self.assertGreaterEqual(result["duration_ms"], 0)

    def test_accessible_shortage_with_enough_seats(self):
        self.event["tables"][2]["available"] = False
        self.event["tables"][1]["accessible_slots"] = 0
        original = deepcopy(self.event["previous_assignments"])
        with patch("backend.handler.solve") as solver:
            result = self.post(200)
            solver.assert_not_called()
        self.assertEqual(result["status"], "INFEASIBLE")
        self.assertEqual(result["shortages"], {"seats": 0, "accessible_slots": 1})
        self.assertIn("1 accessible slot", result["message"])
        self.assertEqual(self.event["previous_assignments"], original)
        self.event["guests"][4]["status"] = "cancelled"
        self.assertNotIn("E", self.post(200)["assignments"])

    def test_infeasible_rules_with_sufficient_capacity(self):
        self.event["tables"][0]["zone"] = "cold"
        result = self.post(200)
        self.assertEqual(result["status"], "INFEASIBLE")
        self.assertNotIn("shortages", result)
        self.assertTrue(result["message"])

    def test_feasible_is_not_promoted_to_optimal(self):
        assignments = self.event["previous_assignments"]
        incumbent = {
            "status": "FEASIBLE", "solver_ms": 19, "assignments": assignments,
            **score_plan(self.event, assignments),
        }
        with patch("backend.handler.solve", return_value=incumbent):
            result = self.post(200)
        self.assertEqual(result["status"], "FEASIBLE")
        self.assertEqual(result["solver_ms"], 19)

    def test_timeout_without_incumbent_returns_unknown(self):
        with patch("backend.solver.new_solver") as factory:
            solver = factory.return_value
            solver.solve.return_value = cp_model.UNKNOWN
            solver.wall_time = 15.0
            result = self.post(200)
            solver.boolean_value.assert_not_called()
        self.assertEqual(result["status"], "UNKNOWN")
        self.assertEqual(result["solver_ms"], 15000)
        self.assertTrue(result["message"])

    def test_remaining_lambda_time_can_only_reduce_the_search_limit(self):
        context = Mock()
        for remaining_ms, maximum in [(25000, 15), (3500, 2.5)]:
            with self.subTest(remaining_ms=remaining_ms):
                context.get_remaining_time_in_millis.return_value = remaining_ms
                solver = new_solver()
                with patch("backend.solver.new_solver", return_value=solver):
                    self.assertEqual(self.post(200, context=context)["status"], "OPTIMAL")
                self.assertGreater(solver.parameters.max_time_in_seconds, 0)
                self.assertLessEqual(solver.parameters.max_time_in_seconds, maximum)
        context.get_remaining_time_in_millis.return_value = 500
        with patch("backend.solver._build_model") as build:
            result = self.post(200, context=context)
            build.assert_not_called()
        self.assertEqual(result["status"], "UNKNOWN")
        self.assertEqual(result["solver_ms"], 0)

    def test_deadline_reached_during_model_construction_skips_search(self):
        context = Mock()
        context.get_remaining_time_in_millis.return_value = 2000
        with (
            patch("backend.handler.perf_counter", return_value=100),
            patch("backend.solver.perf_counter", side_effect=[100, 101]),
            patch("backend.solver.new_solver") as factory,
        ):
            result = self.post(200, context=context)
            factory.return_value.solve.assert_not_called()
        self.assertEqual(result["status"], "UNKNOWN")
        self.assertEqual(result["solver_ms"], 0)

    def test_unverified_or_invalid_solver_results_fail_safely(self):
        approved = self.event["previous_assignments"]
        score = score_plan(self.event, approved)
        for result in [
            {"status": "MODEL_INVALID", "solver_ms": 0},
            {"status": "FEASIBLE", "assignments": approved | {"E": "K"},
             "solver_ms": 1, **score},
            {"status": "OPTIMAL", "assignments": approved, "solver_ms": 2,
             "metrics": {}, "moved_guests": []},
            {"status": "OPTIMAL", "assignments": approved, "solver_ms": 2,
             "metrics": score["metrics"], "moved_guests": [{"guest_id": "A"}]},
        ]:
            with self.subTest(result=result), patch("backend.handler.solve", return_value=result):
                self.assertTrue(self.post(500)["error"])

    def test_unexpected_exception_is_sanitized(self):
        with patch("backend.handler.solve", side_effect=RuntimeError("Asha private failure")):
            result = self.post(500)
        self.assertNotIn("private failure", json.dumps(result))
        self.assertNotIn("Traceback", json.dumps(result))

    def test_guest_table_and_pair_limits(self):
        for collection, limit in [("guests", 400), ("tables", 50), ("rules", 1000)]:
            with self.subTest(collection=collection):
                self.event = json.loads(SAMPLE)
                rows = self.event[collection]
                # The allowed-zone rule does not consume a pair-rule slot.
                target = limit + (1 if collection == "rules" else 0)
                rows.extend({**rows[0], "id": str(i)} for i in range(len(rows), target))
                parse_request(json.dumps(self.event).encode())
                rows.append({**rows[0], "id": "extra"})
                with self.assertRaises(InvalidRequest):
                    parse_request(json.dumps(self.event).encode())
                if collection == "guests":
                    rows[-1]["status"] = "cancelled"
                    parse_request(json.dumps(self.event).encode())

    def test_decoded_byte_limit_and_encoding(self):
        exact = SAMPLE.ljust(MAX_BODY_BYTES)
        self.assertEqual(self.post(200, body=exact)["status"], "OPTIMAL")
        self.post(422, body=exact + b" ")
        self.post(422, body=base64.b64encode(exact + b" ").decode(), encoded=True)
        self.post(422, body="???", encoded=True)
        self.post(422, body=b"\xff")
        self.post(422, body="अ" * (MAX_BODY_BYTES // 3 + 1))

    def test_local_http_body_reaches_the_solver_and_length_checks(self):
        self.event["tables"][2]["available"] = False
        payload = json.dumps(self.event).encode()
        for length, status in [(len(payload), 200), (MAX_BODY_BYTES + 1, 422), (-1, 422)]:
            with self.subTest(length=length):
                headers = f"POST /optimize HTTP/1.0\r\nContent-Length: {length}\r\n\r\n"
                connection = Mock()
                connection.makefile.return_value = io.BytesIO(headers.encode() + payload)
                with redirect_stdout(io.StringIO()):
                    LocalHandler(connection, ("127.0.0.1", 1234), None)
                stream = b"".join(call.args[0] for call in connection.sendall.call_args_list)
                head, body = stream.split(b"\r\n\r\n")
                self.assertEqual(int(head.split()[1]), status)
                result = json.loads(body)
                self.assertTrue(result["request_id"])
                if status == 200:
                    self.assertEqual(result["status"], "OPTIMAL")
                    self.assertEqual(result["metrics"]["move_count"], 2)
                else:
                    self.assertEqual(result["field"], "body")
                    self.assertTrue(PLAN_FIELDS.isdisjoint(result))
