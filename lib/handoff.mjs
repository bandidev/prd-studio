// Builder handoff bundle: file-file siap pakai untuk AI coding agent.
import { evaluateReadiness, traceabilityRows } from './validate.mjs';
import { stackLabels } from './options.mjs';

export function buildHandoffFiles(project, readinessInput) {
  const readiness = readinessInput || evaluateReadiness(project, { stage: 'full' });
  const docs = project.documents || [];
  const latest = docs.length ? docs[docs.length - 1] : { content: '', version: 0 };
  const prd = latest.content || '';
  const features = Array.isArray(project.features) ? project.features : [];
  const product = features.filter((f) => f.kind === 'feature');
  const tasks = Array.isArray(project.tasks) ? project.tasks : [];
  const contracts = project.contracts || {};
  const stack = stackLabels(project.techStack);
  const title = project.title || 'Proyek';
  const rows = traceabilityRows(project);
  const files = [];
  const push = (name, content, kind) => files.push({ name, kind, content: `${String(content ?? '').replace(/\r\n/g, '\n').trimEnd()}\n` });

  /* PRD.md */
  push('PRD.md', prd, 'markdown');

  /* openapi.yaml & schema.sql */
  push('openapi.yaml', contracts.openapiYaml || '# Kontrak mesin belum digenerate.\n# Buka langkah Handoff di PRD Studio lalu klik "Generate kontrak mesin (OpenAPI + SQL)".\n', 'yaml');
  push('schema.sql', contracts.schemaSql || '-- Kontrak mesin belum digenerate.\n-- Buka langkah Handoff di PRD Studio lalu klik "Generate kontrak mesin (OpenAPI + SQL)".\n', 'sql');

  /* acceptance-tests.md */
  const acc = [`# Acceptance Tests — ${title}`, '', `Sumber: PRD versi ${latest.version} · ${product.length} fitur produk`, ''];
  for (const f of product) {
    const ids = (f.requirementIds || []).length ? ` (${f.requirementIds.join(', ')})` : '';
    acc.push(`## ${f.name}${ids}`, '');
    if (f.summary) acc.push(f.summary, '');
    acc.push('```gherkin', (f.acceptanceCriteria || '# Belum ada acceptance criteria untuk fitur ini.').trim(), '```', '');
  }
  push('acceptance-tests.md', acc.join('\n'), 'markdown');

  /* traceability.md */
  const tr = [`# Traceability Matrix — ${title}`, '', '| FR | Fitur | Task | Acceptance Criteria |', '| --- | --- | --- | --- |'];
  for (const r of rows) {
    tr.push(`| ${r.fr} | ${r.features.join(', ') || '— (YATIM)'} | ${r.tasks.length} task | ${r.hasAcceptance ? 'Ada' : 'Belum'} |`);
  }
  const orphan = rows.filter((r) => !r.features.length);
  tr.push('', `Total FR: ${rows.length} · FR yatim: ${orphan.length} · FR dengan acceptance criteria: ${rows.filter((r) => r.hasAcceptance).length}`);
  push('traceability.md', tr.join('\n'), 'markdown');

  /* tasks.json */
  const featureName = new Map(features.map((f) => [f.id, f.name]));
  push('tasks.json', JSON.stringify({
    project: title,
    generatedAt: new Date().toISOString(),
    tasks: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description || '',
      layer: t.layer || null,
      priority: t.priority || 'medium',
      status: t.status || 'todo',
      featureId: t.featureId || null,
      featureName: (t.featureId && featureName.get(t.featureId)) || null,
    })),
  }, null, 2), 'json');

  /* AGENTS.md */
  const frList = rows.map((r) => `- ${r.fr} → ${r.features.join(', ') || 'BELUM DIPETAKAN'}`).join('\n');
  const agents = [
    `# AGENTS.md — Instruksi untuk AI Coding Agent`,
    '',
    '## Misi',
    `Bangun aplikasi **${title}** 100% sesuai \`PRD.md\` (versi ${latest.version}) di repositori ini. Jangan menambah fitur di luar PRD dan jangan menunda fitur yang ada di ruang lingkup MVP.`,
    '',
    '## Sumber Kebenaran (urut prioritas)',
    '1. `PRD.md` — requirement, aturan bisnis, arsitektur, database schema, API contract, RBAC, state machine, UI/UX, testing, DoD.',
    '2. `openapi.yaml` — kontrak API mesin (path, method, request/response, status code).',
    '3. `schema.sql` — DDL PostgreSQL (tabel, kolom, constraint, index).',
    '4. `acceptance-tests.md` — skenario Gherkin per fitur (wajib lulus).',
    '5. `traceability.md` — pemetaan FR → fitur → task.',
    '6. `tasks.json` — daftar task implementasi.',
    '',
    '## Tech Stack',
    `- Frontend: ${stack.frontend}`,
    `- Backend: ${stack.backend}`,
    `- Database: ${stack.database}`,
    `- Deployment: ${stack.deployment}`,
    '',
    '## Aturan Wajib',
    '- Implementasikan SEMUA `FR-xxx` di PRD; setiap fitur harus memenuhi Acceptance Criteria (Given/When/Then).',
    '- Ikuti `openapi.yaml` dan `schema.sql` persis (nama path, field, status code, nama tabel/kolom/enum). Jika ada ketidaksesuaian dengan PRD, PRD yang menang dan perbarui kontraknya.',
    '- Ikuti matriks RBAC & state machine di PRD bagian 9; tolak akses/transisi yang tidak diizinkan.',
    '- Jangan gunakan data tiruan di akhir; sambungkan semua halaman ke API dan database sungguhan.',
    '- Tangani semua state UI: loading, empty, error, success — sesuai PRD bagian 12.',
    '- Jangan menulis TBD/TODO/placeholder; selesaikan semuanya.',
    '- Jalankan migrasi database dari `schema.sql`, lalu seed data demo sesuai PRD bagian 14.',
    '- Tulis dan jalankan test (unit/integration/E2E) yang mencakup acceptance criteria sebelum menyatakan task selesai.',
    '- Definition of Done: lihat `PRD.md` bagian 13 dan `definition-of-done.md`.',
    '',
    '## Urutan Pengerjaan',
    '1. Setup proyek & environment (lihat tabel env var di PRD bagian 10).',
    '2. Terapkan `schema.sql` + seed data demo.',
    '3. Implementasi backend sesuai `openapi.yaml` (auth, RBAC, validasi, error envelope).',
    '4. Implementasi frontend semua layar/route di PRD bagian 12.',
    '5. Integrasi end-to-end, hapus data tiruan, jalankan acceptance tests & demo script.',
    '6. Laporkan: FR yang lulus, bug yang diperbaiki, dan yang belum bisa diverifikasi.',
    '',
    '## Daftar FR → Fitur',
    frList || '- (tidak ada FR terdeteksi)',
    '',
    '## Definition of Done (ringkas)',
    '- Semua acceptance criteria fitur terkait lulus.',
    '- Tidak ada error build/typecheck/lint; test lulus.',
    '- API sesuai kontrak; DB sesuai DDL; RBAC & state machine ditegakkan.',
    '- Tidak ada placeholder/TBD; error state & pesan sesuai PRD.',
    '- Demo script di PRD bagian 13 berjalan tanpa langkah teknis manual.',
  ].join('\n');
  push('AGENTS.md', agents, 'markdown');

  /* definition-of-done.md */
  const dod = [
    `# Definition of Done — ${title}`,
    '',
    'Checklist untuk setiap task/fitur (dari PRD bagian 13):',
    '',
    '- [ ] Semua Acceptance Criteria (Given/When/Then) fitur terkait lulus.',
    '- [ ] Implementasi sesuai `openapi.yaml` (method, path, status code, error envelope) dan `schema.sql`.',
    '- [ ] Otorisasi & kepemilikan resource diperiksa (RBAC, anti-IDOR); transisi status sesuai state machine.',
    '- [ ] Validasi input di frontend dan backend; pesan error sesuai PRD (bahasa & format).',
    '- [ ] State UI lengkap: loading, empty, error, success.',
    '- [ ] Aksesibilitas WCAG 2.2 AA: label, fokus, kontras, keyboard.',
    '- [ ] Test unit/integration/E2E untuk fitur terkait ditulis dan lulus.',
    '- [ ] Build, typecheck, dan lint lulus tanpa error.',
    '- [ ] Tidak ada TBD/TODO/placeholder/data tiruan yang tertinggal.',
    '- [ ] Demo script (PRD bagian 13) untuk alur terkait berjalan.',
  ].join('\n');
  push('definition-of-done.md', dod, 'markdown');

  /* readiness-report.md */
  const rr = [
    `# Readiness Report — ${title}`,
    '',
    `- Skor: **${readiness.score}/100** (ambang ${readiness.threshold})`,
    `- Status: **${readiness.ready ? 'SIAP' : 'BELUM SIAP'}**`,
    `- PRD versi: ${readiness.stats.version ?? '-'} · ${readiness.stats.chars} karakter`,
    `- FR: ${readiness.stats.fr} · NFR: ${readiness.stats.nfr} · BR: ${readiness.stats.br} · Endpoint: ${readiness.stats.endpoints} · Tabel: ${readiness.stats.tables} · Fitur: ${readiness.stats.features} (+${readiness.stats.subFeatures} sub) · Task: ${readiness.stats.tasks}`,
    '',
  ];
  if (readiness.blockers.length) rr.push('## Blocker', '', ...readiness.blockers.map((b) => `- ${b}`), '');
  if (readiness.warnings.length) rr.push('## Peringatan', '', ...readiness.warnings.map((w) => `- ${w}`), '');
  rr.push('## Rincian Kategori', '', '| Kategori | Skor | Maks |', '| --- | --- | --- |');
  for (const cat of readiness.categories) rr.push(`| ${cat.label} | ${cat.score} | ${cat.weight} |`);
  rr.push('', '## Detail Pemeriksaan', '');
  for (const cat of readiness.categories) {
    rr.push(`### ${cat.label} (${cat.score}/${cat.weight})`, '');
    for (const chk of cat.checks) rr.push(`- ${chk.ok ? '✅' : (chk.blocker ? '⛔' : '⚠️')} ${chk.label}${chk.detail ? ` — ${chk.detail}` : ''}`);
    rr.push('');
  }
  push('readiness-report.md', rr.join('\n'), 'markdown');

  return files;
}
