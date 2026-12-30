# PRD Studio — Lokal (Execution-Ready)

Aplikasi web lokal (stand-alone) yang meniru alur pembuatan PRD di BikinPakeAI — **ide → pertanyaan klarifikasi → tech stack → PRD → fitur & spesifikasi → roadmap → task** — lalu meningkatkannya menjadi **PRD Execution-Ready**: 15 bagian kontrak, pipeline **draft → reviewer 2 putaran → revisi → validator**, **validasi kontrak OpenAPI + SQL**, **traceability FR lengkap**, **test scaffold executable**, **skor kesiapan**, **approval**, dan **handoff bundle** siap kirim ke AI coding agent. **LLM-nya milikmu sendiri** (9router / OpenAI-compatible / Gemini / Anthropic); tidak ada koneksi ke server BikinPakeAI.

- Tanpa dependensi npm eksternal — cukup **Node.js 20+**.
- UI tema gelap senada BikinPakeAI (`#0a1128`, aksen `#ff5c20`).
- Streaming token demi token untuk PRD dan revisi; mode ketat menampilkan fase draft → reviewer putaran 1/2 → revisi → reviewer putaran 2/2 → revisi → validator.
- Data proyek = file JSON di `data/`; pengaturan = `config.json`.

---

## 1. Menjalankan

```powershell
cd prd-studio
npm start          # atau: node server.mjs
```

Buka **http://127.0.0.1:4310** di browser.

Variabel lingkungan opsional: `PORT` (default `4310`), `PRD_STUDIO_DATA_DIR` (default `./data`), `PRD_STUDIO_CONFIG_PATH` (default `./config.json`). Server selalu bind ke `127.0.0.1`.

## 2. Mengatur LLM (9router)

1. Buka menu **Pengaturan LLM**.
2. **Provider**: `OpenAI-compatible (9router, OpenAI, OpenRouter, DeepSeek, Ollama, dll.)`.
3. **Base URL**: alamat 9router-mu, biasanya berakhiran `/v1` (mis. `http://localhost:20128/v1`).
4. **API Key**: API key 9router-mu (disimpan di `config.json` lokal; tidak ditampilkan ulang di form).
5. Klik **Ambil daftar model** → pilih model dari daftar (atau ketik manual).
6. **Tes koneksi** → "Koneksi berhasil. Balasan model: OK".
7. **Simpan pengaturan**.

**Temperature:** tersedia preset **Presisi (0.2)**, **Seimbang (0.7)**, **Kreatif (1.0)**; untuk PRD Execution-Ready disarankan **0.2–0.3** (presisi). **Max token output**: default 8192, maksimum 262144 — untuk PRD panjang (20–30 ribu karakter) gunakan **≥ 32768** (mis. 128000 untuk `river/deepseek-ai/DeepSeek-V4.1-Flash`).

## 3. Alur pemakaian

