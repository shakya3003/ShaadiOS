#!/usr/bin/env bash
# Run from an authenticated shell. Set BUILD_IN_AWS=1 for a temporary CodeBuild job.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_REGION="${AWS_REGION:-ap-southeast-2}" AWS_PAGER="" SAM_CLI_TELEMETRY=0
stack=shaadios-api
origin="${WEB_ORIGIN:-http://127.0.0.1:5177}"

for tool in aws sam python3; do
    command -v "$tool" >/dev/null || { echo "$tool is required" >&2; exit 1; }
done
sam validate --lint --template-file infra/template.yaml --region "$AWS_REGION"
account=$(aws sts get-caller-identity --query Account --output text)
registry="$account.dkr.ecr.$AWS_REGION.amazonaws.com"
repo="$registry/$stack"
quota=$(aws lambda get-account-settings --query AccountLimit.UnreservedConcurrentExecutions --output text)
reserve=no
if current=$(aws cloudformation describe-stacks --stack-name "$stack" --output text \
        --query "Stacks[0].[Tags[?Key=='Project'].Value | [0], Parameters[?ParameterKey=='ReserveConcurrency'].ParameterValue | [0]]" 2>&1); then
    read -r project previous <<< "$current"
    [[ "$project" == ShaadiOS ]] || { echo "Refusing to update an unrelated stack" >&2; exit 1; }
    # An existing reservation is already subtracted from the unreserved pool.
    [[ "$previous" != yes ]] || reserve=yes
elif [[ "$current" != *"does not exist"* ]]; then
    printf '%s\n' "$current" >&2
    exit 1
fi
if ((quota >= 102)); then
    reserve=yes
fi
printf 'Region %s, account ending %s, reserve two executions %s\n' "$AWS_REGION" "${account: -4}" "$reserve"

# A clean Git checkout uses its commit. A source-only upload uses the build inputs.
inputs=(.dockerignore infra/Dockerfile backend/requirements.txt backend/{__init__,handler,models,solver,validator}.py)
if git rev-parse --verify HEAD >/dev/null 2>&1 && [[ -z $(git status --porcelain -- "${inputs[@]}") ]]; then
    tag=$(git rev-parse HEAD)
else
    tag="src-$(cat "${inputs[@]}" | python3 -c 'import hashlib, sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest()[:20])')"
fi

if ! existing=$(aws ecr describe-repositories --repository-names "$stack" 2>&1); then
    if [[ "$existing" != *RepositoryNotFoundException* ]]; then
        printf '%s\n' "$existing" >&2
        exit 1
    fi
    aws ecr create-repository --repository-name "$stack" --image-tag-mutability IMMUTABLE \
        --tags Key=Project,Value=ShaadiOS >/dev/null
fi

if ! digest=$(aws ecr describe-images --repository-name "$stack" --image-ids "imageTag=$tag" \
        --query 'imageDetails[0].imageDigest' --output text 2>&1); then
    if [[ "$digest" != *ImageNotFoundException* ]]; then
        printf '%s\n' "$digest" >&2
        exit 1
    fi
    if [[ "${BUILD_IN_AWS:-0}" == 1 ]]; then
        python3 -m infra.remote_build "$tag"
    else
        bash infra/publish.sh "$repo:$tag"
    fi
    digest=$(aws ecr describe-images --repository-name "$stack" --image-ids "imageTag=$tag" \
        --query 'imageDetails[0].imageDigest' --output text)
fi

[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo 'Missing ECR image digest' >&2; exit 1; }
aws cloudformation deploy --stack-name "$stack" --template-file infra/template.yaml \
    --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset --tags Project=ShaadiOS \
    --parameter-overrides "ImageUri=$repo@$digest" "WebOrigin=$origin" "ReserveConcurrency=$reserve"
python3 -m infra.smoke --stack "$stack" --region "$AWS_REGION"
