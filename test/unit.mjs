// Unit test untuk parser, normalizer, dan prompt (tanpa jaringan).
import assert from 'node:assert/strict';
import { extractJson, normalizeQuestions, normalizeFeatures, normalizeRoadmap, normalizeTasks, normalizeCritic, normalizeContracts, normalizeTests } from '../lib/parse.mjs';
import { SYSTEM_FEATURES, SYSTEM_TASKS, PRD_SECTIONS, prdMessages, questionsMessages, featuresMessages, featuresCompactMessages, featuresRepairMessages, roadmapMessages, tasksMessages, reviseMessages, reviseIssuesMessages, compactMessages, criticMessages, contractsMessages, contractsRepairMessages, testsMessages, titleMessages } from '../lib/prompts.mjs';
import { evaluateReadiness, traceabilityRows, traceabilityCoverage, buildTraceability, extractEndpoints, extractTestCases, hasGherkin, definedRequirementIds } from '../lib/validate.mjs';
import { parseYaml, validateOpenApi, validateSql, validateContracts, prdEndpoints, prdTables, normPath } from '../lib/contracts.mjs';
import { MOCK_PRD, MOCK_CONTRACTS, MOCK_TESTS, MOCK_FEATURES, MOCK_TASKS } from './mock-llm.mjs';
import { TECH_FIELDS, DEFAULT_TECH_STACK } from '../lib/options.mjs';
import { normalizeConfig } from '../lib/llm.mjs';

let pass = 0;
let fail = 0;
function t(name, fn) {
  try { fn(); pass += 1; console.log('PASS ', name); }
  catch (e) { fail += 1; console.log('FAIL ', name, '→', e.message); }
}

/* ---------- extractJson ---------- */
t('extractJson: JSON polos', () => assert.deepEqual(extractJson('{"a":1}'), { a: 1 }));
t('extractJson: code fence', () => assert.deepEqual(extractJson('```json\n{"a":[1,2]}\n```'), { a: [1, 2] }));
t('extractJson: ada teks pembuka/penutup', () => assert.deepEqual(extractJson('Berikut hasilnya:\n{"ok":true}\nSemoga membantu!'), { ok: true }));
t('extractJson: array', () => assert.deepEqual(extractJson('Hasil: [1,2,3] selesai'), [1, 2, 3]));
t('extractJson: bukan JSON → error', () => assert.throws(() => extractJson('bukan json sama sekali'), /bukan JSON/));
t('extractJson: trailing comma diperbaiki', () => { assert.deepEqual(extractJson('{"a":1,"b":[1,2,],}'), { a: 1, b: [1, 2] }); assert.deepEqual(extractJson('Hasil:\n```json\n{"x":{"y":2,},}\n```'), { x: { y: 2 } }); });

/* ---------- normalizeQuestions ---------- */
const nq = normalizeQuestions({ questions: [
  { id: 'real-user', question: 'Q1?', type: 'text', suggested: 'Jawaban teks', basis: 'chat' },
  { id: 'first-win', question: 'Q2?', type: 'single_choice', options: ['A', 'B'], suggested: 'C' },
  { id: 'must-have', question: 'Q3?', type: 'multi_choice', options: ['X', 'Y'], suggested: ['Y', 'Z'] },
  { id: 'x', question: 'Q4?', type: 'unknown_type', options: ['A'], suggested: 'teks bebas' },
] });
t('normalizeQuestions: jumlah & tipe', () => { assert.equal(nq.length, 4); assert.equal(nq[0].type, 'text'); assert.equal(nq[1].type, 'single_choice'); assert.equal(nq[2].type, 'multi_choice'); assert.equal(nq[3].type, 'text'); });
t('normalizeQuestions: suggested single ditambahkan ke options', () => { assert.ok(nq[1].options.includes('C')); assert.equal(nq[1].suggested, 'C'); });
t('normalizeQuestions: suggested multi jadi array & masuk options', () => { assert.deepEqual(nq[2].suggested, ['Y', 'Z']); assert.ok(nq[2].options.includes('Z')); });
t('normalizeQuestions: basis default guess & required true', () => { assert.equal(nq[1].basis, 'guess'); assert.equal(nq[1].required, true); });
t('normalizeQuestions: kosong → error', () => assert.throws(() => normalizeQuestions({ questions: [] }), /pertanyaan yang valid/));

