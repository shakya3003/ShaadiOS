import io
import json
import unittest
from contextlib import redirect_stdout
from copy import deepcopy
from pathlib import Path

from backend.handler import lambda_handler
from backend.validator import hard_violations, score_plan


class RouteTests(unittest.TestCase):
    def request(self, route, expected):
        event = {
            "routeKey": route,
            "requestContext": {"requestId": "test-1"},
            "body": "never-log-this-payload",
        }
        with redirect_stdout(io.StringIO()) as log:
            response = lambda_handler(event, None)
        self.assertEqual(response["statusCode"], expected)
        self.assertEqual(set(json.loads(log.getvalue())), {"request_id", "status", "duration_ms"})
        self.assertNotIn(event["body"], log.getvalue())
        body = json.loads(response["body"])
        self.assertEqual(body["request_id"], "test-1")
        return body

    def test_health(self):
        self.assertEqual(self.request("GET /health", 200)["status"], "ok")

    def test_malformed_request_has_no_plan(self):
        body = self.request("POST /optimize", 422)
        self.assertEqual(body["field"], "body")
        self.assertNotIn("assignments", body)

    def test_unknown_route(self):
        self.request("GET /other", 404)


class SampleTests(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[2] / "fixtures" / "eight-guests.json"
        self.event = json.loads(path.read_text())
        self.plan = self.event["previous_assignments"]

    def test_approved_snapshot(self):
        self.assertEqual(hard_violations(self.event, self.plan), [])
        score = score_plan(self.event, self.plan)
        self.assertEqual(score["moved_guests"], [])
        self.assertEqual(score["metrics"], {
            "warm_requested": 2,
            "warm_met": 1,
            "missed_warm": 1,
            "family_splits": 0,
            "preference_penalty": 2,
            "move_count": 0,
            "unchanged_count": 8,
            "affected_tables": [],
        })

    def test_known_closure_repair(self):
        self.event["tables"][2]["available"] = False
        self.assertIn("table_unavailable", hard_violations(self.event, self.plan))
        repaired = {**self.plan, "G": "N", "H": "N"}
        self.assertEqual(hard_violations(self.event, repaired), [])
        original = deepcopy(self.event)
        score = score_plan(self.event, repaired)
        self.assertEqual(self.event, original)
        self.assertEqual(repaired, {**self.plan, "G": "N", "H": "N"})
        self.assertEqual(score["moved_guests"], [
            {"guest_id": "G", "old_table_id": "K", "new_table_id": "N"},
            {"guest_id": "H", "old_table_id": "K", "new_table_id": "N"},
        ])
        metrics = score["metrics"]
        self.assertEqual(metrics["move_count"], 2)
        self.assertEqual(metrics["unchanged_count"], 6)
        self.assertEqual(metrics["affected_tables"], ["K", "N"])
        self.assertEqual(metrics["missed_warm"], 1)
        self.assertEqual(metrics["family_splits"], 0)
        self.assertEqual(metrics["preference_penalty"], 2)
        self.event["tables"][1]["accessible_slots"] = 0
        self.assertIn("accessible_slots", hard_violations(self.event, repaired))

    def test_family_splits_count_extra_tables_per_family(self):
        # D, F, G and H use three tables. A and E use two.
        for guest in self.event["guests"]:
            if guest["id"] in {"D", "F"}:
                guest["group_id"] = "family-1"
            if guest["id"] in {"A", "E"}:
                guest["group_id"] = "family-2"
        metrics = score_plan(self.event, self.plan)["metrics"]
        self.assertEqual(metrics["family_splits"], 3)
        self.assertEqual(metrics["preference_penalty"], 5)

    def test_blank_group_ids_do_not_form_a_family(self):
        for blank in (None, "", "  "):
            with self.subTest(group_id=blank):
                for guest in self.event["guests"]:
                    guest["group_id"] = blank
                metrics = score_plan(self.event, self.plan)["metrics"]
                self.assertEqual(metrics["family_splits"], 0)

    def test_fresh_plan_has_no_move_history(self):
        del self.event["previous_assignments"]
        del self.event["prior_plan_id"]
        score = score_plan(self.event, self.plan | {"D": "N"})
        self.assertEqual(score["moved_guests"], [])
        self.assertEqual(score["metrics"]["move_count"], 0)
        self.assertEqual(score["metrics"]["unchanged_count"], 0)
        self.assertEqual(score["metrics"]["missed_warm"], 2)
        self.assertEqual(score["metrics"]["preference_penalty"], 4)

    def test_arrival_and_cancellation_only_score_current_guests(self):
        self.event["guests"][7]["status"] = "cancelled"
        proposed = self.plan.copy()
        del proposed["H"]
        before_arrival = score_plan(self.event, proposed)["metrics"]
        self.assertEqual(before_arrival["move_count"], 0)
        self.assertEqual(before_arrival["unchanged_count"], 7)
        self.assertEqual(before_arrival["warm_requested"], 1)
        self.assertEqual(before_arrival["preference_penalty"], 0)

        self.event["guests"].append({
            "id": "I", "display_name": "Ira", "status": "confirmed",
            "group_id": "family-1", "prefers_warm": True,
        })
        proposed.update({"G": "N", "I": "K"})
        score = score_plan(self.event, proposed)
        self.assertEqual(score["moved_guests"], [
            {"guest_id": "G", "old_table_id": "K", "new_table_id": "N"},
        ])
        metrics = score["metrics"]
        self.assertEqual(metrics["move_count"], 1)
        self.assertEqual(metrics["unchanged_count"], 6)
        self.assertEqual(metrics["warm_requested"], 2)
        self.assertEqual(metrics["missed_warm"], 1)
        self.assertEqual(metrics["family_splits"], 1)

    def test_warmth_uses_current_zones_even_when_nobody_moves(self):
        self.event["tables"][2]["zone"] = "warm"
        metrics = score_plan(self.event, self.plan)["metrics"]
        self.assertEqual(metrics["move_count"], 0)
        self.assertEqual(metrics["warm_met"], 2)
        self.assertEqual(metrics["missed_warm"], 0)
        self.assertEqual(metrics["preference_penalty"], 0)

    def test_broken_assignments(self):
        for changes, issue in [
            ({"E": "K"}, "accessible_slots"),
            ({"G": "W"}, "capacity"),
            ({"C": "K"}, "separate"),
            ({"B": "N"}, "together"),
            ({"A": "N", "B": "N", "E": "W"}, "allowed_zone"),
            ({"A": "other"}, "table_unavailable"),
        ]:
            with self.subTest(issue=issue):
                self.assertIn(issue, hard_violations(self.event, self.plan | changes))
                with self.assertRaisesRegex(ValueError, issue):
                    score_plan(self.event, self.plan | changes)

    def test_coverage_and_cancellation(self):
        without_a = self.plan.copy()
        del without_a["A"]
        self.assertIn("assignment_coverage", hard_violations(self.event, without_a))
        with self.assertRaisesRegex(ValueError, "assignment_coverage"):
            score_plan(self.event, without_a)
        self.event["guests"][0]["status"] = "cancelled"
        self.assertIn("assignment_coverage", hard_violations(self.event, self.plan))
        self.assertEqual(hard_violations(self.event, without_a), [])
