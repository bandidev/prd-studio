// Validasi kontrak mesin (OpenAPI YAML + DDL SQL) secara deterministik, tanpa dependensi eksternal.
// - parseYaml: parser subset YAML (block map/seq, flow map/seq, quoted scalar, block scalar | >).
// - validateOpenApi: struktur OpenAPI 3.x + cakupan endpoint terhadap PRD bagian 8.
// - validateSql: parser DDL PostgreSQL statis (CREATE TYPE/TABLE/INDEX, FK, PK, kolom) + cakupan tabel PRD bagian 6.
// Catatan jujur: DDL divalidasi secara statis (bukan dijalankan di engine PostgreSQL).

/* ================= PRD helpers ================= */

function splitPrdSections(prd) {
  const map = new Map();
  let current = null;
  let buf = [];
  const flush = () => { if (current !== null) map.set(current, buf.join('\n')); };
  for (const line of String(prd || '').split(/\r?\n/)) {
    const m = line.match(/^##\s+(\d+)\.\s+/);
    if (m) { flush(); current = Number(m[1]); buf = []; }
    else if (current !== null) buf.push(line);
  }
  flush();
  return map;
}

export function normPath(p) {
  let s = String(p || '').trim().replace(/[).,;:`]+$/g, '');
  s = s.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  return s;
}

// Endpoint dari tabel bagian 8: [{ method, path, key, frs }]
export function prdEndpoints(prd) {
  const sec8 = splitPrdSections(prd).get(8) || '';
  const map = new Map();
  const rows = String(sec8).split(/\r?\n/).filter((l) => /^\s*\|.*\|\s*$/.test(l));
  for (const row of rows) {
    const cells = row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (!cells.length) continue;
    const m = cells[0].match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/api\/[^\s`,|)]+)/i);
    if (!m) continue;
    const method = m[1].toUpperCase();
    const p = normPath(m[2]);
    const key = `${method} ${p}`;
    const frs = ((cells.slice(1).join(' ').match(/\bFR-\d{1,4}\b/g) || [])).map((x) => x.toUpperCase());
    const prev = map.get(key) || { method, path: p, key, frs: [] };
    prev.frs = [...new Set([...prev.frs, ...frs])];
    map.set(key, prev);
  }
  return [...map.values()];
}

// Tabel dari bullet bagian 6: "- **nama_tabel** (FR-001, FR-002): deskripsi" → [{ name, frs }]
export function prdTables(prd) {
  const sec6 = splitPrdSections(prd).get(6) || '';
  const out = [];
  const seen = new Set();
  const re = /^\s{0,2}-\s+\*\*([A-Za-z_][A-Za-z0-9_]*)\*\*([^\n]*)$/gm;
  let m;
  while ((m = re.exec(sec6))) {
    const name = m[1].toLowerCase();
    if (['erd', 'ddl', 'sql', 'constraint', 'index', 'primary', 'foreign', 'unique'].includes(name)) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    const frs = [...new Set(((m[2].match(/\bFR-\d{1,4}\b/g) || [])).map((x) => x.toUpperCase()))];
    out.push({ name, frs });
  }
  return out;
}

/* ================= Minimal YAML subset parser ================= */