/* ---------- normalizeFeatures ---------- */
const nf = normalizeFeatures({ features: [
  { name: 'Prototipe', phase: 0, spec: 'x' }, // fitur sistem → harus dibuang
  { name: 'Manajemen Produk', summary: 'Kelola produk', phase: 1, spec: '### Tujuan\nA', subFeatures: [
    { name: 'Tambah Produk', summary: 'Form', spec: '### Tujuan\nB' },
    { name: 'Hapus Produk', summary: 'Hapus', spec: '### Tujuan\nC' },
  ] },
  { name: 'Kasir Cepat', phase: 2, spec: '### Tujuan\nD' },
  { name: '', phase: 1 },
  { name: 'Laporan', phase: 99, spec: '' },
] });
t('normalizeFeatures: fitur sistem dibuang, item kosong dilewati', () => { assert.equal(nf.length, 5); assert.ok(!nf.some((f) => f.name === 'Prototipe')); });
t('normalizeFeatures: root & sub punya parentId benar', () => { const root = nf.find((f) => f.name === 'Manajemen Produk'); const subs = nf.filter((f) => f.parentId === root.id); assert.equal(subs.length, 2); assert.equal(subs[0].name, 'Tambah Produk'); });
t('normalizeFeatures: phase di-clamp 1..9', () => { assert.equal(nf.find((f) => f.name === 'Laporan').phase, 9); });
t('normalizeFeatures: id unik & kind feature', () => { assert.equal(new Set(nf.map((f) => f.id)).size, nf.length); assert.ok(nf.every((f) => f.kind === 'feature' && f.status === 'planned')); });
t('normalizeFeatures: kosong → error', () => assert.throws(() => normalizeFeatures({ features: [] }), /fitur yang valid/));

/* ---------- normalizeRoadmap ---------- */
const nr = normalizeRoadmap({ phases: [
  { name: 'Fase 1 — Fondasi', goal: 'G', features: ['A', { name: 'B' }], deliverables: ['D1'], exit_criteria: ['E1', 'E2'] },
  { title: 'Fase 2', description: 'Desc', features: [] },
  { name: '' },
], stages: [{ name: 'Tahap 1', description: 'S', phases: [1, 'dua'] }, { name: '' }] });
t('normalizeRoadmap: phases & alias exit_criteria', () => { assert.equal(nr.phases.length, 2); assert.deepEqual(nr.phases[0].features, ['A', 'B']); assert.deepEqual(nr.phases[0].exitCriteria, ['E1', 'E2']); assert.equal(nr.phases[1].name, 'Fase 2'); });
t('normalizeRoadmap: stages & phases campuran', () => { assert.equal(nr.stages.length, 1); assert.deepEqual(nr.stages[0].phases, [1, 'dua']); });
t('normalizeRoadmap: tanpa phases → error', () => assert.throws(() => normalizeRoadmap({ stages: [] }), /roadmap yang valid/));

/* ---------- normalizeTasks ---------- */
const feats = [
  { id: 'f1', name: 'Manajemen Produk', kind: 'feature' },
  { id: 'f2', name: 'Kasir Cepat', kind: 'feature' },
  { id: 's1', name: 'Keranjang Belanja', kind: 'feature' },
];
const nt = normalizeTasks({ tasks: [
  { feature: 'manajemen produk', title: 'Buat skema produk', description: 'desc', layer: 'DATABASE', priority: 'HIGH' },
  { feature: 'Keranjang Belanja', title: 'Implementasi keranjang', layer: 'frontend' },
  { feature: 'Tidak Ada', title: 'Task umum', layer: 'aneh', priority: 'aneh' },
  { feature: 'Kasir Cepat', title: 'Buat skema produk', layer: 'backend' }, // duplikat judul beda fitur → tetap
  { feature: 'Kasir Cepat', title: 'Implementasi keranjang', layer: 'backend' }, // duplikat judul+fitur → dibuang
  { feature: 'Kasir Cepat', title: '' },
] }, feats);
t('normalizeTasks: pencocokan nama fitur case-insensitive', () => { assert.equal(nt[0].featureId, 'f1'); assert.equal(nt[0].layer, 'database'); assert.equal(nt[0].priority, 'high'); });
t('normalizeTasks: fitur tak dikenal → featureId null, layer/priority fallback', () => { const u = nt.find((x) => x.title === 'Task umum'); assert.equal(u.featureId, null); assert.equal(u.layer, null); assert.equal(u.priority, 'medium'); });
t('normalizeTasks: judul sama beda fitur tetap; duplikat fitur+judul dibuang; judul kosong dilewati', () => {
  assert.equal(nt.length, 5);
  assert.equal(nt.filter((x) => x.title === 'Implementasi keranjang').length, 2); // s1 & f2
  const dup = normalizeTasks({ tasks: [
    { feature: 'Kasir Cepat', title: 'Judul Sama', layer: 'backend' },
    { feature: 'kasir cepat', title: 'judul sama', layer: 'frontend' },
  ] }, feats);
  assert.equal(dup.length, 1);
});
t('normalizeTasks: status todo & posisi berurutan', () => { assert.ok(nt.every((x, i) => x.status === 'todo' && x.position === i)); });
t('normalizeTasks: kosong → error', () => assert.throws(() => normalizeTasks({ tasks: [] }, feats), /task yang valid/));

