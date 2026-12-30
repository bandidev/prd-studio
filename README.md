# PRD Studio — Lokal (Execution-Ready)

Aplikasi web lokal (stand-alone) yang meniru alur pembuatan PRD di BikinPakeAI — **ide → pertanyaan klarifikasi → tech stack → PRD → fitur & spesifikasi → roadmap → task** — lalu meningkatkannya menjadi **PRD Execution-Ready**: 15 bagian kontrak, pipeline **draft → reviewer → revisi → validator**, **skor kesiapan**, **approval**, dan **handoff bundle** siap kirim ke AI coding agent. **LLM-nya milikmu sendiri** (9router / OpenAI-compatible / Gemini / Anthropic); tidak ada koneksi ke server BikinPakeAI.

- Tanpa dependensi npm eksternal — cukup **Node.js 20+**.
- UI tema gelap senada BikinPakeAI (`#0a1128`, aksen `#ff5c20`).
- Streaming token demi token untuk PRD dan revisi; mode ketat menampilkan 3 fase (draft → reviewer → revisi).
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

**Temperature:** tersedia preset **Presisi (0.2)**, **Seimbang (0.7)**, **Kreatif (1.0)**; untuk PRD Execution-Ready disarankan **0.2–0.3** (presisi). **Max token output**: default 8192, maksimum 262144 — untuk PRD panjang (18–35 ribu karakter) gunakan **≥ 32768** (mis. 128000 untuk `river/deepseek-ai/DeepSeek-V4.1-Flash`).

## 3. Alur pemakaian

1. **Dasbor** → tulis ide → **Mulai buat PRD**.
2. **Pertanyaan** → 5–6 pertanyaan klarifikasi (`text` / `single_choice` / `multi_choice`) dengan saran jawaban terisi → edit bila perlu → **Lanjut ke tech stack**.
3. **Tech Stack** → Backend/Database/Frontend/Deployment (opsi persis situs, default *Biarkan AI pilih*), pengalaman, budget, catatan; **Mode ketat Execution-Ready** (aktif secara default) → **Simpan & buat PRD**.
4. **PRD** (mode ketat, 3 fase streaming):
   - **Draft** PRD 15 bagian (lihat bagian 4 di bawah).
   - **Reviewer** menilai draft dengan rubrik kesiapan → JSON `{score, verdict, issues[]}` (ditampilkan di layar).
   - **Revisi otomatis** memperbaiki semua catatan reviewer + validator; versi final dipilih yang tetap siap (jika revisi gagal/tidak siap, draft yang dipakai).
   - Editor Markdown + **Pratinjau**; **Simpan versi** (setiap simpan = versi baru dengan catatan: *Generate PRD (mode ketat)*, *Edit manual*, *Revisi: …*); dropdown versi; **Minta AI revisi**; **Buat ulang PRD**; **Unduh .md / Salin / Ekspor lengkap / Ekspor JSON**.
   - **Panel Kesiapan PRD**: skor 0–100, blocker, peringatan, dan detail 11 kategori pemeriksaan (bisa dibuka-tutup).
5. **Fitur** → **Generate fitur & spesifikasi**: 3 fitur sistem (Prototipe, Implementasi, Testing) + 4–6 fitur produk per fase + sub-fitur; tiap fitur punya `requirementIds` (FR-xxx), `spec` (`### Tujuan`, `### Perilaku & Aturan`, `### Edge Cases`, `### Selesai bila`), dan **Acceptance Criteria Gherkin** (Given/When/Then). Bila JSON model tidak valid, otomatis diulang dengan prompt ringkas; bila ada FR yatim, otomatis diperbaiki sekali.
6. **Roadmap** → 3–5 fase (goal, fitur, deliverables, exit criteria) + 2–4 tahapan.
7. **Task** → 6 task standar situs + 20–45 task per fitur (layer & prioritas); klik status `todo → doing → done`.
8. **Handoff** → lihat kesiapan penuh (termasuk fitur & task), setujui PRD, generate kontrak mesin, lalu unduh bundle.

## 4. Mode Execution-Ready — 15 bagian PRD

`# PRD — Project Requirements Document`

