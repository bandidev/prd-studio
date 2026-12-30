// Mock server OpenAI-compatible untuk pengujian E2E PRD Studio (tanpa memanggil LLM sungguhan).
import http from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 4399);
const DELAY = Number(process.env.MOCK_DELAY || 5);

const MOCK_QUESTIONS = [
  { id: 'real-user', question: 'Ceritakan seseorang yang butuh aplikasi ini. Sekarang mereka ngapain buat mencatat penjualan warungnya?', type: 'text', options: [], required: true, suggested: 'Pemilik warung kelontong yang mencatat penjualan dan utang pelanggan di buku tulis, lalu menjumlahkan ulang setiap malam.', basis: 'chat' },
  { id: 'first-win', question: 'Waktu pertama kali buka aplikasi, satu hal apa yang paling penting harus berhasil mereka lakukan sebelum menutup aplikasi?', type: 'single_choice', options: ['Mencatat satu transaksi penjualan', 'Menambah produk & stok', 'Melihat laporan hari ini', 'Mencatat utang pelanggan', 'Melihat daftar stok menipis'], required: true, suggested: 'Mencatat satu transaksi penjualan', basis: 'chat' },
  { id: 'must-have-features', question: 'Dari fitur-fitur ini, mana saja yang wajib ada di versi pertama? (pilih 3)', type: 'multi_choice', options: ['Kasir cepat dengan pencarian produk', 'Manajemen stok otomatis', 'Catatan utang pelanggan', 'Laporan harian & bulanan', 'Ekspor laporan ke Excel/CSV', 'Multi-pengguna & peran'], required: true, suggested: ['Kasir cepat dengan pencarian produk', 'Manajemen stok otomatis', 'Catatan utang pelanggan'], basis: 'chat' },
  { id: 'better-than-now', question: 'Apa hal utama yang bikin aplikasi ini lebih enak daripada cara mereka sekarang (buku tulis)?', type: 'single_choice', options: ['Transaksi lebih cepat', 'Stok berkurang otomatis', 'Laporan langsung jadi', 'Tidak ada hitungan salah', 'Utang pelanggan mudah dilacak'], required: true, suggested: 'Stok berkurang otomatis', basis: 'guess' },
  { id: 'come-back-reason', question: 'Apa yang bikin pemilik warung balik lagi pakai aplikasi ini setiap hari?', type: 'single_choice', options: ['Laporan harian otomatis', 'Stok selalu akurat', 'Daftar utang pelanggan', 'Riwayat transaksi', 'Bisa dipakai beberapa kasir'], required: true, suggested: 'Laporan harian otomatis', basis: 'guess' },
];

const MOCK_FEATURES = [
  {
    name: 'Manajemen Produk',
    summary: 'Kelola daftar produk, harga, dan stok warung.',
    phase: 1,
    spec: '### Tujuan\nMemudahkan pemilik menambah, mengubah, dan mencari produk warung beserta harga dan stoknya.\n\n### Selesai bila\n- Pemilik dapat menambah produk baru dengan nama, harga jual, dan stok awal.\n- Pencarian produk menampilkan hasil saat pengguna mengetik nama produk.\n- Produk dengan stok menipis ditandai jelas di daftar produk.',
    subFeatures: [
      { name: 'Tambah & Edit Produk', summary: 'Form produk dengan validasi harga dan stok.', spec: '### Tujuan\nMenyediakan form untuk menambah dan mengubah data produk.\n\n### Selesai bila\n- Form menolak harga negatif dan nama kosong dengan pesan yang jelas.\n- Perubahan produk langsung terlihat di daftar produk.' },
      { name: 'Peringatan Stok Menipis', summary: 'Tandai produk yang stoknya di bawah ambang batas.', spec: '### Tujuan\nMemberi tahu pemilik saat stok produk perlu segera diisi ulang.\n\n### Selesai bila\n- Produk dengan stok di bawah ambang batas tampil dengan badge peringatan.\n- Ambang batas dapat diatur per produk.' },
    ],
  },
  {
    name: 'Kasir Cepat',
    summary: 'Catat transaksi penjualan dengan cepat.',
    phase: 1,
    spec: '### Tujuan\nMemungkinkan kasir mencatat transaksi penjualan dalam waktu kurang dari 15 detik.\n\n### Selesai bila\n- Kasir dapat mencari produk dan menambahkannya ke keranjang.\n- Total belanja dihitung otomatis dan pembayaran tunai menghitung kembalian.\n- Stok produk berkurang otomatis setelah transaksi tersimpan.',
    subFeatures: [
      { name: 'Keranjang Belanja', summary: 'Daftar item transaksi yang bisa diubah jumlahnya.', spec: '### Tujuan\nMenampung item yang dipilih kasir sebelum pembayaran.\n\n### Selesai bila\n- Kasir dapat menambah, mengurangi, dan menghapus item dari keranjang.\n- Total harga diperbarui otomatis setiap perubahan item.' },
    ],
  },
  {
    name: 'Catatan Utang Pelanggan',
    summary: 'Catat utang pelanggan dan pelunasannya.',
    phase: 2,
    spec: '### Tujuan\nMembantu pemilik mencatat utang pelanggan dan mengetahui sisa utang yang belum dibayar.\n\n### Selesai bila\n- Pemilik dapat mencatat utang baru untuk pelanggan terdaftar.\n- Pelunasan sebagian atau penuh mengurangi saldo utang.\n- Daftar utang menampilkan sisa utang dan tanggal jatuh tempo.',
    subFeatures: [],
  },
  {
    name: 'Laporan Penjualan',
    summary: 'Ringkasan penjualan harian dan bulanan.',
    phase: 3,
    spec: '### Tujuan\nMemberi pemilik gambaran pemasukan dan produk terlaris.\n\n### Selesai bila\n- Laporan harian menampilkan total penjualan dan jumlah transaksi.\n- Laporan bulanan menampilkan tren penjualan per hari.\n- Pemilik dapat memilih rentang tanggal laporan.',
    subFeatures: [],
  },
];

