/* options-engine API client.

   Two modes, chosen by OE.config.baseUrl:
     ''            -> in-browser mock. Jobs run in a Web Worker doing the same
                      Monte Carlo the C++ engine does, so the UI still works
                      when the page is opened as a plain file.
     'http://...'  -> real backend (backend/server.js), which runs the C++
                      engine. Used automatically when the page is served over
                      http, e.g. http://localhost:10241/app.html. Endpoints are
                      listed in ENDPOINTS below; the shape of a job object is
                      the contract between the two sides.

   Job object:
   {
     id, status: 'queued'|'running'|'done'|'failed',
     submittedAt, startedAt, finishedAt,          // ISO strings
     submittedBy,                                 // role name for now
     params: { type:'call'|'put', S, K, T, r, v, n, method:'mc'|'bs', vr:'none'|'antithetic' },
     result: { price, stderr, ci95:[lo,hi], delta, elapsedMs, paths, threads, reference, antithetic }
   }
   (the real engine also sends referenceDelta, the exact Black-Scholes delta)
*/

window.OE = (function () {
  var config = {
    // Served by the backend (http) -> talk to it; opened as a file -> mock.
    baseUrl: (location.protocol === 'http:' || location.protocol === 'https:') ? location.origin : '',
    pollMs: 900,
    // nsPerPath is per thread, chosen so the estimate for 10M paths on 4
    // threads matches the official HP Pavilion median (234.451 ms).
    engine: { threads: 4, nsPerPath: 94, maxPaths: 1000000000 },
    // Antithetic variates draw one random normal per PAIR of paths. On the
    // MacBook (development machine, 10M paths) that made a run take about
    // 0.53x as long; not yet measured on the Pavilion, so only an estimate.
    antitheticTimeFactor: 0.55
  };

  var ENDPOINTS = {
    submit: 'POST /jobs',
    list:   'GET  /jobs',
    get:    'GET  /jobs/:id',
    cancel: 'DELETE /jobs/:id',
    health: 'GET  /health'
  };

  /* ---------- maths shared by preview + mock ---------- */
  function ncdf(x) {
    // Hart (1968) rational approximation, accurate to about 1e-14
    var ax = Math.abs(x), c;
    if (ax > 37) c = 0;
    else {
      var e = Math.exp(-ax * ax / 2);
      if (ax < 7.07106781186547) {
        var b = 3.52624965998911e-02 * ax + 0.700383064443688;
        b = b * ax + 6.37396220353165; b = b * ax + 33.912866078383; b = b * ax + 112.079291497871;
        b = b * ax + 221.213596169931; b = b * ax + 220.206867912376;
        c = e * b;
        b = 8.83883476483184e-02 * ax + 1.75566716318264;
        b = b * ax + 16.064177579207; b = b * ax + 86.7807322029461; b = b * ax + 296.564248779674;
        b = b * ax + 637.333633378831; b = b * ax + 793.826512519948; b = b * ax + 440.413735824752;
        c = c / b;
      } else {
        var t = ax + 0.65;
        t = ax + 4 / t; t = ax + 3 / t; t = ax + 2 / t; t = ax + 1 / t;
        c = e / t / 2.506628274631;
      }
    }
    return x > 0 ? 1 - c : c;
  }
  // Quick in-browser estimate of the discounted payoff's standard deviation,
  // used to put an honest error bar on the preview before the engine runs.
  // With antithetic = true one sample is the average payoff of the pair
  // z and -z (as in the engine), so the result is the sd of a pair average.
  function payoffSd(type, S, K, T, r, v, antithetic, n) {
    n = n || 40000;
    var drift = (r - 0.5 * v * v) * T, vol = v * Math.sqrt(T), disc = Math.exp(-r * T);
    var pay = function (z) {
      var st = S * Math.exp(drift + vol * z);
      return type === 'call' ? Math.max(st - K, 0) : Math.max(K - st, 0);
    };
    var sum = 0, sq = 0;
    for (var i = 0; i < n; i++) {
      var u = 1 - Math.random(), w = Math.random();
      var z = Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307179586 * w);
      var x = antithetic ? 0.5 * (pay(z) + pay(-z)) : pay(z);
      sum += x; sq += x * x;
    }
    var m = sum / n;
    return disc * Math.sqrt(Math.max(sq / n - m * m, 0));
  }
  // Number of independent samples behind a run of n paths.
  function samples(n, vr) { return vr === 'antithetic' ? Math.floor(n / 2) : n; }
  function blackScholes(type, S, K, T, r, v) {
    if (T <= 0) return Math.max(type === 'call' ? S - K : K - S, 0);
    var d1 = (Math.log(S / K) + (r + 0.5 * v * v) * T) / (v * Math.sqrt(T));
    var d2 = d1 - v * Math.sqrt(T);
    if (type === 'call') return S * ncdf(d1) - K * Math.exp(-r * T) * ncdf(d2);
    return K * Math.exp(-r * T) * ncdf(-d2) - S * ncdf(-d1);
  }
  function bsDelta(type, S, K, T, r, v) {
    var d1 = (Math.log(S / K) + (r + 0.5 * v * v) * T) / (v * Math.sqrt(T));
    return type === 'call' ? ncdf(d1) : ncdf(d1) - 1;
  }
  function estimateMs(n, vr) {
    var ms = (n * config.engine.nsPerPath / 1e6) / config.engine.threads;
    return vr === 'antithetic' ? ms * config.antitheticTimeFactor : ms;
  }

  /* ---------- real backend ---------- */
  // Sign-in token from POST /login, kept for this browser tab only.
  var auth = { token: null, onSignedOut: null };
  try { auth.token = sessionStorage.getItem('oe-token'); } catch (e) { /* storage blocked */ }
  function setToken(t) {
    auth.token = t;
    try { if (t) sessionStorage.setItem('oe-token', t); else sessionStorage.removeItem('oe-token'); } catch (e) {}
  }

  function http(method, path, body) {
    var headers = { 'Content-Type': 'application/json' };
    if (auth.token) headers.Authorization = 'Bearer ' + auth.token;
    return fetch(config.baseUrl + path, {
      method: method,
      headers: headers,
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (r.status === 204) return null;
      return r.json().catch(function () { return {}; }).then(function (data) {
        if (r.ok) return data;
        // 401 = not signed in (or the session ran out): ask the page to show the sign-in form
        if (r.status === 401 && path !== '/login') { setToken(null); if (auth.onSignedOut) auth.onSignedOut(); }
        var err = new Error(data.error || (method + ' ' + path + ' failed: ' + r.status));
        err.status = r.status;
        throw err;
      });
    });
  }

  /* ---------- mock backend ---------- */
  var mock = { jobs: [], seq: 1, busy: false };

  // Worker source: terminal-price Monte Carlo with Box-Muller normals,
  // mirroring src/pricer.cpp. Delta by repricing at S and S+1 with the
  // same random draws (common random numbers) so the difference is stable.
  // p.vr === 'antithetic': one sample = the average of the paths from z and
  // -z, as in the engine; otherwise one sample = one path.
  var workerSrc = [
    'self.onmessage = function (e) {',
    '  var p = e.data, S = p.S, K = p.K, T = p.T, r = p.r, v = p.v, call = p.type === "call";',
    '  var anti = p.vr === "antithetic", m = anti ? Math.floor(p.n / 2) : p.n;',
    '  var drift = (r - 0.5 * v * v) * T, vol = v * Math.sqrt(T), disc = Math.exp(-r * T);',
    '  var pay = function (s) { return call ? Math.max(s - K, 0) : Math.max(K - s, 0); };',
    '  var sum = 0, sq = 0, sumUp = 0, t0 = performance.now(), CH = 250000, spare = null;',
    '  for (var i = 0; i < m; i++) {',
    '    var z;',
    '    if (spare !== null) { z = spare; spare = null; }',
    '    else {',
    '      var u1 = 1 - Math.random(), u2 = Math.random(), rad = Math.sqrt(-2 * Math.log(u1));',
    '      z = rad * Math.cos(6.283185307179586 * u2); spare = rad * Math.sin(6.283185307179586 * u2);',
    '    }',
    '    var g = Math.exp(drift + vol * z), x = pay(S * g), up = pay((S + 1) * g);',
    '    if (anti) {',
    '      var h = Math.exp(drift - vol * z);',
    '      x = 0.5 * (x + pay(S * h)); up = 0.5 * (up + pay((S + 1) * h));',
    '    }',
    '    sum += x; sq += x * x; sumUp += up;',
    '    if ((i % CH) === 0 && i) self.postMessage({ progress: i / m });',
    '  }',
    '  var mean = sum / m, varc = sq / m - mean * mean;',
    '  var se = disc * Math.sqrt(Math.max(varc, 0) / m);',
    '  self.postMessage({ done: true, price: disc * mean, stderr: se, delta: disc * (sumUp - sum) / m,',
    '                     paths: anti ? 2 * m : m, elapsedMs: performance.now() - t0 });',
    '};'
  ].join('\n');
  var workerUrl = URL.createObjectURL(new Blob([workerSrc], { type: 'text/javascript' }));

  function runNext() {
    if (mock.busy) return;
    var job = mock.jobs.find(function (j) { return j.status === 'queued'; });
    if (!job) return;
    mock.busy = true;
    job.status = 'running';
    job.startedAt = new Date().toISOString();
    job.progress = 0;

    var p = job.params;
    var reference = blackScholes(p.type, p.S, p.K, p.T, p.r, p.v);

    if (p.method === 'bs') {
      job.result = {
        price: reference, stderr: 0, ci95: [reference, reference],
        delta: bsDelta(p.type, p.S, p.K, p.T, p.r, p.v),
        elapsedMs: 0.01, paths: 0, threads: 1, reference: reference, antithetic: false
      };
      finish(job);
      return;
    }

    var w = new Worker(workerUrl);
    w.onmessage = function (e) {
      if (e.data.progress !== undefined) { job.progress = e.data.progress; return; }
      var d = e.data;
      // Scale the wall-clock to what the C++ engine would take, since a JS
      // worker is not the engine. Keep the real JS time for honesty.
      job.result = {
        price: d.price, stderr: d.stderr,
        ci95: [d.price - 1.96 * d.stderr, d.price + 1.96 * d.stderr],
        delta: d.delta,
        elapsedMs: d.elapsedMs,
        estimatedEngineMs: estimateMs(p.n, p.vr),
        paths: d.paths, threads: config.engine.threads, reference: reference,
        antithetic: p.vr === 'antithetic'
      };
      w.terminate();
      finish(job);
    };
    w.onerror = function (err) {
      job.status = 'failed'; job.error = err.message || 'Worker error';
      job.finishedAt = new Date().toISOString();
      w.terminate(); mock.busy = false; runNext();
    };
    w.postMessage(p);
  }
  function finish(job) {
    job.status = 'done';
    job.progress = 1;
    job.finishedAt = new Date().toISOString();
    mock.busy = false;
    setTimeout(runNext, 120);
  }

  var mockApi = {
    submit: function (params, who) {
      var job = {
        id: 'J-' + String(mock.seq++).padStart(4, '0'),
        status: 'queued', submittedAt: new Date().toISOString(),
        submittedBy: who, params: params, result: null
      };
      mock.jobs.unshift(job);
      setTimeout(runNext, 250);
      return Promise.resolve(clone(job));
    },
    list: function () { return Promise.resolve(mock.jobs.map(clone)); },
    get: function (id) {
      var j = mock.jobs.find(function (x) { return x.id === id; });
      return j ? Promise.resolve(clone(j)) : Promise.reject(new Error('No job ' + id));
    },
    cancel: function (id) {
      var j = mock.jobs.find(function (x) { return x.id === id; });
      if (j && j.status === 'queued') { j.status = 'failed'; j.error = 'Cancelled'; j.finishedAt = new Date().toISOString(); }
      return Promise.resolve(null);
    },
    health: function () { return Promise.resolve({ ok: true, mode: 'browser mock', threads: config.engine.threads }); }
  };
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var realApi = {
    submit: function (params, who) { return http('POST', '/jobs', { params: params, submittedBy: who }); },
    list:   function () { return http('GET', '/jobs'); },
    get:    function (id) { return http('GET', '/jobs/' + id); },
    cancel: function (id) { return http('DELETE', '/jobs/' + id); },
    health: function () { return http('GET', '/health'); }
  };

  function api() { return config.baseUrl ? realApi : mockApi; }

  // Sign-in and admin calls exist only with the real backend.
  var account = {
    login: function (username, password) {
      return http('POST', '/login', { username: username, password: password }).then(function (d) {
        setToken(d.token);
        return d.user;
      });
    },
    logout: function () {
      return http('POST', '/logout').catch(function () {}).then(function () { setToken(null); });
    },
    me: function () { return auth.token ? http('GET', '/me') : Promise.reject(new Error('not signed in')); },
    getSettings: function () { return http('GET', '/admin/settings'); },
    saveSettings: function (s) { return http('PUT', '/admin/settings', s); },
    users: function () { return http('GET', '/admin/users'); },
    onSignedOut: function (fn) { auth.onSignedOut = fn; }
  };

  return {
    config: config,
    ENDPOINTS: ENDPOINTS,
    blackScholes: blackScholes,
    bsDelta: bsDelta,
    payoffSd: payoffSd,
    samples: samples,
    estimateMs: estimateMs,
    submit: function (p, who) { return api().submit(p, who); },
    list:   function () { return api().list(); },
    get:    function (id) { return api().get(id); },
    cancel: function (id) { return api().cancel(id); },
    health: function () { return api().health(); },
    isMock: function () { return !config.baseUrl; },
    account: account
  };
})();