| # | Bagian | Isi wajib |
|---|---|---|
| 1 | Overview | Masalah, tujuan, target pengguna, nilai jual, tabel KPI |
| 2 | Requirements | **FR-001…** (10–18), **NFR-001…** (6–8, terukur), **BR-001…** (4–6, formula + contoh hitungan), Ruang Lingkup MVP, Batasan Teknis & Operasional |
| 3 | Core Features | Per `### Fase n — …`: fitur ber-ID FR, `[prioritas]`, **Acceptance Criteria Gherkin (Given/When/Then)**, Edge Cases; semua FR wajib muncul |
| 4 | User Flow | Alur per peran, langkah bernomor, kondisi gagal |
| 5 | Architecture | Modul backend, **Integrasi Pihak Ketiga**, **Error Taxonomy**, **Konvensi Penamaan**, diagram `mermaid sequenceDiagram` |
| 6 | Database Schema | Tabel + kolom bertipe + constraint, `mermaid erDiagram`, blok `sql` DDL lengkap (6–8 tabel, PK/FK/UNIQUE/CHECK/INDEX) |
| 7 | Tech Stack | Frontend, Backend, Database, Deployment, library |
| 8 | API Contract | Error envelope JSON, pagination/filter/sort, tabel **10–15 endpoint** `METHOD /api/...` + auth + status code, 2 contoh JSON, daftar status code |
| 9 | RBAC & State Machine | Tabel matriks peran × aksi, transisi status `→` + pemicu/efek, aturan kepemilikan (anti-IDOR) |
| 10 | Non-Functional & Operasional | Tabel target (p95/p99, uptime, kapasitas, RPO/RTO), Observability (logging/metrics/health check `/api/health`), Backup & Recovery, tabel Environment Variable, CI/CD & rollback |
| 11 | Security & Compliance | OWASP ASVS, sesi (HttpOnly/SameSite/CSRF/JWT), password, rate limit & lockout berangka, PII + retensi, audit log, UU PDP |
| 12 | UI/UX Spec | Tabel route/layar (5–8), state loading/empty/error/success + copy, WCAG 2.2 AA & responsif |
| 13 | Testing & Definition of Done | Strategi unit/integration/E2E, tabel `TC-001…` (12–16), DoD, **Demo Script** bernomor |
| 14 | Data Awal & Analytics | Seed data & akun demo, tabel analytics events (5–6) |
| 15 | Out of Scope, Asumsi, Glossary & Open Questions | Di luar cakupan, asumsi, glossary (6–8), **Open Questions: "Tidak ada — semua pertanyaan sudah diputuskan."** |

## 5. Validator & skor kesiapan (deterministik, tanpa LLM)

`lib/validate.mjs` menghitung skor **0–100** dari **11 kategori** (55 pemeriksaan):

| Kategori | Bobot | Contoh pemeriksaan |
|---|---|---|
| Struktur PRD (15 bagian) | 10 | semua heading 1–15, panjang ≥ 15.000, blok gherkin/sql/json/mermaid |
| Requirement & Aturan Bisnis | 12 | FR ≥ 10, NFR ≥ 6, BR ≥ 4, MVP menyebut FR, contoh perhitungan |
| Fitur & Acceptance Criteria | 14 | ≥ 4 fitur utama, spec ≥ 250, **semua fitur utama punya Gherkin**, ≥ 2 sub-fitur, **0 FR yatim** |
| Kontrak API | 12 | ≥ 10 endpoint `METHOD /api/...`, error envelope, ≥ 6 status code, auth + 401, pagination, ≥ 2 blok JSON |
| Data Model & DDL | 10 | ≥ 6 `CREATE TABLE`, PK + FK, UNIQUE/CHECK/INDEX, erDiagram, blok `sql`, tipe kolom |
| RBAC & State Machine | 8 | tabel peran, ≥ 4 transisi `→`, anti-IDOR |
| NFR Terukur & Operasional | 10 | p95/uptime/RPO/RTO, observability, backup, env var, CI/CD + rollback, `/api/health` |
| Keamanan & Kepatuhan | 6 | OWASP/ASVS, rate limit berangka, HttpOnly/SameSite/CSRF, PII + audit |
| UI/UX & Aksesibilitas | 6 | ≥ 5 route, state loading/empty/error/success, WCAG |
| Testing & DoD | 6 | unit/integration/E2E, ≥ 12 TC, DoD, demo script |
| Traceability & Konsistensi | 6 | tidak ada TBD/TODO, open questions selesai, kata kabur ≤ 8, task ≥ 12, semua fitur utama punya task |

