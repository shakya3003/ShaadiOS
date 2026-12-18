import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from ortools.sat.python import cp_model

from backend.models import capacity_shortages, parse_request
from backend.solver import _build_model, solve, solve_initial
from backend.validator import hard_violations, score_plan


SAMPLE = (Path(__file__).resolve().parents[2] / "fixtures" / "eight-guests.json").read_bytes()


class InitialSolveTests(unittest.TestCase):
    def setUp(self):
        self.event = parse_request(SAMPLE)

    def solve_and_check(self):
        original = deepcopy(self.event)
        result = solve_initial(self.event)
        self.assertEqual(self.event, original)
        self.assertEqual(result["status"], "OPTIMAL")
        self.assertGreaterEqual(result["solver_ms"], 0)
        self.assertEqual(hard_violations(self.event, result["assignments"]), [])
        original.pop("previous_assignments", None)
        original.pop("prior_plan_id", None)
        score = score_plan(original, result["assignments"])
        self.assertEqual(result["metrics"], score["metrics"])
        self.assertEqual(result["moved_guests"], [])
        return result

    def test_eight_guests_minimize_preferences_without_history(self):
        result = self.solve_and_check()
        self.assertEqual(set(result["assignments"]), set("ABCDEFGH"))
        # A and B occupy two warm seats. Seating D and H in the other two
        # splits G and H for one point, cheaper than a missed preference.
        self.assertEqual(result["metrics"]["warm_met"], 2)
        self.assertEqual(result["metrics"]["family_splits"], 1)
        self.assertEqual(result["metrics"]["preference_penalty"], 1)

    def test_cancelled_guest_and_their_rules_are_inactive(self):
        self.event["guests"][1]["status"] = "cancelled"
        self.event["tables"][0]["available"] = False
        self.event["tables"][2]["accessible_slots"] = 1
        result = self.solve_and_check()
        self.assertNotIn("B", result["assignments"])
        self.assertNotIn("W", result["assignments"].values())
        self.assertEqual(result["metrics"]["missed_warm"], 2)
        self.assertEqual(result["metrics"]["family_splits"], 0)
        self.assertEqual(result["metrics"]["preference_penalty"], 4)

    def test_family_penalty_counts_each_extra_table(self):
        # A and E need the slots at W and N. Force G to the third table.
        for guest in self.event["guests"]:
            if guest["id"] in {"A", "E"}:
                guest["group_id"] = "family-1"
        self.require_zone("G", "cold")
        metrics = self.solve_and_check()["metrics"]
        self.assertEqual(metrics["family_splits"], 2)
        self.assertEqual(metrics["preference_penalty"], 2)

    def test_blank_groups_and_absent_history(self):
        del self.event["previous_assignments"]
        del self.event["prior_plan_id"]
        for guest in self.event["guests"]:
            guest["group_id"] = "  "
        self.assertEqual(self.solve_and_check()["metrics"]["preference_penalty"], 0)

    def require_zone(self, guest_id, zone):
        self.event["rules"].append({
            "id": f"zone-{guest_id}", "type": "allowed_zone",
            "guest_ids": [guest_id], "zone": zone,
        })

    def check_infeasible_despite_totals(self):
        self.assertFalse(any(capacity_shortages(self.event).values()))
        result = solve_initial(self.event)
        self.assertEqual(result["status"], "INFEASIBLE")
        self.assertNotIn("assignments", result)
        self.assertNotIn("metrics", result)

    def test_capacity_is_per_table(self):
        self.event["tables"][0]["capacity"] = 1
        self.check_infeasible_despite_totals()

    def test_accessible_slots_are_per_table(self):
        self.require_zone("E", "warm")
        self.check_infeasible_despite_totals()

    def test_together_pair_with_disjoint_allowed_tables(self):
        self.require_zone("A", "neutral")
        self.check_infeasible_despite_totals()

    def test_separate_pair_forced_to_same_table(self):
        self.require_zone("C", "cold")
        self.require_zone("G", "cold")
        self.check_infeasible_despite_totals()

    def test_required_zone_has_no_open_table(self):
        self.event["tables"][0]["available"] = False
        self.event["tables"][1]["accessible_slots"] = 2
        self.check_infeasible_despite_totals()

    def test_no_confirmed_guests(self):
        for guest in self.event["guests"]:
            guest["status"] = "cancelled"
        self.event["tables"] = []
        result = self.solve_and_check()
        self.assertEqual(result["assignments"], {})
        self.assertEqual(result["metrics"]["preference_penalty"], 0)

    def test_shortage_skips_solver(self):
        self.event["tables"] = []
        with patch("backend.solver.new_solver") as factory:
            self.assertEqual(solve_initial(self.event), {"status": "INFEASIBLE", "solver_ms": 0})
            factory.assert_not_called()

    def test_feasible_status_still_requires_independent_validation(self):
        # Simulate an incumbent with everyone at a single warm table.
        self.event["tables"] = [{**self.event["tables"][0], "capacity": 8, "accessible_slots": 2}]
        rules = self.event["rules"]
        self.event["rules"] = [rule for rule in rules if rule["type"] != "separate"]
        with patch("backend.solver.new_solver") as factory:
            solver = factory.return_value
            solver.solve.return_value = cp_model.FEASIBLE
            solver.wall_time = 0.1
            solver.boolean_value.return_value = True
            solver.objective_value = 0
            self.assertEqual(solve_initial(self.event)["status"], "FEASIBLE")

            self.event["rules"] = rules
            with self.assertRaisesRegex(RuntimeError, "independent validation"):
                solve_initial(self.event)

    def test_inconsistent_objective_cannot_yield_a_plan(self):
        old_score = score_plan(self.event, self.event["previous_assignments"])
        with patch("backend.solver.score_plan", return_value=old_score):
            with self.assertRaisesRegex(RuntimeError, "objective"):
                solve_initial(self.event)

    def test_no_assignment_reads_without_a_solution(self):
        with patch("backend.solver.new_solver") as factory:
            solver = factory.return_value
            solver.wall_time = 0.25
            solver.solve.return_value = cp_model.UNKNOWN
            self.assertEqual(solve_initial(self.event), {"status": "UNKNOWN", "solver_ms": 250})
            solver.solve.return_value = cp_model.MODEL_INVALID
            with self.assertRaises(RuntimeError):
                solve_initial(self.event)
            solver.boolean_value.assert_not_called()
            solver.value.assert_not_called()