1. **Dasbor** → tulis ide → **Mulai buat PRD**.
2. **Pertanyaan** → 5–6 pertanyaan klarifikasi (`text` / `single_choice` / `multi_choice`) dengan saran jawaban terisi → edit bila perlu → **Lanjut ke tech stack**.
3. **Tech Stack** → Backend/Database/Frontend/Deployment (opsi persis situs, default *Biarkan AI pilih*), pengalaman, budget, catatan; **Mode ketat Execution-Ready** (aktif secara default) → **Simpan & buat PRD**.
4. **PRD** (mode ketat, streaming):
   - **Draft** PRD 15 bagian (lihat bagian 4 di bawah).
   - **Reviewer putaran 1** menilai draft dengan rubrik kesiapan → JSON `{score, verdict, issues[]}` (ditampilkan di layar).
   - **Revisi otomatis** memperbaiki catatan reviewer + validator.
   - **Reviewer putaran 2** menilai hasil revisi; bila masih ada isu, **revisi putaran 2**. Loop berhenti lebih awal bila reviewer sudah `verdict: "siap"`, skor ≥ 90, tanpa isu blocker/major, dan validator siap.
   - **Pemilihan akhir**: kandidat yang siap & diterima reviewer diprioritaskan, lalu kandidat ringkas (≤ 30.000 karakter), lalu skor validator (+ setengah skor reviewer) tertinggi. Bila kandidat terbaik masih > 30.000 karakter, server menjalankan **kompaksi** (maks 2 percobaan, `compactMessages`) untuk meringkas PRD tanpa menghilangkan 15 bagian, ID FR/NFR/BR, endpoint, tabel, test case, dan blok kode wajib. Ringkasan tiap putaran & kandidat (termasuk `compacted`) disimpan di `project.prdReview` (audit) dan riwayat chat.
   - Editor Markdown + **Pratinjau**; **Simpan versi** (setiap simpan = versi baru dengan catatan: *Generate PRD (mode ketat)*, *Edit manual*, *Revisi: …*); dropdown versi; **Minta AI revisi**; **Buat ulang PRD**; **Unduh .md / Salin / Ekspor lengkap / Ekspor JSON**.
   - **Panel Kesiapan PRD**: skor 0–100, blocker, peringatan, dan detail kategori pemeriksaan (bisa dibuka-tutup). Saat fitur sudah ada, panel berubah ke tahap penuh (12 kategori).
5. **Fitur** → **Generate fitur & spesifikasi**: 3 fitur sistem (Prototipe, Implementasi, Testing) + 4–6 fitur produk per fase + sub-fitur; tiap fitur punya `requirementIds` (FR-xxx), `spec` (`### Tujuan`, `### Perilaku & Aturan`, `### Edge Cases`, `### Selesai bila`), dan **Acceptance Criteria Gherkin** (Given/When/Then). Bila JSON model tidak valid, otomatis diulang dengan prompt ringkas; bila ada FR yatim, otomatis diperbaiki sekali.
6. **Roadmap** → 2–4 fase (goal, fitur, deliverables, exit criteria) + 2–4 tahapan.
7. **Task** → 6 task standar situs + task per fitur (layer & prioritas); klik status `todo → doing → done`.
8. **Handoff** → lihat kesiapan penuh (12 kategori), setujui PRD, generate kontrak mesin (OpenAPI + SQL) dan **test scaffold** (Playwright + Vitest), lalu unduh bundle.

## 4. Mode Execution-Ready — 15 bagian PRD

`# PRD — Project Requirements Document` — target ringkas **20.000–28.000 karakter, batas keras ≤ 30.000 karakter** (detail berulang dipindah ke lampiran/tabel ringkas; tetap ≥ 15.000 karakter agar semua bagian bermakna).

