import { redact } from '../shared/redact.js';
import { seedLibrary } from './content/seed.js';

/**
 * Plain JSON, schema v1. IDs are opaque strings; body/next are plain text.
 * Lesson: {id,title,body,next,sourceIds:string[],sections?}. Material: {id,kind,title,text}.
 * Sections are ordered {body,next,sourceId?} contributions. Unattributed original
 * content is retained. Revising a source replaces its section rather than appending.
 * Proposal: {id,title,body,next,sourceId,origin,contribution,lessonId?,base?,conflict?}.
 * contribution is {body,next}; title/body/next preview the merged lesson. Targeted
 * supplements preserve the lesson title; `base` snapshots the last reviewed target.
 * No lesson changes until acceptance.
 * State: {lessons,materials,pending,activeId,completed:string[]}; completed holds lesson IDs.
 *
 * createLibrary() returns independent seed data. loadLibrary(storage) falls back to
 * seeds on missing, inaccessible or invalid data. saveLibrary(storage,state) returns
 * true on success, false on invalid state or storage failure. Both redact string
 * fields and persist only schema fields under STORAGE_KEY (Storage getItem/setItem).
 *
 * importMaterial(state,{kind:'source'|'chat',title,text,targetId?,question?,explanation?,next?})
 * stores sanitized material and queues a draft. Identical kind + trimmed/redacted text
 * reuses the source even if renamed. Re-import is a no-op unless explicitly targeting
 * another unlinked lesson. Without targetId, an exact lesson title match is offered
 * for review; otherwise acceptance creates a lesson. AI suggestion strings are optional;
 * absent content is visibly labeled as a local excerpt/exercise, not model output.
 *
 * updateMaterial(state,id,{text,title?,targetId?,question?,explanation?,next?}) replaces
 * source text, keeping its ID/kind. Identical title/text is a no-op. Changed material
 * supersedes its outstanding drafts. Without an explicit target, drafts cover linked
 * lessons and previous pending targets; an unlinked source proposes a new lesson.
 *
 * resolveProposal(state,id,accept:boolean): false discards only the draft. True creates
 * or updates the reviewed lesson, links the material once, and selects it. If the target
 * changed or a new lesson now collides by title, the first accept instead returns a
 * pending conflict with a NEW id for fresh review. Replaying a resolved/unknown id is a no-op.
 * All transitions are immutable. Invalid fields throw TypeError; unknown explicit
 * material/lesson IDs throw RangeError. No-op transitions return the original state.
 */
export const STORAGE_KEY = 'ai-study.library.v1';
const clean = value => redact(value).trim();
function required(value) {
  const result = clean(value);
  if (!result) throw new TypeError('Expected non-empty text');
  return result;
}
function kind(value) {
  const key = clean(value);
  if (!['source', 'chat'].includes(key)) throw new TypeError('Expected source or chat');
  return key;
}
const optional = value => value == null ? '' : clean(value);
const strings = xs => [...new Set(xs.map(required))];
const content = x => ({ body: required(x.body), next: required(x.next) });
const fields = x => ({ title: required(x.title), ...content(x) });
const section = x => ({ ...content(x), ...(x.sourceId ? { sourceId: required(x.sourceId) } : {}) });
const snapshot = x => ({ ...fields(x), sourceIds: strings(x.sourceIds), ...(x.sections ? { sections: x.sections.map(section) } : {}) });
const material = x => ({ id: required(x.id), kind: kind(x.kind), title: required(x.title), text: required(x.text) });
function proposal(x) {
  const item = { id: required(x.id), ...fields(x), sourceId: required(x.sourceId), origin: required(x.origin), contribution: content(x.contribution) };
  if (!['local-excerpt', 'ai-suggestion'].includes(item.origin)) throw new TypeError('Invalid proposal origin');
  if (x.lessonId != null) Object.assign(item, { lessonId: required(x.lessonId), base: snapshot(x.base) });
  if (x.conflict) item.conflict = required(x.conflict);
  return item;
}

// Validate relationships too: accepting a corrupt draft must never silently retarget it.
function checkedState(x) {
  const lessons = x.lessons.map(l => ({ id: required(l.id), ...snapshot(l) }));
  const materials = x.materials.map(material);
  const pending = x.pending.map(proposal);
  const activeId = required(x.activeId), completed = strings(x.completed);
  const lessonIds = new Set(lessons.map(l => l.id)), sourceIds = new Set(materials.map(m => m.id));
  if (lessonIds.size !== lessons.length || sourceIds.size !== materials.length ||
      new Set(pending.map(p => p.id)).size !== pending.length || !lessonIds.has(activeId) ||
      completed.some(id => !lessonIds.has(id)) || lessons.some(l => l.sourceIds.some(id => !sourceIds.has(id))) ||
      pending.some(p => !sourceIds.has(p.sourceId) || (p.lessonId && !lessonIds.has(p.lessonId)))) {
    throw new TypeError('Invalid library references');
  }
  return { lessons, materials, pending, activeId, completed };
}

export const createLibrary = () => checkedState(seedLibrary());
export function loadLibrary(storage) {
  try { return checkedState(JSON.parse(storage.getItem(STORAGE_KEY))); }
  catch { return createLibrary(); }
}
export function saveLibrary(storage, state) {
  try { storage.setItem(STORAGE_KEY, JSON.stringify(checkedState(state))); return true; }
  catch { return false; }
}

