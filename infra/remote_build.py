"""Build one image in a temporary CodeBuild stack when Docker is unavailable locally."""

import base64
import io
import json
import re
import subprocess
import sys
import tempfile
import time
import uuid
import zipfile


def buildspec(tag):
    if not re.fullmatch(r"(src-[0-9a-f]{20}|[0-9a-f]{40,64})", tag):
        raise ValueError("Expected an image tag from the deployment script.")
    files = [
        ".dockerignore", "infra/Dockerfile", "infra/publish.sh", "infra/smoke.py",
        "fixtures/eight-guests.json", "backend/requirements.txt", "backend/__init__.py",
        "backend/models.py", "backend/solver.py", "backend/validator.py", "backend/handler.py",
    ]
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
        for path in files:
            bundle.write(path)
    # A small, explicit source list avoids a public repository or staging bucket.
    encoded = base64.b64encode(archive.getvalue()).decode("ascii")
    return {
        "version": "0.2",
        "env": {"variables": {"SOURCE_ZIP": encoded, "IMAGE_TAG": tag}},
        "phases": {"build": {"commands": [
            'printf %s "$SOURCE_ZIP" | base64 -d > source.zip',
            "unzip -q source.zip",
            'bash infra/publish.sh "$REPOSITORY:$IMAGE_TAG"',
        ]}},
    }


def aws(*args):
    result = subprocess.check_output(["aws", *args, "--output", "json", "--no-cli-pager"])
    return json.loads(result.strip() or b"{}")


def run_build(name, spec):
    with tempfile.NamedTemporaryFile(mode="w") as file:
        json.dump(spec, file)
        file.flush()
        build = aws("codebuild", "start-build", "--project-name", name,
                    "--buildspec-override", "file://" + file.name)["build"]
    last_phase = None
    while not build.get("buildComplete"):
        if build.get("currentPhase") != last_phase:
            last_phase = build.get("currentPhase")
            print("CodeBuild", last_phase, flush=True)
        time.sleep(6)
        build = aws("codebuild", "batch-get-builds", "--ids", build["id"])["builds"][0]
    if build["buildStatus"] != "SUCCEEDED":
        for phase in build["phases"]:
            for detail in phase.get("contexts", []):
                if detail.get("message"):
                    print(detail["message"][:400], file=sys.stderr)
        logs = build.get("logs", {})
        if logs.get("groupName") and logs.get("streamName"):
            tail = aws("logs", "get-log-events", "--log-group-name", logs["groupName"],
                       "--log-stream-name", logs["streamName"], "--limit", "35", "--no-paginate")
            for entry in tail["events"]:
                line = entry["message"].strip()
                if re.search(r"error|failed|denied|exception|not found", line, re.I):
                    print(re.sub(r"\d{12}", "[account]", line[:400]), file=sys.stderr)
        raise SystemExit("Image build failed. The API stack was not updated.")
    print("CodeBuild passed the in-container checks and published the image.", flush=True)


def main(tag):
    spec = buildspec(tag)
    name = "shaadios-builder-" + uuid.uuid4().hex[:12]
    stack = aws("cloudformation", "create-stack", "--stack-name", name,
                "--template-body", "file://infra/builder.yaml", "--capabilities", "CAPABILITY_IAM",
                "--tags", "Key=Project,Value=ShaadiOS")["StackId"]
    print("Preparing temporary builder", name, flush=True)
    try:
        try:
            aws("cloudformation", "wait", "stack-create-complete", "--stack-name", stack)
        except subprocess.CalledProcessError:
            events = aws("cloudformation", "describe-stack-events", "--stack-name", stack)
            for event in events["StackEvents"]:
                if event["ResourceStatus"] == "CREATE_FAILED":
                    print(event.get("ResourceStatusReason", "")[:400], file=sys.stderr)
            raise
        run_build(name, spec)
    finally:
        # Only remove the stack created by this invocation, identified by its unique ID.
        aws("cloudformation", "delete-stack", "--stack-name", stack)
        aws("cloudformation", "wait", "stack-delete-complete", "--stack-name", stack)
        print("Temporary builder removed.", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