| # | Bagian | Isi wajib |
|---|---|---|
| 1 | Overview | Masalah, tujuan, target pengguna, nilai jual, tabel KPI |
| 2 | Requirements | **FR-001…** (10–14, tiap baris ≤ 160 karakter), **NFR-001…** (≥ 6, terukur), **BR-001…** (≥ 4, formula + contoh hitungan), Ruang Lingkup MVP, Batasan Teknis & Operasional |
| 3 | Core Features | Per `### Fase n — …`: fitur ber-ID FR, `[prioritas]`, **Acceptance Criteria Gherkin (Given/When/Then)**, Edge Cases; semua FR wajib muncul |
| 4 | User Flow | Alur per peran, langkah bernomor, kondisi gagal |
| 5 | Architecture | Modul backend, **Integrasi Pihak Ketiga**, **Error Taxonomy**, **Konvensi Penamaan**, diagram `mermaid sequenceDiagram` |
| 6 | Database Schema | **Bullet tabel wajib mencantumkan ID FR**: `- **nama_tabel** (FR-001, FR-002): deskripsi` + kolom bertipe + constraint, `mermaid erDiagram`, blok `sql` DDL lengkap (5–7 tabel, PK/FK/UNIQUE/CHECK/INDEX) |
| 7 | Tech Stack | Frontend, Backend, Database, Deployment, library |
| 8 | API Contract | Error envelope JSON, pagination/filter/sort, tabel **10–12 endpoint** `\| Method & Path \| FR \| Auth \| Peran \| Deskripsi \| Success \| Error \|` (endpoint operasional `/api/health` boleh tanpa FR), 2 contoh JSON, daftar status code |
| 9 | RBAC & State Machine | Tabel matriks peran × aksi (≥ 6 baris), transisi status `→` ≥ 4 + pemicu/efek, aturan kepemilikan (anti-IDOR) |
| 10 | Non-Functional & Operasional | Tabel target (p95/p99, uptime, kapasitas, RPO/RTO), Observability (logging/metrics/health check `/api/health`), Backup & Recovery, tabel Environment Variable, CI/CD & rollback |
| 11 | Security & Compliance | OWASP ASVS, sesi (HttpOnly/SameSite/CSRF/JWT), password, rate limit & lockout berangka, PII + retensi, audit log, UU PDP |
| 12 | UI/UX Spec | Tabel route/layar (5–7), state loading/empty/error/success + copy, WCAG 2.2 AA & responsif |
| 13 | Testing & Definition of Done | Strategi unit/integration/E2E, tabel `TC-001…` (12–14) yang mencantumkan ID FR yang diuji, DoD, **Demo Script** bernomor |
| 14 | Data Awal & Analytics | Seed data & akun demo, tabel analytics events (≥ 5) |
| 15 | Out of Scope, Asumsi, Glossary & Open Questions | Di luar cakupan, asumsi, glossary (≥ 6), **Open Questions: "Tidak ada — semua pertanyaan sudah diputuskan."** |

## 5. Validator & skor kesiapan (deterministik, tanpa LLM)

`lib/validate.mjs` menghitung skor **0–100** dari **12 kategori** (total bobot 100). Tahap `prd` memakai 11 kategori (total 91, dinormalisasi ke 100); kategori ke-12 **Kontrak Mesin & Scaffold Test** baru dihitung pada tahap `full`.

| Kategori | Bobot | Contoh pemeriksaan |
|---|---|---|
| Struktur PRD (15 bagian) | 8 | heading 1–15, panjang 15.000–30.000, blok gherkin/sql/json/mermaid |
| Requirement & Aturan Bisnis | 11 | FR ≥ 10, NFR ≥ 6, BR ≥ 4, MVP menyebut FR, contoh perhitungan |
| Fitur & Acceptance Criteria | 13 | ≥ 4 fitur utama, spec ≥ 250, **semua fitur utama punya Gherkin**, ≥ 2 sub-fitur, **0 FR yatim** |
| Kontrak API | 10 | ≥ 10 endpoint `METHOD /api/...`, error envelope, ≥ 6 status code, auth + 401, pagination, ≥ 2 blok JSON, **setiap endpoint di tabel bagian 8 mencantumkan ID FR** |
| Data Model & DDL | 9 | ≥ 6 `CREATE TABLE`, PK + FK, UNIQUE/CHECK/INDEX, erDiagram, blok `sql`, tipe kolom, **tabel bagian 6 dipetakan ke FR** |
| RBAC & State Machine | 7 | tabel peran, ≥ 4 transisi `→`, anti-IDOR |
| NFR Terukur & Operasional | 9 | p95/uptime/RPO/RTO, observability, backup, env var, CI/CD + rollback, `/api/health` |
| Keamanan & Kepatuhan | 5 | OWASP/ASVS, rate limit berangka, HttpOnly/SameSite/CSRF, PII + audit |
| UI/UX & Aksesibilitas | 5 | ≥ 5 route, state loading/empty/error/success, WCAG |
| Testing & DoD | 5 | unit/integration/E2E, ≥ 12 TC, DoD, demo script |
| Traceability End-to-End | 9 | tidak ada TBD/TODO, open questions selesai, kata kabur ≤ 8, task ≥ 12, semua fitur utama punya task (**full**), **≥ 90% FR dilayani endpoint (bagian 8), punya tabel (bagian 6), tercakup TC (bagian 13)**, dan **semua FR punya minimal 1 task lewat fiturnya** |
| Kontrak Mesin & Scaffold Test | 9 | (**full**) `openapi.yaml` valid & mencakup ≥ 90% endpoint PRD, `schema.sql` valid statis & mencakup ≥ 90% tabel PRD, schema error + securitySchemes, 0 error validasi, **scaffold test Playwright + Vitest ≥ 2 file** |

