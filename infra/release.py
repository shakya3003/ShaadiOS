"""Verify the existing ShaadiOS web and API deployment, optionally publishing a new web build."""

import argparse
import time
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from . import hosting, smoke


def check_gateway(base, origin):
    api_id = urlparse(base).hostname.split(".")[0]
    current = hosting.aws("apigatewayv2", "get-stage", "--api-id", api_id, "--stage-name", "$default")
    settings = current["DefaultRouteSettings"]
    smoke.check(settings.get("ThrottlingRateLimit") == 1 and settings.get("ThrottlingBurstLimit") == 3,
                "Unexpected default throttle")
    for caller in (origin, "https://example.invalid"):
        request = Request(base + "/optimize", method="OPTIONS", headers={
            "Origin": caller, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        })
        with urlopen(request, timeout=15) as response:
            allowed = response.headers.get("Access-Control-Allow-Origin")
            if caller == origin:
                smoke.check(allowed == caller and "POST" in response.headers.get("Access-Control-Allow-Methods", "")
                            and "content-type" in response.headers.get("Access-Control-Allow-Headers", "").lower(),
                            "The planner cannot call the solver")
            else:
                smoke.check(allowed is None, "Unexpected CORS permission")
    print("Verified default throttle and exact browser origin", flush=True)


def check_site(origin):
    dist = hosting.ROOT / "frontend" / "dist"
    for attempt in range(10):
        with urlopen(origin + "/", timeout=20) as response:
            if response.read() == (dist / "index.html").read_bytes():
                break
        if attempt < 9:
            time.sleep(5)
    else:
        raise SystemExit("The hosted index still differs from the production build")
    for asset in (dist / "assets").glob("index-*"):
        with urlopen(origin + "/assets/" + asset.name, timeout=30) as response:
            smoke.check(response.read() == asset.read_bytes(), "Hosted asset differs from the build")
    print("Verified public index, JavaScript and CSS against the local production build", flush=True)


def exercise_api(base, origin):
    stack = hosting.aws("cloudformation", "describe-stacks", "--stack-name", hosting.STACK)["Stacks"][0]
    group = next(row["OutputValue"] for row in stack["Outputs"] if row["OutputKey"] == "LogGroup")
    start = int(time.time() * 1000) - 60000

    def call(route, event):
        if event is not None:
            time.sleep(1.2)
        return smoke.http_request(base, route, event, origin)

    expected = smoke.exercise(call)
    code, size = call("POST /optimize", {"padding": "x" * (512 * 1024)})
    smoke.check(code == 422 and size.get("error") == "The request body exceeds 512 KiB."
                and "plan_id" not in size and "assignments" not in size, "Unexpected size-limit response")
    expected[size["request_id"]] = (code, None)
    print("size limit", code, size["request_id"], flush=True)
    smoke.verify_logs(hosting.REGION, group, start, expected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--publish", action="store_true", help="Upload the web build to the existing branch first")
    args = parser.parse_args()
    base, params = hosting.api()
    branch, origin = hosting.hosting(existing=True)
    smoke.check(params.get("WebOrigin") == origin, "Existing web and API origins differ")
    check_gateway(base, origin)
    if args.publish:
        bundle = hosting.build(base)
        print("Publishing", len(bundle), "bytes to", origin, flush=True)
        hosting.publish(branch, bundle)
        check_site(origin)
    exercise_api(base, origin)


if __name__ == "__main__":
    main()
