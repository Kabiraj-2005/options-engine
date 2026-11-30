<div align="center">

# options-engine

### Billions of futures. One price.

A multithreaded **Monte Carlo options pricing engine** in C++, validated against
the exact Black-Scholes formula, inside a complete web platform with a job
queue, sign-in, roles and dashboards.

![C++17](https://img.shields.io/badge/C%2B%2B-17-00599C?logo=cplusplus&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=nodedotjs&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-none-brightgreen)
![Tests](https://img.shields.io/badge/tests-30%20passing-brightgreen)
![Platforms](https://img.shields.io/badge/CI-Linux%20%7C%20macOS-lightgrey)

*UCS503 Software Engineering Lab · Thapar Institute · Batch 3Q12, Semester 5, 2026–27*

[Quick start](#quick-start) · [Results](#results) · [How it works](#how-it-works) · [Engine CLI](#the-engine-on-its-own) · [Testing](#testing) · [Docs](#documentation)

</div>

---

## Highlights

| | |
|---|---|
| ⚡ **Fast** | 10 million paths in **234 ms** on a 2-core / 4-thread laptop: **2.91x** faster than one thread |
| 🎯 **Correct** | every price checked against exact Black-Scholes (**52.6884**); 50-seed error **0.1084** vs. theory 0.108 |
| 📏 **Honest** | every price comes with its standard error, 95% interval and delta, and the error bar matches the real spread of results |
| 🪞 **Efficient** | antithetic variates cut variance up to **25.8x** at equal paths, and run in about half the time |
| 🔐 **Secure** | scrypt-hashed passwords, server-side role checks, no shell anywhere near user input |
| 🧪 **Tested** | 31 automated tests for the engine and the API, run in CI on Linux and macOS |
| 📦 **Zero dependencies** | `g++` and `node`. Nothing to `npm install` |

## Quick start

You need **g++** (or clang) and **Node.js 18+**.

```bash
git clone https://github.com/Kabiraj-2005/options-engine.git
cd options-engine
make            # builds ./pricer  (same as: g++ -std=c++17 -O2 -pthread src/pricer.cpp -o pricer)
make test       # 31 tests, about 2 seconds
make run        # starts the platform (same as: node backend/server.js)
```

Open **http://localhost:10241/app.html** and sign in with your
`<name>.analyst`, `<name>.risk` or `<name>.admin` account (passwords are
shared privately and never stored in git). First time on a new computer?
**[docs/SETUP.md](docs/SETUP.md)** walks through everything in 15 minutes,
on macOS, Linux or Windows (WSL).

> **No backend?** Open `frontend/app.html` directly as a file: the same Monte
> Carlo runs in your browser in a Web Worker, so every screen still works.

## Results

Official timings: HP Pavilion, Linux, Intel i3-6100U (2 cores / 4 threads),
`-O2`, 10M paths, median of 7 runs. Full data in
[docs/BENCHMARKS.md](docs/BENCHMARKS.md).

<table>
<tr><td valign="top">

**Thread scaling**

| Threads | Time | Speedup |
|:-:|--:|--:|
| 1 | 681.8 ms | 1.00x |
| 2 | 342.4 ms | **1.99x** |
| 4 | 234.5 ms | **2.91x** |
| 8 | 245.4 ms | 2.78x |

</td><td valign="top">

**Accuracy (50 seeds)**

| Paths | RMSE | Theory |
|--:|--:|--:|
| 1M | 0.1084 | 0.108 |
| 10M | 0.0379 | 0.034 |
| 1M, antithetic | 0.0903 | |
| 10M, antithetic | 0.0328 | |

</td><td valign="top">

**Antithetic variance cut**

| Contract | Gain |
|---|--:|
| Deep in the money call | **25.8x** |
| Reference put | **4.6x** |
| At the money put | 2.4x |
| Reference call | 1.3x |

</td></tr>
</table>

- **2 threads scale almost perfectly** on 2 physical cores; hyperthreading
  adds 46% more; 8 threads gain nothing on 4 logical CPUs.
- **Error falls like 1/√n**: 10x more paths gave 2.86x less error (theory
  3.16x).
- **Antithetic variates help most when the payoff is nearly linear in the
  random draw**, and not at all for far out-of-the-money options.

## How it works

```mermaid
flowchart LR
    B["🌐 Browser<br/><sub>pricing form · queue · dashboard · admin</sub>"]
    S["🟢 Node.js backend<br/><sub>auth · roles · job queue</sub>"]
    E["⚙️ C++ engine<br/><sub>./pricer --json</sub>"]
    D[("💾 data/<br/><sub>jobs · settings · users</sub>")]
    B -- "REST + JSON" --> S
    S -- "execFile(argv)" --> E
    E -- "one JSON line" --> S
    S <--> D
```

1. An **analyst** fills in the contract (S, K, T, r, v, paths). The page
   previews the exact price, delta, payoff, run time and expected error
   bar *before* anything is sent.
2. The **backend** checks the role and the inputs, queues the job and runs
   the engine, one job at a time, since each one already uses every core.
3. The **engine** splits the paths across threads. Each thread has its own
   random generator and its own result slot, so there are no locks. The
   totals are added after `join()`, then turned into price, standard error
   and delta.
4. The result, with its 95% interval and its distance from Black-Scholes,
   appears in the queue, and **risk managers** follow accuracy and timing on
   the dashboard.

<details>
<summary><b>The maths in four lines</b></summary>

$$S_T = S\,e^{(r-\frac{1}{2}v^2)T + v\sqrt{T}Z}, \quad Z\sim N(0,1)$$

$$\text{price} \approx e^{-rT}\frac{1}{n}\sum_{i=1}^n \max(S_T^{(i)}-K,\,0), \qquad \text{SE} = e^{-rT}\frac{\sigma}{\sqrt{n}}$$

$$\Delta \approx e^{-rT}\frac{1}{n}\sum_{i=1}^n \frac{S_T^{(i)}}{S}\,\mathbf{1}_{[S_T^{(i)}>K]} \quad\text{(pathwise)}$$

$$\text{antithetic: } \tfrac{1}{2}\big[f(Z)+f(-Z)\big] \text{ per sample, error over } n/2 \text{ pairs}$$

Explained in full in [docs/REPORT.md](docs/REPORT.md#2-background).
</details>

## The engine on its own

```bash
./pricer 4                                          # reference call, 4 threads, full report
./pricer 4 --S 100 --K 105 --T 1 --r 0.05 --v 0.2   # textbook contract (exact 8.0214)
./pricer 4 --put --antithetic                       # put with variance reduction
./pricer 4 --json --paths 1000000                   # one JSON line, as the backend uses it
./pricer 1 --exact                                  # Black-Scholes only, no simulation
```

```text
Paths: 10000000   Base seed: 42
Black-Scholes price (exact):      52.6884
Monte Carlo, single-threaded:     52.6928 +/- 0.0343   time 309.233 ms
Monte Carlo, multithreaded:       52.6983 +/- 0.0343   time 87.148 ms   (4 threads)
95% interval (multithreaded):     52.6311 to 52.7654
Delta (multithreaded):            0.3879   Black-Scholes delta: 0.3878
Speedup (this single run, not the official benchmark): 3.55x
```
<sub>Development MacBook; official timings above.</sub>

| Option | Meaning | Default |
|---|---|---|
| `<threads>` | number of threads (required) | |
| `--paths N` | simulated paths | 10,000,000 |
| `--seed N` | base seed; thread *t* uses *N + t* | 42 |
| `--S --K --T --r --v` | share price, strike, years, rate, volatility | 1400, 1500, 0.25, 0.06, 0.30 |
| `--put` | price a put instead of a call | call |
| `--antithetic` | antithetic variates (pairs `z`, `-z`) | off |
| `--json` / `--exact` / `--bench` | machine-readable output modes | human report |

Bad input (`0`, `abc`, `8abc`, `nan`, `inf`, unknown options, ...) prints
usage and exits with code 1. Full reference:
[docs/INTERFACE.md](docs/INTERFACE.md).

## The platform

| Role | Can |
|---|---|
| **Analyst** | price options (Monte Carlo, antithetic, or exact Black-Scholes), follow and cancel jobs |
| **Risk manager** | read-only: job history, result details, convergence and timing dashboard |
| **Admin** | everything, plus engine thread count, path cap and the account list |

Roles are enforced **on the server** for every request: hiding a button is
not the only protection. Job history, settings and accounts survive
restarts (`data/`, written atomically). A running job can be cancelled,
which stops the engine process at once.

## Testing

```bash
make test
```

```text
✔ Black-Scholes reference call is 52.6884
✔ put-call parity: call - put = S - K e^(-rT)
✔ Monte Carlo call and put land near Black-Scholes
✔ standard error shrinks like 1/sqrt(n)
✔ antithetic variates: multi-seed error is honest
✔ bad input prints usage and exits with code 1
✔ roles: risk cannot submit or cancel; only admin sees settings and users
✔ a running job can be cancelled; a finished one cannot
  ... 31 tests, 0 failures
```

18 engine tests (maths, statistics, thread split, regression, formats, input checking)
and 13 API tests against a real server and engine (auth, roles, jobs,
cancelling, persistence, path traversal). GitHub Actions builds with
`-Werror` and runs them on Ubuntu and macOS on every push. Plan and results:
[docs/TESTING.md](docs/TESTING.md).

Reproduce the published numbers:

```bash
scripts/benchmark.sh                  # thread scaling (official: Pavilion only)
scripts/convergence.sh                # 50-seed accuracy study
ANTITHETIC=1 scripts/convergence.sh   # same, with antithetic variates
```

## Project structure

```
options-engine/
├── src/pricer.cpp            C++ engine: Black-Scholes, Monte Carlo, threads, antithetic, CLI
├── backend/
│   ├── server.js             REST API, job queue, role checks, static files
│   ├── users.js              accounts: salted scrypt hashes, CLI
│   ├── store.js              atomic JSON persistence
│   └── seed-users.json       team accounts (hashes only)
├── frontend/
│   ├── index.html            landing page
│   ├── app.html              the platform
│   ├── js/                   api.js (client + mock engine), app.js, landing.js
│   └── css/styles.css
├── tests/                    engine.test.js, backend.test.js (node:test)
├── scripts/                  benchmark.sh, convergence.sh
├── docs/                     everything below
├── .github/workflows/ci.yml  build + test on Linux and macOS
└── Makefile
```

## Documentation

| Document | What's inside |
|---|---|
| 📘 [SETUP](docs/SETUP.md) | step-by-step install and first run, troubleshooting |
| 🔌 [INTERFACE](docs/INTERFACE.md) | engine options and JSON, every API endpoint, roles, stored data |
| 📊 [BENCHMARKS](docs/BENCHMARKS.md) | all speed and accuracy measurements, with method |
| 🧪 [TESTING](docs/TESTING.md) | test strategy, every test, CI, browser tests |
| 📋 [SRS](docs/SRS.md) | requirements specification with traceability matrix |
| 📝 [REPORT](docs/REPORT.md) | project report: background, design, results, process |
| 🎤 [DEMO](docs/DEMO.md) | 8-minute presentation script and likely questions |
| 🗺️ [ROADMAP](docs/ROADMAP.md) · ✅ [PROGRESS](docs/PROGRESS.md) · 🐞 [ISSUES](docs/ISSUES.md) | plan, dated history, known problems and their resolution |

## Build notes

Always build with **`-O2`**: unoptimised builds (such as the VS Code "Run"
button) are 2.3 to 3.3x slower and their timings are not valid. Official
numbers come only from the HP Pavilion, so every comparison is made on one
machine.

---

<div align="center">
<sub>An academic simulation tool. No real trades, no real money.</sub>
</div>
