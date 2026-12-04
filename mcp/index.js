import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { LIMITS, prepareDocument } from '../shared/documents.js';

const DEFAULT_SITE_URL = 'https://xianshujun.github.io/awsome-ai-study/';
const PREVIEW_TTL_MS = 5 * 60_000;
const MAX_PENDING = 20;
const REQUEST_TIMEOUT_MS = 15_000;

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const hostedUrl = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co\/?$/i;
const localUrl = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?\/?$/i;

function jwtClaims(token) {
  if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')); }
  catch { return null; }
}

function readConfig(env) {
  const endpoint = env.SUPABASE_URL?.trim();
  let supabaseOrigin;
  try {
    if (hostedUrl.test(endpoint) || localUrl.test(endpoint)) supabaseOrigin = new URL(endpoint).origin;
  } catch { /* Invalid port or URL. */ }
  if (!supabaseOrigin) throw new Error('Set SUPABASE_URL to an exact project HTTPS URL or a localhost HTTP URL.');

  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!/^sb_publishable_[\w-]+$/.test(key ?? '') && jwtClaims(key)?.role !== 'anon') {
    throw new Error('SUPABASE_PUBLISHABLE_KEY must be a publishable key or a legacy anon key.');
  }
  const email = env.SUPABASE_EMAIL?.trim();
  const password = env.SUPABASE_PASSWORD;
  if (!email || !password) throw new Error('Set SUPABASE_EMAIL and SUPABASE_PASSWORD for a normal user.');

  let siteUrl;
  try {
    siteUrl = new URL(env.SITE_URL?.trim() || DEFAULT_SITE_URL);
    if (!['http:', 'https:'].includes(siteUrl.protocol) || siteUrl.username || siteUrl.password) throw new Error();
  } catch { throw new Error('SITE_URL must be an absolute HTTP(S) URL without credentials.'); }
  return { supabaseOrigin, key, email, password, siteUrl };
}

function createRemote({ supabaseOrigin, key, email, password }, fetchImpl) {
  function request(path, body, headers = {}) {
    return fetchImpl(`${supabaseOrigin}${path}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { apikey: key, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  }

  return {
    async signIn() {
      const response = await request('/auth/v1/token?grant_type=password', { email, password });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error();
      }
      const session = await response.json();
      const token = session?.access_token;
      const authorId = session?.user?.id;
      const claims = jwtClaims(token);
      // Supabase verifies the token signature and applies RLS; this check refuses non-user sessions.
      if (typeof authorId !== 'string' || !uuid.test(authorId) || claims?.role !== 'authenticated' || claims.sub !== authorId) {
        throw new Error();
      }
      return { token, authorId };
    },
    async insertDocument({ token, authorId }, id, { title, markdown, category }) {
      const response = await request('/rest/v1/documents', { id, author_id: authorId, title, markdown, category }, {
        Authorization: `Bearer ${token}`,
        'Content-Profile': 'public',
        Prefer: 'return=minimal',
      });
      await response.body?.cancel();
      if (response.status !== 201 && response.status !== 204) throw new Error();
    },
  };
}

const documentText = (label, limit) => z.string().min(1).max(limit * 2)
  .describe(`${label} (maximum ${limit} Unicode characters; paste text, not a file path).`);
const errorResult = text => ({ isError: true, content: [{ type: 'text', text }] });
const result = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });

export function createMcpServer({ env = process.env, fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const config = readConfig(env);
  const remote = createRemote(config, fetchImpl);
  const server = new McpServer({ name: 'awsome-ai-study', version: '1.0.0' });
  const pending = new Map();

  function pruneExpired(time) {
    for (const [id, draft] of pending) {
      if (!draft.publishing && draft.expiresAt <= time) pending.delete(id);
    }
  }

  server.registerTool('preview_document', {
    description: 'Prepare a redacted preview for public sharing without contacting Supabase. Show the exact preview to the user and obtain explicit approval before publishing. Redaction may miss sensitive information.',
    inputSchema: z.object({
      title: documentText('Document title', LIMITS.title),
      markdown: documentText('Markdown body', LIMITS.markdown),
    }).strict(),
  }, input => {
    let document;
    try { document = prepareDocument(input); }
    catch { return errorResult(`Provide non-empty title and Markdown within ${LIMITS.title} and ${LIMITS.markdown} characters, including after redaction.`); }

    const time = now();
    pruneExpired(time);
    let confirmationId;
    let draft;
    for (const [id, existing] of pending) {
      if (existing.document.title === document.title && existing.document.markdown === document.markdown &&
          existing.document.category === document.category) {
        if (existing.publishing) return errorResult('This preview is already being published.');
        confirmationId = id;
        draft = existing;
        break;
      }
    }
    if (!draft) {
      if (pending.size >= MAX_PENDING) return errorResult('Too many pending previews. Publish an approved preview or wait for previews to expire.');
      confirmationId = randomUUID();
      draft = { document, expiresAt: time + PREVIEW_TTL_MS, publishing: false };
      pending.set(confirmationId, draft);
    }
    return result({
      confirmationId,
      expiresAt: new Date(draft.expiresAt).toISOString(),
      document: draft.document,
      warning: 'Publishing makes this document public. Review the full preview for sensitive information before confirming.',
    });
  });

  server.registerTool('publish_document', {
    description: 'Publish exactly the stored preview to the public library. Call only after the user reviewed the preview and explicitly approved sharing it.',
    inputSchema: z.object({
      confirmationId: z.string().regex(uuid).describe('Unexpired confirmation ID from preview_document.'),
      confirm: z.literal(true).describe('Set true only after explicit user approval.'),
    }).strict(),
  }, async ({ confirmationId }) => {
    pruneExpired(now());
    const draft = pending.get(confirmationId);
    if (!draft || draft.publishing) return errorResult('Confirmation is expired, unknown, or already used.');

    // Consume the approval before any await. Keep the draft locked until the write settles.
    draft.publishing = true;
    const id = randomUUID();
    try {
      let session;
      try { session = await remote.signIn(); }
      catch { return errorResult('Supabase sign-in failed. Check the local configuration and create a fresh preview.'); }
      try { await remote.insertDocument(session, id, draft.document); }
      catch {
        // A lost response can mean the insert succeeded. Do not retry automatically.
        return errorResult('Supabase did not confirm publication. Check the shared library before trying again.');
      }
      const url = new URL(config.siteUrl);
      url.hash = `doc=${id}`;
      return result({ id, url: url.href });
    } finally {
      pending.delete(confirmationId);
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let server;
  try { server = createMcpServer(); }
  catch (error) {
    // Configuration errors are fixed messages; never print environment values or upstream errors.
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
  if (server) {
    try { await server.connect(new StdioServerTransport()); }
    catch {
      process.stderr.write('Unable to start the local MCP transport.\n');
      process.exitCode = 1;
    }
  }
}
