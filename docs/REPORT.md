# Project Report

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · [Benchmarks](BENCHMARKS.md) · [Testing](TESTING.md) · [SRS](SRS.md) · **Report** · [Demo](DEMO.md) · [Roadmap](ROADMAP.md) · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

**options-engine: a multithreaded Monte Carlo options pricing platform**
UCS503 Software Engineering Lab · Thapar Institute · Batch 3Q12, Semester 5, 2026–27

---

## Abstract

options-engine prices European call and put options by Monte Carlo
simulation, a technique that averages an option's payoff over millions of
simulated futures. The engine is written in C++17, splits the work across
CPU threads, and reports every price with a standard error, a 95%
confidence interval and the option's delta. It is validated against the
exact Black-Scholes formula. On the benchmark machine (2 cores / 4 threads)
it prices 10 million paths in 234 ms, a 2.91x speedup over one thread, and
its measured error matches theory: the 50-seed RMSE is 0.1084 at 1 million
paths against a predicted 0.108. Antithetic variates reduce the variance by
1.3x to 26x depending on the contract, while halving the run time. A
dependency-free Node.js backend queues jobs, runs the engine safely and
stores history; a web frontend serves three roles (analyst, risk manager,
admin) with role checks enforced on the server. 31 automated tests run on
Linux and macOS on every push.

---

## Contents