function unquoteScalar(s) {
  const t = String(s || '').trim();
  if (t.startsWith('"') && t.endsWith('"') && t.length >= 2) {
    try { return JSON.parse(t); } catch { return t.slice(1, -1).replace(/\\"/g, '"'); }
  }
  if (t.startsWith("'") && t.endsWith("'") && t.length >= 2) return t.slice(1, -1).replace(/''/g, "'");
  return t;
}

function plainScalar(s) {
  let t = String(s || '').trim();
  const hash = t.search(/\s#/);
  if (hash !== -1) t = t.slice(0, hash).trim();
  if (t === '') return '';
  if (/^(null|Null|NULL|~)$/.test(t)) return null;
  if (/^(true|True|TRUE)$/.test(t)) return true;
  if (/^(false|False|FALSE)$/.test(t)) return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function parseFlow(text) {
  let pos = 0;
  const n = text.length;
  const ws = () => { while (pos < n && /\s/.test(text[pos])) pos++; };
  function quoted() {
    const q = text[pos]; let out = ''; pos++;
    while (pos < n) {
      const c = text[pos];
      if (q === "'" && c === "'" && text[pos + 1] === "'") { out += "'"; pos += 2; continue; }
      if (c === q) { pos++; break; }
      if (q === '"' && c === '\\') {
        const nx = text[pos + 1];
        out += nx === 'n' ? '\n' : nx === 't' ? '\t' : nx;
        pos += 2; continue;
      }
      out += c; pos++;
    }
    return out;
  }
  function value() {
    ws();
    const ch = text[pos];
    if (ch === '{') return map();
    if (ch === '[') return arr();
    if (ch === '"' || ch === "'") return quoted();
    const start = pos;
    while (pos < n && !',}]'.includes(text[pos])) pos++;
    return plainScalar(text.slice(start, pos));
  }
  function key() {
    ws();
    if (text[pos] === '"' || text[pos] === "'") return quoted();
    const start = pos;
    while (pos < n && !':,}'.includes(text[pos])) pos++;
    return text.slice(start, pos).trim();
  }
  function map() {
    pos++; const obj = {}; ws();
    if (text[pos] === '}') { pos++; return obj; }
    while (pos < n) {
      ws();
      if (text[pos] === '}') { pos++; break; }
      const k = key(); ws();
      let v = null;
      if (text[pos] === ':') { pos++; v = value(); }
      if (k !== '') obj[k] = v;
      ws();
      if (text[pos] === ',') { pos++; continue; }
      if (text[pos] === '}') { pos++; break; }
      pos++;
    }
    return obj;
  }
  function arr() {
    pos++; const out = []; ws();
    if (text[pos] === ']') { pos++; return out; }
    while (pos < n) {
      ws();
      if (text[pos] === ']') { pos++; break; }
      out.push(value()); ws();
      if (text[pos] === ',') { pos++; continue; }
      if (text[pos] === ']') { pos++; break; }
      pos++;
    }
    return out;
  }
  return value();
}

// Gabungkan flow collection ([...] / {...}) yang ditulis multi-baris menjadi satu baris.
function joinMultilineFlows(source) {
  const lines = source.split('\n');
  const out = [];
  let buf = '';
  let depth = 0;
  let q = null;
  const scan = (line) => {
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (q === '"' && c === '\\') { i++; continue; }
        if (c === q) q = null;
        continue;
      }
      if (c === '"' || c === "'") { q = c; continue; }
      if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) break;
      if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth = Math.max(0, depth - 1);
    }
  };
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!buf && (trimmed === '' || trimmed.startsWith('#') || /^(---|\.\.\.)$/.test(trimmed))) { out.push(raw); continue; }
    if (!buf) {
      buf = raw;
      q = null; depth = 0;
      scan(raw);
      if (depth === 0) { out.push(buf); buf = ''; }
    } else {
      buf += ' ' + trimmed;
      scan(trimmed);
      if (depth === 0) { out.push(buf); buf = ''; }
    }
  }
  if (buf) out.push(buf);
  return out.join('\n');
}