**Gate:** `ready = skor ≥ 90 && blockers.length === 0`. Blocker antara lain: heading 15 bagian hilang, FR yatim, fitur utama tanpa Acceptance Criteria, endpoint < 8, tabel < 4, TBD/TODO, open questions belum diputuskan, fitur utama tanpa task, kontrak mesin belum ada/tidak valid, serta error struktur OpenAPI/SQL.

**Traceability lengkap**: `buildTraceability()` di `lib/validate.mjs` memetakan tiap FR → fitur → endpoint (kolom FR tabel bagian 8) → tabel (bullet `- **tabel** (FR-…)` bagian 6) → test case (`TC-xxx` yang menyebut FR di bagian 13) → task (lewat fitur) → acceptance criteria. Hasilnya dipakai di skor, `traceability.md`, dan `AGENTS.md`.

**Validasi kontrak statis** (`lib/contracts.mjs`, tanpa dependensi eksternal):
- Parser YAML subset + validator **OpenAPI 3.x**: `openapi`, `info`, `paths`, operasi HTTP, `responses`, `$ref` ke `components`, schema error (`ErrorEnvelope`) & `securitySchemes`, kecocokan endpoint PRD (`≥ 90%`).
- Parser + validator **DDL PostgreSQL statis**: `CREATE TABLE`, kolom, `PRIMARY KEY`, `FOREIGN KEY/REFERENCES` (tabel & kolom rujukan harus ada), `UNIQUE`, `CHECK`, `CREATE INDEX` (kolom harus ada), tabel ganda, kecocokan tabel PRD (`≥ 90%`).
- **Catatan jujur:** validasi SQL bersifat **statis** (parser DDL), bukan menjalankan `psql`/engine PostgreSQL nyata — tidak ada database nyata yang dijalankan saat validasi. Hasil validasi (`ok`, `errors`, `warnings`, statistik cakupan) disimpan di `project.contracts.validation`.
- Bila hasil generate pertama gagal validasi, server otomatis mengirim **1 kali perbaikan** dengan umpan balik error validator (`contractsRepairMessages`), lalu memilih hasil terbaik.

## 6. Handoff bundle (langkah 8)

- **Persetujuan PRD**: tombol *Setujui PRD vN* (tersimpan `approval {version, approvedAt}`); jika PRD berubah, approval ditandai kedaluwarsa dan perlu disetujui ulang.
- **Kontrak mesin (OpenAPI + SQL)**: tombol *Generate kontrak mesin* → AI mengubah PRD bagian 6, 8, 9 menjadi `openapi.yaml` (OpenAPI 3.1) + `schema.sql` (DDL PostgreSQL), divalidasi statis (auto-retry 1× bila gagal), disimpan di proyek, dan otomatis direset bila PRD berubah. Kotak kontrak menampilkan status validasi, cakupan, jumlah error, dan jumlah percobaan.
- **Test scaffold executable**: tombol *Generate test scaffold* → AI menghasilkan 4–6 file (2 Playwright `tests/e2e/*.spec.ts` + 2–3 Vitest `tests/api/*.test.ts` / `tests/unit/*.test.ts`) berisi kerangka test yang bisa dijalankan (judul menyebut FR, base URL dari env `E2E_BASE_URL`/`API_BASE_URL`, method + path sama dengan PRD). Disimpan di `project.tests`, direset bila PRD berubah.
- **Bundle file** (11 file statis + file test scaffold) — hanya bisa diunduh bila `ready` (skor ≥ 90, 0 blocker); endpoint `GET /api/projects/:id/handoff` mengembalikan **409** bila belum siap:

| File | Isi |
|---|---|
| `PRD.md` | PRD final 15 bagian |
| `openapi.yaml` | Kontrak API OpenAPI 3.1 (dari AI + validasi statis) |
| `schema.sql` | DDL PostgreSQL (dari AI + validasi statis) |
| `acceptance-tests.md` | Semua Acceptance Criteria Gherkin per fitur (deterministik) |
| `traceability.md` | Matriks `FR \| Fitur \| Endpoint \| Tabel \| Test Case \| Task \| Acceptance Criteria` + ringkasan cakupan (deterministik) |
| `tasks.json` | Daftar task (id, title, description, layer, priority, status, feature) |
| `AGENTS.md` | Instruksi untuk AI coding agent: sumber kebenaran, tech stack, **struktur folder wajib, aturan pin versi dependency + lockfile**, aturan wajib, urutan pengerjaan, daftar **FR → fitur → endpoint → tabel → test**, DoD |
| `PROJECT_STRUCTURE.md` | Struktur folder wajib (`src/`, `db/schema.sql`, `db/seed.sql`, `scripts/`, `tests/e2e|api|unit`, dst.) + daftar file test scaffold |
| `.env.example` | Environment variable dari tabel PRD bagian 10 + `API_BASE_URL` & `E2E_BASE_URL` untuk test |
| `definition-of-done.md` | Checklist DoD per task/fitur (termasuk dependency dipin + lockfile) |
| `readiness-report.md` | Laporan skor + blocker + peringatan + detail pemeriksaan + status validasi kontrak + jumlah file test |
| `tests/…` | File test scaffold executable (Playwright + Vitest) dari langkah Handoff |

## 7. Data & privasi

- `data/<uuid>.json` — proyek (ide, jawaban, semua versi PRD + catatan, audit `prdReview`, fitur, roadmap, task, chat/reviewer, kontrak + hasil validasi, test scaffold, approval).
- `config.json` — provider, base URL, model, temperature, max tokens, API key. Keduanya di folder `prd-studio` dan sudah masuk `.gitignore`.
- Server hanya mendengarkan di `127.0.0.1`; tidak ada telemetri; tidak ada koneksi ke BikinPakeAI. API key hanya dikirim ke Base URL yang kamu isi.

## 8. Struktur folder

```
prd-studio/
├── server.mjs              # HTTP server 127.0.0.1 + API + SSE streaming (mode ketat 2 putaran reviewer)
├── lib/
│   ├── llm.mjs             # adapter OpenAI-compatible, Gemini, Anthropic
│   ├── prompts.mjs         # prompt 15 bagian (≤ 30.000), reviewer per putaran, revisi-issues, kompaksi PRD, kontrak + repair, test scaffold, fitur, roadmap, task
│   ├── parse.mjs           # ekstraksi JSON (termasuk trailing comma) + normalisasi + critic/contracts/tests
│   ├── validate.mjs        # validator kesiapan 12 kategori + traceability FR end-to-end
│   ├── contracts.mjs       # parser YAML subset + validator OpenAPI 3.x + validator DDL SQL statis
│   ├── handoff.mjs         # builder bundle handoff (PRD, kontrak, traceability, AGENTS, PROJECT_STRUCTURE, .env.example, test scaffold, dll.)
│   ├── store.mjs           # config.json & data/<id>.json
│   └── options.mjs         # opsi tech stack/pengalaman/budget (sama dengan situs)
├── public/                 # index.html, styles.css, app.js (SPA 8 langkah)
├── test/
│   ├── unit.mjs            # 65 pemeriksaan
│   ├── adapters.mjs        # 21 pemeriksaan
│   ├── e2e.mjs             # 67 pemeriksaan E2E (Chrome/Edge headless + mock LLM)
│   ├── mock-llm.mjs        # mock OpenAI-compatible/Gemini/Anthropic (PRD 15 bagian, reviewer 2 putaran, kontrak, test scaffold)
│   └── screens/            # screenshot hasil uji
├── package.json
└── README.md
```

