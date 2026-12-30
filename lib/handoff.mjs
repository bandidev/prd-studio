// Builder handoff bundle: file-file siap pakai untuk AI coding agent.
import { evaluateReadiness, traceabilityRows } from './validate.mjs';
import { stackLabels } from './options.mjs';

// Environment variable dari tabel "Environment & Konfigurasi" di PRD bagian 10.
function extractEnvVars(prd) {
  const out = [];
  const seen = new Set();
  let inSec10 = false;
  for (const line of String(prd || '').split(/\r?\n/)) {
    if (/^##\s+10\.\s+/.test(line)) { inSec10 = true; continue; }
    if (/^##\s+/.test(line)) inSec10 = false;
    if (!inSec10) continue;
    const m = line.match(/^\|\s*([A-Z][A-Z0-9_]{2,})\s*\|\s*([^|]*)\|\s*([^|]*)\|\s*([^|]*)\|/);
    if (!m) continue;
    const name = m[1];
    if (seen.has(name)) continue;
    seen.add(name);
    out.push({
      name,
      required: /^(ya|yes|wajib|true)$/i.test(m[2].trim()),
      example: m[3].trim(),
      desc: m[4].trim(),
    });
  }
  return out;
}

function buildEnvExample(title, prd) {
  const vars = extractEnvVars(prd);
  const lines = [
    `# .env.example — ${title}`,
    '# Salin file ini menjadi .env lalu isi nilainya. Jangan pernah meng-commit file .env.',
    '',
  ];
  const names = new Set(vars.map((v) => v.name));
  for (const v of vars) {
    lines.push(`# ${v.required ? 'WAJIB' : 'Opsional'}${v.desc ? ` — ${v.desc}` : ''}`);
    lines.push(`${v.name}=${v.example || ''}`);
    lines.push('');
  }
  const extra = [
    ['API_BASE_URL', 'http://localhost:3000/api', 'Base URL API untuk test Vitest (scaffold tests/api)'],
    ['E2E_BASE_URL', 'http://localhost:3000', 'Base URL aplikasi untuk test Playwright (scaffold tests/e2e)'],
  ];
  for (const [name, example, desc] of extra) {
    if (names.has(name)) continue;
    lines.push(`# Opsional — ${desc}`);
    lines.push(`${name}=${example}`);
    lines.push('');
  }
  if (!vars.length) {
    lines.push('# Opsional — lingkungan aplikasi', 'NODE_ENV=development', 'PORT=3000', '');
  }
  return lines.join('\n');
}

function buildProjectStructure(title, stack, tests) {
  const testList = (tests && Array.isArray(tests.files) ? tests.files : []).map((f) => `- \`${f.path}\``);
  return [
    `# PROJECT_STRUCTURE — ${title}`,
    '',
    'Struktur folder wajib untuk aplikasi ini. AI coding agent WAJIB membuat folder dan lokasi file berikut (boleh menambah file di dalamnya; jangan memindahkan atau mengganti nama folder wajib).',
    '',
    '```text',
    '<repo-root>/',
    '├── src/',
    `│   ├── app/                  # halaman/route frontend (${stack.frontend})`,
    '│   ├── components/           # komponen UI reusable',
    '│   ├── lib/                  # klien API, helper, tipe bersama',
    `│   └── server/               # backend (${stack.backend}): routes, services, middleware auth/RBAC/validasi`,
    '├── db/',
    '│   ├── schema.sql            # salinan DDL dari schema.sql bundle (sumber migrasi)',
    '│   └── seed.sql              # seed data demo (PRD bagian 14)',
    '├── scripts/',
    '│   ├── migrate.(js|ts|sh|py) # menjalankan db/schema.sql',
    '│   └── seed.(js|ts|sh|py)    # menjalankan db/seed.sql',
    '├── tests/',
    '│   ├── e2e/                  # Playwright (*.spec.ts) — file scaffold',
    '│   ├── api/                  # Vitest API test (*.test.ts) — file scaffold',
    '│   └── unit/                 # Vitest unit test',
    '├── prototype/                # (opsional) prototipe halaman sebelum implementasi',
    '├── .env.example',
    '├── AGENTS.md',
    '├── openapi.yaml',
    '├── README.md',
    '└── package.json              # scripts: dev, build, test, test:e2e, db:migrate, db:seed (+ lockfile)',
    '```',
    '',
    '## Aturan Struktur',
    '- File test scaffold dari bundle WAJIB berada di path yang sama; lengkapi isinya, jangan hapus atau pindahkan.',
    '- Semua akses database lewat lapisan server (`src/server/`), tidak pernah langsung dari frontend.',
    '- Konfigurasi hanya dari environment variable (`.env`); contohnya ada di `.env.example`. Jangan menulis rahasia ke kode.',
    '- `db/schema.sql` adalah sumber kebenaran skema; migrasi dijalankan dari file ini, lalu seed dari `db/seed.sql`.',
    `- Framework yang mewajibkan lokasi khusus (mis. Laravel \`app/\`, Next.js \`app/\`+\`pages/\`, Python \`app/\`) boleh memakai konvensi framework untuk kode aplikasi, tetapi \`tests/e2e\`, \`tests/api\`, \`tests/unit\`, \`db/\`, dan \`scripts/\` tetap wajib. Deployment: ${stack.deployment}.`,
    '',
    '## File Test dari Scaffold',
    ...(testList.length ? testList : ['- (belum ada file scaffold — generate di langkah Handoff)']),
    '',
  ].join('\n');
}

export function buildHandoffFiles(project, readinessInput) {
  const readiness = readinessInput || evaluateReadiness(project, { stage: 'full' });
  const docs = project.documents || [];
  const latest = docs.length ? docs[docs.length - 1] : { content: '', version: 0 };
  const prd = latest.content || '';
  const features = Array.isArray(project.features) ? project.features : [];
  const product = features.filter((f) => f.kind === 'feature');
  const tasks = Array.isArray(project.tasks) ? project.tasks : [];
  const contracts = project.contracts || {};
  const tests = project.tests || null;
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
  const tr = [
    `# Traceability Matrix — ${title}`, '',
    '| FR | Fitur | Endpoint | Tabel | Test Case | Task | Acceptance Criteria |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const r of rows) {
    tr.push(`| ${r.fr} | ${r.features.join(', ') || '— (YATIM)'} | ${r.endpoints.join('<br>') || '—'} | ${r.tables.join(', ') || '—'} | ${r.testCases.join(', ') || '—'} | ${r.tasks.length} task | ${r.hasAcceptance ? 'Ada' : 'Belum'} |`);
  }
  const orphan = rows.filter((r) => !r.features.length);
  const cnt = (fn) => rows.filter(fn).length;
  tr.push('', `Total FR: ${rows.length} · FR yatim: ${orphan.length} · FR dengan endpoint: ${cnt((r) => r.endpoints.length)} · FR dengan tabel: ${cnt((r) => r.tables.length)} · FR dengan test case: ${cnt((r) => r.testCases.length)} · FR dengan task: ${cnt((r) => r.tasks.length)} · FR dengan acceptance criteria: ${cnt((r) => r.hasAcceptance)}`);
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
  const frList = rows.map((r) => `- ${r.fr} → ${r.features.join(', ') || 'BELUM DIPETAKAN'} · endpoint: ${r.endpoints.join(', ') || '—'} · tabel: ${r.tables.join(', ') || '—'} · test: ${r.testCases.join(', ') || '—'}`).join('\n');
  const testFiles = tests && Array.isArray(tests.files) ? tests.files : [];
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
    '5. `traceability.md` — pemetaan FR → fitur → endpoint → tabel → test → task.',
    '6. `tasks.json` — daftar task implementasi.',
    '7. `PROJECT_STRUCTURE.md` — struktur folder wajib & aturan dependency.',
    '8. `.env.example` — daftar environment variable.',
    testFiles.length ? `9. File test scaffold: ${testFiles.map((f) => `\`${f.path}\``).join(', ')}.` : '9. File test scaffold: (belum digenerate).',
    '',
    '## Tech Stack',
    `- Frontend: ${stack.frontend}`,
    `- Backend: ${stack.backend}`,
    `- Database: ${stack.database}`,
    `- Deployment: ${stack.deployment}`,
    '',
    '## Struktur Folder & Pin Versi Dependency (WAJIB)',
    '- Ikuti `PROJECT_STRUCTURE.md`; folder `src/`, `db/`, `scripts/`, `tests/e2e`, `tests/api`, `tests/unit` wajib ada. Framework yang mewajibkan konvensi sendiri boleh dipakai untuk kode aplikasi.',
    '- JANGAN mengarang nomor versi library. Tentukan versi persis dari registry saat instalasi (mis. `npm view <paket> version`), lalu tulis versi persis/pin di `package.json` dan commit lockfile (`package-lock.json` / `pnpm-lock.yaml`).',
    '- Gunakan `npm ci` (bukan `npm install` bebas) bila lockfile sudah ada; jangan menghapus atau meng-upgrade dependency tanpa memperbarui lockfile.',
    '- Runtime: Node.js ≥ 20 LTS (atau versi yang tersedia di environment); tulis `engines` di `package.json`.',
    '- Skrip wajib di `package.json`: `dev`, `build`, `test`, `test:e2e`, `db:migrate`, `db:seed`.',
    '- File scaffold di `tests/` WAJIB dipertahankan di path yang sama; lengkapi test yang belum ada, jangan hapus, dan jalankan sebelum task dinyatakan selesai.',
    '- `.env` tidak boleh di-commit; hanya `.env.example` yang di-commit. Semua konfigurasi dibaca dari environment variable.',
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
    '1. Setup proyek & environment (lihat `.env.example` dan tabel env var di PRD bagian 10).',
    '2. Terapkan `schema.sql` + seed data demo.',
    '3. Implementasi backend sesuai `openapi.yaml` (auth, RBAC, validasi, error envelope).',
    '4. Implementasi frontend semua layar/route di PRD bagian 12.',
    '5. Integrasi end-to-end, hapus data tiruan, jalankan acceptance tests, file test scaffold, & demo script.',
    '6. Laporkan: FR yang lulus, bug yang diperbaiki, dan yang belum bisa diverifikasi.',
    '',
    '## Daftar FR → Fitur → Endpoint → Tabel → Test',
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
    '- [ ] Test unit/integration/E2E untuk fitur terkait ditulis dan lulus (termasuk file scaffold di `tests/`).',
    '- [ ] Build, typecheck, dan lint lulus tanpa error.',
    '- [ ] Dependency dipin dengan versi persis + lockfile di-commit; `npm ci` lulus.',
    '- [ ] Tidak ada TBD/TODO/placeholder/data tiruan yang tertinggal.',
    '- [ ] Demo script (PRD bagian 13) untuk alur terkait berjalan.',
  ].join('\n');
  push('definition-of-done.md', dod, 'markdown');

  /* PROJECT_STRUCTURE.md */
  push('PROJECT_STRUCTURE.md', buildProjectStructure(title, stack, tests), 'markdown');

  /* .env.example */
  push('.env.example', buildEnvExample(title, prd), 'env');

  /* File test scaffold (Playwright + Vitest) */
  for (const f of testFiles) push(f.path, f.content, 'ts');

  /* readiness-report.md */
  const rr = [
    `# Readiness Report — ${title}`,
    '',
    `- Skor: **${readiness.score}/100** (ambang ${readiness.threshold})`,
    `- Status: **${readiness.ready ? 'SIAP' : 'BELUM SIAP'}**`,
    `- PRD versi: ${readiness.stats.version ?? '-'} · ${readiness.stats.chars} karakter`,
    `- FR: ${readiness.stats.fr} · NFR: ${readiness.stats.nfr} · BR: ${readiness.stats.br} · Endpoint: ${readiness.stats.endpoints} · Tabel: ${readiness.stats.tables} · Fitur: ${readiness.stats.features} (+${readiness.stats.subFeatures} sub) · Task: ${readiness.stats.tasks} · File test: ${readiness.stats.testFiles ?? 0}`,
    `- Kontrak mesin: ${readiness.stats.contractsOk ? 'valid (0 error)' : `${readiness.stats.contractErrors ?? 'belum divalidasi'} error`} · Validasi: statis (parser YAML subset + DDL PostgreSQL statis, bukan engine PostgreSQL nyata)`,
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