export function parseYaml(text) {
  const source = joinMultilineFlows(String(text || '').replace(/\r\n?/g, '\n'));
  if (!source.trim()) throw new Error('YAML kosong.');
  const rawLines = source.split('\n');
  const rows = rawLines.map((raw, n) => {
    const rawNoTab = raw.replace(/\t/g, '  ');
    const indent = rawNoTab.match(/^ */)[0].length;
    return { indent, text: rawNoTab.trim(), raw: rawNoTab, n };
  });
  let i = 0;
  const insignificant = (r) => !r || r.text === '' || r.text.startsWith('#') || /^(---|\.\.\.)$/.test(r.text);
  const skip = () => { while (i < rows.length && insignificant(rows[i])) i++; };
  const isSeq = (t) => t === '-' || t.startsWith('- ');

  function blockScalar(style, parentIndent) {
    const folded = style.startsWith('>');
    const collected = [];
    let base = null;
    while (i < rows.length) {
      const r = rows[i];
      if (r.text === '') {
        let j = i + 1;
        while (j < rows.length && rows[j].text === '') j++;
        if (j >= rows.length || rows[j].indent <= parentIndent) break;
        collected.push(''); i++; continue;
      }
      if (r.indent <= parentIndent) break;
      if (base === null) base = r.indent;
      collected.push(r.raw.slice(Math.min(base, r.raw.length)));
      i++;
    }
    while (collected.length && collected[collected.length - 1].trim() === '') collected.pop();
    return folded ? collected.join(' ').replace(/[ \t]+/g, ' ').trim() : collected.join('\n');
  }

  function splitKey(t) {
    if (t.startsWith('"') || t.startsWith("'")) {
      const q = t[0]; let j = 1;
      while (j < t.length) {
        if (q === "'" && t[j] === "'" && t[j + 1] === "'") { j += 2; continue; }
        if (q === '"' && t[j] === '\\') { j += 2; continue; }
        if (t[j] === q) break;
        j++;
      }
      if (j >= t.length) return null;
      const after = t.slice(j + 1).trimStart();
      if (!after.startsWith(':')) return null;
      return { key: unquoteScalar(t.slice(0, j + 1)), rest: after.slice(1).trim() };
    }
    for (let k = 0; k < t.length; k++) {
      if (t[k] === ':' && (k === t.length - 1 || t[k + 1] === ' ' || t[k + 1] === '\t')) {
        return { key: t.slice(0, k).trim(), rest: t.slice(k + 1).trim() };
      }
    }
    return null;
  }

  function scalarOrFlow(s) {
    const t = String(s || '').trim();
    if (t.startsWith('{') || t.startsWith('[')) return parseFlow(t);
    if (t.startsWith('"') || t.startsWith("'")) {
      const q = t[0]; let j = 1;
      while (j < t.length) {
        if (q === "'" && t[j] === "'" && t[j + 1] === "'") { j += 2; continue; }
        if (q === '"' && t[j] === '\\') { j += 2; continue; }
        if (t[j] === q) { j++; break; }
        j++;
      }
      return unquoteScalar(t.slice(0, j));
    }
    return plainScalar(t);
  }

  function parseNode(indent) {
    skip();
    if (i >= rows.length) return null;
    const r = rows[i];
    if (r.indent !== indent) throw new Error(`Indentasi YAML tidak konsisten pada baris ${r.n + 1}.`);
    if (isSeq(r.text)) return parseSeq(indent);
    if (splitKey(r.text)) return parseMap(indent);
    i++;
    return scalarOrFlow(r.text);
  }

  function parseMap(indent) {
    const obj = {};
    for (;;) {
      skip();
      if (i >= rows.length) break;
      const r = rows[i];
      if (r.indent < indent) break;
      if (r.indent > indent) throw new Error(`Indentasi YAML tidak konsisten pada baris ${r.n + 1}.`);
      if (isSeq(r.text)) break;
      const kv = splitKey(r.text);
      if (!kv) throw new Error(`Baris ${r.n + 1} bukan "key: value" yang valid.`);
      let rest = kv.rest;
      if (rest.startsWith('#')) rest = '';
      i++;
      if (/^[|>][+-]?\d*$/.test(rest)) {
        obj[kv.key] = blockScalar(rest, indent);
      } else if (rest === '') {
        skip();
        if (i < rows.length && rows[i].indent > indent) obj[kv.key] = parseNode(rows[i].indent);
        else if (i < rows.length && rows[i].indent === indent && isSeq(rows[i].text)) obj[kv.key] = parseSeq(indent);
        else obj[kv.key] = null;
      } else {
        obj[kv.key] = scalarOrFlow(rest);
      }
    }
    return obj;
  }

  function parseSeq(indent) {
    const arr = [];
    for (;;) {
      skip();
      if (i >= rows.length) break;
      const r = rows[i];
      if (r.indent < indent) break;
      if (r.indent > indent) throw new Error(`Indentasi YAML tidak konsisten pada baris ${r.n + 1}.`);
      if (!isSeq(r.text)) break;
      const afterDash = r.text.slice(1);
      const content = afterDash.trimStart();
      if (!content) {
        i++;
        skip();
        if (i < rows.length && rows[i].indent > indent) arr.push(parseNode(rows[i].indent));
        else arr.push(null);
        continue;
      }
      if (content.startsWith('{') || content.startsWith('[')) { arr.push(parseFlow(content)); i++; continue; }
      if (splitKey(content)) {
        const contentIndent = indent + 1 + (afterDash.length - content.length);
        rows[i] = { ...r, indent: contentIndent, text: content };
        arr.push(parseMap(contentIndent));
        continue;
      }
      arr.push(scalarOrFlow(content));
      i++;
    }
    return arr;
  }

  skip();
  if (i >= rows.length) return null;
  if (rows[i].indent > 0) throw new Error(`Indentasi YAML tidak konsisten pada baris ${rows[i].n + 1}.`);
  const value = parseNode(rows[i].indent);
  skip();
  if (i < rows.length) throw new Error(`Struktur YAML tidak dikenali pada baris ${rows[i].n + 1}.`);
  return value;
}

