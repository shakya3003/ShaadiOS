PYTHON ?= python3.12
VENV_PYTHON := .venv/bin/python
CLOUDSHELL_FILES := .dockerignore backend/requirements.txt backend/__init__.py backend/handler.py \
    backend/models.py backend/solver.py backend/validator.py fixtures/eight-guests.json \
    infra/Dockerfile infra/template.yaml infra/deploy.sh infra/publish.sh infra/builder.yaml \
    infra/remote_build.py infra/budget.py infra/smoke.py infra/README.md

.PHONY: help setup setup-python setup-web dev test build check cloudshell

help:
	@echo "make setup         Install dependencies in .venv and frontend/node_modules"
	@echo "make setup-python  Install and verify the Python solver dependencies"
	@echo "make dev           Start the API and frontend together"
	@echo "make check         Run tests, type checks and a production web build"
	@echo "make cloudshell    Package only the API, synthetic fixture and deployment files"

$(VENV_PYTHON):
	$(PYTHON) -m venv .venv

setup: setup-python setup-web

setup-python: $(VENV_PYTHON)
	$(VENV_PYTHON) -m pip install -r backend/requirements-dev.txt
	$(VENV_PYTHON) -m pip check
	$(VENV_PYTHON) -m backend.check_runtime

setup-web:
	cd frontend && npm ci

dev: $(VENV_PYTHON)
	cd frontend && npm run dev

test: $(VENV_PYTHON)
	$(VENV_PYTHON) -m unittest discover -s backend/tests -v
	$(VENV_PYTHON) -m unittest discover -s infra/tests -v
	cd frontend && npm test

build:
	cd frontend && npm run build

check: test build

cloudshell:
	@mkdir -p .cache
	@zip -q -X - $(CLOUDSHELL_FILES) > .cache/shaadios-aws.zip
	@mv .cache/shaadios-aws.zip shaadios-aws.zip
	@echo "Ready for CloudShell at shaadios-aws.zip"
