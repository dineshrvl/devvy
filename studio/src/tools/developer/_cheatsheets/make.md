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
