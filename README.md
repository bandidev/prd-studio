# PRD Studio — Lokal

Aplikasi web lokal (stand-alone) yang meniru alur pembuatan PRD di BikinPakeAI — **ide → pertanyaan klarifikasi → tech stack → PRD 7 bagian → fitur & spesifikasi → roadmap → task** — tetapi **LLM-nya milikmu sendiri** (lewat **9router** / OpenAI-compatible / Gemini / Anthropic). Tidak ada koneksi ke server BikinPakeAI; semua proyek dan API key tersimpan di komputermu.

- Tanpa dependensi npm eksternal — cukup **Node.js 20+**.
- UI tema gelap senada BikinPakeAI (`#0a1128`, aksen `#ff5c20`).
- Streaming token demi token untuk PRD dan revisi.
- Data proyek = file JSON di `data/`; pengaturan = `config.json`.

---

## 1. Menjalankan

```powershell
cd prd-studio
npm start          # atau: node server.mjs
```

Buka **http://127.0.0.1:4310** di browser (Chrome/Edge/Brave/Firefox modern).

Variabel lingkungan opsional:

| Env | Default | Fungsi |
|---|---|---|
| `PORT` | `4310` | Port server (selalu bind ke `127.0.0.1`) |
| `PRD_STUDIO_DATA_DIR` | `./data` | Lokasi file proyek JSON |
| `PRD_STUDIO_CONFIG_PATH` | `./config.json` | Lokasi konfigurasi LLM |

## 2. Mengatur LLM (9router)

1. Buka menu **Pengaturan LLM**.
2. **Provider**: pilih `OpenAI-compatible (9router, OpenAI, OpenRouter, DeepSeek, Ollama, dll.)`.
3. **Base URL**: alamat 9router-mu, biasanya berakhiran `/v1` — contoh `http://localhost:20128/v1` (sesuaikan port 9router yang kamu pakai). Kosongkan untuk default provider.
4. **API Key**: API key 9router-mu (disimpan di `config.json` lokal; tidak ditampilkan ulang di form).
5. Klik **Ambil daftar model** → daftar model dari 9router muncul di kolom **Model** (bisa diketik/dipilih dari datalist). Atau isi nama model manual.
6. **Tes koneksi** → harus muncul "Koneksi berhasil. Balasan model: OK".
7. **Simpan pengaturan** → chip di kanan atas berubah menjadi nama model.

Provider lain yang didukung: **Google Gemini** (`https://generativelanguage.googleapis.com/v1beta`) dan **Anthropic** (`https://api.anthropic.com/v1`).

> Server lokal yang memanggil LLM, jadi tidak ada masalah CORS dan API key tidak pernah lewat pihak lain. Untuk Ollama/LM Studio lokal, API key boleh kosong.

## 3. Alur pemakaian (sama seperti situs)

1. **Dasbor** → tulis ide (Bahasa Indonesia/English) → **Mulai buat PRD**.
2. **Pertanyaan** → AI membuat 5–6 pertanyaan klarifikasi (`text` / `single_choice` / `multi_choice`) **dengan saran jawaban sudah terisi**; edit bila perlu → **Lanjut ke tech stack**.
3. **Tech Stack** → pilih Backend/Database/Frontend/Deployment (opsi persis situs, default *Biarkan AI pilih*), pengalaman, budget, catatan tambahan → **Simpan & buat PRD**.
4. **PRD** → AI menulis PRD streaming dengan format 7 bagian:
   `# PRD — Project Requirements Document` → `1. Overview` → `2. Requirements` → `3. Core Features` → `4. User Flow` → `5. Architecture` → `6. Database Schema` → `7. Tech Stack`.
   - Editor Markdown + tab **Pratinjau** (heading, list bertingkat, tabel, blok kode/mermaid, kutipan, tautan).
   - **Simpan versi** → setiap simpan membuat versi baru; dropdown versi untuk membuka versi lama; "Kembali ke versi terbaru".
   - **Minta AI revisi** → tulis instruksi (mis. "Tambahkan integrasi QRIS"), AI menulis ulang PRD lengkap → tersimpan sebagai versi baru + riwayat revisi.
   - **Buat ulang PRD** → generate ulang dari input terbaru (versi lama tetap ada).
   - **Unduh .md / Salin / Ekspor lengkap / Ekspor JSON**.
