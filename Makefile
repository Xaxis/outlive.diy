# outlive.diy: one entry point for everything.
#
# Every target here is also run by CI, so what a contributor runs locally and
# what the build runs cannot drift apart.
#
#   make           list targets
#   make check     everything CI runs
#   make dev       the app, locally

SHELL := /bin/bash
.DEFAULT_GOAL := help

.PHONY: help install dev build start offline clean \
        check check-fast test coverage lint type-check format format-check \
        guard-data guard-check fonts fonts-check mcp-view mcp-view-check no-network prose deploy preview release \
        test-service setup-db selfhost

help: ## List available targets
	@grep -hE '^[a-z-]+:.*?## ' $(MAKEFILE_LIST) \
	  | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[1m%-14s\033[0m %s\n", $$1, $$2}'

install: ## Install dependencies, pinned to match CI
	yarn install --frozen-lockfile

dev: ## Run the app locally, with the account service over a local Postgres
	@trap 'kill 0' EXIT; \
	(cd packages/service && PUBLIC_ORIGIN=http://localhost:3000 node --experimental-strip-types src/dev.ts) & \
	yarn workspace @outlive/web dev

build: ## Build the static site into apps/web/out
	@yarn workspace @outlive/web build

offline: ## Build a copy that opens from disk with no server: apps/web/out/index.html
	@OUTLIVE_RELATIVE_ASSETS=1 yarn workspace @outlive/web build
	@node tools/relative-assets.mjs
	@echo
	@echo "Open apps/web/out/index.html directly in a browser. Nothing else is needed."

release: offline ## The offline copy as an archive anybody can rebuild byte for byte: dist/release
	@node tools/release.mjs

selfhost: ## A self-hosted copy in dist/selfhost; needs PUBLIC_ORIGIN and OPERATOR_NAME (docs/self-hosting.md)
	@node tools/selfhost-output.mjs

start: ## Serve the built static site
	@yarn workspace @outlive/web start

# --- verification ------------------------------------------------------------
# Each of these is a claim the repository makes about itself.

test: ## Every suite: the engine, the account service, and the interface driven end to end
	@yarn workspace @outlive/core test
	@yarn workspace @outlive/service test
	@yarn workspace @outlive/web test

test-core: ## The engine's suite alone
	@yarn workspace @outlive/core test

test-service: ## The account service's suite alone, over a real (WebAssembly) Postgres
	@yarn workspace @outlive/service test

test-web: ## The interface's suite alone
	@yarn workspace @outlive/web test

coverage: ## The engine's test suite, with coverage
	@yarn workspace @outlive/core coverage

type-check: ## Every workspace type-checks
	@yarn workspace @outlive/core type-check
	@yarn workspace @outlive/service type-check
	@yarn workspace @outlive/web type-check

lint: ## The app lints
	@yarn workspace @outlive/web lint

format-check: ## Formatting is what prettier would produce
	@yarn prettier --check .

format: ## Make it so
	@yarn prettier --write .

guard-data: ## Regenerate the checked-in BIP-39 wordlist
	@node tools/gen-bip39-wordlist.mjs

guard-check: ## The checked-in wordlist matches the canonical one
	@node tools/gen-bip39-wordlist.mjs --check

fonts: ## Copy the checked-in fonts from their packages
	@node tools/sync-fonts.mjs

fonts-check: ## The checked-in fonts match the packages they came from
	@node tools/sync-fonts.mjs --check

mcp-view: ## Rebuild the drawing assistants' hosts show (apps/web/mcp-view) into the service
	@node tools/mcp-view.mjs

mcp-view-check: ## The drawing the service serves is built from its source
	@node tools/mcp-view.mjs --check

no-network: ## No way out but the reader's account, asking Claude and the visit counter
	@node tools/check-no-network.mjs

prose: ## The house style holds: no em dashes, no emoji
	@node tools/check-prose.mjs

check-fast: guard-check fonts-check mcp-view-check no-network prose type-check lint format-check test ## Everything except the site build

# CI starts from a clean checkout and asserts `git diff --exit-code` after the
# build. Locally there is usually work in progress, so the same claim is made by
# comparing the tree before and after instead of requiring it to be clean.
check: check-fast ## Everything CI runs
	@before=$$(git status --porcelain); \
	$(MAKE) --no-print-directory build; \
	after=$$(git status --porcelain); \
	if [ "$$before" != "$$after" ]; then \
	  echo; \
	  echo "The build modified tracked files. A generated file that is also"; \
	  echo "committed makes the format check pass here and fail in CI, forever."; \
	  diff <(echo "$$before") <(echo "$$after") || true; \
	  exit 1; \
	fi

clean: ## Remove build output
	@rm -rf apps/web/.next apps/web/.next-dev apps/web/out packages/core/coverage

# --- hosting -----------------------------------------------------------------

preview: ## Deploy a preview to Vercel
	@vercel deploy --token "$$VERCEL_TOKEN"

setup-db: ## Prepare the account database (schema, migrations, app role) from .env
	@cd packages/service && node --env-file=../../.env --experimental-strip-types src/setup-db.ts

deploy: ## Deploy to production
	@vercel deploy --prod --token "$$VERCEL_TOKEN"