/* ---------- prompts & options ---------- */
const project = {
  idea: 'Aplikasi kasir untuk warung', language: 'id',
  techStack: { backend: 'nodejs', database: 'postgresql', frontend: 'ai-pilih', deployment: 'docker' },
  experience: 'beginner', budget: 'Belum tahu', extras: ['Catatan uji'],
  questionAnswers: {
    questions: [
      { id: 'q1', question: 'Siapa penggunanya?', type: 'text', suggested: 'Pemilik warung' },
      { id: 'q2', question: 'Fitur wajib?', type: 'multi_choice', options: ['A', 'B'], suggested: ['A'] },
    ],
    answers: { q1: 'Pemilik warung kelontong', q2: ['A', 'B'] },
  },
};
const pm = prdMessages(project);
t('prdMessages: system memuat 7 heading wajib', () => {
  for (const h of ['# PRD — Project Requirements Document', '## 1. Overview', '## 2. Requirements', '## 3. Core Features', '## 4. User Flow', '## 5. Architecture', '## 6. Database Schema', '## 7. Tech Stack']) assert.ok(pm.system.includes(h), 'missing ' + h);
});
t('prdMessages: user memuat ide, jawaban, tech stack, catatan', () => {
  const u = pm.messages[0].content;
  for (const s of ['Aplikasi kasir untuk warung', 'Pemilik warung kelontong', 'A, B', 'Node.js (Express/Fastify)', 'PostgreSQL', 'Docker', 'Biarkan AI pilih', 'Catatan uji', 'Bahasa Indonesia']) assert.ok(u.includes(s), 'missing ' + s);
});
t('prdMessages: bahasa en → English', () => { const pe = prdMessages({ ...project, language: 'en' }); assert.ok(pe.system.includes('Bahasa: English') || pe.system.includes('Bahasa: English') || pe.system.includes('English')); });
t('questionsMessages: skema JSON & bahasa', () => { const q = questionsMessages(project); assert.ok(q.system.includes('single_choice') && q.system.includes('multi_choice') && q.system.includes('suggested') && q.system.includes('Bahasa Indonesia')); assert.ok(q.messages[0].content.includes('Aplikasi kasir untuk warung')); });
t('titleMessages & reviseMessages', () => { assert.ok(titleMessages(project).system.includes('judul')); const r = reviseMessages(project, '# PRD lama', 'Tambah keamanan'); assert.ok(r.system.includes('editor PRD senior') && r.messages[0].content.includes('# PRD lama') && r.messages[0].content.includes('Tambah keamanan')); });
t('featuresMessages: skema fitur + subFeatures', () => { const f = featuresMessages(project, '# PRD isi'); assert.ok(f.system.includes('subFeatures') && f.system.includes('### Tujuan') && f.system.includes('### Selesai bila') && f.messages[0].content.includes('# PRD isi')); });
t('roadmapMessages & tasksMessages memuat daftar fitur', () => { const fs = [{ name: 'Manajemen Produk', phase: 1, summary: 'S', parentId: null }]; const r = roadmapMessages(project, '# PRD isi', fs); const k = tasksMessages(project, '# PRD isi', fs); assert.ok(r.messages[0].content.includes('Manajemen Produk') && r.system.includes('exitCriteria')); assert.ok(k.messages[0].content.includes('Manajemen Produk') && k.system.includes('layer')); });
t('SYSTEM_FEATURES: 3 fitur (prototype, implementation, testing)', () => { assert.deepEqual(SYSTEM_FEATURES.map((f) => f.kind), ['prototype', 'implementation', 'testing']); assert.ok(SYSTEM_FEATURES.every((f) => f.spec.length > 50)); });
t('SYSTEM_TASKS: 6 task standar', () => { assert.equal(SYSTEM_TASKS.length, 6); assert.deepEqual(SYSTEM_TASKS.map((t) => t.feature), ['Implementasi', 'Prototipe', 'Testing', 'Implementasi', 'Implementasi', 'Implementasi']); });
t('options: 4 tech field dengan opsi ai-pilih', () => { assert.equal(TECH_FIELDS.length, 4); for (const f of TECH_FIELDS) { assert.equal(f.options[0].value, 'ai-pilih'); assert.ok(f.options.length > 10); } assert.equal(DEFAULT_TECH_STACK.backend, 'ai-pilih'); });
t('normalizeConfig: temperature 0..2, maxTokens 256..262144', () => {
  const hi = normalizeConfig({ provider: 'openai', temperature: 9, maxTokens: 999999 });
  assert.equal(hi.temperature, 2);
  assert.equal(hi.maxTokens, 262144);
  const lo = normalizeConfig({ provider: 'openai', temperature: -5, maxTokens: 1 });
  assert.equal(lo.temperature, 0);
  assert.equal(lo.maxTokens, 256);
  const max = normalizeConfig({ provider: 'openai', temperature: 2, maxTokens: 128000 });
  assert.equal(max.temperature, 2);
  assert.equal(max.maxTokens, 128000);
});

