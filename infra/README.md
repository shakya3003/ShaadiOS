# Deploy the ShaadiOS API

The [SAM template](template.yaml) creates a public HTTP API, one Lambda function, a role limited to writing its logs, and a seven-day CloudWatch log group. Anyone with the URL can call the solver. Use synthetic data only. Deploying creates billable resources. The frontend is deployed separately with Amplify Hosting.

## Before deploying

Use the intended AWS account and the project's Sydney region (`ap-southeast-2`). Check the remaining credit balance, expiry and eligible services in **Billing and Cost Management → Credits**. Aim for less than $15 and review usage at $10. [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) updates can lag by hours and alerts do not limit spending.

The identity needs permission to check Lambda quotas, create and push to private ECR, deploy the stack through CloudFormation, create and pass the Lambda role, configure the HTTP API and read its logs. Keep credentials outside the checkout and the container build context. The budget is account-wide and separate from the regional application stack.

## Deploy with local Docker

Use a signed-in AWS CLI v2 profile, SAM CLI, Python 3 and a Linux Docker engine with Buildx. On Apple silicon the engine must also run `linux/amd64` containers. Run these checks in the repository root.

```sh
export AWS_REGION=ap-southeast-2
aws --version
sam --version
docker info
docker buildx version
make check
```

Continue with [publish and verify](#publish-and-verify). The same steps work from the extracted `make cloudshell` archive after running the project tests in the checkout. The Sydney account has zero standard Linux CodeBuild capacity. Leave `BUILD_IN_AWS` unset. Its optional [temporary builder](remote_build.py) needs additional CloudFormation, CodeBuild and IAM permissions, a nonzero Linux/Small quota and billable build time.

## Deploy from CloudShell

1. In the local checkout, run `make check` and `make cloudshell`. The resulting `shaadios-aws.zip` contains the runtime, deployment files and the synthetic eight-guest fixture. The archive excludes local environments and credentials.
2. Open [CloudShell in Sydney](https://console.aws.amazon.com/cloudshell/home?region=ap-southeast-2) and choose **Actions → Upload file**. Select `shaadios-aws.zip`. In a normal CloudShell session, run the following commands. [CloudShell supports Docker builds and ECR pushes](https://docs.aws.amazon.com/cloudshell/latest/userguide/tutorial-docker-cli.html).

```sh
export AWS_REGION=ap-southeast-2
workdir=$(mktemp -d "$HOME/shaadios.XXXXXXXX") &&
  unzip -q "$HOME/shaadios-aws.zip" -d "$workdir" &&
  cd "$workdir"
aws --version
sam --version
docker info
```

## Publish and verify

1. If equivalent alerts are already active, proceed to step 2. Otherwise run `python3 -m infra.budget` and enter your own email at its hidden prompt. This creates or checks the account-wide `ShaadiOS-monthly` budget for actual costs above $10, $25 and $50 before credits and refunds. It leaves existing budgets untouched. If the account cannot manage budgets, set and verify the thresholds in the billing console before deploying.
2. Review [the script](deploy.sh), [publisher](publish.sh) and [template](template.yaml), then run `bash infra/deploy.sh`. The script uses the active AWS session.

The script validates SAM and uses the private `shaadios-api` repository in the selected region. It tags the image by clean Git commit or a hash of the packaged build inputs. For a new tag, it builds a single Linux amd64 [Python 3.12 Lambda image](https://docs.aws.amazon.com/lambda/latest/dg/python-image.html), checks the handler inside the container and pushes only after those checks pass. A repeat run can reuse the existing image. CloudFormation deploys the exact digest to stack `shaadios-api`.

The function gets 2,048 MB and a 25-second timeout. The script reserves two concurrent executions when the region can [keep 100 unreserved](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html). API Gateway allows a burst of three and a sustained rate of one request per second per route. The default browser origin is `http://127.0.0.1:5177`. To change it, set `WEB_ORIGIN` to the exact HTTPS origin without a trailing slash and run the deployment again. CORS does not restrict direct API calls.

## Verify a deployment

The deployment ends by running [the smoke test](smoke.py). Run it separately at any time from the extracted directory.

```sh
python3 -m infra.smoke --stack shaadios-api --region ap-southeast-2
```

Expect health success, an optimal initial penalty of 1, only G and H moving from K to N, a shortage of one accessible slot and an HTTP 422 for invalid input. The test checks response headers and matches request IDs, HTTP status and timing against CloudWatch, including the 422. Allow up to 90 seconds for log delivery. Record the verified URL and measured results in the project handoff. Never share account IDs, credentials or raw logs.

## Publish the planner

From a checkout with frontend dependencies installed, run `AWS_REGION=ap-southeast-2 python3 -m infra.hosting` using an authenticated AWS CLI. The account needs Amplify app, branch and deployment permissions plus access to update the existing CloudFormation stack. This builds with only the public stack URL in `VITE_API_BASE_URL` and uploads the [prebuilt app](https://docs.aws.amazon.com/amplify/latest/userguide/manual-deploys.html) to the tagged `shaadios-web` app on branch `main`. Only expected static files are included. It then updates the stack from the SAM source with the exact Amplify origin and checks the browser preflight. It preserves the existing image and concurrency parameters.

Run `python3 -m infra.hosting --cors-only` to reconnect an existing site without uploading a build. Use the hosted origin as `WEB_ORIGIN` when redeploying the backend. Keep the local Vite proxy in development. Check a real signed-out solve and match the request ID with CloudWatch.

## Check an existing release

From the full checkout, run `AWS_REGION=ap-southeast-2 python3 -m infra.release`. It checks the existing API and hosted origin, verifies throttling and both CORS cases, runs the synthetic smoke cases plus a size-limit rejection, and matches the six request IDs to CloudWatch. These calls use the live services.

Pass `--publish` only to release a new web build to the existing tagged branch after testing. The [release helper](release.py) requires the origins to agree before publication and checks the public HTML, JavaScript and CSS against the build. The smaller backend deployment archive supports `infra.smoke`. Use the full checkout for `infra.release` and `infra.verify_logs`.

## Release checklist

- Confirm the five live requests and log checks pass. A local `python -m infra.smoke --handler` run checks the Python code only.
- Verify the deployed web app uses the stack output `ApiBaseUrl` and the exact hosted origin.
- After judging, remove the demo stack, then the unused private ECR images and repository. Review hosting, the separate monthly budget and billing. Stack deletion also removes its log group.
