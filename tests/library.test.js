import test from 'node:test';
import assert from 'node:assert/strict';
import { createLibrary, importMaterial, updateMaterial, resolveProposal, loadLibrary, saveLibrary, STORAGE_KEY } from '../src/library.js';

const input = { kind: 'source', title: '演示卡片', text: '在演示目录里搜索书名，再核对结果。' };
function storage() {
  const contents = new Map();
  return { getItem: k => contents.get(k) ?? null, setItem: (k,v) => contents.set(k,v) };
}

test('seed is independent, original and navigable, with source references', () => {
  const s = createLibrary(), other = createLibrary();
  assert.ok(s.lessons.length >= 3 && s.lessons.length <= 4);
  assert.ok(s.lessons.some(l => l.id === s.activeId));
  for (const l of s.lessons) assert.ok(l.sourceIds.length && l.sourceIds.every(id => s.materials.some(m => m.id === id)));
  s.lessons[0].sourceIds.pop();
  assert.notDeepEqual(s, other);
});

test('local source is immutable, labeled and not a lesson before approval', () => {
  const s = createLibrary(), copy = structuredClone(s);
  const a = importMaterial(s, input), p = a.pending[0];
  assert.deepEqual(s, copy);
  assert.equal(a.lessons, s.lessons);
  assert.equal(a.materials.length, s.materials.length + 1);
  assert.equal(p.origin, 'local-excerpt');
  assert.match(p.body, /本地摘录/);
  assert.ok(p.body.includes(input.text));
  assert.equal(importMaterial(a, { ...input, text: '  ' + input.text, title: '另一个文件名' }), a);
  const b = resolveProposal(a, p.id, true), l = b.lessons.at(-1);
  assert.equal(b.activeId, l.id);
  assert.deepEqual(l.sourceIds, [p.sourceId]);
  assert.deepEqual(b.pending, []);
  assert.equal(resolveProposal(b, p.id, true), b);
  assert.equal(importMaterial(b, input), b);
});

test('AI draft fields are sanitized and rejected drafts keep only their material', () => {
  const s = createLibrary();
  const a = importMaterial(s, { ...input, kind: 'chat', targetId: s.activeId,
    question: '核验谁？ anna@example.net', explanation: '按角色定位。\npassword: dummy_secret', next: '报告给 anna@example.net',
    text: '发给 anna@example.net', title: '记录 anna@example.net' });
  const p = a.pending[0];
  assert.equal(p.origin, 'ai-suggestion');
  assert.equal(p.lessonId, s.activeId);
  assert.equal(p.title, s.lessons[0].title, 'supplement never renames the reviewed target');
  assert.match(p.body, /按角色定位/);
  assert.match(p.next, /报告给/);
  assert.doesNotMatch(JSON.stringify(a), /anna@example.net|dummy_secret/);
  const b = resolveProposal(a, p.id, false);
  assert.equal(b.materials, a.materials);
  assert.equal(b.lessons, s.lessons);
  assert.equal(b.pending.length, 0);
});

test('updates supersede stale drafts, preserve source identity and require approval', () => {
  const s = createLibrary();
  const a = importMaterial(s, { ...input, targetId: s.activeId }), old = a.pending[0];
  const b = updateMaterial(a, old.sourceId, { text: '请核对新版说明' });
  assert.equal(b.pending.length, 1);
  const p = b.pending[0];
  assert.notEqual(p.id, old.id);
  assert.equal(p.sourceId, old.sourceId);
  assert.equal(resolveProposal(b, old.id, true), b);
  assert.equal(b.lessons, a.lessons);
  assert.equal(updateMaterial(b, p.sourceId, { text: '请核对新版说明' }), b);
  const c = resolveProposal(b, p.id, true);
  const l = c.lessons.find(l => l.id === s.activeId);
  assert.match(l.body, /新版说明/);
  assert.equal(l.title, s.lessons[0].title);
  assert.deepEqual(l.sourceIds, [...s.lessons[0].sourceIds, p.sourceId]);
  const d = updateMaterial(c, p.sourceId, { title: '修订', text: '再次核验' });
  assert.equal(d.pending[0].lessonId, l.id);
  assert.equal(d.lessons, c.lessons);
  const mem = storage();
  assert.ok(saveLibrary(mem, d));
  const restored = loadLibrary(mem);
  const final = resolveProposal(restored, d.pending[0].id, true).lessons[0];
  assert.ok(final.body.includes(s.lessons[0].body));
  assert.ok(final.next.includes(s.lessons[0].next));
  assert.ok(!final.body.includes('新版说明'));
  assert.equal(final.body.split('再次核验').length, 2);
});

