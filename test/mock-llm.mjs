// Mock server LLM (OpenAI-compatible + Gemini + Anthropic) untuk pengujian E2E PRD Studio.
// Meniru output model untuk alur Execution-Ready: 15 bagian, fitur ber-ID + Gherkin, reviewer, kontrak mesin.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.MOCK_PORT || 4399);
const DELAY = Number(process.env.MOCK_DELAY || 5);

const MOCK_QUESTIONS = [
  { id: 'real-user', question: 'Ceritakan seseorang yang butuh aplikasi ini. Sekarang mereka ngapain buat mencatat penjualan warungnya?', type: 'text', options: [], required: true, suggested: 'Pemilik warung kelontong yang mencatat penjualan dan utang pelanggan di buku tulis, lalu menjumlahkan ulang setiap malam.', basis: 'chat' },
  { id: 'first-win', question: 'Waktu pertama kali buka aplikasi, satu hal apa yang paling penting harus berhasil mereka lakukan sebelum menutup aplikasi?', type: 'single_choice', options: ['Mencatat satu transaksi penjualan', 'Menambah produk & stok', 'Melihat laporan hari ini', 'Mencatat utang pelanggan', 'Melihat daftar stok menipis'], required: true, suggested: 'Mencatat satu transaksi penjualan', basis: 'chat' },
  { id: 'must-have-features', question: 'Dari fitur-fitur ini, mana saja yang wajib ada di versi pertama? (pilih 3)', type: 'multi_choice', options: ['Kasir cepat dengan pencarian produk', 'Manajemen stok otomatis', 'Catatan utang pelanggan', 'Laporan harian & bulanan', 'Ekspor laporan ke Excel/CSV', 'Multi-pengguna & peran'], required: true, suggested: ['Kasir cepat dengan pencarian produk', 'Manajemen stok otomatis', 'Catatan utang pelanggan'], basis: 'chat' },
  { id: 'better-than-now', question: 'Apa hal utama yang bikin aplikasi ini lebih enak daripada cara mereka sekarang (buku tulis)?', type: 'single_choice', options: ['Transaksi lebih cepat', 'Stok berkurang otomatis', 'Laporan langsung jadi', 'Tidak ada hitungan salah', 'Utang pelanggan mudah dilacak'], required: true, suggested: 'Stok berkurang otomatis', basis: 'guess' },
  { id: 'come-back-reason', question: 'Apa yang bikin pemilik warung balik lagi pakai aplikasi ini setiap hari?', type: 'single_choice', options: ['Laporan harian otomatis', 'Stok selalu akurat', 'Daftar utang pelanggan', 'Riwayat transaksi', 'Bisa dipakai beberapa kasir'], required: true, suggested: 'Laporan harian otomatis', basis: 'guess' },
];

/* ---------------- PRD Execution-Ready (mock, dibangun terstruktur) ---------------- */

const FR = [
  ['FR-001', 'Pemilik dan kasir dapat mendaftar dan masuk memakai email dan kata sandi; sesi berlaku 7 hari dan disimpan pada cookie HttpOnly.'],
  ['FR-002', 'Pemilik dapat menambah, mengubah, menonaktifkan, dan mencari produk dengan atribut nama, harga jual, stok, dan ambang batas stok menipis.'],
  ['FR-003', 'Sistem menandai produk dengan stok di bawah ambang batas pada daftar produk dan menyediakan filter "stok menipis".'],
  ['FR-004', 'Kasir dapat mencari produk berdasarkan nama atau kode dan menambahkannya ke keranjang transaksi.'],
  ['FR-005', 'Kasir dapat mengubah jumlah item, menghapus item, dan melihat total belanja yang dihitung otomatis pada keranjang.'],
  ['FR-006', 'Kasir dapat memilih pembayaran tunai, memasukkan nominal uang, dan sistem menghitung kembalian; nominal kurang ditolak dengan pesan jelas.'],
  ['FR-007', 'Sistem mengurangi stok produk secara atomik setelah transaksi tersimpan dan menolak transaksi bila stok tidak mencukupi.'],
  ['FR-008', 'Pemilik dapat mencatat utang pelanggan, mencatat pelunasan sebagian atau penuh, dan melihat sisa utang beserta tanggal jatuh tempo.'],
  ['FR-009', 'Pemilik dapat melihat laporan penjualan harian dan bulanan berdasarkan rentang tanggal, termasuk total omzet dan jumlah transaksi.'],
  ['FR-010', 'Pemilik dapat mengelola akun pengguna dengan peran pemilik atau kasir; kasir hanya dapat mengakses halaman kasir dan riwayat transaksi.'],
];

const NFR = [
  ['NFR-001', 'Waktu respons p95 endpoint kasir (GET /api/products dan POST /api/transactions) ≤ 300 ms pada 50 pengguna bersamaan.'],
  ['NFR-002', 'Aplikasi tersedia dengan uptime ≥ 99,5% per bulan dan health check /api/health merespons ≤ 100 ms.'],
  ['NFR-003', 'Kapasitas awal 50.000 produk, 1.000.000 transaksi, dan 500.000 baris item transaksi tanpa penurunan performa berarti.'],
  ['NFR-004', 'Data transaksi dan stok konsisten secara atomik; dua transaksi bersamaan pada produk yang sama tidak boleh membuat stok negatif.'],
  ['NFR-005', 'Semua halaman responsif pada lebar 360 px sampai 1440 px dan memenuhi WCAG 2.2 AA (kontras ≥ 4,5:1, navigasi keyboard, label ARIA).'],
  ['NFR-006', 'Waktu menggunakan zona Asia/Jakarta; format uang Rupiah (Rp 15.000) dan tanggal dd/MM/yyyy.'],
];

const BR = [
  ['BR-001', 'Total transaksi = Σ (harga_jual × jumlah) untuk seluruh item; pembulatan ke rupiah terdekat (0 desimal). Contoh: 3 × Rp 2.500 + 2 × Rp 1.000 = Rp 9.500.'],
  ['BR-002', 'Kembalian = nominal_bayar − total; transaksi ditolak bila nominal_bayar < total. Contoh: total Rp 9.500, bayar Rp 20.000, kembalian Rp 10.500.'],
  ['BR-003', 'Stok berkurang sebesar jumlah item dalam satu transaksi database; transaksi di-rollback bila stok < jumlah. Contoh: stok 5, jual 3 → sisa 2; jual 6 ditolak.'],
  ['BR-004', 'Sisa utang = jumlah_utang − Σ pelunasan; pelunasan melebihi sisa utang ditolak. Contoh: utang Rp 50.000, bayar Rp 20.000 → sisa Rp 30.000.'],
];

