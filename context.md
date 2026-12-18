# ShaadiOS project context

**Handoff · 18 December 2026 · Day 3 heater explanation and usher list verified locally · Next is save and export**

**Step 1 · Request validation and capacity checks** — The local HTTP server and Lambda handler share [request checks](backend/models.py) for guest, table and rule data. `POST /optimize` returns HTTP 422 with a zero-based field path for bad input. A proven shortage returns HTTP 200 with `INFEASIBLE`, the input revision and counts of missing seats and accessible slots.

The Step 1 test with K closed and N’s accessible slot removed found a shortage of one accessible slot and zero ordinary seats. It used a socket pair because the sandbox blocked a listening port.

**Step 2 · Independent plan scoring** — [`score_plan(event, assignments)`](backend/validator.py) checks the hard rules first and raises `ValueError` with violation codes if any fail. Its [typed result](backend/models.py) includes warmth counts, family splits, the preference penalty and move rows sorted by guest ID. Each missed warmth preference costs two points. For each nonblank group ID, every table beyond the first costs one point. Only guests in both assignments count as moved or unchanged. Affected tables are the origins and destinations of moves. Neither input changes.

**Verified locally** — The [regression tests](backend/tests/test_scaffold.py) cover the hand-supplied closure. With K closed, Gita and Hari move to N and A–F stay put. Both the approved and proposed plans have zero hard violations, one missed warmth preference, zero family splits and a penalty of 2 under their respective inputs. A separate exhaustive check of the [eight-guest fixture](fixtures/eight-guests.json) found 128 valid assignments with K open and 6 with K closed out of 6,561 candidates each. Only the supplied repair attained two moves with K closed.

