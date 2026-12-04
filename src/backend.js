import { createClient } from '@supabase/supabase-js';

function configuration() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return null;
  try {
    const endpoint = new URL(url);
    const hosted = endpoint.protocol === 'https:' && /^[a-z0-9-]+\.supabase\.co$/.test(endpoint.hostname) && !endpoint.port;
    const local = import.meta.env.DEV && endpoint.protocol === 'http:' && ['localhost','127.0.0.1'].includes(endpoint.hostname);
    if ((!hosted && !local) || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) return null;
    if (!key.startsWith('sb_publishable_')) {
      const claims = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (claims.role !== 'anon') return null;
    }
    return { url: endpoint.origin, key };
  } catch { return null; }
}
const config = configuration();
export const backend = config ? createClient(config.url, config.key, {auth:{ flowType:'pkce' }}) : null;
export const fields = 'id,author_id,title,markdown,category,created_at';
export async function fetchLibrary() {
  const docs = [];
  for (let start = 0; ; start += 100) {
    const {data,error} = await backend.from('documents').select(fields).order('created_at',{ascending:false}).order('id').range(start,start+99);
    if (error) throw error;
    docs.push(...data);
    if (data.length < 100) return docs;
  }
}
