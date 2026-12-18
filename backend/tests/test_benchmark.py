import json
import unittest
from copy import deepcopy

from backend.models import capacity_shortages, parse_request
from backend.solver import solve
from backend.validator import score_plan
from fixtures.benchmark import (
    cancel, closure, from_scratch, heater_with_vacancy, run_suite, summary, with_history,
)
from fixtures.scenarios import ROOT, heater, hold_back, large_event, spare_hall


class BenchmarkTests(unittest.TestCase):
    def test_combined_edit_uses_same_full_plan_and_three_moves(self):
        initial = heater()
        original = {**solve(initial), "plan_id": "baseline"}
        saved = deepcopy((initial, original))
        changed = heater_with_vacancy(initial, original)
        result = solve(changed)
        self.assertEqual(result["metrics"]["move_count"], 3)
        self.assertEqual(result["metrics"]["unchanged_count"], 36)
        cancelled = [g["id"] for g in changed["guests"] if g["status"] == "cancelled"]
        self.assertEqual(len(cancelled), 1)
        self.assertNotEqual(cancelled[0], "noor")
        self.assertNotIn(cancelled[0], result["assignments"])
        self.assertEqual((initial, original), saved)

    def test_spare_hall_has_a_verified_redistribution_for_the_occupied_table(self):
        initial = spare_hall()
        old = {**solve(initial), "plan_id": "baseline"}
        changed, count = closure(initial, old)
        self.assertGreater(count, 0)
        seats = old["assignments"].copy()
        closed = next(t for t in changed["tables"] if not t["available"])
        free = [t["id"] for t in changed["tables"] if t["available"]
                for _ in range(t["capacity"] - list(seats.values()).count(t["id"]))]
        for guest in seats:
            if seats[guest] == closed["id"]:
                seats[guest] = free.pop()
        self.assertEqual(score_plan(changed, seats)["metrics"]["move_count"], count)
        repair = solve(changed)
        self.assertEqual(repair["metrics"]["move_count"], count)
        self.assertNotIn(closed["id"], repair["assignments"].values())
        self.assertEqual(len(old["assignments"]), 40)

    def test_100_cancelled_companion_keeps_every_other_assignment_valid(self):
        event, seats = large_event(table_count=10)
        self.assertEqual(event, parse_request((ROOT / "guests-100.json").read_bytes()))
        self.assertEqual(len(seats), 100)
        score_plan(event, seats)
        change = with_history(cancel(event, "G020"), {"plan_id": "base", "assignments": seats})
        seats.pop("G020")
        metrics = score_plan(change, seats)["metrics"]
        self.assertEqual((metrics["move_count"], metrics["unchanged_count"]), (0, 99))
        self.assertEqual(len(change["previous_assignments"]), 100)

    def test_late_guests_and_rules_are_removed_together_and_shortage_is_exact(self):
        full, seats = large_event()
        before = hold_back(full)
        early = parse_request(json.dumps(before).encode())
        self.assertEqual(len(early["guests"]), 392)
        self.assertEqual(len(early["rules"]), len(full["rules"]) - 2)
        approved = {g["id"]: seats[g["id"]] for g in early["guests"]}
        score_plan(early, approved)
        changed = with_history(full, {"plan_id": "approved", "assignments": approved})
        self.assertEqual(score_plan(changed, seats)["metrics"]["unchanged_count"], 392)
        self.assertEqual(from_scratch(changed), {**full, "input_revision": 2})
        short, count = closure(from_scratch(changed), {"plan_id":"full", "assignments": seats})
        self.assertEqual(count, 10)
        self.assertEqual(capacity_shortages(short), {"seats":10, "accessible_slots":0})
        self.assertEqual(solve(short)["status"], "INFEASIBLE")

    def test_each_pair_is_identical_except_history_and_only_safe_metrics_are_retained(self):
        requests, rows = [], []
        def synthetic(event):
            requests.append(deepcopy(event))
            if len(event["guests"]) != 40:
                return {"status": "UNKNOWN"}
            result = solve(event)
            return {**result, "plan_id": "fixture", "request_id": "id"}
        failed = run_suite(synthetic, rows.append, trials=2)
        self.assertEqual(failed, [("cancellation", 0, "initial"), ("arrivals", 0, "initial")])
        for case in ["heater", "vacancy", "closure"]:
            group = [request for request, row in zip(requests, rows)
                     if row["case"] == case and row["kind"] != "initial"]
            self.assertEqual(group[0], group[3])
            self.assertEqual(group[1], group[2])
            self.assertEqual(from_scratch(group[0]), group[1])
            self.assertNotIn("prior_plan_id", group[1])
            self.assertNotIn("previous_assignments", group[1])
        for row in rows:
            self.assertFalse({"assignments", "moved_guests", "guests", "tables", "rules"} & row.keys())
        self.assertNotIn("move_count", rows[-1])
        self.assertGreater(rows[2]["move_count"], 0)

    def test_independent_scoring_rejects_invalid_fresh_result(self):
        with self.assertRaises(ValueError):
            summary({"status": "FEASIBLE", "assignments": {}}, heater())