5. **Fitur** → **Generate fitur & spesifikasi**:
   - 3 fitur sistem standar: **Prototipe**, **Implementasi**, **Testing** (spesifikasi sama dengan situs).
   - 4–8 fitur produk per **Fase 1–5**, masing-masing boleh punya **sub-fitur**; tiap fitur punya `summary` dan `spec` bergaya `### Tujuan` / `### Selesai bila`.
   - Klik **Lihat spesifikasi** untuk membuka detail; **Generate ulang** mengganti fitur & mengosongkan task.
6. **Roadmap** → **Generate roadmap** → 3–5 **Fase** (goal, fitur, deliverables, exit criteria) + 2–4 **Tahapan** besar (MVP, penyempurnaan, rilis).
7. **Task** → **Generate task** → 6 task standar situs (Siapkan proyek & template, Bikin prototipe halaman & upload ke canvas Desain, Testing, Frontend dari prototipe, Bangun backend, Integrasi frontend & backend) + 20–45 task per fitur (layer `frontend/backend/database/devops/testing`, prioritas `high/medium/low`). Klik kotak status untuk `todo → doing → done`; status tersimpan.

Ekspor **lengkap (.md)** berisi: Ide, Tech Stack, PRD, Fitur & Spesifikasi, Roadmap, Task (dengan `- [x]` untuk task selesai). **JSON** berisi seluruh data proyek.

## 4. Seberapa "sama persis" dengan situs?

Yang **disamakan** (dari observasi 23 PRD publik, respons `/api/plan/questions`, dan struktur fitur/task publik):

- Urutan langkah dan istilahnya; tech stack & opsinya (21 frontend, 21 backend, 18 database, 18 deployment).
- Judul & 7 heading PRD, gaya sub-bagian (Overview → tujuan bullet, Requirements Fungsional/Non-Fungsional/MVP/Batasan, Core Features per `### Fase n — …` dengan tag prioritas, User Flow bernomor, Architecture + mermaid, Database Schema nested bullet/tabel, Tech Stack).
- Skema pertanyaan: `id`, `question`, `type`, `options`, `required`, `suggested`, `basis` (`chat`/`guess`).
- Fitur sistem **Prototipe / Implementasi / Testing** dengan teks spesifikasi yang sama, fitur produk per fase + sub-fitur, format spec `### Tujuan` / `### Selesai bila`.
- 6 task standar + task per fitur dengan layer & prioritas.

Yang **tidak bisa dijamin identik kata-per-kata**: system prompt internal server BikinPakeAI tidak terlihat, jadi prompt di `lib/prompts.mjs` direkonstruksi dari pola input/output di atas. Hasil akhir sangat bergantung pada model yang kamu pilih di 9router:

- Gunakan model kelas kuat (GPT-5/4.1-class, Claude Sonnet/Opus, Gemini Pro/Flash terbaru, DeepSeek V3/R1) untuk hasil paling mirip dan panjang (8–16 ribu karakter).
- `Temperature 0.7`, `Max token output ≥ 8192` (default). Batas maksimum di Pengaturan LLM: **Temperature 2** dan **Max token output 262144** — sesuaikan dengan batas model di 9router (mis. `river/deepseek-ai/DeepSeek-V4.1-Flash`: max output 128000).
- Jika model mengembalikan JSON tidak valid untuk pertanyaan/fitur/roadmap/task, aplikasi menampilkan pesan error dan bisa diulang (coba model lain atau generate ulang).

## 5. Data & privasi

- `data/<uuid>.json` — satu file per proyek (ide, jawaban, semua versi PRD, fitur, roadmap, task, chat revisi).
- `config.json` — provider, base URL, model, temperature, max tokens, API key. Keduanya ada di folder `prd-studio` dan sudah masuk `.gitignore`.
- Server hanya mendengarkan di `127.0.0.1`. Tidak ada telemetri, tidak ada koneksi ke BikinPakeAI.
- API key hanya dikirim ke Base URL yang kamu isi (header `Authorization: Bearer …` / `x-api-key` / query `key` untuk Gemini).
- Hapus proyek dari dasbor (ikon tempat sampah → konfirmasi) atau hapus file JSON-nya langsung.

## 6. Struktur folder

