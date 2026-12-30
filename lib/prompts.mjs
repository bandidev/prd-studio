// Prompt & konstanta alur PRD BikinPakeAI + mode Execution-Ready (15 bagian, kontrak mesin, reviewer).
import { stackLabels, labelFor, EXPERIENCE_OPTIONS } from './options.mjs';

export function languageName(code) {
  return code === 'en' ? 'English' : 'Bahasa Indonesia';
}

// Fitur sistem standar (sama dengan yang ditambahkan situs saat generate fitur).
export const SYSTEM_FEATURES = [
  {
    name: 'Prototipe',
    kind: 'prototype',
    phase: 0,
    summary: 'Halaman tiap fitur dibuat sebagai prototipe, lalu diupload ke canvas Desain.',
    spec: [
      'Sebelum membangun aplikasi, agent membuat prototipe tampilan dari PRD:',
      '',
      '- Baca PRD dan spec tiap fitur untuk tahu halaman apa saja yang dibutuhkan.',
      '- Bikin tiap halaman sebagai JSX (atau HTML/CSS) di folder `prototype/` dengan data tiruan; belum ada backend.',
      '- Upload tiap halaman ke canvas Desain supaya bisa dilihat dan direvisi.',
    ].join('\n'),
  },
  {
    name: 'Implementasi',
    kind: 'implementation',
    phase: 1,
    summary: 'Bangun aplikasinya: siapkan proyek, frontend, backend, lalu sambungkan.',
    spec: [
      'Bangun aplikasi sesuai PRD, berurutan:',
      '',
      '1. Siapkan proyek: baca PRD, pasang template bila ada, jalankan setup sampai dev server menyala.',
      '2. Frontend: semua halaman dari SEMUA fitur PRD. Bila ada prototipe, mulai dengan memastikan folder `prototype/` (atau desain di canvas) sudah ada, lalu pakai sebagai referensi tampilan. Tanpa desain pun tampilannya harus rapi dan responsif. Aplikasi dengan login juga punya layar untuk membuat akun pertama.',
      '3. Backend: database, API, dan akses/login untuk semua fitur PRD.',
      '4. Integrasi: sambungkan setiap halaman ke API dan database sungguhan, hapus semua data tiruan, pastikan tiap fitur PRD ada dan jalan. Build dan typecheck harus lulus.',
      '',
      'Semua fitur di PRD dibangun di tahap ini, tidak ada yang ditunda.',
    ].join('\n'),
  },
  {
    name: 'Testing',
    kind: 'testing',
    phase: 5,
    summary: 'Cek semua requirement PRD dan perbaiki yang gagal.',
    spec: [
      'Setelah implementasi selesai, uji aplikasi terhadap PRD:',
      '',
      '- Susun daftar cek dari PRD: setiap fitur, requirement, dan alur utama.',
      '- Uji tiap poin. Utamakan tes di browser (nyalakan dev server, klik alurnya); kalau tidak punya browser, pakai unit test, typecheck, dan build.',
      '- Fitur atau requirement yang belum ada dihitung gagal, bukan "nanti": bangun lalu uji ulang.',
      '- Buka setiap halaman hanya dengan mengklik dari halaman utama. Halaman tanpa menu atau tombol yang membukanya dihitung gagal.',
      '- Coba sekali sebagai pengguna baru dengan database uji yang kosong: buat akun pertama, masuk, lalu pakai fungsi utamanya, semuanya lewat layar. Kalau perlu perintah teknis untuk mulai, dihitung gagal.',
      '- Perbaiki yang gagal, lalu uji ulang sampai semua poin lulus. Poin yang dilewati atau belum pasti dihitung belum lulus: uji dulu sebelum menutup task.',
      '- Tutup dengan laporan: poin yang lulus, yang diperbaiki atau dibangun, dan yang memang belum bisa dicek di sini.',
    ].join('\n'),
  },
];

// Task standar (sama dengan task bawaan situs untuk fitur sistem).
export const SYSTEM_TASKS = [
  { feature: 'Implementasi', title: 'Siapkan proyek & template', layer: 'devops', priority: 'high', description: '' },
  { feature: 'Prototipe', title: 'Bikin prototipe halaman & upload ke canvas Desain', layer: 'prototype', priority: 'high', description: '' },
  { feature: 'Testing', title: 'Testing: cek semua requirement PRD & perbaiki', layer: 'testing', priority: 'high', description: '' },
  { feature: 'Implementasi', title: 'Frontend dari prototipe', layer: 'frontend', priority: 'high', description: '' },
  { feature: 'Implementasi', title: 'Bangun backend', layer: 'backend', priority: 'high', description: '' },
  { feature: 'Implementasi', title: 'Integrasi frontend & backend', layer: 'frontend', priority: 'high', description: '' },
];

export const PRD_SECTIONS = [
  '1. Overview',
  '2. Requirements',
  '3. Core Features',
  '4. User Flow',
  '5. Architecture',
  '6. Database Schema',
  '7. Tech Stack',
  '8. API Contract',
  '9. RBAC & State Machine',
  '10. Non-Functional & Operasional',
  '11. Security & Compliance',
  '12. UI/UX Spec',
  '13. Testing & Definition of Done',
  '14. Data Awal & Analytics',
  '15. Out of Scope, Asumsi, Glossary & Open Questions',
];

/* ---------------- Title ---------------- */

