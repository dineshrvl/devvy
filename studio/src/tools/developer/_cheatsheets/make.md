---
lang: shell
docs: GNU make manual | https://www.gnu.org/software/make/manual/make.html
---
GNU Make. Recipe lines must start with a tab, not spaces. Examples are for copying.

## Rules

### A task-runner Makefile
```
.PHONY: help install test lint build clean
.DEFAULT_GOAL := help

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  %-12s %s\n", $$1, $$2}'

install: ## Install dependencies
	npm ci

test: install ## Run the tests
	npm test

build: ## Build for production
	npm run build

clean: ## Remove build output
	rm -rf dist
```

### Rule syntax
```
target: prerequisites
	recipe line 1
	recipe line 2

app: main.o util.o            # rebuilt when a .o is newer than app
	$(CC) -o $@ $^
```

### Phony targets
Declare targets that are not files, or a file named test would stop make test from running.
```
.PHONY: test deploy
```

## Variables

### Assignment types
```
CC      = gcc              # recursive: expanded when used
NOW    := $(shell date +%F) # simple: expanded once, now
PREFIX ?= /usr/local        # only if not already set
CFLAGS += -O2               # append
export NODE_ENV = production   # pass to recipes' environment
```

### Use variables and override them
```
build:
	@echo "Building $(APP) version $(VERSION)"
	docker build -t $(APP):$(VERSION) .

# make build APP=shop VERSION=1.2.0
```

### Automatic variables
```
$@   the target              $<   the first prerequisite
$^   all prerequisites       $?   prerequisites newer than the target
$*   the stem of a pattern   $(@D) $(@F)   directory / file part of $@
```

## Patterns and functions

### Pattern rules
```
SRC := $(wildcard src/*.c)
OBJ := $(SRC:src/%.c=build/%.o)

build/%.o: src/%.c | build
	$(CC) $(CFLAGS) -c $< -o $@

build:
	mkdir -p $@
```

### Functions
```
FILES   := $(wildcard docs/*.md)
HTML    := $(patsubst docs/%.md,site/%.html,$(FILES))
NAMES   := $(notdir $(basename $(FILES)))
GIT_SHA := $(shell git rev-parse --short HEAD)
UPPER   := $(shell echo $(APP) | tr a-z A-Z)
$(info building $(words $(FILES)) files)
$(if $(VERSION),,$(error VERSION is required))
```

## Recipes

### Recipe tips
Each line runs in its own shell: join commands with && or use .ONESHELL.
```
deploy:
	@echo "quiet: @ hides the command itself"
	-rm -f old.log                       # - ignores a failure
	cd app && npm run build              # cd only lasts for this line
	$(MAKE) -C subdir                    # call make in another folder

.ONESHELL:
SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
```

### Conditionals and includes
```
ifeq ($(OS),Windows_NT)
  EXE := .exe
else
  EXE :=
endif
-include .env                 # load KEY=value pairs if the file exists
export
```

### Running make
```
make                    # the default goal
make test
make -n deploy          # print commands without running
make -j8 build          # 8 jobs in parallel
make -B build           # rebuild everything
make -C path/to/dir
```

## Real-world Makefiles

### Java service with Docker and Kubernetes
```
APP     ?= shop-api
VERSION ?= $(shell git describe --tags --always --dirty)
IMAGE   ?= registry.example.com/shop/$(APP):$(VERSION)
NS      ?= shop-dev

.PHONY: build test image push deploy logs
build:
	./mvnw -q -DskipTests package
test:
	./mvnw -q verify
image: build
	docker buildx build --platform linux/amd64 -t $(IMAGE) --load .
push: image
	docker push $(IMAGE)
deploy: push
	helm upgrade --install $(APP) ./chart -n $(NS) --set image.tag=$(VERSION) --wait
logs:
	kubectl logs -n $(NS) deploy/$(APP) -f --tail=100
```

### Local stack with Compose
reset destroys the local data volumes.
```
.PHONY: up down reset ps
up:
	docker compose up -d --wait
down:
	docker compose down
reset:
	docker compose down -v && docker compose up -d --wait
ps:
	docker compose ps
```

### Python project with uv
```
.PHONY: sync lint test run
sync:
	uv sync --locked
lint: sync
	uv run ruff check . && uv run ruff format --check .
test: sync
	uv run pytest -q
run:
	uv run python -m app
```

## Safer recipes

### Fail fast and use bash
By default each recipe line runs in its own /bin/sh, and only the last command's failure in a pipe counts.
```
SHELL := bash
.SHELLFLAGS := -eu -o pipefail -c
.ONESHELL:                  # the whole recipe runs in one shell
.DELETE_ON_ERROR:           # remove a half-written target on failure
MAKEFLAGS += --warn-undefined-variables --no-builtin-rules
```

### Required variables and confirmations
```
deploy-prod:
	@test -n "$(VERSION)" || { echo "VERSION is required"; exit 1; }
	@read -p "Deploy $(VERSION) to prod? [y/N] " a && [ "$$a" = y ]
	helm upgrade --install $(APP) ./chart -n prod --set image.tag=$(VERSION)
```

### Prefixes on recipe lines
```
	@echo "quiet: the command itself is not printed"
	-cp optional.conf build/   # - ignores a failure
	+$(MAKE) -C sub           # + runs even with make -n
```

### Escape dollars for the shell
Make expands $(...) and $x first; write $$ for a literal shell $.
```
print-ids:
	for f in *.json; do echo "$$f: $$(jq -r .id $$f)"; done
```

## More techniques

### Load a .env file
```
ifneq (,$(wildcard .env))
include .env
export
endif
```

### Stamp files for steps without one output
```
node_modules/.stamp: package-lock.json
	npm ci
	touch $@
build: node_modules/.stamp
	npm run build
```

### Sub-makes and recursion
Use $(MAKE), not make, so flags such as -j and -n pass down.
```
SERVICES := api ingest reporter
.PHONY: all $(SERVICES)
all: $(SERVICES)
$(SERVICES):
	$(MAKE) -C services/$@ build
```

### Debug a Makefile
```
make -n target                 # print, do not run
make -p | less                 # the whole database of rules and variables
make --trace target            # why each target is rebuilt (GNU make 4+)
make print-VERSION             # with the rule below
print-%:
	@echo '$*=$($*)'
```

### Order-only prerequisites and grouped targets
```
build/app: src/main.c | build       # build/ must exist, but its date does not matter
	cc -o $@ $<
build:
	mkdir -p $@
gen.h gen.c &: schema.json          # one command makes both (GNU make 4.3+)
	./codegen schema.json
```

### macOS note
macOS ships GNU make 3.81, which lacks --trace, grouped targets and later fixes; brew install make and run gmake.
```
make --version
brew install make && gmake --version
```