class RepairSolveTests(unittest.TestCase):
    def setUp(self):
        self.event = parse_request(SAMPLE)
        self.previous = self.event["previous_assignments"]

    def repair_and_check(self):
        original = deepcopy(self.event)
        result = solve(self.event)
        self.assertEqual(self.event, original)
        self.assertEqual(result["status"], "OPTIMAL")
        score = score_plan(self.event, result["assignments"])
        self.assertEqual(result["metrics"], score["metrics"])
        self.assertEqual(result["moved_guests"], score["moved_guests"])
        return result

    def test_closed_table_forces_exactly_two_moves(self):
        self.event["tables"][2]["available"] = False
        result = self.repair_and_check()
        self.assertEqual(result["assignments"], self.previous | {"G": "N", "H": "N"})
        self.assertEqual(result["moved_guests"], [
            {"guest_id": "G", "old_table_id": "K", "new_table_id": "N"},
            {"guest_id": "H", "old_table_id": "K", "new_table_id": "N"},
        ])
        metrics = result["metrics"]
        self.assertEqual(metrics["move_count"], 2)
        self.assertEqual(metrics["unchanged_count"], 6)
        self.assertEqual(metrics["affected_tables"], ["K", "N"])
        self.assertEqual(metrics["missed_warm"], 1)
        self.assertEqual(metrics["family_splits"], 0)
        self.assertEqual(metrics["preference_penalty"], 2)

    def test_weighted_cost_accepts_roundoff_and_rejects_a_one_point_error(self):
        self.event["tables"][2]["available"] = False
        # Two moves at weight 6 plus a preference penalty of 2.
        with patch.object(cp_model.CpSolver, "objective_value", 14.000000000000002):
            self.repair_and_check()
        with patch.object(cp_model.CpSolver, "objective_value", 13.0):
            with self.assertRaisesRegex(RuntimeError, "objective"):
                solve(self.event)

    def test_preference_only_edit_keeps_approved_seats(self):
        self.event["guests"][5]["prefers_warm"] = True
        result = self.repair_and_check()
        self.assertEqual(result["assignments"], self.previous)
        self.assertEqual(result["moved_guests"], [])
        self.assertEqual(result["metrics"]["preference_penalty"], 4)
        fresh = solve_initial(self.event)
        self.assertEqual(fresh["metrics"]["preference_penalty"], 2)
        self.assertEqual(fresh["metrics"]["unchanged_count"], 0)

    def test_fewer_moves_beat_a_better_family_and_warmth_score(self):
        # C frees a warm seat. Moving F there would save three penalty points.
        self.event["guests"][2]["status"] = "cancelled"
        self.event["guests"][0]["group_id"] = "family-2"
        self.event["guests"][5].update(group_id="family-2", prefers_warm=True)
        result = self.repair_and_check()
        self.assertNotIn("C", result["assignments"])
        self.assertEqual(result["metrics"]["move_count"], 0)
        self.assertEqual(result["metrics"]["unchanged_count"], 7)
        self.assertEqual(result["metrics"]["preference_penalty"], 5)
        alternative = score_plan(self.event, result["assignments"] | {"F": "W"})
        self.assertEqual(alternative["metrics"]["preference_penalty"], 2)

    def test_arrival_and_cancellation_do_not_count_as_moves(self):
        self.event["tables"][2]["available"] = False
        self.event["guests"][7]["status"] = "cancelled"
        self.event["guests"].append({"id": "I", "display_name": "Ira", "status": "confirmed"})
        result = self.repair_and_check()
        self.assertNotIn("H", result["assignments"])
        self.assertEqual(result["assignments"]["I"], "N")
        self.assertEqual(result["metrics"]["unchanged_count"], 6)
        self.assertEqual(result["moved_guests"], [
            {"guest_id": "G", "old_table_id": "K", "new_table_id": "N"},
        ])

    def test_zone_change_can_cost_warmth_without_moves(self):
        self.event["tables"][2]["zone"] = "warm"
        before = score_plan(self.event, self.previous)
        self.assertEqual(before["metrics"]["warm_met"], 2)
        self.event["tables"][2]["zone"] = "cold"
        result = self.repair_and_check()
        self.assertEqual(result["assignments"], self.previous)
        self.assertEqual(result["metrics"]["warm_met"], 1)

    def test_open_table_zone_change_moves_a_pair_and_frees_an_accessible_slot(self):
        self.event["tables"][1]["zone"] = "warm"
        self.assertEqual(hard_violations(self.event, self.previous), [])
        self.event["tables"][0]["zone"] = "cold"
        result = self.repair_and_check()
        self.assertEqual(result["assignments"], self.previous | {"A": "N", "B": "N", "E": "W"})
        self.assertEqual(result["metrics"]["move_count"], 3)

    def test_equal_move_counts_break_ties_on_preferences(self):
        # W must lose one occupant. Moving C keeps D warm despite both being hinted.
        self.event["tables"][0]["capacity"] = 3
        result = self.repair_and_check()
        self.assertEqual(result["assignments"], self.previous | {"C": "N"})
        self.assertEqual(result["metrics"]["preference_penalty"], 2)

    def test_only_existing_eligible_seats_are_hinted(self):
        self.event["tables"][2]["available"] = False
        self.event["guests"][7]["status"] = "cancelled"
        self.event["guests"].append({"id": "I", "display_name": "Ira", "status": "confirmed"})
        self.event["rules"].append({
            "id": "r4", "type": "allowed_zone", "guest_ids": ["F"], "zone": "warm",
        })
        model, choices, move_weight = _build_model(self.event)
        self.assertEqual(model.validate(), "")
        # Only D still prefers warmth and G is now a singleton.
        self.assertEqual(move_weight, 3)
        hints = model.proto.solution_hint
        self.assertCountEqual(
            zip(hints.vars, hints.values, strict=True),
            [(choices[g][self.previous[g]].index, 1) for g in "ABCDE"],
        )

    def test_infeasible_repair_preserves_the_approved_snapshot(self):
        self.event["tables"][2]["available"] = False
        self.event["tables"][1]["accessible_slots"] = 0
        original = deepcopy(self.event)
        self.assertEqual(solve(self.event), {"status": "INFEASIBLE", "solver_ms": 0})
        self.assertEqual(self.event, original)