export function titleMessages(project) {
  return {
    system: `Kamu adalah asisten product manager. Buat judul pendek (2–5 kata) untuk rencana aplikasi berikut, dalam ${languageName(project.language)}. Judul harus spesifik, enak dibaca, tanpa tanda kutip, tanpa emoji, tanpa tanda baca di akhir. Balas HANYA judulnya.`,
    messages: [{ role: 'user', content: `IDE:\n${project.idea}` }],
  };
}

/* ---------------- Pertanyaan klarifikasi ---------------- */

export function questionsMessages(project) {
  const lang = languageName(project.language);
  return {
    system: `Kamu adalah product manager senior. Dari ide aplikasi pengguna, susun pertanyaan klarifikasi paling penting sebelum menulis PRD.

Balas HANYA JSON valid (tanpa code fence, tanpa teks lain) dengan bentuk:
{"questions":[{"id":"kebab-case-singkat","question":"...","type":"text|single_choice|multi_choice","options":["..."],"required":true,"suggested":"...","basis":"chat|guess"}]}

Aturan:
- Buat 5–6 pertanyaan, semuanya dalam ${lang}.
- id unik, kebab-case, deskriptif (contoh: "real-user", "first-win", "must-have-features", "better-than-now", "come-back-reason", "data-source").
- "text" untuk pertanyaan terbuka (options: []); "single_choice" pilih satu (options 4–6, suggested = satu string dari options); "multi_choice" pilih beberapa (options 4–6, suggested = array 2–3 string dari options).
- required selalu true.
- suggested WAJIB konkret dan spesifik terhadap ide (bukan placeholder): untuk text berupa 1–2 kalimat jawaban yang masuk akal; untuk choice berupa pilihan dari options.
- basis: "chat" jika jawabannya bisa disimpulkan dari ide, "guess" jika asumsi.
- Fokus pada: pengguna nyata & masalah sekarang, kemenangan pertama (first win), fitur wajib versi pertama, pembeda dari cara sekarang, alasan kembali, dan sumber data/integrasi bila relevan.
- Jangan menanyakan hal teknis yang tidak perlu (framework, bahasa pemrograman) — itu diatur terpisah.`,
    messages: [{ role: 'user', content: `IDE APLIKASI:\n${project.idea}` }],
  };
}

/* ---------------- PRD Execution-Ready (15 bagian) ---------------- */