function buildMockEnterprisePrd() {
  const L = [];
  L.push('# PRD — Project Requirements Document', '');
  L.push('## 1. Overview', '');
  L.push('Aplikasi Kasir Warung adalah aplikasi web mobile-first untuk warung kelontong yang membantu pemilik mencatat penjualan, mengelola stok, mencatat utang pelanggan, dan melihat laporan harian dalam satu tempat. Saat ini pencatatan dilakukan di buku tulis sehingga rawan selisih hitungan, stok tidak diketahui secara real-time, dan utang pelanggan sulit dilacak.', '');
  L.push('### Masalah yang Diselesaikan', '', '- Pencatatan manual di buku tulis memakan waktu 15–20 menit per malam untuk rekonsiliasi.', '- Stok tidak akurat sehingga barang habis tanpa peringatan.', '- Utang pelanggan sering terlupa dan tidak ada catatan pelunasan.', '');
  L.push('### Tujuan Utama Aplikasi', '', '- Mencatat satu transaksi penjualan dalam ≤ 15 detik.', '- Menjaga akurasi stok dengan pengurangan atomik setiap transaksi.', '- Menyediakan daftar utang pelanggan yang dapat dilacak dan dilunasi.', '- Menyajikan laporan harian dan bulanan yang akurat.', '');
  L.push('### Target Pengguna', '', '- Pemilik warung kelontong yang mengelola produk, stok, utang, dan laporan.', '- Kasir yang melayani transaksi penjualan harian.', '');
  L.push('### Nilai Jual Utama', '', '- Alur kasir cepat dengan total dan kembalian otomatis.', '- Stok berkurang otomatis dan tidak pernah negatif.', '- Laporan penjualan langsung jadi tanpa rekap manual.', '');
  L.push('### Metrik Sukses (KPI)', '', '| Metrik | Target | Cara Ukur |', '| --- | --- | --- |', '| Waktu transaksi | ≤ 15 detik per transaksi | Analitik durasi checkout |', '| Akurasi stok | 100% transaksi mengurangi stok sesuai item | Pemeriksaan tabel transaction_items vs products |', '| Penggunaan harian | ≥ 5 hari per minggu per warung | Analytics event transaction_created |', '| Kesalahan hitung | 0 selisih total vs item | Test otomatis dan audit log |', '');

  L.push('## 2. Requirements', '', '### Kebutuhan Fungsional', '');
  for (const [id, text] of FR) L.push(`- **${id}**: ${text}`);
  L.push('', '### Kebutuhan Non-Fungsional', '');
  for (const [id, text] of NFR) L.push(`- **${id}**: ${text}`);
  L.push('', '### Aturan Bisnis & Perhitungan', '');
  for (const [id, text] of BR) L.push(`- **${id}**: ${text}`);
  L.push('', '### Ruang Lingkup MVP', '', 'MVP mencakup FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009, dan FR-010. Semua requirement tersebut wajib selesai pada rilis pertama.', '');
  L.push('### Batasan Teknis & Operasional', '', '- Aplikasi single-tenant untuk satu warung dalam satu basis data.', '- Pembayaran non-tunai dicatat manual tanpa integrasi payment gateway pada versi pertama.', '- Deployment menggunakan Docker pada satu server VPS dengan PostgreSQL 16.', '');

  L.push('## 3. Core Features', '');
  L.push('### Fase 1 — Fondasi, Autentikasi & Produk', '');
  L.push('- **Autentikasi & Peran** (FR-001, FR-010) [high]: registrasi pemilik pertama, login email/kata sandi, sesi 7 hari pada cookie HttpOnly, dan pengelolaan akun kasir dengan RBAC. Data: users, sessions.', '');
  L.push('  - **Acceptance Criteria**:', '  ```gherkin', '  Skenario: Login berhasil', '    Given pengguna terdaftar dengan email pemilik@warung.id dan kata sandi valid', '    When pengguna mengirim POST /api/auth/login dengan kredensial benar', '    Then respons 200 berisi data pengguna dan cookie sesi HttpOnly berlaku 7 hari', '', '  Skenario: Kasir membuka halaman pemilik', '    Given pengguna login dengan peran kasir', '    When pengguna membuka /laporan', '    Then sistem menampilkan respons 403 FORBIDDEN', '  ```', '  - **Edge Cases**:', '    - Kata sandi salah 5 kali dalam 15 menit mengunci akun sementara 15 menit.', '    - Sesi kedaluwarsa mengembalikan 401 UNAUTHORIZED dan mengarahkan ke /login.', '');
  L.push('- **Manajemen Produk** (FR-002, FR-003) [high]: CRUD produk (nama, harga jual, stok, ambang batas stok), pencarian nama/kode, filter stok menipis, dan penanda peringatan stok. Data: products.', '');
  L.push('  - **Acceptance Criteria**:', '  ```gherkin', '  Skenario: Menambah produk valid', '    Given pemilik login dan membuka /products', '    When pemilik mengirim POST /api/products dengan nama "Indomie", harga 3500, stok 20, threshold 5', '    Then respons 201 dan produk muncul di daftar produk', '', '  Skenario: Stok menipis ditandai', '    Given produk memiliki stok 3 dan threshold 5', '    When pemilik membuka daftar produk dengan filter low_stock=true', '    Then produk tampil dengan badge "Stok menipis"', '  ```', '  - **Edge Cases**:', '    - Harga negatif atau nol ditolak dengan 422 VALIDATION_ERROR.', '    - Nama produk duplikat ditolak dengan 409 CONFLICT.', '');

  L.push('### Fase 2 — Kasir', '');
  L.push('- **Kasir Cepat** (FR-004, FR-005, FR-006, FR-007) [high]: kasir mencari produk, memasukkan ke keranjang, mengubah jumlah, memilih pembayaran tunai, menghitung kembalian, lalu menyimpan transaksi dan mengurangi stok secara atomik. Data: transactions, transaction_items, products.', '');
  L.push('  - **Acceptance Criteria**:', '  ```gherkin', '  Skenario: Transaksi tunai berhasil', '    Given kasir login, produk A stok 5 harga Rp 2.500, dan produk B stok 10 harga Rp 1.000', '    When kasir mengirim POST /api/transactions dengan 3 item A, 2 item B, dan paid_amount Rp 20.000', '    Then respons 201 dengan total Rp 9.500 dan change_amount Rp 10.500', '    And stok A menjadi 2 dan stok B menjadi 8', '', '  Skenario: Nominal bayar kurang', '    Given total belanja Rp 9.500', '    When kasir mengirim paid_amount Rp 5.000', '    Then respons 422 VALIDATION_ERROR dan transaksi tidak tersimpan', '', '  Skenario: Stok tidak mencukupi', '    Given stok produk A adalah 2', '    When kasir mengirim transaksi 3 item A', '    Then respons 409 INSUFFICIENT_STOCK dan stok tidak berubah', '  ```', '  - **Edge Cases**:', '    - Keranjang kosong ditolak dengan 422 VALIDATION_ERROR.', '    - Dua transaksi bersamaan pada produk yang sama diproses dengan row lock sehingga stok tidak negatif.', '');

  L.push('### Fase 3 — Utang Pelanggan', '');
  L.push('- **Catatan Utang Pelanggan** (FR-008) [medium]: pemilik mencatat utang baru (nama pelanggan, jumlah, jatuh tempo), mencatat pelunasan sebagian atau penuh, dan melihat sisa utang. Data: debts, debt_payments.', '');
  L.push('  - **Acceptance Criteria**:', '  ```gherkin', '  Skenario: Mencatat pelunasan sebagian', '    Given utang pelanggan Rp 50.000 dengan sisa Rp 50.000', '    When pemilik mengirim POST /api/debts/{id}/payments dengan amount Rp 20.000', '    Then respons 201 dan sisa utang menjadi Rp 30.000', '', '  Skenario: Pelunasan melebihi sisa utang', '    Given sisa utang Rp 30.000', '    When pemilik mengirim pembayaran Rp 40.000', '    Then respons 422 VALIDATION_ERROR dan sisa utang tidak berubah', '  ```', '  - **Edge Cases**:', '    - Pelunasan pada utang yang sudah lunas ditolak 409 CONFLICT.', '');

  L.push('### Fase 4 — Laporan', '');
  L.push('- **Laporan Penjualan** (FR-009) [medium]: ringkasan total omzet, jumlah transaksi, dan produk terlaris untuk rentang tanggal harian atau bulanan berdasarkan zona Asia/Jakarta. Data: transactions, transaction_items.', '');
  L.push('  - **Acceptance Criteria**:', '  ```gherkin', '  Skenario: Laporan harian akurat', '    Given terdapat 3 transaksi pada tanggal 30/12/2026 dengan total Rp 45.000', '    When pemilik membuka GET /api/reports/sales?from=2026-12-30&to=2026-12-30', '    Then respons 200 memuat total_sales Rp 45.000 dan transaction_count 3', '  ```', '  - **Edge Cases**:', '    - Rentang tanggal terbalik ditolak 422 VALIDATION_ERROR.', '    - Tidak ada transaksi menampilkan total Rp 0 dan state kosong.', '');

  L.push('## 4. User Flow', '');
  L.push('**Alur Pemilik Warung**', '', '1. Pemilik mendaftar akun pertama melalui /register dan otomatis menjadi peran pemilik.', '2. Pemilik masuk melalui /login dan diarahkan ke /dashboard.', '3. Pemilik menambahkan produk beserta harga, stok, dan ambang batas stok di /products.', '4. Pemilik membuka /reports untuk melihat laporan penjualan harian.', '5. Pemilik mencatat utang pelanggan baru di /debts dan mencatat pelunasan saat pelanggan membayar.', '6. Jika sesi kedaluwarsa, sistem mengarahkan kembali ke /login tanpa kehilangan data yang sudah tersimpan.', '');
  L.push('**Alur Kasir**', '', '1. Kasir masuk melalui /login dan diarahkan ke /cashier.', '2. Kasir mencari produk berdasarkan nama atau kode lalu menambahkannya ke keranjang.', '3. Kasir mengubah jumlah item atau menghapus item; total belanja diperbarui otomatis.', '4. Kasir memilih pembayaran tunai dan memasukkan nominal uang.', '5. Sistem menampilkan total dan kembalian, lalu menyimpan transaksi dan mengurangi stok.', '6. Jika nominal kurang atau stok tidak cukup, transaksi ditolak dan kasir diminta memperbaiki input.', '');

  L.push('## 5. Architecture', '');
  L.push('Aplikasi terdiri dari frontend React (Vite) yang berkomunikasi dengan backend Node.js melalui API REST di bawah /api. Backend menyimpan data ke PostgreSQL 16 dan seluruh komponen dijalankan menggunakan Docker Compose (service web, db, reverse proxy).', '');
  L.push('Modul utama backend:', '', '- **Auth**: registrasi, login, sesi cookie HttpOnly, rate limit login.', '- **Products**: CRUD produk, pencarian, filter stok menipis.', '- **Transactions**: pembuatan transaksi, perhitungan total/kembalian, pengurangan stok atomik dengan row lock.', '- **Debts**: utang pelanggan dan pelunasan.', '- **Reports**: agregasi laporan harian/bulanan.', '- **Users**: manajemen akun kasir dan RBAC.', '');
  L.push('### Integrasi Pihak Ketiga', '', '| Layanan | Tujuan | Kontrak | Mock saat dev |', '| --- | --- | --- | --- |', '| Email SMTP | Notifikasi reset kata sandi | Tidak ada webhook; retry 3 kali jeda 1 menit | MailHog lokal |', '| Object storage (opsional) | Backup harian database | Upload file .sql.gz terenkripsi, retry 3 kali | Folder lokal ./backups |', '');
  L.push('### Error Taxonomy', '', '| Code | HTTP | Kapan | Pesan |', '| --- | --- | --- | --- |', '| VALIDATION_ERROR | 422 | Input tidak valid | "Data yang dikirim tidak valid." |', '| UNAUTHORIZED | 401 | Belum login / sesi habis | "Silakan masuk terlebih dahulu." |', '| FORBIDDEN | 403 | Peran tidak diizinkan | "Anda tidak memiliki akses ke aksi ini." |', '| NOT_FOUND | 404 | Resource tidak ada | "Data tidak ditemukan." |', '| CONFLICT | 409 | Duplikat / stok kurang | "Permintaan bertentangan dengan data saat ini." |', '| RATE_LIMITED | 429 | Terlalu banyak percobaan | "Terlalu banyak percobaan. Coba lagi nanti." |', '| INTERNAL_ERROR | 500 | Kesalahan tak terduga | "Terjadi kesalahan pada server." |', '');
  L.push('### Konvensi Penamaan', '', '| Elemen | Konvensi | Contoh |', '| --- | --- | --- |', '| Tabel database | snake_case plural | products, transaction_items |', '| Kolom | snake_case | price, created_at |', '| Route API | kebab-case di bawah /api | /api/report-sales |', '| Enum status | snake_case huruf kecil | pending, paid, cancelled |', '');
  L.push('Diagram alur transaksi:', '', '```mermaid', 'sequenceDiagram', '    actor K as Kasir', '    participant FE as Web App (React)', '    participant API as Backend API (Node.js)', '    participant DB as PostgreSQL', '    K->>FE: Pilih produk & buat transaksi', '    FE->>API: POST /api/transactions', '    API->>DB: BEGIN; lock produk; cek stok', '    API->>DB: INSERT transaksi & item; UPDATE stok', '    DB-->>API: COMMIT', '    API-->>FE: 201 total & kembalian', '```', '');

  L.push('## 6. Database Schema', '');
  L.push('- **users** (FR-001, FR-010): menyimpan akun pemilik dan kasir.', '  - `id` (uuid, primary key)', '  - `name` (varchar 120, not null)', '  - `email` (varchar 255, unique, not null)', '  - `password_hash` (varchar 255, not null)', '  - `role` (varchar 20, check: owner/kasir)', '  - `created_at` (timestamp, not null)', '');
  L.push('- **sessions** (FR-001): menyimpan sesi login aktif.', '  - `id` (uuid, primary key)', '  - `user_id` (uuid, foreign key ke users)', '  - `token_hash` (varchar 255, unique)', '  - `expires_at` (timestamp, not null)', '');
  L.push('- **products** (FR-002, FR-003, FR-004, FR-007): menyimpan produk warung.', '  - `id` (uuid, primary key)', '  - `name` (varchar 150, unique, not null)', '  - `price` (integer, check >= 0)', '  - `stock` (integer, check >= 0)', '  - `low_stock_threshold` (integer, default 5)', '  - `is_active` (boolean, default true)', '  - `created_at` (timestamp)', '');
  L.push('- **transactions** (FR-004, FR-005, FR-006, FR-007, FR-009): menyimpan transaksi penjualan.', '  - `id` (uuid, primary key)', '  - `cashier_id` (uuid, foreign key ke users)', '  - `total` (integer, check >= 0)', '  - `paid_amount` (integer)', '  - `change_amount` (integer)', '  - `status` (varchar 20: paid/void)', '  - `created_at` (timestamp)', '');
  L.push('- **transaction_items** (FR-005, FR-006, FR-007, FR-009): item pada tiap transaksi.', '  - `id` (uuid, primary key)', '  - `transaction_id` (uuid, foreign key ke transactions)', '  - `product_id` (uuid, foreign key ke products)', '  - `quantity` (integer, check > 0)', '  - `price` (integer)', '');
  L.push('- **debts** (FR-008): utang pelanggan.', '  - `id` (uuid, primary key)', '  - `customer_name` (varchar 150)', '  - `amount` (integer, check > 0)', '  - `remaining` (integer, check >= 0)', '  - `due_date` (date)', '  - `created_at` (timestamp)', '');
  L.push('- **debt_payments** (FR-008): pelunasan utang.', '  - `id` (uuid, primary key)', '  - `debt_id` (uuid, foreign key ke debts)', '  - `amount` (integer, check > 0)', '  - `paid_at` (timestamp)', '');
  L.push('- **audit_logs** (FR-001, FR-010): catatan audit aksi penting.', '  - `id` (uuid, primary key)', '  - `user_id` (uuid, foreign key ke users)', '  - `action` (varchar 80)', '  - `entity` (varchar 80)', '  - `entity_id` (uuid)', '  - `created_at` (timestamp)', '');
  L.push('ERD:', '', '```mermaid', 'erDiagram', '    users ||--o{ sessions : has', '    users ||--o{ transactions : creates', '    transactions ||--|{ transaction_items : contains', '    products ||--o{ transaction_items : sold_as', '    debts ||--o{ debt_payments : paid_by', '```', '');
  L.push('DDL PostgreSQL:', '', '```sql', 'CREATE TABLE users (', '  id UUID PRIMARY KEY,', '  name VARCHAR(120) NOT NULL,', '  email VARCHAR(255) UNIQUE NOT NULL,', '  password_hash VARCHAR(255) NOT NULL,', '  role VARCHAR(20) NOT NULL CHECK (role IN (\'owner\', \'kasir\')),', '  created_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE TABLE sessions (', '  id UUID PRIMARY KEY,', '  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,', '  token_hash VARCHAR(255) UNIQUE NOT NULL,', '  expires_at TIMESTAMP NOT NULL', ');', '', 'CREATE TABLE products (', '  id UUID PRIMARY KEY,', '  name VARCHAR(150) UNIQUE NOT NULL,', '  price INTEGER NOT NULL CHECK (price >= 0),', '  stock INTEGER NOT NULL CHECK (stock >= 0),', '  low_stock_threshold INTEGER NOT NULL DEFAULT 5,', '  is_active BOOLEAN NOT NULL DEFAULT TRUE,', '  created_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE TABLE transactions (', '  id UUID PRIMARY KEY,', '  cashier_id UUID NOT NULL REFERENCES users(id),', '  total INTEGER NOT NULL CHECK (total >= 0),', '  paid_amount INTEGER NOT NULL,', '  change_amount INTEGER NOT NULL,', '  status VARCHAR(20) NOT NULL DEFAULT \'paid\',', '  created_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE TABLE transaction_items (', '  id UUID PRIMARY KEY,', '  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,', '  product_id UUID NOT NULL REFERENCES products(id),', '  quantity INTEGER NOT NULL CHECK (quantity > 0),', '  price INTEGER NOT NULL', ');', '', 'CREATE TABLE debts (', '  id UUID PRIMARY KEY,', '  customer_name VARCHAR(150) NOT NULL,', '  amount INTEGER NOT NULL CHECK (amount > 0),', '  remaining INTEGER NOT NULL CHECK (remaining >= 0),', '  due_date DATE,', '  created_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE TABLE debt_payments (', '  id UUID PRIMARY KEY,', '  debt_id UUID NOT NULL REFERENCES debts(id) ON DELETE CASCADE,', '  amount INTEGER NOT NULL CHECK (amount > 0),', '  paid_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE TABLE audit_logs (', '  id UUID PRIMARY KEY,', '  user_id UUID REFERENCES users(id),', '  action VARCHAR(80) NOT NULL,', '  entity VARCHAR(80) NOT NULL,', '  entity_id UUID,', '  created_at TIMESTAMP NOT NULL DEFAULT NOW()', ');', '', 'CREATE INDEX idx_products_name ON products (name);', 'CREATE INDEX idx_transactions_created_at ON transactions (created_at);', 'CREATE INDEX idx_transaction_items_transaction ON transaction_items (transaction_id);', 'CREATE INDEX idx_debts_remaining ON debts (remaining);', '```', '');

  L.push('## 7. Tech Stack', '', '- **Frontend**: React (Vite) + Tailwind CSS', '- **Backend**: Node.js (Express/Fastify) + Zod untuk validasi', '- **Database**: PostgreSQL 16 + Drizzle ORM', '- **Deployment**: Docker Compose di VPS dengan reverse proxy Caddy', '- Library pendukung: Argon2id untuk hash kata sandi, pino untuk logging terstruktur.', '');

  L.push('## 8. API Contract', '');
  L.push('Konvensi: base path `/api`, autentikasi memakai session cookie (HttpOnly, SameSite=Lax, Secure) atau Bearer token untuk klien API. Format error envelope:', '', '```json', '{"error":{"code":"VALIDATION_ERROR","message":"Data yang dikirim tidak valid.","details":[{"field":"price","message":"Harga tidak boleh negatif"}]}}', '```', '');
  L.push('Pagination memakai query `page` (default 1) dan `limit` (default 20, maks 100); sorting memakai `sort` (contoh `sort=-created_at`); filter pencarian memakai `q`.', '');
  L.push('| Method & Path | FR | Auth | Peran | Deskripsi | Success | Error |', '| --- | --- | --- | --- | --- | --- | --- |');
  const endpoints = [
    ['POST /api/auth/register', 'FR-001', 'Publik', '—', 'Registrasi pemilik pertama', '201', '409, 422'],
    ['POST /api/auth/login', 'FR-001', 'Publik', '—', 'Login email & kata sandi, set cookie sesi', '200', '401, 429'],
    ['POST /api/auth/logout', 'FR-001', 'Sesi', 'owner, kasir', 'Hapus sesi aktif', '200', '401'],
    ['GET /api/products', 'FR-002, FR-003, FR-004', 'Sesi', 'owner, kasir', 'Daftar produk dengan pencarian q, filter low_stock, pagination', '200', '401'],
    ['POST /api/products', 'FR-002', 'Sesi', 'owner', 'Tambah produk baru', '201', '409, 422'],
    ['PATCH /api/products/{id}', 'FR-002', 'Sesi', 'owner', 'Ubah produk', '200', '404, 422'],
    ['POST /api/transactions', 'FR-005, FR-006, FR-007', 'Sesi', 'owner, kasir', 'Buat transaksi, hitung total/kembalian, kurangi stok', '201', '409, 422'],
    ['GET /api/transactions', 'FR-009', 'Sesi', 'owner, kasir', 'Riwayat transaksi dengan pagination', '200', '401'],
    ['GET /api/debts', 'FR-008', 'Sesi', 'owner', 'Daftar utang pelanggan', '200', '401'],
    ['POST /api/debts', 'FR-008', 'Sesi', 'owner', 'Catat utang pelanggan baru', '201', '422'],
    ['POST /api/debts/{id}/payments', 'FR-008', 'Sesi', 'owner', 'Catat pelunasan utang', '201', '409, 422'],
    ['GET /api/reports/sales', 'FR-009', 'Sesi', 'owner', 'Laporan penjualan rentang tanggal', '200', '422'],
    ['GET /api/users', 'FR-010', 'Sesi', 'owner', 'Daftar akun pengguna', '200', '403'],
    ['POST /api/users', 'FR-010', 'Sesi', 'owner', 'Tambah akun kasir', '201', '409, 422'],
    ['GET /api/health', '—', 'Publik', '—', 'Health check', '200', '—'],
  ];
  for (const e of endpoints) L.push(`| ${e[0]} | ${e[1]} | ${e[2]} | ${e[3]} | ${e[4]} | ${e[5]} | ${e[6]} |`);
  L.push('', 'Contoh request POST /api/transactions:', '', '```json', '{"items":[{"product_id":"11111111-1111-4111-8111-111111111111","quantity":3}],"paid_amount":20000}', '```', '', 'Contoh response 201:', '', '```json', '{"data":{"id":"22222222-2222-4222-8222-222222222222","total":9500,"paid_amount":20000,"change_amount":10500,"status":"paid"}}', '```', '', 'Status code yang dipakai: 200, 201, 400, 401, 403, 404, 409, 422, 429, 500.', '');

  L.push('## 9. RBAC & State Machine', '', '### Matriks Peran & Izin', '', '| Aksi / Resource | owner | kasir |', '| --- | --- | --- |', '| Lihat daftar produk | Ya | Ya |', '| Tambah/ubah produk | Ya | Tidak |', '| Buat transaksi | Ya | Ya |', '| Lihat riwayat transaksi | Ya | Ya |', '| Kelola utang pelanggan | Ya | Tidak |', '| Lihat laporan penjualan | Ya | Tidak |', '| Kelola akun pengguna | Ya | Tidak |', '| Lihat audit log | Ya | Tidak |', '');
  L.push('### State Machine', '', '- **transactions**: `paid → void` (pemicu: pemilik membatalkan transaksi; efek: stok dikembalikan; aturan: hanya dari status paid).', '- **debts**: `unpaid → partial → paid` (pemicu: pelunasan; efek: sisa utang berkurang; aturan: pelunasan ≤ sisa utang).', '- **products**: `active → inactive` (pemicu: pemilik menonaktifkan; efek: produk tidak tampil di kasir; aturan: hanya produk tanpa transaksi berjalan).', '- **users**: `active → suspended` (pemicu: pemilik menangguhkan akun; efek: sesi dicabut; aturan: pemilik terakhir tidak dapat ditangguhkan).', '');
  L.push('### Aturan Otorisasi & Kepemilikan', '', 'Setiap endpoint memeriksa peran (RBAC) dan kepemilikan resource (anti-IDOR): kasir hanya boleh membaca transaksi miliknya sendiri dan tidak boleh mengubah data produk, utang, pengguna, atau laporan.', '');

  L.push('## 10. Non-Functional & Operasional', '', '### Target Terukur', '', '| Kategori | Metrik | Target |', '| --- | --- | --- |', '| Performa | p95 latency POST /api/transactions | ≤ 300 ms |', '| Performa | p95 latency GET /api/products | ≤ 200 ms |', '| Ketersediaan | Uptime bulanan | ≥ 99,5% |', '| Kapasitas | Jumlah transaksi tersimpan | 1.000.000 baris |', '| Backup | RPO | ≤ 24 jam |', '| Recovery | RTO | ≤ 2 jam |', '');
  L.push('### Observability', '', '- Logging terstruktur JSON (pino) dengan level info/warn/error dan request-id pada setiap request.', '- Metrics: jumlah request, latency p95, error rate per endpoint.', '- Health check: `GET /api/health` memeriksa koneksi database dan mengembalikan 200 dalam ≤ 100 ms.', '- Alert: error rate > 2% selama 5 menit dan health check gagal 2 kali berturut-turut.', '');
  L.push('### Backup & Recovery', '', '- Backup penuh harian pukul 02:00 Asia/Jakarta (pg_dump terkompresi), retensi 14 hari, RPO ≤ 24 jam, RTO ≤ 2 jam.', '- Prosedur restore: hentikan web, pulihkan dump ke database baru, jalankan migrasi, verifikasi health check, arahkan trafik.', '');
  L.push('### Environment & Konfigurasi', '', '| Nama | Wajib | Contoh | Deskripsi |', '| --- | --- | --- | --- |', '| DATABASE_URL | Ya | postgres://app:secret@db:5432/kasir | Koneksi PostgreSQL |', '| SESSION_SECRET | Ya | 64 karakter acak | Penanda tangan cookie sesi |', '| APP_BASE_URL | Ya | http://localhost:3000 | URL publik aplikasi |', '| PORT | Tidak | 3000 | Port layanan web |', '');
  L.push('### CI/CD & Rilis', '', '- Pipeline: lint → typecheck → unit test → integration test → build → migrasi database → deploy ke VPS.', '- Strategi migrasi: forward-only SQL migration dijalankan sebelum container baru aktif.', '- Rollback: kembalikan image sebelumnya dan jalankan migrasi rollback yang disiapkan; feature flag untuk fitur baru.', '');

  L.push('## 11. Security & Compliance', '', '- Baseline OWASP ASVS Level 1: validasi input, prepared statement, proteksi XSS dan CSRF.', '- Sesi: cookie HttpOnly, SameSite=Lax, Secure; token sesi di-hash di database; CSRF token pada form mutasi.', '- Kata sandi: minimal 10 karakter, hash Argon2id, tidak pernah dicatat di log.', '- Rate limit login: 5 percobaan per 15 menit per akun dan per IP; lockout akun 15 menit setelah 5 kegagalan.', '- PII: nama, email, dan nama pelanggan utang; masking pada log; retensi data transaksi 5 tahun.', '- Audit log untuk login, perubahan produk, transaksi void, dan perubahan pengguna.', '- Kepatuhan UU PDP: hak akses dan penghapusan data pelanggan melalui pemilik warung.', '');

  L.push('## 12. UI/UX Spec', '', '### Daftar Layar & Route', '', '| Route | Layar | Akses Peran | Deskripsi |', '| --- | --- | --- | --- |', '| /login | Login | Publik | Form email dan kata sandi |', '| /register | Registrasi pemilik | Publik | Form akun pemilik pertama |', '| /dashboard | Ringkasan | owner | Kartu omzet hari ini dan stok menipis |', '| /products | Manajemen produk | owner | Tabel produk, pencarian, form tambah/edit |', '| /cashier | Kasir | owner, kasir | Pencarian produk, keranjang, pembayaran tunai |', '| /debts | Utang pelanggan | owner | Daftar utang dan form pelunasan |', '| /reports | Laporan penjualan | owner | Laporan harian/bulanan dengan rentang tanggal |', '| /users | Manajemen pengguna | owner | Daftar akun kasir dan tambah akun |', '');
  L.push('### State Wajib & Copy', '', '- Loading: skeleton tabel dan tombol "Menyimpan…" saat request berjalan.', '- Empty: "Belum ada produk. Tambahkan produk pertama untuk mulai berjualan."', '- Error: "Gagal memuat data. Periksa koneksi lalu coba lagi." dan tombol "Coba lagi".', '- Success: toast "Transaksi berhasil disimpan." dengan total dan kembalian.', '');
  L.push('### Aksesibilitas & Responsif', '', '- WCAG 2.2 AA: kontras teks ≥ 4,5:1, semua kontrol dapat dijangkau keyboard, label pada setiap input, fokus terlihat.', '- Breakpoint: 360 px (mobile), 768 px (tablet), 1280 px (desktop); tombol kasir minimal 44×44 px.', '');

  L.push('## 13. Testing & Definition of Done', '', '### Strategi Pengujian', '', '- Unit test (Vitest): perhitungan total, kembalian, sisa utang, validasi Zod.', '- Integration test (Supertest + PostgreSQL sementara): endpoint, RBAC, transaksi atomik.', '- E2E test (Playwright): alur kasir, alur utang, alur laporan, dan akses ditolak.', '- Data uji: database terisolasi per run dengan seed akun demo.', '');
  L.push('### Acceptance Test Checklist', '', '| Test ID | FR | Skenario (Given/When/Then ringkas) | Prioritas |', '| --- | --- | --- | --- |', '| TC-001 | FR-001 | Given akun terdaftar, When login benar, Then 200 dan cookie sesi | high |', '| TC-002 | FR-001 | Given kata sandi salah 5 kali, When login lagi, Then 429 terkunci | high |', '| TC-003 | FR-002 | Given pemilik login, When tambah produk valid, Then 201 dan tampil di daftar | high |', '| TC-004 | FR-002 | Given harga negatif, When tambah produk, Then 422 VALIDATION_ERROR | high |', '| TC-005 | FR-003 | Given stok 3 dan threshold 5, When filter low_stock, Then produk ditandai | medium |', '| TC-006 | FR-004 | Given kasir login, When cari produk "Indomie", Then produk tampil | high |', '| TC-007 | FR-005 | Given 2 item di keranjang, When ubah jumlah, Then total diperbarui | high |', '| TC-008 | FR-006 | Given total Rp 9.500, When bayar Rp 20.000, Then kembalian Rp 10.500 | high |', '| TC-009 | FR-006 | Given total Rp 9.500, When bayar Rp 5.000, Then 422 dan tidak tersimpan | high |', '| TC-010 | FR-007 | Given stok 5, When transaksi 3 item, Then stok menjadi 2 | high |', '| TC-011 | FR-007 | Given stok 2, When transaksi 3 item, Then 409 INSUFFICIENT_STOCK | high |', '| TC-012 | FR-008 | Given utang Rp 50.000, When bayar Rp 20.000, Then sisa Rp 30.000 | medium |', '| TC-013 | FR-009 | Given 3 transaksi Rp 45.000, When laporan harian, Then total Rp 45.000 | medium |', '| TC-014 | FR-010 | Given kasir login, When buka /reports, Then 403 FORBIDDEN | high |', '');
  L.push('### Definition of Done', '', '- Semua acceptance criteria fitur terkait lulus test otomatis.', '- Build, typecheck, dan lint lulus tanpa error.', '- API sesuai kontrak dan database sesuai DDL.', '- RBAC, state machine, dan validasi input ditegakkan di backend.', '- Tidak ada placeholder atau data tiruan yang tertinggal.', '');
  L.push('### Demo Script', '', '1. Jalankan `docker compose up`, buka http://localhost:3000, daftar akun pemilik.', '2. Tambahkan produk "Indomie" harga 3500 stok 20 threshold 5.', '3. Logout, login sebagai kasir (buat akun kasir terlebih dahulu di /users).', '4. Buka /cashier, tambahkan 3 Indomie, bayar Rp 20.000, pastikan total Rp 10.500 dan kembalian Rp 9.500.', '5. Coba bayar Rp 5.000 untuk transaksi baru dan pastikan muncul pesan error nominal kurang.', '6. Login pemilik, buka /reports dan /debts, pastikan laporan dan utang tercatat.', '');

  L.push('## 14. Data Awal & Analytics', '', '### Seed Data & Akun Demo', '', '- Akun demo pemilik: owner@warung.id / Warung12345! (peran owner).', '- Akun demo kasir: kasir@warung.id / Kasir12345! (peran kasir).', '- Data contoh: 5 produk (Indomie, Aqua 600ml, Gula 1kg, Kopi Sachet, Telur 1kg), 3 transaksi, 2 utang pelanggan.', '');
  L.push('### Analytics Events', '', '| Event | Kapan | Properti |', '| --- | --- | --- |', '| user_logged_in | Login berhasil | role, method |', '| product_created | Produk baru tersimpan | category, price |', '| transaction_created | Transaksi tersimpan | total, item_count, payment_method |', '| debt_payment_recorded | Pelunasan utang dicatat | amount, remaining |', '| report_viewed | Laporan dibuka | range_days |', '');

  L.push('## 15. Out of Scope, Asumsi, Glossary & Open Questions', '', '### Di Luar Cakupan', '', '- Integrasi payment gateway dan pembayaran non-tunai otomatis.', '- Aplikasi mobile native (Android/iOS).', '- Multi-cabang dan sinkronisasi offline.', '- Program loyalitas pelanggan dan promo diskon.', '');
  L.push('### Asumsi', '', '- Setiap warung memakai satu database dan satu akun pemilik.', '- Perangkat kasir memiliki browser modern dan koneksi internet stabil.', '- Zona waktu tunggal Asia/Jakarta untuk seluruh warung.', '');
  L.push('### Glossary', '', '| Istilah | Definisi |', '| --- | --- |', '| Pemilik | Pengguna dengan peran owner yang mengelola seluruh data warung. |', '| Kasir | Pengguna dengan peran kasir yang hanya membuat transaksi dan melihat riwayat. |', '| Transaksi | Satu kejadian penjualan berisi satu atau lebih item. |', '| Utang | Kewajiban pembayaran pelanggan yang dicatat pemilik. |', '| Stok menipis | Kondisi stok produk di bawah ambang batas. |', '');
  L.push('### Open Questions', '', 'Tidak ada — semua pertanyaan sudah diputuskan.', '');
  return L.join('\n');
}

