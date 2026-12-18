"""Check and score a proposed table assignment independently of CP-SAT."""

from collections import Counter, defaultdict

from .models import Assignments, GuestMove, OptimizeRequest, PlanScore

WARM_MISS_WEIGHT = 2


def hard_violations(event: OptimizeRequest, assignments: Assignments) -> list[str]:
    guests = {g["id"]: g for g in event["guests"] if g["status"] == "confirmed"}
    tables = {t["id"]: t for t in event["tables"] if t["available"]}
    problems = []
    if assignments.keys() != guests.keys():
        problems.append("assignment_coverage")

    seats, accessible = Counter(), Counter()
    for guest_id, table_id in assignments.items():
        if table_id not in tables:
            problems.append("table_unavailable")
            continue
        seats[table_id] += 1
        if guest_id in guests and guests[guest_id].get("requires_accessible"):
            accessible[table_id] += 1

    for table_id, table in tables.items():
        if seats[table_id] > table["capacity"]:
            problems.append("capacity")
        if accessible[table_id] > table["accessible_slots"]:
            problems.append("accessible_slots")

    for rule in event["rules"]:
        ids = rule["guest_ids"]
        if any(g not in guests or g not in assignments for g in ids):
            continue  # Cancelled guests are inactive. Missing assignments fail coverage.
        first = assignments[ids[0]]
        if rule["type"] == "allowed_zone":
            if first in tables and tables[first]["zone"] != rule["zone"]:
                problems.append("allowed_zone")
        elif (first == assignments[ids[1]]) != (rule["type"] == "together"):
            problems.append(rule["type"])
    return problems


def score_plan(event: OptimizeRequest, assignments: Assignments) -> PlanScore:
    """Score a complete proposal, raising ValueError for any hard violation."""
    problems = hard_violations(event, assignments)
    if problems:
        raise ValueError(", ".join(problems))

    warm_tables = {t["id"] for t in event["tables"] if t["zone"] == "warm"}
    warm_requested = warm_met = 0
    family_tables: dict[str, set[str]] = defaultdict(set)
    for guest in event["guests"]:
        if guest["status"] != "confirmed":
            continue
        table_id = assignments[guest["id"]]
        if guest.get("prefers_warm"):
            warm_requested += 1
            warm_met += table_id in warm_tables
        group_id = guest.get("group_id")
        if group_id and group_id.strip():
            family_tables[group_id].add(table_id)

    missed_warm = warm_requested - warm_met
    family_splits = sum(len(tables) - 1 for tables in family_tables.values())

    # Coverage already restricts the proposed IDs to confirmed guests.
    previous = event.get("previous_assignments", {})
    returning = previous.keys() & assignments.keys()
    moved_guests: list[GuestMove] = []
    affected_tables: set[str] = set()
    for guest_id in sorted(returning):
        old_table = previous[guest_id]
        new_table = assignments[guest_id]
        if old_table != new_table:
            moved_guests.append({
                "guest_id": guest_id,
                "old_table_id": old_table,
                "new_table_id": new_table,
            })
            affected_tables.update((old_table, new_table))

    return {
        "metrics": {
            "warm_requested": warm_requested,
            "warm_met": warm_met,
            "missed_warm": missed_warm,
            "family_splits": family_splits,
            "preference_penalty": WARM_MISS_WEIGHT * missed_warm + family_splits,
            "move_count": len(moved_guests),
            "unchanged_count": len(returning) - len(moved_guests),
            "affected_tables": sorted(affected_tables),
        },
        "moved_guests": moved_guests,
    }