/* ================= OpenAPI validation ================= */

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];

export function validateOpenApi(yamlText, prd) {
  const errors = [];
  const warnings = [];
  const stats = { paths: 0, operations: 0, schemas: 0, coverage: 0, matched: 0, total: 0, missing: [], extra: [], hasErrorSchema: false, hasSecurity: false };
  let doc = null;
  try {
    doc = parseYaml(yamlText);
  } catch (e) {
    errors.push(`YAML tidak bisa diparse: ${e.message}`);
    return { ok: false, errors, warnings, stats, operations: [] };
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    errors.push('Dokumen OpenAPI harus berupa mapping YAML.');
    return { ok: false, errors, warnings, stats, operations: [] };
  }
  const ver = String(doc.openapi || '');
  if (!/^3\.\d+(\.\d+)?$/.test(ver)) errors.push('Field "openapi" harus versi 3.x (mis. 3.1.0).');
  if (!doc.info || typeof doc.info !== 'object') errors.push('Field "info" (title, version) wajib ada.');
  else {
    if (!doc.info.title) errors.push('info.title wajib ada.');
    if (!doc.info.version) errors.push('info.version wajib ada.');
  }
  const paths = doc.paths;
  if (!paths || typeof paths !== 'object' || Array.isArray(paths)) {
    errors.push('Field "paths" wajib berupa mapping.');
  }
  const operations = [];
  if (paths && typeof paths === 'object' && !Array.isArray(paths)) {
    const pathKeys = Object.keys(paths);
    stats.paths = pathKeys.length;
    if (!pathKeys.length) errors.push('paths kosong — tidak ada endpoint.');
    for (const pk of pathKeys) {
      if (!pk.startsWith('/')) errors.push(`Path "${pk}" harus diawali "/".`);
      else if (!pk.startsWith('/api')) warnings.push(`Path "${pk}" di luar konvensi /api.`);
      const item = paths[pk];
      if (!item || typeof item !== 'object' || Array.isArray(item)) { errors.push(`Path item "${pk}" harus berupa mapping.`); continue; }
      const methods = Object.keys(item).filter((k) => HTTP_METHODS.includes(k.toLowerCase()));
      const unknown = Object.keys(item).filter((k) => !HTTP_METHODS.includes(k.toLowerCase()) && !['summary', 'description', 'servers', 'parameters', '$ref'].includes(k));
      if (unknown.length) errors.push(`Path "${pk}" memuat key tidak dikenal: ${unknown.join(', ')}.`);
      if (!methods.length) { errors.push(`Path "${pk}" tidak punya operasi HTTP (get/post/...).`); continue; }
      for (const mk of methods) {
        const op = item[mk];
        if (!op || typeof op !== 'object' || Array.isArray(op)) { errors.push(`Operasi ${mk.toUpperCase()} ${pk} harus berupa mapping.`); continue; }
        const key = `${mk.toUpperCase()} ${normPath(pk)}`;
        operations.push({ method: mk.toUpperCase(), path: normPath(pk), key, rawPath: pk });
        if (!op.summary && !op.description) warnings.push(`Operasi ${mk.toUpperCase()} ${pk} tanpa summary/description.`);
        const responses = op.responses;
        if (!responses || typeof responses !== 'object' || !Object.keys(responses).length) {
          errors.push(`Operasi ${mk.toUpperCase()} ${pk} tidak punya "responses".`);
        } else {
          const codes = Object.keys(responses).map(String);
          const badCode = codes.filter((c) => c !== 'default' && !/^[1-5](\d\d|XX)$/i.test(c));
          if (badCode.length) errors.push(`Operasi ${mk.toUpperCase()} ${pk} punya status code tidak valid: ${badCode.join(', ')} (kutip angka seperti '200').`);
          if (!codes.some((c) => /^2/i.test(c))) warnings.push(`Operasi ${mk.toUpperCase()} ${pk} tidak punya respons 2xx.`);
        }
      }
    }
  }
  stats.operations = operations.length;

  const schemas = doc.components && typeof doc.components === 'object' && doc.components.schemas && typeof doc.components.schemas === 'object'
    ? Object.keys(doc.components.schemas) : [];
  stats.schemas = schemas.length;
  if (!schemas.length) errors.push('components.schemas wajib ada (minimal ErrorEnvelope & schema resource).');
  stats.hasErrorSchema = schemas.some((s) => /error/i.test(s));
  if (!stats.hasErrorSchema) warnings.push('Tidak ada schema error (mis. ErrorEnvelope) di components.schemas.');
  stats.hasSecurity = !!(doc.components && typeof doc.components === 'object' && doc.components.securitySchemes && typeof doc.components.securitySchemes === 'object' && Object.keys(doc.components.securitySchemes).length);
  if (!stats.hasSecurity) warnings.push('components.securitySchemes tidak ada.');

  // Cakupan terhadap endpoint PRD
  const want = prdEndpoints(prd);
  const have = new Set(operations.map((o) => `${o.method} ${normPath(o.path)}`));
  const wantKeys = want.map((e) => e.key);
  stats.total = wantKeys.length;
  stats.missing = wantKeys.filter((k) => !have.has(k));
  stats.matched = stats.total - stats.missing.length;
  stats.coverage = stats.total ? stats.matched / stats.total : (operations.length ? 1 : 0);
  stats.extra = [...have].filter((k) => !wantKeys.includes(k));
  if (stats.total > 0 && stats.missing.length) {
    if (stats.coverage < 0.9) errors.push(`Cakupan endpoint OpenAPI ${stats.matched}/${stats.total} < 90% — belum ada: ${stats.missing.slice(0, 8).join('; ')}${stats.missing.length > 8 ? ' …' : ''}.`);
    else warnings.push(`Endpoint PRD belum ada di OpenAPI: ${stats.missing.join('; ')}.`);
  }
  if (!operations.length) errors.push('Tidak ada operasi HTTP di paths.');

  const ok = errors.length === 0;
  return { ok, errors, warnings, stats, operations };
}

