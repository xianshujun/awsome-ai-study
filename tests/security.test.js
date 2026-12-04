import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createServer } from '../server/index.js';
import { redact } from '../shared/redact.js';

const chat = { consent: true, question: '为什么要复习？', context: '' };
async function fixture(t, options = {}) {
  const server = createServer({ apiKey: '', fetchImpl: () => assert.fail('unexpected upstream'), ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${server.address().port}`;
}
function post(base, body = chat, headers = {}) {
  return fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body) });
}
function raw(base, path, method, headers, chunks = []) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, { method, headers }, res => {
      const bytes = [];
      res.on('data', x => bytes.push(x));
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(bytes)) }));
    });
    req.on('error', reject);
    for (const c of chunks) req.write(c);
    req.end();
  });
}

test('redacts known tokens and identifiers without altering ordinary study text', () => {
  const plain = '例题 42: Compare HTTP and HTTPS.';
  assert.equal(redact(plain), plain);
  for (const value of ['ghp_SYNTHETICTOKEN', 'sk-proj-synthetic_example', 'AKIA1234567890ABCDEF',
    'eyJtest.payload.signature', 'learner+study@example.org', '13800138000', '11010119900307451X',
    '123-45-6789', '4111 1111 1111 1111', 'ab01cd23-1010-4040-8888-aabbccddeeff', '192.0.2.4']) {
    assert.equal(redact(`(${value})`), '([REDACTED])');
  }
});

test('masks complete structured, quoted, and multiline values', () => {
  for (const text of ['Authorization: Bearer SECRET', 'Cookie: a=SECRET; b=SECRET',
    'OPENAI_API_KEY="SECRET\\\"x\nSECRET"', '{"clientSecret":"SECRET","userId":"SECRET"}',
    '{"credentials": [{"x": "}SECRET", "nested":["SECRET"]}]}',
    'password: |-\n  SECRET\n  SECRET', 'api_key:\n  SECRET\n  SECRET',
    'secret = """\nSECRET\n"""', 'password=<<EOF\nSECRET\nEOF',
    '-----BEGIN RSA PRIVATE KEY-----\nSECRET\n-----END RSA PRIVATE KEY-----',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nSECRET', '学号：SECRET', 'https://user:SECRET@example.org/path']) {
    assert.ok(!redact(text).includes('SECRET'));
  }
});

function checkNote(input, expected) {
  assert.equal(redact(input), expected);
  assert.equal(redact(expected), expected, 'a second pass must preserve masks and prose');
}

test('browser endpoints and signed links lose the complete URL', () => {
  for (const url of [
    'ws://[::1]:9222/devtools/page/mock-id?token=mock-token',
    'wss://remote.example.test/custom/mock-session?project=mock-project',
    'devtools://devtools/bundled/inspector.html?ws=mock.test:9222/devtools/page/mock-id',
    'https://bucket.example.test/private/object?X-Amz-Credential=mock-id&X-Amz-Signature=mock-signature',
    'https://blob.example.test/private/blob?sv=mock-version&sig=mock-signature',
    'https://cdn.example.test/private/path?Expires=42&Signature=mock-signature&Key-Pair-Id=mock-key',
    'https://storage.example.test/private/path?X-Goog-Signature=mock-signature',
  ]) checkNote(`Open (${url}), then review.`, 'Open ([REDACTED]), then review.');
});

test('callback parameters lose their values without erasing ordinary URLs or prose', () => {
  checkNote('Read /callback?topic=math&%63ode=mock-code&state=mock-state#access_token=mock-key then pause.',
    'Read /callback?topic=math&%63ode=[REDACTED]&state=[REDACTED]#access_token=[REDACTED] then pause.');
  checkNote('Retry (https://example.test/login?code=mock-code).', 'Retry (https://example.test/login?code=[REDACTED]).');
  const ordinary = 'Study cookies, localStorage and sessionStorage. Read https://example.test/notes?topic=cookies&page=2 and compare name/value pairs.';
  checkNote(ordinary, ordinary);
});

test('browser storage containers mask complete nested exports but not unrelated name/value pairs', () => {
  for (const key of ['cookies', 'localStorage', 'sessionStorage']) {
    const prefix = `{"${key}": `;
    const suffix = ', "note":{"name":"topic","value":"algebra"}}';
    checkNote(prefix + '[\n {"name":"mock-name","value":"mock-]value","domain":"mock.test"},\n {"name":"second","value":{"nested":"mock-value"}}\n]' + suffix,
      prefix + '[REDACTED]' + suffix);
  }
  checkNote('Cookies: mock-a=one; mock-b=two\nKeep studying.', 'Cookies: [REDACTED]\nKeep studying.');
});

test('quoted authorization flags redact arbitrary schemes and retain the following arguments', () => {
  for (const [flag, q] of [['-H ', '"'], ['-H', "'"], ['--header=', '"'], ['--header ', "'"]]) {
    checkNote(`curl ${flag}${q}Authorization: Custom mock-value${q} --silent`, `curl ${flag}${q}[REDACTED]${q} --silent`);
  }
  checkNote('Masks: [REDACTED], token=[REDACTED] and notes.', 'Masks: [REDACTED], token=[REDACTED] and notes.');
});

test('offline is explicit; input, consent, route, method, byte limits are enforced', async t => {
  const b = await fixture(t);
  assert.deepEqual(await (await fetch(b + '/api/status')).json(), { configured: false, provider: 'offline' });
  const r = await post(b);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error: 'offline' });
  for (const consent of [false, 'true', undefined]) assert.equal((await post(b, { ...chat, consent })).status, 403);
  for (const body of ['{', 'null', '[]', { ...chat, question: ' ' }, { ...chat, context: {} }, { ...chat, url: 'https://example.org' }]) {
    assert.equal((await post(b, body)).status, 400);
  }
  assert.equal((await post(b, chat, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(b, chat, { 'Content-Encoding': 'gzip' })).status, 415);
  assert.equal((await post(b, { ...chat, context: '学'.repeat(22000) })).status, 413);
  assert.equal((await raw(b, '/api/chat', 'POST', { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' }, ['x'.repeat(40000), 'x'.repeat(40000)])).status, 413);
  assert.equal((await fetch(b + '/api/chat')).status, 405);
  assert.equal((await fetch(b + '/unknown')).status, 404);
});

test('validates browser-facing authority even for proxied traffic, without requiring CLI Origin', async t => {
  const b = await fixture(t);
  for (const h of [{ Host: 'external.example' }, { Host: '127.0.0.1.external.example' },
    { Origin: 'null' }, { Origin: b.replace('http:', 'https:') }, { Origin: 'https://external.example' }, { Referer: 'https://external.example/page' },
    { Origin: 'http://localhost:5173' }, { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' },
    { 'X-Forwarded-Host': 'external.example' }, { Host: 'external.example', 'X-Forwarded-Host': 'localhost:5173' }]) {
    assert.equal((await raw(b, '/api/status', 'GET', h)).status, 403);
  }
  const proxy = { Host: 'localhost:5173', Origin: 'http://localhost:5173', Referer: 'http://localhost:5173/study', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
  assert.equal((await raw(b, '/api/chat', 'POST', proxy, [JSON.stringify(chat)])).status, 503);
  assert.equal((await raw(b, '/api/chat', 'POST', { ...proxy, Origin: 'http://localhost:5174' }, [JSON.stringify(chat)])).status, 403);
  assert.equal((await post(b, chat, { Origin: b })).status, 503);
});

test('mock upstream: fixed destination, filtered inputs and all three result fields, no metadata leaks', async t => {
  const key = 'synthetic-server-credential', model = 'synthetic-model';
  const secret = 'ghp_SYNTHETICVALUE';
  let calls = 0;
  const b = await fixture(t, { apiKey: key, model, fetchImpl: async (url, init) => {
    calls++;
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, `Bearer ${key}`);
    assert.ok(!init.body.includes(secret) && !init.body.includes(key) && !init.body.includes('student@example.org'));
    const payload = JSON.parse(init.body);
    assert.equal(payload.model, model);
    assert.match(payload.messages.at(-1).content, /ordinary question/);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ answer: `solution ${key}`, title: secret, next: 'Call 13800138000', internal: key }) } }] });
  } });
  assert.deepEqual(await (await fetch(b + '/api/status')).json(), { configured: true, provider: 'openai' });
  assert.equal((await post(b, { ...chat, consent: false })).status, 403);
  assert.equal((await post(b, chat, { Origin: 'http://external.example' })).status, 403);
  assert.equal(calls, 0);
  const r = await post(b, { consent: true, question: `ordinary question ${secret}`, context: `${key} student@example.org` });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { answer: 'solution [REDACTED]', title: '[REDACTED]', next: 'Call [REDACTED]' });
  assert.equal(calls, 1);
});

test('mock upstream failures are bounded and do not echo sensitive details', async t => {
  for (const response of [() => { throw new Error('private detail'); }, () => new Response('private detail', { status: 401 }),
    () => new Response('x'.repeat(131073)), () => new Response('not json'),
    () => Response.json({ choices: [{ message: { content: '{"answer":42}' } }] })]) {
    const b = await fixture(t, { apiKey: 'sample-key', fetchImpl: response });
    const r = await post(b);
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { error: 'upstream_error' });
  }
});