export function prdMessages(project) {
  const lang = languageName(project.language);
  const qa = (project.questionAnswers && project.questionAnswers.questions) || [];
  const answers = (project.questionAnswers && project.questionAnswers.answers) || {};
  const qaLines = qa.map((q, i) => {
    const raw = answers[q.id];
    const answer = Array.isArray(raw) ? raw.join(', ') : String(raw ?? q.suggested ?? '').trim();
    return `${i + 1}. ${q.question}\n   Jawaban: ${answer || '(tidak dijawab)'}`;
  });
  const stack = stackLabels(project.techStack);
  const experience = labelFor(EXPERIENCE_OPTIONS, project.experience || '') || '-';
  const budget = project.budget || '-';
  const notes = Array.isArray(project.extras) ? project.extras.filter(Boolean).join('\n') : '';

  const system = `Kamu adalah senior product manager, software architect, dan security engineer yang menulis PRD (Product Requirements Document) kelas enterprise yang siap dieksekusi langsung oleh AI coding agent TANPA pertanyaan balik.

Tulis PRD LENGKAP dalam Markdown berdasarkan ide, jawaban pertanyaan, preferensi tech stack, dan catatan pengguna. Balas HANYA dokumen Markdown (tanpa kalimat pembuka/penutup, tanpa code fence pembungkus).

Struktur wajib — 15 bagian dengan heading utama PERSIS seperti daftar berikut (jangan menambah, mengurangi, atau mengganti nama bagian utama; urutan sama):

# PRD — Project Requirements Document

## 1. Overview
2–3 paragraf: apa yang dibangun, masalah, pengguna, nilai utama. Lalu sub-bagian:
### Masalah yang Diselesaikan
### Tujuan Utama Aplikasi
### Target Pengguna
### Nilai Jual Utama
### Metrik Sukses (KPI)
Tabel Markdown: | Metrik | Target | Cara Ukur |.

## 2. Requirements
### Kebutuhan Fungsional
10–14 baris, tiap baris diawali ID unik: \`- **FR-001**: ...\` (format ID persis FR-001, FR-002, …). Spesifik, menyebut peran dan hasil yang bisa diuji, maksimal 1 baris per FR (≤ 160 karakter).
### Kebutuhan Non-Fungsional
6 baris: \`- **NFR-001**: ...\` dengan target terukur (p95 latency dalam ms/detik, kapasitas data/pengguna, uptime %, keamanan, aksesibilitas WCAG 2.2 AA, privasi).
### Aturan Bisnis & Perhitungan
4 baris: \`- **BR-001**: ...\` berisi validasi, formula perhitungan, pembulatan, batas waktu (zona Asia/Jakarta), prioritas aturan, dan minimal 1 contoh perhitungan konkret dengan angka.
### Ruang Lingkup MVP
Daftar ID FR-xxx yang masuk MVP.
### Batasan Teknis & Operasional
Daftar batasan nyata.

## 3. Core Features
Kelompokkan fitur per fase: \`### Fase 1 — <nama fase>\`, \`### Fase 2 — ...\` (3–5 fase).
Tiap fitur utama ditulis sebagai bullet tebal berisi nama, ID FR terkait, dan prioritas, contoh:
\`- **Nama Fitur** (FR-001, FR-002) [high]: deskripsi perilaku, aturan bisnis, dan data yang terlibat.\`
Lalu di bawahnya:
  - **Acceptance Criteria**: 1–2 skenario dalam blok kode \`\`\`gherkin ... \`\`\` yang WAJIB memakai kata kunci Given / When / Then (contoh: "Skenario: Menambah produk\n  Given pemilik sudah login\n  When pemilik mengisi form produk valid\n  Then produk tersimpan dan muncul di daftar").
  - **Edge Cases**: 2–3 bullet kondisi gagal/tepi.
Setiap ID FR-xxx dari bagian 2 WAJIB muncul minimal sekali di bagian 3.

## 4. User Flow
Alur utama per peran pengguna dengan heading tebal ("**Alur ...**") dan langkah bernomor. Sertakan kondisi gagal/edge case penting.

## 5. Architecture
Gambaran arsitektur (frontend, backend/API, database, layanan eksternal), daftar modul backend dengan bullet tebal, keputusan teknis, deployment topology.
Sub-bagian wajib:
### Integrasi Pihak Ketiga
Tabel/kontrak: layanan, tujuan, webhook (signature, retry, idempotency), apa yang di-mock saat dev.
### Error Taxonomy
Tabel Markdown: | Code | HTTP | Kapan | Pesan |
### Konvensi Penamaan
Tabel: | Elemen | Konvensi | Contoh | (tabel snake_case plural, route kebab-case, enum konsisten).
Sertakan diagram alur utama dalam blok kode \`\`\`mermaid sequenceDiagram.

## 6. Database Schema
Daftar tabel (5–7 tabel): bullet tebal \`- **nama_tabel** (FR-001, FR-002): deskripsi\` — WAJIB mencantumkan minimal 1 ID FR dari bagian 2 yang dilayani tabel tersebut, dan SEMUA FR wajib punya minimal 1 tabel pendukung. Lalu sub-bullet kolom \`nama_kolom\` (tipe, constraint) termasuk primary key, foreign key, unique, check, dan timestamp.
Wajib ada blok ERD \`\`\`mermaid erDiagram ... \`\`\` dan blok DDL PostgreSQL lengkap \`\`\`sql ... \`\`\` berisi CREATE TABLE untuk SEMUA tabel (5–7 tabel) lengkap dengan PRIMARY KEY, FOREIGN KEY/REFERENCES, UNIQUE, CHECK, dan CREATE INDEX (tanpa komentar berlebihan).

## 7. Tech Stack
- **Frontend**: ...
- **Backend**: ...
- **Database**: ...
- **Deployment**: ...
- Library/layanan pendukung penting + alasan singkat.

## 8. API Contract
Bagian ini menjadi sumber pembuatan openapi.yaml saat handoff, jadi tulis kontrak yang lengkap dan konsisten.
Konvensi wajib:
- Base path \`/api\`, autentikasi (Bearer JWT atau session cookie), format error envelope: \`{"error":{"code":"...","message":"...","details":[]}}\`.
- Pagination: query \`page\`, \`limit\` (maks 100); sorting \`sort\`; filter \`q\`.
Tabel endpoint Markdown dengan kolom | Method & Path | FR | Auth | Peran | Deskripsi | Success | Error |.
Kolom pertama WAJIB berisi method + path lengkap seperti \`GET /api/products\`, \`POST /api/transactions\` (10–12 endpoint unik; semua path diawali /api/).
Kolom FR WAJIB berisi minimal 1 ID FR dari bagian 2 yang dilayani endpoint tersebut (endpoint operasional /api/health boleh "—"); SEMUA FR wajib dilayani minimal 1 endpoint.
Sertakan 2 contoh request/response JSON nyata dalam blok \`\`\`json.
Cantumkan daftar status code yang dipakai: 200, 201, 400, 401, 403, 404, 409, 422, 429, 500.

## 9. RBAC & State Machine
### Matriks Peran & Izin
Tabel Markdown | Aksi / Resource | <Peran 1> | <Peran 2> | ... (minimal 2 peran, minimal 6 baris aksi).
### State Machine
Untuk tiap entitas berstatus: daftar status dan transisi memakai panah \`→\` (contoh: \`draft → aktif\`), pemicu, efek samping, aturan transisi (minimal 4 transisi).
### Aturan Otorisasi & Kepemilikan
Cek kepemilikan resource (anti-IDOR) dan pembatasan per peran.

## 10. Non-Functional & Operasional
### Target Terukur
Tabel | Kategori | Metrik | Target | — minimal 5 baris: p95 latency endpoint kritis, kapasitas data, uptime (mis. 99.5%), RPO, RTO.
### Observability
Logging (format, level, request-id), metrics, health check \`/api/health\`, alert.
### Backup & Recovery
Jadwal backup, retensi, RPO/RTO, prosedur restore.
### Environment & Konfigurasi
Tabel environment variable: | Nama | Wajib | Contoh | Deskripsi | (mis. DATABASE_URL, SESSION_SECRET, APP_BASE_URL).
### CI/CD & Rilis
Pipeline (lint, test, build, migrasi), strategi migrasi, rollback, feature flag.

## 11. Security & Compliance
Baseline OWASP ASVS, autentikasi & sesi (HttpOnly, SameSite, Secure, CSRF), kebijakan password, rate limit & lockout dengan angka, daftar field PII + masking + retensi, audit log, kepatuhan (UU PDP).

## 12. UI/UX Spec
### Daftar Layar & Route
Tabel | Route | Layar | Akses Peran | Deskripsi | (5–7 route, diawali "/").
### State Wajib & Copy
Untuk tiap layar utama: state loading, empty, error, success beserta contoh pesan dalam ${lang}.
### Aksesibilitas & Responsif
WCAG 2.2 AA (kontras, keyboard, label, fokus), breakpoint responsif.

## 13. Testing & Definition of Done
### Strategi Pengujian
Piramida unit, integration, E2E; tools; data uji.
### Acceptance Test Checklist
Tabel | Test ID | FR | Skenario (Given/When/Then ringkas) | Prioritas | — 12–14 baris (TC-001, TC-002, …); SEMUA FR wajib tercakup minimal 1 TC.
### Definition of Done
Checklist bullet untuk tiap task.
### Demo Script
Langkah bernomor verifikasi manual aplikasi jadi (happy path + 1 edge case).

## 14. Data Awal & Analytics
### Seed Data & Akun Demo
Daftar akun demo per peran + data contoh.
### Analytics Events
Tabel | Event | Kapan | Properti | (5 event).

## 15. Out of Scope, Asumsi, Glossary & Open Questions
### Di Luar Cakupan
Daftar eksplisit fitur yang TIDAK dibangun.
### Asumsi
### Glossary
Tabel | Istilah | Definisi | (6 istilah).
### Open Questions
Tulis persis satu baris: "Tidak ada — semua pertanyaan sudah diputuskan."

Aturan isi:
- Bahasa: ${lang}. Heading utama 1–15 dan sub-heading yang disebut di atas tetap persis dalam bahasa Inggris seperti tertulis.
- Gunakan jawaban pertanyaan pengguna sebagai sumber kebenaran; jangan mengarang fitur yang bertentangan.
- Jika tech stack "ai-pilih", pilih stack paling cocok dan tulis di bagian 7.
- Konsisten antar bagian: FR di bagian 2 muncul di bagian 3; endpoint bagian 8 mencantumkan FR yang dilayaninya; tabel bagian 6 mencantumkan FR yang dilayaninya; test case bagian 13 mencantumkan FR yang diuji; RBAC bagian 9 sesuai peran di user flow.
- BATAS KERAS panjang: total PRD ≤ 30.000 karakter (target 20.000–28.000). PRD di atas 30.000 karakter dianggap gagal. Ringkas: setiap bullet maksimal 1 baris (≤ 160 karakter), setiap tabel maksimal 10 baris data, tanpa paragraf pembuka/penutup, hindari pengulangan antar bagian.
- DILARANG menulis TBD, TODO, placeholder, "dll", "dan sebagainya", atau pertanyaan terbuka yang belum dijawab.
- Hindari kata kabur tanpa angka ("cepat", "mudah"); kuantifikasi semuanya.`;

  const user = `IDE PENGGUNA:
${project.idea}

BAHASA: ${lang}

JAWABAN PERTANYAAN KLARIFIKASI:
${qaLines.length ? qaLines.join('\n') : '(tidak ada pertanyaan)'}

PREFERENSI:
- Frontend: ${stack.frontend}
- Backend: ${stack.backend}
- Database: ${stack.database}
- Deployment: ${stack.deployment}
- Pengalaman: ${experience}
- Budget: ${budget}
${notes ? `- Catatan tambahan: ${notes}` : ''}

Tulis PRD Execution-Ready lengkap (15 bagian) sekarang, mulai dengan "# PRD — Project Requirements Document".`;

  return { system, messages: [{ role: 'user', content: user }] };
}