**Gate:** `ready = skor ≥ 90 && blockers.length === 0`. Blocker antara lain: heading 15 bagian hilang, FR yatim, fitur utama tanpa Acceptance Criteria, endpoint < 8, tabel < 4, TBD/TODO, open questions belum diputuskan, fitur utama tanpa task. Panel kesiapan di langkah 4 memakai tahap `prd` (sebelum fitur ada) lalu `full` setelah fitur/task dibuat.

## 6. Handoff bundle (langkah 8)

- **Persetujuan PRD**: tombol *Setujui PRD vN* (tersimpan `approval {version, approvedAt}`); jika PRD berubah, approval ditandai kedaluwarsa dan perlu disetujui ulang.
- **Kontrak mesin (OpenAPI + SQL)**: tombol *Generate kontrak mesin* → AI mengubah PRD bagian 6, 8, 9 menjadi `openapi.yaml` (OpenAPI 3.1) + `schema.sql` (DDL PostgreSQL); disimpan di proyek, otomatis direset bila PRD berubah.
- **Bundle file (9 artefak)** — hanya bisa diunduh bila `ready` (skor ≥ 90, 0 blocker); endpoint `GET /api/projects/:id/handoff` mengembalikan **409** bila belum siap:

| File | Isi |
|---|---|
| `PRD.md` | PRD final 15 bagian |
| `openapi.yaml` | Kontrak API OpenAPI 3.1 (dari AI) |
| `schema.sql` | DDL PostgreSQL (dari AI) |
| `acceptance-tests.md` | Semua Acceptance Criteria Gherkin per fitur (deterministik) |
| `traceability.md` | Matriks FR → fitur → jumlah task → ada/tidak AC (deterministik) |
| `tasks.json` | Daftar task (id, title, description, layer, priority, status, feature) |
| `AGENTS.md` | Instruksi untuk AI coding agent: sumber kebenaran, tech stack, aturan wajib, urutan pengerjaan, daftar FR → fitur, DoD |
| `definition-of-done.md` | Checklist DoD per task/fitur |
| `readiness-report.md` | Laporan skor + blocker + peringatan + detail 55 pemeriksaan |

## 7. Data & privasi

- `data/<uuid>.json` — proyek (ide, jawaban, semua versi PRD + catatan, fitur, roadmap, task, chat/reviewer, kontrak, approval).
- `config.json` — provider, base URL, model, temperature, max tokens, API key. Keduanya di folder `prd-studio` dan sudah masuk `.gitignore`.
- Server hanya mendengarkan di `127.0.0.1`; tidak ada telemetri; tidak ada koneksi ke BikinPakeAI. API key hanya dikirim ke Base URL yang kamu isi.

## 8. Struktur folder

