"""Create or check the account-wide demo budget without saving an address in the repo."""

import getpass
import json
import subprocess
import tempfile


NAME = "ShaadiOS-monthly"
THRESHOLDS = (10, 25, 50)


def aws(*args, payload=None):
    cmd = ["aws", *args, "--region", "us-east-1", "--output", "json", "--no-cli-pager"]
    if payload is None:
        return json.loads(subprocess.check_output(cmd).strip() or b"{}")
    # Keep the address out of command arguments, logs and shell history.
    with tempfile.NamedTemporaryFile(mode="w") as request:
        json.dump(payload, request)
        request.flush()
        subprocess.run([*cmd, "--cli-input-json", "file://" + request.name], check=True)


def create_request(account, email):
    return {
        "AccountId": account,
        "Budget": {
            "BudgetName": NAME,
            "BudgetLimit": {"Amount": "50", "Unit": "USD"},
            "BudgetType": "COST",
            "TimeUnit": "MONTHLY",
            "Metrics": ["UnblendedCost"],
            "FilterExpression": {
                "Not": {"Dimensions": {"Key": "RECORD_TYPE", "Values": ["Credit", "Refund"]}}
            },
        },
        "NotificationsWithSubscribers": [
            {
                "Notification": {
                    "NotificationType": "ACTUAL",
                    "ComparisonOperator": "GREATER_THAN",
                    "ThresholdType": "ABSOLUTE_VALUE",
                    "Threshold": amount,
                },
                "Subscribers": [{"SubscriptionType": "EMAIL", "Address": email}],
            } for amount in THRESHOLDS
        ],
    }


def main():
    account = aws("sts", "get-caller-identity")["Account"]
    args = ["--account-id", account]
    # A new account can omit the list entirely when there are no budgets.
    budgets = aws("budgets", "describe-budgets", *args).get("Budgets", [])
    if not any(b["BudgetName"] == NAME for b in budgets):
        print(f"Account ending {account[-4:]}. Monthly cost alerts before credits at $10, $25 and $50.")
        email = getpass.getpass("Your AWS notification email (hidden, blank to cancel): ").strip()
        if not email:
            raise SystemExit("No budget created.")
        aws("budgets", "create-budget", payload=create_request(account, email))

    args += ["--budget-name", NAME]
    budget = aws("budgets", "describe-budget", *args, "--show-filter-expression")["Budget"]
    alerts = aws("budgets", "describe-notifications-for-budget", *args).get("Notifications", [])
    actual = set()
    for alert in alerts:
        if (
            alert["NotificationType"] == "ACTUAL"
            and alert.get("ThresholdType") == "ABSOLUTE_VALUE"
            and alert["ComparisonOperator"] == "GREATER_THAN"
            and alert["Threshold"] in THRESHOLDS
        ):
            recipients = aws("budgets", "describe-subscribers-for-notification", *args,
                             "--notification", json.dumps(alert)).get("Subscribers", [])
            if any(r["SubscriptionType"] == "EMAIL" for r in recipients):
                actual.add(alert["Threshold"])
    excluded = budget.get("FilterExpression", {}).get("Not", {}).get("Dimensions", {})
    if (
        not actual.issuperset(THRESHOLDS)
        or budget["BudgetLimit"]["Unit"] != "USD"
        or budget["TimeUnit"] != "MONTHLY"
        or budget["BudgetType"] != "COST"
        or excluded.get("Key") != "RECORD_TYPE"
        or set(excluded.get("Values", [])) != {"Credit", "Refund"}
    ):
        raise SystemExit(f"Review the existing {NAME} budget in AWS Billing. No settings were overwritten.")
    print("Verified monthly $10, $25 and $50 alerts before credits. Alerts do not cap charges.")


if __name__ == "__main__":
    main()
