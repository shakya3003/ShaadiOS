# ShaadiOS

ShaadiOS helps an organizer seat guests at a winter wedding and review who needs to move when plans change.

[Open the synthetic wedding planner](https://main.dd6uwc3os1fif.amplifyapp.com) · [API health](https://a9wo68xts7.execute-api.ap-southeast-2.amazonaws.com/health). Choose a sample, generate a seating plan and select a table to see its occupants. The solver runs in Sydney. Use synthetic aliases only.

**In one full-room test the repair moved 4 people and a fresh solve moved 27.** Both met the same hard requirements and 8 of 17 warmth preferences. The organizer sees exactly who would move, what changed and why four moves were unavoidable in that case.

[Short write-up](SUBMISSION.md) · [Try the heater failure](#try-an-approval) · [Set your own guest count](#custom-seating) · [Run locally](#run-locally) · [Recorded results](#recorded-results)

![Recorded comparison of four moves in the repair and 27 in the fresh plan](docs/heater-repair.png)

## Custom seating

Open **Seating plan → Custom setup**. Choose **New guest list**, set 23 guests and eight seats per table, and the planner suggests three tables with one spare seat. **Fit exactly** changes the last table to seven. Set any individual size directly, for example 6, 8 and 10 for 24 guests. Capacity is a maximum. The planner accepts 1–400 confirmed guests and up to 50 tables. Select **Create setup** and **Generate plan** to seat them. Give the numbered placeholders synthetic aliases under **Guests**. A new list replaces saved work after confirmation.

**Current list** keeps names and rules. Increasing the count adds numbered guests. To reduce it, select the RSVPs to cancel. Their rules pause. Change one capacity on the chart with **Edit table**, or adjust several in setup. Closed tables stay closed and accessible slots must fit. Use **Venue** to remove tables. The chart and export keep the approved version until you preview and approve a repair.

## Try an approval

1. Choose **Winter reception**, generate a seating plan and select **Approve plan**.
2. Find Asha, select her table and choose **Heater failed**. The table stays open. Only its zone changes from warm to cold. You can also change a table’s zone in **Venue**.
3. Choose **Preview repair**. Inspect the moves, warmth changes and proposed seating. If all open tables were full and the heater was the only change, the planner can show a lower bound based on required zones and companions.
4. Choose **Compare fresh plan** to run a second solve from scratch. Both move counts are relative to the same approved version. The chart still shows that approval. **Discard changes** restores it, while **Approve repair** makes the repair version 2.
5. Open **Usher list** to see approved moves by departure table. This list appears only when the latest approval moved someone. **Export v2 CSV** downloads the approved guest IDs, aliases, tables and version.

### Describe required rules

In **Winter reception**, open **Rules → Describe rules**. Try either example or enter one short sentence per rule. These pairs of English and Hinglish instructions give the same results.

| English | Hinglish | Required rule |
| --- | --- | --- |
| Keep Meera and Ishan together. | Meera aur Ishan ko saath bithao. | Share a table |
| Don’t seat Zara and Noor together. | Zara aur Noor ko alag bithao. | Use different tables |
| Rohan needs a warm table. | Rohan ko warm table chahiye. | Warm tables only |

Select **Preview rules** and check the names, guest IDs and meaning. **Add 3 rules** saves the new rules together. **Back to edit** keeps your wording and **Cancel** leaves the event untouched. On **Seating plan**, choose **Generate plan** or **Preview repair** separately. The original approved chart stays in place until you approve another plan.

The published planner [matches common phrases in the browser](frontend/src/instructions.ts). Use up to eight instructions and 500 characters in total. Use a guest ID such as `#meera` for a shared name. A required zone can be warm, neutral or cold. Use **Guests** for a warmth preference and **Add rule** for manual entry. If any instruction is unclear or conflicts with an existing rule, correct it before saving. Repeated and existing rules are marked and skipped. Only confirmed rules enter the event. The app does not store the instructions or send them to the solver.

### More scenarios

- **Late RSVPs** starts with 392 guests. Generate and approve the unchanged sample, select **Add 8 late RSVPs** and preview a repair. The shortcut restores the eight guests and their two dependent rules. Compare to a fresh solve. After approving, close T02 to demonstrate a shortage of ten seats. The prior approval remains exportable.
- **Hall with spare seats** has 40 guests and five tables. Close an occupied neutral table after approving to see a feasible redistribution. **Family gathering** has 100 guests with a mix of families, accessible seats and required pairs.

### Saves and exports

The event and the last approved plan are stored in this browser on this origin. Use one tab and synthetic aliases. Refresh keeps saved edits and approvals and drops drafts and pending solves. A warning appears when storage fails. **Reset event** asks before clearing the saved copy and returning to the original sample. Switching samples replaces the previous event.

The CSV contains only `guest_id,display_name,table_id,plan_version`. It uses approved names even during edits. The exporter quotes text, doubles embedded quotes and prefixes formula-like values with an apostrophe. Spreadsheet behavior varies, especially after saving a file again. Import these fields as text when using a spreadsheet. See [OWASP’s CSV guidance](https://owasp.org/www-community/attacks/CSV_Injection).

## Run locally

Use Python 3.12, Node 24, npm and Make. From the project root on a fresh checkout, run

```sh
make setup
make dev
```

Open [the planner](http://127.0.0.1:5177/), generate a plan for Winter reception and search for Asha. Vite proxies `/api` to the [loopback API](http://127.0.0.1:8000/health). Stop both servers with Ctrl+C. Local development needs no AWS credentials.

If npm cannot write to your shared cache, run `npm_config_cache="$PWD/.cache/npm" make setup` from the project root. This uses a cache inside the ignored project directory.

If frontend dependencies are already installed, use `make setup-python` to finish the Python setup. It installs the pinned packages in `.venv`, checks dependencies, parses the sample with Pydantic and solves a one-variable CP-SAT test.

| Command | Purpose |
| --- | --- |
| `make dev` | Start Python on port 8000 and Vite on 5177. |
| `make test` | Run standard-library Python tests and Vitest component tests. |
| `make build` | Type-check the frontend and build `frontend/dist/`. |
| `make check` | Run tests and build. Run `make setup-python` separately to verify native solver dependencies. |
| `make cloudshell` | Create `shaadios-aws.zip` from an explicit list of runtime, deployment and synthetic fixture files. Requires `zip`. No AWS calls. |

### Optional Bedrock suggestions

The public planner and ordinary `make dev` use the browser parser. The [optional adapter](backend/bedrock_rules.py) runs only on the loopback development server. On 19 December 2026, Sydney listed Nova Lite, Micro and Pro but the account returned `NOT_AUTHORIZED` for all three. The successful model response was simulated in tests. No live inference was performed.

To try this on an authorized account, use a local AWS profile with permission to check [model availability](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_GetFoundationModelAvailability.html), [invocation logging](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_GetModelInvocationLoggingConfiguration.html) and [invoke Nova Lite](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) in Sydney. After `make setup`, run

```sh
.venv/bin/python -m pip install -r backend/requirements-bedrock.txt
VITE_BEDROCK_RULES=true make dev
```

Open the [local planner](http://127.0.0.1:5177/) and select **Try Amazon Bedrock** in **Describe rules** before previewing. For example, try “Have Meera share a table with Ishan.” Matched guests become numbered placeholders. The server accepts only a limited vocabulary and checks access and text logging before sending phrases to `amazon.nova-lite-v1:0`. Use synthetic data only. Model output can classify each phrase as a pair rule or a zone. Guest IDs are resolved in the browser and only CP-SAT assigns tables. If verification fails, check the wording and retry locally.

The adapter allows one request at a time, 20 attempts per server process and 128 output tokens per call. The [Sydney price list](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/ap-southeast-2/index.json) showed $0.000063 per 1,000 input tokens and $0.000252 per 1,000 output tokens for Nova Lite on 18 December. Credit eligibility could not be confirmed. Restarting the process resets the attempt count.

## Guest import

Under **Guests**, use **Import CSV** to append guests or replace the list. Check the preview before applying it. Download a sample from the dialog or start with the following UTF-8 CSV.

```csv
guest_id,display_name,group_id,status,requires_accessible,prefers_warm
001,"Guest, One",F1,confirmed,true,false
002,Guest Two,F1,cancelled,false,true
```

Only `guest_id` (also accepted as `id`) and `display_name` are required. Omit the status column to confirm everyone. Otherwise use `confirmed` or `cancelled`. Blank flags default to false. Invalid rows block the entire import. Guest IDs stay stable during edits. Cancelling a guest deactivates their rules and keeps them available for reinstatement.

## Architecture

```mermaid
flowchart LR
    H[Amplify Hosting] -->|React app| B[Browser]
    B <-->|HTTPS JSON| A[API Gateway HTTP API]
    A <--> L["Lambda · CP-SAT and validator"]
    E[Private ECR image] --> L
    L -->|Request ID, status, timing| C[CloudWatch]
    B <-->|Inputs and approved plan| S[localStorage]
```

The browser keeps each draft separate from the approved chart. The Python [solver](backend/solver.py) gives one additional move a higher cost than the entire range of soft penalties. Among equally stable solutions, it favors warmth and fewer family splits. The [independent validator](backend/validator.py) checks capacity, accessibility, zones, required pairs and attendance, and recomputes moves and preference costs. A feasible result can still have room for improvement.

## Limits

This public demo has a single event per browser origin, synthetic data, no sign-in and no cross-device sync. Assignments are to tables. Capacity can exceed attendance. Use the roster for tables larger than 12. The English and Hinglish parser recognizes a limited set of phrases. Solve times vary with rules, network conditions and cold starts. The [paired trials](#paired-trials) include a 38.062-second round trip.

## Project layout

| Location | Contents |
| --- | --- |
| [frontend/src](frontend/src/) | React, TypeScript and Tailwind planner, API client and component tests. |
| [backend](backend/) | Lambda handler, local server, typed requests and results, independent validation and CP-SAT generation and repair. |
| [backend/tests](backend/tests/) | Route, log privacy, coverage, cancellation and closure checks. |
| [fixtures/eight-guests.json](fixtures/eight-guests.json) | Shared sample request and its previous table assignments. Keep this data synthetic. |
| [infra](infra/README.md) | Lambda Dockerfile, SAM template, budget setup, deployment script and live API checks. |
| [context.md](context.md) · [implementation.md](implementation.md) · [PRD](ShaadiOS_Solo_Hackathon_PRD%20%281%29.md) | Handoff, schedule and product requirements. |

## API boundary

`GET /health` returns the service status and request ID. To exercise the solver while `make dev` is running, send the [sample request](fixtures/eight-guests.json) from the repository root in a second terminal.

```sh
curl --silent --show-error --header 'Content-Type: application/json' --data-binary @fixtures/eight-guests.json http://127.0.0.1:8000/optimize
```

The sample includes a valid approved plan, so all eight guests can stay put. Omit `previous_assignments` and `prior_plan_id` for a fresh solve. For a repair, keep both fields, update the inputs and increment `input_revision`.

Every HTTP 200 optimization response includes `status`, `input_revision`, `solver_ms`, handler `duration_ms` and `request_id`. The handler logs only the request ID, HTTP status and duration.

| Outcome | What the caller receives |
| --- | --- |
| 200 `OPTIMAL` or `FEASIBLE` | A new `plan_id`, `prior_plan_id` (null if omitted), `assignments`, `validation.hard_violations` of zero, `metrics` and `moved_guests`. Only `OPTIMAL` proves the best score. |
| 200 `INFEASIBLE` | A message and no plan. A capacity shortage also reports missing seats and accessible slots in `shortages` and skips the search. |
| 200 `UNKNOWN` | No plan or proof before the deadline. Keep the approved seating and retry. |
| 422 | An error and a zero-based field path such as `tables.0.capacity`. Limits are 512 KiB decoded, 400 confirmed guests, 50 tables and 1,000 pair rules. |
| 500 | A generic error with no plan or internal diagnostics if verification fails or an unexpected error occurs. |

The search has a 15-second limit. The handler shortens it when needed to reserve one second of [remaining Lambda time](https://docs.aws.amazon.com/lambda/latest/dg/python-context.html) for verification and response handling. If [API Gateway throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) returns 429, wait before retrying.

The browser defaults to the local proxy. The Sydney API allows the hosted Amplify origin. For a separate API that permits your local origin, put its public base URL in `frontend/.env.local` using [the example](frontend/.env.example), then run `cd frontend && npm run dev:web`. Never put secrets in browser configuration.

## Solve the sample locally

Run this from the repository root after Python setup. [`solve_initial`](backend/solver.py) ignores previous seating. [`solve`](backend/solver.py) uses `previous_assignments` when present to minimize moves first, then the preference penalty. Each call has one worker and a 15-second search limit.

```sh
.venv/bin/python - <<'PY'
from pathlib import Path
from backend.models import parse_request
from backend.solver import solve, solve_initial

event = parse_request(Path("fixtures/eight-guests.json").read_bytes())
initial = solve_initial(event)

# Repair the fixture's fixed approved snapshot after closing K.
table_k = next(table for table in event["tables"] if table["id"] == "K")
table_k["available"] = False
repair = solve(event)
for label, result in [("Initial", initial), ("Repair", repair)]:
    print(label, result["status"], result["solver_ms"], "ms")
    if "metrics" in result:
        print(result["metrics"])
PY
```

The [eight-guest tests](backend/tests/test_solver.py) verified an optimal initial penalty of 1. Both warmth preferences were met and one family split across two tables. A fresh solve has no baseline for counting moves or unchanged guests.

The repair uses the fixture’s approved seating. Only Gita and Hari move from K to N. Six guests stay put, one warmth preference goes unmet and no family splits. The result lists each move in `moved_guests` with the guest ID and old and new table IDs. Arrivals and cancellations do not count as moves.

## Check a proposed plan

[`score_plan(event, assignments)`](backend/validator.py) checks the hard rules and returns preference metrics and guest moves for a supplied assignment. The solver checks every solution against this independent score. See [the current handoff](context.md) for the next milestone.

## AWS deployment

The public API base URL is `https://a9wo68xts7.execute-api.ap-southeast-2.amazonaws.com`. **Use synthetic data only.** To try the [eight-guest request](fixtures/eight-guests.json) from the repository root, run

```sh
curl --fail-with-body -sS -H 'Content-Type: application/json' \
  --data-binary @fixtures/eight-guests.json \
  https://a9wo68xts7.execute-api.ap-southeast-2.amazonaws.com/optimize
```

The fixture includes a previous plan with K open. The [smoke test](infra/smoke.py) removes that history for the initial solve, then closes K against the fixture’s fixed approved plan. On 18 December 2026, the deployed API returned the following results in a single run. Both plans passed independent validation with zero hard violations.

| Request | Result | Solver | Handler | Client total | Request ID |
| --- | --- | ---: | ---: | ---: | --- |
| First `GET /health` | 200, healthy | — | 0 ms | 15,827 ms | `Ik5UDh5MSwMEPRQ=` |
| Initial solve | 200, `OPTIMAL`, penalty 1 | 906 ms | 1,395 ms | 3,512 ms | `Ik5WthdOywMEPKw=` |
| Close K | 200, `OPTIMAL`, G and H moved to N, six stayed | 1 ms | 5 ms | 2,019 ms | `Ik5XPiSfSwMEPGw=` |
| Remove N’s accessible slot with K closed | 200, `INFEASIBLE`, one accessible slot short, no plan | 0 ms | 0 ms | 2,171 ms | `Ik5Xlju4ywMEPrA=` |
| Submit `{}` | 422, no plan | — | 0 ms | 2,036 ms | `Ik5X5h4DSwMEPrw=` |

Times are rounded to milliseconds. Client totals include the HTTPS round trip from the Python test client. CloudWatch matched all five requests. A separate 524,289-byte request returned 422 with no plan. The application logs contained only request ID, HTTP status and duration.

**Cold start** · The first health check took 15.827 seconds. CloudWatch recorded a 10,000.33 ms initialization timeout. [Lambda retried initialization](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html) and the request succeeded. All five requests shared a log stream, so the solve and repair used a warm environment. A cold optimization could leave less time before the gateway deadline. See the [first scale checks](#first-scale-checks) for separate larger trials.

The [deployment guide](infra/README.md) covers local Docker and CloudShell. API Gateway invokes a 2,048 MB x86-64 Lambda with a 25-second timeout using the tested image digest from private ECR. API Gateway allows one request per second per route with a burst of three. The allowed browser origin is [the Amplify site](https://main.dd6uwc3os1fif.amplifyapp.com). Direct callers can still reach the API. The regional quota precluded reserving two executions. CloudWatch retains logs for seven days.

The budget target is **under $15** for the demo. As an illustration, 1,000 calls billed at 2 GB for 15 seconds each consume 30,000 GB-seconds, about $0.50 at [AWS’s example Lambda compute rate](https://aws.amazon.com/lambda/pricing/). Actual charges depend on region, billed duration, traffic, API requests, storage, logs and hosting. Check [credit eligibility](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) and monitor usage while the public endpoint is online.

The first signed-out [Amplify](https://main.dd6uwc3os1fif.amplifyapp.com) run generated a 40-guest optimal draft in 878 ms from Chrome, with 70 ms of search, 17/17 warmth and zero hard violations. [Publish a frontend build](infra/README.md#publish-the-planner).

## Approval check

Signed-out Chrome tested Amplify job 2 on 18 December with the 40-guest fixture. All three requests matched the application logs in CloudWatch. Browser totals below are single measurements.

| Request | Observed outcome | Handler | Browser | Request ID |
| --- | --- | ---: | ---: | --- |
| Generate and approve | Version 1, zero hard violations, 17/17 warmth | 119 ms | 802 ms | `IliL1gxrywMEJQw=` |
| Repair deliberately held until another edit | The app kept version 1 and offered no approval for the late result | 13 ms | Deliberately delayed | `IliMDilZSwMEJmg=` |
| Repair again after discard and a new zone change | Version 2 on approval, 4 moved, 36 stayed, zero hard violations, 8/17 warmth | 10 ms | 446 ms | `IliMMiGEywMEJ4w=` |

[Interaction tests](frontend/src/approval.test.tsx) also deliver a stale result through a simulated transport that ignores cancellation. [Reducer tests](frontend/src/workspace.test.ts) verify stale revisions, mismatched plan IDs, incorrect metrics, duplicate approval, failed requests and retries.

## First scale checks

Run `.venv/bin/python -m fixtures.scenarios` to reproduce the 40-, 100- and 400-guest fixtures. With a running local server, use `.venv/bin/python -m fixtures.trial http://127.0.0.1:8000`. Substituting the Sydney API URL sends three billable requests. The [trial](fixtures/trial.py) recomputes assignments' hard violations, preferences, family splits and moves independently.

On 18 December the [40-person case](fixtures/heater-40.json) filled all four tables. Changing only Asha’s warm table to cold moved Asha and Ravi to the other warm table. Noor and one other guest made room. **Four moved, 36 stayed, zero hard violations.** Warmth preferences met fell from 17/17 to 8/17. The repair took 896 ms from the Python client.

| AWS run | Status | Search | Handler | Client total | Penalty | Request ID |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 40 initial, cold | OPTIMAL | 792 ms | 1,290 ms | 5,206 ms | 0 | `IlV_WgVBywMEK-A=` |
| 40 heater, warm | OPTIMAL | 7 ms | 13 ms | 896 ms | 18 | `IlWAVgd5SwMEK-A=` |
| 400 initial, warm | FEASIBLE | 15,005 ms | 15,145 ms | 16,461 ms | 10 | `IlWAug0sSwMEJJQ=` |

CloudWatch matched all three requests in the same environment and reported 2,579.41 ms of initialization on the first. All plans passed independent checks. The [400-person case](fixtures/guests-400.json) uses seed 20261218, 40 tables of ten, 20 accessible guests, 14 families and 53 hard rules. It met 70 of 74 warmth preferences with two family splits. The solver used its 15-second search budget without proving optimality. Locally this case produced a feasible result in 15,043 ms including model construction and verification. These are individual observations.

## Paired trials

On 18 December each environment ran four initial solves and three repair/fresh pairs for each of six changes. This produced **34 verified seatings and six expected shortages per environment**. Every seating passed independent validation. Each pair used the same approved chart, updated inputs, one worker, default solver seed 1 and a 15-second search limit. The requests ran separately, alternating order. The fresh request omitted all seating history. Both move counts were recalculated against the same approved assignments. Counts exclude arrivals and cancellations.

The table shows **Sydney** results. Move counts repeated across the three attempts for each case. Times are client totals in milliseconds, in attempt order. [All 80 measurements](fixtures/results/paired-2026-12-18.csv) include request IDs, statuses, startup classification, search, handler and total time, preference scores and whether the call met the latency target.

| Change | Repair moves | Fresh moves | Repair times (ms) | Fresh times (ms) |
| --- | ---: | ---: | --- | --- |
| Heater failure, 40 guests | 4 | 27 | 1047, 1108, 947 | 980, 1017, 911 |
| Same heater, one cancellation | 3 | 25 | 1164, 1242, 1132 | 1011, 3193, 978 |
| Close an occupied table, 40 guests in a five-table hall | 7 | 17 | 1200, 1245, 1049 | 1037, 995, 1095 |
| Cancel one of 100 guests | 0 | 47 | 1112, 1058, 1011 | 1129, 1079, 1028 |
| Eight late RSVPs, 392 → 400 | 0 | 332 | 3060, **38062**, 3072 | 16531, 16453, 16555 |
| Close a table with 400 guests | Infeasible | Infeasible | 1165, 1358, 1403 | 1212, 1319, 1428 |

**Scale limit.** All three AWS arrival repairs kept the 392 returning guests at their tables. Two finished under the 25-second target. The slowest took 38.062 seconds including a 1.744-second warm handler and 1.606 seconds of search. The extra time was outside the handler. Its cause is unconfirmed. A browser request of that length would exceed the app’s 32-second timeout. Each fresh run finished under 17 seconds with a feasible plan. Both methods met 70/74 warmth preferences, split families twice and incurred a penalty of 10. Local fresh solves met one more preference than the repairs and moved 334 guests. Assignments can vary across runs and platforms.

CloudWatch matched all 40 AWS requests. Only the first heater request showed initialization (881.24 ms). The six impossible runs each reported ten missing seats and returned no plan. The three paired trials are repeat observations on one baseline per case. They do not establish a general performance guarantee.

### Reproduce the trials

With the local server running, use the following command from the project root. Pick a new output filename for each run.

```sh
.venv/bin/python -m fixtures.benchmark http://127.0.0.1:8000 --output local-results.jsonl
```

Substituting the Sydney API base URL makes 40 billable requests. Use `--trials 1` for a shorter run. With an authenticated AWS CLI and an AWS result file, run `AWS_REGION=ap-southeast-2 .venv/bin/python -m infra.verify_logs sydney-results.jsonl --output starts.json` while the logs are retained. The [runner](fixtures/benchmark.py) uses synthetic inputs only. The [log check](infra/verify_logs.py) matches the request IDs to the application records and Lambda reports.

## Hosted release check

On 18 December [Amplify](https://main.dd6uwc3os1fif.amplifyapp.com) job 3 served the tested production assets. Signed-out Chrome checked guest and CSV errors, capacity limits, contradictory rules, the heater swap, a cancellation, a closure with spare seats, approval and discard, restoring edits on refresh, reset and both 40- and 400-row exports. Automated tests also simulate stale replies and timeouts.

| Browser action | Result | Round trip | API request |
| --- | --- | ---: | --- |
| Approve the winter reception | 17/17 warmth requests met | 627 ms | `Il3ABhfxywMEPOw=` |
| Repair after a heater fails | 4 move, 36 stay, minimum reached | 307 ms | `Il3AljBESwMEPEw=` |
| Fresh solve of that edit | 27 move, same 8/17 warmth as repair | 594 ms | `Il3A4i8RywMEPZQ=` |
| Seat the first 392 guests | Feasible, approved as version 1 | 15.78 s | `Il3B-hvsSwMEPOw=` |
| Add eight guests and repair | Optimal, zero moves, 70/74 warmth | 2.38 s | `Il3EshoFywMEP9g=` |
| Fresh solve of that edit | Feasible, 332 moves, 70/74 warmth | 15.51 s | `Il3FNjfeSwMEPZQ=` |
| Close T02 after approval | Ten seats missing, version 2 still exportable | — | `Il3HwjTbywMEPkQ=` |

These are single browser observations. The [paired trials](#paired-trials) include a slow 38.062-second request. The [release checks](infra/release.py) separately verified the gateway throttle, CORS, six HTTP responses including oversized input and the corresponding CloudWatch records.

### Hosted rule review

On 19 December, Amplify job 4 served the verified [browser build](https://main.dd6uwc3os1fif.amplifyapp.com). Signed-out Chrome previewed English and Hinglish, rejected a conflict, then added three rules in one edit and skipped two duplicates. The initial plan seated 40 guests and satisfied all three new rules. After approval and reload, a new pair rule required two moves. Discard restored version 1. Both solves were optimal with zero hard violations.

CloudWatch matched the initial request `Inuk7iwkSwMEJcA=` (85 ms) and the repair `InulEhxzSwMEK-A=` (11 ms). These are warm Lambda handler durations. The browser sent no model requests. A separate preview of eight rules on the 400-guest sample worked at 320 px and cancelled without contacting the solver.

### Hosted seating checks

On 20 December, Amplify job 5 served the verified [custom seating](#custom-seating) build. Signed-out Chrome ran nine requests from one guest to 400 guests at 50 tables. All returned optimal plans with zero hard violations. Changing 8, 8, 7 to 6, 8, 9 moved two of 23 guests. Adding two guests and two seats to a separate 24-person plan moved nobody. Cancelling one RSVP also moved nobody. All nine IDs matched the expected CloudWatch fields. The 400-person custom run took 1,872 ms in the warm handler. This synthetic list had no special rules.

## Recorded results

On 20 December, signed-out Chrome used Amplify job 5 and the Sydney solver. The six requests below matched CloudWatch reports from warm Lambda executions. Browser measurements run from the scripted click through response parsing. Reproducing a case may yield different valid assignments or timings.

| Case | Observed result | Browser | Handler | Request ID |
| --- | --- | ---: | ---: | --- |
| Winter reception | 40 seated, 17/17 warmth | 1.02 s | 11 ms | `IrEKMhhySwMEMIA=` |
| Heater failure | 4 move, 36 stay, 8/17 warmth | 508 ms | 10 ms | `IrEMfiTwSwMEM2A=` |
| Fresh solve of same edit | 27 move, 8/17 warmth | 278 ms | 8 ms | `IrEM6iodSwMEMcQ=` |
| Late RSVPs baseline | 392 seated, feasible | 15.83 s | 15,122 ms | `IrEO_i1kSwMEMPw=` |
| Eight arrivals | 400 seated, zero moves | 2.36 s | 1,785 ms | `IrESbjsYywMEMjA=` |
| Close T02 | 10 seats short, v2 still exported | 484 ms | 1 ms | `IrEUki-WywMEMIA=` |

A clean checkout passed 70 backend, 8 infrastructure and 192 frontend tests with `make check`. Rebuilding with the production API URL reproduced all ten published assets.

## Credits

OpenAI Codex assisted with implementation, tests, documentation, deployment and recording preparation. The demo uses synthetic guest data. The 2:26 recording combines a Playwright capture of the live planner with close-ups of the recorded screens. It uses [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) synthetic narration, Pillow for graphics and FFmpeg for editing. Solver waits are compressed and measurements are reported separately. The public application uses a browser parser for suggestions and CP-SAT for all seating decisions.

- React, Vite, Tailwind CSS, Vitest and Pydantic use MIT licenses. TypeScript and [Google OR-Tools CP-SAT](https://developers.google.com/optimization/cp/cp_solver) use Apache 2.0.
- Lucide icons use ISC with MIT-licensed Feather portions. DM Sans and Fraunces are bundled through Fontsource under the SIL Open Font License 1.1.
- Infrastructure uses AWS SAM. The optional local Bedrock adapter uses Boto3. See the [frontend lockfile](frontend/package-lock.json), [solver dependencies](backend/requirements.txt) and [optional dependencies](backend/requirements-bedrock.txt) for package versions.
