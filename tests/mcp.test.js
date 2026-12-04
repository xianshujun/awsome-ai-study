import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/index.js';
import { LIMITS, prepareDocument } from '../shared/documents.js';

const env = {
  SUPABASE_URL: 'http://127.0.0.1:54321/',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mock_key',
  SUPABASE_EMAIL: 'mock@example.test',
  SUPABASE_PASSWORD: ' mock password ',
};
const authorId = '0dddad08-3bd2-4cf8-9b65-a6000c158e76';
const jwt = claims => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.test_signature`;
const token = jwt({ role: 'authenticated', sub: authorId });
const session = (access_token = token) => Response.json({ access_token, user: { id: authorId } });
const ok = () => new Response(null, { status: 201 });
const input = { title: '  Playwright  Notes  ', markdown: '## Setup\n\nContact person@example.test' };
const prepare = (client, args = input) => client.callTool({ name: 'preview_document', arguments: args });
const publish = (client, confirmationId, args = { confirm: true }) => client.callTool({
  name: 'publish_document', arguments: { confirmationId, ...args },
});
const assertError = result => assert.equal(result.isError, true, JSON.stringify(result));

async function connect(t, options = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init, body: JSON.parse(init.body) });
    return options.respond ? options.respond(url, init) : url.includes('/auth/') ? session() : ok();
  };
  const server = createMcpServer({ env, ...options, fetchImpl });
  const client = new Client({ name: 'upload-test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(() => client.close());
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, calls };
}

const preview = async client => {
  const response = await prepare(client);
  assert.ok(!response.isError, JSON.stringify(response));
  return response.structuredContent;
};

test('Supabase URL and key configuration fail closed', () => {
  for (const endpoint of ['', 'http://project.supabase.co', 'https://supabase.co', 'https://project.dev.supabase.co',
    'https://project.supabase.co.evil.test', 'https://evil.test@project.supabase.co', 'https://project.supabase.co:8443',
    'https://project.supabase.co/a/..', 'https://project.supabase.co?', 'https://project.supabase.co/#',
    'http://0.0.0.0:54321', 'http://127.0.0.2:54321', 'http://127.1:54321', 'http://localhost:99999']) {
    assert.throws(() => createMcpServer({ env: { ...env, SUPABASE_URL: endpoint } }), /SUPABASE_URL/);
  }
  for (const key of ['', 'sb_secret_mock_key', jwt({ role: 'service_role' })]) {
    assert.throws(() => createMcpServer({ env: { ...env, SUPABASE_PUBLISHABLE_KEY: key } }), /SUPABASE_PUBLISHABLE_KEY/);
  }
  assert.throws(() => createMcpServer({ env: { ...env, SUPABASE_PASSWORD: '' } }), /SUPABASE_PASSWORD/);
  for (const url of ['javascript:alert(1)', 'https://user:password@example.test', '/relative']) {
    assert.throws(() => createMcpServer({ env: { ...env, SITE_URL: url } }), /SITE_URL/);
  }
  for (const endpoint of ['https://project.supabase.co/', 'http://localhost:54321']) {
    assert.doesNotThrow(() => createMcpServer({ env: { ...env, SUPABASE_URL: endpoint, SUPABASE_PUBLISHABLE_KEY: jwt({ role: 'anon' }) } }));
  }
});

test('publish requires an explicit true and writes only the reviewed content using a normal user JWT', async t => {
  const site = 'https://docs.example.test/library/?view=all#old';
  const { client, calls } = await connect(t, { env: { ...env, SITE_URL: site } });
  assertError(await publish(client, '11111111-1111-4111-8111-111111111111'));
  const { confirmationId, document, warning } = await preview(client);
  assert.deepEqual(document, prepareDocument(input));
  assert.notEqual(document.markdown, input.markdown);
  assert.match(warning, /public/);
  assertError(await publish(client, confirmationId, {}));
  assertError(await publish(client, confirmationId, { confirm: false }));
  assertError(await publish(client, confirmationId, { confirm: 'true' }));
  assertError(await publish(client, confirmationId, { confirm: true, markdown: 'changed document' }));
  assertError(await prepare(client, { ...input, path: '/not/a/readable/input.md' }));
  assert.equal(calls.length, 0);

  const published = await publish(client, confirmationId);
  assert.ok(!published.isError, JSON.stringify(published));
  const { id, url } = published.structuredContent;
  assert.match(id, /^[a-f\d-]{36}$/);
  assert.equal(url, `https://docs.example.test/library/?view=all#doc=${id}`);
  assert.equal(calls.length, 2);
  const [auth, insert] = calls;
  assert.equal(auth.url, 'http://127.0.0.1:54321/auth/v1/token?grant_type=password');
  assert.deepEqual(auth.body, { email: env.SUPABASE_EMAIL, password: env.SUPABASE_PASSWORD });
  assert.equal(insert.url, 'http://127.0.0.1:54321/rest/v1/documents');
  assert.deepEqual(insert.body, { id, author_id: authorId, ...document });
  assert.equal(insert.headers.Authorization, `Bearer ${token}`);
  assert.equal(insert.headers['Content-Profile'], 'public');
  for (const call of calls) {
    assert.equal(call.method, 'POST');
    assert.equal(call.redirect, 'error');
    assert.equal(call.headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
    assert.ok(call.signal instanceof AbortSignal);
  }
  assertError(await publish(client, confirmationId));
  assert.equal(calls.length, 2);
});