```
prd-studio/
├── server.mjs              # HTTP server 127.0.0.1 + API + SSE streaming (mode ketat 3 fase)
├── lib/
│   ├── llm.mjs             # adapter OpenAI-compatible, Gemini, Anthropic
│   ├── prompts.mjs         # prompt 15 bagian, reviewer, revisi-issues, fitur, kontrak, roadmap, task
│   ├── parse.mjs           # ekstraksi JSON (termasuk trailing comma) + normalisasi + critic/contracts
│   ├── validate.mjs        # validator kesiapan 11 kategori / 55 pemeriksaan + traceability
│   ├── handoff.mjs         # builder 9 file bundle handoff
│   ├── store.mjs           # config.json & data/<id>.json
│   └── options.mjs         # opsi tech stack/pengalaman/budget (sama dengan situs)
├── public/                 # index.html, styles.css, app.js (SPA 8 langkah)
├── test/
│   ├── unit.mjs            # 49 pemeriksaan
│   ├── adapters.mjs        # 21 pemeriksaan
│   ├── e2e.mjs             # 62 pemeriksaan E2E (Chrome/Edge headless + mock LLM)
│   ├── mock-llm.mjs        # mock OpenAI-compatible/Gemini/Anthropic (PRD 15 bagian, reviewer, kontrak)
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
| `POST /api/projects/:id/prd` | **SSE** generate PRD; body `{strict?: boolean}` (default dari `project.strictMode`) — mode ketat: event `phase`, `delta`, `critic`, `done` |
| `POST /api/projects/:id/revise` | **SSE** revisi PRD via instruksi user |
| `POST /api/projects/:id/documents` | Simpan versi manual (`note` opsional) |
| `POST /api/projects/:id/features` | Generate fitur (retry otomatis dengan prompt ringkas bila JSON rusak + repair FR yatim) |
| `POST /api/projects/:id/roadmap`, `/tasks` | Generate roadmap / task |
| `GET /api/projects/:id/readiness?stage=prd\|full` | Skor kesiapan + blocker + detail |
| `POST /api/projects/:id/contracts` | Generate `openapi.yaml` + `schema.sql` |
| `POST /api/projects/:id/approve` | Setujui PRD versi tertentu |
| `GET /api/projects/:id/handoff` | Bundle 9 file (409 bila belum siap; `?force=1` untuk memaksa) |

## 9. Pengujian

```powershell
cd prd-studio
npm test
```

| Suite | Hasil |
|---|---|
| `test/unit.mjs` | **49/49** — parser, normalisasi (termasuk requirementIds, acceptanceCriteria, critic, contracts), prompt 15 bagian, validator (proyek kosong/PRD palsu/traceability) |
| `test/adapters.mjs` | **21/21** — streaming & error handling OpenAI-compatible, Gemini, Anthropic vs mock |
| `test/e2e.mjs` | **62/62** — UI nyata Chrome/Edge headless: pengaturan (preset temperature, tes koneksi OK/gagal, daftar model), buat proyek → pertanyaan → tech stack (mode ketat) → streaming 3 fase → PRD 15 bagian → panel kesiapan 100/SIAP + detail 11 kategori → edit manual (v2) → revisi AI (v3) → riwayat versi → pratinjau → unduh/salin → fitur (12 kartu, FR badges, Gherkin) → roadmap → task (21) → status → reload → ekspor lengkap/JSON → kartu dasbor → handoff (approval, kontrak mesin, 9 file unduhan, isi tiap file) → gate TBD (readiness turun, handoff 409, tombol nonaktif, kontrak direset, approval kedaluwarsa) → error LLM → hapus proyek → 0 exception JS |

**Uji nyata dengan 9router** (`river/deepseek-ai/DeepSeek-V4.1-Flash`, temperature 0.3, max token 128000, ide "Aplikasi presensi QR untuk sekolah menengah"): pertanyaan 6 (9,7 dtk) → PRD mode ketat 3 fase **skor 100/SIAP** (18 FR, 8 NFR, 6 BR, 19 endpoint, 8 tabel, 20 test case, 8 route; ±47 ribu karakter) → fitur 20 (5 utama + 12 sub + 3 sistem, semua FR tercakup) → roadmap 4 fase/4 tahap → task 50 → **readiness penuh 100/100, 0 blocker** → kontrak mesin `openapi.yaml` ±30 ribu karakter + `schema.sql` ±4,8 ribu karakter (8 tabel) → handoff 9 file lengkap. Total waktu ±7 menit tergantung kecepatan model di 9router.

## 10. Tips & troubleshooting

- **PRD terlalu panjang / lama** → turunkan target bagian di prompt atau pakai model yang lebih cepat; `max token output` harus ≥ 32768 agar revisi tidak terpotong. PRD di atas ±45 ribu karakter tetap valid tetapi lebih lambat saat generate fitur/task.
- **"Respons AI bukan JSON yang valid"** saat generate fitur → server otomatis mengulang dengan prompt ringkas; bila tetap gagal, coba model lain di 9router.
- **Skor kesiapan < 90 / ada blocker** → buka detail panel kesiapan; perbaiki lewat *Buat ulang PRD* (mode ketat) atau *Minta AI revisi*; generate fitur/task agar FR tidak yatim.
- **Handoff 409** → berarti gate bekerja: selesaikan blocker hingga skor ≥ 90 dan 0 blocker, lalu coba lagi.
- **Proyek lama (format 7 bagian)** → skor kesiapannya rendah (18–40). Klik *Buat ulang PRD* di langkah PRD dengan mode ketat untuk memigrasikannya ke format 15 bagian, lalu generate ulang fitur/roadmap/task.
- **"Tidak dapat terhubung ke LLM"** → pastikan 9router berjalan dan Base URL benar (`http://localhost:<port>/v1`).
- Aplikasi ini tidak terhubung ke BikinPakeAI dan tidak mengubah kuota/plan di sana.
