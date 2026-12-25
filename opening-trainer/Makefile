.PHONY: help install build-stockfish build test dev start stop mac-app clean

PORT ?= 3001
STOCKFISH_BIN ?= ../src/stockfish
APP_DIR := $(shell pwd)

help: ## Show available OpeningForge commands
	@echo "OpeningForge — Stockfish Chess Opening Trainer"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  make %-18s %s\n", $$1, $$2}'

install: ## Install root, server, and client npm dependencies
	npm install
	npm --prefix server install
	npm --prefix client install

build-stockfish: ## Compile native Stockfish binary in ../src if missing
	@if [ ! -x "$(STOCKFISH_BIN)" ]; then \
		echo "Building native Stockfish binary..."; \
		$(MAKE) -C ../src -j build ARCH=native; \
	else \
		echo "Stockfish binary already built at $(STOCKFISH_BIN)"; \
	fi

build: build-stockfish ## Compile TypeScript server and Vite production frontend
	npm --prefix server run build
	npm --prefix client run build

test: build-stockfish ## Run all unit and live Stockfish integration tests
	npm --prefix server test

dev: build-stockfish ## Start hot-reload dev servers (API :3001 + Vite :5173)
	npm run dev

start: build ## Start single-process production server on http://localhost:$(PORT)
	PORT=$(PORT) node server/dist/index.js

stop: ## Cleanly shut down OpeningForge server and all Stockfish processes
	PORT=$(PORT) ./stop-app.sh

mac-app: build ## Build and register local project path for OpeningForge.app
	@mkdir -p "$(HOME)/.config/openingforge"
	@printf "%s\n" "$(APP_DIR)" > "$(HOME)/.config/openingforge/project_dir"
	@chmod +x OpeningForge.app/Contents/MacOS/OpeningForge stop-app.sh
	@echo "OpeningForge.app is ready at $(APP_DIR)/OpeningForge.app"
	@echo "Tip: Copy or drag OpeningForge.app into /Applications (path saved in ~/.config/openingforge/project_dir)."

clean: ## Remove build artifacts (preserves all user progress in server/data/)
	rm -rf server/dist client/dist
