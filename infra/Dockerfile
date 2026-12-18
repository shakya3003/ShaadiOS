FROM public.ecr.aws/lambda/python:3.12

COPY backend/requirements.txt ${LAMBDA_TASK_ROOT}/
RUN python -m pip install --no-cache-dir -r requirements.txt --target "${LAMBDA_TASK_ROOT}" \
    && python -c "from ortools.sat.python import cp_model; import pydantic"

COPY backend/*.py ${LAMBDA_TASK_ROOT}/backend/
CMD ["backend.handler.lambda_handler"]
