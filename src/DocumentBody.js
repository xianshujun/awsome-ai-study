import React from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';

function textOf(node) {
  return node.type === 'text' || node.type === 'inlineCode' ? node.value :
    (node.children || []).map(textOf).join('');
}
export function headings(markdown) {
  const list = [];
  function collect() {
    return tree => {
      for (const node of tree.children) if (node.type === 'heading') {
        list.push({id:`heading-${node.position.start.line}`, title:textOf(node), depth:node.depth});
      }
    };
  }
  Markdown({children:markdown, remarkPlugins:[gfm, collect], skipHtml:true});
  return list;
}
const components = {
  img: ({alt}) => React.createElement('span', {className:'image-placeholder'}, `[图片未加载${alt ? `：${alt}` : ''}]`),
  a: ({href,children}) => /^https?:\/\//i.test(href || '') ? React.createElement('a', {href,target:'_blank',rel:'noopener noreferrer nofollow'},children) : React.createElement('span',null,children),
  table: ({children}) => React.createElement('div',{className:'table-scroll'}, React.createElement('table',null,children)),
};
for (let level=1;level<=6;level++) components[`h${level}`] = ({node,children}) => React.createElement(`h${Math.min(6,level+1)}`,{id:`heading-${node.position.start.line}`},children);
export function DocumentBody({markdown}) {
  return React.createElement('div',{className:'article'}, React.createElement(Markdown,{skipHtml:true,remarkPlugins:[gfm],components},markdown));
}