```
prd-studio/
├── server.mjs              # HTTP server 127.0.0.1 + API + SSE streaming
├── lib/
│   ├── llm.mjs             # adapter OpenAI-compatible, Gemini, Anthropic (streaming, listModels, test)
│   ├── prompts.mjs         # prompt rekonstruksi situs + fitur/task sistem standar
│   ├── parse.mjs           # ekstraksi JSON & normalisasi pertanyaan/fitur/roadmap/task
│   ├── store.mjs           # penyimpanan config.json & data/<id>.json
│   └── options.mjs         # opsi tech stack/pengalaman/budget (sama dengan situs)
├── public/
│   ├── index.html
│   ├── styles.css
│   └── app.js              # SPA: dasbor, wizard 7 langkah, editor, ekspor
├── test/
│   ├── unit.mjs            # 33 pemeriksaan parser/normalizer/prompt
│   ├── adapters.mjs        # 21 pemeriksaan adapter LLM vs mock (OpenAI-compatible, Gemini, Anthropic)
│   ├── e2e.mjs             # 42 pemeriksaan E2E UI nyata (Chrome/Edge headless + mock LLM)
│   ├── mock-llm.mjs        # mock server OpenAI-compatible/Gemini/Anthropic
│   └── screens/            # screenshot hasil uji
├── package.json
└── README.md
```

### Endpoint server

| Method & path | Fungsi |
|---|---|
| `GET/POST /api/config` | Baca/simpan pengaturan LLM (API key tidak dikembalikan) |
| `POST /api/config/test` | Tes koneksi (memakai nilai form atau tersimpan) |
| `GET/POST /api/models` | Ambil daftar model dari provider |
| `GET /api/options` | Opsi tech stack/pengalaman/budget |
| `GET/POST /api/projects` | Daftar / buat proyek |
| `GET/PATCH/DELETE /api/projects/:id` | Baca / ubah / hapus proyek |
| `POST /api/projects/:id/questions` | Judul (bila kosong) + 5–6 pertanyaan |
| `POST /api/projects/:id/prd` | **SSE** generate PRD → simpan versi baru |
| `POST /api/projects/:id/revise` | **SSE** revisi PRD via instruksi → simpan versi baru |
| `POST /api/projects/:id/documents` | Simpan versi PRD manual |
| `POST /api/projects/:id/features` | Generate fitur + sub-fitur + spesifikasi |
| `POST /api/projects/:id/roadmap` | Generate roadmap |
| `POST /api/projects/:id/tasks` | Generate task |

## 7. Pengujian

```powershell
cd prd-studio
npm test
```

Menjalankan berurutan (tanpa memanggil LLM sungguhan — memakai `test/mock-llm.mjs`):

| Suite | Hasil |
|---|---|
| `test/unit.mjs` | **33/33** — `extractJson`, normalisasi pertanyaan/fitur/roadmap/task, isi prompt & opsi |
| `test/adapters.mjs` | **21/21** — streaming & error handling OpenAI-compatible, Gemini, Anthropic terhadap mock |
| `test/e2e.mjs` | **42/42** — UI nyata di Chrome/Edge headless via CDP: dasbor, pengaturan (tes koneksi OK/gagal, daftar model, simpan), buat proyek → pertanyaan → edit jawaban → tech stack → streaming PRD → edit manual (v2) → revisi AI (v3) → riwayat versi → pratinjau Markdown → unduh .md → salin → generate fitur → roadmap → task → ubah status → reload (persisten) → ekspor lengkap & JSON → error LLM → hapus proyek → cek exception JS |

`test/e2e.mjs` mencari Chrome/Edge otomatis (atau set `CHROME_PATH`). Port uji: app `4311`, mock `4398`, CDP `9336` (bisa diubah lewat `E2E_APP_PORT`, `E2E_MOCK_PORT`, `E2E_CDP_PORT`).

## 8. Tips & troubleshooting

- **"Tidak dapat terhubung ke LLM"** → pastikan 9router berjalan dan Base URL benar (biasanya `http://localhost:<port>/v1`).
- **HTTP 401** → API key salah/kosong. **HTTP 404 model** → nama model tidak ada di 9router; klik *Ambil daftar model*.
- **"Respons AI bukan JSON yang valid"** → model kurang patuh format; ganti model atau ulangi generate. Prompt sudah meminta "Balas HANYA JSON valid".
- **PRD terpotong** → naikkan *Max token output* (mis. 16384) atau pilih model dengan context/output besar.
- **Generate lama** → PRD 8–16 ribu karakter bisa 30–120 detik tergantung model; tombol **Hentikan** membatalkan tanpa menyimpan.
- **Ingin pindah PRD ke akun BikinPakeAI** (opsional, di luar aplikasi ini): ekspor `.md`, lalu simpan lewat fitur *Tulis PRD* di ekstensi PRD Collector pada plan yang sudah punya PRD, atau salin-tempel ke editor PRD di situs.
- Aplikasi ini **tidak** mengubah kuota/plan BikinPakeAI dan tidak terhubung ke sana.
