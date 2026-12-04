import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {prepareDocument, localSearch} from '../shared/documents.js';
import {DocumentBody, headings} from '../src/DocumentBody.js';

test('document preview sanitizes title and text before classification and validates limits', () => {
  const draft = prepareDocument({title:'Playwright 练习 learner@example.org',markdown:'练习：按角色定位\nAuthorization: Bearer dummy-secret'});
  assert.equal(draft.category,'automation');
  assert.match(draft.title, /\[REDACTED\]/);
  assert.doesNotMatch(draft.markdown, /dummy-secret/);
  assert.throws(() => prepareDocument({title:'太长'.repeat(61),markdown:'正文'}));
  assert.throws(() => prepareDocument({title:'标题',markdown:'\0'}));
});

test('search filters categories, matches Chinese and normalized English, and ranks titles', () => {
  const docs = [{title:'入门',markdown:'Playwright 角色定位',category:'automation'},{title:'Playwright 角色定位',markdown:'快照',category:'automation'},{title:'Playwright 安全',markdown:'角色定位',category:'privacy'}];
  assert.deepEqual(localSearch(docs,'ＰＬＡＹＷＲＩＧＨＴ 角色','automation'),[docs[1],docs[0]]);
  assert.deepEqual(localSearch(docs,'快照'),[docs[1]]);
  assert.deepEqual(localSearch(docs,'不存在'),[]);
});

test('article supports Markdown table and outline without raw HTML, remote images, or javascript links', () => {
  const markdown = '## 比较 **记录**\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>alert(1)</script>\n\n![图](https://example.com/private) [危险](javascript:alert%281%29)\n\n```js\nconst x = 1;\n```';
  const html = renderToStaticMarkup(React.createElement(DocumentBody, {markdown}));
  assert.match(html, /<table>|<code/);
  assert.match(html, /<table>/);
  assert.match(html, /<code/);
  assert.doesNotMatch(html, /<script|<img|javascript:|example\.com/);
  assert.deepEqual(headings(markdown),[{id:'heading-1',title:'比较 记录',depth:2}]);
  assert.match(html, /id="heading-1"/);
});
