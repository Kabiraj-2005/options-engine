# Benchmarks

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · **Benchmarks** · [Testing](TESTING.md) · [SRS](SRS.md) · [Report](REPORT.md) · [Demo](DEMO.md) · [Roadmap](ROADMAP.md) · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

Reference inputs unless noted: S=1400, K=1500, T=0.25, r=0.06, v=0.30
Exact (Black-Scholes) price: **52.6884**

Official speed numbers come from the primary benchmark machine only:
HP Pavilion, Linux, Intel i3-6100U, **2 physical cores, 2 threads per core
(4 logical CPUs)**. Numbers from other machines are development checks and
are kept in a separate, clearly labelled section.

## Thread scaling (official)

Machine: HP Pavilion (i3-6100U, 2 cores / 4 threads), Linux.
Build: `g++ -std=c++17 -O2 -pthread`. Commit `77419a1`, 4 Nov 2026.
10,000,000 paths, 7 runs per thread count, median reported, time includes
thread creation. Produced by `scripts/benchmark.sh`. Thread `t` uses seed
`42 + t`.

| Threads | Median time | Speedup vs. 1 thread | Price | Absolute error |
|---|---|---|---|---|
| 1 | 681.787 ms | 1.00x | 52.6928 | 0.0044 |
| 2 | 342.396 ms | 1.99x | 52.6814 | 0.0070 |
| 4 | 234.451 ms | 2.91x | 52.6983 | 0.0099 |
| 8 | 245.393 ms | 2.78x | 52.6646 | 0.0238 |

What this shows:

- **2 threads scale almost perfectly** (1.99x) on the 2 physical cores.
- **4 threads add about 46%** over 2 threads (342.396 → 234.451 ms), using
  hyperthreading (2 threads per core). Why hyperthreading helps this much
  has not been measured yet.
- **8 threads give no gain** over 4: the machine has only 4 logical CPUs.
- Every price is within 52.6884 ± 0.07.

Speedups in this table are relative to the 1-thread median above, not to
the historical 810.05 ms figure below.

**Measured before the standard error was added** (8 Nov 2026). The hot
loop now also adds up each payoff squared. Its effect on these times has
not been measured on the Pavilion yet; rerun `scripts/benchmark.sh` there.

### Historical single-threaded baseline

| Version | Paths | Time | Date |
|---|---|---|---|
| Naive single-threaded, `-O2` (commit `b6f226c`) | 10,000,000 | 810.05 ms | 26 Aug 2026 |

This was one measurement with the original single-threaded code. The
1-thread time on 4 Nov 2026 is 681.787 ms. **The reason for the drop is
unknown** (it was not measured under the same conditions), so the two
figures should not be compared or divided.

## Accuracy

### Multi-seed convergence (closes the measurement part of ISSUES #1)

`scripts/convergence.sh`, 50 base seeds per path count (1000, 1004, ...,
4 threads, so no two runs share a thread seed), run 4 Nov 2026 on the
MacBook (`-O2`).

| Paths | Seeds | Mean price | Mean absolute error | RMSE |
|---|---|---|---|---|
| 1,000,000 | 50 | 52.7223 | 0.0869 | 0.1084 |
| 10,000,000 | 50 | 52.6923 | 0.0302 | 0.0379 |

- Theory (payoff standard deviation ~108): RMSE ~0.108 at 1M and ~0.034 at
  10M. Measured: **0.1084 and 0.0379**.
- RMSE fell by **2.86x** for 10x more paths; 1/√n predicts 3.16x. With 50
  seeds the RMSE itself is only known to about ±10%, so this is consistent
  with 1/√n but not a precise confirmation.
- The 1M mean (52.7223) is 0.034 above exact, about 2.2 standard errors.
  A recheck with 400 different seeds at 1M paths gave mean 52.6817 (bias
  -0.0067, 1.2 standard errors) and RMSE 0.1086, so the first bias looks
  like chance, not a systematic error.
- Accuracy does not depend on speed, so the Mac is fine for this. The
  Linux machine gave exactly the same prices as the Mac for the default
  seeds (table above), so the random numbers match across both machines
  for those cases.

### Standard error reported by the engine (8 Nov 2026)