test('title and Markdown limits match the shared Unicode validation', async t => {
  const { client, calls } = await connect(t);
  assert.ok(!(await prepare(client, { title: '文'.repeat(LIMITS.title), markdown: '📚'.repeat(LIMITS.markdown) })).isError);
  assertError(await prepare(client, { title: '文'.repeat(LIMITS.title + 1), markdown: 'content' }));
  assertError(await prepare(client, { title: 'Title', markdown: '文'.repeat(LIMITS.markdown + 1) }));
  assertError(await prepare(client, { title: 'Title', markdown: ' \n ' }));
  assertError(await prepare(client, { title: 'Title', markdown: 'text\0' }));
  assert.equal(calls.length, 0);
});

test('previews are bounded and expire without authenticating or writing', async t => {
  let time = Date.UTC(2026, 0, 1);
  const { client, calls } = await connect(t, { now: () => time });
  const first = await preview(client);
  for (let i = 1; i < 20; i++) {
    assert.ok(!(await prepare(client, { ...input, title: `Unique preview ${i}` })).isError);
  }
  assertError(await prepare(client, { ...input, title: 'Beyond capacity' }));
  assert.equal((await preview(client)).confirmationId, first.confirmationId);
  time = Date.parse(first.expiresAt);
  assertError(await publish(client, first.confirmationId));
  assert.notEqual((await preview(client)).confirmationId, first.confirmationId);
  assert.equal(calls.length, 0);
});

test('a concurrent confirmation cannot republish the same preview', async t => {
  const authStarted = Promise.withResolvers();
  const authResponse = Promise.withResolvers();
  const { client, calls } = await connect(t, {
    respond(url) {
      if (!url.includes('/auth/')) return ok();
      authStarted.resolve();
      return authResponse.promise;
    },
  });
  const { confirmationId } = await preview(client);
  assert.equal((await preview(client)).confirmationId, confirmationId);
  const firstPublish = publish(client, confirmationId);
  try {
    await authStarted.promise;
    assertError(await publish(client, confirmationId));
    assertError(await prepare(client));
    assert.equal(calls.length, 1);
  } finally {
    authResponse.resolve(session());
    const result = await firstPublish;
    assert.ok(!result.isError, JSON.stringify(result));
    assert.equal(result.structuredContent.url,
      `https://xianshujun.github.io/awsome-ai-study/#doc=${result.structuredContent.id}`);
  }
  assert.equal(calls.length, 2);
});

test('failed or privileged auth never inserts and insert failures never leak or retry', async t => {
  for (const { name, respond, numberOfCalls } of [
    { name: 'failed auth', respond: () => new Response(env.SUPABASE_PASSWORD, { status: 401 }), numberOfCalls: 1 },
    { name: 'privileged session', respond: () => session(jwt({ role: 'service_role', sub: authorId })), numberOfCalls: 1 },
    { name: 'mismatched author', respond: () => session(jwt({ role: 'authenticated', sub: 'wrong' })), numberOfCalls: 1 },
    { name: 'unknown insert outcome', respond: url => {
      if (url.includes('/auth/')) return session();
      throw new Error(`${token}: ${input.markdown}`);
    }, numberOfCalls: 2 },
  ]) {
    await t.test(name, async subtest => {
      const { client, calls } = await connect(subtest, { respond });
      const { confirmationId } = await preview(client);
      const failed = await publish(client, confirmationId);
      assertError(failed);
      const serialized = JSON.stringify(failed);
      for (const value of [env.SUPABASE_PASSWORD, token, input.markdown]) assert.ok(!serialized.includes(value));
      assertError(await publish(client, confirmationId));
      assert.equal(calls.length, numberOfCalls);
    });
  }
});

test('STDIO smoke: launch with Node, initialize, list tools, and preview offline', { timeout: 10_000 }, async t => {
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--env-file-if-exists=.env.mcp', 'mcp/index.js'],
    cwd: repo,
    env: { ...env, SITE_URL: '' },
    stderr: 'pipe',
  });
  let stderr = '';
  transport.stderr.on('data', data => { stderr += data.toString(); });
  const client = new Client({ name: 'stdio-smoke', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ['preview_document', 'publish_document']);
  assert.deepEqual((await preview(client)).document, prepareDocument(input));
  await client.close();
  // Node may report the optional env file is absent; no document or credential should be printed.
  for (const value of [env.SUPABASE_PASSWORD, env.SUPABASE_EMAIL, env.SUPABASE_PUBLISHABLE_KEY, input.markdown]) {
    assert.ok(!stderr.includes(value));
  }
});
