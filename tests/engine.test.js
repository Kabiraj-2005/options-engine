/* Tests for the C++ engine (./pricer), run through its command line.

   Run from the project folder after building the engine:
     g++ -std=c++17 -O2 -pthread src/pricer.cpp -o pricer
     node --test tests/

   Monte Carlo answers are random, so accuracy checks compare the price with
   the exact Black-Scholes value using the run's own standard error: a
   correct engine lands within 4 standard errors except about 1 run in
   15,000. Every run uses a fixed seed, so the results never change from one
   test run to the next.
*/

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { execFileSync, spawnSync } = require('child_process');

const PRICER = path.join(__dirname, '..', 'pricer');

if (!fs.existsSync(PRICER)) {
    throw new Error('engine not built: run g++ -std=c++17 -O2 -pthread src/pricer.cpp -o pricer');
}

function run(args) {
    return execFileSync(PRICER, args.map(String), { encoding: 'utf8' });
}
function json(args) {
    return JSON.parse(run(args));
}
// Exit code and stderr of a run that is expected to fail.
function fails(args) {
    const r = spawnSync(PRICER, args.map(String), { encoding: 'utf8' });
    return { code: r.status, stderr: r.stderr, stdout: r.stdout };
}

const TEXTBOOK = ['--S', 100, '--K', 105, '--T', 1, '--r', 0.05, '--v', 0.2];


test('Black-Scholes reference call is 52.6884', function () {
    const r = json([1, '--exact']);
    assert.equal(r.price.toFixed(4), '52.6884');
    assert.equal(r.referenceDelta.toFixed(4), '0.3878');
    assert.equal(r.stderr, 0);
    assert.equal(r.paths, 0);
});

test('Black-Scholes textbook contract (Hull): call 8.0214, put 7.9004', function () {
    assert.equal(json([1, '--exact', ...TEXTBOOK]).price.toFixed(4), '8.0214');
    assert.equal(json([1, '--exact', ...TEXTBOOK, '--put']).price.toFixed(4), '7.9004');
});

test('put-call parity: call - put = S - K e^(-rT)', function () {
    const contracts = [
        { S: 1400, K: 1500, T: 0.25, r: 0.06, v: 0.30 },
        { S: 100, K: 105, T: 1, r: 0.05, v: 0.2 },
        { S: 50, K: 40, T: 2, r: -0.01, v: 0.5 }
    ];
    contracts.forEach(function (c) {
        const args = ['--S', c.S, '--K', c.K, '--T', c.T, '--r', c.r, '--v', c.v];
        const call = json([1, '--exact', ...args]);
        const put = json([1, '--exact', ...args, '--put']);
        const parity = c.S - c.K * Math.exp(-c.r * c.T);
        assert.ok(Math.abs(call.price - put.price - parity) < 1e-5, JSON.stringify(c));
        assert.ok(Math.abs(call.delta - put.delta - 1) < 1e-5, 'call delta - put delta = 1');
    });
});

test('Monte Carlo call and put land near Black-Scholes', function () {
    [[], ['--put'], TEXTBOOK, [...TEXTBOOK, '--put']].forEach(function (extra) {
        const r = json([4, '--json', '--paths', 1000000, ...extra]);
        assert.ok(Math.abs(r.price - r.reference) < 4 * r.stderr,
                  extra.join(' ') + ': ' + r.price + ' vs ' + r.reference + ' +/- ' + r.stderr);
        assert.ok(Math.abs(r.delta - r.referenceDelta) < 0.005, 'delta ' + r.delta + ' vs ' + r.referenceDelta);
        assert.ok(r.ci95[0] < r.price && r.price < r.ci95[1]);
    });
});

test('standard error shrinks like 1/sqrt(n)', function () {
    const small = json([4, '--json', '--paths', 100000]);
    const big = json([4, '--json', '--paths', 10000000]);
    const ratio = small.stderr / big.stderr;          // theory: sqrt(100) = 10
    assert.ok(ratio > 9 && ratio < 11, 'ratio ' + ratio);
});

test('same seed gives the same answer; another seed does not', function () {
    const a = json([4, '--json', '--paths', 200000, '--seed', 7]);
    const b = json([4, '--json', '--paths', 200000, '--seed', 7]);
    const c = json([4, '--json', '--paths', 200000, '--seed', 8]);
    assert.equal(a.price, b.price);
    assert.notEqual(a.price, c.price);
});

test('regression: default 10M-path prices are unchanged (seed 42)', function () {
    // Values recorded in docs/BENCHMARKS.md since 4 Nov 2026. A change here means
    // the random number stream or the pricing loop changed.
    assert.match(run([1, '--bench']), /price=52\.6928 /);
    assert.match(run([4, '--bench']), /price=52\.6983 std_err=0\.0343 /);
});

test('standard error does not depend on the thread count', function () {
    const one = json([1, '--json', '--paths', 1000000]);
    const four = json([4, '--json', '--paths', 1000000]);
    assert.ok(Math.abs(one.stderr - four.stderr) < 0.002);
});