/* ---------- Execution-Ready: prompt 15 bagian & normalizer baru ---------- */
t('PRD_SECTIONS: 15 bagian & prompt memuat semuanya', () => {
  assert.equal(PRD_SECTIONS.length, 15);
  const sys = prdMessages(project).system;
  for (const s of PRD_SECTIONS) assert.ok(sys.includes(`## ${s}`), 'missing ## ' + s);
  for (const kw of ['FR-001', 'NFR-001', 'BR-001', '```gherkin', 'erDiagram', 'CREATE TABLE', 'openapi', 'OWASP', 'WCAG', 'Definition of Done', 'Demo Script', 'Tidak ada — semua pertanyaan sudah diputuskan']) assert.ok(sys.toLowerCase().includes(kw.toLowerCase()), 'missing ' + kw);
});
t('criticMessages: skema JSON penilaian', () => { const c = criticMessages(project, '# PRD'); assert.ok(c.system.includes('"score"') && c.system.includes('"issues"') && c.system.includes('blocker')); assert.ok(c.messages[0].content.includes('# PRD')); });
t('reviseIssuesMessages: memuat catatan reviewer & validator', () => { const r = reviseIssuesMessages(project, '# PRD lama', [{ section: '8', severity: 'major', problem: 'P1', fix: 'F1' }], ['[API] endpoint kurang']); assert.ok(r.system.includes('15 bagian')); assert.ok(r.messages[0].content.includes('P1') && r.messages[0].content.includes('F1') && r.messages[0].content.includes('[API] endpoint kurang')); });
t('contractsMessages & featuresRepairMessages', () => {
  const c = contractsMessages(project, '# PRD'); assert.ok(c.system.includes('openapiYaml') && c.system.includes('schemaSql') && c.messages[0].content.includes('# PRD'));
  const f = featuresRepairMessages(project, '# PRD', ['FR-009', 'FR-010']); assert.ok(f.messages[0].content.includes('FR-009, FR-010'));
});
t('featuresMessages: minta requirementIds & acceptanceCriteria Gherkin', () => { const s = featuresMessages(project, '# PRD').system; assert.ok(s.includes('requirementIds') && s.includes('acceptanceCriteria') && s.includes('Given') && s.includes('### Edge Cases')); });
t('featuresCompactMessages: versi ringkas untuk retry JSON', () => { const s = featuresCompactMessages(project, '# PRD').system; assert.ok(s.includes('SANGAT RINGKAS') && s.includes('4–5 fitur utama') && s.includes('maksimal 2 sub-fitur') && s.includes('requirementIds')); });
t('prdMessages: batas keras panjang ≤ 30.000 & volume bagian', () => { const s = prdMessages(project).system; assert.ok(s.includes('BATAS KERAS') && s.includes('≤ 30.000') && s.includes('10–14 baris') && s.includes('10–12 endpoint') && s.includes('5–7 tabel') && s.includes('Method & Path | FR')); });
t('criticMessages: putaran 2 menyertakan riwayat putaran 1', () => {
  const c1 = criticMessages(project, '# PRD');
  assert.ok(!c1.messages[0].content.includes('PUTARAN REVIEWER: 2'));
  const c2 = criticMessages(project, '# PRD', { round: 2, maxRounds: 2, history: [{ round: 1, score: 82, issues: 4 }] });
  assert.ok(c2.messages[0].content.includes('PUTARAN REVIEWER: 2 dari 2'));
  assert.ok(c2.messages[0].content.includes('Putaran 1: skor 82 · 4 isu'));
  assert.ok(c2.system.includes('"score"'));
});
t('reviseIssuesMessages: catatan panjang bila PRD > 30.000 karakter', () => {
  const long = reviseIssuesMessages(project, 'x'.repeat(30050), [], []);
  assert.ok(long.messages[0].content.includes('CATATAN PANJANG'));
  const short = reviseIssuesMessages(project, '# PRD', [], []);
  assert.ok(!short.messages[0].content.includes('CATATAN PANJANG'));
});
t('compactMessages: instruksi batas ≤ 30.000 + heading & FR dipertahankan', () => {
  const c = compactMessages(project, 'x'.repeat(42821), { target: 28000, attempt: 2 });
  assert.ok(c.system.includes('≤ 28000') && c.system.includes('42821') && c.system.includes('pemadatan lanjutan'));
  assert.ok(c.system.includes('15 heading') && c.system.includes('FR-xxx') && c.messages[0].content.includes('ringkas menjadi ≤ 28000'));
});
t('testsMessages & normalizeTests: scaffold executable Playwright + Vitest', () => {
  const m = testsMessages(project, '# PRD', [{ key: 'GET /api/products', frs: ['FR-002'] }]);
  assert.ok(m.system.includes('@playwright/test') && m.system.includes('vitest') && m.system.includes('GET /api/products') && m.system.includes('FR-002'));
  const files = normalizeTests({ files: [
    { path: 'e2e/flow.spec.ts', content: 'import { test } from \'@playwright/test\';' },
    { path: 'tests/api/x.test.ts', content: '```ts\nimport { it } from \'vitest\';\n```' },
    { path: 'tests/../../evil.js', content: 'x' },
    { path: 'tests/api/x.test.ts', content: 'duplikat' },
  ] });
  assert.equal(files.length, 2);
  assert.equal(files[0].path, 'tests/e2e/flow.spec.ts');
  assert.ok(files[1].content.startsWith('import { it }'));
  assert.throws(() => normalizeTests({ files: [] }), /tidak mengembalikan file test/);
});
t('contractsRepairMessages: memuat error validasi & kontrak sebelumnya', () => {
  const r = contractsRepairMessages(project, '# PRD', { openapiYaml: 'openapi: 3.1.0\npaths: {}', schemaSql: 'CREATE TABLE a (id int);' }, ['openapi: paths kosong', 'sql: tabel b hilang']);
  assert.ok(r.messages[0].content.includes('openapi: paths kosong') && r.messages[0].content.includes('sql: tabel b hilang') && r.messages[0].content.includes('CREATE TABLE a'));
});