/* ---------------- Reviewer / Critic ---------------- */

export function criticMessages(project, prd, opts = {}) {
  const round = Number(opts.round) || 1;
  const maxRounds = Number(opts.maxRounds) || 2;
  const history = Array.isArray(opts.history) && opts.history.length
    ? `\n\nRIWAYAT REVIEW SEBELUMNYA:\n${opts.history.map((h) => `- Putaran ${h.round}: skor ${h.score ?? '-'} · ${h.issues} isu${h.fixed ? ' · sudah direvisi' : ''}`).join('\n')}`
    : '';
  const extra = round > 1
    ? `\n\nFokus: periksa apakah isu pada putaran sebelumnya sudah benar-benar diperbaiki, dan cari isu baru yang berdampak ke implementasi. Jangan mengulang isu yang sudah beres.`
    : '';
  return {
    system: `Kamu adalah principal engineer & product reviewer. Nilai PRD berikut terhadap rubrik kesiapan eksekusi oleh AI coding agent: 15 bagian lengkap, requirement ID (FR/NFR/BR), acceptance criteria Gherkin (Given/When/Then), kontrak API (method/path/status/error envelope), DDL + ERD, RBAC + state machine, NFR terukur, keamanan, UI/UX + WCAG, testing + DoD + demo script, seed + analytics, out of scope + glossary, open questions selesai, konsistensi antar bagian, traceability (FR → fitur → endpoint → tabel → test) dan panjang ringkas (≤ 30.000 karakter), serta ambiguitas rendah.

Balas HANYA JSON valid (tanpa code fence, tanpa teks lain):
{"score": <angka 0-100>, "verdict": "siap" | "perlu_perbaikan", "summary": "<1-2 kalimat>", "issues": [{"section": "<nomor/nama bagian>", "severity": "blocker" | "major" | "minor", "problem": "<masalah konkret>", "fix": "<perbaikan spesifik yang harus dilakukan>"}]}

Aturan:
- Maksimal 12 isu, urut dari severity terberat (blocker dulu). Jangan mengulang isu yang sudah diperbaiki.
- Fokus pada isu yang berdampak langsung ke implementasi: kontrak tidak jelas, requirement tanpa acceptance criteria, inkonsistensi antar bagian, NFR tidak terukur, keamanan/operasi hilang, open question belum dijawab, FR tidak tercakup di fitur/endpoint/tabel/test, prd terlalu panjang/berulang.
- Beri verdict "siap" HANYA bila skor ≥ 90, tidak ada isu blocker/major, dan PRD siap dieksekusi apa adanya.
- Jangan mengarang isu yang tidak ada; jika sudah baik, issues boleh kosong dan verdict "siap".`,
    messages: [{ role: 'user', content: `PUTARAN REVIEWER: ${round} dari ${maxRounds}${extra}${history}\n\nPRD YANG DINILAI (${String(prd).length} karakter):\n${prd}` }],
  };
}

