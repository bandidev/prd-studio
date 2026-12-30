// Unit test untuk parser, normalizer, dan prompt (tanpa jaringan).
import assert from 'node:assert/strict';
import { extractJson, normalizeQuestions, normalizeFeatures, normalizeRoadmap, normalizeTasks } from '../lib/parse.mjs';
import { SYSTEM_FEATURES, SYSTEM_TASKS, prdMessages, questionsMessages, featuresMessages, roadmapMessages, tasksMessages, reviseMessages, titleMessages } from '../lib/prompts.mjs';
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

console.log(`\nUNIT SUMMARY: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