const MOCK_PRD = buildMockEnterprisePrd();

const MOCK_FEATURES = [
  {
    name: 'Manajemen Produk',
    summary: 'Kelola daftar produk, harga, stok, dan penanda stok menipis.',
    phase: 1,
    requirementIds: ['FR-002', 'FR-003'],
    spec: '### Tujuan\nMemudahkan pemilik menambah, mengubah, mencari produk warung beserta harga dan stoknya.\n\n### Perilaku & Aturan\n- Produk memiliki nama unik, harga jual, stok, dan ambang batas stok menipis.\n- Pencarian memfilter daftar berdasarkan nama atau kode produk.\n- Produk dengan stok di bawah ambang batas ditandai badge "Stok menipis".\n\n### Edge Cases\n- Harga negatif ditolak dengan pesan validasi.\n- Nama produk duplikat ditolak dengan pesan konflik.\n\n### Selesai bila\n- Pemilik dapat menambah produk baru dengan nama, harga jual, dan stok awal.\n- Pencarian produk menampilkan hasil saat pengguna mengetik nama produk.\n- Produk dengan stok menipis ditandai jelas di daftar produk.',
    acceptanceCriteria: 'Skenario: Menambah produk valid\n  Given pemilik sudah login\n  When pemilik mengisi form produk dengan nama, harga, dan stok valid\n  Then produk tersimpan dan tampil di daftar produk\n\nSkenario: Harga negatif ditolak\n  Given pemilik membuka form produk\n  When pemilik mengisi harga -1000\n  Then sistem menampilkan pesan validasi dan produk tidak tersimpan',
    subFeatures: [
      { name: 'Tambah & Edit Produk', summary: 'Form produk dengan validasi harga dan stok.', requirementIds: ['FR-002'], spec: '### Tujuan\nMenyediakan form untuk menambah dan mengubah data produk.\n\n### Selesai bila\n- Form menolak harga negatif dan nama kosong dengan pesan yang jelas.\n- Perubahan produk langsung terlihat di daftar produk.', acceptanceCriteria: 'Skenario: Mengubah harga produk\n  Given produk sudah ada di daftar\n  When pemilik mengubah harga menjadi Rp 4.000 dan menyimpan\n  Then harga produk di daftar berubah menjadi Rp 4.000' },
      { name: 'Peringatan Stok Menipis', summary: 'Tandai produk yang stoknya di bawah ambang batas.', requirementIds: ['FR-003'], spec: '### Tujuan\nMemberi tahu pemilik saat stok produk perlu segera diisi ulang.\n\n### Selesai bila\n- Produk dengan stok di bawah ambang batas tampil dengan badge peringatan.\n- Ambang batas dapat diatur per produk.', acceptanceCriteria: 'Skenario: Stok di bawah ambang batas\n  Given produk memiliki stok 3 dan ambang batas 5\n  When pemilik membuka daftar produk\n  Then produk ditandai badge "Stok menipis"' },
    ],
  },
  {
    name: 'Autentikasi & Peran',
    summary: 'Login aman dan pengelolaan akun kasir dengan RBAC.',
    phase: 1,
    requirementIds: ['FR-001', 'FR-010'],
    spec: '### Tujuan\nMemastikan hanya pengguna terdaftar yang dapat mengakses aplikasi sesuai perannya.\n\n### Perilaku & Aturan\n- Pemilik pertama mendaftar melalui halaman registrasi dan otomatis menjadi peran owner.\n- Login membuat sesi 7 hari pada cookie HttpOnly.\n- Pemilik dapat menambah akun kasir; kasir tidak dapat membuka halaman pemilik.\n\n### Edge Cases\n- Lima kali login gagal mengunci akun sementara selama 15 menit.\n- Sesi kedaluwarsa mengembalikan pengguna ke halaman login.\n\n### Selesai bila\n- Pengguna dapat mendaftar dan login dengan email dan kata sandi.\n- Kasir yang membuka halaman pemilik mendapat pesan akses ditolak.\n- Pemilik dapat menambah dan menonaktifkan akun kasir.',
    acceptanceCriteria: 'Skenario: Login berhasil\n  Given pengguna terdaftar dengan email dan kata sandi valid\n  When pengguna mengirim kredensial yang benar\n  Then pengguna masuk dan diarahkan ke halaman sesuai peran\n\nSkenario: Kasir membuka halaman pemilik\n  Given kasir sudah login\n  When kasir membuka halaman laporan\n  Then sistem menampilkan pesan akses ditolak',
    subFeatures: [
      { name: 'Manajemen Pengguna', summary: 'Pemilik mengelola akun kasir dan perannya.', requirementIds: ['FR-010'], spec: '### Tujuan\nMemungkinkan pemilik menambah dan menonaktifkan akun kasir.\n\n### Selesai bila\n- Pemilik dapat melihat daftar akun pengguna.\n- Pemilik dapat menambah akun kasir baru dan menonaktifkannya.', acceptanceCriteria: 'Skenario: Menambah akun kasir\n  Given pemilik sudah login\n  When pemilik mengisi form akun kasir dengan data valid\n  Then akun kasir tersimpan dan dapat login' },
    ],
  },
  {
    name: 'Kasir Cepat',
    summary: 'Catat transaksi penjualan dengan cepat dan stok berkurang otomatis.',
    phase: 2,
    requirementIds: ['FR-004', 'FR-005', 'FR-006', 'FR-007'],
    spec: '### Tujuan\nMemungkinkan kasir mencatat transaksi penjualan dalam waktu kurang dari 15 detik.\n\n### Perilaku & Aturan\n- Kasir mencari produk lalu menambahkannya ke keranjang.\n- Total belanja dihitung otomatis dan pembayaran tunai menghitung kembalian.\n- Stok produk berkurang otomatis setelah transaksi tersimpan.\n- Nominal bayar kurang dari total ditolak.\n\n### Edge Cases\n- Stok tidak mencukupi saat transaksi disimpan ditolak tanpa mengubah stok.\n- Dua transaksi bersamaan pada produk yang sama diproses berurutan.\n\n### Selesai bila\n- Kasir dapat mencari produk dan menambahkannya ke keranjang.\n- Total belanja dihitung otomatis dan kembalian tampil setelah pembayaran.\n- Stok produk berkurang otomatis setelah transaksi tersimpan.',
    acceptanceCriteria: 'Skenario: Transaksi tunai berhasil\n  Given kasir sudah login dan produk memiliki stok cukup\n  When kasir menambahkan produk ke keranjang dan membayar dengan nominal cukup\n  Then transaksi tersimpan, kembalian tampil, dan stok berkurang\n\nSkenario: Nominal bayar kurang\n  Given total belanja Rp 9.500\n  When kasir memasukkan nominal Rp 5.000\n  Then transaksi ditolak dan pesan nominal kurang tampil',
    subFeatures: [
      { name: 'Keranjang Belanja', summary: 'Daftar item transaksi yang bisa diubah jumlahnya.', requirementIds: ['FR-005'], spec: '### Tujuan\nMenampung item yang dipilih kasir sebelum pembayaran.\n\n### Selesai bila\n- Kasir dapat menambah, mengurangi, dan menghapus item dari keranjang.\n- Total harga diperbarui otomatis setiap perubahan item.', acceptanceCriteria: 'Skenario: Mengubah jumlah item\n  Given keranjang berisi 1 item\n  When kasir menambah jumlah menjadi 3\n  Then total harga dihitung ulang untuk 3 item' },
    ],
  },
  {
    name: 'Catatan Utang Pelanggan',
    summary: 'Catat utang pelanggan dan pelunasannya.',
    phase: 3,
    requirementIds: ['FR-008'],
    spec: '### Tujuan\nMembantu pemilik mencatat utang pelanggan dan mengetahui sisa utang yang belum dibayar.\n\n### Perilaku & Aturan\n- Pemilik mencatat utang baru dengan nama pelanggan, jumlah, dan jatuh tempo.\n- Pelunasan sebagian atau penuh mengurangi sisa utang.\n- Pelunasan melebihi sisa utang ditolak.\n\n### Edge Cases\n- Pelunasan pada utang yang sudah lunas ditolak.\n- Utang tanpa jatuh tempo tetap ditampilkan tanpa tanggal.\n\n### Selesai bila\n- Pemilik dapat mencatat utang baru untuk pelanggan.\n- Pelunasan sebagian atau penuh mengurangi saldo utang.\n- Daftar utang menampilkan sisa utang dan tanggal jatuh tempo.',
    acceptanceCriteria: 'Skenario: Mencatat pelunasan sebagian\n  Given utang pelanggan memiliki sisa Rp 50.000\n  When pemilik mencatat pelunasan Rp 20.000\n  Then sisa utang menjadi Rp 30.000\n\nSkenario: Pelunasan melebihi sisa\n  Given sisa utang Rp 30.000\n  When pemilik mencatat pelunasan Rp 40.000\n  Then pelunasan ditolak dan sisa utang tidak berubah',
    subFeatures: [],
  },
  {
    name: 'Laporan Penjualan',
    summary: 'Ringkasan penjualan harian dan bulanan.',
    phase: 4,
    requirementIds: ['FR-009'],
    spec: '### Tujuan\nMemberi pemilik gambaran pemasukan dan produk terlaris.\n\n### Perilaku & Aturan\n- Laporan dihitung dari transaksi berstatus paid pada zona Asia/Jakarta.\n- Pemilik memilih rentang tanggal harian atau bulanan.\n- Ringkasan memuat total omzet, jumlah transaksi, dan produk terlaris.\n\n### Edge Cases\n- Rentang tanggal terbalik ditolak dengan pesan validasi.\n- Tidak ada transaksi menampilkan total Rp 0 dan state kosong.\n\n### Selesai bila\n- Laporan harian menampilkan total penjualan dan jumlah transaksi.\n- Laporan bulanan menampilkan tren penjualan per hari.\n- Pemilik dapat memilih rentang tanggal laporan.',
    acceptanceCriteria: 'Skenario: Laporan harian akurat\n  Given terdapat 3 transaksi pada tanggal yang dipilih\n  When pemilik membuka laporan harian\n  Then total omzet dan jumlah transaksi sesuai data\n\nSkenario: Rentang tanggal terbalik\n  Given pemilik memilih tanggal akhir lebih awal dari tanggal awal\n  When pemilik menekan tombol tampilkan\n  Then sistem menampilkan pesan validasi rentang tanggal',
    subFeatures: [],
  },
];

