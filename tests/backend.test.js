/* Tests for the Node.js backend (backend/server.js), through its HTTP API.

   Each test run starts a real server on a free port with its own empty data
   folder (in the system's temp directory), so your own data/ is never
   touched. Needs the engine to be built first:
     g++ -std=c++17 -O2 -pthread src/pricer.cpp -o pricer
     node --test tests/
*/

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const net = require('net');
const { spawn, execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-test-'));
const ENV = Object.assign({}, process.env, { DATA_DIR: DATA_DIR });
const PASSWORD = 'test-password-1';

let server, base;

function freePort() {
    return new Promise(function (resolve) {
        const s = net.createServer().listen(0, function () {
            const port = s.address().port;
            s.close(function () { resolve(port); });
        });
    });
}

function addUser(username, role) {
    execFileSync(process.execPath, [path.join(ROOT, 'backend', 'users.js'), 'add', username, role, PASSWORD, 'Test ' + role],
                 { env: ENV });
}

async function call(method, url, { token, body, raw } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(base + url, { method, headers, body: raw !== undefined ? raw : body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
    return { status: res.status, data, headers: res.headers };
}

async function login(username) {
    const r = await call('POST', '/login', { body: { username, password: PASSWORD } });
    assert.equal(r.status, 200, 'login ' + username);
    return r.data.token;
}

async function waitForJob(id, token) {
    for (let i = 0; i < 200; i++) {
        const r = await call('GET', '/jobs/' + id, { token });
        if (r.data.status === 'done' || r.data.status === 'failed') return r.data;
        await new Promise(function (res) { setTimeout(res, 50); });
    }
    throw new Error('job ' + id + ' did not finish');
}

const CALL = { type: 'call', method: 'mc', S: 1400, K: 1500, T: 0.25, r: 0.06, v: 0.3, n: 200000 };

test.before(async function () {
    addUser('t.analyst', 'analyst');
    addUser('t.risk', 'risk');
    addUser('t.admin', 'admin');
    const port = await freePort();
    base = 'http://127.0.0.1:' + port;
    server = spawn(process.execPath, [path.join(ROOT, 'backend', 'server.js')],
                   { env: Object.assign({}, ENV, { PORT: String(port), THREADS: '2' }), stdio: 'pipe' });
    await new Promise(function (resolve, reject) {
        server.stdout.on('data', function (d) { if (String(d).includes('listening')) resolve(); });
        server.on('exit', function (code) { reject(new Error('server exited with ' + code)); });
    });
});

test.after(async function () {
    if (server && server.exitCode === null) {
        // the server saves its jobs as it stops; wait for that before cleaning up
        await new Promise(function (resolve) { server.on('exit', resolve); server.kill(); });
    }
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
});


test('GET /health works without signing in', async function () {
    const r = await call('GET', '/health');
    assert.equal(r.status, 200);
    assert.equal(r.data.ok, true);
    assert.equal(r.data.engineBuilt, true);
    assert.equal(r.data.threads, 2);
});

test('serves the frontend, and nothing outside it', async function () {
    const page = await fetch(base + '/app.html');
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    for (const url of ['/../backend/users.js', '/%2e%2e/backend/users.js', '/..%2fdata%2fusers.json', '/nope.html']) {
        const r = await fetch(base + url);
        assert.equal(r.status, 404, url);
    }
});

test('wrong password is refused', async function () {
    const r = await call('POST', '/login', { body: { username: 't.analyst', password: 'nope' } });
    assert.equal(r.status, 401);
    assert.equal(r.data.token, undefined);
});

test('API calls without a token get 401', async function () {
    for (const [m, u] of [['GET', '/jobs'], ['GET', '/me'], ['POST', '/jobs'], ['GET', '/admin/settings']]) {
        assert.equal((await call(m, u)).status, 401, m + ' ' + u);
    }
    assert.equal((await call('GET', '/jobs', { token: 'made-up' })).status, 401);
});

test('GET /me returns the signed-in account', async function () {
    const token = await login('t.risk');
    const r = await call('GET', '/me', { token });
    assert.deepEqual(r.data, { username: 't.risk', name: 'Test risk', role: 'risk' });
});

test('roles: risk cannot submit or cancel; only admin sees settings and users', async function () {
    const risk = await login('t.risk');
    const analyst = await login('t.analyst');
    assert.equal((await call('POST', '/jobs', { token: risk, body: { params: CALL } })).status, 403);
    assert.equal((await call('DELETE', '/jobs/J-0001', { token: risk })).status, 403);
    assert.equal((await call('GET', '/admin/settings', { token: analyst })).status, 403);
    assert.equal((await call('GET', '/admin/users', { token: risk })).status, 403);
    const admin = await login('t.admin');
    const users = await call('GET', '/admin/users', { token: admin });
    assert.equal(users.status, 200);
    users.data.forEach(function (u) { assert.equal(u.hash, undefined); assert.equal(u.salt, undefined); });
});

test('a Monte Carlo job runs on the C++ engine and stores its result', async function () {
    const token = await login('t.analyst');
    const sub = await call('POST', '/jobs', { token, body: { params: CALL } });
    assert.equal(sub.status, 201);
    assert.match(sub.data.id, /^J-\d{4}$/);
    const job = await waitForJob(sub.data.id, token);
    assert.equal(job.status, 'done');
    assert.equal(job.submittedBy, 'Test analyst');
    assert.equal(job.result.paths, 200000);
    assert.equal(job.result.threads, 2);
    assert.ok(Math.abs(job.result.price - job.result.reference) < 4 * job.result.stderr);
    assert.equal(job.params.vr, 'none');
});

test('Black-Scholes and antithetic jobs', async function () {
    const token = await login('t.analyst');
    const bs = await call('POST', '/jobs', { token, body: { params: Object.assign({}, CALL, { method: 'bs', type: 'put' }) } });
    const anti = await call('POST', '/jobs', { token, body: { params: Object.assign({}, CALL, { vr: 'antithetic' }) } });
    const bsJob = await waitForJob(bs.data.id, token);
    const antiJob = await waitForJob(anti.data.id, token);
    assert.equal(bsJob.result.price.toFixed(4), '130.3564');
    assert.equal(bsJob.result.stderr, 0);
    assert.equal(antiJob.status, 'done');
    assert.equal(antiJob.params.vr, 'antithetic');
    assert.equal(antiJob.result.antithetic, true);
    assert.equal(antiJob.result.paths, 200000);
});

test('bad params are refused with a clear message', async function () {
    const token = await login('t.analyst');
    const bad = [
        [{ S: -1 }, /S must/], [{ K: 0 }, /K must/], [{ T: 'x' }, /T must/], [{ v: 0 }, /v must/],
        [{ r: null }, /r must/], [{ type: 'swap' }, /type must/], [{ method: 'magic' }, /method must/],
        [{ n: 10 }, /n must/], [{ n: 1.5 }, /n must/], [{ n: 1e12 }, /n must/], [{ vr: 'sobol' }, /vr must/]
    ];
    for (const [change, msg] of bad) {
        const r = await call('POST', '/jobs', { token, body: { params: Object.assign({}, CALL, change) } });
        assert.equal(r.status, 400, JSON.stringify(change));
        assert.match(r.data.error, msg);
    }
    assert.equal((await call('POST', '/jobs', { token, raw: '{not json' })).status, 400);
    assert.equal((await call('POST', '/jobs', { token, raw: JSON.stringify({ x: 'y'.repeat(20000) }) })).status, 400);
});

test('a running job can be cancelled; a finished one cannot', async function () {
    const token = await login('t.analyst');
    const big = await call('POST', '/jobs', { token, body: { params: Object.assign({}, CALL, { n: 100000000 }) } });
    for (let i = 0; i < 100; i++) {
        if ((await call('GET', '/jobs/' + big.data.id, { token })).data.status === 'running') break;
        await new Promise(function (res) { setTimeout(res, 20); });
    }
    assert.equal((await call('DELETE', '/jobs/' + big.data.id, { token })).status, 204);
    const job = await waitForJob(big.data.id, token);
    assert.equal(job.status, 'failed');
    assert.equal(job.error, 'Cancelled');
    assert.equal((await call('DELETE', '/jobs/' + big.data.id, { token })).status, 409);
    assert.equal((await call('DELETE', '/jobs/J-9999', { token })).status, 404);
});

test('admin settings are checked and saved to disk', async function () {
    const token = await login('t.admin');
    assert.equal((await call('PUT', '/admin/settings', { token, body: { threads: 0, maxPaths: 1e6 } })).status, 400);
    assert.equal((await call('PUT', '/admin/settings', { token, body: { threads: 3, maxPaths: 10 } })).status, 400);
    const ok = await call('PUT', '/admin/settings', { token, body: { threads: 3, maxPaths: 5000000 } });
    assert.deepEqual(ok.data, { threads: 3, maxPaths: 5000000 });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8')), { threads: 3, maxPaths: 5000000 });
    // the new cap applies to new jobs
    const analyst = await login('t.analyst');
    const r = await call('POST', '/jobs', { token: analyst, body: { params: Object.assign({}, CALL, { n: 6000000 }) } });
    assert.equal(r.status, 400);
    await call('PUT', '/admin/settings', { token, body: { threads: 2, maxPaths: 100000000 } });
});

test('job history is saved to disk, and passwords never are', async function () {
    const jobs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'jobs.json'), 'utf8'));
    assert.ok(jobs.length >= 3);
    const users = fs.readFileSync(path.join(DATA_DIR, 'users.json'), 'utf8');
    assert.ok(!users.includes(PASSWORD));
});

test('sign out ends the session', async function () {
    const token = await login('t.analyst');
    assert.equal((await call('POST', '/logout', { token })).status, 204);
    assert.equal((await call('GET', '/me', { token })).status, 401);
});
