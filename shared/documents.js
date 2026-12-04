import { redact } from './redact.js';

export const LIMITS = { title: 120, markdown: 30000 };
export const categories = [
  {id:'automation', label:'浏览器自动化', icon:'browser', words:/playwright|selenium|puppeteer|aria|cdp|浏览器|快照|选择器|无障碍|定位/gi},
  {id:'ai', label:'AI 与工具', icon:'spark', words:/\bmcp\b|\bllm\b|prompt|模型|提示词|智能体|人工智能/gi},
  {id:'privacy', label:'隐私与安全', icon:'shield', words:/cookie|token|隐私|权限|脱敏|凭证|授权|登录态|密钥/gi},
  {id:'notes', label:'学习方法', icon:'book', words:/学习方法|复盘|笔记|阅读|复习|验收|核验|练习/gi},
  {id:'other', label:'综合资料', icon:'file'},
];
export const categoryLabel = id => categories.find(c => c.id === id)?.label || '综合资料';
export function classify(title, markdown) {
  let best = 'other', score = 0;
  for (const {id,words} of categories) {
    if (!words) continue;
    const weight = 5 * (title.match(words)?.length || 0) + (markdown.match(words)?.length || 0);
    if (weight > score) { best = id; score = weight; }
  }
  return best;
}
export function prepareDocument({title,markdown}) {
  for (const [key,value] of Object.entries({title,markdown})) {
    if (typeof value !== 'string' || !value.trim() || [...value].length > LIMITS[key] || value.includes('\0')) {
      throw new Error(key === 'title' ? '请输入标题（最多 120 字）' : '请输入有效正文（最多 30000 字）');
    }
  }
  title = redact(title.trim().replace(/\s+/gu,' '));
  markdown = redact(markdown.trim());
  if ([...title].length > LIMITS.title || [...markdown].length > LIMITS.markdown || new TextEncoder().encode(markdown).length > 120000) throw new Error('脱敏后内容超过长度限制，请缩短后再试');
  return {title,markdown,category:classify(title,markdown)};
}
const normalize = value => value.normalize('NFKC').toLocaleLowerCase('zh-CN');
export function localSearch(docs, query, category = 'all') {
  const terms = [...new Set(normalize(query.trim()).split(/\s+/u).filter(Boolean))];
  return docs.flatMap(doc => {
    if (category !== 'all' && doc.category !== category) return [];
    if (!terms.length) return [{doc,score:0}];
    const title = normalize(doc.title), body = normalize(doc.markdown);
    if (!terms.every(term => title.includes(term) || body.includes(term))) return [];
    return [{doc,score:terms.reduce((sum,term) => sum + (title.includes(term) ? 10 : 1),0)}];
  }).sort((a,b) => b.score - a.score).map(({doc}) => doc);
}
export function excerpt(markdown, query='') {
  const text = markdown.replace(/```[\s\S]*?```/g,' ').replace(/!?\[([^\]]*)\]\([^\n]*?\)/g,'$1').replace(/^[\s#>*-]+/gm,'').replace(/\s+/g,' ').trim();
  const term = query.trim().split(/\s+/)[0];
  const hit = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  const at = Math.max(0,hit - 24);
  return `${at ? '…' : ''}${text.slice(at,at+108)}${text.length > at+108 ? '…' : ''}`;
}
