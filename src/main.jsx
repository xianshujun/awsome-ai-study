import React, {useEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {categories,categoryLabel,prepareDocument,localSearch,excerpt} from '../shared/documents.js';
import {backend,fields,fetchLibrary} from './backend.js';
import {seedLibrary} from './content/seed.js';
import {DocumentBody,headings} from './DocumentBody.js';
import {Icon} from './Art.jsx';
import './style.css';

const examples = seedLibrary().lessons.map(({id,title,body,next}) => ({id,...prepareDocument({title,markdown:`## 要点\n\n${body}\n\n## 动手练习\n\n${next}`})}));
const currentDoc = () => new URLSearchParams(location.hash.slice(1)).get('doc');
const homeLink = () => location.origin + location.pathname;
const docLink = id => `#doc=${encodeURIComponent(id)}`;
const label = {login:'登录',signup:'注册',upload:'分享文档'};
const categoryIcon = id => ({automation:'stack',ai:'spark',privacy:'shield',notes:'book',other:'file'})[id] || 'stack';

function Dialog({title,onClose,children}) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); },[]);
  return <dialog className="dialog" ref={ref} aria-label={title} onCancel={onClose}><header className="dialog-head"><h2>{title}</h2><button className="icon-button" aria-label="关闭" onClick={onClose}><Icon name="close"/></button></header>{children}</dialog>;
}
function Account({mode,change,close}) {
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  async function submit(e) {
    e.preventDefault();setBusy(true);setError('');setMessage('');
    const form = new FormData(e.currentTarget);
    const credentials = {email:form.get('email').trim(),password:form.get('password')};
    try {
      const result = mode==='signup'
        ? await backend.auth.signUp({...credentials,options:{emailRedirectTo:homeLink()}})
        : await backend.auth.signInWithPassword(credentials);
      if(result.error) throw result.error;
      if(result.data.session) close();
      else setMessage('请检查收件箱，在发起注册的浏览器打开验证链接。如果你已经注册，可以直接登录。');
    } catch(e) {setError(e.status===429?'操作太频繁，请稍后重试。':'操作失败。请检查邮箱和密码；如果刚注册，请先完成邮箱验证。');}
    finally {setBusy(false);}
  }
  return <Dialog title={`邮箱${label[mode]}`} onClose={close}>
    {!backend ? <p className="notice">当前为公开示例模式。站点管理员配置 Supabase 后才能注册、登录与分享文档。</p> : <form className="form" onSubmit={submit}>
      <label className="field">邮箱<input required type="email" name="email" autoComplete="email" maxLength={254}/></label>
      <label className="field">密码<input required type="password" name="password" autoComplete={mode==='signup'?'new-password':'current-password'} minLength={mode==='signup'?8:1} maxLength={128}/></label>
      {message&&<p className="notice" role="status">{message}</p>}{error&&<p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="quiet" type="button" disabled={busy} onClick={()=>change(mode==='signup'?'login':'signup')}>{mode==='signup'?'已有账号？登录':'没有账号？注册'}</button><button className="primary" disabled={busy}>{busy?'处理中…':label[mode]}</button></div>
    </form>}
  </Dialog>;
}
function Upload({user,close,added}) {
  const [title,setTitle]=useState(''),[markdown,setMarkdown]=useState(''),[draft,setDraft]=useState(null),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  function preview(e) {
    e.preventDefault();setError('');
    try {const result=prepareDocument({title,markdown});setDraft(result);setTitle(result.title);setMarkdown(result.markdown);setConfirm(false);} catch(e){setError(e.message);}
  }
  async function load(e) {
    const file=e.target.files?.[0]; if(!file)return;
    setError('');
    try {
      if(!/\.(md|markdown|txt)$/i.test(file.name)||file.size>120000)throw Error();
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
      if([...text].length>30000)throw Error();
      setMarkdown(text);if(!title)setTitle([...file.name.replace(/\.[^.]+$/,'')].slice(0,120).join(''));
    } catch {setError('请选择 UTF-8 编码的 Markdown 或 TXT 文件（最多 30000 字）。');}
  }
  async function publish(e) {
    e.preventDefault();if(!confirm||busy||!draft)return;setBusy(true);setError('');
    try {
      const {data,error}=await backend.from('documents').insert({...draft,author_id:user.id}).select(fields).single();
      if(error)throw error;added(data);
    } catch {setError('分享失败，请确认登录未过期并稍后再试。');}
    finally {setBusy(false);}
  }
  return <Dialog title={draft?'确认脱敏与公开范围':'分享学习文档'} onClose={close}>
    <form className="form" onSubmit={draft?publish:preview}>
      {!draft?<><p className="notice">选择 Markdown / TXT 文件，或粘贴正文。只有你确认后才会公开。</p><label className="field">选择文件<input type="file" accept=".md,.markdown,.txt" onChange={load}/></label><label className="field">标题<input required value={title} maxLength={120} onChange={e=>setTitle(e.target.value)}/></label><label className="field">正文<textarea required rows={9} maxLength={30000} value={markdown} onChange={e=>setMarkdown(e.target.value)}/></label></>:<><p className="notice">公开后任何人都能阅读，也可能复制或缓存。自动脱敏不保证识别所有敏感信息，请检查以下内容。</p><strong>{draft.title} · {categoryLabel(draft.category)}</strong><pre className="preview">{draft.markdown}</pre><label className="check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/>我已检查并同意公开此文档</label></>}
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="actions">{draft&&<button type="button" className="quiet" disabled={busy} onClick={()=>{setDraft(null);setError('');}}>返回编辑</button>}<button className="primary" disabled={busy||Boolean(draft&&!confirm)}>{busy?'发布中…':draft?'发布公开文档':'预览并自动分类'}</button></div>
    </form>
  </Dialog>;
}
function Reader({doc,user,back,remove}) {
  const [status,setStatus]=useState('');
  const toc=useMemo(()=>headings(doc.markdown),[doc.markdown]);
  async function share(){try{await navigator.clipboard.writeText(location.href);setStatus('链接已复制');}catch{setStatus('请从地址栏复制当前链接');}}
  return <div className="reader"><div className="reader-main"><div className="breadcrumbs"><button className="quiet" onClick={back}>文档库</button><span>/</span>{categoryLabel(doc.category)}</div><header className="reader-head"><span className="doc-kind">{doc.created_at?'公开文档':'精选示例'}</span><h1>{doc.title}</h1><div className="reader-meta"><span>{doc.created_at?new Intl.DateTimeFormat('zh-CN').format(new Date(doc.created_at)):'拾问 · 学习文库'}</span><button className="quiet" onClick={share}>复制链接</button>{user&&doc.author_id===user.id&&<button className="quiet" onClick={async()=>{if(!window.confirm('确定删除这篇公开文档？'))return;try{await remove(doc);}catch{setStatus('删除失败，请重试');}}}>删除我的文档</button>}<span role="status">{status}</span></div></header><DocumentBody markdown={doc.markdown}/></div><nav className="toc" aria-label="本文目录"><strong>本文目录</strong>{toc.map(h=><button key={h.id} className="quiet" onClick={()=>document.getElementById(h.id)?.scrollIntoView({block:'start'})}>{h.title}</button>)}</nav></div>;
}
function App(){
  const [docs,setDocs]=useState([]),[session,setSession]=useState(null),[mode,setMode]=useState(null),[query,setQuery]=useState(''),[category,setCategory]=useState('all'),[active,setActive]=useState(currentDoc),[status,setStatus]=useState(backend?'loading':'demo'),[menu,setMenu]=useState(false);
  const user=session?.user;
  async function refresh(){try{setDocs(await fetchLibrary());setStatus('ready');}catch{setStatus('error');}}
  useEffect(()=>{
    const hash=()=>setActive(currentDoc());window.addEventListener('hashchange',hash);
    if(!backend)return()=>window.removeEventListener('hashchange',hash);
    const {data:{subscription}}=backend.auth.onAuthStateChange((_event,session)=>setSession(session));
    refresh();return()=>{subscription.unsubscribe();window.removeEventListener('hashchange',hash);};
  },[]);
  const all=useMemo(()=>[...docs,...examples],[docs]);
  const results=useMemo(()=>localSearch(all,query,category),[all,query,category]);
  const doc=all.find(d=>d.id===active);
  function go(id=null){if(id)location.hash=docLink(id);else if(location.hash)history.pushState(null,'',homeLink());setActive(id);setMenu(false);window.scrollTo(0,0);}
  function filter(id){setCategory(id);setQuery('');go();}
  async function remove(doc){const {error}=await backend.from('documents').delete().eq('id',doc.id).eq('author_id',user.id);if(error)throw error;setDocs(items=>items.filter(d=>d.id!==doc.id));go();}
  return <div className="shell"><header className="topbar"><button className="icon-button mobile-menu" aria-label="分类导航" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Icon name="list"/></button><button className="brand quiet" onClick={()=>filter('all')}><img src={`${import.meta.env.BASE_URL}mark.svg`} alt=""/><span>拾问文库<small>学习文档分享站</small></span></button><label className="top-search"><span aria-hidden="true">⌕</span><input type="search" placeholder="搜索标题或正文…" aria-label="搜索文档" value={query} maxLength={120} onChange={e=>{if(active){setCategory('all');go();}setQuery(e.target.value);}}/></label><div className="top-actions">{user?<button className="quiet" onClick={()=>backend.auth.signOut()}>退出</button>:<button className="quiet" onClick={()=>setMode('login')}>登录</button>}<button className="primary" onClick={()=>setMode(user?'upload':'signup')}><Icon name="plus"/>{user?'分享文档':'注册'}</button></div></header>
  <div className="workspace"><aside className={`sidebar ${menu?'open':''}`}><p className="nav-caption">知识空间</p><button className={`nav-item ${category==='all'?'selected':''}`} onClick={()=>filter('all')}><Icon name="home"/>全部文档</button><p className="nav-caption">文档分类</p>{categories.map(c=><button key={c.id} className={`nav-item ${category===c.id?'selected':''}`} onClick={()=>filter(c.id)}><Icon name={categoryIcon(c.id)}/>{c.label}</button>)}<div className="side-footer">公共学习文库<br/><span>阅读无需登录</span></div></aside>
    <main className="main">{doc?<Reader key={doc.id} doc={doc} user={user} back={()=>go()} remove={remove}/>:active?<div className="browse"><p className="network-note" role="status">{status==='loading'?'正在加载文档…':status==='error'?'暂时无法连接公共文档库。':'找不到这篇文档，可能已删除。'}</p><button className="quiet" onClick={()=>go()}>返回文档库</button></div>:<div className="browse"><section className="intro"><div><span className="eyebrow">学习文档分享站</span><h1>在这里，分享学到的东西</h1><p>收录学习笔记、实践手记与工具教程。打开就能读，登录后也可以分享自己的文档。</p><button className="primary" onClick={()=>setMode(user?'upload':'login')}><Icon name="plus"/>分享文档</button></div><div className="hero-figure" aria-hidden="true"><Icon name="book" size={100}/><Icon name="spark" size={24}/></div></section>
    {status!=='ready'&&<p className="network-note" role="status">{status==='demo'?'当前展示公开示例，账号和上传暂未配置。':status==='loading'?'正在加载公共文档…':'公共文档加载失败，仍可阅读内置示例。'} {status==='error'&&<button className="quiet" onClick={refresh}>重试</button>}</p>}
    <div className="categories" aria-label="筛选分类">{[{id:'all',label:'全部'},...categories].map(c=><button className={`category ${category===c.id?'selected':''}`} aria-pressed={category===c.id} key={c.id} onClick={()=>setCategory(c.id)}>{c.label}</button>)}</div>
    <div className="list-header"><h2>{query?'搜索结果':category==='all'?'全部文档':categoryLabel(category)}</h2><span>{results.length} 篇</span></div>
    <div className="doc-list">{results.length?results.map(d=><a className="doc-row" key={d.id} href={docLink(d.id)} onClick={e=>{if(!(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)){e.preventDefault();go(d.id);}}}><span className="doc-icon"><Icon name={categoryIcon(d.category)}/></span><div><strong>{d.title}</strong><p>{excerpt(d.markdown,query)}</p><small>{categoryLabel(d.category)} · {d.created_at?'社区分享':'精选示例'}</small></div><Icon name="arrow"/></a>):<p className="network-note">没有匹配的文档，试试其他关键词或分类。</p>}</div></div>}</main>
  </div>
  {mode==='upload'&&user?<Upload user={user} close={()=>setMode(null)} added={d=>{setDocs(old=>[d,...old]);setMode(null);go(d.id);}}/>:mode&&<Account key={mode} mode={mode==='upload'?'login':mode} change={setMode} close={()=>setMode(null)}/>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
