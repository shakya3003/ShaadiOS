"""Check publication boundaries without AWS credentials or a network."""

from pathlib import Path
from tempfile import TemporaryDirectory
import io
import json
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from infra import hosting

ORIGIN = "https://main.example.amplifyapp.com"
PARAMS = {"ImageUri": "unchanged", "WebOrigin": "http://127.0.0.1:5177", "ReserveConcurrency": "no"}


class HostingTests(unittest.TestCase):
    def test_retransform_sam_for_new_origin_only(self):
        with patch.object(hosting, "aws") as cli, patch.object(
            hosting, "api", return_value=("unused", {**PARAMS, "WebOrigin": ORIGIN})
        ):
            hosting.set_origin(PARAMS, ORIGIN)
        args = cli.call_args_list[0].args
        self.assertIn("--template-body", args)
        self.assertNotIn("--use-previous-template", args)
        self.assertIn("CAPABILITY_AUTO_EXPAND", args)
        params = json.loads(args[args.index("--parameters") + 1])
        self.assertEqual(params, [
            {"ParameterKey": "ImageUri", "UsePreviousValue": True},
            {"ParameterKey": "WebOrigin", "ParameterValue": ORIGIN},
            {"ParameterKey": "ReserveConcurrency", "UsePreviousValue": True},
        ])
        self.assertEqual(cli.call_args.args[1:3], ("wait", "stack-update-complete"))

    def test_same_origin_has_no_deployment_side_effect(self):
        with patch.object(hosting, "aws") as cli:
            hosting.set_origin({**PARAMS, "WebOrigin": ORIGIN}, ORIGIN)
            cli.assert_not_called()

    def test_cors_only_never_creates_an_app(self):
        with patch.object(hosting, "aws", return_value={}) as cli:
            with self.assertRaises(SystemExit):
                hosting.hosting(existing=True)
            cli.assert_called_once_with("amplify", "list-apps")

    def test_app_name_does_not_grant_permission_to_overwrite(self):
        app = {"appId": "example", "name": hosting.NAME}
        with patch.object(hosting, "aws", side_effect=[{"apps": [app]}, {"app": app}]):
            with self.assertRaisesRegex(SystemExit, "ShaadiOS"):
                hosting.hosting()

    def test_publish_only_expected_static_files(self):
        with TemporaryDirectory() as tmp, patch.object(hosting, "ROOT", Path(tmp)), patch.object(
            hosting.subprocess, "run"
        ):
            dist = Path(tmp) / "frontend/dist"
            (dist / "assets").mkdir(parents=True)
            (dist / "index.html").write_text("app")
            (dist / "assets/index-abcd.js").write_text("demo-url")
            with ZipFile(io.BytesIO(hosting.build("demo-url"))) as bundle:
                self.assertEqual(set(bundle.namelist()), {"index.html", "assets/index-abcd.js"})
            (dist / ".env").write_text("example")
            with self.assertRaisesRegex(SystemExit, "Unexpected file"):
                hosting.build("demo-url")
