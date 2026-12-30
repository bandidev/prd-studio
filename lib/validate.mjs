// Validator kesiapan PRD (deterministik) — mode Execution-Ready.
// Menghitung skor 0–100 dari 12 kategori (tahap PRD: 11 kategori; kontrak mesin dihitung di tahap penuh) + blocker/warning.
import { PRD_SECTIONS } from './prompts.mjs';
import { validateContracts, prdTables } from './contracts.mjs';

const VAGUE_RE = /\b(cepat|mudah|user-friendly|ramah pengguna|dll|dan sebagainya|sebagainya|TBD|TODO|secukupnya|dsb)\b/gi;
const STATUS_CODES = ['200', '201', '400', '401', '403', '404', '409', '422', '429', '500'];

function uniq(arr) {
  return [...new Set(arr)];
}

function splitSections(prd) {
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

function subBlock(text, heading) {
  const re = new RegExp(`###\\s*${heading}[^\\n]*\\n([\\s\\S]*?)(?=\\n###\\s|\\n##\\s|$)`, 'i');
  return (String(text || '').match(re) || [])[1] || '';
}

export function hasGherkin(text) {
  const t = String(text || '');
  return (/\bGiven\b[\s\S]*?\bWhen\b[\s\S]*?\bThen\b/i.test(t)) || (/\bDiberikan\b[\s\S]*?\bKetika\b[\s\S]*?\bMaka\b/i.test(t));
}

export function definedRequirementIds(prd, prefix) {
  const sec2 = splitSections(prd).get(2) || '';
  const re = new RegExp(`\\*\\*(${prefix}-\\d{1,4})\\*\\*`, 'g');
  return uniq((sec2.match(re) || []).map((s) => s.replace(/\*/g, '')));
}

export function allRequirementIds(prd, prefix) {
  const re = new RegExp(`\\b(${prefix}-\\d{1,4})\\b`, 'g');
  return uniq(String(prd || '').match(re) || []);
}

/* ---------------- Traceability parsers ---------------- */

function tableRows(text) {
  return String(text || '').split(/\r?\n/)
    .filter((l) => /^\s*\|.*\|\s*$/.test(l))
    .map((row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
    .filter((cells) => cells.length >= 2 && !cells.every((c) => /^:?-{2,}:?$/.test(c)));
}

// Endpoint dari tabel bagian 8 (kolom kedua = FR). Path operasional /api/health boleh tanpa FR.
export function extractEndpoints(prd) {
  const sec8 = splitSections(prd).get(8) || '';
  const map = new Map();
  for (const cells of tableRows(sec8)) {
    const m = cells[0] && cells[0].match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/api\/[^\s`,|)]+)/i);
    if (!m) continue;
    const method = m[1].toUpperCase();
    const p = m[2].replace(/[).,;:`]+$/g, '').replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
    const key = `${method} ${p}`;
    const frs = ((cells.slice(1).join(' ').match(/\bFR-\d{1,4}\b/g) || [])).map((x) => x.toUpperCase());
    const prev = map.get(key) || { method, path: p, key, frs: [] };
    prev.frs = uniq([...prev.frs, ...frs]);
    map.set(key, prev);
  }
  return [...map.values()];
}

export function extractTableMappings(prd) {
  return prdTables(prd);
}

// Test case TC-xxx di bagian 13 beserta FR yang dicakup.
export function extractTestCases(prd) {
  const sec13 = splitSections(prd).get(13) || '';
  const map = new Map();
  for (const cells of tableRows(sec13)) {
    const joined = cells.join(' ');
    const tcs = joined.match(/\bTC-\d{1,4}\b/g) || [];
    if (!tcs.length) continue;
    const frs = uniq(((joined.match(/\bFR-\d{1,4}\b/g) || [])).map((x) => x.toUpperCase()));
    for (const id of tcs) {
      const prev = map.get(id) || { id, frs: [] };
      prev.frs = uniq([...prev.frs, ...frs]);
      map.set(id, prev);
    }
  }
  return [...map.values()];
}

export function buildTraceability(project) {
  const docs = (project && project.documents) || [];
  const prd = docs.length ? String(docs[docs.length - 1].content || '') : '';
  const frs = definedRequirementIds(prd, 'FR');
  const features = ((project && project.features) || []).filter((f) => f && f.kind === 'feature');
  const tasks = Array.isArray(project && project.tasks) ? project.tasks : [];
  const endpoints = extractEndpoints(prd);
  const tables = extractTableMappings(prd);
  const tests = extractTestCases(prd);
  return frs.map((fr) => {
    const related = features.filter((f) => (f.requirementIds || []).includes(fr));
    const ids = new Set(related.map((f) => f.id));
    const relatedTasks = tasks.filter((t) => ids.has(t.featureId));
    return {
      fr,
      features: related.map((f) => f.name),
      tasks: relatedTasks.map((t) => t.title),
      endpoints: endpoints.filter((e) => e.frs.includes(fr)).map((e) => e.key),
      tables: tables.filter((t) => t.frs.includes(fr)).map((t) => t.name),
      testCases: tests.filter((t) => t.frs.includes(fr)).map((t) => t.id),
      hasAcceptance: related.some((f) => hasGherkin(f.acceptanceCriteria)),
    };
  });
}

export function traceabilityCoverage(project) {
  const rows = buildTraceability(project);
  const count = (fn) => rows.filter(fn).length;
  return {
    total: rows.length,
    features: count((r) => r.features.length > 0),
    endpoints: count((r) => r.endpoints.length > 0),
    tables: count((r) => r.tables.length > 0),
    tests: count((r) => r.testCases.length > 0),
    tasks: count((r) => r.tasks.length > 0),
    acceptance: count((r) => r.hasAcceptance),
  };
}

export function traceabilityRows(project) {
  return buildTraceability(project);
}

/* ---------------- Readiness ---------------- */

export function evaluateReadiness(project, opts = {}) {
  const stage = opts.stage === 'prd' ? 'prd' : 'full';
  const docs = (project && project.documents) || [];
  const latest = docs.length ? docs[docs.length - 1] : null;
  const prd = latest ? String(latest.content || '') : '';
  const sections = splitSections(prd);
  const sec = (n) => sections.get(n) || '';
  const features = ((project && project.features) || []).filter((f) => f && f.kind === 'feature');
  const roots = features.filter((f) => !f.parentId);
  const subs = features.filter((f) => f.parentId);
  const tasks = Array.isArray(project && project.tasks) ? project.tasks : [];

  const frDefined = definedRequirementIds(prd, 'FR');
  const nfrDefined = definedRequirementIds(prd, 'NFR');
  const brDefined = definedRequirementIds(prd, 'BR');
  const frAll = allRequirementIds(prd, 'FR');

  const parsedEndpoints = extractEndpoints(prd);
  const tableMappings = extractTableMappings(prd);
  const testCases = extractTestCases(prd);
  const endpointKeys = parsedEndpoints.length
    ? parsedEndpoints.map((e) => e.key)
    : uniq((prd.match(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/api\/[A-Za-z0-9_\-/{}/:.]+/g) || []).map((s) => s.replace(/\s+/g, ' ').replace(/[).,;:`]+$/g, '')));
  const endpointsWithoutFr = parsedEndpoints.filter((e) => !/^\/api\/health\/?$/.test(e.path) && !e.frs.length);
  const tablesWithoutFr = tableMappings.filter((t) => !t.frs.length);
  const frWithEndpoint = frDefined.filter((id) => parsedEndpoints.some((e) => e.frs.includes(id)));
  const frWithTable = frDefined.filter((id) => tableMappings.some((t) => t.frs.includes(id)));
  const frWithTest = frDefined.filter((id) => testCases.some((t) => t.frs.includes(id)));
  const pctCheck = (arr) => frDefined.length > 0 && arr.length / frDefined.length >= 0.9;
  const missingDetail = (arr) => {
    const missing = frDefined.filter((id) => !arr.includes(id));
    return `${arr.length}/${frDefined.length} FR${missing.length ? ` (belum: ${missing.join(', ')})` : ''}`;
  };

  const categories = [];
  const blockers = [];
  const addCat = (id, label, weight, checks) => {
    const passed = checks.filter((c) => c.ok).length;
    const score = checks.length ? Math.round((weight * passed) / checks.length) : 0;
    for (const c of checks) if (!c.ok && c.blocker) blockers.push(`[${label}] ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
    categories.push({ id, label, weight, score, checks });
  };
  const c = (label, ok, detail = '', blocker = false) => ({ label, ok: !!ok, detail: String(detail ?? ''), blocker });

  /* 1. Struktur (8) */
  const missingSections = PRD_SECTIONS.filter((s) => !new RegExp(`^##\\s+${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(prd));
  addCat('structure', 'Struktur PRD (15 bagian)', 8, [
    c('Judul "# PRD — Project Requirements Document"', /^#\s*PRD\s*—\s*Project Requirements Document/m.test(prd), '', true),
    c('Panjang PRD ≥ 15.000 karakter', prd.length >= 15000, `${prd.length} karakter`),
    c('Semua 15 bagian utama ada', missingSections.length === 0, missingSections.length ? `hilang: ${missingSections.join(', ')}` : '15/15', true),
    c('Blok kode gherkin, sql, json, mermaid tersedia', ['```gherkin', '```sql', '```json', '```mermaid'].every((t) => prd.includes(t)), ''),
    c('Panjang PRD ≤ 30.000 karakter (ringkas, fokus)', prd.length > 0 && prd.length <= 30000, `${prd.length} karakter`),
  ]);

  /* 2. Requirements (11) */
  const mvpBlock = subBlock(sec(2), 'Ruang Lingkup MVP');
  addCat('requirements', 'Requirement & Aturan Bisnis', 11, [
    c('FR ≥ 10 (ID FR-xxx unik di bagian 2)', frDefined.length >= 10, `${frDefined.length} FR`),
    c('NFR ≥ 6 (NFR-xxx)', nfrDefined.length >= 6, `${nfrDefined.length} NFR`),
    c('Aturan bisnis BR ≥ 4 (BR-xxx)', brDefined.length >= 4, `${brDefined.length} BR`),
    c('Ruang Lingkup MVP menyebut ID FR', /FR-\d{1,4}/.test(mvpBlock), ''),
    c('Batasan Teknis & Operasional ada', /Batasan Teknis/i.test(sec(2)), ''),
    c('Contoh perhitungan konkret di aturan bisnis', /\d/.test(subBlock(sec(2), 'Aturan Bisnis')) && /(contoh|misal|contoh perhitungan)/i.test(subBlock(sec(2), 'Aturan Bisnis')), ''),
  ]);

  /* 3. Fitur & Acceptance Criteria (13) */
  if (stage === 'full') {
    const orphanFr = frAll.filter((id) => !features.some((f) => (f.requirementIds || []).includes(id)));
    const knownIds = new Set(frAll);
    const unknownIds = uniq(features.flatMap((f) => f.requirementIds || []).filter((id) => !knownIds.has(id)));
    const rootsWithSpec = roots.filter((f) => f.summary && String(f.spec || '').length >= 250);
    const rootsWithAc = roots.filter((f) => hasGherkin(f.acceptanceCriteria));
    const subsWithAc = subs.filter((f) => hasGherkin(f.acceptanceCriteria));
    addCat('features', 'Fitur & Acceptance Criteria', 13, [
      c('≥ 4 fitur utama (produk)', roots.length >= 4, `${roots.length} fitur utama`, true),
      c('Semua fitur utama punya summary & spec ≥ 250 karakter', roots.length > 0 && rootsWithSpec.length === roots.length, `${rootsWithSpec.length}/${roots.length}`),
      c('Semua fitur utama punya Acceptance Criteria Gherkin (Given/When/Then)', roots.length > 0 && rootsWithAc.length === roots.length, `${rootsWithAc.length}/${roots.length}`, true),
      c('Sub-fitur ≥ 2', subs.length >= 2, `${subs.length} sub-fitur`),
      c('Sub-fitur punya Acceptance Criteria (≥ 70%)', subs.length === 0 ? false : subsWithAc.length / subs.length >= 0.7, `${subsWithAc.length}/${subs.length}`),
      c('Semua FR di PRD tercakup di requirementIds fitur (tidak ada FR yatim)', frAll.length > 0 && orphanFr.length === 0, orphanFr.length ? `yatim: ${orphanFr.join(', ')}` : `${frAll.length} FR tercakup`, true),
      c('requirementIds fitur hanya memakai FR yang ada di PRD', unknownIds.length === 0, unknownIds.join(', ')),
      c('Semua fitur utama punya requirementIds', roots.length > 0 && roots.every((f) => (f.requirementIds || []).length > 0), ''),
    ]);
  } else {
    const sec3 = sec(3);
    const orphanFr = frAll.filter((id) => !sec3.includes(id));
    const phases = (sec3.match(/^###\s+Fase\s+\d+/gm) || []).length;
    const givenCount = (sec3.match(/\bGiven\b/gi) || []).length;
    const whenCount = (sec3.match(/\bWhen\b/gi) || []).length;
    const thenCount = (sec3.match(/\bThen\b/gi) || []).length;
    const featWithFr = (sec3.match(/\*\*[^*\n]+\*\*\s*\(FR-\d{1,4}/g) || []).length;
    addCat('features', 'Fitur & Acceptance Criteria (di PRD)', 13, [
      c('Core Features punya ≥ 3 fase', phases >= 3, `${phases} fase`),
      c('Core Features memuat Acceptance Criteria Gherkin (Given/When/Then)', givenCount >= 3 && whenCount >= 3 && thenCount >= 3, `Given ${givenCount} · When ${whenCount} · Then ${thenCount}`),
      c('Core Features menyebut Edge Cases', /Edge Cases/i.test(sec3), ''),
      c('Semua FR muncul di bagian 3 Core Features (tidak ada FR yatim)', frAll.length > 0 && orphanFr.length === 0, orphanFr.length ? `yatim: ${orphanFr.join(', ')}` : `${frAll.length} FR tercakup`, true),
      c('≥ 4 fitur di bagian 3 punya ID FR', featWithFr >= 4, `${featWithFr} fitur ber-ID`),
      c('Blok kode gherkin ≥ 4 di Core Features', (sec3.match(/```gherkin/g) || []).length >= 4, `${(sec3.match(/```gherkin/g) || []).length} blok`),
    ]);
  }

  /* 4. API Contract (10) */
  const sec8 = sec(8);
  const codes = STATUS_CODES.filter((code) => new RegExp(`\\b${code}\\b`).test(sec8));
  addCat('api', 'Kontrak API', 10, [
    c('Endpoint API ≥ 10 (METHOD /api/...)', endpointKeys.length >= 10, `${endpointKeys.length} endpoint`),
    c('Endpoint ≥ 8 (batas minimum)', endpointKeys.length >= 8, `${endpointKeys.length} endpoint`, true),
    c('Error envelope standar (error.code + error.message)', /"error"\s*:\s*\{[\s\S]*?"code"[\s\S]*?"message"/.test(prd) || /error[\s\S]{0,40}code[\s\S]{0,60}message/i.test(sec8), ''),
    c('Status code HTTP tercantum (≥ 6 macam)', codes.length >= 6, codes.join(', ')),
    c('Autentikasi API dijelaskan (Bearer/JWT/session + 401)', /(Bearer|JWT|session|cookie)/i.test(sec8) && /\b401\b/.test(sec8), ''),
    c('Konvensi pagination/filter/sort', /(page|limit)/i.test(sec8) && /(sort|filter|\bq\b)/i.test(sec8), ''),
    c('Contoh request/response JSON (≥ 2 blok)', (sec8.match(/```json/g) || []).length >= 2, `${(sec8.match(/```json/g) || []).length} blok`),
    c('Setiap endpoint tabel bagian 8 mencantumkan ID FR (kecuali /api/health)', parsedEndpoints.length > 0 && endpointsWithoutFr.length === 0,
      parsedEndpoints.length ? (endpointsWithoutFr.length ? `tanpa FR: ${endpointsWithoutFr.map((e) => e.key).join(', ')}` : `${parsedEndpoints.length} endpoint ber-FR`) : 'tabel endpoint tidak terbaca'),
  ]);

  /* 5. Data Model (9) */
  const sec6 = sec(6);
  const createTables = (prd.match(/CREATE\s+TABLE/gi) || []).length;
  const typeMentions = (sec6.match(/\b(uuid|varchar|text|integer|bigint|numeric|boolean|timestamp|date|jsonb|serial)\b/gi) || []).length;
  addCat('data', 'Data Model & DDL', 9, [
    c('CREATE TABLE ≥ 6 di DDL', createTables >= 6, `${createTables} tabel`),
    c('CREATE TABLE ≥ 4 (batas minimum)', createTables >= 4, `${createTables} tabel`, true),
    c('PRIMARY KEY & FOREIGN KEY/REFERENCES ada', /PRIMARY\s+KEY/i.test(prd) && /(REFERENCES|FOREIGN\s+KEY)/i.test(prd), ''),
    c('UNIQUE, CHECK, dan INDEX ada', /UNIQUE/i.test(sec6) && /CHECK\s*\(/i.test(sec6) && /CREATE\s+(UNIQUE\s+)?INDEX/i.test(sec6), ''),
    c('ERD mermaid erDiagram ada', /erDiagram/.test(prd), ''),
    c('Blok DDL SQL lengkap (```sql)', /```sql[\s\S]*?```/.test(prd), ''),
    c('Kolom bertipe terdokumentasi (≥ 15)', typeMentions >= 15, `${typeMentions} tipe`),
    c('Tabel di bagian 6 dipetakan ke ID FR', tableMappings.length > 0 && tablesWithoutFr.length === 0,
      tableMappings.length ? (tablesWithoutFr.length ? `tanpa FR: ${tablesWithoutFr.map((t) => t.name).join(', ')}` : `${tableMappings.length} tabel ber-FR`) : 'bullet tabel tidak terbaca'),
  ]);

  /* 6. RBAC & State Machine (7) */
  const sec9 = sec(9);
  const tableLines = (sec9.match(/^\|.+\|\s*$/gm) || []);
  const firstRowCells = tableLines.length ? tableLines[0].split('|').filter((x) => x.trim()).length : 0;
  addCat('rbac', 'RBAC & State Machine', 7, [
    c('Matriks peran (tabel) ada', /Matriks Peran/i.test(sec9) && tableLines.length >= 6, `${tableLines.length} baris tabel`),
    c('Tabel peran punya ≥ 2 kolom peran', firstRowCells >= 3, `${firstRowCells} kolom`),
    c('State machine dengan transisi (→) ≥ 4', (sec9.match(/→|->/g) || []).length >= 4, `${(sec9.match(/→|->/g) || []).length} transisi`),
    c('Aturan kepemilikan / anti-IDOR', /(IDOR|kepemilikan|ownership)/i.test(sec9), ''),
  ]);

  /* 7. NFR & Operasional (9) */
  const sec10 = sec(10);
  const targetWords = ['p95', 'p99', 'sla', 'uptime', 'rpo', 'rto'].filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(sec10));
  addCat('ops', 'NFR Terukur & Operasional', 9, [
    c('Target terukur: p95/p99/SLA/uptime/RPO/RTO (≥ 4 istilah)', targetWords.length >= 4, targetWords.join(', ')),
    c('Observability: logging + metrics + health check', /log/i.test(sec10) && /metric/i.test(sec10) && /health/i.test(sec10), ''),
    c('Backup & recovery', /backup/i.test(sec10) && /(restore|recovery|pemulihan)/i.test(sec10), ''),
    c('Tabel environment variable', (sec10.match(/^[A-Z][A-Z0-9_]{2,}\b/m) || []).length >= 2 || /(DATABASE_URL|_SECRET|_URL|_KEY)/.test(sec10), ''),
    c('CI/CD & rollback', /(CI\/CD|pipeline|deploy)/i.test(sec10) && /rollback/i.test(sec10), ''),
    c('Health check endpoint /api/health', prd.includes('/api/health'), ''),
  ]);

  /* 8. Security (5) */
  const sec11 = sec(11);
  addCat('security', 'Keamanan & Kepatuhan', 5, [
    c('Baseline OWASP / ASVS', /(OWASP|ASVS)/i.test(sec11), ''),
    c('Rate limit / lockout dengan angka', /(rate.?limit|lockout|percobaan)/i.test(sec11) && /\d/.test(sec11), ''),
    c('Keamanan sesi (HttpOnly/SameSite/CSRF/JWT/session)', /(HttpOnly|SameSite|CSRF|JWT|session)/i.test(sec11), ''),
    c('PII & audit log', /PII/i.test(sec11) && /audit/i.test(sec11), ''),
  ]);

  /* 9. UI/UX (5) */
  const sec12 = sec(12);
  const routeRows = (sec12.match(/\|\s*\/[^|\n]*\|/g) || []).length;
  addCat('uiux', 'UI/UX & Aksesibilitas', 5, [
    c('Daftar route/layar (≥ 5 route)', routeRows >= 5, `${routeRows} route`),
    c('State UI: loading, empty, error, success', /(loading|memuat)/i.test(sec12) && /(empty|kosong|belum ada)/i.test(sec12) && /(error|galat|gagal)/i.test(sec12) && /(success|sukses|berhasil)/i.test(sec12), ''),
    c('WCAG 2.2 AA / aksesibilitas', /WCAG/i.test(sec12) && /(aksesib|accessibility)/i.test(sec12), ''),
  ]);

  /* 10. Testing & DoD (5) */
  const sec13 = sec(13);
  const testCaseIds = (sec13.match(/TC-\d{1,4}/g) || []);
  addCat('testing', 'Testing & Definition of Done', 5, [
    c('Strategi pengujian: unit, integration, E2E', /unit/i.test(sec13) && /(integration|integrasi)/i.test(sec13) && /(e2e|end-to-end)/i.test(sec13), ''),
    c('Acceptance test checklist (≥ 12 baris TC)', testCaseIds.length >= 12, `${testCaseIds.length} test case`),
    c('Definition of Done', /Definition of Done/i.test(sec13), ''),
    c('Demo script (≥ 3 langkah)', /Demo Script/i.test(sec13) && (sec13.match(/^\s*\d+\.\s+/gm) || []).length >= 3, ''),
  ]);

  /* 11. Traceability & Konsistensi (9) */
  const vague = (prd.match(VAGUE_RE) || []).length;
  const oqBlock = (sec(15).match(/###\s*Open Questions([\s\S]*)$/i) || [])[1] || '';
  const oqResolved = /tidak ada/i.test(oqBlock) && !/\?\s*$/m.test(oqBlock);
  const traceChecks = [
    c('Tidak ada TBD/TODO/placeholder', !/\b(TBD|TODO|lorem ipsum)\b/i.test(prd), '', true),
    c('Open Questions sudah diputuskan (tidak ada pertanyaan tersisa)', oqResolved, oqBlock.trim().slice(0, 80), true),
    c('Kata kabur (cepat/mudah/dll) ≤ 8', vague <= 8, `${vague} kemunculan`),
    c('≥ 90% FR dilayani endpoint di tabel bagian 8', pctCheck(frWithEndpoint), missingDetail(frWithEndpoint)),
    c('≥ 90% FR punya tabel pendukung di bagian 6', pctCheck(frWithTable), missingDetail(frWithTable)),
    c('≥ 90% FR tercakup test case TC di bagian 13', pctCheck(frWithTest), missingDetail(frWithTest)),
  ];
  if (stage === 'full') {
    const rootsWithTask = roots.filter((f) => tasks.some((t) => t.featureId === f.id));
    const traceRows = buildTraceability(project);
    const frWithTask = traceRows.filter((r) => r.tasks.length > 0).map((r) => r.fr);
    traceChecks.push(c('Task ≥ 12', tasks.length >= 12, `${tasks.length} task`));
    traceChecks.push(c('Semua fitur utama punya minimal 1 task', roots.length > 0 && rootsWithTask.length === roots.length, `${rootsWithTask.length}/${roots.length}`, true));
    traceChecks.push(c('Semua FR punya minimal 1 task (lewat fiturnya)', frDefined.length > 0 && frWithTask.length === frDefined.length,
      `${frWithTask.length}/${frDefined.length} FR${frWithTask.length < frDefined.length ? ` — belum: ${frDefined.filter((x) => !frWithTask.includes(x)).join(', ')}` : ''}`));
  } else {
    traceChecks.push(c('Bagian 15 memuat Di Luar Cakupan, Asumsi, Glossary', /Di Luar Cakupan/i.test(sec(15)) && /Asumsi/i.test(sec(15)) && /Glossary/i.test(sec(15)), ''));
  }
  addCat('traceability', 'Traceability End-to-End (FR → Fitur → Endpoint → Tabel → Test → Task)', 9, traceChecks);

  /* 12. Kontrak Mesin & Scaffold Test (9) — hanya tahap penuh */
  let contractEval = null;
  if (stage === 'full') {
    const contracts = project && project.contracts;
    const hasYaml = !!(contracts && contracts.openapiYaml);
    const hasSql = !!(contracts && contracts.schemaSql);
    contractEval = (hasYaml || hasSql) ? validateContracts(contracts || {}, prd) : null;
    const os = (contractEval && contractEval.openapi && contractEval.openapi.stats) || {};
    const ss = (contractEval && contractEval.sql && contractEval.sql.stats) || {};
    const testProject = project && project.tests;
    const testFiles = testProject && Array.isArray(testProject.files) ? testProject.files : [];
    const hasPlaywright = testFiles.some((f) => /@playwright\/test/.test(String(f.content || '')) || /\.spec\.(ts|js)$/.test(String(f.path || '')));
    const hasVitest = testFiles.some((f) => /from\s+['"]vitest['"]/.test(String(f.content || '')) || /\.test\.(ts|js)$/.test(String(f.path || '')));
    addCat('contracts', 'Kontrak Mesin & Scaffold Test', 9, [
      c('Kontrak mesin (openapi.yaml + schema.sql) tersedia untuk PRD terbaru', hasYaml && hasSql,
        contracts && contracts.prdVersion ? `versi PRD ${contracts.prdVersion}` : 'belum digenerate di langkah Handoff', true),
      c('openapi.yaml valid secara struktur (OpenAPI 3.x, info, paths, schemas)', !!(contractEval && contractEval.openapi.ok), contractEval ? `${os.operations || 0} operasi · ${os.schemas || 0} schema` : '', true),
      c('openapi.yaml mencakup ≥ 90% endpoint PRD', !!(contractEval && (os.total ? os.coverage >= 0.9 : os.operations > 0)), contractEval && os.total ? `${os.matched}/${os.total} endpoint` : ''),
      c('schema.sql valid secara statis (CREATE TABLE, PK, FK, INDEX)', !!(contractEval && contractEval.sql.ok), contractEval ? `${ss.tables || 0} tabel · ${ss.foreignKeys || 0} FK · ${ss.indexes || 0} index` : '', true),
      c('schema.sql mencakup ≥ 90% tabel PRD bagian 6', !!(contractEval && (ss.total ? ss.coverage >= 0.9 : ss.tables > 0)), contractEval && ss.total ? `${ss.matched}/${ss.total} tabel` : ''),
      c('OpenAPI memuat schema error & securitySchemes', !!(contractEval && os.hasErrorSchema && os.hasSecurity), ''),
      c('Validasi kontrak: 0 error (OpenAPI + SQL)', !!(contractEval && contractEval.ok), contractEval ? `${contractEval.errors.length} error` : 'belum divalidasi'),
      c('Scaffold test executable tersedia (Playwright + Vitest)', testFiles.length >= 2 && hasPlaywright && hasVitest,
        testFiles.length ? `${testFiles.length} file · Playwright ${hasPlaywright ? 'ya' : 'tidak'} · Vitest ${hasVitest ? 'ya' : 'tidak'}` : 'belum digenerate di langkah Handoff'),
    ]);
  }

  const totalWeight = categories.reduce((sum, cat) => sum + cat.weight, 0);
  const rawScore = categories.reduce((sum, cat) => sum + cat.score, 0);
  const score = Math.min(100, Math.round((rawScore / (totalWeight || 1)) * 100));
  const threshold = 90;
  const ready = score >= threshold && blockers.length === 0;
  const warnings = [];
  for (const cat of categories) for (const chk of cat.checks) if (!chk.ok && !chk.blocker) warnings.push(`[${cat.label}] ${chk.label}${chk.detail ? ` — ${chk.detail}` : ''}`);

  return {
    stage,
    score,
    threshold,
    ready,
    blockers,
    warnings: warnings.slice(0, 24),
    categories,
    stats: {
      chars: prd.length,
      version: latest ? latest.version : null,
      fr: frDefined.length,
      nfr: nfrDefined.length,
      br: brDefined.length,
      endpoints: endpointKeys.length,
      endpointsWithFr: parsedEndpoints.filter((e) => e.frs.length > 0 || /^\/api\/health\/?$/.test(e.path)).length,
      tables: createTables,
      tablesMapped: tableMappings.length,
      features: roots.length,
      subFeatures: subs.length,
      tasks: tasks.length,
      testCases: testCaseIds.length,
      routes: routeRows,
      vague,
      frEndpointCoverage: frWithEndpoint.length,
      frTableCoverage: frWithTable.length,
      frTestCoverage: frWithTest.length,
      contractsOk: !!(contractEval && contractEval.ok),
      contractErrors: contractEval ? contractEval.errors.length : null,
      testFiles: stage === 'full' ? (((project && project.tests) || {}).files || []).length : 0,
      orphanFr: stage === 'full'
        ? frAll.filter((id) => !features.some((f) => (f.requirementIds || []).includes(id))).length
        : frAll.filter((id) => !sec(3).includes(id)).length,
    },
    generatedAt: new Date().toISOString(),
  };
}
