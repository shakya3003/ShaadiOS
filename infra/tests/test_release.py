import unittest
from unittest.mock import MagicMock, patch

from infra import release


class ReleaseTests(unittest.TestCase):
    def test_throttle_and_origin_are_required(self):
        stage = {"DefaultRouteSettings": {"ThrottlingRateLimit": 1, "ThrottlingBurstLimit": 3}}
        origin = "https://demo.example"
        base = "https://demo.execute-api.ap-southeast-2.amazonaws.com"
        def cors(request, timeout):
            response = MagicMock()
            allowed = request.get_header("Origin") == origin
            response.__enter__.return_value.headers = {
                "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods":"POST",
                "Access-Control-Allow-Headers":"Content-Type",
            } if allowed else {}
            return response
        with patch.object(release.hosting, "aws", return_value=stage), patch.object(
            release, "urlopen", side_effect=cors
        ) as fetch:
            release.check_gateway(base, origin)
            self.assertEqual(fetch.call_count, 2)
            stage["DefaultRouteSettings"]["ThrottlingRateLimit"] = 50
            with self.assertRaises(SystemExit):
                release.check_gateway(base, origin)

    def test_default_mode_never_publishes(self):
        with patch("sys.argv", ["release"]), patch.object(release.hosting, "api",
             return_value=("base", {"WebOrigin":"origin"})), patch.object(release.hosting, "hosting",
             return_value=([], "origin")), patch.object(release, "check_gateway"), patch.object(
             release.hosting, "publish") as publish, patch.object(release, "exercise_api") as exercise:
            release.main()
            publish.assert_not_called()
            exercise.assert_called_once_with("base", "origin")