// Letter-only random suffix so privacy filters cannot mistake an ID for a UUID/phone.
function id(prefix, rows) {
  let suffix = Array.from({ length: 16 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');
  while (rows.some(r => r.id === `${prefix}-${suffix}`)) suffix += 'a';
  return `${prefix}-${suffix}`;
}
function suggestions(input) {
  return { question: optional(input.question), explanation: optional(input.explanation), next: optional(input.next) };
}
function explicitTarget(state, value) {
  const key = optional(value);
  if (!key) return undefined;
  const target = state.lessons.find(l => l.id === key);
  if (!target) throw new RangeError('Unknown target lesson');
  return target;
}
function summarize(sections) {
  const joined = key => [...new Set(sections.map(s => s[key]))].join('\n\n');
  return { body: joined('body'), next: joined('next') };
}
function mergedSections(item, target) {
  const addition = { ...item.contribution, sourceId: item.sourceId };
  if (!target) return [addition];
  let sections = target.sections;
  // If a consumer manually edited flat text, don't discard that edit on rebase.
  const flat = sections && summarize(sections);
  if (!flat || flat.body !== target.body || flat.next !== target.next) sections = [content(target)];
  return sections.some(s => s.sourceId === item.sourceId)
    ? sections.map(s => s.sourceId === item.sourceId ? addition : s)
    : [...sections, addition];
}
function preview(item, target) {
  return { ...item, ...summarize(mergedSections(item, target)),
    ...(target ? { title: target.title, lessonId: target.id, base: snapshot(target) } : {}) };
}
function draft(source, hints, target, existing) {
  const excerpt = Array.from(source.text).slice(0, 480).join('');
  return preview({
    id: id('proposal', existing), sourceId: source.id,
    origin: hints.question || hints.explanation || hints.next ? 'ai-suggestion' : 'local-excerpt',
    title: hints.question || source.title,
    contribution: {
      body: hints.explanation || `本地摘录（未经模型总结）\n${excerpt}${excerpt.length < source.text.length ? '…' : ''}`,
      next: hints.next || '本地练习：从材料中选出一条可核验的说法，写下验证步骤和预期结果。',
    },
  }, target);
}
export function importMaterial(state, input) {
  const text = required(input.text), title = required(input.title), type = kind(input.kind);
  const explicit = explicitTarget(state, input.targetId), hints = suggestions(input);
  const same = state.materials.find(m => m.kind === type && m.text === text);
  if (same && (!explicit || explicit.sourceIds.includes(same.id) ||
      state.pending.some(p => p.sourceId === same.id && p.lessonId === explicit.id))) return state;
  const source = same || { id: id('material', state.materials), title, text, kind: type };
  const target = explicit || state.lessons.find(l => l.title === (hints.question || title));
  const item = draft(source, hints, target, state.pending);
  return { ...state, materials: same ? state.materials : [...state.materials, source], pending: [...state.pending, item] };
}
export function updateMaterial(state, materialId, input) {
  const key = required(materialId), old = state.materials.find(m => m.id === key);
  if (!old) throw new RangeError('Unknown material');
  const source = { ...old, text: required(input.text), title: input.title == null ? old.title : required(input.title) };
  const explicit = explicitTarget(state, input.targetId), hints = suggestions(input);
  if (source.text === old.text && source.title === old.title) return state;
  const oldDrafts = state.pending.filter(p => p.sourceId === key);
  const targets = explicit ? [explicit.id] : [...new Set([
    ...state.lessons.filter(l => l.sourceIds.includes(key)).map(l => l.id),
    ...oldDrafts.map(p => p.lessonId),
  ])];
  if (!targets.length) targets.push(undefined);
  const pending = state.pending.filter(p => p.sourceId !== key);
  for (const lessonId of targets) pending.push(draft(source, hints, state.lessons.find(l => l.id === lessonId), [...state.pending, ...pending]));
  return { ...state, materials: state.materials.map(m => m.id === key ? source : m), pending };
}
export function resolveProposal(state, proposalId, accept) {
  const key = required(proposalId), item = state.pending.find(p => p.id === key);
  if (typeof accept !== 'boolean') throw new TypeError('Expected boolean review decision');
  if (!item) return state;
  const remaining = state.pending.filter(p => p.id !== key);
  if (!accept) return { ...state, pending: remaining };
  const target = item.lessonId ? state.lessons.find(l => l.id === item.lessonId) : state.lessons.find(l => l.title === item.title);
  if (item.lessonId && !target) throw new RangeError('Unknown target lesson');
  if (target && (!item.lessonId || JSON.stringify(snapshot(target)) !== JSON.stringify(item.base))) {
    const revised = { ...preview(item, target), id: id('proposal', state.pending), conflict: '目标课程已变更或出现同名课程。请核对合并后的内容，再决定是否接受。' };
    return { ...state, pending: state.pending.map(p => p.id === key ? revised : p) };
  }
  const lesson = { ...target, id: target?.id || id('lesson', state.lessons), ...fields(item), sections: mergedSections(item, target),
    sourceIds: [...new Set([...(target?.sourceIds || []), item.sourceId])] };
  return { ...state, pending: remaining, activeId: lesson.id,
    lessons: target ? state.lessons.map(l => l.id === target.id ? lesson : l) : [...state.lessons, lesson] };
}
