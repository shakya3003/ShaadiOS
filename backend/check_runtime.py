"""Smoke-test installed Python dependencies without generating a seating plan."""

from pathlib import Path

from ortools.sat.python import cp_model

from .models import parse_request
from .solver import new_solver
from .validator import hard_violations


def main() -> None:
    sample = Path(__file__).resolve().parents[1] / "fixtures" / "eight-guests.json"
    event = parse_request(sample.read_bytes())
    if hard_violations(event, event["previous_assignments"]):
        raise RuntimeError("The reference seating plan failed validation.")

    model = cp_model.CpModel()
    seat = model.new_bool_var("seat")
    model.add(seat == 1)
    solver = new_solver()
    if solver.solve(model) != cp_model.OPTIMAL or solver.value(seat) != 1:
        raise RuntimeError("The CP-SAT runtime check failed.")
    print("Pydantic, the eight-guest fixture and the CP-SAT runtime passed.")


if __name__ == "__main__":
    main()