t('normalizeFeatures: menyimpan requirementIds & acceptanceCriteria (root + sub)', () => {
  const n = normalizeFeatures({ features: [{ name: 'Kasir', phase: 2, requirementIds: ['FR-004', 'fr-005', 'X-1'], acceptanceCriteria: 'Skenario: A\n  Given x\n  When y\n  Then z', spec: 'S', subFeatures: [{ name: 'Keranjang', requirementIds: 'FR-005', acceptanceCriteria: 'Given a When b Then c' }] }] });
  assert.deepEqual(n[0].requirementIds, ['FR-004', 'FR-005']);
  assert.ok(hasGherkin(n[0].acceptanceCriteria));
  assert.equal(n[1].parentId, n[0].id);
  assert.deepEqual(n[1].requirementIds, ['FR-005']);
  assert.ok(hasGherkin(n[1].acceptanceCriteria));
});
t('normalizeCritic: skor, verdict, issues, severity fallback', () => {
  const c = normalizeCritic({ score: 140, verdict: 'siap', summary: 'ok', issues: [{ section: '8', severity: 'fatal', problem: 'p', fix: 'f' }, { section: 'x' }] });
  assert.equal(c.score, 100); assert.equal(c.verdict, 'siap'); assert.equal(c.issues.length, 1); assert.equal(c.issues[0].severity, 'major');
  assert.equal(normalizeCritic({ score: -5, verdict: 'aneh' }).verdict, 'perlu_perbaikan');
});
t('normalizeContracts: validasi YAML & SQL, strip code fence', () => {
  const c = normalizeContracts({ openapiYaml: '```yaml\nopenapi: 3.1.0\npaths:\n  /api/health: {}\n```', schemaSql: '```sql\nCREATE TABLE a (id uuid primary key);\n```' });
  assert.ok(c.openapiYaml.startsWith('openapi:') && c.schemaSql.startsWith('CREATE TABLE'));
  assert.throws(() => normalizeContracts({ openapiYaml: 'bukan yaml', schemaSql: 'CREATE TABLE a (id int)' }), /OpenAPI YAML/);
  assert.throws(() => normalizeContracts({ openapiYaml: 'openapi: 3.1.0\npaths: {}', schemaSql: 'select 1' }), /DDL SQL/);
});
t('hasGherkin: Given/When/Then dan Diberikan/Ketika/Maka', () => {
  assert.equal(hasGherkin('Skenario: A\nGiven x\nWhen y\nThen z'), true);
  assert.equal(hasGherkin('Skenario: A\nDiberikan x\nKetika y\nMaka z'), true);
  assert.equal(hasGherkin('hanya teks biasa'), false);
});

