# Software Requirements Specification

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · [Benchmarks](BENCHMARKS.md) · [Testing](TESTING.md) · **SRS** · [Report](REPORT.md) · [Demo](DEMO.md) · [Roadmap](ROADMAP.md) · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

**options-engine: Options Pricing and Risk Analytics Platform**
UCS503 Software Engineering Lab · Version 1.0 · 30 November 2026

Structure follows IEEE 830 / ISO/IEC/IEEE 29148. Every requirement has an
ID, and the [traceability matrix](#5-traceability-matrix) maps each one to
the code that implements it and the test that verifies it.

## Contents

1. [Introduction](#1-introduction)
2. [Overall description](#2-overall-description)
3. [Functional requirements](#3-functional-requirements)
4. [Non-functional requirements](#4-non-functional-requirements)
5. [Traceability matrix](#5-traceability-matrix)

---

## 1. Introduction

### 1.1 Purpose

This document specifies what options-engine must do and how well it must
do it. It is written for the development team, the course evaluators, and
anyone extending the system.

### 1.2 Scope

options-engine prices **European call and put options**. Its core is a
multithreaded **Monte Carlo** engine written in C++, validated against the
exact **Black-Scholes** formula. A Node.js backend queues pricing jobs and
runs the engine; a web frontend lets three kinds of users submit jobs,
follow them and analyse results.

Out of scope: American or exotic options, live market data, real trading,
deployment on the public internet.

### 1.3 Definitions

| Term | Meaning |
|---|---|
| S, K, T, r, v | share price now, strike price, years to expiry, risk-free rate, volatility |
| Call / put | the right to buy / sell the share at K on the expiry date |
| European option | can be exercised only on the expiry date |
| Monte Carlo (MC) | estimating the price by averaging the discounted payoff over many simulated futures ("paths") |
| Black-Scholes (BS) | the exact closed-form price of a European option under the same model |
| Standard error (SE) | the standard deviation of the MC estimate; 95% interval = price ± 1.96 SE |
| Delta | the change in option price per 1 unit change in S |
| Antithetic variates | variance reduction: each random draw z is used for two paths, z and −z |
| Reference contract | S=1400, K=1500, T=0.25, r=0.06, v=0.30, call; exact price 52.6884 |
| Pavilion | the official benchmark machine: HP Pavilion, Linux, Intel i3-6100U, 2 cores / 4 threads |

### 1.4 References

- `docs/INTERFACE.md`: engine command line, JSON format, HTTP API
- `docs/BENCHMARKS.md`: measured speed and accuracy
- `docs/TESTING.md`: test plan and results
- J. C. Hull, *Options, Futures, and Other Derivatives*: Black-Scholes and
  the textbook contract used in tests
- P. Glasserman, *Monte Carlo Methods in Financial Engineering*: pathwise
  delta and antithetic variates

---

## 2. Overall description

### 2.1 Product perspective

A self-contained system of three layers running on one computer:

```
Browser (frontend/)  ──HTTP/JSON──▶  Node.js backend  ──argv──▶  C++ engine (./pricer)
                     ◀────────────   (queue, auth,     ◀─stdout─  (one JSON line)
                                      storage in data/)
```

### 2.2 Product functions

- Price a European call or put by Monte Carlo (optionally with antithetic
  variates) or exactly by Black-Scholes.
- Report every Monte Carlo price with its standard error, 95% interval and
  delta, next to the exact Black-Scholes values.
- Split the simulation across a configurable number of threads.
- Queue jobs, run them in order, cancel them, and keep their history.
- Sign users in and restrict what they can do by role.
- Show dashboards of accuracy and timing.

### 2.3 User classes

| Role | Description | Can |
|---|---|---|
| Analyst | prices contracts | submit, view and cancel jobs; dashboard |
| Risk manager | reviews results | view jobs and dashboard (read only) |
| Admin | runs the platform | everything, plus engine settings and the account list |

### 2.4 Operating environment

- C++17 compiler (GCC or Clang) with POSIX threads.
- Node.js 18 or newer; no third-party packages.
- A modern browser (Chrome, Firefox, Safari, Edge).
- Linux or macOS; Windows through WSL.

### 2.5 Constraints

- Official performance figures come only from the Pavilion.
- The engine must be built with `-O2`; unoptimised builds are 2.3 to 3.3x
  slower and their timings are invalid.
- No external libraries in the engine or the backend.

### 2.6 Assumptions

- The share price follows geometric Brownian motion with constant r and v
  (the Black-Scholes model).
- The platform runs on a trusted local machine; it is not hardened for the
  public internet (no HTTPS, sessions in memory).

---

## 3. Functional requirements

Priority: **M** = must, **S** = should.

### 3.1 Pricing engine

| ID | Requirement | Pri |
|---|---|---|
| FR-E1 | The engine shall compute the exact Black-Scholes price and delta of a European call or put. | M |
| FR-E2 | The engine shall estimate the price by Monte Carlo with a user-chosen number of paths (default 10,000,000). | M |
| FR-E3 | The engine shall split the paths across a user-chosen number of threads (1 or more), each with its own random generator seeded `base seed + thread number`. | M |
| FR-E4 | The engine shall report the standard error and the 95% interval of every Monte Carlo price. | M |
| FR-E5 | The engine shall estimate delta by the pathwise method in the same simulation. | M |
| FR-E6 | The engine shall accept S, K, T, r, v, the option type, the path count and the seed on the command line, with the reference contract as the default. | M |
| FR-E7 | The engine shall offer antithetic variates, computing the standard error over pairs, not paths. | S |
| FR-E8 | The engine shall print one JSON line for the backend (`--json`, `--exact`), one line for benchmarks (`--bench`), and a readable report otherwise. | M |
| FR-E9 | The engine shall reject invalid input (non-numbers, trailing text, NaN, infinity, out-of-range values, unknown options) with a usage message and exit code 1. | M |
| FR-E10 | The same inputs and seed shall always give the same result. | M |

### 3.2 Backend

| ID | Requirement | Pri |
|---|---|---|
| FR-B1 | The backend shall let users sign in with a username and password and give them a session token. | M |
| FR-B2 | The backend shall check the user's role on every request and refuse unauthorised ones (401 not signed in, 403 wrong role). | M |
| FR-B3 | The backend shall validate job parameters and refuse invalid ones with a clear message (400). | M |
| FR-B4 | The backend shall queue jobs and run them one at a time, oldest first. | M |
| FR-B5 | The backend shall give each Monte Carlo job its own seed and record it, so any result can be reproduced. | S |
| FR-B6 | The backend shall let analysts and admins cancel a queued or running job; a running engine process shall be stopped. | M |
| FR-B7 | The backend shall save job history, settings and accounts to disk and reload them on start. | M |
| FR-B8 | Admins shall be able to view and change the engine thread count and the path cap. | M |
| FR-B9 | The backend shall serve the frontend files, and no file outside the frontend folder. | M |
| FR-B10 | The backend shall report its health and whether the engine is built, without sign-in. | S |

### 3.3 Frontend

| ID | Requirement | Pri |
|---|---|---|
| FR-F1 | The pricing form shall validate inputs as they are typed and show the Black-Scholes price, delta, payoff chart, estimated time and expected error bar before submitting. | M |
| FR-F2 | The job queue shall update by itself and show status, price, error, delta and time for each job. | M |
| FR-F3 | The result view shall show the 95% interval, delta, paths, variance reduction, seed, threads, and the difference from Black-Scholes. | M |
| FR-F4 | The dashboard shall show a convergence chart, timing chart, key figures and recent results. | M |
| FR-F5 | Each role shall see only the pages it may use. | M |
| FR-F6 | Opened as a plain file, the platform shall still work using an in-browser mock engine. | S |

---

## 4. Non-functional requirements

| ID | Category | Requirement | Measured |
|---|---|---|---|
| NFR-1 | Accuracy | Monte Carlo prices shall agree with Black-Scholes within their 95% interval about 95% of the time; the reported SE shall match the spread over many seeds. | 50-seed RMSE 0.1084 vs SE 0.108 (1M paths) |
| NFR-2 | Convergence | Error shall fall like 1/√n. | 2.86x for 10x paths (theory 3.16x) |
| NFR-3 | Performance | 10M paths shall take under 1 second on the Pavilion with 4 threads. | 234 ms |
| NFR-4 | Scalability | Speedup shall be close to linear up to the number of physical cores. | 1.99x on 2 cores |
| NFR-5 | Responsiveness | The preview shall update as the user types; Black-Scholes jobs shall be instant. | preview on every keystroke; `--exact` in well under 1 ms |
| NFR-6 | Security | Passwords shall never be stored or logged in plain text. | salted scrypt hashes |
| NFR-7 | Security | No user input shall ever be interpreted by a shell. | `execFile` with an argument list |
| NFR-8 | Security | Failed sign-ins shall be slowed to make guessing expensive; password checks shall take constant time. | 400 ms delay; `timingSafeEqual` |
| NFR-9 | Reliability | A crash during a save shall never leave a corrupt data file; an unreadable file shall be kept aside, not overwritten. | write-then-rename |
| NFR-10 | Reliability | One bad request or a failed engine run shall not stop the server. | job marked failed, server continues |
| NFR-11 | Portability | The system shall build and pass its tests on Linux (GCC) and macOS (Clang). | CI on both |
| NFR-12 | Maintainability | No third-party dependencies; every change shall be tested automatically. | 31 tests in CI |
| NFR-13 | Usability | Every error shown to the user shall say what is wrong and how to fix it. | form and API messages |

---

## 5. Traceability matrix

| Requirement | Implemented in | Verified by |
|---|---|---|
| FR-E1 | `black_scholes`, `black_scholes_delta` (`src/pricer.cpp`) | E1, E2, E3 |
| FR-E2 | `simulate_chunk`, `finish` | E4, E5, E7 |
| FR-E3 | `monte_carlo_call_mt` | E8, E9, `scripts/benchmark.sh` |
| FR-E4 | `finish` | E4, E5, E8, `scripts/convergence.sh` |
| FR-E5 | `one_path` (pathwise delta) | E3, E4, E10 |
| FR-E6 | `main` argument loop, `parse_decimal`, `parse_whole` | E2, E3, E4, E17 |
| FR-E7 | `simulate_chunk` (`antithetic`), `main` | E10, E11, E12 |
| FR-E8 | `main` output modes | E13, E14, E15 |
| FR-E9 | `parse_whole`, `parse_decimal`, `print_usage` | E16, E11 |
| FR-E10 | per-thread seeding | E6, E7 |
| FR-B1 | `users.verify`, `POST /login` | B3, B5, B13 |
| FR-B2 | `whoIs`, `can()` in `backend/server.js` | B4, B6 |
| FR-B3 | `checkParams` | B9 |
| FR-B4 | `createJob`, `runNext` | B7, B8 |
| FR-B5 | `createJob` (seed = job number), `toArgs` | B7 |
| FR-B6 | `cancelJob` | B10 |
| FR-B7 | `backend/store.js` | B11, B12 |
| FR-B8 | `GET/PUT /admin/settings`, `checkSettings` | B11 |
| FR-B9 | `serveFrontend` | B2 |
| FR-B10 | `GET /health` | B1 |
| FR-F1 to FR-F6 | `frontend/js/app.js`, `frontend/js/api.js` | browser tests in `TESTING.md`, `SETUP.md` §7 |
| NFR-1, NFR-2 | engine | E4, E5, E12, `BENCHMARKS.md` |
| NFR-3, NFR-4 | engine | `BENCHMARKS.md` (Pavilion) |
| NFR-6, NFR-8 | `backend/users.js` | B12, code review |
| NFR-7 | `runPricer` | code review, B9 |
| NFR-9 | `backend/store.js` | B11, B12 |
| NFR-10 | `server.js` request wrapper, `runPricer` | B9, B10 |
| NFR-11, NFR-12 | `.github/workflows/ci.yml` | CI |