test('more threads than paths still works', function () {
    const r = json([8, '--json', '--paths', 5]);
    assert.equal(r.paths, 5);
    assert.ok(Number.isFinite(r.price));
});

test('antithetic variates: accurate, smaller error, pairs counted honestly', function () {
    const plain = json([4, '--json', '--paths', 1000000, '--put']);
    const anti = json([4, '--json', '--paths', 1000000, '--put', '--antithetic']);
    assert.equal(anti.antithetic, true);
    assert.equal(plain.antithetic, false);
    assert.equal(anti.paths, 1000000);
    assert.ok(Math.abs(anti.price - anti.reference) < 4 * anti.stderr);
    assert.ok(anti.stderr < plain.stderr / 1.5, anti.stderr + ' vs ' + plain.stderr);
    assert.ok(Math.abs(anti.delta - anti.referenceDelta) < 0.005);
});

test('antithetic variates: odd path count rounds down, 1 path is refused', function () {
    assert.equal(json([2, '--json', '--paths', 1001, '--antithetic']).paths, 1000);
    assert.equal(fails([2, '--json', '--paths', 1, '--antithetic']).code, 1);
});

test('antithetic variates: multi-seed error is honest', function () {
    // Over 40 seeds, the spread of the prices should match the reported
    // standard error (RMSE / stderr close to 1). If the paired paths were
    // wrongly counted as independent, the reported error would be too small.
    const prices = [];
    let se = 0;
    for (let k = 0; k < 40; k++) {
        const r = json([4, '--json', '--paths', 200000, '--seed', 5000 + 4 * k, '--antithetic', '--put']);
        prices.push(r.price - r.reference);
        se += r.stderr / 40;
    }
    const rmse = Math.sqrt(prices.reduce(function (a, e) { return a + e * e; }, 0) / prices.length);
    assert.ok(rmse / se > 0.7 && rmse / se < 1.4, 'rmse ' + rmse + ' vs stderr ' + se);
});

test('--json prints exactly one line with every field the frontend reads', function () {
    const out = run([2, '--json', '--paths', 10000]);
    assert.equal(out.trim().split('\n').length, 1);
    const r = JSON.parse(out);
    ['price', 'stderr', 'ci95', 'delta', 'reference', 'referenceDelta',
     'elapsedMs', 'paths', 'threads', 'antithetic'].forEach(function (k) {
        assert.ok(k in r, 'missing ' + k);
    });
});

test('--bench prints one line in the format the scripts parse', function () {
    assert.match(run([2, '--bench', '--paths', 10000]).trim(),
                 /^threads=2 price=[0-9.]+ std_err=[0-9.]+ time_ms=[0-9.]+$/);
});

test('human-readable report has every line', function () {
    const out = run([2, '--paths', 100000]);
    ['Black-Scholes price (exact)', 'single-threaded', 'multithreaded', '95% interval', 'Delta', 'Speedup']
        .forEach(function (s) { assert.ok(out.includes(s), 'missing ' + s); });
});

test('bad input prints usage and exits with code 1', function () {
    const bad = [
        [], ['0'], ['-1'], ['abc'], ['8abc'], ['4', '--paths'], ['4', '--paths', '0'],
        ['4', '--paths', '-5'], ['4', '--seed', 'x'], ['4', '--S', '0'], ['4', '--S', '-1'],
        ['4', '--K', 'nan'], ['4', '--T', 'inf'], ['4', '--v', '0.25abc'], ['4', '--r'],
        ['4', '--bogus'], ['99999999999999999999']
    ];
    bad.forEach(function (args) {
        const r = fails(args);
        assert.equal(r.code, 1, 'args: ' + JSON.stringify(args));
        assert.match(r.stderr, /usage:/);
        assert.equal(r.stdout, '');
    });
});

test('negative and zero interest rates are allowed', function () {
    assert.ok(Number.isFinite(json([1, '--exact', '--r', -0.01]).price));
    assert.ok(Number.isFinite(json([1, '--exact', '--r', 0]).price));
});

test('paths split across threads as 2, 2, 2, 4 (n=10, 4 threads)', function () {
    // Each thread gets n / threads paths and the last thread also takes the
    // remainder, with seed base + t. So the 4-thread price must equal the
    // path-weighted average of 1-thread runs with those seeds and counts.
    // A 3, 3, 2, 2 split would give a different number.
    const c = ['--S', 100, '--K', 100, '--T', 1, '--r', 0.05, '--v', 0.2];
    const whole = json([4, '--json', '--seed', 7, '--paths', 10, ...c]).price;
    const parts = [[7, 2], [8, 2], [9, 2], [10, 4]];
    let weighted = 0;
    parts.forEach(function (p) {
        weighted += p[1] * json([1, '--json', '--seed', p[0], '--paths', p[1], ...c]).price;
    });
    assert.ok(Math.abs(whole - weighted / 10) < 1e-5, whole + ' vs ' + weighted / 10);
});