/* ---------- Validator kesiapan ---------- */
const emptyEval = evaluateReadiness({ documents: [], features: [], tasks: [] }, { stage: 'full' });
t('evaluateReadiness: proyek kosong → skor rendah, banyak blocker, 12 kategori', () => {
  assert.equal(emptyEval.categories.length, 12);
  assert.ok(emptyEval.score < 40, 'score ' + emptyEval.score);
  assert.equal(emptyEval.ready, false);
  assert.ok(emptyEval.blockers.length >= 8);
  assert.equal(emptyEval.threshold, 90);
});
t('evaluateReadiness: PRD 15 bagian palsu tanpa isi tetap tidak siap', () => {
  const prd = ['# PRD — Project Requirements Document', ...PRD_SECTIONS.map((s) => `## ${s}\n\nisi singkat\n`)].join('\n');
  const ev = evaluateReadiness({ documents: [{ version: 1, content: prd }], features: [], tasks: [] }, { stage: 'full' });
  assert.equal(ev.ready, false);
  assert.ok(ev.score < 60, 'score ' + ev.score);
  assert.ok(ev.stats.chars < 15000);
});
t('definedRequirementIds & traceabilityRows', () => {
  const prd = ['## 2. Requirements', '### Kebutuhan Fungsional', '- **FR-001**: A', '- **FR-002**: B', '- **FR-003**: C', '## 3. Core Features', '- FR-001 FR-002 FR-003'].join('\n');
  assert.deepEqual(definedRequirementIds(prd, 'FR'), ['FR-001', 'FR-002', 'FR-003']);
  const rows = traceabilityRows({ documents: [{ version: 1, content: prd }], features: [{ id: 'f1', kind: 'feature', name: 'Fitur A', requirementIds: ['FR-001'], acceptanceCriteria: 'Given a When b Then c' }], tasks: [{ id: 't1', featureId: 'f1', title: 'Task A' }] });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].features, ['Fitur A']); assert.equal(rows[0].tasks.length, 1); assert.equal(rows[0].hasAcceptance, true);
  assert.deepEqual(rows[1].features, []); assert.equal(rows[1].hasAcceptance, false);
});