const MOCK_ROADMAP = {
  phases: [
    { name: 'Fase 1 — Fondasi & Autentikasi', goal: 'Pemilik bisa mendaftar, login, dan mengelola produk.', features: ['Autentikasi & Peran', 'Manajemen Produk'], deliverables: ['Skema database & migrasi', 'Halaman login dan manajemen produk'], exitCriteria: ['Login berhasil dan RBAC ditegakkan', 'Produk bisa ditambah dan dicari'] },
    { name: 'Fase 2 — Kasir', goal: 'Kasir bisa mencatat transaksi dan stok berkurang otomatis.', features: ['Kasir Cepat'], deliverables: ['Halaman kasir dan API transaksi'], exitCriteria: ['Satu transaksi selesai < 15 detik', 'Stok berkurang otomatis'] },
    { name: 'Fase 3 — Utang Pelanggan', goal: 'Pemilik bisa melacak utang pelanggan.', features: ['Catatan Utang Pelanggan'], deliverables: ['Fitur utang & pelunasan'], exitCriteria: ['Saldo utang pelanggan akurat'] },
    { name: 'Fase 4 — Laporan', goal: 'Pemilik mendapat laporan penjualan.', features: ['Laporan Penjualan'], deliverables: ['Laporan harian & bulanan'], exitCriteria: ['Laporan cocok dengan total transaksi'] },
  ],
  stages: [
    { name: 'Tahap 1 — MVP Kasir', description: 'Fokus autentikasi, produk, dan transaksi.', phases: [1, 2] },
    { name: 'Tahap 2 — Pelanggan & Laporan', description: 'Utang pelanggan dan laporan penjualan.', phases: [3, 4] },
  ],
};