**Step 3 · Initial CP-SAT solve** — [`solve_initial(event)`](backend/solver.py) takes a parsed request and ignores prior seating without mutating the input. It creates choices only for confirmed guests at open tables that meet their zone and access requirements. It enforces exactly one table per guest, both capacity limits and active pair rules. It minimizes the Step 2 penalty with one worker and a 15-second limit. See the [local example](README.md#solve-the-sample-locally).

The [result types](backend/models.py) distinguish verified assignments from `INFEASIBLE` and `UNKNOWN` outcomes without plans. For `OPTIMAL` and `FEASIBLE`, the independent scorer must accept the seating and match the model objective. An invalid model, failed check or score mismatch raises an internal error.

**Initial solve verification** — Two local runs on the eight guests returned `OPTIMAL` with reported solver times of 1 ms and 18 ms. All eight were seated with zero hard violations, two of two warmth preferences met, one family split and a penalty of 1. Exhaustive enumeration found four optimal arrangements among 128 valid ones. A separate comparison against enumeration on 300 small synthetic events (seed 17421) matched 149 optimal results and 151 infeasible results. A zero-second search returned `UNKNOWN` without a plan.

**Step 4 · Adaptive repair** — [`solve(event)`](backend/solver.py) uses the same CP-SAT model for initial plans and repairs. With `previous_assignments`, each move costs one more than the upper bound on all preference penalties. The model suggests each returning guest’s eligible old table as a hint. A closed, removed or disallowed table forces a move. Arrivals and cancellations contribute none. The independent scorer supplies move rows and metrics. The solver checks the weighted total with an absolute tolerance of `1e-6` because CP-SAT reported `3.0000000000000004` for an integer cost of 3. A one-point discrepancy still fails.

**Repair verification** — The [local example](README.md#solve-the-sample-locally) produced an `OPTIMAL` repair for the fixed K closure. Only Gita and Hari moved to N, six guests stayed put and all hard rules passed. The [solver tests](backend/tests/test_solver.py) also verified zero moves for a preference-only edit and one move when a cancellation and arrival accompanied the closure. In a variant where W and N started warm, switching W to cold while keeping it open moved A and B to N and E to W. Exhaustive checks agreed with the solver on six fixture variations and 500 additional small events (seed 47531, 285 optimal and 215 infeasible).

**Step 5 · HTTP solver integration** — The [shared handler](backend/handler.py) now calls the [bounded solver](backend/solver.py) after preflight. The 15-second search limit can shrink to leave one second of Lambda time for verification and the response. The solver checks the deadline before and after building the model. Only independently verified `OPTIMAL` and `FEASIBLE` results with matching metrics and move rows receive a new plan ID. Infeasibility and timeouts without a solution return HTTP 200 without a plan. Internal failures return a sanitized 500. See the [API example](README.md#api-boundary) and [release checklist](infra/README.md#release-checklist).

**HTTP verification** — The [request tests](backend/tests/test_requests.py) cover initial and base64 repair requests, invalid inputs, infeasibility, simulated timeout, shrinking Lambda budgets and rejected solver results. Nine local HTTP exchanges over a socket pair verified health, an initial penalty of 1, just Gita and Hari moving when K closed, both kinds of infeasibility, malformed JSON, a zero-second CP-SAT search, a sanitized internal failure and reuse of the approved snapshot. With K closed and N’s accessible slot removed, the API reported one missing accessible slot and zero missing seats without issuing a plan. Each log contained only the request ID, HTTP status and duration.

**Step 5 checks** — `pip check`, the runtime smoke test and all 54 backend tests under pytest passed. All 21 request and route tests passed after the final handler edit. The React preview still uses fixed seating.

**Step 6 · AWS account and safeguards** — The project uses Sydney (`ap-southeast-2`). AWS reported $100 in free-plan credits at setup. Service-specific credit coverage could not be read. Keep demo spend under $15 and review it at $10. The account-wide `ShaadiOS-monthly` budget was created and read back with email alerts above $10, $25 and $50 in monthly costs before credits and refunds. Alerts can lag and do not cap charges. The [budget helper](infra/budget.py) now accepts an empty budget list on a new account. The regional Lambda pool has ten unreserved executions, so the [SAM template](infra/template.yaml) leaves the optional reservation off. It sets route throttles and restricts the function role to its own log group.

**Step 6 · Image published** — The [Makefile](Makefile) packages 17 allowlisted files in the ignored `shaadios-aws.zip`. The [Docker context](.dockerignore) includes only runtime modules and requirements. The [CodeBuild launcher](infra/remote_build.py) removed its [temporary stack](infra/builder.yaml) after AWS rejected the build because the account’s standard Linux quotas are zero. The [local Docker path](infra/README.md#deploy-with-local-docker) worked in a temporary Lima VM on Apple silicon. All five [smoke cases](infra/smoke.py) passed in the Python 3.12 `linux/amd64` image. The [publisher](infra/publish.sh) preserves the active Docker socket when isolating ECR credentials. The pushed digest matched the tested image. The [deployment script](infra/deploy.sh) can reuse the immutable ECR tag `src-1c8e4d3da97342f49c88` for these inputs.

**Step 6 · Live checks passed** — Stack `shaadios-api` reached `CREATE_COMPLETE` in Sydney. [Health](https://a9wo68xts7.execute-api.ap-southeast-2.amazonaws.com/health) returned 200. The initial solve seated eight guests at penalty 1. Closing K against the fixed approved snapshot moved only Gita and Hari to N and left six seated. Both results were `OPTIMAL` with zero hard violations. Removing N’s accessible slot then gave `INFEASIBLE` with one missing accessible slot and zero missing seats. Empty-object and 524,289-byte requests returned 422 without a plan. All six application records contained only request ID, HTTP status and duration. See the [README measurements and request IDs](README.md#aws-deployment).

**Runtime and limits** — Verified the active Lambda’s image digest against private ECR, x86-64 architecture, 2,048 MB, 25-second timeout, API Gateway rate of one request per second per route with burst three and seven-day CloudWatch retention. Preflight allowed `http://127.0.0.1:5177` and withheld permission from an unlisted origin. The API is public. Use only synthetic aliases. Removed the build VM and confirmed Docker logout. Leave the demo API and image in place until judging.

**Cold-start risk** — The first health request took 15,827 ms end to end. CloudWatch recorded an initialization timeout at 10,000.33 ms and a successful invocation after [Lambda’s retry](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html). The subsequent solve and repair ran warm in the same environment. They took 3,512 ms and 2,019 ms from the test client, including 906 ms and 1 ms of search. A cold solve’s total time is unknown. Keep startup and solver measurements separate.

**Local verification** — The Sydney SAM template and builder lint, Bash syntax, dependency and runtime checks, 17-file deployment archive and 11-file builder payload passed. Simulations covered empty budget responses, budget creation and reuse, temporary stack cleanup, Docker context selection, legacy Docker and failures during handler checks and upload. `make check` passed 54 backend tests, two frontend tests, TypeScript checking and the production build.

**Step 7 · Verified at 40 and 400 guests** — [The generator](fixtures/scenarios.py) creates the [40-person heater fixture](fixtures/heater-40.json) and [seeded 400-person hall](fixtures/guests-400.json). The latter includes a known valid seating for testing that stays out of solver inputs. The [tests](backend/tests/test_scenarios.py) check the swap in both directions without naming the fourth guest. The [HTTP trial](fixtures/trial.py) checks every returned plan against the independent validator. All 56 backend tests passed.

**Measured on AWS** — At 40 guests the initial solve and heater repair were optimal. Four moved, 36 stayed and warmth fell from 17/17 to 8/17. At 400 the server returned `FEASIBLE` in 16.461 s from the client with 15.005 s of search and zero hard violations. All three request IDs, durations and safe log fields matched CloudWatch. See [timings](README.md#first-scale-checks). Only the initial 40-person request was cold. The earlier 10-second startup retry remains a risk.

**Day 2 · Hosted generation** — The [React workspace](frontend/src/App.tsx) loads [samples](frontend/src/samples.ts), sends a fresh request with the [client](frontend/src/api/client.ts) and [checks the response](frontend/src/domain.ts) before showing the [floor](frontend/src/components/Room.tsx) and [metrics](frontend/src/components/Overview.tsx). The [hosting helper](infra/hosting.py) publishes only Vite assets. SAM resolved the old origin during transformation, so the helper now passes the source template for origin changes. The deployed API allows the [Amplify origin](https://main.dd6uwc3os1fif.amplifyapp.com) only. Use Vite’s local proxy for development.

**Hosted checks** — Signed-out Chrome received 200 on health and optimization, found Asha at her assigned table and passed the 390 px layout check. The initial 40-person draft was optimal with zero violations and 17/17 warmth in 878 ms from the browser. Request `IlbHqgGUywMEPrA=` matched a 200 application log with 102 ms handler duration. All nine frontend tests, five hosting tests, TypeScript and the production build passed.

**Guest setup** — The [guest editor](frontend/src/components/Guests.tsx) supports stable IDs, add, rename, removal, cancellation, group ID, warmth and accessibility. Cancellations preserve rules. Removing a guest explicitly confirms deletion of linked rules. The [CSV reader](frontend/src/csv.ts) reports physical row numbers and rejects a complete import on any error. Import can append or replace with an explicit warning for lost references. All 26 frontend tests, type checking and the production build passed. Amplify job 2 includes these controls.

**Venue and rules** — The [venue editor](frontend/src/components/Venue.tsx) generates tables with stable IDs, validates capacity and accessible slots, and keeps zone changes independent of availability. The [rule editor](frontend/src/components/Rules.tsx) adds, edits or removes required pairs and zones and marks cancelled guests’ rules inactive. [Shared checks](frontend/src/setup.ts) reject self-pairs, missing references and conflicting constraints. The 31 frontend tests, type check and production build passed.

**Seating review** — The [room](frontend/src/components/Room.tsx) keeps every table in event order through searches and highlights a matching table. Large venues scroll within the floor. Tables above 12 seats show summary counts and a full roster on selection. The [side panel](frontend/src/components/Overview.tsx) shows accessible slots, zone rules, missed warmth, family splits and validation details. The full 32-test frontend suite and production build passed, including a feasible plan with an unmet preference.

**Day 2 · Approval and stale-response protection** — The [workspace reducer](frontend/src/workspace.ts) tracks revision, active request and approved plan ID. [The planner](frontend/src/App.tsx) cancels pending work on edits and retains the approved event and plan separately. Every approval rechecks the plan against the current request and increments the version once. Drafts, retries and errors leave the approved chart intact. Discard restores the approved inputs under a new revision. See [state tests](frontend/src/workspace.test.ts), [interaction tests](frontend/src/approval.test.tsx) and their [synthetic inputs](frontend/src/testPlans.ts).

**Day 2 verification** — `make check` passed 56 backend tests, five hosting tests, 39 frontend tests, TypeScript and Vite. Amplify job 2 published the [planner](https://main.dd6uwc3os1fif.amplifyapp.com) and the exact-origin CORS preflight passed. Signed-out Chrome on local and hosted builds approved 40 guests, found Asha by name and changed only her table’s zone. A second edit invalidated a deliberately delayed valid repair. The approved chart and 17/17 warmth stayed visible. Discard restored the warm table. A current repair moved four guests, kept 36 seated and gave 8/17 warmth after approval. Desktop and 390 px width checks passed. All three [hosted request IDs](README.md#approval-check) matched CloudWatch with only ID, HTTP status and duration. The in-app browser connection was unavailable, so verification used isolated Chrome.

**Day 3 · Repair review and fresh comparison** — [Change detection](frontend/src/changes.ts) counts returning guests by ID and separates arrivals and cancellations. [The review](frontend/src/components/RepairReview.tsx) shows table changes, the proposed roster and preferences using each plan’s zones. [Requests](frontend/src/workspace.ts) tie a separate fresh response to the active repair and revision. Only a verified repair can replace the approved chart. The fresh request includes neither assignment history nor a plan ID. Its move count is computed from the same approved seating.

**Local checks** — 46 frontend tests, TypeScript and Vite passed, including a fresh win, a tie, a loss, timeout, stale discard and a guest losing warmth without moving. Signed-out Chrome with the local solver verified four repair moves versus 26 fresh moves, both with 8/17 warmth and zero violations, and retained the approved chart until explicit approval. Desktop, 390 px and 320 px checks passed. Closing N1 after adding a spare table, cancelling one occupant and adding a new guest produced nine moves, 30 unchanged, one arrival and one cancellation. Discard restored version 2.

**Day 3 · Explain the swap and hand it to ushers** — [Heater failed](frontend/src/components/Overview.tsx) changes only the zone of an open warm table in the approved chart. [The bound](frontend/src/heater.ts) checks the old plan and full occupancy, rules out unrelated edits and counts distinct companions through active required pairs. [The review](frontend/src/components/RepairReview.tsx) compares that minimum with the measured moves. [Approval](frontend/src/workspace.ts) blocks any count below the bound. The [usher list](frontend/src/components/UsherList.tsx) replaces the planner while open. It groups approved aliases and destinations by departure table.

**Local checks** — 51 frontend tests, TypeScript and Vite passed. [Heater cases](frontend/src/heater.test.ts) include cycles, inactive pairs, spare capacity, unrelated edits and corrupted plans. Chrome confirmed a four-move minimum in the full case and three moves with no bound after cancelling a guest on the other warm table. Approved v2 yielded two departure groups on desktop and mobile. [The UI tests](frontend/src/approval.test.tsx) confirmed that an unapproved rename, a failed solve and a comparison leave the usher list intact. A zero-move approval hides it.

**Limits and next task** — Implement browser persistence, confirmed reset and CSV export of approved data. Local Day 3 features await deployment. Refresh still clears the event.

Work one milestone at a time. Update this handoff with the latest passing checks and next task at each milestone. See the [setup guide](README.md) and [solo PRD v2](ShaadiOS_Solo_Hackathon_PRD%20%281%29.md).

## What matters

**Dinner has started and a heater fails at a full Indian winter wedding.** Asha needs warmth and an accessible slot. Ravi must sit with her. The organizer needs to explain who has to move, see the comfort trade-off and tell the ushers where to take guests after approval.

Reuse the PRD’s venue editor, table grid and AWS optimizer. **Heater failed** is an optional shortcut for a manual change from warm to cold. The table stays open with unchanged capacity and accessible slots. A closure is a separate action. Use synthetic data and derive every number from the active event.

- One developer, 40 focused hours, 17–20 December 2026. Aim to submit by 20:00 IST on the 20th. Show AWS working in the video. See the [event](https://www.wemakedevs.org/aws/winter) and [rules](https://www.wemakedevs.org/aws/winter/rules).
- P0 covers one event, synthetic guests, CSV and manual edits, venue and rule setup, generate, inspect, approve, change, compare, approve or discard, reload and export.
- Defer Bedrock, accounts, DynamoDB, drag-and-drop, exact chair positions and additional events. Never use an LLM to assign seats.
- Target 400 confirmed guests in 15 seconds of solver time and under 25 seconds end to end. Report only measured outcomes. A smaller verified demo is acceptable if the limit is disclosed.

## Proposed code boundaries

| Location | Responsibility |
| --- | --- |
| `fixtures/`, `backend/tests/` | Seeded closure, full-room heater swap, cancellation, late RSVPs and impossible cases. Check counts and invariants without fixing the solver’s choice among equally valid guests. |
| `backend/models.py` | Pydantic input and output types, strict bounds, references and preflight checks. |
| `backend/validator.py` | Check assignments and recompute penalties, moved IDs and affected tables from plain data. No OR-Tools imports or reuse of solver constraints. |
| `backend/solver.py` | Python 3.12, OR-Tools CP-SAT, one model for initial solve and repair. No HTTP or AWS dependencies. |
| `backend/handler.py` | Adapt API Gateway HTTP API requests to the solver, run validation, map errors and emit safe metrics. |
| `frontend/src/` | React, TypeScript, Vite, Tailwind, one workspace with a stable table grid, state reducer, API client and CSV helpers. One pure comparison function feeds the review, explanation and approved usher list. |
| `infra/` | Lambda Dockerfile, AWS SAM template and deployment notes. Use ECR, Lambda, HTTP API, CloudWatch and Amplify Hosting. |

## API contract

The local server and Lambda share a handler. Use stable string IDs throughout. The deployed gateway settings and CloudWatch records were verified in Step 6. See the [hosted approval check](README.md#approval-check) for browser timings.

- `GET /health` returns a minimal 200. `POST /optimize` takes `input_revision`, `guests`, `tables`, `rules` and optional `previous_assignments` and `prior_plan_id`. Send the updated table zones with the existing repair request. Use the fields in PRD §06. Cap the decoded body at 512 KiB, confirmed guests at 400, tables at 50 and pair rules at 1,000.
- A valid solve returns HTTP 200 with `status`, echoed `input_revision`, `solver_ms`, handler `duration_ms` and a `request_id` matching the CloudWatch log. Measure end-to-end time in the browser.
- A verified result also includes a new `plan_id`, `prior_plan_id` (null if omitted), `assignments` keyed by guest ID, `validation.hard_violations` of zero, `metrics` and `moved_guests` with guest, old table and new table IDs. Keep plan version separate from input revision.
- Only [`FEASIBLE` or `OPTIMAL`](https://developers.google.com/optimization/cp/cp_solver) plus **zero independently checked hard violations** may yield a draft. Claim optimality only for `OPTIMAL`. Proven impossibility gives `INFEASIBLE`. A time limit without a solution or proof gives `UNKNOWN`. Both return 200 without a plan.
- Use 422 for malformed data, unknown rule references, self-pairs and contradictory hard rules. Insufficient total seats or accessible slots prove infeasibility for otherwise valid input. The browser should advise waiting before retrying a gateway 429. `MODEL_INVALID`, a failed independent check or an unexpected exception gives a sanitized 500. Preserve the approved snapshot on every failure.

## Solver invariants

1. Assign each confirmed guest exactly once to an open table. Exclude cancelled guests and mark rules involving them inactive. Reject rules pointing to missing guests. Enforce capacity, accessible slots within capacity, required together/separate pairs and allowed zones. A warmth preference can be missed. An allowed-zone restriction is mandatory.
2. For the first version, use `P = 2 × missed_warm + sum(tables_used_by_group − 1)`. Count only nonempty families of confirmed guests with a group ID. Blank IDs are unrelated. A valid bound is `Pmax = 2 × number_preferring_warm + sum(group_size − 1)`, since each member can use at most one table.
3. Fresh solves minimize `P`. Repairs minimize `(Pmax + 1) × M + P`. Count a move only when an ID in the approved assignments is still confirmed and its table changed. A closed old table forces a move. Exclude arrivals and cancellations. Hint surviving legal assignments without locking them.
4. Compare against a separate fresh solve of the same updated event without prior assignments or hints. The browser computes both move counts against the same approved snapshot, since a fresh solve has no history. Keep time limits and settings equal. Show a comparison only for two verified results, including ties and losses. Never substitute zero for a missing result.

## Explaining a repair

**For every validated repair**, compare the approved and proposed assignments by guest ID. Count guests staying and moving only among those seated in both plans. List arrivals and cancellations separately. Show old and new tables, hard violations, warmth preferences met out of those requested, family splits and elapsed time. Use each plan’s own zones when computing comfort. An unchanged guest can lose warmth.

**For a full hall with one failed heater**, explain a lower bound using the approved snapshot. This needs no additional solver call.

1. Check that the approved plan is valid, all open tables are full and the only input change is one open table going from warm to cold. The guest list, rules, other zones, availability, capacities and accessible slots must be identical.
2. At that table, count distinct guests whose hard zone rules now exclude it. Include seated companions linked by active required together rules, following chains and counting each person once. Call that number `F`. Exclude soft warmth preferences and family grouping from this calculation.
3. At least `F` must leave. Every vacated place must be filled by someone from another table because the whole venue remains full. At least `2 × F` guests therefore change tables. Hide this explanation when the checks fail or `F = 0`.
4. Display the lower bound beside the actual move count. Equality proves the move count alone. Keep the returned CP-SAT status and reserve claims about overall optimality for `OPTIMAL`. A larger count does not prove any individual move was avoidable. If the result falls below the bound, block approval and investigate the discrepancy.

**Acceptance examples**

- In the [full-room case](implementation.md#the-heater-failure), Asha and Ravi must move and two guests must make room. Expect 4 moved and 36 unchanged. The 17 guests who prefer warmth can all have it initially. At most 8 can have it after the swap. Keep hard requirements separate from these counts.
- Cancel one occupant other than Noor at the receiving table in the same edit and 3 moves suffice. Suppress the full-room explanation then.
- A change affecting only preferences should allow zero moves. Recompute warmth even for guests who stay put.

## Browser state and handoff

- Maintain editable inputs, a monotonic `input_revision`, an immutable approved copy of inputs **and** plan, and a temporary draft. Each edit invalidates the draft. Ignore late responses if the revision, active request or approved base changed.
- Approval rechecks the current revision, base and validation, then replaces the snapshot and increments its version. Discarding a change restores the approved inputs with a new revision. Until first approval, discard only the draft.
- The usher view reads only the latest approved plan’s `moved_guests`. Group by old table, show the approved version, alias and new table, and omit rule reasons, accessibility needs and scores. Hide it when there are no moves. Drafts, failed requests and fresh comparisons cannot overwrite this list.
- Persist inputs and the approved snapshot locally. Drop pending requests and drafts on reload. Reset clears the event. Export only approved data, including the approved names, with `guest_id,display_name,table_id,plan_version`. Omit conflict notes.
- Use synthetic aliases only. Never log payloads or names. Keep credentials out of the browser, repo, recordings and handoffs.

**Time limit** — Allow one hour on Day 3 for the explanation and usher view. If P0 is at risk, use the existing zone selector, approved move rows and a spoken explanation in the demo. Preserve independent validation, repair and all [release checks](implementation.md#release-checks).

Put actual setup commands, deployed URLs, measurements, limitations, dependency credits and AI disclosure in the README as they become available.
