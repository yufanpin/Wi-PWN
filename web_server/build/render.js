// Wi-PWN Jekyll 渲染器 v2 —— 基于栈的 Liquid 子集解释器
// 支持：{{ expr | filters }}、{% t key %}、{% if/elsif/else/endif %}、{% unless %}、
//       {% capture %}{% endcapture %}、{% include %}、{% comment %}、{% raw %}、
//       site.translations[site.lang].* 路径、page.* 变量、嵌套布局
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const HTML_DIR = path.join(__dirname, '..', 'html');

// ---------- 语言文件 ----------
function loadLang(lang) {
  const obj = yaml.load(fs.readFileSync(path.join(HTML_DIR, '_i18n', lang + '.yml'), 'utf8'));
  const flat = {};
  (function walk(o, prefix) {
    for (const k of Object.keys(o)) {
      const key = prefix ? prefix + '.' + k : k;
      const v = o[k];
      if (v !== null && typeof v === 'object') walk(v, key);
      else flat[key] = String(v);
    }
  })(obj, '');
  return { obj, flat };
}

function resolvePath(obj, dotPath) {
  return dotPath.split('.').reduce((o, k) => (o && o[k] !== undefined) ? o[k] : undefined, obj);
}

// ---------- 表达式求值 ----------
// 按 | 切分过滤器（引号内不切）
function splitTop(str, sep) {
  const out = [];
  let cur = '', q = null;
  for (const ch of str) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === sep) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}
function splitFilters(expr) {
  return splitTop(expr, '|').map(s => s.trim()).filter(s => s !== '');
}
function splitArgs(str) {
  return splitTop(str, ',').map(s => s.trim());
}

function evalBase(base, ctx) {
  base = base.trim();
  if (base === 'content') return ctx.content || '';
  let m = base.match(/^'(.*)'$/s); if (m) return m[1];
  m = base.match(/^"(.*)"$/s); if (m) return m[1];
  m = base.match(/^site\.translations\[site\.lang\]\.([\w.\-]+)$/);
  if (m) { const v = resolvePath(ctx.langObj, m[1]); return v === undefined || v === null ? '' : String(v); }
  m = base.match(/^site\.translations\[site\.lang\]$/);
  if (m) return ctx.langObj;
  m = base.match(/^page\.([\w.\-]+)$/);
  if (m) { const v = ctx.page ? ctx.page[m[1]] : undefined; return v === undefined || v === null ? '' : String(v); }
  m = base.match(/^site\.([\w.\-]+)$/);
  if (m) { const v = ctx.site ? ctx.site[m[1]] : undefined; return v === undefined ? '' : String(v); }
  if (base === 'nil' || base === 'null') return '';
  if (base === 'true') return 'true';
  if (base === 'false') return 'false';
  if (/^-?\d+(\.\d+)?$/.test(base)) return base;
  // capture 变量
  if (ctx.captures && ctx.captures[base] !== undefined) return ctx.captures[base];
  // 语言字典直取
  if (ctx.flat && ctx.flat[base] !== undefined) return ctx.flat[base];
  return '';
}

function applyFilter(f, val, ctx) {
  const idx = f.indexOf(':');
  if (idx < 0) {
    const n = f.toLowerCase();
    if (n === 'capitalize') return val.charAt(0).toUpperCase() + val.slice(1);
    if (n === 'upcase') return val.toUpperCase();
    if (n === 'downcase') return val.toLowerCase();
    if (n === 'strip') return val.trim();
    return val;
  }
  const name = f.slice(0, idx).trim().toLowerCase();
  const args = splitArgs(f.slice(idx + 1));
  if (name === 'replace_first') {
    const from = args[0] !== undefined ? evalBase(args[0], ctx) : '';
    const to = args[1] !== undefined ? evalBase(args[1], ctx) : '';
    return val.replace(from, to);
  }
  if (name === 'replace') {
    const from = args[0] !== undefined ? evalBase(args[0], ctx) : '';
    const to = args[1] !== undefined ? evalBase(args[1], ctx) : '';
    return val.split(from).join(to);
  }
  if (name === 'default') {
    const d = args[0] !== undefined ? evalBase(args[0], ctx) : '';
    return (val === '' || val === undefined || val === null) ? d : val;
  }
  if (name === 'remove') {
    const from = args[0] !== undefined ? evalBase(args[0], ctx) : '';
    return val.split(from).join('');
  }
  return val;
}

