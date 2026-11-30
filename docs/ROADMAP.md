# Roadmap

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · [Benchmarks](BENCHMARKS.md) · [Testing](TESTING.md) · [SRS](SRS.md) · [Report](REPORT.md) · [Demo](DEMO.md) · **Roadmap** · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

Pricing engine stages, in order. Official speed numbers come from the
HP Pavilion (Linux, i3-6100U, 2 cores / 4 threads) only.


## Finished

- [x] Black-Scholes reference price (18 Aug 2026)
- [x] Single-threaded Monte Carlo pricer (26 Aug 2026)
- [x] Multithreading with `std::thread`, benchmarked on the Pavilion
      (finished 4 Nov 2026). **This was planned for October 2026 and
      slipped into November.**
- [x] Multi-seed convergence study (4 Nov 2026)

## Next, in this order

1. [ ] **Compare JS and C++ on the same Linux machine.** The claim that the
       JS Web Worker is faster (ISSUES #2) is unproven until both run on
       the Pavilion with the same path count.
2. [ ] **Profile with `perf stat`** on the Pavilion to see where the time
       goes (random numbers, `exp`, or something else).
3. [ ] **Replace the normal/RNG generation** (`std::normal_distribution` /
       `std::mt19937`) only if the profile shows it is the bottleneck.
       Re-baseline afterwards.
4. [ ] **Measure `-O3 -march=native`** against `-O2`.
5. [ ] **Hand-written AVX2 SIMD**, Linux only, time-limited. Stop at the
       time limit even if it is unfinished.

## Must not slip because of SIMD

- [x] **Delta** (option sensitivity), which the frontend expects in its
      results (pathwise method, done 13 Nov 2026).
- [x] **Antithetic variates** (variance reduction, `--antithetic`, done
      30 Nov 2026). Error and timing results in `BENCHMARKS.md`; Pavilion
      timing still to do.

These are needed features. SIMD is an optimisation and comes second if
time runs short.

## Also open

- [x] Engine returns the standard error with the price (ISSUES #1, done
      8 Nov 2026; Pavilion timing still to be re-measured).
- [x] Engine takes the contract inputs instead of the fixed reference
      contract, and prices puts as well as calls (ISSUES #4, done
      11 Nov 2026).

## Backend and frontend

1. [x] Engine prints a JSON line for the backend (`--json`, 12 Nov 2026).
2. [x] Node.js backend with the endpoints in `frontend/js/api.js`
       (`POST /jobs`, `GET /jobs`, `GET /jobs/:id`, `DELETE /jobs/:id`,
       `GET /health`), running `./pricer` (13 Nov 2026).
3. [x] Frontend points at the backend; outdated claims fixed (ISSUES #5,
       13 Nov 2026).
4. [x] Saved job history, settings and accounts (`data/`), sign-in with
       roles checked by the server, cancelling a running job, admin page
       working against the server (13 Nov 2026).
5. [x] Antithetic variates selectable on the pricing form, passed through
       the backend, shown in the queue and result drawer (30 Nov 2026).

## Quality and submission

- [x] Automated tests: 30 tests for the engine and the backend API
      (`node --test tests/`, 30 Nov 2026). See `TESTING.md`.
- [x] Continuous integration: every push builds the engine with warnings
      as errors and runs the tests on Linux and macOS (GitHub Actions).
- [x] `Makefile` with `make`, `make test`, `make run`.
- [x] Software requirements specification (`SRS.md`), project report
      (`REPORT.md`) and demo script (`DEMO.md`).
- [ ] Re-run `scripts/benchmark.sh` (plain and `ANTITHETIC=1`) on the
      Pavilion and update the official tables.

These come before the speed work above, which needs the Pavilion
(currently unavailable).
