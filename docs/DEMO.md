# Demo script

<sub>[← README](../README.md) · [Setup](SETUP.md) · [Interface](INTERFACE.md) · [Benchmarks](BENCHMARKS.md) · [Testing](TESTING.md) · [SRS](SRS.md) · [Report](REPORT.md) · **Demo** · [Roadmap](ROADMAP.md) · [Progress](PROGRESS.md) · [Issues](ISSUES.md)</sub>

A walkthrough of about 8 minutes for presenting the project, with what to
type, what the audience should see, and what to say. Times are cumulative.

## Before the demo

```bash
git pull
make                       # build the engine
make test                  # 30 tests; should end with "pass 30, fail 0"
node backend/server.js     # leave this terminal open
```

- Open two browser tabs: http://localhost:10241/ (landing page) and
  http://localhost:10241/app.html (platform).
- Have your three accounts ready (`<name>.analyst`, `<name>.risk`,
  `<name>.admin`).
- Keep a second terminal open in the project folder for the engine demo.
- Plug the laptop in: on battery the Mac throttles and timings drift.

---

## 1. The problem (0:00 – 1:00)

**Show:** the landing page, hero section.

**Say:**

> An option's price is the average of what it pays across every possible
> future of the share price, discounted to today. For a simple European
> option Black-Scholes gives that average exactly. For anything more
> complex there is no formula, so you simulate: draw millions of futures
> and average. That is Monte Carlo, and it is what our C++ engine does.
> We use Black-Scholes as the answer key to prove the simulation is right.

## 2. The engine on its own (1:00 – 2:30)

**Type** in the second terminal:

```bash
./pricer 4
```

**Point at:**

- `Black-Scholes price (exact): 52.6884`: the answer key.
- the single-threaded and multithreaded prices, each with `+/-` its
  standard error, both within a few cents of 52.6884.
- the 95% interval, which contains the exact price.
- Delta from the simulation next to the exact Black-Scholes delta.
- the speedup from 4 threads.

**Say:**

> Ten million paths. The paths are split across 4 threads, each with its
> own random seed, and their sums are added at the end. The standard error
> comes out of the same run, so every price has an honest error bar.

**Then type:**

```bash
./pricer 4 --put --antithetic
```

**Say:**

> Antithetic variates: every random draw z is also used as minus z, so a
> path that ends high gets a mirror path that ends low and their errors
> cancel. For this put the standard error halves (about 0.044 down to
> 0.020), which is the same accuracy as 4.6 times as many paths. It is
> faster too, because it needs half as many random numbers.

## 3. Results (2:30 – 3:30)

**Show:** landing page → Benchmarks section (or `docs/BENCHMARKS.md`).

**Say:**

> On our benchmark machine, a 2-core / 4-thread Linux laptop: 682 ms on one
> thread, 342 on two, which is 1.99x, nearly perfect, and 234 on four,
> 2.91x, where hyperthreading adds about 46%. Eight threads give nothing
> more, because there are only 4 logical CPUs.
>
> Accuracy over 50 seeds: 10 times more paths cut the error 2.86 times,
> close to the √10 ≈ 3.16 the 1/√n law predicts.

## 4. The platform: analyst (3:30 – 5:30)

**Do:** open `app.html`, sign in as `<name>.analyst`.

1. **Pricing form.** The preview on the right shows the Black-Scholes price,
   delta, payoff chart, estimated run time and expected error bar
   *before* submitting.
2. Click **10 million** and **Submit job**. Open the **Job queue**: the job
   runs and finishes in a fraction of a second.
3. **Click the job.** The drawer shows the price, 95% interval, delta, seed
   and threads, and says how far it is from Black-Scholes and whether that
   is inside its own interval.
4. Switch to **Put**, set **Variance reduction → Antithetic variates**:
   the preview's error bar shrinks. Submit it.
5. Type 100000000 (100 million) paths and submit, then **Cancel** it from
   the queue while it is running.

**Say:**

> The browser never runs the maths. It sends the job to our Node.js server,
> which queues it and runs the C++ engine with the inputs as a list of
> arguments, never through a shell, so nothing typed here can run as a
> command. Jobs run one at a time because each one already uses every CPU
> thread. Cancelling stops the engine process immediately.

## 5. Roles and security (5:30 – 6:45)

**Do:** sign out; sign in as `<name>.risk`.

- There is no pricing page, only the queue and the **Dashboard**.
- The dashboard shows the convergence chart (our measured error points on
  the 1/√n line, plus every live job), timing bars and recent results.

**Say:**

> Roles are checked on the server for every request, not just hidden in
> the browser. If a risk manager calls the submit endpoint directly, the
> server answers 403. Passwords are never stored: only salted scrypt
> hashes, which cannot be turned back into passwords.

**Do:** sign in as `<name>.admin` → **Admin**: change engine threads to 2,
save; the header updates. Show the account list (names and roles only, no
password data).

## 6. Reliability (6:45 – 7:30)

**Do:** stop the server with Ctrl+C, start it again with
`node backend/server.js`, refresh the page.

**Say:**

> Job history, settings and accounts are saved to disk, and written
> atomically (to a temporary file first, then renamed), so a crash can
> never leave half a file. Everything is back after the restart.

## 7. Quality (7:30 – 8:00)

**Show:** the terminal output of `make test`, or the green check on GitHub.

**Say:**

> 30 automated tests: the maths against Black-Scholes and put-call parity,
> the statistics (error falls like 1/√n, and the antithetic error bar is
> honest), every bad input, and the whole API including roles,
> cancelling and path tricks. They run on Linux and macOS on every push.

---

## Likely questions

| Question | Short answer |
|---|---|
| Why C++? | The hot loop runs 10 million times per job; C++ gives direct control over memory and threads with no garbage-collection pauses. |
| Why does 4 threads give 2.91x, not 4x? | The machine has 2 physical cores. Hyperthreading shares each core between 2 threads, so the 3rd and 4th threads add about 46%, not 100%. |
| How do threads avoid clashing? | Each thread has its own random generator (seed = base + thread number) and its own result slot. No shared writes, so no locks are needed. The totals are added after `join()`. |
| Why add sums, not average the threads' prices? | Threads can get different path counts (the last takes the leftover). Adding raw sums and sums of squares, then computing once, gives the exact same formula as one thread. |
| How is the standard error computed? | From the sum and sum of squared payoffs: variance = E[X²] − E[X]², standard error = discount × √variance / √n. |
| Why is the antithetic error computed over pairs? | The two paths of a pair are negatively correlated, not independent. Treating each pair average as one sample gives the correct error; counting 2 paths would understate it (test E12 checks this). |
| When does antithetic not help? | When the payoff is far from a straight line in z, for example a far out-of-the-money call (variance ratio 0.99 in our tests). |
| What is delta and how do you get it? | How much the price moves per 1 unit of share price. Pathwise method: on each path, ST = S × growth, so d(payoff)/dS = growth if the option pays, else 0. Averaged and discounted. |
| Could someone inject a command? | No. The engine is started with `execFile` and an argument list, not a shell string, and every input is checked twice (server and engine). |
| Why only European options? | They have an exact answer (Black-Scholes) to validate against, and all NSE options are European-style. |
