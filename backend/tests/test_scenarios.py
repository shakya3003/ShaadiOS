import json
import unittest
from collections import Counter
from copy import deepcopy

from backend.models import parse_request
from backend.solver import solve
from backend.validator import score_plan
from fixtures.scenarios import ROOT, heater, heater_failure, large_event


class ScenarioTests(unittest.TestCase):
    def test_heater_is_full_and_repair_swaps_two_guests_each_way(self):
        baseline = parse_request((ROOT / "heater-40.json").read_bytes())
        self.assertEqual(heater(), baseline)
        self.assertEqual(len(baseline["guests"]), 40)
        self.assertEqual(sum(g.get("prefers_warm", False) for g in baseline["guests"]), 17)
        self.assertEqual({g["id"] for g in baseline["guests"] if g.get("requires_accessible")},
                         {"asha", "noor"})
        self.assertEqual([t["accessible_slots"] for t in baseline["tables"]], [1, 1, 0, 0])
        self.assertEqual([t["zone"] for t in baseline["tables"]], ["warm"] * 2 + ["neutral"] * 2)
        self.assertTrue(all(t["available"] and t["capacity"] == 10 for t in baseline["tables"]))
        initial = {**solve(baseline), "plan_id": "generated"}
        original = deepcopy((baseline, initial))
        self.assertEqual(initial["metrics"]["warm_met"], 17)
        old = initial["assignments"]
        self.assertEqual(sorted(Counter(old.values()).values()), [10] * 4)
        updated = heater_failure(baseline, initial)
        self.assertEqual(updated["prior_plan_id"], "generated")
        self.assertEqual(updated["previous_assignments"], old)
        self.assertIsNot(updated["previous_assignments"], old)
        failed, receiving = old["asha"], old["noor"]
        for before, after in zip(baseline["tables"], updated["tables"]):
            self.assertEqual(after, {**before, "zone": "cold"} if before["id"] == failed else before)
        repair = solve(updated)
        self.assertIn(repair["status"], ("OPTIMAL", "FEASIBLE"))
        score = score_plan(updated, repair["assignments"])
        self.assertEqual(score["metrics"], repair["metrics"])
        summary = score["metrics"]
        self.assertEqual((summary["move_count"], summary["unchanged_count"]), (4, 36))
        self.assertEqual((summary["warm_met"], summary["warm_requested"]), (8, 17))
        moves = {m["guest_id"]: (m["old_table_id"], m["new_table_id"]) for m in score["moved_guests"]}
        self.assertEqual(moves["asha"], (failed, receiving))
        self.assertEqual(moves["ravi"], (failed, receiving))
        self.assertEqual(moves["noor"], (receiving, failed))
        self.assertEqual(Counter(moves.values()), {(failed, receiving): 2, (receiving, failed): 2})
        self.assertEqual((baseline, initial), original)

    def test_seeded_large_list_is_feasible_without_leaking_a_solution(self):
        event = parse_request((ROOT / "guests-400.json").read_bytes())
        generated, witness = large_event()
        self.assertEqual(event, generated)
        self.assertEqual(large_event(), (generated, witness))
        self.assertNotEqual(large_event(42)[0], generated)
        self.assertEqual(len(event["guests"]), 400)
        self.assertEqual(len(event["tables"]), 40)
        self.assertEqual(set(event), {"guests", "tables", "rules", "input_revision"})
        self.assertEqual({r["type"] for r in event["rules"]}, {"allowed_zone", "separate", "together"})
        self.assertTrue(all(g["status"] == "confirmed" for g in event["guests"]))
        self.assertEqual(set(Counter(witness.values()).values()), {10})
        self.assertEqual(score_plan(event, witness)["metrics"]["move_count"], 0)
        self.assertLess(len(json.dumps(event).encode()), 512 * 1024)