### Endpoint server

| Method & path | Fungsi |
|---|---|
| `GET/POST /api/config`, `POST /api/config/test`, `GET/POST /api/models` | Pengaturan & tes LLM |
| `GET /api/options` | Opsi tech stack/pengalaman/budget |
| `GET/POST /api/projects`, `GET/PATCH/DELETE /api/projects/:id` | Proyek (PATCH juga `strictMode`) |
| `POST /api/projects/:id/questions` | Judul + 5–6 pertanyaan |
| `POST /api/projects/:id/prd` | **SSE** generate PRD; body `{strict?: boolean}` (default dari `project.strictMode`) — mode ketat: event `phase`, `delta`, `critic` (dengan `round`/`maxRounds`), `done` (dengan `critic`, `critics`, `revisions`) |
| `POST /api/projects/:id/revise` | **SSE** revisi PRD via instruksi user |
| `POST /api/projects/:id/documents` | Simpan versi manual (`note` opsional) — mereset kontrak & test scaffold |
| `POST /api/projects/:id/features` | Generate fitur (retry otomatis dengan prompt ringkas bila JSON rusak + repair FR yatim) |
| `POST /api/projects/:id/roadmap`, `/tasks` | Generate roadmap / task |
| `GET /api/projects/:id/readiness?stage=prd\|full` | Skor kesiapan + blocker + detail + statistik traceability/kontrak/test |
| `POST /api/projects/:id/contracts` | Generate + validasi statis `openapi.yaml` + `schema.sql` (auto-retry 1× bila error) |
| `POST /api/projects/:id/tests` | Generate test scaffold executable (Playwright + Vitest) |
| `POST /api/projects/:id/approve` | Setujui PRD versi tertentu |
| `GET /api/projects/:id/handoff` | Bundle file (409 bila belum siap; `?force=1` untuk memaksa) |

## 9. Pengujian

```powershell
cd prd-studio
npm test
```

| Suite | Hasil |
|---|---|
| `test/unit.mjs` | **65/65** — parser ekstraksi JSON, normalisasi (requirementIds, acceptanceCriteria, critic, contracts, tests), prompt 15 bagian ≤ 30.000, reviewer putaran 2, kompaksi PRD (`compactMessages`), parser YAML + validator OpenAPI, validator DDL SQL statis (termasuk error tabel ganda/FK yatim), traceability FR → endpoint/tabel/test/task, validator 12 kategori, builder handoff |
| `test/adapters.mjs` | **21/21** — streaming & error handling OpenAI-compatible, Gemini, Anthropic vs mock |
| `test/e2e.mjs` | **67/67** — UI nyata Chrome/Edge headless: pengaturan (preset temperature, tes koneksi OK/gagal, daftar model), buat proyek → pertanyaan → tech stack (mode ketat) → streaming draft → reviewer putaran 1/2 → revisi → reviewer 2/2 → revisi → PRD 15 bagian → audit `prdReview` → panel kesiapan tahap PRD 100/SIAP + detail 11 kategori → edit manual (v2) → revisi AI (v3) → riwayat versi → pratinjau → unduh/salin → fitur (12 kartu, FR badges, Gherkin) → roadmap → task (21) → status → readiness penuh sebelum kontrak (91, blocker kontrak terdeteksi) → reload → ekspor lengkap/JSON → kartu dasbor → handoff awal (4 kotak, 11 file, unduhan terkunci) → approval → kontrak mesin tervalidasi statis 0 error → test scaffold (4 file, 15 file bundle) → readiness 100/SIAP → unduh 15 file + verifikasi isi (traceability lengkap, AGENTS panduan pin versi & lockfile, PROJECT_STRUCTURE, .env.example, readiness-report) → gate TBD (readiness turun, handoff 409, tombol nonaktif, kontrak & test direset, approval kedaluwarsa) → error LLM → hapus proyek → 0 exception JS |