/* ---------------- Perbaikan berdasarkan catatan reviewer/validator ---------------- */

export function reviseIssuesMessages(project, currentPrd, criticIssues, validatorIssues) {
  const issues = (criticIssues || []).map((x, i) => `${i + 1}. [${x.severity || 'major'}] Bagian ${x.section || '-'}: ${x.problem || ''}\n   Perbaikan: ${x.fix || ''}`).join('\n');
  const vIssues = (validatorIssues || []).map((x, i) => `${i + 1}. ${x}`).join('\n');
  const len = String(currentPrd || '').length;
  const lengthNote = len > 27000
    ? `\n\nCATATAN PANJANG: PRD saat ini ${len} karakter${len > 30000 ? ` (MELEBIHI batas keras 30.000 sebanyak ${len - 30000} karakter)` : ' (mendekati batas keras 30.000)'}. Hasil revisi WAJIB ≤ 29.500 karakter. Ringkas dengan menghapus pengulangan/paragraf bertele-tele, memperpendek bullet ≤ 160 karakter, dan memangkas tabel ≤ 10 baris data — tanpa menghilangkan requirement, endpoint, tabel, test case, atau blok kode wajib. Jangan menambah bagian/paragraf baru.`
    : '';
  return {
    system: `Kamu adalah editor PRD senior. Perbaiki PRD berikut berdasarkan catatan reviewer dan validator di bawah. Pertahankan struktur 15 bagian PERSIS seperti semula (heading utama 1–15 tidak berubah), jangan menghilangkan konten yang sudah benar, dan selesaikan semua isu (blocker dulu). Hasil akhir WAJIB ≤ 30.000 karakter (idealnya ≤ 28.000; bila PRD saat ini sudah mendekati/melebihi 30.000, ringkas dulu) dan pastikan semua bagian, ID FR/NFR/BR, pemetaan FR di tabel endpoint/tabel DB/test case, serta blok kode wajib tetap ada. Balas HANYA PRD lengkap hasil perbaikan dalam Markdown, tanpa penjelasan tambahan.`,
    messages: [{
      role: 'user',
      content: `PRD SAAT INI (${len} karakter):\n${currentPrd}\n\nCATATAN REVIEWER:\n${issues || '(tidak ada)'}\n\nCATATAN VALIDATOR OTOMATIS:\n${vIssues || '(tidak ada)'}${lengthNote}\n\nPerbaiki semuanya sekarang dan keluarkan PRD lengkap hasil perbaikan.`,
    }],
  };
}

/* ---------------- Kompaksi PRD agar memenuhi batas panjang ---------------- */

export function compactMessages(project, currentPrd, opts = {}) {
  const len = String(currentPrd || '').length;
  const target = Number(opts.target) || 28000;
  const hard = 30000;
  const attempt = Number(opts.attempt) || 1;
  return {
    system: `Kamu adalah editor PRD senior yang ahli meringkas tanpa kehilangan detail teknis. Ringkas PRD berikut hingga ≤ ${target} karakter (sekarang ${len} karakter, batas keras ${hard}). Ini adalah pemadatan${attempt > 1 ? ' lanjutan — hasil sebelumnya masih terlalu panjang' : ''}.

WAJIB DIPERTAHANKAN (jangan dihapus/diubah maknanya):
- Judul "# PRD — Project Requirements Document" dan PERSIS 15 heading utama "## 1." sampai "## 15.".
- Semua ID FR-xxx, NFR-xxx, BR-xxx, dan semua endpoint di tabel bagian 8 beserta kolom FR-nya.
- Semua bullet tabel di bagian 6 beserta daftar ID FR-nya (setiap FR wajib tetap punya minimal 1 tabel pendukung; tambahkan jika belum ada).
- Semua test case TC-xxx di bagian 13 beserta ID FR yang diuji.
- Blok kode wajib: gherkin (minimal 1 per fitur utama di bagian 3), sql DDL lengkap di bagian 6, 2 blok json di bagian 8, mermaid di bagian 5 & 6.
- Open Questions tetap: "Tidak ada — semua pertanyaan sudah diputuskan."

CARA MENGHEMAT KARAKTER:
- Hapus kalimat pembuka/penutup, pengulangan antar bagian, dan penjelasan bertele-tele.
- Perpendek setiap bullet menjadi ≤ 140 karakter; tabel maksimal 8 baris data; ringkas DDL (tanpa komentar, tanpa spasi berlebih).
- Gabungkan sub-bullet yang sejenis; pertahankan semua nama kolom, constraint, status code, dan angka target NFR.
- Jangan mengubah struktur heading, jangan menambah bagian baru, jangan mengeluarkan requirement.

Balas HANYA Markdown PRD lengkap hasil ringkasan (tanpa penjelasan/penutup). Target akhir ${Math.max(20000, target - 1500)}–${target} karakter dan WAJIB ≤ ${hard}.`,
    messages: [{ role: 'user', content: `PRD SAAT INI (${len} karakter) — ringkas menjadi ≤ ${target} karakter:\n\n${currentPrd}` }],
  };
}

