"""Generate or repair a seating plan for a validated event."""

from collections import defaultdict
from math import isclose
from time import perf_counter

from ortools.sat.python import cp_model

from .models import (
    Assignments,
    Guest,
    NoPlan,
    OptimizeRequest,
    SolvedPlan,
    Table,
    capacity_shortages,
)
from .validator import WARM_MISS_WEIGHT, score_plan

SeatChoices = dict[str, dict[str, cp_model.IntVar]]


def new_solver() -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 15
    solver.parameters.num_search_workers = 1
    return solver


def _preference_penalty(
    model: cp_model.CpModel,
    guests: dict[str, Guest],
    tables: dict[str, Table],
    choices: SeatChoices,
) -> tuple[cp_model.LinearExpr | int, int]:
    """Return the preference cost and an upper bound over all legal assignments."""
    missed_warm = []
    penalty_bound = 0
    families: dict[str, list[str]] = defaultdict(list)
    for guest_id, guest in guests.items():
        if guest.get("prefers_warm"):
            penalty_bound += WARM_MISS_WEIGHT
            missed_warm.extend(
                seat for t, seat in choices[guest_id].items() if tables[t]["zone"] != "warm"
            )
        group_id = guest.get("group_id")
        if group_id and group_id.strip():
            families[group_id].append(guest_id)

    splits = []
    for members in families.values():
        if len(members) < 2:
            continue
        penalty_bound += len(members) - 1
        used_tables = []
        for t in tables:
            seats = [choices[g][t] for g in members if t in choices[g]]
            if not seats:
                continue
            # A family uses this table if at least one member sits here.
            used = model.new_bool_var("")
            model.add_max_equality(used, seats)
            used_tables.append(used)
        splits.append(sum(used_tables) - 1)
    return WARM_MISS_WEIGHT * sum(missed_warm) + sum(splits), penalty_bound


def _move_count(
    model: cp_model.CpModel, choices: SeatChoices, previous: Assignments
) -> cp_model.LinearExpr | int:
    """Hint eligible old seats and count moves only for returning guests."""
    returning = 0
    staying = []
    for guest_id, row in choices.items():
        if guest_id not in previous:
            continue
        returning += 1
        old_seat = row.get(previous[guest_id])
        if old_seat is not None:
            model.add_hint(old_seat, 1)
            staying.append(old_seat)
    # Guests whose old table is closed or disallowed must move.
    return returning - sum(staying)


def _build_model(event: OptimizeRequest) -> tuple[cp_model.CpModel, SeatChoices, int]:
    model = cp_model.CpModel()
    guests = {g["id"]: g for g in event["guests"] if g["status"] == "confirmed"}
    tables = {t["id"]: t for t in event["tables"] if t["available"]}
    zones = {
        rule["guest_ids"][0]: rule["zone"]
        for rule in event["rules"] if rule["type"] == "allowed_zone"
    }

    choices: SeatChoices = {}
    for g, guest in guests.items():
        choices[g] = {
            t: model.new_bool_var("")
            for t, table in tables.items()
            if (g not in zones or zones[g] == table["zone"])
            and (not guest.get("requires_accessible") or table["accessible_slots"] > 0)
        }
        # An empty choice set makes the model infeasible.
        model.add_exactly_one(choices[g].values())

    for t, table in tables.items():
        seats = {g: row[t] for g, row in choices.items() if t in row}
        accessible = [seat for g, seat in seats.items() if guests[g].get("requires_accessible")]
        if len(seats) > table["capacity"]:
            model.add(sum(seats.values()) <= table["capacity"])
        if len(accessible) > table["accessible_slots"]:
            model.add(sum(accessible) <= table["accessible_slots"])

    for rule in event["rules"]:
        if rule["type"] == "allowed_zone":
            continue
        a, b = rule["guest_ids"]
        if a not in guests or b not in guests:
            continue
        left, right = choices[a], choices[b]
        if rule["type"] == "together":
            # A table forbidden to either companion is forbidden to both.
            for t in sorted(left.keys() | right.keys()):
                model.add(left.get(t, 0) == right.get(t, 0))
        else:
            for t in sorted(left.keys() & right.keys()):
                model.add_at_most_one(left[t], right[t])

    penalty, penalty_bound = _preference_penalty(model, guests, tables, choices)
    moves = _move_count(model, choices, event.get("previous_assignments", {}))
    # One extra move outweighs the entire range of preference penalties.
    move_weight = penalty_bound + 1
    model.minimize(move_weight * moves + penalty)
    return model, choices, move_weight


def solve_initial(event: OptimizeRequest) -> SolvedPlan | NoPlan:
    """Ignore prior seating, minimize the preference penalty and verify the result."""
    fresh = event.copy()
    fresh.pop("previous_assignments", None)
    fresh.pop("prior_plan_id", None)
    return solve(fresh)


def solve(event: OptimizeRequest, *, deadline: float | None = None) -> SolvedPlan | NoPlan:
    """Minimize moves, then preference cost, with an optional perf_counter deadline."""
    if any(capacity_shortages(event).values()):
        return {"status": "INFEASIBLE", "solver_ms": 0}
    if deadline is not None and perf_counter() >= deadline:
        return {"status": "UNKNOWN", "solver_ms": 0}

    model, choices, move_weight = _build_model(event)
    solver = new_solver()
    if deadline is not None:
        # Model construction also consumes the caller's time budget.
        remaining = deadline - perf_counter()
        if remaining <= 0:
            return {"status": "UNKNOWN", "solver_ms": 0}
        solver.parameters.max_time_in_seconds = min(solver.parameters.max_time_in_seconds, remaining)
    status = solver.solve(model)
    solver_ms = round(solver.wall_time * 1000)
    if status == cp_model.INFEASIBLE:
        return {"status": "INFEASIBLE", "solver_ms": solver_ms}
    if status == cp_model.UNKNOWN:
        return {"status": "UNKNOWN", "solver_ms": solver_ms}
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError("CP-SAT rejected the seating model.")

    assignments = {}
    for g, row in choices.items():
        selected = [t for t, seat in row.items() if solver.boolean_value(seat)]
        if len(selected) != 1:
            raise RuntimeError("Expected exactly one table per confirmed guest.")
        assignments[g] = selected[0]

    try:
        score = score_plan(event, assignments)
    except ValueError as error:
        raise RuntimeError("The proposed seating failed independent validation.") from error
    metrics = score["metrics"]
    verified_cost = move_weight * metrics["move_count"] + metrics["preference_penalty"]
    # CP-SAT reports a float. Distinct valid costs differ by at least one point.
    if not isclose(solver.objective_value, verified_cost, rel_tol=0, abs_tol=1e-6):
        raise RuntimeError("The solver objective disagrees with the independent score.")
    return {
        "status": "OPTIMAL" if status == cp_model.OPTIMAL else "FEASIBLE",
        "solver_ms": solver_ms,
        "assignments": assignments,
        **score,
    }