Since 8 Nov 2026 the engine returns the standard error with each price
(ISSUES #1). Default seed 42, run on the MacBook (`-O2`); accuracy does not
depend on the machine.

| Paths | Threads | Price | Standard error | 95% interval | Contains 52.6884? |
|---|---|---|---|---|---|
| 1,000,000 | 1 | 52.8503 | 0.1087 | 52.6373 to 53.0634 | yes |
| 1,000,000 | 4 | 52.5970 | 0.1081 | 52.3851 to 52.8089 | yes |
| 10,000,000 | 1 | 52.6928 | 0.0343 | 52.6256 to 52.7599 | yes |
| 10,000,000 | 4 | 52.6983 | 0.0343 | 52.6311 to 52.7654 | yes |

- The single-run standard error (0.108 at 1M, 0.034 at 10M) matches the
  multi-seed RMSE above (0.1084, 0.0379), so one run now gives an honest
  error estimate.
- It does not depend on the thread count, because the threads' sums and
  sums of squares are added first and the error is computed once from the
  totals.
- Default prices are unchanged by this change (52.6928 / 52.6814 /
  52.6983 / 52.6646 for 1/2/4/8 threads).

### Other contracts and puts (11 Nov 2026)

Checks that Monte Carlo matches Black-Scholes away from the reference
contract. MacBook, `-O2`, 4 threads, seed 42, 10,000,000 paths unless
noted.

| Contract | Type | Black-Scholes | Monte Carlo | Inside 95% interval? |
|---|---|---|---|---|
| Reference (S=1400, K=1500, T=0.25, r=0.06, v=0.30) | put | 130.3564 | 130.3270 ± 0.0437 | yes |
| S=100, K=105, T=1, r=0.05, v=0.2 | call | 8.0214 | 8.0228 ± 0.0042 | yes |
| S=100, K=105, T=1, r=0.05, v=0.2 | put | 7.9004 | 7.8981 ± 0.0033 | yes |
| Reference with r=-0.01, T=2, v=0.5 | put | 473.0793 | 472.9838 ± 0.1368 | yes |
| Reference with S=2000 (1M paths) | put | 2.0821 | 2.0701 ± 0.0169 | yes |

The put prices also agree with put-call parity
(put = call − S + K·e^(−rT)).

### Delta (13 Nov 2026)

Pathwise Monte Carlo delta against the exact Black-Scholes delta. MacBook,
`-O2`, 4 threads, seed 42, 10,000,000 paths unless noted.

| Contract | Type | Black-Scholes delta | Monte Carlo delta |
|---|---|---|---|
| Reference (S=1400, K=1500, T=0.25, r=0.06, v=0.30) | call | 0.387840 | 0.387934 |
| Reference | put | -0.612160 | -0.612094 |
| S=100, K=105, T=1, r=0.05, v=0.2 | call | 0.542228 | 0.542258 |
| S=100, K=105, T=1, r=0.05, v=0.2 | put | -0.457772 | -0.457780 |
| Reference with S=2000 (1M paths) | call | 0.981820 | 0.981800 |

Call delta − put delta = 1 for the same contract, as theory says
(0.387934 + 0.612094 = 1.000028).

**Speed effect.** Delta adds one comparison and one addition per path. On
the MacBook (development only), 1 thread, 10M paths, 7 interleaved runs:
median 346.2 ms before and 336.2 ms after, so no slowdown was seen there.
Not yet measured on the Pavilion.

### Antithetic variates (30 Nov 2026)

`--antithetic` pairs every random draw `z` with its mirror image `-z` and
averages the two payoffs into one sample (see `docs/INTERFACE.md`). The
standard error is computed from the pair averages, so it stays honest even
though the two paths in a pair are not independent.

**Multi-seed accuracy.** `ANTITHETIC=1 scripts/convergence.sh`, same 50
seeds and 4 threads as the table above, MacBook (`-O2`):

| Paths | Antithetic | Mean price | Mean absolute error | RMSE |
|---|---|---|---|---|
| 1,000,000 | off | 52.7223 | 0.0869 | 0.1084 |
| 1,000,000 | **on** | 52.6848 | 0.0719 | **0.0903** |
| 10,000,000 | off | 52.6923 | 0.0302 | 0.0379 |
| 10,000,000 | **on** | 52.6870 | 0.0270 | **0.0328** |

The `off` rows reproduce the 4 Nov results exactly, so the change left the
normal pricer untouched.

**How much it helps depends on the contract.** Same number of paths
(10,000,000, or 1,000,000 where noted), 4 threads, seed 42. *Variance
ratio* = (plain standard error / antithetic standard error)², i.e. how many
times more plain paths would be needed for the same accuracy.

| Contract | Type | Black-Scholes | Plain | Antithetic | Variance ratio |
|---|---|---|---|---|---|
| Reference (S=1400, K=1500) | call | 52.6884 | 52.6983 ± 0.0343 | 52.6884 ± 0.0299 | 1.31 |
| Reference | put | 130.3564 | 130.3270 ± 0.0437 | 130.3541 ± 0.0203 | 4.64 |
| S=100, K=105, T=1, r=0.05, v=0.2 | call | 8.0214 | 8.0228 ± 0.0042 | 8.0203 ± 0.0033 | 1.59 |
| S=100, K=105, T=1, r=0.05, v=0.2 | put | 7.9004 | 7.8981 ± 0.0033 | 7.8991 ± 0.0021 | 2.38 |
| Reference with S=2000, deep in the money (1M paths) | call | 524.4142 | 524.3154 ± 0.2972 | 524.3796 ± 0.0585 | **25.8** |
| Reference with S=1000, far out of the money (1M paths) | call | 0.2637 | 0.2591 ± 0.0059 | 0.2586 ± 0.0060 | 0.99 |

Why: antithetic variates help when the payoff moves almost in a straight
line with `z`, because then the errors from `z` and `-z` cancel. A deep
in-the-money call is almost a straight line (it nearly always pays
`ST - K`), so the gain is large. A far out-of-the-money call pays only in
the rare high-`z` tail; its mirror path almost never pays anything, so
there is nothing to cancel and no gain. The reference call, out of the
money by about 7%, sits in between.

Deltas stay as accurate as before (reference call: 0.387722 antithetic,
0.387934 plain, 0.387840 exact).

**Speed (MacBook Air M3, development only, not official).** 10,000,000
paths, median of 7 runs:

| Threads | Plain | Antithetic |
|---|---|---|
| 1 | 311.9 ms | 167.9 ms |
| 4 | 86.8 ms | 45.6 ms |

Antithetic runs take about 0.53x as long because they draw half as many
normal random numbers (one per pair) while still computing one `exp` per
path. That the time almost halves suggests that random number generation
is a large share of the run time, which supports ISSUES #2. Not yet
measured on the Pavilion: run `ANTITHETIC=1 scripts/benchmark.sh` there.

**Combined effect on the reference call:** at equal paths the error is
1.15x smaller and the run about 1.9x faster on the Mac, so the same
accuracy costs roughly 2.5x less time. For the reference put it is about
9x less time.

### Early single runs (historical, 26 Aug 2026)

| Paths | Monte Carlo price | Absolute error |
|---|---|---|
| 1,000,000 | 52.8503 | 0.1619 |
| 10,000,000 | 52.6928 | 0.0044 |

Single runs only; they say nothing precise about the convergence rate.
Use the multi-seed table above instead.

## Development machine (MacBook Air M3): not official

These numbers are for development only and must not be compared with the
Pavilion numbers.

### Effect of `-O2` (4 Nov 2026)

Same source, built by hand with and without `-O2`, timed with
`./pricer 1 --bench` and `./pricer 4 --bench`. The battery was nearly empty
and later rounds were throttled, so only the first round is shown:

| Build | 1 thread | 4 threads |
|---|---|---|
| `g++ -std=c++17` (no `-O2`, same as the VS Code run button) | 910 ms | 267 ms |
| `g++ -std=c++17 -O2 -pthread` | 392 ms | 111 ms |

Earlier `-O2` runs on a charged battery (1–3 Nov 2026) gave about 277 ms
single-threaded and 95 ms with 4 threads. So the "about 900 → 250 ms" seen
at one point matches a build **without** `-O2`, and "277 → 95 ms" matches a
build **with** `-O2`.

**Correction:** an earlier version of this file said the Mac's per-path
cost (~92 ns/path, from 1,000,000,000 paths in ~92,000 ms) was similar to
the Linux baseline (~81 ns/path). That Mac figure matches the unoptimised
build (~91 ns/path above), not `-O2` (~28–39 ns/path). The comparison is
withdrawn and must not be used as validation.

## Later stages (Pavilion, not yet measured)

| Version | Paths | Time | Speedup vs. 1 thread |
|---|---|---|---|
| + Antithetic variates (built 30 Nov 2026) | 10,000,000 | | |
| Faster RNG (Box-Muller + xorshift/PCG) | 10,000,000 | | |
| + `-O3 -march=native` | 10,000,000 | | |
| + SIMD | 10,000,000 | | |