/* ---------------- Revisi PRD oleh instruksi user ---------------- */

export function reviseMessages(project, currentPrd, instruction) {
  return {
    system: `Kamu adalah editor PRD senior. Revisi PRD berikut sesuai instruksi pengguna. Pertahankan struktur 15 bagian (heading "# PRD — Project Requirements Document" dan bagian bernomor 1. Overview sampai 15. Out of Scope, Asumsi, Glossary & Open Questions) serta konsistensi antar bagian. Balas HANYA PRD lengkap hasil revisi dalam Markdown, tanpa penjelasan tambahan.`,
    messages: [{
      role: 'user',
      content: `PRD SAAT INI:\n${currentPrd}\n\nINSTRUKSI REVISI:\n${instruction}`,
    }],
  };
}

/* ---------------- Fitur ---------------- */

export function featuresMessages(project, prd) {
  const lang = languageName(project.language);
  return {
    system: `Kamu adalah product manager senior. Pecah PRD berikut menjadi daftar fitur produk yang siap dibangun.

Balas HANYA JSON valid (tanpa code fence) dengan bentuk:
{"features":[{"name":"...","summary":"satu kalimat","phase":1,"requirementIds":["FR-001","FR-002"],"spec":"### Tujuan\\n...\\n\\n### Perilaku & Aturan\\n- ...\\n\\n### Edge Cases\\n- ...\\n\\n### Selesai bila\\n- ...","acceptanceCriteria":"Skenario: ...\\n  Given ...\\n  When ...\\n  Then ...","subFeatures":[{"name":"...","summary":"...","requirementIds":["FR-003"],"spec":"### Tujuan\\n...\\n\\n### Selesai bila\\n- ...","acceptanceCriteria":"Skenario: ...\\n  Given ...\\n  When ...\\n  Then ..."}]}]}

Aturan:
- Buat 4–6 fitur utama (root) yang mencakup seluruh Core Features di PRD, dikelompokkan ke fase 1–5 (angka phase 1..5; fase awal paling inti).
- Tiap fitur utama boleh punya 0–3 sub-fitur (subFeatures).
- name: 2–5 kata, Title Case, dalam ${lang} (istilah teknis umum boleh tetap).
- summary: satu kalimat padat.
- requirementIds: array ID FR-xxx dari PRD yang dicakup fitur ini (wajib minimal 1 untuk fitur utama; sub-fitur boleh 0–2). SEMUA ID FR di PRD WAJIB tercakup minimal sekali di seluruh fitur/sub-fitur. Hanya pakai ID yang ada di PRD.
- spec fitur utama: 350–700 karakter; sub-fitur: 150–400 karakter. Format PERSIS:
  ### Tujuan
  <1–2 kalimat tujuan>

  ### Perilaku & Aturan
  - <aturan perilaku spesifik, 2–5 poin>

  ### Edge Cases
  - <kondisi gagal/tepi, 1–3 poin>

  ### Selesai bila
  - <kriteria selesai yang bisa diuji, 3–6 poin, spesifik dan terukur>
- acceptanceCriteria: 1–2 skenario Gherkin dipisah baris kosong, WAJIB memakai kata kunci Given / When / Then, tanpa code fence. Contoh: "Skenario: Menambah produk\\n  Given pemilik sudah login\\n  When pemilik mengisi data produk valid\\n  Then produk tersimpan dan tampil di daftar".
- Jangan memasukkan fitur sistem umum seperti "Prototipe", "Implementasi", "Testing".
- Jangan mengarang fitur yang tidak ada di PRD; boleh merinci yang tersirat.
- Semua teks dalam ${lang}, kecuali heading "### Tujuan", "### Perilaku & Aturan", "### Edge Cases", "### Selesai bila" dan kata kunci Given/When/Then.
- PENTING: balas HANYA JSON valid (tanpa teks pembuka/penutup, tanpa code fence). Escape semua tanda kutip dan baris baru di dalam string (\\n).`,
    messages: [{ role: 'user', content: `PRD:\n${prd}` }],
  };
}

