# Testing

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · [Benchmarks](BENCHMARKS.md) · **Testing** · [SRS](SRS.md) · [Report](REPORT.md) · [Demo](DEMO.md) · [Roadmap](ROADMAP.md) · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

How options-engine is tested, what each test checks, and the results.

## Contents

- [Running the tests](#running-the-tests)
- [Strategy](#strategy)
- [Engine tests (18)](#engine-tests-18)
- [Backend tests (13)](#backend-tests-13)
- [Statistical validation](#statistical-validation)
- [Manual and browser testing](#manual-and-browser-testing)
- [Continuous integration](#continuous-integration)
- [Latest result](#latest-result)

## Running the tests

```bash
make test                 # build the engine, then run every test
# or, without make:
g++ -std=c++17 -O2 -pthread src/pricer.cpp -o pricer
node --test tests/
```

Nothing has to be installed: the tests use Node's built-in test runner
(`node:test`, Node 18 or newer) and run in about 1.5 seconds.

| File | Tests | What it drives |
|---|---|---|
| `tests/engine.test.js` | 17 | the compiled `./pricer`, through its command line |
| `tests/backend.test.js` | 13 | a real `backend/server.js`, through HTTP |

The backend tests start their own server on a free port, with an empty
data folder in the system's temp directory, so they never touch your
`data/` folder, your accounts or your job history.

## Strategy

Testing a Monte Carlo pricer has one difficulty: **the answer is random**.
A test cannot ask for "exactly 52.6884". The tests use three ideas
instead:

1. **An exact answer key.** For European options, Black-Scholes gives the
   exact price. Every Monte Carlo price is compared with it.
2. **The run's own error bar.** A correct engine lands within 4 standard
   errors of the exact price except about once in 15,000 runs. A wrong
   payoff, discount or drift misses by far more than that.
3. **Fixed seeds.** Every test run uses fixed seeds, so the random numbers,
   and so the results, are the same each time. A test never passes or
   fails by luck.

The test levels:

| Level | What | Where |
|---|---|---|
| Unit (maths) | Black-Scholes values, put-call parity, deltas | engine tests |
| Component | the engine binary: options, output formats, input checking | engine tests |
| Integration | backend + engine + file storage, through the HTTP API | backend tests |
| System | the full platform in a real browser | manual, see below |
| Statistical | error falls like 1/√n; reported error matches real spread | engine tests, `scripts/convergence.sh` |
| Regression | default prices unchanged since 4 Nov 2026 | engine tests |

## Engine tests (18)

| # | Test | Checks |
|---|---|---|
| E1 | Black-Scholes reference call is 52.6884 | the exact formula and delta (0.3878) for the reference contract |
| E2 | Black-Scholes textbook contract | call 8.0214 and put 7.9004 for S=100, K=105, T=1, r=5%, v=20% (Hull's textbook example) |
| E3 | put-call parity | call − put = S − K·e^(−rT) and call delta − put delta = 1, for three contracts including a negative rate |
| E4 | Monte Carlo lands near Black-Scholes | calls and puts on two contracts are within 4 standard errors; deltas within 0.005; the 95% interval contains the price |
| E5 | standard error shrinks like 1/√n | 100x more paths gives a 9–11x smaller error (theory: 10x) |
| E6 | same seed, same answer | reproducible runs; a different seed gives a different price |
| E7 | regression | `./pricer 1 --bench` still gives 52.6928 and `./pricer 4 --bench` 52.6983 ± 0.0343, as recorded in `BENCHMARKS.md` |
| E8 | error independent of threads | 1 and 4 threads report the same standard error |
| E9 | more threads than paths | 8 threads, 5 paths still gives a valid answer |
| E10 | antithetic: accurate and smaller error | within 4 standard errors, error at least 1.5x smaller for the reference put, delta still right |
| E11 | antithetic: path counts | 1,001 paths become 500 pairs (1,000 paths); 1 path is refused |
| E12 | antithetic: honest error | over 40 seeds, the real spread of prices matches the reported standard error (ratio 0.7–1.4). If the two paths of a pair were wrongly counted as independent, the reported error would be about √2 too small and this would fail |
| E13 | `--json` format | exactly one line, with every field the frontend reads |
| E14 | `--bench` format | exactly the line the benchmark scripts parse |
| E15 | human report | every line of the normal output is there |
| E16 | bad input | 17 bad command lines (`0`, `-1`, `abc`, `8abc`, `nan`, `inf`, `0.25abc`, missing values, unknown options, a number too big) all print usage to stderr, nothing to stdout, and exit with code 1 |
| E17 | interest rates | zero and negative rates are allowed |
| E18 | thread split | n=10 on 4 threads is split 2, 2, 2, 4 (the last thread takes the remainder): the 4-thread price equals the path-weighted average of 1-thread runs with seeds 7, 8, 9, 10 and 2, 2, 2, 4 paths |

## Backend tests (13)

| # | Test | Checks |
|---|---|---|
| B1 | health | `GET /health` works without signing in and reports the engine as built |
| B2 | file serving | the platform page is served; `..` tricks (plain and URL-encoded) and missing files give 404, so nothing outside `frontend/` can be read |
| B3 | wrong password | 401, no token |
| B4 | no token | every API endpoint answers 401 without a valid token |
| B5 | `GET /me` | returns the signed-in account |
| B6 | roles | a risk manager cannot submit or cancel (403); an analyst cannot see settings (403); the account list never contains salts or hashes |
| B7 | Monte Carlo job | a job runs on the real C++ engine, records who submitted it, uses the admin's thread count, and its price is within 4 standard errors |
| B8 | Black-Scholes and antithetic jobs | the `bs` method gives 130.3564 for the reference put; `vr: "antithetic"` reaches the engine and comes back in the result |
| B9 | bad params | 11 bad inputs (negative S, zero K, text T, missing r, unknown type, method or `vr`, too few, fractional or too many paths) each get 400 with a clear message; broken JSON and a body over 10 KB get 400 |
| B10 | cancelling | a running 100-million-path job is stopped at once and marked "Cancelled"; cancelling it again gives 409; an unknown job gives 404 |
| B11 | admin settings | invalid settings are refused; valid ones are saved to `settings.json` and the new path cap applies to new jobs |
| B12 | saved data | jobs are written to `jobs.json`; the password never appears in `users.json` |
| B13 | sign out | the token stops working |

## Statistical validation

Beyond the automated tests, two scripts measure accuracy over many seeds.
Results are in `BENCHMARKS.md`.

| Check | Result |
|---|---|
| 50-seed RMSE at 1M / 10M paths | 0.1084 / 0.0379, theory 0.108 / 0.034 |
| RMSE ratio for 10x more paths | 2.86x, theory √10 ≈ 3.16x |
| Single-run standard error vs. multi-seed RMSE | 0.108 vs 0.1084 (1M) |
| Antithetic 50-seed RMSE at 1M / 10M paths | 0.0903 / 0.0328 |
| Monte Carlo vs. Black-Scholes, 5 contracts, calls and puts | all inside their 95% interval |
| Monte Carlo delta vs. Black-Scholes delta | agree to about 4 decimal places at 10M paths |

Commands: `scripts/convergence.sh` and `ANTITHETIC=1 scripts/convergence.sh`.

## Manual and browser testing

The frontend was tested end to end in headless Chrome, driven through the
Chrome DevTools Protocol, against a real server and engine, and in the
in-browser mock mode (page opened as a file):

| Step | Expected | Real backend | Mock mode |
|---|---|---|---|
| Open `app.html` | sign-in form appears | ✔ | n/a (role drop-down) |
| Sign in as an analyst | name shown, pricing page open | ✔ | n/a |
| Preview, 1M paths, call | ±0.21 error bar, ~24 ms estimate | ✔ ±0.2145 | ✔ ±0.2102 |
| Switch to put + antithetic | error bar and time estimate shrink | ✔ ±0.1259, 13 ms | ✔ ±0.1257, 13 ms |
| Submit | job appears, runs, finishes | ✔ | ✔ |
| Queue row | marked "antithetic" with price, error, delta, time | ✔ | ✔ |
| Result drawer | 95% interval, "Antithetic (500,000 pairs)", seed, comparison with Black-Scholes | ✔ 130.3148 vs 130.3564, inside interval | ✔ |

The preview's predicted error bar (±0.1259) matched the engine's actual
one (±0.1257).

The checklist in `SETUP.md` §7 and the script in `DEMO.md` repeat the main
flows by hand: role limits, cancelling a running job, admin settings, and
history surviving a restart.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on every pull
request, on both **Ubuntu (GCC)** and **macOS (Clang)**:

1. build the engine with `-Wall -Wextra -Werror` (any compiler warning
   fails the build),
2. run a smoke test of the human-readable output,
3. run all 31 tests.

## Latest result

30 Nov 2026, MacBook Air M3, Node 26, Apple Clang 17:

```
ℹ tests 30
ℹ pass 30
ℹ fail 0
ℹ duration_ms ~1300
```

Run three times in a row with the same result.
