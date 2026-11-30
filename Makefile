# Short names for the common commands. Plain `make` builds the engine.
#   make          build ./pricer
#   make test     build, then run every test (engine + backend)
#   make run      build, then start the platform on http://localhost:10241
#   make bench    thread-scaling benchmark (official numbers: HP Pavilion only)
#   make converge multi-seed accuracy study
#   make clean    remove the built engine

CXX      = g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -pthread

.PHONY: all test run bench converge clean

all: pricer

pricer: src/pricer.cpp
	$(CXX) $(CXXFLAGS) src/pricer.cpp -o pricer

test: pricer
	node --test tests/

run: pricer
	node backend/server.js

bench:
	scripts/benchmark.sh

converge:
	scripts/convergence.sh

clean:
	rm -f pricer
