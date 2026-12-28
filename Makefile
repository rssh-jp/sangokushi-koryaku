PORT ?= 8000

.PHONY: dev

dev:
	python3 scripts/dev_server.py --port $(PORT)