const MOCK_ROADMAP = {
  phases: [
    { name: 'Fase 1 — Fondasi & Kasir', goal: 'Warung bisa mencatat produk dan transaksi penjualan.', features: ['Manajemen Produk', 'Kasir Cepat'], deliverables: ['Skema database produk & transaksi', 'Halaman kasir yang bisa dipakai'], exitCriteria: ['Satu transaksi selesai < 15 detik', 'Stok berkurang otomatis'] },
    { name: 'Fase 2 — Utang Pelanggan', goal: 'Pemilik bisa melacak utang pelanggan.', features: ['Catatan Utang Pelanggan'], deliverables: ['Fitur utang & pelunasan'], exitCriteria: ['Saldo utang pelanggan akurat'] },
    { name: 'Fase 3 — Laporan', goal: 'Pemilik mendapat laporan penjualan.', features: ['Laporan Penjualan'], deliverables: ['Laporan harian & bulanan'], exitCriteria: ['Laporan cocok dengan total transaksi'] },
  ],
  stages: [
    { name: 'Tahap 1 — MVP Kasir', description: 'Fokus mencatat transaksi dan stok.', phases: [1] },
    { name: 'Tahap 2 — Pelanggan & Laporan', description: 'Utang pelanggan dan laporan penjualan.', phases: [2, 3] },
  ],
};

const MOCK_TASKS = [
  { feature: 'Manajemen Produk', title: 'Buat skema database untuk produk', description: 'Tabel products dengan harga dan stok.', layer: 'database', priority: 'high' },
  { feature: 'Manajemen Produk', title: 'Buat API endpoint daftar produk', description: 'GET /products dengan pencarian nama.', layer: 'backend', priority: 'high' },
  { feature: 'Manajemen Produk', title: 'Buat layout halaman daftar produk', description: 'Tabel produk dengan kolom harga & stok.', layer: 'frontend', priority: 'high' },
  { feature: 'Tambah & Edit Produk', title: 'Implementasi form tambah dan edit produk', description: 'Validasi nama, harga, stok.', layer: 'frontend', priority: 'high' },
  { feature: 'Kasir Cepat', title: 'Buat skema database untuk transaksi', description: 'Tabel transactions & transaction_items.', layer: 'database', priority: 'high' },
  { feature: 'Kasir Cepat', title: 'Buat API endpoint pembuatan transaksi', description: 'POST /transactions mengurangi stok.', layer: 'backend', priority: 'high' },
  { feature: 'Keranjang Belanja', title: 'Implementasi keranjang belanja di halaman kasir', description: 'Tambah, kurangi, dan hapus item.', layer: 'frontend', priority: 'high' },
  { feature: 'Catatan Utang Pelanggan', title: 'Buat API endpoint utang pelanggan', description: 'CRUD utang dan pelunasan.', layer: 'backend', priority: 'medium' },
  { feature: 'Catatan Utang Pelanggan', title: 'Buat layout halaman utang pelanggan', description: 'Daftar pelanggan dengan saldo utang.', layer: 'frontend', priority: 'medium' },
  { feature: 'Laporan Penjualan', title: 'Buat API endpoint laporan penjualan', description: 'Ringkasan harian dan bulanan.', layer: 'backend', priority: 'medium' },
  { feature: 'Laporan Penjualan', title: 'Buat halaman laporan penjualan', description: 'Kartu total dan tabel transaksi.', layer: 'frontend', priority: 'medium' },
  { feature: 'Tidak Ada Fitur Ini', title: 'Task dengan fitur tak dikenal', description: 'Harus masuk grup Umum.', layer: 'other', priority: 'low' },
];