const MOCK_TASKS = [
  { feature: 'Autentikasi & Peran', title: 'Buat API login dan sesi pengguna', description: 'Endpoint login/logout dengan cookie HttpOnly dan rate limit.', layer: 'backend', priority: 'high' },
  { feature: 'Autentikasi & Peran', title: 'Buat halaman login dan registrasi', description: 'Form validasi dan redirect sesuai peran.', layer: 'frontend', priority: 'high' },
  { feature: 'Manajemen Pengguna', title: 'Buat layout halaman manajemen pengguna', description: 'Tabel akun kasir dan form tambah akun.', layer: 'frontend', priority: 'medium' },
  { feature: 'Manajemen Produk', title: 'Buat skema database untuk produk', description: 'Tabel products dengan harga dan stok.', layer: 'database', priority: 'high' },
  { feature: 'Manajemen Produk', title: 'Buat API endpoint daftar produk', description: 'GET /api/products dengan pencarian nama.', layer: 'backend', priority: 'high' },
  { feature: 'Manajemen Produk', title: 'Buat layout halaman daftar produk', description: 'Tabel produk dengan kolom harga & stok.', layer: 'frontend', priority: 'high' },
  { feature: 'Tambah & Edit Produk', title: 'Implementasi form tambah dan edit produk', description: 'Validasi nama, harga, stok.', layer: 'frontend', priority: 'high' },
  { feature: 'Kasir Cepat', title: 'Buat skema database untuk transaksi', description: 'Tabel transactions & transaction_items.', layer: 'database', priority: 'high' },
  { feature: 'Kasir Cepat', title: 'Buat API endpoint pembuatan transaksi', description: 'POST /api/transactions mengurangi stok.', layer: 'backend', priority: 'high' },
  { feature: 'Keranjang Belanja', title: 'Implementasi keranjang belanja di halaman kasir', description: 'Tambah, kurangi, dan hapus item.', layer: 'frontend', priority: 'high' },
  { feature: 'Catatan Utang Pelanggan', title: 'Buat API endpoint utang pelanggan', description: 'CRUD utang dan pelunasan.', layer: 'backend', priority: 'medium' },
  { feature: 'Catatan Utang Pelanggan', title: 'Buat layout halaman utang pelanggan', description: 'Daftar pelanggan dengan saldo utang.', layer: 'frontend', priority: 'medium' },
  { feature: 'Laporan Penjualan', title: 'Buat API endpoint laporan penjualan', description: 'Ringkasan harian dan bulanan.', layer: 'backend', priority: 'medium' },
  { feature: 'Laporan Penjualan', title: 'Buat halaman laporan penjualan', description: 'Kartu total dan tabel transaksi.', layer: 'frontend', priority: 'medium' },
  { feature: 'Tidak Ada Fitur Ini', title: 'Task dengan fitur tak dikenal', description: 'Harus masuk grup Umum.', layer: 'other', priority: 'low' },
];