### Hasil uji nyata dengan 9router (`river/deepseek-ai/DeepSeek-V4.1-Flash`, 31 Des 2026)

Ide uji: *"Aplikasi presensi QR untuk sekolah menengah: guru membuka sesi presensi, siswa memindai kode QR, dan rekap kehadiran per kelas otomatis"* — seluruh pipeline lewat server terpisah + `config.json` nyata:

| Tahap | Hasil nyata |
|---|---|
| Pertanyaan | 6 pertanyaan, 6,1 dtk, judul "Presensi QR Sekolah" |
| PRD mode ketat | 2 putaran reviewer (skor 78 → 88, 12 isu), 2 revisi, **total 260,7 dtk**; kandidat: draft 38.013 · revisi-1 37.268 · revisi-2 40.686 karakter; kompaksi 2× tidak berhasil menurunkan ≤ 30.000 |
| Readiness PRD | **96/100 · SIAP · 0 blocker · 2 peringatan** (panjang PRD 40.686; cakupan tabel FR sempat di bawah 90%) |
| Fitur | 6 fitur utama + 6 sub-fitur + 3 fitur sistem (17,9 dtk) |
| Roadmap | 4 fase · 4 tahap (5,9 dtk) |
| Task | 43 task (12,0 dtk) |
| Readiness penuh sebelum kontrak | 89/100 · 3 blocker (kontrak + scaffold belum ada) |
| Kontrak mesin | `openapi.yaml` 22.625 kar · `schema.sql` 4.314 kar · **valid statis 0 error** · 1 percobaan · cakupan 18/18 endpoint & 7/7 tabel (19,9 dtk) |
| Test scaffold | 6 file · 18.164 kar · Playwright + Vitest (19,9 dtk) |
| Readiness penuh | **98/100 · SIAP · 0 blocker · 1 peringatan** (panjang PRD) |
| Handoff | **17 file · 127.726 karakter** (PRD 40,7k + OpenAPI 22,6k + `tasks.json` 19,6k + test 18,2k + dokumen lain) |

**Catatan jujur:** model nyata masih melebihi target ringkas ≤ 30.000 karakter (40.686) sehingga bundle 127,7 rb juga di atas target ±50–100 rb; prompt sudah meminta batas keras dan validator memberi peringatan, tetapi bukan blocker. Validasi SQL tetap **statis** (tidak ada PostgreSQL/psql/Docker di environment uji). Untuk hasil paling ringkas, turunkan target volume di prompt atau pakai model yang lebih patuh instruksi panjang.

### Hasil uji 1 prompt nyata ke coding agent (OpenCode CLI, model yang sama, 31 Des 2026)

Bundle handoff dari uji 9router di atas disalin ke folder kerja terpisah (`test/tmp/oc-build`, git init baseline), lalu dijalankan **1 prompt awal**: *"Bangun aplikasi Presensi QR Sekolah sesuai PRD.md dan AGENTS.md di folder ini sampai selesai dan siap dijalankan."*

