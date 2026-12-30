// Validator kesiapan PRD (deterministik) — mode Execution-Ready.
// Menghitung skor 0–100 dari 11 kategori + daftar blocker/warning.
import { PRD_SECTIONS } from './prompts.mjs';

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

  const categories = [];
  const blockers = [];
  const addCat = (id, label, weight, checks) => {
    const passed = checks.filter((c) => c.ok).length;
    const score = checks.length ? Math.round((weight * passed) / checks.length) : 0;
    for (const c of checks) if (!c.ok && c.blocker) blockers.push(`[${label}] ${c.label}${c.detail ? ` — ${c.detail}` : ''}`);
    categories.push({ id, label, weight, score, checks });
  };
  const c = (label, ok, detail = '', blocker = false) => ({ label, ok: !!ok, detail: String(detail ?? ''), blocker });

  /* 1. Struktur */
  const missingSections = PRD_SECTIONS.filter((s) => !new RegExp(`^##\\s+${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(prd));
  addCat('structure', 'Struktur PRD (15 bagian)', 10, [
    c('Judul "# PRD — Project Requirements Document"', /^#\s*PRD\s*—\s*Project Requirements Document/m.test(prd), '', true),
    c('Panjang PRD ≥ 15.000 karakter', prd.length >= 15000, `${prd.length} karakter`),
    c('Semua 15 bagian utama ada', missingSections.length === 0, missingSections.length ? `hilang: ${missingSections.join(', ')}` : '15/15', true),
    c('Blok kode gherkin, sql, json, mermaid tersedia', ['```gherkin', '```sql', '```json', '```mermaid'].every((t) => prd.includes(t)), ''),
  ]);

  /* 2. Requirements */
  const mvpBlock = subBlock(sec(2), 'Ruang Lingkup MVP');
  addCat('requirements', 'Requirement & Aturan Bisnis', 12, [
    c('FR ≥ 10 (ID FR-xxx unik di bagian 2)', frDefined.length >= 10, `${frDefined.length} FR`),
    c('NFR ≥ 6 (NFR-xxx)', nfrDefined.length >= 6, `${nfrDefined.length} NFR`),
    c('Aturan bisnis BR ≥ 4 (BR-xxx)', brDefined.length >= 4, `${brDefined.length} BR`),
    c('Ruang Lingkup MVP menyebut ID FR', /FR-\d{1,4}/.test(mvpBlock), ''),
    c('Batasan Teknis & Operasional ada', /Batasan Teknis/i.test(sec(2)), ''),
    c('Contoh perhitungan konkret di aturan bisnis', /\d/.test(subBlock(sec(2), 'Aturan Bisnis')) && /(contoh|misal|contoh perhitungan)/i.test(subBlock(sec(2), 'Aturan Bisnis')), ''),
  ]);

  /* 3. Fitur & Acceptance Criteria */
  if (stage === 'full') {
    const orphanFr = frAll.filter((id) => !features.some((f) => (f.requirementIds || []).includes(id)));
    const knownIds = new Set(frAll);
    const unknownIds = uniq(features.flatMap((f) => f.requirementIds || []).filter((id) => !knownIds.has(id)));
    const rootsWithSpec = roots.filter((f) => f.summary && String(f.spec || '').length >= 250);
    const rootsWithAc = roots.filter((f) => hasGherkin(f.acceptanceCriteria));
    const subsWithAc = subs.filter((f) => hasGherkin(f.acceptanceCriteria));
    addCat('features', 'Fitur & Acceptance Criteria', 14, [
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
    addCat('features', 'Fitur & Acceptance Criteria (di PRD)', 14, [
      c('Core Features punya ≥ 3 fase', phases >= 3, `${phases} fase`),
      c('Core Features memuat Acceptance Criteria Gherkin (Given/When/Then)', givenCount >= 3 && whenCount >= 3 && thenCount >= 3, `Given ${givenCount} · When ${whenCount} · Then ${thenCount}`),
      c('Core Features menyebut Edge Cases', /Edge Cases/i.test(sec3), ''),
      c('Semua FR muncul di bagian 3 Core Features (tidak ada FR yatim)', frAll.length > 0 && orphanFr.length === 0, orphanFr.length ? `yatim: ${orphanFr.join(', ')}` : `${frAll.length} FR tercakup`, true),
      c('≥ 4 fitur di bagian 3 punya ID FR', featWithFr >= 4, `${featWithFr} fitur ber-ID`),
      c('Blok kode gherkin ≥ 4 di Core Features', (sec3.match(/```gherkin/g) || []).length >= 4, `${(sec3.match(/```gherkin/g) || []).length} blok`),
    ]);
  }

  /* 4. API Contract */
  const endpoints = uniq((prd.match(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+\/api\/[A-Za-z0-9_\-/{}/:.]+/g) || []).map((s) => s.replace(/\s+/g, ' ')));
  const sec8 = sec(8);
  const codes = STATUS_CODES.filter((code) => new RegExp(`\\b${code}\\b`).test(sec8));
  addCat('api', 'Kontrak API', 12, [
    c('Endpoint API ≥ 10 (METHOD /api/...)', endpoints.length >= 10, `${endpoints.length} endpoint`),
    c('Endpoint ≥ 8 (batas minimum)', endpoints.length >= 8, `${endpoints.length} endpoint`, true),
    c('Error envelope standar (error.code + error.message)', /"error"\s*:\s*\{[\s\S]*?"code"[\s\S]*?"message"/.test(prd) || /error[\s\S]{0,40}code[\s\S]{0,60}message/i.test(sec8), ''),
    c('Status code HTTP tercantum (≥ 6 macam)', codes.length >= 6, codes.join(', ')),
    c('Autentikasi API dijelaskan (Bearer/JWT/session + 401)', /(Bearer|JWT|session|cookie)/i.test(sec8) && /\b401\b/.test(sec8), ''),
    c('Konvensi pagination/filter/sort', /(page|limit)/i.test(sec8) && /(sort|filter|\bq\b)/i.test(sec8), ''),
    c('Contoh request/response JSON (≥ 2 blok)', (sec8.match(/```json/g) || []).length >= 2, `${(sec8.match(/```json/g) || []).length} blok`),
  ]);

  /* 5. Data Model */
  const sec6 = sec(6);
  const createTables = (prd.match(/CREATE\s+TABLE/gi) || []).length;
  const typeMentions = (sec6.match(/\b(uuid|varchar|text|integer|bigint|numeric|boolean|timestamp|date|jsonb|serial)\b/gi) || []).length;
  addCat('data', 'Data Model & DDL', 10, [
    c('CREATE TABLE ≥ 6 di DDL', createTables >= 6, `${createTables} tabel`),
    c('CREATE TABLE ≥ 4 (batas minimum)', createTables >= 4, `${createTables} tabel`, true),
    c('PRIMARY KEY & FOREIGN KEY/REFERENCES ada', /PRIMARY\s+KEY/i.test(prd) && /(REFERENCES|FOREIGN\s+KEY)/i.test(prd), ''),
    c('UNIQUE, CHECK, dan INDEX ada', /UNIQUE/i.test(sec6) && /CHECK\s*\(/i.test(sec6) && /CREATE\s+(UNIQUE\s+)?INDEX/i.test(sec6), ''),
    c('ERD mermaid erDiagram ada', /erDiagram/.test(prd), ''),
    c('Blok DDL SQL lengkap (```sql)', /```sql[\s\S]*?```/.test(prd), ''),
    c('Kolom bertipe terdokumentasi (≥ 15)', typeMentions >= 15, `${typeMentions} tipe`),
  ]);

  /* 6. RBAC & State Machine */
  const sec9 = sec(9);
  const tableLines = (sec9.match(/^\|.+\|\s*$/gm) || []);
  const firstRowCells = tableLines.length ? tableLines[0].split('|').filter((x) => x.trim()).length : 0;
  addCat('rbac', 'RBAC & State Machine', 8, [
    c('Matriks peran (tabel) ada', /Matriks Peran/i.test(sec9) && tableLines.length >= 6, `${tableLines.length} baris tabel`),
    c('Tabel peran punya ≥ 2 kolom peran', firstRowCells >= 3, `${firstRowCells} kolom`),
    c('State machine dengan transisi (→) ≥ 4', (sec9.match(/→|->/g) || []).length >= 4, `${(sec9.match(/→|->/g) || []).length} transisi`),
    c('Aturan kepemilikan / anti-IDOR', /(IDOR|kepemilikan|ownership)/i.test(sec9), ''),
  ]);

  /* 7. NFR & Operasional */
  const sec10 = sec(10);
  const targetWords = ['p95', 'p99', 'sla', 'uptime', 'rpo', 'rto'].filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(sec10));
  addCat('ops', 'NFR Terukur & Operasional', 10, [
    c('Target terukur: p95/p99/SLA/uptime/RPO/RTO (≥ 4 istilah)', targetWords.length >= 4, targetWords.join(', ')),
    c('Observability: logging + metrics + health check', /log/i.test(sec10) && /metric/i.test(sec10) && /health/i.test(sec10), ''),
    c('Backup & recovery', /backup/i.test(sec10) && /(restore|recovery|pemulihan)/i.test(sec10), ''),
    c('Tabel environment variable', (sec10.match(/^[A-Z][A-Z0-9_]{2,}\b/m) || []).length >= 2 || /(DATABASE_URL|_SECRET|_URL|_KEY)/.test(sec10), ''),
    c('CI/CD & rollback', /(CI\/CD|pipeline|deploy)/i.test(sec10) && /rollback/i.test(sec10), ''),
    c('Health check endpoint /api/health', prd.includes('/api/health'), ''),
  ]);

  /* 8. Security */
  const sec11 = sec(11);
  addCat('security', 'Keamanan & Kepatuhan', 6, [
    c('Baseline OWASP / ASVS', /(OWASP|ASVS)/i.test(sec11), ''),
    c('Rate limit / lockout dengan angka', /(rate.?limit|lockout|percobaan)/i.test(sec11) && /\d/.test(sec11), ''),
    c('Keamanan sesi (HttpOnly/SameSite/CSRF/JWT/session)', /(HttpOnly|SameSite|CSRF|JWT|session)/i.test(sec11), ''),
    c('PII & audit log', /PII/i.test(sec11) && /audit/i.test(sec11), ''),
  ]);

  /* 9. UI/UX */
  const sec12 = sec(12);
  const routeRows = (sec12.match(/\|\s*\/[^|\n]*\|/g) || []).length;
  addCat('uiux', 'UI/UX & Aksesibilitas', 6, [
    c('Daftar route/layar (≥ 5 route)', routeRows >= 5, `${routeRows} route`),
    c('State UI: loading, empty, error, success', /(loading|memuat)/i.test(sec12) && /(empty|kosong|belum ada)/i.test(sec12) && /(error|galat|gagal)/i.test(sec12) && /(success|sukses|berhasil)/i.test(sec12), ''),
    c('WCAG 2.2 AA / aksesibilitas', /WCAG/i.test(sec12) && /(aksesib|accessibility)/i.test(sec12), ''),
  ]);

  /* 10. Testing & DoD */
  const sec13 = sec(13);
  const testCases = (sec13.match(/TC-\d{1,4}/g) || []).length;
  addCat('testing', 'Testing & Definition of Done', 6, [
    c('Strategi pengujian: unit, integration, E2E', /unit/i.test(sec13) && /(integration|integrasi)/i.test(sec13) && /(e2e|end-to-end)/i.test(sec13), ''),
    c('Acceptance test checklist (≥ 12 baris TC)', testCases >= 12, `${testCases} test case`),
    c('Definition of Done', /Definition of Done/i.test(sec13), ''),
    c('Demo script (≥ 3 langkah)', /Demo Script/i.test(sec13) && (sec13.match(/^\s*\d+\.\s+/gm) || []).length >= 3, ''),
  ]);

  /* 11. Traceability & Konsistensi */
  const vague = (prd.match(VAGUE_RE) || []).length;
  const oqBlock = (sec(15).match(/###\s*Open Questions([\s\S]*)$/i) || [])[1] || '';
  const oqResolved = /tidak ada/i.test(oqBlock) && !/\?\s*$/m.test(oqBlock);
  const traceChecks = [
    c('Tidak ada TBD/TODO/placeholder', !/\b(TBD|TODO|lorem ipsum)\b/i.test(prd), '', true),
    c('Open Questions sudah diputuskan (tidak ada pertanyaan tersisa)', oqResolved, oqBlock.trim().slice(0, 80), true),
    c('Kata kabur (cepat/mudah/dll) ≤ 8', vague <= 8, `${vague} kemunculan`),
  ];
  if (stage === 'full') {
    const rootsWithTask = roots.filter((f) => tasks.some((t) => t.featureId === f.id));
    traceChecks.push(c('Task ≥ 12', tasks.length >= 12, `${tasks.length} task`));
    traceChecks.push(c('Semua fitur utama punya minimal 1 task', roots.length > 0 && rootsWithTask.length === roots.length, `${rootsWithTask.length}/${roots.length}`, true));
  } else {
    traceChecks.push(c('Bagian 15 memuat Di Luar Cakupan, Asumsi, Glossary', /Di Luar Cakupan/i.test(sec(15)) && /Asumsi/i.test(sec(15)) && /Glossary/i.test(sec(15)), ''));
  }
  addCat('traceability', 'Traceability & Konsistensi', 6, traceChecks);

  const score = Math.min(100, categories.reduce((sum, cat) => sum + cat.score, 0));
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
    warnings: warnings.slice(0, 20),
    categories,
    stats: {
      chars: prd.length,
      version: latest ? latest.version : null,
      fr: frDefined.length,
      nfr: nfrDefined.length,
      br: brDefined.length,
      endpoints: endpoints.length,
      tables: createTables,
      features: roots.length,
      subFeatures: subs.length,
      tasks: tasks.length,
      testCases,
      routes: routeRows,
      vague,
      orphanFr: stage === 'full'
        ? frAll.filter((id) => !features.some((f) => (f.requirementIds || []).includes(id))).length
        : frAll.filter((id) => !sec(3).includes(id)).length,
    },
    generatedAt: new Date().toISOString(),
  };
}

/* ---------------- Traceability matrix (untuk handoff) ---------------- */

export function traceabilityRows(project) {
  const docs = (project && project.documents) || [];
  const prd = docs.length ? String(docs[docs.length - 1].content || '') : '';
  const frs = definedRequirementIds(prd, 'FR');
  const features = ((project && project.features) || []).filter((f) => f && f.kind === 'feature');
  const tasks = Array.isArray(project && project.tasks) ? project.tasks : [];
  return frs.map((fr) => {
    const related = features.filter((f) => (f.requirementIds || []).includes(fr));
    const relatedTasks = tasks.filter((t) => related.some((f) => f.id === t.featureId));
    return {
      fr,
      features: related.map((f) => f.name),
      tasks: relatedTasks.map((t) => t.title),
      hasAcceptance: related.some((f) => hasGherkin(f.acceptanceCriteria)),
    };
  });
}