/* ---------- Kontrak mesin: parser YAML & validator SQL statis ---------- */
t('parseYaml: mapping, sequence, flow collection, komentar, block scalar', () => {
  const doc = parseYaml([
    'openapi: 3.1.0',
    'info:',
    '  title: "Contoh: API"  # komentar',
    'servers:',
    '  - url: http://localhost:3000',
    'tags:',
    '  - name: Auth',
    'paths:',
    '  /api/x:',
    '    get:',
    '      parameters:',
    '        - { name: q, in: query, schema: { type: string } }',
    '      responses:',
    "        '200':",
    '          description: OK',
    'components:',
    '  schemas:',
    '    Multi:',
    '      type: object',
    '      required: [',
    '        a,',
    '        b',
    '      ]',
  ].join('\n'));
  assert.equal(doc.openapi, '3.1.0');
  assert.equal(doc.info.title, 'Contoh: API');
  assert.equal(doc.paths['/api/x'].get.parameters[0].name, 'q');
  assert.deepEqual(doc.components.schemas.Multi.required, ['a', 'b']);
  assert.throws(() => parseYaml(''), /YAML kosong/);
});
t('validateOpenApi: valid & menolak tanpa paths/servers/responses', () => {
  const ok = validateOpenApi(MOCK_CONTRACTS.openapiYaml, [{ method: 'GET', path: '/api/health', key: 'GET /api/health', frs: [] }]);
  assert.equal(ok.ok, true); assert.equal(ok.errors.length, 0);
  const bad = validateOpenApi('openapi: 3.1.0\ninfo:\n  title: X\n  version: 1\npaths: {}\n', []);
  assert.equal(bad.ok, false); assert.ok(bad.errors.some((e) => /paths/i.test(e)));
  const noInfo = validateOpenApi('openapi: 2.0\ninfo:\n  title: X\npaths:\n  /a:\n    get:\n      responses:\n        \'200\':\n          description: ok\n', []);
  assert.equal(noInfo.ok, false);
});
t('validateSql: valid, PK/FK/index, dan error statis (tabel ganda, FK yatim)', () => {
  const ok = validateSql(MOCK_CONTRACTS.schemaSql, [{ name: 'users', frs: [] }, { name: 'products', frs: [] }]);
  assert.equal(ok.ok, true);
  assert.equal(ok.stats.tables, 8);
  assert.ok(ok.stats.foreignKeys >= 5);
  const dup = validateSql('CREATE TABLE a (id int primary key);\nCREATE TABLE a (id int primary key);', []);
  assert.equal(dup.ok, false); assert.ok(dup.errors.some((e) => /lebih dari sekali/i.test(e)));
  const orphan = validateSql('CREATE TABLE a (id int primary key, b_id int references b(id));', []);
  assert.equal(orphan.ok, false); assert.ok(orphan.errors.some((e) => /tidak ada di DDL/i.test(e)));
});
t('validateContracts: cakupan endpoint & tabel, error bila kontrak kosong', () => {
  const v = validateContracts(MOCK_CONTRACTS, MOCK_PRD);
  assert.equal(v.ok, true);
  assert.equal(v.openapi.stats.coverage, 1);
  assert.equal(v.sql.stats.coverage, 1);
  const empty = validateContracts({}, MOCK_PRD);
  assert.equal(empty.ok, false); assert.ok(empty.errors.length >= 2);
});
t('prdEndpoints & prdTables: membaca kolom FR dan bullet tabel ber-FR', () => {
  const eps = prdEndpoints(MOCK_PRD);
  assert.equal(eps.length, 15);
  assert.ok(eps.find((e) => e.key === 'POST /api/transactions').frs.includes('FR-005'));
  assert.equal(normPath('/api/products/:id'), '/api/products/{id}');
  const tabs = prdTables(MOCK_PRD);
  assert.equal(tabs.length, 8);
  assert.deepEqual(tabs.find((t) => t.name === 'debts').frs, ['FR-008']);
});