const MOCK_PRD = `# PRD — Project Requirements Document

## 1. Overview

Aplikasi Kasir Warung adalah aplikasi web mobile-first untuk warung kelontong yang membantu pemilik mencatat penjualan, mengelola stok, mencatat utang pelanggan, dan melihat laporan harian dalam satu tempat. Saat ini pencatatan dilakukan di buku tulis sehingga rawan selisih hitungan, stok tidak diketahui secara real-time, dan utang pelanggan mudah terlupa.

Aplikasi ini menyelesaikan masalah tersebut dengan alur kasir yang cepat, pengurangan stok otomatis, buku utang digital, dan laporan penjualan yang langsung jadi. Pemilik warung mendapat gambaran pemasukan harian tanpa harus menjumlah ulang catatan manual.

Tujuan utama aplikasi:
- Mencatat satu transaksi penjualan dalam waktu kurang dari 15 detik.
- Menjaga akurasi stok dengan pengurangan otomatis setiap transaksi.
- Menyediakan daftar utang pelanggan yang mudah dilacak dan dilunasi.
- Menyajikan laporan harian dan bulanan yang akurat.

## 2. Requirements

**Kebutuhan Fungsional**
- Pemilik dapat mendaftar dan masuk menggunakan email dan kata sandi.
- Pemilik dapat menambah, mengubah, dan menonaktifkan produk beserta harga jual dan stok.
- Kasir dapat mencari produk berdasarkan nama dan menambahkannya ke keranjang.
- Kasir dapat mengubah jumlah item, menghapus item, dan melihat total belanja otomatis.
- Sistem menghitung kembalian untuk pembayaran tunai.
- Stok produk berkurang otomatis setelah transaksi tersimpan.
- Pemilik dapat mencatat utang pelanggan dan mencatat pelunasan sebagian atau penuh.
- Pemilik dapat melihat laporan penjualan harian dan bulanan berdasarkan rentang tanggal.
- Produk dengan stok di bawah ambang batas ditandai di daftar produk.

**Kebutuhan Non-Fungsional**
- Antarmuka responsif dan nyaman dipakai di ponsel maupun desktop.
- Validasi input dilakukan di frontend dan backend.
- Data transaksi dan stok konsisten meskipun beberapa transaksi terjadi berdekatan.
- Waktu menggunakan zona waktu Asia/Jakarta.
- Kata sandi disimpan dalam bentuk hash dan akses dilindungi autentikasi.

**Ruang Lingkup MVP**
- Manajemen produk, kasir cepat, pengurangan stok otomatis, utang pelanggan, dan laporan harian.

**Batasan & Asumsi**
- Aplikasi ditujukan untuk satu warung dalam satu perangkat utama.
- Pembayaran non-tunai dicatat manual tanpa integrasi payment gateway pada versi pertama.

## 3. Core Features

### Fase 1 — Fondasi & Kasir
- **Manajemen Produk & Stok**: pemilik dapat menambah, mengubah, dan mencari produk dengan harga jual, stok, serta ambang batas stok menipis. Data yang terlibat: produk, kategori, stok. \`[high]\`
- **Kasir Cepat**: kasir mencari produk, memasukkannya ke keranjang, memilih metode pembayaran tunai, dan sistem menghitung total serta kembalian. \`[high]\`

### Fase 2 — Pelanggan & Laporan
- **Catatan Utang Pelanggan**: pemilik mencatat utang baru, pelunasan sebagian atau penuh, dan melihat sisa utang beserta jatuh tempo. \`[medium]\`
- **Laporan Harian & Bulanan**: ringkasan total penjualan, jumlah transaksi, dan produk terlaris berdasarkan rentang tanggal. \`[medium]\`

### Fase 3 — Penyempurnaan
- **Multi Pengguna & Peran**: pemilik dapat menambahkan akun kasir dengan akses terbatas pada halaman kasir. \`[low]\`

## 4. User Flow

**Alur Pemilik Warung**
1. Pemilik mendaftar dan masuk ke aplikasi.
2. Pemilik menambahkan produk beserta harga dan stok awal.
3. Pemilik membuka laporan harian untuk melihat total penjualan.
4. Pemilik mencatat utang pelanggan baru saat pelanggan berutang.
5. Pemilik mencatat pelunasan saat pelanggan membayar utang.

**Alur Kasir**
1. Kasir membuka halaman kasir.
2. Kasir mencari produk dan menambahkannya ke keranjang.
3. Kasir mengubah jumlah item bila perlu.
4. Kasir memilih pembayaran tunai dan memasukkan nominal uang.
5. Sistem menampilkan total dan kembalian, lalu menyimpan transaksi.
6. Jika nominal kurang, transaksi ditolak dan kasir diminta memasukkan nominal yang cukup.

## 5. Architecture

Aplikasi terdiri dari frontend React (Vite) yang berkomunikasi dengan backend Node.js melalui API REST. Backend menyimpan data ke PostgreSQL dan seluruh komponen dijalankan menggunakan Docker.

Modul utama backend:
- **Auth**: registrasi, login, dan pembatasan akses.
- **Products**: pengelolaan produk, harga, stok, dan ambang batas stok.
- **Transactions**: pembuatan transaksi, perhitungan total dan kembalian, pengurangan stok.
- **Debts**: pencatatan utang pelanggan dan pelunasan.
- **Reports**: agregasi laporan harian dan bulanan.

\`\`\`mermaid
sequenceDiagram
    actor K as Kasir
    participant FE as Web App (React)
    participant API as Backend API (Node.js)
    participant DB as PostgreSQL
    K->>FE: Pilih produk & buat transaksi
    FE->>API: POST /transactions
    API->>DB: Simpan transaksi & kurangi stok
    DB-->>API: OK
    API-->>FE: Struk & total
\`\`\`

## 6. Database Schema

- **users**: menyimpan data pengguna aplikasi.
  - \`id\` (uuid, primary key)
  - \`name\` (varchar)
  - \`email\` (varchar, unique)
  - \`password_hash\` (varchar)
  - \`created_at\` (timestamp)

- **products**: menyimpan data produk warung.
  - \`id\` (uuid, primary key)
  - \`name\` (varchar)
  - \`price\` (integer)
  - \`stock\` (integer)
  - \`low_stock_threshold\` (integer)
  - \`created_at\` (timestamp)

- **transactions**: menyimpan transaksi penjualan.
  - \`id\` (uuid, primary key)
  - \`user_id\` (uuid, foreign key ke users)
  - \`total\` (integer)
  - \`paid_amount\` (integer)
  - \`change_amount\` (integer)
  - \`created_at\` (timestamp)

- **transaction_items**: menyimpan item pada tiap transaksi.
  - \`id\` (uuid, primary key)
  - \`transaction_id\` (uuid, foreign key ke transactions)
  - \`product_id\` (uuid, foreign key ke products)
  - \`quantity\` (integer)
  - \`price\` (integer)

- **debts**: menyimpan utang pelanggan.
  - \`id\` (uuid, primary key)
  - \`customer_name\` (varchar)
  - \`amount\` (integer)
  - \`remaining\` (integer)
  - \`due_date\` (date)
  - \`created_at\` (timestamp)

| Tabel | Fungsi |
| --- | --- |
| users | Akun pemilik dan kasir |
| products | Produk, harga, dan stok |
| transactions | Transaksi penjualan |
| transaction_items | Detail item transaksi |
| debts | Utang pelanggan |

## 7. Tech Stack

- **Frontend**: React (Vite)
- **Backend**: Node.js (Express/Fastify)
- **Database**: PostgreSQL
- **Deployment**: Docker
- **Library pendukung**: Drizzle ORM untuk query database, Zod untuk validasi input, dan Tailwind CSS untuk styling.
`;

function buildReply(system, user) {
  if (/Buat judul pendek/i.test(system)) return 'Aplikasi Kasir Warung';
  if (/pertanyaan klarifikasi paling penting/i.test(system)) return JSON.stringify({ questions: MOCK_QUESTIONS });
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
  if (/menulis PRD \(Product Requirements Document\)/i.test(system)) return MOCK_PRD;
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

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Mock LLM (OpenAI-compatible) berjalan di http://127.0.0.1:${PORT}/v1`);
});