/* ================= SQL DDL static validation ================= */

function stripSqlComments(sql) {
  let out = '';
  let i = 0;
  const n = sql.length;
  let q = null;
  while (i < n) {
    const c = sql[i];
    if (q) {
      if (q === "'") {
        if (c === "'" && sql[i + 1] === "'") { out += "''"; i += 2; continue; }
        out += c; if (c === "'") q = null; i++; continue;
      }
      if (q === '"') {
        if (c === '"' && sql[i + 1] === '"') { out += '""'; i += 2; continue; }
        out += c; if (c === '"') q = null; i++; continue;
      }
      if (sql.startsWith(q, i)) { out += q; i += q.length; q = null; continue; }
      out += c; i++; continue;
    }
    if (c === "'") { q = "'"; out += c; i++; continue; }
    if (c === '"') { q = '"'; out += c; i++; continue; }
    if (c === '$') {
      const m = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) { q = m[0]; out += m[0]; i += m[0].length; continue; }
    }
    if (c === '-' && sql[i + 1] === '-') { while (i < n && sql[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && sql[i + 1] === '*') {
      i += 2;
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2; out += ' '; continue;
    }
    out += c; i++;
  }
  if (q) throw new Error('Tanda kutip atau dollar-quote SQL tidak ditutup.');
  return out;
}

function splitSqlStatements(clean) {
  const out = [];
  let cur = '';
  let q = null;
  let i = 0;
  const n = clean.length;
  while (i < n) {
    const c = clean[i];
    if (q) {
      if (q === "'") {
        if (c === "'" && clean[i + 1] === "'") { cur += "''"; i += 2; continue; }
        cur += c; if (c === "'") q = null; i++; continue;
      }
      if (q === '"') {
        if (c === '"' && clean[i + 1] === '"') { cur += '""'; i += 2; continue; }
        cur += c; if (c === '"') q = null; i++; continue;
      }
      if (clean.startsWith(q, i)) { cur += q; i += q.length; q = null; continue; }
      cur += c; i++; continue;
    }
    if (c === "'" || c === '"') { q = c; cur += c; i++; continue; }
    if (c === '$') {
      const m = clean.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) { q = m[0]; cur += m[0]; i += m[0].length; continue; }
    }
    if (c === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = ''; i++; continue;
    }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function normSqlName(name) {
  return String(name || '').trim()
    .replace(/"/g, '')
    .split('.')
    .pop()
    .toLowerCase();
}

function matchParen(s, openIdx) {
  let depth = 0;
  let q = null;
  for (let i = openIdx; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) {
        if (s[i + 1] === q) { i++; continue; }
        q = null;
      }
      continue;
    }
    if (c === "'" || c === '"') { q = c; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function splitTopLevel(s, sep = ',') {
  const out = [];
  let depth = 0;
  let q = null;
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      cur += c;
      if (c === q) {
        if (s[i + 1] === q) { cur += s[i + 1]; i++; continue; }
        q = null;
      }
      continue;
    }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === '(') depth++;
    else if (c === ')') depth--;
    if (c === sep && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function identList(s) {
  return splitTopLevel(s).map((x) => normSqlName(String(x).replace(/\s+(ASC|DESC|NULLS\s+(FIRST|LAST))$/i, '').trim()))
    .filter(Boolean);
}

const ALLOWED_SQL_START = /^(CREATE\s+(OR\s+REPLACE\s+)?(EXTENSION|SEQUENCE|SCHEMA|VIEW|MATERIALIZED\s+VIEW|FUNCTION|PROCEDURE|TRIGGER|POLICY|ROLE|RULE|DOMAIN|TYPE|TABLE|(UNIQUE\s+)?INDEX)|ALTER\s+(TABLE|TYPE|SEQUENCE|VIEW|INDEX)|COMMENT\s+ON|GRANT\s|REVOKE\s|INSERT\s+INTO|UPDATE\s|DELETE\s+FROM|SET\s|BEGIN|COMMIT|START\s+TRANSACTION|DROP\s+(TABLE|INDEX|TYPE|VIEW|SEQUENCE)|DO\s|ANALYZE|VACUUM)/i;

export function validateSql(sqlText, prd) {
  const errors = [];
  const warnings = [];
  const stats = { tables: 0, indexes: 0, foreignKeys: 0, enums: 0, checks: 0, coverage: 0, matched: 0, total: 0, missing: [], extra: [] };
  const tables = new Map();
  const enums = new Map();
  const views = new Set();
  const indexes = [];
  const alters = [];
  let statements = [];

  let clean;
  try {
    clean = stripSqlComments(String(sqlText || ''));
    statements = splitSqlStatements(clean);
  } catch (e) {
    errors.push(e.message);
    return { ok: false, errors, warnings, stats, tables: [], indexes: [] };
  }
  if (!statements.length) errors.push('DDL SQL kosong.');
  if (/\b(TBD|TODO|placeholder)\b/i.test(clean)) errors.push('DDL SQL memuat TBD/TODO/placeholder.');

  for (const rawStmt of statements) {
    const stmt = rawStmt.replace(/\s+/g, ' ').trim();
    if (!stmt) continue;
    if (!ALLOWED_SQL_START.test(stmt)) {
      errors.push(`Pernyataan SQL tidak dikenali: "${stmt.slice(0, 60)}…".`);
      continue;
    }
    let m;
    if ((m = stmt.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."]+)\s*\(/i))) {
      const name = normSqlName(m[1]);
      const openIdx = stmt.indexOf('(', m[0].length - 1);
      const closeIdx = matchParen(stmt, openIdx);
      if (closeIdx === -1) { errors.push(`CREATE TABLE ${name}: tanda kurung tidak seimbang.`); continue; }
      if (tables.has(name)) { errors.push(`Tabel "${name}" didefinisikan lebih dari sekali.`); continue; }
      const body = stmt.slice(openIdx + 1, closeIdx);
      const table = { name, columns: new Set(), pk: [], uniques: [], fks: [], checks: 0 };
      for (const item of splitTopLevel(body)) {
        if (!item) continue;
        const tableConstraint = /^(CONSTRAINT\s+("?[\w]+"?)\s+)?(PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY|EXCLUDE)\b/i.exec(item);
        if (tableConstraint) {
          const kind = tableConstraint[3].toUpperCase().replace(/\s+/g, ' ');
          if (kind === 'PRIMARY KEY') {
            const pm = item.match(/\(([^)]*)\)/);
            if (pm) table.pk.push(...identList(pm[1]));
          } else if (kind === 'UNIQUE') {
            const um = item.match(/\(([^)]*)\)/);
            if (um) table.uniques.push(...identList(um[1]));
          } else if (kind === 'FOREIGN KEY') {
            const fm = item.match(/\(([^)]*)\)\s*REFERENCES\s+([A-Za-z0-9_."]+)\s*(?:\(([^)]*)\))?/i);
            if (fm) table.fks.push({ cols: identList(fm[1]), refTable: normSqlName(fm[2]), refCols: fm[3] ? identList(fm[3]) : [] });
            else errors.push(`Tabel "${name}": FOREIGN KEY tidak memuat REFERENCES table(kolom).`);
          } else if (kind === 'CHECK') table.checks++;
          continue;
        }
        const cm = item.match(/^("([^"]+)"|[A-Za-z_][A-Za-z0-9_$]*)\s+(.+)$/);
        if (!cm) { errors.push(`Tabel "${name}": definisi kolom tidak dikenali "${item.slice(0, 50)}".`); continue; }
        const col = (cm[2] || cm[1]).toLowerCase();
        if (table.columns.has(col)) errors.push(`Tabel "${name}": kolom "${col}" duplikat.`);
        table.columns.add(col);
        const rest = cm[3];
        if (/\bPRIMARY\s+KEY\b/i.test(rest)) table.pk.push(col);
        if (/\bUNIQUE\b/i.test(rest)) table.uniques.push(col);
        if (/\bCHECK\s*\(/i.test(rest)) table.checks++;
        const ref = rest.match(/\bREFERENCES\s+([A-Za-z0-9_."]+)\s*(?:\(([^)]*)\))?/i);
        if (ref) table.fks.push({ cols: [col], refTable: normSqlName(ref[1]), refCols: ref[2] ? identList(ref[2]) : [] });
      }
      tables.set(name, table);
    } else if ((m = stmt.match(/^CREATE\s+TYPE\s+([A-Za-z0-9_."]+)\s+AS\s+ENUM\s*\(([\s\S]*)\)/i))) {
      enums.set(normSqlName(m[1]), splitTopLevel(m[2]).map((x) => unquoteScalar(x)));
    } else if ((m = stmt.match(/^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."]+)\s+ON\s+(?:ONLY\s+)?([A-Za-z0-9_."]+)\s*(?:USING\s+([A-Za-z0-9_]+)\s*)?\(/i))) {
      const openIdx = stmt.indexOf('(', m[0].length - 1);
      const closeIdx = matchParen(stmt, openIdx);
      if (closeIdx === -1) { errors.push(`CREATE INDEX ${m[2]}: tanda kurung tidak seimbang.`); continue; }
      const cols = splitTopLevel(stmt.slice(openIdx + 1, closeIdx)).map((x) => String(x).trim());
      indexes.push({ name: normSqlName(m[2]), table: normSqlName(m[3]), exprs: cols, unique: !!m[1] });
    } else if ((m = stmt.match(/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z0-9_."]+)/i))) {
      views.add(normSqlName(m[1]));
    } else if ((m = stmt.match(/^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([A-Za-z0-9_."]+)\s+(.+)$/i))) {
      alters.push({ table: normSqlName(m[1]), rest: m[2] });
    }
  }

  // Validasi tabel
  stats.tables = tables.size;
  stats.enums = enums.size;
  for (const t of tables.values()) {
    if (!t.pk.length) errors.push(`Tabel "${t.name}" tidak punya PRIMARY KEY.`);
    for (const c of [...t.pk, ...t.uniques]) if (!t.columns.has(c)) errors.push(`Tabel "${t.name}": kolom "${c}" di constraint tidak ada.`);
    stats.checks += t.checks;
    for (const fk of t.fks) {
      stats.foreignKeys++;
      for (const c of fk.cols) if (!t.columns.has(c)) errors.push(`Tabel "${t.name}": FK memakai kolom "${c}" yang tidak ada.`);
      const rt = tables.get(fk.refTable);
      if (!rt) {
        if (!views.has(fk.refTable)) errors.push(`Tabel "${t.name}": FK REFERENCES "${fk.refTable}" yang tidak ada di DDL.`);
      } else {
        for (const c of fk.refCols) if (!rt.columns.has(c)) errors.push(`Tabel "${t.name}": FK mereferensikan kolom "${fk.refTable}.${c}" yang tidak ada.`);
      }
    }
  }
  // Validasi index
  stats.indexes = indexes.length;
  for (const ix of indexes) {
    const t = tables.get(ix.table);
    if (!t) { errors.push(`CREATE INDEX "${ix.name}": tabel "${ix.table}" tidak ada.`); continue; }
    for (const ex of ix.exprs) {
      if (ex.includes('(')) continue; // index ekspresi → lewati pemeriksaan kolom
      const col = normSqlName(String(ex).replace(/\s+(ASC|DESC|NULLS\s+(FIRST|LAST))$/i, '').split(/\s/)[0]);
      if (col && !t.columns.has(col)) errors.push(`CREATE INDEX "${ix.name}": kolom "${col}" tidak ada di tabel "${ix.table}".`);
    }
  }
  // Validasi ALTER TABLE
  for (const a of alters) {
    const t = tables.get(a.table);
    if (!t) { warnings.push(`ALTER TABLE "${a.table}": tabel tidak ditemukan di DDL.`); continue; }
    const fkRe = /REFERENCES\s+([A-Za-z0-9_."]+)\s*(?:\(([^)]*)\))?/gi;
    let fm;
    while ((fm = fkRe.exec(a.rest))) {
      const ref = normSqlName(fm[1]);
      if (!tables.has(ref) && !views.has(ref)) errors.push(`ALTER TABLE "${a.table}": REFERENCES "${ref}" yang tidak ada.`);
    }
  }
  if (stats.tables === 0) errors.push('Tidak ada CREATE TABLE di DDL.');
  if (!stats.indexes) warnings.push('Tidak ada CREATE INDEX di DDL.');
  if (!stats.foreignKeys) warnings.push('Tidak ada FOREIGN KEY / REFERENCES di DDL.');

  // Cakupan tabel PRD bagian 6
  const want = prdTables(prd).map((t) => t.name);
  stats.total = want.length;
  stats.missing = want.filter((n) => !tables.has(n));
  stats.matched = stats.total - stats.missing.length;
  stats.coverage = stats.total ? stats.matched / stats.total : (tables.size ? 1 : 0);
  stats.extra = [...tables.keys()].filter((n) => !want.includes(n));
  if (stats.total > 0 && stats.missing.length) {
    if (stats.coverage < 0.9) errors.push(`Cakupan tabel schema.sql ${stats.matched}/${stats.total} < 90% — belum ada: ${stats.missing.join(', ')}.`);
    else warnings.push(`Tabel PRD belum ada di schema.sql: ${stats.missing.join(', ')}.`);
  }

  const ok = errors.length === 0;
  return {
    ok, errors, warnings, stats,
    tables: [...tables.values()].map((t) => ({ name: t.name, columns: [...t.columns], pk: t.pk, fks: t.fks })),
    indexes,
  };
}

/* ================= Combined ================= */

export function validateContracts(contracts, prd) {
  const errors = [];
  const warnings = [];
  const openapiYaml = contracts && contracts.openapiYaml ? String(contracts.openapiYaml) : '';
  const schemaSql = contracts && contracts.schemaSql ? String(contracts.schemaSql) : '';
  if (!openapiYaml.trim()) errors.push('openapi.yaml belum ada.');
  if (!schemaSql.trim()) errors.push('schema.sql belum ada.');
  const openapi = openapiYaml.trim() ? validateOpenApi(openapiYaml, prd) : { ok: false, errors: ['openapi.yaml kosong.'], warnings: [], stats: {}, operations: [] };
  const sql = schemaSql.trim() ? validateSql(schemaSql, prd) : { ok: false, errors: ['schema.sql kosong.'], warnings: [], stats: {}, tables: [], indexes: [] };
  errors.push(...openapi.errors.map((e) => `OpenAPI: ${e}`), ...sql.errors.map((e) => `SQL: ${e}`));
  warnings.push(...openapi.warnings.map((w) => `OpenAPI: ${w}`), ...sql.warnings.map((w) => `SQL: ${w}`));
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    openapi: { ok: openapi.ok, errors: openapi.errors, warnings: openapi.warnings, stats: openapi.stats },
    sql: { ok: sql.ok, errors: sql.errors, warnings: sql.warnings, stats: sql.stats },
    operations: openapi.operations || [],
    checkedAt: new Date().toISOString(),
  };
}