| Aspek | Hasil |
|---|---|
| Prompt & intervensi | 1 prompt awal; sesi pertama terpotong batas waktu tool 30 menit saat backend selesai dan frontend belum ada; dilanjutkan 2 prompt "Lanjutkan…" ke sesi OpenCode yang sama (`--session`). Total ±90 menit. Evaluator **tidak mengubah kode aplikasi** — hanya membaca log dan menjalankan verifikasi. |
| Kode yang dihasilkan | 63 file sumber TS/TSX · 7.631 baris · **14 halaman UI** (login, dashboard, `/sesi/baru`, `/sesi/[id]`, `/scan`, `/riwayat`, `/rekap`, `/rekap/classes/[id]`, `/rekap/students/[id]`, `/admin/{akun,kelas,jadwal,impor}`) · 5 komponen · 5 lib klien |
| Backend | 38 route handler · **18/18 path OpenAPI kontrak terimplementasi** + 20 endpoint tambahan (CRUD admin, auth me/refresh/logout/change-password, export job, `/metrics`, dll.) |
| Database | 7/7 tabel kontrak terimplementasi; skema aktual menambah `audit_logs`, `refresh_tokens`, `import_logs`, `export_jobs`, partisi `attendance_records`. Karena environment tidak punya PostgreSQL, agent memakai PostgreSQL embedded (PGlite WASM) untuk dev/test; `DATABASE_URL` tetap mendukung PostgreSQL nyata. |
| Verifikasi nyata | `tsc --noEmit` 0 error · `eslint --max-warnings 0` lolos · `next build` sukses · **unit 10/10 · API 14/14 · E2E Playwright 9/9** (lewat `npm run test:e2e`, 118 dtk termasuk build) |
| Checklist FR | 14/14 FR punya implementasi di kode; 11/14 diuji otomatis eksplisit (FR-001…008, 010, 013, 014); FR-009 (rekap otomatis) & FR-012 (impor Excel) terimplementasi dan berhalaman tetapi belum ada test scaffold eksplisit; FR-011 pasca-MVP belum diuji |
| Angka "langsung jadi" | **±93% FR terimplementasi · ±79% FR tercakup test otomatis · 100% kontrak OpenAPI terimplementasi · 33/33 test scaffold lulus**. Belum "tanpa intervensi": butuh 2 kali lanjut karena batas 30 menit per panggilan tool; scaffold E2E bawaan PRD juga perlu disesuaikan agent sendiri (2 baris `selectOption` label di `auth-and-session.spec.ts`, `scripts/e2e-prepare.mjs`, `vitest.config.ts`/`vitest.api.config.ts`, `playwright.config.ts`). |

**Catatan jujur:** angka di atas adalah satu kali uji dengan satu model (bukan jaminan semua ide); PostgreSQL nyata tidak diverifikasi di sini (hanya embedded/PGlite), dan hasil "1 prompt tanpa revisi" belum tercapai penuh karena kendala timeout tool + perbaikan test E2E oleh agent sendiri di sesi lanjutan.

## 10. Tips & troubleshooting

- **PRD terlalu panjang / lama** → prompt sudah membatasi target 20.000–28.000 karakter dan batas keras ≤ 30.000; `max token output` harus ≥ 32768 agar revisi tidak terpotong. Pastikan model tidak terpotong di tengah output.
- **"Respons AI bukan JSON yang valid"** saat generate fitur → server otomatis mengulang dengan prompt ringkas; bila tetap gagal, coba model lain di 9router.
- **Kontrak gagal validasi statis** → server otomatis mencoba perbaikan 1×; bila masih ada error, detailnya tampil di kotak kontrak dan `readiness-report.md`. Validasi SQL bersifat **statis** (bukan menjalankan PostgreSQL); jalankan sendiri `schema.sql` di PostgreSQL sebelum produksi.
- **Skor kesiapan < 90 / ada blocker** → buka detail panel kesiapan; perbaiki lewat *Buat ulang PRD* (mode ketat) atau *Minta AI revisi*; generate fitur/task agar FR tidak yatim; generate kontrak mesin & test scaffold di langkah Handoff.
- **Endpoint ditolak 409** → berarti gate bekerja: selesaikan blocker hingga skor ≥ 90 dan 0 blocker (termasuk kontrak valid & scaffold test), lalu coba lagi.
- **Proyek lama (format 7 bagian)** → skor kesiapannya rendah (18–40). Klik *Buat ulang PRD* di langkah PRD dengan mode ketat untuk memigrasikannya ke format 15 bagian, lalu generate ulang fitur/roadmap/task/kontrak/test.
- **"Tidak dapat terhubung ke LLM"** → pastikan 9router berjalan dan Base URL benar (`http://localhost:<port>/v1`).
- Aplikasi ini tidak terhubung ke BikinPakeAI dan tidak mengubah kuota/plan di sana.