test('an already-known source can be linked once to a different explicit lesson', () => {
  const s = createLibrary(), a = importMaterial(s, { ...input, targetId: s.activeId });
  const second = { ...input, targetId: s.lessons[1].id };
  const b = importMaterial(a, second);
  assert.equal(b.materials, a.materials);
  assert.equal(importMaterial(b, second), b);
  const sourceId = a.pending[0].sourceId;
  const c = b.pending.reduce((state, p) => resolveProposal(state, p.id, true), b);
  assert.equal(importMaterial(c, second), c);
  const d = updateMaterial(c, sourceId, { text: '核对第二版' });
  assert.deepEqual(d.pending.map(p => p.lessonId).sort(), [s.activeId, second.targetId].sort());
});

test('competing proposals require a new review of changed target', () => {
  const s = createLibrary();
  const a = importMaterial(s, { ...input, targetId: s.activeId });
  const b = importMaterial(a, { ...input, text: '第二段材料', targetId: s.activeId });
  const [p, q] = b.pending;
  const c = resolveProposal(b, p.id, true), d = resolveProposal(c, q.id, true);
  assert.equal(d.lessons, c.lessons);
  assert.ok(d.pending[0].conflict);
  assert.equal(d.pending[0].base.body, p.body);
  assert.equal(resolveProposal(d, q.id, true), d, 'replaying stale accept cannot approve a refreshed conflict');
  const e = resolveProposal(d, d.pending[0].id, true);
  assert.equal(e.lessons[0].body, d.pending[0].body);
  assert.ok(e.lessons[0].body.includes(p.contribution.body));
  assert.ok(e.lessons[0].body.includes(q.contribution.body));
  assert.deepEqual(e.lessons[0].sourceIds, [...s.lessons[0].sourceIds, p.sourceId, q.sourceId]);
});

test('same title appearing while a new-lesson proposal waits is not an implicit overwrite', () => {
  const a = importMaterial(createLibrary(), input), b = importMaterial(a, { ...input, text: '另一本同名资料' });
  const [p,q] = b.pending, c = resolveProposal(b, p.id, true), d = resolveProposal(c, q.id, true);
  assert.equal(d.lessons, c.lessons);
  assert.ok(d.pending[0].conflict);
  assert.equal(d.pending[0].lessonId, c.activeId);
});

test('storage round trips review/progress and scrubs inbound/outbound text and unknown fields', () => {
  const mem = storage(), s = createLibrary();
  const a = importMaterial({ ...s, completed: [s.activeId] }, { ...input, targetId: s.activeId });
  assert.equal(saveLibrary(mem, a), true);
  assert.deepEqual(loadLibrary(mem), a);
  const dirty = { ...a, debug: 'hidden@example.org', materials: a.materials.map(m => ({ ...m, text: 'hello@example.org' })) };
  assert.ok(saveLibrary(mem, dirty));
  assert.doesNotMatch(mem.getItem(STORAGE_KEY), /example.org|debug/);
  mem.setItem(STORAGE_KEY, JSON.stringify(dirty));
  assert.doesNotMatch(JSON.stringify(loadLibrary(mem)), /example.org|debug/);
});

test('invalid references, corrupt JSON and unavailable storage fail safely', () => {
  const mem = storage(), seed = createLibrary();
  for (const bad of [null, '{', '{}', JSON.stringify({ ...seed, activeId: 'missing' })]) {
    mem.setItem(STORAGE_KEY, bad);
    assert.deepEqual(loadLibrary(mem), seed);
  }
  assert.deepEqual(loadLibrary(null), seed);
  assert.equal(saveLibrary(null, seed), false);
  assert.equal(saveLibrary(mem, { ...seed, completed: ['unknown'] }), false);
  for (const i of [{ ...input, text: ' ' }, { ...input, kind: 'blob' }, { ...input, targetId: 'missing' }]) {
    assert.throws(() => importMaterial(seed, i));
  }
  assert.throws(() => updateMaterial(seed, 'missing', { text: '替换' }), RangeError);
  assert.throws(() => resolveProposal(seed, 'missing', 'false'), TypeError);
});