1. [Introduction](#1-introduction)
2. [Background](#2-background)
3. [System design](#3-system-design)
4. [Implementation](#4-implementation)
5. [Results](#5-results)
6. [Testing](#6-testing)
7. [Software engineering process](#7-software-engineering-process)
8. [Limitations and future work](#8-limitations-and-future-work)
9. [Conclusion](#9-conclusion)
10. [References](#10-references)

---

## 1. Introduction

### 1.1 Motivation

Banks and trading desks price millions of option contracts every day. Only
the simplest contracts have an exact formula; everything else is priced by
simulation, which is slow, because the error of a simulation falls only
with the square root of its size. Making simulation **fast** (parallel
hardware) and **efficient** (fewer paths for the same accuracy) is a core
problem of computational finance.

### 1.2 Objectives

1. Build a Monte Carlo pricer for European options in C++ and prove it
   correct against Black-Scholes.
2. Parallelise it with threads and measure the speedup honestly on one
   fixed machine.
3. Report an error bar with every price, and show that it is truthful.
4. Add the option's delta and a variance reduction technique.
5. Wrap the engine in a multi-user platform: a job queue, sign-in, roles,
   saved history and dashboards.
6. Follow a disciplined process: version control, documented issues,
   reproducible benchmarks, automated tests.

### 1.3 Scope

European calls and puts under the Black-Scholes model, on one machine. All
options on India's NSE are European-style, so this covers every real
contract on that exchange. American and exotic options, live market data
and real trading are out of scope.

---

## 2. Background

### 2.1 The model

Under the risk-neutral Black-Scholes model, the share price at expiry is

$$S_T = S \cdot \exp\left(\left(r - \tfrac{1}{2}v^2\right)T + v\sqrt{T}\,Z\right), \qquad Z \sim N(0,1)$$

and an option's price is its expected payoff, discounted:

$$\text{price} = e^{-rT}\,\mathbb{E}[\text{payoff}(S_T)], \qquad \text{payoff} = \max(S_T-K,0) \text{ (call)}, \quad \max(K-S_T,0) \text{ (put)}.$$

### 2.2 Black-Scholes: the answer key

For European options the expectation has a closed form:

$$C = S\,N(d_1) - K e^{-rT} N(d_2), \qquad P = K e^{-rT} N(-d_2) - S\,N(-d_1)$$

$$d_1 = \frac{\ln(S/K) + (r + \tfrac{1}{2}v^2)T}{v\sqrt{T}}, \qquad d_2 = d_1 - v\sqrt{T}.$$

For the reference contract (S=1400, K=1500, T=0.25, r=0.06, v=0.30) the
call is worth **52.6884**. Every simulation in this project is checked
against this number.

### 2.3 Monte Carlo and its error

Draw n independent values of Z, compute each payoff $X_i$, and average:

$$\hat{p} = e^{-rT}\,\frac{1}{n}\sum_{i=1}^{n} X_i, \qquad \text{SE} = e^{-rT}\,\frac{\sigma_X}{\sqrt{n}}, \qquad \sigma_X^2 = \overline{X^2} - \bar{X}^2.$$

The error falls like $1/\sqrt{n}$: **100 times more paths for 10 times
more accuracy.** This is why speed and variance reduction both matter.

### 2.4 Delta (pathwise method)

Delta is $\partial\,\text{price}/\partial S$. Because $S_T = S \cdot g$ with
growth factor $g$, a call's payoff changes by $g$ per unit of S when it
finishes in the money, and by 0 otherwise (−g for a put that finishes in the money). Averaging
these alongside the payoffs gives delta from the same simulation at almost no
extra cost.

### 2.5 Antithetic variates

If Z is standard normal, so is −Z. Pairing each path with its mirror
image and averaging the two payoffs gives an unbiased estimate whose
variance is

$$\operatorname{Var}\left(\tfrac{X^+ + X^-}{2}\right) = \tfrac{1}{2}\left(\operatorname{Var}X + \operatorname{Cov}(X^+, X^-)\right).$$

When the payoff rises steadily with Z, $X^+$ and $X^-$ are negatively
correlated and the covariance cancels much of the variance. The two paths
of a pair are **not independent**, so the standard error must be computed
over the n/2 pair averages, not the n paths.

---

## 3. System design

### 3.1 Architecture

```mermaid
flowchart LR
    subgraph Browser
        UI["frontend/<br/>app.html · app.js · api.js"]
    end
    subgraph Server["Node.js backend"]
        API["server.js<br/>routes · auth · job queue"]
        U["users.js<br/>scrypt accounts"]
        ST["store.js<br/>atomic JSON files"]
    end
    ENG["C++ engine<br/>./pricer"]
    D[("data/<br/>jobs · settings · users")]

    UI -- "HTTP + JSON<br/>Bearer token" --> API
    API --> U
    API --> ST --> D
    API -- "execFile(argv)" --> ENG
    ENG -- "one JSON line" --> API
```

Three layers with one narrow contract between each pair:

| Boundary | Contract |
|---|---|
| Browser ↔ backend | the REST API and the job object (`docs/INTERFACE.md`) |
| Backend ↔ engine | command-line arguments in, one JSON line out |
| Backend ↔ disk | three JSON files, written atomically |

Because the engine only speaks through its command line, it can be built,
tested and benchmarked completely on its own, and the backend can be tested
against the real engine without a browser.

### 3.2 Job lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued: POST /jobs (validated)
    queued --> running: engine free, oldest first
    queued --> failed: cancelled
    running --> done: engine printed JSON
    running --> failed: engine error / cancelled / server stopped
    done --> [*]
    failed --> [*]
```

### 3.3 Key design decisions

| Decision | Reason |
|---|---|
| Engine in C++, platform in Node.js | the hot loop runs ~10⁷ times per job and needs native speed; the platform is I/O-bound and benefits from a simple event loop |
| Engine as a separate process | a crash or runaway job cannot take down the server; cancelling = killing the process; the engine stays independently testable |
| One job at a time | each job already uses every CPU thread; running several in parallel would only make all of them slower and their timings meaningless |
| Threads add **raw sums**, not prices | threads may have different path counts; adding sums and sums of squares gives exactly the single-threaded formula, so the error is independent of the thread count |
| One seed per thread (`base + t`) | no shared generator, no locks, reproducible results |
| Seed = job number | every job is independent, yet any result can be reproduced from the command line |
| No third-party packages | nothing to install, nothing to audit, nothing to break |

---

## 4. Implementation

### 4.1 Engine (`src/pricer.cpp`, C++17)

| Function | Role |
|---|---|
| `black_scholes`, `black_scholes_delta` | exact price and delta (§2.2) |
| `one_path` | one simulated path: payoff and pathwise delta |
| `simulate_chunk` | loops over samples with its own `std::mt19937`; plain or antithetic; returns sum, sum of squares, sum of deltas |
| `monte_carlo_call` | single-threaded: one chunk |
| `monte_carlo_call_mt` | splits samples across `std::thread`s, the last thread takes the remainder, joins all, adds the totals |
| `finish` | turns totals into price, standard error and delta (shared by both pricers) |
| `parse_whole`, `parse_decimal` | strict input parsing: rejects `8abc`, `0.25abc`, `nan`, `inf`, negatives, overflow |
| `main` | options, four output modes (report, `--bench`, `--json`, `--exact`) |

The loop-invariant terms (drift and $v\sqrt{T}$) are computed once per
chunk. This change was checked to give bit-for-bit the same output as
before.

### 4.2 Backend (`backend/`, Node.js, built-in modules only)

- **`server.js`**: 11 REST endpoints, the job queue, role checks, static
  file serving with path-traversal protection, graceful shutdown that stops
  a running engine.
- **`users.js`**: accounts with salted **scrypt** hashes, constant-time
  comparison, a command line to add, list and remove accounts, and shared
  team accounts distributed as hashes only.
- **`store.js`**: JSON persistence with write-to-temp-then-rename, and
  corrupt files moved aside instead of overwritten.

The engine is started with `execFile` and an **argument list**, never a
shell string, so user input can never be executed as a command. Every
parameter is validated on the server and again by the engine.

### 4.3 Frontend (`frontend/`, HTML, CSS and plain JavaScript)

- **Landing page** with a live geometric-Brownian-motion animation and the
  measured benchmarks.
- **Pricing form** with live validation and a preview of the Black-Scholes
  price, delta, payoff diagram, estimated run time and expected error bar
  (from a quick in-browser variance estimate) before submitting.
- **Job queue** polling the backend, with cancel buttons and a detailed
  result drawer.
- **Dashboard** with a log-log convergence chart (measured points on the
  theoretical 1/√n line, plus every live job), timing bars and key figures.
- **Admin page** for engine settings and the account list.
- **Mock mode**: opened as a file, the same Monte Carlo runs in a Web
  Worker, so the interface can be shown without the backend.

---

## 5. Results

All official timings: HP Pavilion, Linux, Intel i3-6100U (2 cores / 4
threads), `g++ -O2`, 10 million paths, median of 7 runs. Accuracy results
do not depend on the machine. Full data: `docs/BENCHMARKS.md`.

### 5.1 Thread scaling

| Threads | Median time | Speedup |
|---|---|---|
| 1 | 681.8 ms | 1.00x |
| 2 | 342.4 ms | **1.99x** |
| 4 | 234.5 ms | **2.91x** |
| 8 | 245.4 ms | 2.78x |

Near-perfect scaling on the 2 physical cores; hyperthreading adds a further
46%; more threads than logical CPUs gives nothing.

### 5.2 Accuracy

| Paths | 50-seed RMSE | Theory | Single-run SE |
|---|---|---|---|
| 1,000,000 | 0.1084 | 0.108 | 0.108 |
| 10,000,000 | 0.0379 | 0.034 | 0.034 |

The error fell 2.86x for 10x more paths (theory 3.16x, within the ±10%
uncertainty of a 50-seed estimate). The single-run standard error matches
the real spread across seeds, so **one run gives an honest error bar**.
Prices for five contracts (calls and puts, including a negative rate) all
fall inside their 95% intervals, and Monte Carlo deltas agree with
Black-Scholes to about 4 decimal places.

### 5.3 Antithetic variates

| Contract | Variance ratio at equal paths |
|---|---|
| Deep in-the-money call (S=2000) | **25.8x** |
| Reference put | **4.6x** |
| At-the-money put (S=100, K=105) | 2.4x |
| Reference call | 1.3x |
| Far out-of-the-money call (S=1000) | 0.99x |

The gain is largest where the payoff is nearly linear in Z and vanishes
where only rare tail paths pay, exactly as the theory in §2.5 predicts.
Antithetic runs also took 0.53x the time on the development machine,
because they draw half as many random numbers. That suggests random number
generation dominates the cost of a path, a lead for future optimisation.

---

## 6. Testing

31 automated tests (`node --test tests/`, details in `docs/TESTING.md`):

- **18 engine tests**: exact values against published results, put-call
  parity, Monte Carlo within 4 standard errors, 1/√n convergence,
  reproducibility, a regression lock on the recorded benchmark prices,
  thread-count independence, antithetic correctness including a 40-seed
  check that its error bar is honest, output formats, and 17 kinds of bad
  input.
- **13 backend tests** against a real server and engine: sign-in, 401/403
  on every protected endpoint, path traversal, job execution, validation of
  11 bad inputs, cancelling a running job, settings persistence, and that
  passwords never reach disk.

The frontend was tested end to end in headless Chrome in both backend and
mock modes. **GitHub Actions** builds with `-Wall -Wextra -Werror` and runs
every test on Ubuntu (GCC) and macOS (Clang) for each push.

---

## 7. Software engineering process

### 7.1 Workflow

- **Git and GitHub** with feature branches (`multithreading`, `std-error`,
  `engine-inputs`, `backend`, `platform-finish`, ...) merged into `main`
  through pull requests.
- **Issue log** (`docs/ISSUES.md`): every problem dated, investigated and
  closed with evidence, including corrections of our own earlier claims.
- **Roadmap** (`docs/ROADMAP.md`) and **progress log**
  (`docs/PROGRESS.md`) kept current with each merge.
- **Reproducible measurement**: benchmark and convergence scripts that
  record the machine, commit and build flags with every result.

### 7.2 Timeline

| Date (2026) | Milestone |
|---|---|
| 18 Aug | Repository; Black-Scholes implemented and verified (52.6884) |
| 26 Aug | Single-threaded Monte Carlo; first timing (810 ms, historical) |
| 15 Sep | First issues logged: no error bar; C++ vs JS speed question |
| 1 Nov | Frontend starter; path loop extracted into `simulate_chunk` |
| 3–4 Nov | Multithreaded pricer; command-line options; benchmark and convergence scripts; official Pavilion results |
| 8 Nov | Standard error returned by the engine |
| 11–12 Nov | Contract inputs, puts, JSON output |
| 13 Nov | Delta; Node.js backend; sign-in, roles, persistence, cancelling |
| 30 Nov | Antithetic variates; 30 automated tests; CI; documentation |

### 7.3 Lessons

- **Measure, don't assume.** An early claim that 10x more paths cut the
  error 36x came from one lucky run; a 50-seed study replaced it
  (ISSUES 1a). A Mac timing turned out to come from an unoptimised build
  (ISSUES 8). Both corrections are kept in the record.
- **One machine for official numbers.** Mixing machines made early
  comparisons meaningless; all official speed figures now come from one
  laptop, with the build flags recorded.
- **Narrow interfaces pay off.** Because the engine only talks through
  its command line and one JSON line, the backend and frontend were built
  and tested without touching the engine's internals.

---

## 8. Limitations and future work

| Limitation | Next step |
|---|---|
| Antithetic timing not yet measured on the official machine | `ANTITHETIC=1 scripts/benchmark.sh` on the Pavilion |
| `std::normal_distribution` + `std::mt19937` may be the bottleneck | profile with `perf stat`; try Box-Muller with a faster generator (xorshift / PCG) |
| Scalar code only | measure `-O3 -march=native`; time-limited AVX2 SIMD |
| European options only | path-dependent options (Asian, barrier) would reuse the threaded framework; American options need regression methods (Longstaff-Schwartz) |
| One variance reduction technique | control variates (using the known Black-Scholes price), quasi-random Sobol sequences |
| Local, single-machine deployment; sessions in memory; no HTTPS | a reverse proxy with TLS, persistent sessions and a job database for multi-user deployment |

---

## 9. Conclusion

options-engine meets its objectives. The engine is **correct** (verified
against an exact formula, put-call parity and 50-seed error studies),
**fast** (2.91x on a 2-core / 4-thread machine, 10M paths in 234 ms),
**honest** (every price carries a standard error that matches the real
spread of results) and **efficient** (antithetic variates cut the variance
up to 26x at half the cost). Around it sits a complete, secure,
dependency-free platform with roles, a job queue and persistent history,
covered by 31 automated tests running in CI on two operating systems.

---

## 10. References

1. F. Black and M. Scholes, "The Pricing of Options and Corporate
   Liabilities," *Journal of Political Economy*, 81(3), 1973.
2. J. C. Hull, *Options, Futures, and Other Derivatives*, Pearson.
3. P. Glasserman, *Monte Carlo Methods in Financial Engineering*,
   Springer, 2003. (Pathwise derivatives §7.2; antithetic variates §4.2.)
4. M. Matsumoto and T. Nishimura, "Mersenne Twister: a 623-dimensionally
   equidistributed uniform pseudo-random number generator," *ACM TOMACS*,
   8(1), 1998.
5. C. Percival, "Stronger Key Derivation via Sequential Memory-Hard
   Functions" (scrypt), 2009.
6. IEEE Std 830-1998, *Recommended Practice for Software Requirements
   Specifications*.