/* ---------- Traceability lengkap FR → endpoint/tabel/test/task ---------- */
const mockProject = (() => {
  const features = normalizeFeatures({ features: MOCK_FEATURES });
  const tasks = normalizeTasks({ tasks: MOCK_TASKS }, features);
  return {
    title: 'Aplikasi Kasir Warung', techStack: { frontend: 'nextjs', backend: 'nodejs', database: 'postgresql', deployment: 'docker' },
    documents: [{ version: 1, content: MOCK_PRD }], features, tasks,
    contracts: { openapiYaml: MOCK_CONTRACTS.openapiYaml, schemaSql: MOCK_CONTRACTS.schemaSql, prdVersion: 1 },
    tests: { files: MOCK_TESTS, prdVersion: 1 },
  };
})();
t('extractEndpoints & extractTestCases: membaca FR di bagian 8 & 13', () => {
  const eps = extractEndpoints(MOCK_PRD);
  assert.equal(eps.filter((e) => e.frs.length).length, 14);
  const tcs = extractTestCases(MOCK_PRD);
  assert.ok(tcs.length >= 12);
  assert.ok(tcs.some((x) => x.frs.includes('FR-005')));
});
t('buildTraceability: setiap FR punya endpoint, tabel, test case, task, acceptance', () => {
  const rows = buildTraceability(mockProject);
  assert.equal(rows.length, 10);
  for (const r of rows) {
    assert.ok(r.features.length > 0, r.fr + ' tanpa fitur');
    assert.ok(r.endpoints.length > 0, r.fr + ' tanpa endpoint');
    assert.ok(r.tables.length > 0, r.fr + ' tanpa tabel');
    assert.ok(r.testCases.length > 0, r.fr + ' tanpa test case');
    assert.ok(r.tasks.length > 0, r.fr + ' tanpa task');
    assert.equal(r.hasAcceptance, true, r.fr + ' tanpa acceptance');
  }
  const cov = traceabilityCoverage(mockProject);
  assert.equal(cov.endpoints, 10); assert.equal(cov.tables, 10); assert.equal(cov.tests, 10); assert.equal(cov.tasks, 10);
});
t('evaluateReadiness: mock lengkap → skor 100, siap, 0 blocker (tahap prd & full)', () => {
  const full = evaluateReadiness(mockProject, { stage: 'full' });
  assert.equal(full.score, 100); assert.equal(full.ready, true); assert.deepEqual(full.blockers, []);
  assert.equal(full.categories.length, 12);
  assert.equal(full.stats.contractsOk, true); assert.equal(full.stats.testFiles, 4);
  assert.equal(full.stats.frEndpointCoverage, 10); assert.equal(full.stats.frTableCoverage, 10); assert.equal(full.stats.frTestCoverage, 10);
  const prd = evaluateReadiness({ ...mockProject, features: [], tasks: [], contracts: null, tests: null }, { stage: 'prd' });
  assert.equal(prd.categories.length, 11); assert.equal(prd.score, 100); assert.equal(prd.ready, true);
});
t('evaluateReadiness: tanpa kontrak & scaffold test → blocker di kategori kontrak', () => {
  const ev = evaluateReadiness({ ...mockProject, contracts: null, tests: null }, { stage: 'full' });
  assert.equal(ev.ready, false);
  const cat = ev.categories.find((c) => c.id === 'contracts');
  assert.ok(cat.score < 9);
  assert.ok(ev.blockers.some((b) => /Kontrak mesin/.test(b)));
  const scaf = cat.checks.find((ch) => /Scaffold test/.test(ch.label));
  assert.equal(scaf.ok, false);
});
t('evaluateReadiness: kontrak rusak & endpoint tanpa FR menurunkan skor', () => {
  const badPrd = MOCK_PRD.replace('| POST /api/auth/register | FR-001 |', '| POST /api/auth/register | — |');
  const ev = evaluateReadiness({ ...mockProject, documents: [{ version: 1, content: badPrd }], contracts: { openapiYaml: 'openapi: 3.1.0\npaths: {}', schemaSql: 'select 1' } }, { stage: 'full' });
  assert.equal(ev.ready, false);
  assert.equal(ev.stats.contractsOk, false);
  const api = ev.categories.find((c) => c.id === 'api');
  assert.equal(api.checks.find((ch) => /ID FR/.test(ch.label)).ok, false);
});

/* ---------- Handoff bundle ---------- */
const handoffFiles = (await import('../lib/handoff.mjs')).buildHandoffFiles(mockProject, evaluateReadiness(mockProject, { stage: 'full' }));
const fileMap = new Map(handoffFiles.map((f) => [f.name, f.content]));
t('handoff: memuat PRD, kontrak, traceability lengkap, AGENTS, struktur, env, test scaffold', () => {
  for (const n of ['PRD.md', 'openapi.yaml', 'schema.sql', 'acceptance-tests.md', 'traceability.md', 'tasks.json', 'AGENTS.md', 'definition-of-done.md', 'PROJECT_STRUCTURE.md', '.env.example', 'readiness-report.md', 'tests/e2e/cashier-flow.spec.ts', 'tests/api/transactions.test.ts']) assert.ok(fileMap.has(n), 'missing ' + n);
  const tr = fileMap.get('traceability.md');
  assert.ok(tr.includes('| FR | Fitur | Endpoint | Tabel | Test Case | Task | Acceptance Criteria |'));
  assert.ok(tr.includes('POST /api/transactions') && tr.includes('transactions') && tr.includes('TC-'));
  const agents = fileMap.get('AGENTS.md');
  assert.ok(agents.includes('PROJECT_STRUCTURE.md') && agents.includes('Pin Versi') && agents.includes('lockfile') && agents.includes('FR-010'));
  const env = fileMap.get('.env.example');
  assert.ok(env.includes('DATABASE_URL') && env.includes('API_BASE_URL') && env.includes('E2E_BASE_URL'));
  assert.ok(fileMap.get('PROJECT_STRUCTURE.md').includes('tests/e2e/') && fileMap.get('PROJECT_STRUCTURE.md').includes('tests/api/transactions.test.ts'));
  assert.ok(fileMap.get('readiness-report.md').includes('Skor: **100/100**'));
  const total = handoffFiles.reduce((s, f) => s + f.name.length + f.content.length, 0);
  assert.ok(total < 100000, 'bundle ' + total);
});

console.log(`\nUNIT SUMMARY: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
