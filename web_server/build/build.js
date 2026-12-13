// Wi-PWN 完整 Web 构建：渲染中文页面 + 美化样式 + gzip -> 生成 data.h
//
// 用法：
//   cd web_server/build && npm install && node build.js
// 依赖：sass（npm）、js-yaml（npm）
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const sass = require('sass');
const { loadLang, renderPage, renderAll, parseFrontMatter, HTML_DIR } = require('./render');

const ROOT = path.join(__dirname, '..', '..');                 // 仓库根目录
const DATA_H = path.join(ROOT, 'arduino', 'Wi-PWN', 'data.h');
const OVERRIDE = path.join(__dirname, 'theme_override.scss');
const DARK_BASE = path.join(__dirname, 'dark.css.base');
const OUT_HTML = path.join(__dirname, 'out_html');
fs.mkdirSync(OUT_HTML, { recursive: true });

// ---- 1. 语言 + 渲染上下文（中文为默认） ----
const { flat, obj } = loadLang('chinese');
const ctx = { flat, langObj: obj, captures: {}, page: {} };

// ---- 2. 轻量压缩器：去注释/多余空白，保留字符串内容 ----
function minifyJS(js) {
  return js
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
function minifyHTML(html) {
  return html
    .replace(/\n\s*\n+/g, '\n')
    .replace(/>\s+</g, '><')
    .trim();
}
function minifyCSS(css) {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,])\s*/g, '$1')
    .trim();
}

// ---- 3. 渲染 HTML 页面 ----
const htmlPages = ['index','users','attack','detector','settings','control','info','logs','setup','404'];
const htmlOutputs = {}; // resource key -> content string
for (const p of htmlPages) {
  const out = renderPage(p + '.html', ctx);
  htmlOutputs['data_' + p + '_HTML'] = minifyHTML(out);
  fs.writeFileSync(path.join(OUT_HTML, p + '.html'), out);
}

// ---- 4. 渲染 JS 文件（含 Liquid 翻译标签）----
const jsFiles = ['attack','control','detector','functions','info','logs','scan','settings','users'];
const jsOutputs = {};
for (const j of jsFiles) {
  // 剥离 Jekyll front matter（JS 文件同样以 --- 开头，不剥离会导致浏览器端语法错误）
  const raw = parseFrontMatter(fs.readFileSync(path.join(HTML_DIR, 'js', j + '.js'), 'utf8')).body;
  const jCtx = Object.assign({}, ctx, { page: { url: '/' + j } });
  const out = renderAll(raw, jCtx);
  jsOutputs['data_' + j + '_JS'] = minifyJS(out);
  fs.writeFileSync(path.join(OUT_HTML, j + '.js'), out);
}

// ---- 5. 编译 SCSS：原 main.scss + 覆盖主题 ----
let mainScss = fs.readFileSync(path.join(HTML_DIR, 'main.scss'), 'utf8');
mainScss = mainScss.replace(/\r\n/g, '\n');
if (mainScss.startsWith('---')) {
  const firstNl = mainScss.indexOf('\n');
  const afterFirst = mainScss.slice(firstNl + 1);
  const secondNl = afterFirst.indexOf('\n');
  if (afterFirst.trimStart().startsWith('---')) {
    mainScss = afterFirst.slice(secondNl + 1);
  }
}
const override = fs.readFileSync(OVERRIDE, 'utf8');
const compiled = sass.compileString(mainScss + '\n' + override, { style: 'compressed' }).css;
const mainCSS = minifyCSS(compiled);
fs.writeFileSync(path.join(OUT_HTML, 'main.css'), compiled);

// dark.css：以上游成品为基础（与语言无关），并追加少量靛蓝点缀
const darkCSS = fs.readFileSync(DARK_BASE, 'utf8');

// ---- 6. 生成 C 数组 ----
function toCArray(buf) {
  const hex = [];
  for (let i = 0; i < buf.length; i++) hex.push('0x' + buf[i].toString(16).padStart(2, '0'));
  const lines = [];
  for (let i = 0; i < hex.length; i += 28) lines.push('  ' + hex.slice(i, i + 28).join(',') + ',');
  return lines.join('\n').replace(/,$/, '');
}

const resources = Object.assign({}, htmlOutputs, jsOutputs);
resources['data_main_CSS'] = mainCSS;
resources['data_dark_CSS'] = minifyCSS(darkCSS);

// gzip 压缩（level 9）
const packed = {};
for (const [name, content] of Object.entries(resources)) {
  const gz = zlib.gzipSync(Buffer.from(content, 'utf8'), { level: 9 });
  packed[name] = gz;
  console.log(name.padEnd(22), String(content.length).padStart(7), '->', String(gz.length).padStart(6), 'bytes (gzip)');
}

// ---- 7. 替换 data.h 中的数组 ----
let datah = fs.readFileSync(DATA_H, 'utf8');
let replaced = 0;
for (const [name, gz] of Object.entries(packed)) {
  const re = new RegExp('(const char ' + name + '\\[\\] PROGMEM = \\{)([\\s\\S]*?)(\\};)');
  if (!re.test(datah)) { console.log('WARN: not found', name); continue; }
  datah = datah.replace(re, (m, pre, old, post) => pre + '\n' + toCArray(gz) + '\n' + post);
  replaced++;
}
fs.writeFileSync(DATA_H, datah);
console.log('\nreplaced arrays:', replaced, '/', Object.keys(packed).length);
console.log('data.h size:', fs.statSync(DATA_H).size, 'bytes');
console.log('preview output:', OUT_HTML);
