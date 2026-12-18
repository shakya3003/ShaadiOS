"""Make reproducible, synthetic seating cases. Run with python -m fixtures.scenarios."""

import json
from pathlib import Path
from random import Random

SEED = 20261218
ROOT = Path(__file__).parent


def heater():
    names = (
        "Asha Ravi Noor Meera Ishan Zara Vihaan Diya Kabir Tara Rohan Anika "
        "Sana Arjun Kiran Dev Naina Harsh Ira Mira Maya Arnav Aman Neil "
        "Kavya Vikram Rani Riya Adi Pooja Anil Leela Tina Aarti Zoya "
        "Rahul Farah Jai Neha Nikhil"
    ).split()
    guests = []
    for i, name in enumerate(names):
        row = {"id": name.lower(), "display_name": name, "status": "confirmed"}
        if name in ("Asha", "Noor"):
            row["requires_accessible"] = True
        elif 3 <= i < 20:
            row["prefers_warm"] = True
        guests.append(row)
    return {
        "input_revision": 1,
        "guests": guests,
        "tables": [
            {"id": table, "zone": "warm" if table.startswith("W") else "neutral",
             "capacity": 10, "accessible_slots": int(table.startswith("W")), "available": True}
            for table in ("W1", "W2", "N1", "N2")
        ],
        "rules": [
            {"id": "r1", "type": "allowed_zone", "guest_ids": ["asha"], "zone": "warm"},
            {"id": "r2", "type": "together", "guest_ids": ["asha", "ravi"]},
        ],
    }


def heater_failure(event, plan):
    """Change just the occupied table's zone and keep the generated plan as history."""
    failed = plan["assignments"]["asha"]
    return {
        **event,
        "input_revision": event["input_revision"] + 1,
        "tables": [{**table, "zone": "cold"} if table["id"] == failed else table.copy()
                   for table in event["tables"]],
        "previous_assignments": plan["assignments"].copy(),
        "prior_plan_id": plan["plan_id"],
    }


def large_event(seed=SEED, *, table_count=40):
    """Generate from a feasible seating witness and withhold that witness from CP-SAT."""
    rng = Random(seed)
    guests, tables, rules = [], [], []
    witness = {}
    for i in range(table_count):
        tid = f"T{i + 1:02d}"
        zone = ("warm", "neutral", "neutral", "cold")[i % 4]
        tables.append({"id": tid, "zone": zone, "capacity": 10,
                       "accessible_slots": int(i % 2 == 0), "available": True})
        ids = [f"G{10 * i + j + 1:03d}" for j in range(10)]
        for j, gid in enumerate(ids):
            guest = {"id": gid, "display_name": f"Guest {gid[1:]}", "status": "confirmed"}
            if j == 0 and i % 2 == 0:
                guest["requires_accessible"] = True
            if j < 3 and i % 3 == 0:
                guest["group_id"] = f"Family {i + 1}"
            if rng.random() < 0.2:
                guest["prefers_warm"] = True
            guests.append(guest)
            witness[gid] = tid
        if i % 2 == 1:
            rules.append({"id": f"pair-{tid}", "type": "together", "guest_ids": ids[-2:]})
        if i % 3 == 0:
            rules.append({"id": f"zone-{tid}", "type": "allowed_zone",
                          "guest_ids": [ids[0]], "zone": zone})
        if i > 0 and i % 2 == 0:
            rules.append({"id": f"apart-{tid}", "type": "separate",
                          "guest_ids": [ids[4], f"G{10 * i:03d}"]})
    rng.shuffle(guests)
    return {"input_revision": 1, "guests": guests, "tables": tables, "rules": rules}, witness


def spare_hall():
    event = heater()
    event["tables"].append({**event["tables"][-1], "id": "N3"})
    return event


def hold_back(full):
    """Remove the late guests and every rule that mentions one of them."""
    late = set(json.loads((ROOT / "late-ids.json").read_text(encoding="utf-8")))
    return {
        **full,
        "guests": [g for g in full["guests"] if g["id"] not in late],
        "rules": [r for r in full["rules"] if late.isdisjoint(r["guest_ids"])],
    }


if __name__ == "__main__":
    for file, event in [
        ("heater-40.json", heater()), ("guests-400.json", large_event()[0]),
        ("guests-100.json", large_event(table_count=10)[0]),
    ]:
        (ROOT / file).write_text(json.dumps(event, indent=2) + "\n", encoding="utf-8")