const MOCK_CRITIC = {
  score: 86,
  verdict: 'perlu_perbaikan',
  summary: 'Struktur 15 bagian lengkap; perjelas konsistensi error envelope dan tambahkan edge case pada demo script.',
  issues: [
    { section: '8. API Contract', severity: 'major', problem: 'Contoh response error belum konsisten dengan envelope standar.', fix: 'Samakan semua contoh error dengan {"error":{"code","message","details"}}.' },
    { section: '13. Testing & Definition of Done', severity: 'minor', problem: 'Demo script belum menyebut edge case nominal bayar kurang.', fix: 'Tambahkan langkah demo pembayaran dengan nominal kurang.' },
  ],
};

const MOCK_CRITIC_ROUND2 = {
  score: 88,
  verdict: 'perlu_perbaikan',
  summary: 'Isu major sudah diperbaiki; tersisa catatan minor pada demo script.',
  issues: [
    { section: '13. Testing & Definition of Done', severity: 'minor', problem: 'Langkah demo belum menyebut batas waktu laporan harian.', fix: 'Sebutkan zona Asia/Jakarta pada langkah demo laporan.' },
  ],
};

const MOCK_CONTRACTS = {
  openapiYaml: `openapi: 3.1.0
info:
  title: Aplikasi Kasir Warung API
  version: 1.0.0
servers:
  - url: http://localhost:3000
tags:
  - name: Auth
  - name: Products
  - name: Transactions
  - name: Debts
  - name: Reports
  - name: Users
paths:
  /api/health:
    get:
      summary: Health check
      responses:
        '200':
          description: OK
  /api/auth/register:
    post:
      summary: Registrasi pemilik pertama
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/RegisterRequest'
      responses:
        '201':
          description: Akun pemilik dibuat
        '409':
          description: Email sudah terdaftar
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/auth/login:
    post:
      summary: Login pengguna
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [email, password]
              properties:
                email: { type: string, format: email }
                password: { type: string }
      responses:
        '200':
          description: Login berhasil
        '401':
          description: Kredensial salah
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '429':
          description: Terlalu banyak percobaan
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/auth/logout:
    post:
      summary: Logout pengguna
      security:
        - cookieAuth: []
      responses:
        '200':
          description: Sesi dihapus
        '401':
          description: Belum login
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/products:
    get:
      summary: Daftar produk
      security:
        - cookieAuth: []
      parameters:
        - { name: q, in: query, schema: { type: string } }
        - { name: low_stock, in: query, schema: { type: boolean } }
        - { name: page, in: query, schema: { type: integer } }
        - { name: limit, in: query, schema: { type: integer } }
      responses:
        '200':
          description: Daftar produk
        '401':
          description: Belum login
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
    post:
      summary: Tambah produk
      security:
        - cookieAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ProductInput'
      responses:
        '201':
          description: Produk dibuat
        '409':
          description: Nama produk sudah ada
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/products/{id}:
    patch:
      summary: Ubah produk
      security:
        - cookieAuth: []
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/ProductInput'
      responses:
        '200':
          description: Produk diperbarui
        '404':
          description: Produk tidak ditemukan
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/transactions:
    get:
      summary: Riwayat transaksi
      security:
        - cookieAuth: []
      parameters:
        - { name: page, in: query, schema: { type: integer } }
        - { name: limit, in: query, schema: { type: integer } }
      responses:
        '200':
          description: Daftar transaksi
        '401':
          description: Belum login
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
    post:
      summary: Buat transaksi
      security:
        - cookieAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/TransactionInput'
      responses:
        '201':
          description: Transaksi dibuat
        '409':
          description: Stok tidak mencukupi
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/debts:
    get:
      summary: Daftar utang pelanggan
      security:
        - cookieAuth: []
      responses:
        '200':
          description: Daftar utang
        '401':
          description: Belum login
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
    post:
      summary: Catat utang pelanggan baru
      security:
        - cookieAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/DebtInput'
      responses:
        '201':
          description: Utang dicatat
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/debts/{id}/payments:
    post:
      summary: Catat pelunasan utang
      security:
        - cookieAuth: []
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [amount]
              properties:
                amount: { type: integer }
      responses:
        '201':
          description: Pelunasan dicatat
        '409':
          description: Utang sudah lunas
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/reports/sales:
    get:
      summary: Laporan penjualan rentang tanggal
      security:
        - cookieAuth: []
      parameters:
        - { name: from, in: query, required: true, schema: { type: string, format: date } }
        - { name: to, in: query, required: true, schema: { type: string, format: date } }
      responses:
        '200':
          description: Ringkasan penjualan
        '422':
          description: Rentang tanggal tidak valid
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
  /api/users:
    get:
      summary: Daftar akun pengguna
      security:
        - cookieAuth: []
      responses:
        '200':
          description: Daftar pengguna
        '403':
          description: Hanya pemilik
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
    post:
      summary: Tambah akun kasir
      security:
        - cookieAuth: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateUserRequest'
      responses:
        '201':
          description: Akun dibuat
        '409':
          description: Email sudah terdaftar
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
        '422':
          description: Validasi gagal
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/ErrorEnvelope'
components:
  securitySchemes:
    cookieAuth:
      type: apiKey
      in: cookie
      name: session
  schemas:
    ErrorEnvelope:
      type: object
      required: [error]
      properties:
        error:
          type: object
          required: [code, message]
          properties:
            code: { type: string }
            message: { type: string }
            details:
              type: array
              items: { type: object }
    RegisterRequest:
      type: object
      required: [name, email, password]
      properties:
        name: { type: string }
        email: { type: string, format: email }
        password: { type: string, minLength: 10 }
    CreateUserRequest:
      type: object
      required: [name, email, password, role]
      properties:
        name: { type: string }
        email: { type: string, format: email }
        password: { type: string, minLength: 10 }
        role: { type: string, enum: [owner, kasir] }
    ProductInput:
      type: object
      required: [name, price, stock]
      properties:
        name: { type: string }
        price: { type: integer, minimum: 0 }
        stock: { type: integer, minimum: 0 }
        low_stock_threshold: { type: integer, minimum: 0 }
    TransactionInput:
      type: object
      required: [items, paid_amount]
      properties:
        items:
          type: array
          items:
            type: object
            required: [product_id, quantity]
            properties:
              product_id: { type: string, format: uuid }
              quantity: { type: integer, minimum: 1 }
        paid_amount: { type: integer, minimum: 0 }
    DebtInput:
      type: object
      required: [customer_name, amount]
      properties:
        customer_name: { type: string }
        amount: { type: integer, minimum: 1 }
        due_date: { type: string, format: date }
`,
  schemaSql: `CREATE TABLE users (
  id UUID PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('owner', 'kasir')),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE sessions (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash VARCHAR(255) UNIQUE NOT NULL,
  expires_at TIMESTAMP NOT NULL
);

CREATE TABLE products (
  id UUID PRIMARY KEY,
  name VARCHAR(150) UNIQUE NOT NULL,
  price INTEGER NOT NULL CHECK (price >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 5,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE transactions (
  id UUID PRIMARY KEY,
  cashier_id UUID NOT NULL REFERENCES users(id),
  total INTEGER NOT NULL CHECK (total >= 0),
  paid_amount INTEGER NOT NULL,
  change_amount INTEGER NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'paid',
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE transaction_items (
  id UUID PRIMARY KEY,
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  price INTEGER NOT NULL
);

CREATE TABLE debts (
  id UUID PRIMARY KEY,
  customer_name VARCHAR(150) NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  remaining INTEGER NOT NULL CHECK (remaining >= 0),
  due_date DATE,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE debt_payments (
  id UUID PRIMARY KEY,
  debt_id UUID NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  paid_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  id UUID PRIMARY KEY,
  user_id UUID REFERENCES users(id),
  action VARCHAR(80) NOT NULL,
  entity VARCHAR(80) NOT NULL,
  entity_id UUID,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_products_name ON products (name);
CREATE INDEX idx_transactions_created_at ON transactions (created_at);
CREATE INDEX idx_transaction_items_transaction ON transaction_items (transaction_id);
CREATE INDEX idx_debts_remaining ON debts (remaining);
CREATE INDEX idx_sessions_user ON sessions (user_id);
`,
};