// Versi ringkas untuk percobaan ulang bila output JSON sebelumnya tidak valid.
export function featuresCompactMessages(project, prd) {
  const lang = languageName(project.language);
  return {
    system: `Kamu adalah product manager senior. Pecah PRD berikut menjadi daftar fitur produk yang siap dibangun. Jawab SANGAT RINGKAS dan HANYA JSON valid (tanpa teks lain, tanpa code fence).

Bentuk JSON:
{"features":[{"name":"...","summary":"satu kalimat","phase":1,"requirementIds":["FR-001"],"spec":"### Tujuan\\n...\\n\\n### Selesai bila\\n- ...","acceptanceCriteria":"Skenario: ...\\n  Given ...\\n  When ...\\n  Then ...","subFeatures":[{"name":"...","summary":"...","requirementIds":["FR-002"],"spec":"### Tujuan\\n...\\n\\n### Selesai bila\\n- ...","acceptanceCriteria":"Skenario: ...\\n  Given ...\\n  When ...\\n  Then ..."}]}]}

Aturan:
- 4–5 fitur utama (root), masing-masing maksimal 2 sub-fitur (boleh 0).
- requirementIds: SEMUA ID FR-xxx di PRD WAJIB tercakup minimal sekali (hanya pakai ID yang ada di PRD).
- spec fitur utama 250–450 karakter, sub-fitur 150–300 karakter, format "### Tujuan\\n...\\n\\n### Selesai bila\\n- ...".
- acceptanceCriteria: 1 skenario Given/When/Then per fitur.
- name 2–5 kata Title Case, summary 1 kalimat, phase 1..5. Semua teks ${lang}.
- Jangan masukkan fitur sistem (Prototipe/Implementasi/Testing).
- Pastikan JSON valid: escape tanda kutip (\\") dan baris baru (\\n).`,
    messages: [{ role: 'user', content: `PRD (ringkas):\n${String(prd).slice(0, 30000)}` }],
  };
}

export function featuresRepairMessages(project, prd, orphanIds) {
  const base = featuresMessages(project, prd);
  return {
    system: base.system,
    messages: [{
      role: 'user',
      content: `PRD:\n${prd}\n\nCATATAN: ID FR berikut belum tercakup di requirementIds fitur mana pun: ${orphanIds.join(', ')}. Perbaiki JSON fitur sehingga SEMUA ID FR tersebut tercakup (tambahkan ke requirementIds fitur/sub-fitur yang paling relevan atau tambah fitur baru yang sesuai PRD). Pertahankan format JSON yang sama.`,
    }],
  };
}

/* ---------------- Kontrak mesin (OpenAPI + SQL) ---------------- */

export function contractsMessages(project, prd) {
  return {
    system: `Kamu adalah API & database engineer senior. Dari PRD berikut, hasilkan dua artefak mesin yang konsisten dengan bagian 6 (Database Schema), 8 (API Contract), dan 9 (RBAC & State Machine).

Balas HANYA JSON valid (tanpa code fence) dengan bentuk:
{"openapiYaml": "<string YAML OpenAPI 3.1 lengkap>", "schemaSql": "<string DDL PostgreSQL lengkap>"}

Aturan openapiYaml:
- YAML valid (indentasi spasi konsisten 2 spasi; kutip status code seperti '200'), openapi: 3.1.0, info (title, version), servers, components.securitySchemes, components.schemas (termasuk ErrorEnvelope), dan paths untuk SEMUA endpoint di tabel bagian 8 dengan method + path SAMA PERSIS.
- Setiap operasi: summary, responses dengan status code nyata (2xx + error yang relevan). requestBody hanya untuk endpoint yang menerima body.
- Semua path diawali /api; JANGAN ada placeholder/TBD. Ringkas: tanpa deskripsi panjang dan tanpa contoh berlebihan (target ≤ 18.000 karakter).

Aturan schemaSql:
- DDL PostgreSQL lengkap dan valid: CREATE TYPE untuk enum, CREATE TABLE untuk SEMUA tabel di bagian 6 (5–7 tabel), setiap tabel WAJIB punya PRIMARY KEY, FOREIGN KEY ... REFERENCES hanya ke tabel yang ada, UNIQUE/CHECK bila perlu, CREATE INDEX hanya pada kolom yang ada.
- Nama tabel/kolom konsisten dengan PRD; JANGAN ada placeholder/TBD. Target ≤ 8.000 karakter.

Balas JSON valid (newline di dalam string di-escape sebagai \\n).`,
    messages: [{ role: 'user', content: `PRD:\n${prd}` }],
  };
}

// Perbaikan kontrak mesin bila hasil sebelumnya gagal validasi statis (YAML/SQL).
export function contractsRepairMessages(project, prd, previous, errors) {
  const base = contractsMessages(project, prd);
  const errList = (errors || []).map((e, i) => `${i + 1}. ${e}`).join('\n');
  return {
    system: `${base.system}\n\nPERBAIKAN: Hasil sebelumnya gagal validasi otomatis. Perbaiki SEMUA masalah validasi tanpa menghilangkan endpoint/tabel yang sudah benar. Perhatikan: status code wajib dikutip, indentasi YAML 2 spasi konsisten, setiap tabel wajib PRIMARY KEY, FK/INDEX hanya merujuk tabel/kolom yang ada.`,
    messages: [{
      role: 'user',
      content: `PRD:\n${prd}\n\nHASIL SEBELUMNYA — openapiYaml:\n${String(previous.openapiYaml || '').slice(0, 22000)}\n\nHASIL SEBELUMNYA — schemaSql:\n${String(previous.schemaSql || '').slice(0, 9000)}\n\nMASALAH VALIDASI:\n${errList}\n\nKeluarkan JSON lengkap hasil perbaikan (openapiYaml + schemaSql).`,
    }],
  };
}

