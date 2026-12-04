// Best-effort privacy filter for plain text; not a detector for arbitrary secrets.
// Keep this module dependency-free so the same filter can run in a browser.
const MASK = '[REDACTED]';
const key = /(?<![\w-])(["']?)(?:(?:[a-z\d]+[_-])*(?:api[_ -]?key|access[_ -]?key(?:[_ -]?id)?|(?:client[_ -]?)?secret(?:[_ -]?(?:access[_ -]?)?key)?|(?:access|auth|refresh|session|id|private|client|security)[_ -]?token|token|password|passwd|pwd|passphrase|private[_ -]?key|connection[_ -]?string|credentials?|authorization|(?:set-)?cookies?|localStorage|sessionStorage|user[_ -]?name|(?:session|user|student|employee|patient|national|device|client)[_ -]?id|account[_ -]?(?:id|number)|id[_ -]?(?:card|number)|ssn|e-?mail|phone(?:[_ -]?number)?|address|full[_ -]?name)|身份证(?:号(?:码)?)?|学号|工号|姓名|手机号(?:码)?|密码|密钥|令牌)\1[ \t]*[:=：][ \t]*/gi;

function quotedEnd(s, i) {
  const q = s[i++];
  for (; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === q) return i + 1;
  }
  return s.length;
}

function structuredEnd(s, i) {
  let depth = 0;
  for (; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") i = quotedEnd(s, i) - 1;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return i + 1;
  }
  return s.length; // fail closed on an incomplete value
}

function heredocEnd(s, start, marker) {
  let i = s.indexOf('\n', start);
  while (i !== -1) {
    const next = s.indexOf('\n', i + 1);
    const end = next === -1 ? s.length : next;
    if (s.slice(i + 1, end).trim() === marker) return end;
    i = next;
  }
  return s.length;
}

// Shell-quoted curl headers end at the matching quote, not at end of line.
function maskHeaderArgs(s) {
  const flag = /(?:^|(?<=\s))(?:-H[ \t]*|--header(?:=|[ \t]+))(["'])(?:proxy-)?authorization[ \t]*:[ \t]*/gi;
  const parts = [];
  let from = 0, m;
  while ((m = flag.exec(s))) {
    const q = m[1];
    const start = m.index + m[0].indexOf(q);
    const end = quotedEnd(s, start);
    const closed = end > start + 1 && s[end - 1] === q;
    parts.push(s.slice(from, start + 1), MASK, closed ? q : '');
    flag.lastIndex = from = end;
  }
  return parts.join('') + s.slice(from);
}

const sensitiveParam = /^(?:code|state|session(?:_?state|_?id)?|sid|(?:access|refresh|id|auth|security)[_-]?token|token|api[_-]?key|key|password|secret|signature|sig|policy|key-pair-id|awsaccesskeyid|googleaccessid|x-(?:amz|goog)-[\w-]+|wss?)$/i;
const signedParam = /^(?:sig(?:nature)?|policy|key-pair-id|awsaccesskeyid|googleaccessid|x-(?:amz|goog)-[\w-]+|wss?)$/i;
function paramName(raw) {
  try { return decodeURIComponent(raw); } catch { return raw; }
}

function maskBrowserUrls(s) {
  // Debug endpoints need not have a /devtools path (hosted CDP is common).
  // Strip the entire WebSocket URL; signed HTTP URLs are also a single secret.
  s = s.replace(/\b(?:wss?|https?|devtools|chrome-devtools):\/\/[^\s<>"'`]+/gi, url => {
    if (!/\bwss?(?::\/\/|%3a%2f%2f)/i.test(url)) {
      let signed = false;
      for (const m of url.matchAll(/[?&#;]([^?&#;=]+)=/g)) {
        if (signedParam.test(paramName(m[1]))) { signed = true; break; }
      }
      if (!signed) return url;
    }
    return MASK + (url.match(/[).,!?;，。；）]+$/u)?.[0] || '');
  });
  // Includes relative callbacks, fragments, HTML-escaped &, and encoded keys.
  // Keep benign parameters and the surrounding note, including on repeat runs.
  return s.replace(/([?&#;])([\w.%~-]+)=([^\s&#;<>"'`]*)/gi, (all, sep, name, value) => {
    if (!sensitiveParam.test(paramName(name)) || !value) return all;
    return sep + name + '=' + MASK + (value.match(/[).,!?，。；）]+$/u)?.[0] || '');
  });
}

function maskFields(s) {
  const parts = [];
  let from = 0, m;
  key.lastIndex = 0;
  while ((m = key.exec(s))) {
    const start = key.lastIndex;
    let i = start;
    while (i < s.length && /\s/.test(s[i])) i++;
    const triple = s.slice(i, i + 3);
    if (triple === '"""' || triple === "'''" || triple === '```') {
      const end = s.indexOf(triple, i + 3);
      i = end === -1 ? s.length : end + 3;
    } else if (s.startsWith('<<', i)) {
      const label = /^<<-?\s*["']?([\w-]+)/.exec(s.slice(i));
      i = label ? heredocEnd(s, i, label[1]) : s.length;
    } else if (s[i] === '"' || s[i] === "'") i = quotedEnd(s, i);
    else if (s[i] === '{' || s[i] === '[') i = structuredEnd(s, i);
    else {
      // A bare field may be an entire HTTP header, shell assignment or YAML
      // block. Don't split at spaces, commas, or semicolons inside its value.
      const end = s.indexOf('\n', i);
      i = end < 0 ? s.length : end;
      while (i < s.length && /[ \t\r\n]/.test(s[i + 1] || 'x')) {
        const next = s.indexOf('\n', i + 1);
        i = next < 0 ? s.length : next;
      }
    }
    parts.push(s.slice(from, start), MASK);
    from = i;
    key.lastIndex = i;
  }
  return parts.join('') + s.slice(from);
}

export function redact(text) {
  if (typeof text !== 'string') throw new TypeError('Expected text');
  let s = text.replace(/-----BEGIN ([A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?)-----[\s\S]*?(?:-----END \1-----|$)/g, MASK);
  s = maskFields(maskBrowserUrls(maskHeaderArgs(s)));
  return s
    .replace(/(\b[a-z][a-z\d+.\-]{0,31}:\/\/)[^\s/@]+@/gi, '$1' + MASK + '@')
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9+/._~=-]+/gi, MASK)
    .replace(/\b(?:sk-(?:[\w-]{8,})|(?:gh[pousr]_|github_pat_|glpat-|hf_|npm_|pypi-|xox[baprs]-)[\w-]{6,}|(?:sk|rk)_(?:test|live)_[\w-]+|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[\w-]{35}|eyJ[\w-]*\.[\w-]+\.[\w-]*)/g, MASK)
    .replace(/(?<![\w.!#$%&'*+/=?^`{|}~-])[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)+/g, MASK)
    .replace(/\b[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\b/gi, MASK)
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, MASK)
    .replace(/(?<!\d)\d{17}[\dXx](?!\d)|\b\d{3}-\d{2}-\d{4}\b/g, MASK)
    .replace(/(?<!\d)(?:\+?\d[ .()-]*){9,18}\d(?!\d)/g, MASK)
    .replace(/(\/(?:Users|home)\/|\b[A-Z]:\\Users\\)[^/\\\s]+/gi, '$1' + MASK);
}