function evalValue(expr, ctx) {
  const parts = splitFilters(expr);
  if (!parts.length) return '';
  let val = evalBase(parts[0], ctx);
  for (let i = 1; i < parts.length; i++) val = applyFilter(parts[i], String(val), ctx);
  return String(val);
}

function evalCondition(expr, ctx) {
  expr = expr.trim();
  if (expr === '') return true;
  // 比较运算（排除 == 内部）
  const cmp = expr.match(/^(.*?)\s*(==|!=)\s*(.*)$/);
  if (cmp) {
    const l = evalValue(cmp[1], ctx);
    const r = evalValue(cmp[3], ctx);
    return cmp[2] === '==' ? String(l) === String(r) : String(l) !== String(r);
  }
  const v = evalValue(expr, ctx);
  return !(v === '' || v === 'false' || v === undefined || v === null);
}

// ---------- 分词 ----------
function tokenize(s) {
  const out = [];
  const re = /\{\{([\s\S]*?)\}\}|\{%([\s\S]*?)%\}/g;
  let last = 0, m;
  while ((m = re.exec(s)) !== null) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'out', v: m[1] });
    else out.push({ t: 'tag', v: m[2].trim() });
    last = re.lastIndex;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}

// ---------- AST 构建（栈式，正确处理嵌套） ----------
function build(tokens) {
  let pos = 0;

  function parseList(stopNames) {
    const nodes = [];
    while (pos < tokens.length) {
      const tk = tokens[pos];
      if (tk.t === 'text') { nodes.push({ t: 'text', v: tk.v }); pos++; continue; }
      if (tk.t === 'out') { nodes.push({ t: 'out', expr: tk.v }); pos++; continue; }

      const tag = tk.v;
      const name = (tag.split(/\s+/)[0] || '').toLowerCase();
      if (stopNames.includes(name)) {
        return { nodes, stop: { name, tag } };
      }
      if (name === 'if' || name === 'unless') {
        pos++;
        const cond = tag.replace(/^(if|unless)\s+/i, '');
        const thenB = parseList(['elsif', 'else', 'endif', 'endunless']);
        let elseNodes = [];
        let branch = thenB;
        // elsif 链
        while (branch.stop && branch.stop.name === 'elsif') {
          pos++; // consume elsif
          const eCond = branch.stop.tag.replace(/^elsif\s+/i, '');
          const eThen = parseList(['elsif', 'else', 'endif', 'endunless']);
          const eElse = (eThen.stop && (eThen.stop.name === 'else' || eThen.stop.name === 'elsif'))
            ? parseElseChain(eThen) : [];
          elseNodes = [{ t: 'if', cond: eCond, then: eThen.nodes, alt: eElse }];
          branch = eThen;
        }
        if (branch.stop && branch.stop.name === 'else') {
          pos++; // consume else
          const a = parseList(['endif', 'endunless']);
          elseNodes = a.nodes;
          pos++; // consume endif/endunless
        } else if (branch.stop) {
          pos++;
        }
        nodes.push({ t: 'if', cond, then: thenB.nodes, alt: elseNodes, invert: name === 'unless' });
        continue;
      }
      if (name === 'capture') {
        pos++;
        const varName = tag.replace(/^capture\s+/i, '').trim();
        const body = parseList(['endcapture']);
        if (body.stop) pos++;
        nodes.push({ t: 'capture', name: varName, body: body.nodes });
        continue;
      }
      if (name === 'comment') {
        pos++;
        const body = parseList(['endcomment']);
        if (body.stop) pos++;
        continue;
      }
      if (name === 'raw') {
        pos++;
        const body = parseList(['endraw']);
        if (body.stop) pos++;
        nodes.push({ t: 'text', v: body.nodes.map(n => (n.t === 'text' ? n.v : '')).join('') });
        continue;
      }
      if (name === 'include') {
        pos++;
        nodes.push({ t: 'include', file: tag.replace(/^include\s+/i, '').trim() });
        continue;
      }
      if (name === 't') {
        pos++;
        nodes.push({ t: 't', key: tag.replace(/^t\s+/i, '').trim() });
        continue;
      }
      // 未知/多余标签：丢弃标签本身
      pos++;
    }
    return { nodes, stop: null };
  }

  function parseElseChain(eThen) {
    // 处理 elsif 之后的 else 分支
    if (eThen.stop && eThen.stop.name === 'else') {
      const save = pos;
      pos++; // consume else
      const a = parseList(['endif', 'endunless']);
      if (a.stop) pos++;
      return a.nodes;
    }
    return [];
  }

  const r = parseList([]);
  return r.nodes;
}