/* ---------------- Scaffold test executable (Playwright + Vitest) ---------------- */

export function testsMessages(project, prd, endpoints = []) {
  const stack = stackLabels(project.techStack);
  const epList = (endpoints || []).map((e) => `- ${e.key}${e.frs && e.frs.length ? ` (${e.frs.join(', ')})` : ''}`).join('\n');
  return {
    system: `Kamu adalah QA automation engineer senior. Dari PRD berikut, hasilkan kerangka test executable untuk aplikasi dengan frontend ${stack.frontend} dan backend ${stack.backend}.

Balas HANYA JSON valid (tanpa code fence) dengan bentuk:
{"files":[{"path":"tests/e2e/<nama>.spec.ts","content":"<kode lengkap>"}]}

Aturan:
- 4–6 file:
  - 2 file Playwright di tests/e2e/*.spec.ts memakai import { test, expect } from '@playwright/test'; menguji alur utama (login, fitur inti, akses ditolak). Judul test menyebut ID FR.
  - 2–3 file Vitest di tests/api/*.test.ts (endpoint) atau tests/unit/*.test.ts (perhitungan aturan bisnis) memakai import { describe, it, expect } from 'vitest'.
- Kode valid TypeScript yang bisa dijalankan: HANYA import dari '@playwright/test' dan 'vitest'; request HTTP memakai fetch global.
- Base URL dari env: Playwright memakai const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000'; Vitest API memakai const API = process.env.API_BASE_URL || 'http://localhost:3000/api'.
- Test API wajib memakai method + path SAMA PERSIS dengan PRD bagian 8, memeriksa status code dan bentuk error envelope; test unit memeriksa minimal 1 contoh perhitungan dari aturan bisnis PRD bagian 2.
- Setiap test memakai data realistis dari PRD (akun demo, nama resource) dan assertion expect yang jelas (tanpa test kosong).
- JANGAN ada TBD/TODO/placeholder; jangan mengarang endpoint yang tidak ada di PRD.
- path selalu diawali "tests/" dan berakhiran .ts atau .js. Total seluruh file ≤ 16.000 karakter.

Daftar endpoint PRD:
${epList || '(lihat PRD bagian 8)'}`,
    messages: [{ role: 'user', content: `PRD:\n${prd}` }],
  };
}

/* ---------------- Roadmap ---------------- */

export function roadmapMessages(project, prd, features) {
  const lang = languageName(project.language);
  const list = features.map((f) => `- ${f.name} (fase ${f.phase})${f.parentId ? ' [sub-fitur]' : ''}: ${f.summary || ''}`).join('\n');
  return {
    system: `Kamu adalah technical program manager. Susun roadmap pengembangan dari PRD dan daftar fitur berikut.

Balas HANYA JSON valid (tanpa code fence):
{"phases":[{"name":"Fase 1 — <nama>","goal":"...","features":["<nama fitur persis dari daftar>"],"deliverables":["..."],"exitCriteria":["..."]}],"stages":[{"name":"Tahap 1 — <nama>","description":"...","phases":[1,2]}]}

Aturan:
- phases: 3–5 fase berurutan; tiap fase berisi 1–4 fitur dari daftar (pakai nama fitur PERSIS tanpa tambahan "fase n" atau tanda kurung), 2–4 deliverables, 2–4 exitCriteria yang terukur. Fase pertama harus fondasi/MVP yang bisa dipakai.
- stages: 2–4 tahap besar (mis. Validasi/Prototipe, MVP, Penyempurnaan, Rilis) yang mengelompokkan nomor fase (1-based).
- Semua teks dalam ${lang}.`,
    messages: [{ role: 'user', content: `DAFTAR FITUR:\n${list}\n\nPRD (ringkas):\n${String(prd).slice(0, 6000)}` }],
  };
}

/* ---------------- Task ---------------- */

export function tasksMessages(project, prd, features) {
  const lang = languageName(project.language);
  const list = features.map((f) => `- ${f.name}${f.parentId ? ' [sub-fitur]' : ''} (fase ${f.phase}): ${f.summary || ''}`).join('\n');
  return {
    system: `Kamu adalah tech lead. Pecah fitur-fitur berikut menjadi task implementasi yang konkret.

Balas HANYA JSON valid (tanpa code fence):
{"tasks":[{"feature":"<nama fitur PERSIS dari daftar>","title":"...","description":"...","layer":"frontend|backend|database|devops|testing","priority":"high|medium|low"}]}

Aturan:
- Untuk tiap fitur utama, buat 2–4 task; untuk sub-fitur penting boleh 1–2 task (feature = nama sub-fitur).
- Total 20–45 task. Urutkan dari fondasi (database/backend) lalu frontend lalu integrasi.
- title: 4–10 kata, diawali kata kerja, dalam ${lang}; contoh gaya: "Buat skema database untuk ...", "Buat API endpoint ...", "Buat layout halaman ...", "Implementasi ...", "Integrasi ...".
- description: 1–2 kalimat tentang apa yang dikerjakan dan kriteria selesai singkat.
- layer: frontend/backend/database/devops/testing sesuai sifat task; priority: high/medium/low.
- feature harus persis salah satu nama dari daftar (tanpa tanda kurung/badge).`,
    messages: [{ role: 'user', content: `DAFTAR FITUR:\n${list}\n\nPRD (ringkas):\n${String(prd).slice(0, 5000)}` }],
  };
}
