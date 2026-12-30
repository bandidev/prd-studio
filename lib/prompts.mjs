// Prompt & konstanta yang merekonstruksi alur pembuatan PRD BikinPakeAI:
// ide → pertanyaan klarifikasi → tech stack → PRD (7 bagian) → fitur + spesifikasi → roadmap → task.
import { stackLabels, labelFor, EXPERIENCE_OPTIONS, BUDGET_OPTIONS } from './options.mjs';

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

/* ---------------- PRD ---------------- */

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

  const system = `Kamu adalah senior product manager dan software architect yang menulis PRD (Product Requirements Document) siap eksekusi untuk developer.

Tulis PRD LENGKAP dalam Markdown berdasarkan ide, jawaban pertanyaan, preferensi tech stack, dan catatan pengguna. Balas HANYA dokumen Markdown (tanpa kalimat pembuka/penutup, tanpa code fence).

Struktur wajib — pertahankan urutan dan heading utama PERSIS seperti ini:

# PRD — Project Requirements Document

## 1. Overview
Jelaskan aplikasi dalam 2–3 paragraf: apa yang dibangun, masalah yang diselesaikan, siapa penggunanya, dan nilai utamanya. Lalu tulis "Tujuan utama aplikasi:" diikuti 3–5 bullet tujuan yang terukur.

## 2. Requirements
**Kebutuhan Fungsional** — daftar bullet lengkap dan spesifik tentang apa yang harus bisa dilakukan aplikasi (minimal 10 poin, mencakup semua peran pengguna).
**Kebutuhan Non-Fungsional** — performa, keamanan, otorisasi, konsistensi data, zona waktu, responsivitas, validasi, deployment.
**Ruang Lingkup MVP** — apa yang masuk versi pertama.
**Batasan & Asumsi** — asumsi teknis/bisnis yang diambil.

## 3. Core Features
Kelompokkan fitur per fase pengembangan: "### Fase 1 — <nama fase>", "### Fase 2 — ...", dst (3–5 fase).
Di tiap fase, tulis fitur utama dengan format bullet tebal:
- **Nama Fitur**: deskripsi perilaku, aturan bisnis penting, dan data yang terlibat. Tambahkan prioritas \`[high]\`/\`[medium]\`/\`[low]\` di akhir bila perlu.
Sertakan juga fitur pendukung (autentikasi/peran, pengaturan, operasional) di fase yang sesuai.

## 4. User Flow
Tulis alur utama per peran pengguna dengan heading tebal ("**Alur ...**") dan langkah bernomor 1..n. Minimal alur utama pengguna + alur admin/pengelola. Sebutkan kondisi gagal/edge case penting.

## 5. Architecture
Gambaran arsitektur (frontend, backend/API, database, layanan eksternal), daftar modul utama backend dengan bullet tebal, keputusan teknis penting, dan deployment. Sertakan diagram alur utama dalam blok kode \`\`\`mermaid (sequenceDiagram) bila membantu.

## 6. Database Schema
Daftar tabel utama. Untuk tiap tabel gunakan bullet tebal "**nama_tabel**: deskripsi singkat" lalu sub-bullet kolom: \`nama_kolom\` (tipe, constraint/keterangan). Sertakan primary key, foreign key, dan kolom timestamp. Minimal 5 tabel yang konsisten dengan fitur.

## 7. Tech Stack
- **Frontend**: ...
- **Backend**: ...
- **Database**: ...
- **Deployment**: ...
- Plus library/layanan pendukung penting dan alasan singkat.

Aturan isi:
- Bahasa: ${lang}. Heading utama (1–7) dan judul "PRD — Project Requirements Document" tetap persis dalam bahasa Inggris seperti di atas.
- Gunakan jawaban pertanyaan pengguna sebagai sumber kebenaran; jangan mengarang fitur yang bertentangan dengan jawaban.
- Jika tech stack "ai-pilih", pilih stack paling cocok dan tulis di bagian 7.
- Konsisten antar bagian (fitur di Core Features harus muncul di Requirements/User Flow/Architecture/Database).
- Panjang 8.000–16.000 karakter. Padat, konkret, tanpa basa-basi.
- Gunakan Markdown: heading, bullet, bold, tabel atau blok kode hanya bila perlu.`;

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

Tulis PRD lengkapnya sekarang, mulai dengan "# PRD — Project Requirements Document".`;

  return { system, messages: [{ role: 'user', content: user }] };
}

/* ---------------- Revisi PRD ---------------- */

export function reviseMessages(project, currentPrd, instruction) {
  return {
    system: `Kamu adalah editor PRD senior. Revisi PRD berikut sesuai instruksi pengguna. Pertahankan struktur utama (judul "# PRD — Project Requirements Document" dan bagian bernomor 1. Overview sampai 7. Tech Stack) serta konsistensi antar bagian. Balas HANYA PRD lengkap hasil revisi dalam Markdown, tanpa penjelasan tambahan.`,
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
{"features":[{"name":"...","summary":"satu kalimat","phase":1,"spec":"### Tujuan\\n...\\n\\n### Selesai bila\\n- ...","subFeatures":[{"name":"...","summary":"...","spec":"### Tujuan\\n...\\n\\n### Selesai bila\\n- ..."}]}]}

Aturan:
- Buat 4–8 fitur utama (root) yang mencakup seluruh Core Features di PRD, dikelompokkan ke fase 1–5 (angka phase 1..5; fase awal paling inti).
- Tiap fitur utama boleh punya 0–4 sub-fitur (subFeatures) untuk merinci bagian pentingnya.
- name: 2–5 kata, Title Case, dalam ${lang} (istilah teknis umum boleh tetap).
- summary: satu kalimat padat.
- spec fitur utama: 300–1200 karakter; spec sub-fitur: 150–700 karakter. Gunakan format PERSIS:
  ### Tujuan
  <1–2 kalimat tujuan>

  ### Selesai bila
  - <kriteria selesai yang bisa diuji, 3–6 poin, spesifik dan terukur>
- Jangan memasukkan fitur sistem umum seperti "Prototipe", "Implementasi", "Testing"; fitur produk seperti autentikasi/pengaturan boleh bila ada di PRD.
- Jangan mengarang fitur yang tidak ada di PRD; boleh merinci yang tersirat.
- Semua teks dalam ${lang}, kecuali heading "### Tujuan" dan "### Selesai bila" tetap persis.`,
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
- phases: 3–5 fase berurutan; tiap fase berisi 1–4 fitur dari daftar (pakai nama fitur PERSIS), 2–4 deliverables, 2–4 exitCriteria yang terukur. Fase pertama harus fondasi/MVP yang bisa dipakai.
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
