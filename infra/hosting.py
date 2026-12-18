"""Publish the Vite build to a manual Amplify branch and set its exact CORS origin."""

import argparse
import io
import json
import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import URLError
from urllib.parse import urlparse
from urllib.request import Request, urlopen
import zipfile

NAME = "shaadios-web"
BRANCH = "main"
STACK = "shaadios-api"
REGION = os.environ.get("AWS_REGION", "ap-southeast-2")
ROOT = Path(__file__).resolve().parents[1]


def aws(*args):
    data = subprocess.check_output([
        "aws", *args, "--region", REGION, "--output", "json", "--no-cli-pager",
    ])
    return json.loads(data.strip() or b"{}")


def api():
    stack = aws("cloudformation", "describe-stacks", "--stack-name", STACK)["Stacks"][0]
    if {"Key": "Project", "Value": "ShaadiOS"} not in stack.get("Tags", []):
        raise SystemExit("Refusing to change an unrelated stack.")
    params = {r["ParameterKey"]: r["ParameterValue"] for r in stack["Parameters"]}
    outputs = {r["OutputKey"]: r["OutputValue"] for r in stack["Outputs"]}
    base = outputs["ApiBaseUrl"]
    if not re.fullmatch(r"https://[a-z0-9]+\.execute-api\." + re.escape(REGION) + r"\.amazonaws\.com", base):
        raise SystemExit("Unexpected API Gateway endpoint.")
    return base, params


def build(base):
    frontend = ROOT / "frontend"
    subprocess.run(["npm", "run", "build"], cwd=frontend, check=True,
                   env={**os.environ, "VITE_API_BASE_URL": base})
    dist = frontend / "dist"
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as bundle:
        for file in sorted(dist.rglob("*")):
            if file.is_dir():
                continue
            path = file.relative_to(dist).as_posix()
            if file.is_symlink() or not re.fullmatch(
                r"index\.html|(?:marigold|rosette)\.svg|assets/[\w.-]+\.(?:css|js|woff2)", path
            ):
                raise SystemExit("Unexpected file in the public build.")
            if re.search(rb"(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----", file.read_bytes()):
                raise SystemExit("Possible credential in the public build.")
            bundle.write(file, path)
        if "index.html" not in bundle.namelist() or not any(
            base.encode() in file.read_bytes() for file in dist.glob("assets/*.js")
        ):
            raise SystemExit("Build is missing its entry point or API URL.")
    return data.getvalue()


def hosting(*, existing=False):
    matches = [a for a in aws("amplify", "list-apps").get("apps", []) if a["name"] == NAME]
    if not matches:
        if existing:
            raise SystemExit("No deployed planner to reconnect.")
        app = aws("amplify", "create-app", "--name", NAME, "--platform", "WEB",
                  "--tags", "Project=ShaadiOS")["app"]
    elif len(matches) == 1:
        app = aws("amplify", "get-app", "--app-id", matches[0]["appId"])["app"]
    else:
        raise SystemExit("Multiple apps with this name. No changes made.")
    if (app.get("tags", {}).get("Project") != "ShaadiOS" or app.get("repository")
            or app["platform"] != "WEB" or app.get("enableBasicAuth")):
        raise SystemExit("Expected a public, manually deployed ShaadiOS app.")
    app_id = app["appId"]
    args = ["--app-id", app_id, "--branch-name", BRANCH]
    branches = aws("amplify", "list-branches", "--app-id", app_id).get("branches", [])
    if not any(b["branchName"] == BRANCH for b in branches):
        if existing:
            raise SystemExit("No deployed branch to reconnect.")
        aws("amplify", "create-branch", *args, "--stage", "PRODUCTION", "--no-enable-auto-build")
    domain = app["defaultDomain"]
    if not re.fullmatch(r"[a-z0-9-]+\.amplifyapp\.com", domain):
        raise SystemExit("Unexpected Amplify domain.")
    return args, f"https://{BRANCH}.{domain}"


def publish(args, bundle):
    deployment = aws("amplify", "create-deployment", *args)
    target = deployment["zipUploadUrl"]
    url = urlparse(target)
    if url.scheme != "https" or not (url.hostname or "").endswith(".amazonaws.com"):
        raise SystemExit("Unexpected Amplify upload endpoint.")
    try:
        with urlopen(Request(target, data=bundle, method="PUT",
                             headers={"Content-Type": "application/zip"}), timeout=90) as response:
            if response.status not in (200, 201, 204):
                raise SystemExit("Amplify upload was not accepted.")
    except URLError:
        raise SystemExit("Amplify upload failed. Check connectivity and retry.") from None
    job = [*args, "--job-id", deployment["jobId"]]
    aws("amplify", "start-deployment", *job)
    deadline = time.monotonic() + 600
    while time.monotonic() < deadline:
        status = aws("amplify", "get-job", *job)["job"]["summary"]["status"]
        if status == "SUCCEED":
            print("Published Amplify job", deployment["jobId"], flush=True)
            return
        if status in ("FAILED", "CANCELLED", "CANCELLING"):
            raise SystemExit("Amplify deployment " + status)
        time.sleep(6)
    raise SystemExit("Amplify job is still pending. Check its status before retrying.")


def set_origin(params, origin):
    if params["WebOrigin"] == origin:
        return
    # SAM resolves the origin when transforming the template. Pass the source
    # template again so the transformed OpenAPI document picks up the new value.
    overrides = [
        {"ParameterKey": key, "ParameterValue": origin} if key == "WebOrigin"
        else {"ParameterKey": key, "UsePreviousValue": True} for key in params
    ]
    aws("cloudformation", "update-stack", "--stack-name", STACK,
        "--template-body", "file://" + str(ROOT / "infra/template.yaml"),
        "--capabilities", "CAPABILITY_IAM", "CAPABILITY_AUTO_EXPAND", "--parameters", json.dumps(overrides))
    aws("cloudformation", "wait", "stack-update-complete", "--stack-name", STACK)
    _, new = api()
    if new != {**params, "WebOrigin": origin}:
        raise SystemExit("Unexpected stack parameters after CORS update.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cors-only", action="store_true", help="Reconnect an existing hosted build")
    options = parser.parse_args()
    base, params = api()
    if options.cors_only:
        _, origin = hosting(existing=True)
    else:
        bundle = build(base)
        args, origin = hosting()
        print("Publishing", len(bundle), "bytes to", origin, flush=True)
        publish(args, bundle)
    set_origin(params, origin)
    request = Request(base + "/optimize", method="OPTIONS", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    for _ in range(8):
        with urlopen(request, timeout=15) as response:
            if (response.headers.get("Access-Control-Allow-Origin") == origin
                    and "POST" in response.headers.get("Access-Control-Allow-Methods", "")
                    and "content-type" in response.headers.get("Access-Control-Allow-Headers", "").lower()):
                print("Verified hosted browser origin", origin, "for", base)
                return
        time.sleep(3)
    raise SystemExit("CORS preflight did not authorize the deployed origin.")


if __name__ == "__main__":
    main()