// ---------- 求值 ----------
function evalTranslation(key, ctx) {
  if (key === 'page.title' && ctx.page && ctx.page.title) {
    const t = ctx.page.title;
    return ctx.flat[t] !== undefined ? ctx.flat[t] : t;
  }
  if (ctx.flat[key] !== undefined) return ctx.flat[key];
  return '';
}

function evalNodes(nodes, ctx, out) {
  for (const n of nodes) {
    switch (n.t) {
      case 'text': out.push(n.v); break;
      case 'out': out.push(evalValue(n.expr, ctx)); break;
      case 't': out.push(evalTranslation(n.key, ctx)); break;
      case 'capture': {
        const sub = [];
        evalNodes(n.body, ctx, sub);
        ctx.captures[n.name] = sub.join('');
        break;
      }
      case 'if': {
        let cond = evalCondition(n.cond, ctx);
        if (n.invert) cond = !cond;
        const sub = [];
        evalNodes(cond ? n.then : n.alt, ctx, sub);
        out.push(sub.join(''));
        break;
      }
      case 'include': {
        const fp = path.join(HTML_DIR, '_includes', n.file);
        if (fs.existsSync(fp)) {
          const sub = [];
          const raw = fs.readFileSync(fp, 'utf8');
          evalNodes(build(tokenize(raw)), ctx, sub);
          out.push(sub.join(''));
        }
        break;
      }
    }
  }
}

// ---------- front matter ----------
// 注意：JS/部分文件的 front matter 为空（"---\n---\n"），闭合分隔符前没有内容行，
// 因此必须按行锚定（m flag），否则正则无法匹配。
function parseFrontMatter(s) {
  const norm = s.replace(/^﻿/, '');
  const m = norm.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?\n?([\s\S]*)$/m);
  if (!m) return { attrs: {}, body: s };
  let attrs = {};
  try { attrs = yaml.load(m[1]) || {}; } catch (e) { attrs = {}; }
  return { attrs, body: m[2] };
}

// ---------- 对外 API ----------
function renderSource(src, ctx) {
  const out = [];
  evalNodes(build(tokenize(src)), ctx, out);
  return out.join('');
}

function renderPage(filename, ctx) {
  const raw = fs.readFileSync(path.join(HTML_DIR, filename), 'utf8');
  const { attrs, body } = parseFrontMatter(raw);
  const pageCtx = Object.assign({}, ctx, {
    page: Object.assign({}, attrs, { url: '/' + filename }),
    captures: {}
  });
  let content = renderSource(body, pageCtx);

  let layout = attrs.layout;
  const seen = new Set();
  while (layout && !seen.has(layout)) {
    seen.add(layout);
    const lp = path.join(HTML_DIR, '_layouts', layout + '.html');
    if (!fs.existsSync(lp)) break;
    const layoutRaw = fs.readFileSync(lp, 'utf8');
    const lm = layoutRaw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---/);
    let layoutBody = layoutRaw;
    if (lm) {
      layoutBody = parseFrontMatter(layoutRaw).body;
      layout = (yaml.load(lm[1]) || {}).layout;
    } else {
      layout = undefined;
    }
    const lCtx = Object.assign({}, pageCtx, { content });
    content = renderSource(layoutBody, lCtx);
  }
  return content;
}

module.exports = { loadLang, renderPage, renderSource, renderAll: renderSource, HTML_DIR, parseFrontMatter, tokenize, build, evalNodes };