const MOCK_TESTS = [
  {
    path: 'tests/e2e/cashier-flow.spec.ts',
    content: `import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';

test.describe('Alur kasir (FR-001, FR-005, FR-006, FR-007)', () => {
  test('FR-001: kasir dapat login dengan akun demo', async ({ page }) => {
    await page.goto(BASE + '/login');
    await page.getByLabel('Email').fill('kasir@warung.id');
    await page.getByLabel('Kata sandi').fill('Kasir12345!');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL(/\\/cashier/);
  });

  test('FR-005, FR-006, FR-007: transaksi tunai menghitung kembalian dan mengurangi stok', async ({ page }) => {
    await page.goto(BASE + '/login');
    await page.getByLabel('Email').fill('kasir@warung.id');
    await page.getByLabel('Kata sandi').fill('Kasir12345!');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL(/\\/cashier/);
    await page.getByPlaceholder('Cari produk').fill('Indomie');
    await page.getByRole('button', { name: /Indomie/ }).click();
    await page.getByLabel('Nominal bayar').fill('20000');
    await page.getByRole('button', { name: 'Simpan transaksi' }).click();
    await expect(page.getByText(/Transaksi berhasil disimpan/)).toBeVisible();
  });
});
`,
  },
  {
    path: 'tests/e2e/auth-rbac.spec.ts',
    content: `import { test, expect } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:3000';

test.describe('Autentikasi & RBAC (FR-001, FR-010)', () => {
  test('FR-001: login dengan kata sandi salah ditolak', async ({ page }) => {
    await page.goto(BASE + '/login');
    await page.getByLabel('Email').fill('owner@warung.id');
    await page.getByLabel('Kata sandi').fill('salah-total-123');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page.getByText(/tidak valid|salah/i)).toBeVisible();
    await expect(page).toHaveURL(/\\/login/);
  });

  test('FR-010: kasir ditolak saat membuka halaman laporan pemilik', async ({ page }) => {
    await page.goto(BASE + '/login');
    await page.getByLabel('Email').fill('kasir@warung.id');
    await page.getByLabel('Kata sandi').fill('Kasir12345!');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL(/\\/cashier/);
    await page.goto(BASE + '/reports');
    await expect(page.getByText(/akses ditolak|403/i)).toBeVisible();
  });
});
`,
  },
  {
    path: 'tests/api/transactions.test.ts',
    content: `import { describe, it, expect } from 'vitest';

const API = process.env.API_BASE_URL || 'http://localhost:3000/api';

describe('POST /api/transactions (FR-005, FR-006, FR-007)', () => {
  it('FR-006: menolak nominal bayar kurang dari total dengan 422 VALIDATION_ERROR', async () => {
    const login = await fetch(API + '/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kasir@warung.id', password: 'Kasir12345!' }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie') || '';
    const res = await fetch(API + '/transactions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ items: [{ product_id: '11111111-1111-4111-8111-111111111111', quantity: 3 }], paid_amount: 1 }),
    });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(typeof body.error.message).toBe('string');
  });
});
`,
  },
  {
    path: 'tests/unit/debt.test.ts',
    content: `import { describe, it, expect } from 'vitest';

// FR-008 / BR-004: sisa utang = jumlah_utang - total pelunasan.
function remainingDebt(amount: number, payments: number[]): number {
  return amount - payments.reduce((sum, p) => sum + p, 0);
}

describe('Perhitungan sisa utang (FR-008, BR-004)', () => {
  it('utang Rp 50.000 dibayar Rp 20.000 bersisa Rp 30.000', () => {
    expect(remainingDebt(50000, [20000])).toBe(30000);
  });

  it('pelunasan penuh menghasilkan sisa 0', () => {
    expect(remainingDebt(50000, [20000, 30000])).toBe(0);
  });
});
`,
  },
];

function buildReply(system, user) {
  if (/Buat judul pendek/i.test(system)) return 'Aplikasi Kasir Warung';
  if (/pertanyaan klarifikasi paling penting/i.test(system)) return JSON.stringify({ questions: MOCK_QUESTIONS });
  if (/principal engineer & product reviewer/i.test(system)) return JSON.stringify(/PUTARAN REVIEWER: 2/.test(user) ? MOCK_CRITIC_ROUND2 : MOCK_CRITIC);
  if (/Perbaiki PRD berikut berdasarkan catatan reviewer/i.test(system)) {
    const m = user.match(/PRD SAAT INI(?: \(\d+ karakter\))?:\n([\s\S]*?)\n\nCATATAN REVIEWER:\n/);
    const prd = m ? m[1] : MOCK_PRD;
    const round2 = prd.includes('perbaikan otomatis berdasarkan review');
    const lines = prd.split('\n');
    lines.splice(1, 0, '', round2 ? '> Catatan revisi: perbaikan putaran 2' : '> Catatan revisi: perbaikan otomatis berdasarkan review');
    return lines.join('\n');
  }
  if (/QA automation engineer senior/i.test(system)) return JSON.stringify({ files: MOCK_TESTS });
  if (/API & database engineer senior/i.test(system)) return JSON.stringify(MOCK_CONTRACTS);
  if (/editor PRD senior/i.test(system)) {
    const start = user.indexOf('PRD SAAT INI:\n');
    const end = user.indexOf('\n\nINSTRUKSI REVISI:\n');
    const prd = start !== -1 && end !== -1 ? user.slice(start + 'PRD SAAT INI:\n'.length, end) : MOCK_PRD;
    const instruction = end !== -1 ? user.slice(end + '\n\nINSTRUKSI REVISI:\n'.length).trim() : '';
    const lines = prd.split('\n');
    lines.splice(1, 0, '', `> Catatan revisi: ${instruction}`);
    return lines.join('\n');
  }
  if (/Pecah PRD berikut menjadi daftar fitur/i.test(system)) return JSON.stringify({ features: MOCK_FEATURES });
  if (/technical program manager/i.test(system)) return JSON.stringify(MOCK_ROADMAP);
  if (/tech lead/i.test(system)) return JSON.stringify({ tasks: MOCK_TASKS });
  if (/menulis PRD \(Product Requirements Document\) kelas enterprise/i.test(system)) return MOCK_PRD;
  return 'OK';
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); }
    });
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function chunkText(text, size = 48) {
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

async function writeSSE(res, chunks, makeEvent, doneLine = '') {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  for (const chunk of chunks) {
    res.write(makeEvent(chunk));
    if (DELAY > 0) await new Promise((r) => setTimeout(r, DELAY));
  }
  if (doneLine) res.write(doneLine);
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;

  if (req.method === 'GET' && (pathname === '/v1/models' || pathname === '/models')) {
    return sendJson(res, 200, { object: 'list', data: [{ id: 'mock-pro' }, { id: 'mock-fast' }, { id: 'mock-error' }] });
  }

  // Google Gemini (mock)
  if (req.method === 'GET' && (pathname === '/v1beta/models' || pathname === '/models/gemini')) {
    return sendJson(res, 200, { models: [{ name: 'models/gemini-mock' }, { name: 'models/gemini-mock-pro' }] });
  }
  const gemMatch = pathname.match(/^\/v1beta\/models\/([^:]+):(streamGenerateContent|generateContent)$/);
  if (req.method === 'POST' && gemMatch) {
    const body = await readBody(req);
    if (url.searchParams.get('key') === 'bad-key') return sendJson(res, 401, { error: { message: 'Invalid API key (mock).' } });
    if (gemMatch[1] === 'mock-error') return sendJson(res, 500, { error: { message: 'Mock error dari model mock-error' } });
    const system = (body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0] && body.systemInstruction.parts[0].text) || '';
    const contents = Array.isArray(body.contents) ? body.contents : [];
    const last = contents[contents.length - 1] || {};
    const user = (last.parts && last.parts[0] && last.parts[0].text) || '';
    const reply = buildReply(system, user);
    if (gemMatch[2] === 'generateContent') {
      return sendJson(res, 200, { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }] });
    }
    return writeSSE(res, chunkText(reply), (chunk) => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: chunk }] } }] })}\n\n`);
  }

  // Anthropic (mock)
  if (req.method === 'POST' && (pathname === '/v1/messages' || pathname === '/messages')) {
    const body = await readBody(req);
    if (req.headers['x-api-key'] === 'bad-key') return sendJson(res, 401, { type: 'error', error: { type: 'authentication_error', message: 'Invalid API key (mock).' } });
    if (body.model === 'mock-error') return sendJson(res, 500, { type: 'error', error: { type: 'api_error', message: 'Mock error dari model mock-error' } });
    const system = typeof body.system === 'string' ? body.system : '';
    const msgs = Array.isArray(body.messages) ? body.messages : [];
    const userMsgs = msgs.filter((m) => m.role === 'user');
    const last = userMsgs[userMsgs.length - 1] || {};
    const user = typeof last.content === 'string' ? last.content : '';
    const reply = buildReply(system, user);
    if (!body.stream) {
      return sendJson(res, 200, { id: 'msg_mock', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: reply }], stop_reason: 'end_turn' });
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`event: message_start\ndata: ${JSON.stringify({ type: 'message_start', message: { id: 'msg_mock', role: 'assistant', content: [] } })}\n\n`);
    res.write(`event: content_block_start\ndata: ${JSON.stringify({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })}\n\n`);
    for (const chunk of chunkText(reply)) {
      res.write(`event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: chunk } })}\n\n`);
      if (DELAY > 0) await new Promise((r) => setTimeout(r, DELAY));
    }
    res.write(`event: content_block_stop\ndata: ${JSON.stringify({ type: 'content_block_stop', index: 0 })}\n\n`);
    res.write(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop' })}\n\n`);
    res.end();
    return;
  }

  // OpenAI-compatible (mock)
  if (req.method === 'POST' && (pathname === '/v1/chat/completions' || pathname === '/chat/completions')) {
    const body = await readBody(req);
    const auth = req.headers.authorization || '';
    if (auth === 'Bearer bad-key') {
      return sendJson(res, 401, { error: { message: 'Invalid API key (mock).', type: 'invalid_request_error' } });
    }
    if (body.model === 'mock-error') {
      return sendJson(res, 500, { error: { message: 'Mock error dari model mock-error', type: 'server_error' } });
    }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const system = (messages.find((m) => m.role === 'system') || {}).content || '';
    const userMsgs = messages.filter((m) => m.role === 'user');
    const user = (userMsgs[userMsgs.length - 1] || {}).content || '';
    const reply = buildReply(system, user);

    if (!body.stream) {
      return sendJson(res, 200, {
        id: 'mock-' + Date.now(), object: 'chat.completion', model: body.model,
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
      });
    }
    return writeSSE(res, chunkText(reply), (chunk) => `data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: chunk }, finish_reason: null }] })}\n\n`, 'data: [DONE]\n\n');
  }

  sendJson(res, 404, { error: { message: 'Not found (mock).' } });
});

export { MOCK_PRD, MOCK_CONTRACTS, MOCK_TESTS, MOCK_FEATURES, MOCK_TASKS, MOCK_ROADMAP, buildMockEnterprisePrd };

// Hanya jalankan server bila dieksekusi langsung (bukan di-import untuk unit test).
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Mock LLM berjalan di http://127.0.0.1:${PORT}/v1`);
  });
}
