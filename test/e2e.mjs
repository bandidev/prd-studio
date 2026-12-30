// E2E PRD Studio (Execution-Ready): server lokal + mock LLM + Chrome/Edge headless via CDP.
// Jalankan: npm test   (atau: node test/e2e.mjs)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_PORT = Number(process.env.E2E_APP_PORT || 4311);
const MOCK_PORT = Number(process.env.E2E_MOCK_PORT || 4398);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 9336);
const APP = `http://127.0.0.1:${APP_PORT}`;

const runDir = path.join(ROOT, 'test', 'tmp', `e2e-${Date.now()}`);
const dataDir = path.join(runDir, 'data');
const configPath = path.join(runDir, 'config.json');
const downloadDir = path.join(runDir, 'downloads');
const profileDir = path.join(runDir, 'profile');
for (const d of [dataDir, downloadDir, profileDir]) fs.mkdirSync(d, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : null,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

async function waitHttp(url, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* retry */ }
    await sleep(150);
  }
  return false;
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) this.events.push(msg);
    });
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP websocket error')), { once: true });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) {
      const desc = (r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text;
      throw new Error('eval exception: ' + String(desc).slice(0, 500));
    }
    return r.result ? r.result.value : undefined;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 190) : ''}`);
}

let appProc = null;
let mockProc = null;
let chromeProc = null;
let cdp = null;
let exitCode = 1;

const PRD_HEADINGS = [
  '# PRD — Project Requirements Document', '## 1. Overview', '## 2. Requirements', '## 3. Core Features', '## 4. User Flow',
  '## 5. Architecture', '## 6. Database Schema', '## 7. Tech Stack', '## 8. API Contract', '## 9. RBAC & State Machine',
  '## 10. Non-Functional & Operasional', '## 11. Security & Compliance', '## 12. UI/UX Spec', '## 13. Testing & Definition of Done',
  '## 14. Data Awal & Analytics', '## 15. Out of Scope, Asumsi, Glossary & Open Questions',
];

async function main() {
  const browserPath = findBrowser();
  if (!browserPath) throw new Error('Chrome/Edge tidak ditemukan. Set CHROME_PATH.');

  mockProc = spawn(process.execPath, [path.join(ROOT, 'test', 'mock-llm.mjs')], {
    cwd: ROOT, env: { ...process.env, MOCK_PORT: String(MOCK_PORT), MOCK_DELAY: '4' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  appProc = spawn(process.execPath, [path.join(ROOT, 'server.mjs')], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(APP_PORT), PRD_STUDIO_DATA_DIR: dataDir, PRD_STUDIO_CONFIG_PATH: configPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let appErr = '';
  appProc.stderr.on('data', (d) => { appErr += d.toString(); });

  if (!(await waitHttp(`${APP}/api/health`))) throw new Error('Server PRD Studio tidak siap. ' + appErr.slice(0, 300));
  if (!(await waitHttp(`http://127.0.0.1:${MOCK_PORT}/v1/models`))) throw new Error('Mock LLM tidak siap.');

  chromeProc = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profileDir}`, `--remote-debugging-port=${CDP_PORT}`, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  if (!(await waitHttp(`http://127.0.0.1:${CDP_PORT}/json/version`))) throw new Error('Chrome DevTools tidak siap.');

  const target = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(APP + '/')}`, { method: 'PUT' })).json();
  cdp = new CDP(target.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  try { await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true }); } catch { /* ignore */ }
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });

  const ev = (code) => cdp.eval(`(async () => { ${code} })()`);
  const waitUntil = async (expr, timeout = 25000, label = '') => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await cdp.eval(`Boolean(${expr})`)) return true; } catch { /* retry */ }
      await sleep(120);
    }
    throw new Error(`waitUntil timeout${label ? ' (' + label + ')' : ''}: ${expr}`);
  };
  const shot = async (name) => {
    try {
      const s = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(ROOT, 'test', 'screens', name), Buffer.from(s.data, 'base64'));
    } catch { /* ignore */ }
  };
  const waitFile = async (name, timeout = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const f = path.join(downloadDir, name);
      if (fs.existsSync(f) && fs.statSync(f).size > 0) { await sleep(200); return f; }
      await sleep(150);
    }
    return null;
  };
  const installHelpers = () => ev(`
    window.__t = {
      btn(label, root) { const scope = root || document; const b = [...scope.querySelectorAll('button')].find(x => x.textContent.trim().includes(label)); if (!b) throw new Error('Tombol tidak ditemukan: ' + label); b.click(); return true; },
      set(sel, value) {
        const el = document.querySelector(sel); if (!el) throw new Error('Elemen tidak ditemukan: ' + sel);
        const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : (el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype);
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
        el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
        return true;
      },
      toast() { return document.getElementById('toast')?.textContent || ''; },
      text(sel) { return document.querySelector(sel)?.textContent ?? null; },
      chipTexts(sel) { return [...document.querySelectorAll(sel || '.chip')].map(n => n.textContent.trim()); },
      step(label) { const b = [...document.querySelectorAll('.step-btn')].find(x => x.textContent.includes(label)); if (!b) throw new Error('Step tidak ditemukan: ' + label); b.click(); return true; },
    };
    return true;
  `);

  await waitUntil(`document.querySelector('.hero')`, 15000, 'dashboard');
  await installHelpers();

  /* ---------- 1. Dashboard awal ---------- */
  const dash0 = await cdp.eval(`({ chip: document.getElementById('llm-chip').textContent, cards: document.querySelectorAll('.project-card').length, empty: document.querySelector('.empty-block strong')?.textContent, heroHint: document.querySelector('.hero-hint')?.textContent })`);
  check('dasbor awal: kosong & LLM belum diatur', dash0.cards === 0 && dash0.chip === 'LLM belum diatur' && /Belum ada proyek/.test(dash0.empty || '') && /LLM belum diatur/.test(dash0.heroHint || ''), dash0);
  await shot('e2e-01-dashboard-empty.png');

  /* ---------- 2. Pengaturan LLM ---------- */
  await cdp.eval(`location.hash = '#/settings'`);
  await waitUntil(`document.querySelector('#set-provider')`, 10000, 'settings');
  const set0 = await cdp.eval(`({ providers: [...document.querySelectorAll('#set-provider option')].map(o => o.textContent), keyPh: document.getElementById('set-apikey').placeholder, presets: [...document.querySelectorAll('.preset-chip')].map(b => b.textContent) })`);
  check('pengaturan: 3 provider, placeholder API key, 3 preset temperature', set0.providers.length === 3 && /Masukkan API key/.test(set0.keyPh) && set0.presets.length === 3, { presets: set0.presets });
  await ev(`
    __t.set('#set-baseurl', 'http://127.0.0.1:${MOCK_PORT}/v1');
    __t.set('#set-apikey', 'test-key');
    __t.btn('Ambil daftar model');
    return true;
  `);
  await waitUntil(`document.querySelectorAll('#model-options option').length === 3`, 10000, 'daftar model');
  await ev(`__t.set('#set-model', 'mock-pro'); __t.btn('Presisi'); return true;`);
  await waitUntil(`document.getElementById('set-temp').value === '0.2'`, 3000, 'preset temperature');
  const presetActive = await cdp.eval(`[...document.querySelectorAll('.preset-chip.active')].map(b => b.textContent)`);
  check('preset temperature "Presisi (0.2)" mengisi input & aktif', presetActive.length === 1 && /0\.2/.test(presetActive[0]), presetActive);
  await ev(`__t.btn('Tes koneksi'); return true;`);
  await waitUntil(`document.querySelector('.notice.ok')`, 10000, 'tes koneksi');
  const testOk = await cdp.eval(`document.querySelector('.notice.ok')?.textContent || ''`);
  check('tes koneksi berhasil (balasan OK)', /Koneksi berhasil/.test(testOk) && /OK/.test(testOk), testOk);
  await ev(`__t.set('#set-apikey', 'bad-key'); __t.btn('Tes koneksi'); return true;`);
  await waitUntil(`document.querySelector('.notice.err')`, 10000, 'tes koneksi gagal');
  const testErr = await cdp.eval(`document.querySelector('.notice.err')?.textContent || ''`);
  check('tes koneksi dengan API key salah → pesan error jelas', /Invalid API key/.test(testErr), testErr.slice(0, 80));
  await ev(`__t.set('#set-apikey', 'test-key'); __t.btn('Simpan pengaturan'); return true;`);
  await waitUntil(`document.getElementById('llm-chip').textContent === 'mock-pro'`, 10000, 'simpan config');
  const savedCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  check('config tersimpan di config.json lokal (temperature 0.2)', savedCfg.baseUrl === `http://127.0.0.1:${MOCK_PORT}/v1` && savedCfg.model === 'mock-pro' && savedCfg.apiKey === 'test-key' && savedCfg.temperature === 0.2, { baseUrl: savedCfg.baseUrl, model: savedCfg.model, temp: savedCfg.temperature });
  const keyPhAfter = await cdp.eval(`document.getElementById('set-apikey').placeholder`);
  check('API key tidak ditampilkan ulang di form', /tersimpan/.test(keyPhAfter), keyPhAfter);
  await shot('e2e-02-settings.png');

  /* ---------- 3. Buat proyek → pertanyaan otomatis ---------- */
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('#hero-idea')`, 10000, 'hero');
  await ev(`
    __t.set('#hero-idea', 'Aplikasi kasir sederhana untuk warung kelontong: catat penjualan, stok, dan utang pelanggan');
    __t.btn('Mulai buat PRD');
    return true;
  `);
  await waitUntil(`location.hash.startsWith('#/project/')`, 10000, 'navigasi proyek');
  await waitUntil(`document.querySelectorAll('.question-card').length === 5`, 25000, 'pertanyaan');
  const q1 = await cdp.eval(`({
    title: document.querySelector('.project-title-row h1')?.textContent,
    active: document.querySelector('.step-btn.active')?.textContent,
    cards: document.querySelectorAll('.question-card').length,
    textareas: document.querySelectorAll('.question-card textarea').length,
    selects: document.querySelectorAll('.question-card select').length,
    checks: document.querySelectorAll('.question-card input[type=checkbox]').length,
    checked: document.querySelectorAll('.question-card input[type=checkbox]:checked').length,
    firstValue: document.querySelector('.question-card textarea')?.value.slice(0, 40),
    steps: document.querySelectorAll('.step-btn').length,
  })`);
  check('proyek dibuat: judul otomatis + 5 pertanyaan + 8 langkah', q1.title === 'Aplikasi Kasir Warung' && q1.cards === 5 && /2Pertanyaan/.test(q1.active || '') && q1.steps === 8, { title: q1.title, active: q1.active, steps: q1.steps });
  check('form pertanyaan sesuai tipe (1 teks, 3 pilih satu, 1 multi)', q1.textareas === 1 && q1.selects === 3 && q1.checks === 6 && q1.checked === 3, q1);
  check('saran jawaban sudah terisi', /Pemilik warung kelontong/.test(q1.firstValue || ''), q1.firstValue);
  await shot('e2e-03-questions.png');

  await ev(`
    const ta = document.querySelector('.question-card textarea');
    ta.value = ta.value + ' (diedit e2e)';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const cbs = [...document.querySelectorAll('.question-card input[type=checkbox]')];
    cbs.find(c => c.closest('label').textContent.includes('Ekspor laporan')).click();
    return true;
  `);
  const checkedAfter = await cdp.eval(`document.querySelectorAll('.question-card input[type=checkbox]:checked').length`);
  check('jawaban bisa diedit & multi-choice bisa ditambah', checkedAfter === 4, { checkedAfter });
  await ev(`__t.btn('Lanjut ke tech stack'); return true;`);
  await waitUntil(`document.querySelector('select[aria-label="Backend"]')`, 10000, 'step 3');
  const step3 = await cdp.eval(`({ active: document.querySelector('.step-btn.active')?.textContent, strict: document.getElementById('strict-mode')?.checked, fields: [...document.querySelectorAll('.step-card select')].map(s => s.getAttribute('aria-label')) })`);
  check('langkah 3: tech stack + preferensi + mode ketat aktif default', /3Tech Stack/.test(step3.active || '') && step3.strict === true && step3.fields.length >= 6, { strict: step3.strict, fields: step3.fields.length });

  /* ---------- 4. Tech stack → PRD mode ketat (draft → critic → revisi) ---------- */
  await ev(`
    __t.set('select[aria-label="Backend"]', 'nodejs');
    __t.set('select[aria-label="Database"]', 'postgresql');
    __t.set('select[aria-label="Deployment"]', 'docker');
    __t.set('select[aria-label="Pengalaman"]', 'intermediate');
    __t.set('select[aria-label="Budget"]', 'Belum tahu');
    __t.set('textarea[aria-label="Catatan tambahan"]', 'Utamakan tampilan sederhana untuk layar ponsel.');
    window.__seen = { stream: false, critic: false, revisePhase: false };
    const obs = new MutationObserver(() => {
      if (document.getElementById('stream-pre')) window.__seen.stream = true;
      const c = document.getElementById('stream-critic');
      if (c && !c.classList.contains('hidden') && c.textContent) window.__seen.critic = true;
      const t = document.getElementById('stream-title-text');
      if (t && /Memperbaiki/.test(t.textContent)) window.__seen.revisePhase = true;
    });
    obs.observe(document.getElementById('app'), { childList: true, subtree: true, characterData: true, attributes: true });
    __t.btn('Simpan & buat PRD');
    return true;
  `);
  await waitUntil(`document.querySelector('#prd-textarea')`, 60000, 'PRD selesai streaming');
  const prd1 = await cdp.eval(`({
    seen: window.__seen,
    len: document.getElementById('prd-textarea').value.length,
    content: document.getElementById('prd-textarea').value,
    versions: [...document.querySelectorAll('select[aria-label="Pilih versi PRD"] option')].map(o => o.textContent),
    toast: __t.toast(),
    chat: [...document.querySelectorAll('.chat-log li')].map(n => n.textContent),
  })`);
  check('streaming 3 fase terlihat: draft → reviewer → revisi', prd1.seen.stream && prd1.seen.critic && prd1.seen.revisePhase, prd1.seen);
  check('PRD 15 bagian lengkap + hasil revisi reviewer', PRD_HEADINGS.every((h) => prd1.content.includes(h)) && prd1.content.includes('> Catatan revisi: perbaikan otomatis berdasarkan review') && prd1.len > 15000, { len: prd1.len });
  check('PRD tersimpan sebagai versi 1 (mode ketat)', prd1.versions.length === 1 && /Versi 1 \(terbaru\).*mode ketat/.test(prd1.versions[0]) && /versi 1/.test(prd1.toast), { version: prd1.versions[0], toast: prd1.toast });
  check('catatan reviewer 2 putaran tercatat di riwayat', prd1.chat.some((c) => /Reviewer putaran 1\/2: skor 86/.test(c)) && prd1.chat.some((c) => /putaran 2\/2: skor 88/.test(c)) && prd1.chat.some((c) => /diperbaiki otomatis \(2 revisi\)/.test(c)), prd1.chat);
  await waitUntil(`document.querySelector('.readiness-score')`, 15000, 'readiness PRD');
  const ready1 = await cdp.eval(`({ score: document.querySelector('.readiness-score')?.textContent, badge: document.querySelector('.readiness-card .badge')?.textContent, label: document.querySelector('.readiness-title .faint')?.textContent || '' })`);
  check('panel kesiapan (tahap PRD): skor 100 & SIAP', ready1.score === '100' && ready1.badge === 'SIAP', ready1);
  await ev(`__t.btn('Lihat detail'); return true;`);
  await sleep(150);
  const detail1 = await cdp.eval(`({ cats: document.querySelectorAll('.readiness-cat').length, checks: document.querySelectorAll('.rc-checks li').length })`);
  check('detail kesiapan menampilkan 11 kategori & pemeriksaan', detail1.cats === 11 && detail1.checks > 40, detail1);
  await ev(`__t.btn('Sembunyikan detail'); return true;`);
  const projAfterPrd = (await (await fetch(`${APP}/api/projects`)).json()).projects[0];
  const full1 = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}`)).json()).project;
  check('data proyek tersimpan di server lokal', full1.techStack.backend === 'nodejs' && full1.techStack.database === 'postgresql' && full1.techStack.deployment === 'docker' && full1.documents.length === 1 && full1.questionAnswers.answers['real-user'].includes('(diedit e2e)') && full1.strictMode === true, { stack: full1.techStack, docs: full1.documents.length });
  check('jawaban multi-choice tersimpan 4 pilihan', Array.isArray(full1.questionAnswers.answers['must-have-features']) && full1.questionAnswers.answers['must-have-features'].length === 4, full1.questionAnswers.answers['must-have-features']);
  const reviewMeta = full1.prdReview;
  check('loop reviewer 2 putaran tersimpan (audit prdReview)', !!reviewMeta && reviewMeta.rounds === 2 && reviewMeta.revisions === 2 && reviewMeta.candidates.length === 3 && reviewMeta.candidates.some((x) => x.chosen), reviewMeta ? { rounds: reviewMeta.rounds, revisions: reviewMeta.revisions, candidates: reviewMeta.candidates.length } : null);

  /* ---------- 5. Edit manual → versi 2 ---------- */
  await ev(`
    const ta = document.getElementById('prd-textarea');
    ta.value = ta.value + '\\n\\n<!-- edit manual e2e -->';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  `);
  const dirty = await cdp.eval(`({ disabled: document.getElementById('save-doc-btn').disabled, count: document.getElementById('editor-count').textContent })`);
  check('editor mendeteksi perubahan (tombol simpan aktif)', dirty.disabled === false && /karakter/.test(dirty.count), dirty);
  await ev(`__t.btn('Simpan versi'); return true;`);
  await waitUntil(`document.querySelectorAll('select[aria-label="Pilih versi PRD"] option').length === 2`, 10000, 'versi 2');
  const v2 = await cdp.eval(`({ versions: [...document.querySelectorAll('select[aria-label="Pilih versi PRD"] option')].map(o => o.textContent), hasEdit: document.getElementById('prd-textarea').value.includes('edit manual e2e'), toast: __t.toast() })`);
  check('edit manual tersimpan sebagai versi 2 (catatan "Edit manual")', v2.versions.length === 2 && v2.hasEdit && /versi 2/.test(v2.toast) && /Edit manual/.test(v2.versions[0]), { versions: v2.versions, toast: v2.toast });

  /* ---------- 6. Revisi via AI → versi 3 ---------- */
  await ev(`
    __t.set('.revise-box textarea', 'Tambahkan bagian keamanan');
    window.__seen = { stream: false, critic: false, revisePhase: false };
    new MutationObserver(() => { if (document.getElementById('stream-pre')) window.__seen.stream = true; }).observe(document.getElementById('app'), { childList: true, subtree: true });
    __t.btn('Revisi dengan AI');
    return true;
  `);
  await waitUntil(`document.getElementById('prd-textarea') && document.querySelectorAll('select[aria-label="Pilih versi PRD"] option').length === 3`, 60000, 'revisi selesai');
  const v3 = await cdp.eval(`({
    sawStream: window.__seen.stream,
    hasRevision: document.getElementById('prd-textarea').value.includes('> Catatan revisi: Tambahkan bagian keamanan'),
    chatItems: [...document.querySelectorAll('.chat-log li')].map(n => n.textContent),
    toast: __t.toast(),
    versions: [...document.querySelectorAll('select[aria-label="Pilih versi PRD"] option')].map(o => o.textContent),
  })`);
  check('revisi AI streaming & tersimpan sebagai versi 3', v3.sawStream === true && v3.hasRevision && v3.versions.length === 3 && /versi 3/.test(v3.toast) && /Revisi: Tambahkan bagian keamanan/.test(v3.versions[0]), { sawStream: v3.sawStream, toast: v3.toast });
  check('riwayat revisi tercatat (instruksi + hasil)', v3.chatItems.some((c) => /Instruksi: Tambahkan bagian keamanan/.test(c)) && v3.chatItems.some((c) => /versi 3/.test(c)), v3.chatItems.length);

  /* ---------- 7. Riwayat versi, pratinjau, unduhan ---------- */
  await ev(`__t.set('select[aria-label="Pilih versi PRD"]', '1'); return true;`);
  await waitUntil(`document.querySelector('.version-banner')`, 5000, 'banner versi lama');
  const oldV = await cdp.eval(`({ banner: document.querySelector('.version-banner')?.textContent || '', hasEdit: document.getElementById('prd-textarea').value.includes('edit manual e2e'), hasUserRev: document.getElementById('prd-textarea').value.includes('Catatan revisi: Tambahkan bagian keamanan'), hasAutoRev: document.getElementById('prd-textarea').value.includes('Catatan revisi: perbaikan otomatis berdasarkan review') })`);
  check('versi lama bisa dibuka (v1: ada catatan reviewer otomatis, tanpa edit manual & revisi user)', /versi 1/.test(oldV.banner) && oldV.hasEdit === false && oldV.hasUserRev === false && oldV.hasAutoRev === true, oldV.banner.slice(0, 60));
  await ev(`__t.btn('Kembali ke versi terbaru'); return true;`);
  await waitUntil(`!document.querySelector('.version-banner')`, 5000, 'kembali terbaru');
  check('kembali ke versi terbaru (v3)', await cdp.eval(`document.getElementById('prd-textarea').value.includes('Catatan revisi')`) === true);

  await ev(`__t.btn('Pratinjau'); return true;`);
  await waitUntil(`document.querySelector('#prd-preview')`, 5000, 'pratinjau');
  const prev = await cdp.eval(`({ h2: document.querySelectorAll('#prd-preview .md-h2').length, tables: document.querySelectorAll('#prd-preview table').length, code: document.querySelectorAll('#prd-preview pre.md-pre').length, nested: document.querySelectorAll('#prd-preview .md-list .md-list').length, strong: document.querySelectorAll('#prd-preview strong').length })`);
  check('pratinjau Markdown: 15 bagian, banyak tabel & blok kode, list bertingkat', prev.h2 === 15 && prev.tables >= 8 && prev.code >= 6 && prev.nested >= 3 && prev.strong > 10, prev);
  await shot('e2e-04-prd-preview.png');
  await ev(`__t.btn('Tulis'); return true;`);
  await waitUntil(`document.querySelector('#prd-textarea')`, 5000, 'kembali ke editor');

  await ev(`__t.btn('Unduh .md'); return true;`);
  const mdFile = await waitFile('prd-aplikasi-kasir-warung.md');
  const mdText = mdFile ? fs.readFileSync(mdFile, 'utf8') : '';
  check('Unduh .md → file dengan nama benar & isi PRD terbaru', !!mdFile && mdText.includes('# PRD — Project Requirements Document') && mdText.includes('## 15. Out of Scope, Asumsi, Glossary & Open Questions') && mdText.includes('Catatan revisi: Tambahkan bagian keamanan'), mdFile ? `${mdText.length} char` : 'tidak ada file');
  await ev(`__t.btn('Salin'); return true;`);
  await waitUntil(`/disalin ke clipboard/.test(__t.toast())`, 5000, 'toast salin');
  check('Salin PRD → toast sukses', /disalin ke clipboard/.test(await cdp.eval(`__t.toast()`)));

  /* ---------- 8. Fitur (Execution-Ready) ---------- */
  await ev(`__t.step('Fitur'); return true;`);
  await waitUntil(`/Fitur & spesifikasi/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step fitur');
  await ev(`__t.btn('Generate fitur & spesifikasi'); return true;`);
  await waitUntil(`document.querySelectorAll('.feature-card').length > 0`, 30000, 'fitur selesai');
  const fit = await cdp.eval(`({
    sections: [...document.querySelectorAll('.section-heading')].map(n => n.textContent),
    phases: [...document.querySelectorAll('.phase-title')].map(n => n.textContent),
    cards: document.querySelectorAll('.feature-card').length,
    system: [...document.querySelectorAll('.feature-section')][0] ? [...document.querySelectorAll('.feature-section')[0].querySelectorAll('.feature-name')].map(n => n.textContent) : [],
    subs: document.querySelectorAll('.subfeatures .feature-card').length,
    details: document.querySelectorAll('details.spec').length,
    chips: __t.chipTexts('.toolbar-row .chip'),
    frBadges: [...document.querySelectorAll('.feature-card .badge')].map(n => n.textContent).filter(t => /^FR-\\d+$/.test(t)),
  })`);
  check('generate fitur: 12 kartu (3 sistem + 5 utama + 4 sub), 4 fase', fit.cards === 12 && fit.system.join('|') === 'Prototipe|Implementasi|Testing' && fit.phases.join('|') === 'Fase 1|Fase 2|Fase 3|Fase 4', { cards: fit.cards, system: fit.system, phases: fit.phases });
  check('fitur punya badge requirementIds (FR-xxx) & sub-fitur', fit.subs === 4 && fit.frBadges.length >= 10 && fit.frBadges.includes('FR-002') && fit.chips.includes('5 fitur utama') && fit.chips.includes('4 sub-fitur'), { subs: fit.subs, frBadges: fit.frBadges.length, chips: fit.chips });
  await ev(`
    const dets = [...document.querySelectorAll('details.spec')].filter(d => d.querySelector('.ac-body'));
    const d = dets[0]; if (!d) throw new Error('tidak ada details dengan acceptance criteria');
    d.open = true; d.scrollIntoView({ block: 'center' });
    return true;
  `);
  await sleep(150);
  const acText = await cdp.eval(`document.querySelector('details.spec[open] .ac-body')?.textContent || ''`);
  check('acceptance criteria Gherkin tampil di fitur', /Skenario:/.test(acText) && /Given/.test(acText) && /When/.test(acText) && /Then/.test(acText), acText.slice(0, 60));
  await shot('e2e-05-fitur.png');
  const afterFeatures = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}`)).json()).project;
  check('fitur tersimpan dengan requirementIds & acceptanceCriteria', afterFeatures.features.filter((f) => f.kind === 'feature').every((f) => Array.isArray(f.requirementIds) && f.acceptanceCriteria.includes('Given')), { features: afterFeatures.features.length });

  /* ---------- 9. Roadmap ---------- */
  await ev(`__t.step('Roadmap'); return true;`);
  await waitUntil(`/Roadmap/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step roadmap');
  await ev(`__t.btn('Generate roadmap'); return true;`);
  await waitUntil(`document.querySelectorAll('.roadmap-card').length === 4`, 25000, 'roadmap selesai');
  const rm = await cdp.eval(`({ phases: [...document.querySelectorAll('.roadmap-card h4')].map(n => n.textContent), stages: [...document.querySelectorAll('.stage-card h4')].map(n => n.textContent), chips: __t.chipTexts('.toolbar-row .chip'), featChips: document.querySelectorAll('.roadmap-card .chip').length, lists: document.querySelectorAll('.roadmap-card .roadmap-list').length })`);
  check('generate roadmap: 4 fase + 2 tahap', rm.phases.length === 4 && rm.stages.length === 2 && rm.chips.includes('4 fase') && rm.chips.includes('2 tahap'), { phases: rm.phases, stages: rm.stages });
  check('roadmap memuat fitur, deliverables, exit criteria', rm.featChips >= 5 && rm.lists >= 8, { featChips: rm.featChips, lists: rm.lists });
  await shot('e2e-06-roadmap.png');

  /* ---------- 10. Task ---------- */
  await ev(`__t.step('Task'); return true;`);
  await waitUntil(`/Task implementasi/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step task');
  await ev(`__t.btn('Generate task'); return true;`);
  await waitUntil(`document.querySelectorAll('.task-card').length === 21`, 25000, 'task selesai');
  const tk = await cdp.eval(`({ cards: document.querySelectorAll('.task-card').length, groups: [...document.querySelectorAll('.task-group-title')].map(n => n.textContent.replace(/\\d+$/, '').trim()), chips: __t.chipTexts('.toolbar-row .chip'), layers: [...new Set([...document.querySelectorAll('.task-badges .badge')].map(n => n.textContent))] })`);
  check('generate task: 6 standar + 15 AI = 21 task, 12 grup', tk.cards === 21 && tk.groups.length === 12 && tk.groups.includes('Umum') && tk.groups.includes('Implementasi') && tk.groups.includes('Autentikasi & Peran'), { cards: tk.cards, groups: tk.groups.length });
  check('task punya layer & prioritas', tk.layers.includes('frontend') && tk.layers.includes('backend') && tk.layers.includes('database') && tk.layers.includes('high') && tk.layers.includes('medium'), tk.layers);
  await ev(`
    document.querySelector('.task-status').click(); await new Promise(r => setTimeout(r, 90));
    document.querySelector('.task-status').click(); await new Promise(r => setTimeout(r, 90));
    return true;
  `);
  const taskDone = await cdp.eval(`({ cls: document.querySelector('.task-status')?.className, doneCard: document.querySelector('.task-card')?.classList.contains('is-done'), chips: __t.chipTexts('.toolbar-row .chip') })`);
  check('klik status task: todo → doing → done', /done/.test(taskDone.cls) && taskDone.doneCard === true && taskDone.chips.includes('1 selesai'), { cls: taskDone.cls, chips: taskDone.chips });
  await shot('e2e-07-tasks.png');

  await sleep(400);
  const readyFull = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}/readiness?stage=full`)).json()).readiness;
  const contractsCat = readyFull.categories.find((c) => c.id === 'contracts');
  check('readiness penuh sebelum kontrak: fitur+task+traceability lengkap, blocker kontrak & scaffold terdeteksi', readyFull.score >= 85 && readyFull.ready === false && contractsCat && readyFull.blockers.some((b) => /Kontrak mesin/.test(b)) && readyFull.warnings.some((w) => /Scaffold test/.test(w)) && readyFull.stats.frEndpointCoverage === 10 && readyFull.stats.frTableCoverage === 10 && readyFull.stats.frTestCoverage === 10, { score: readyFull.score, blockers: readyFull.blockers.length, warnings: readyFull.warnings.slice(0, 4) });

  await cdp.send('Page.reload');
  await waitUntil(`document.querySelectorAll('.task-card').length === 21`, 15000, 'reload task');
  await installHelpers();
  const afterReload = await cdp.eval(`({ active: document.querySelector('.step-btn.active')?.textContent, doneCard: document.querySelector('.task-card')?.classList.contains('is-done'), chips: __t.chipTexts('.toolbar-row .chip'), title: document.querySelector('.project-title-row h1')?.textContent })`);
  check('reload: proyek, langkah terakhir, dan status task tersimpan', afterReload.title === 'Aplikasi Kasir Warung' && /7Task/.test(afterReload.active || '') && afterReload.doneCard === true && afterReload.chips.includes('1 selesai'), afterReload);

  /* ---------- 11. Ekspor lengkap & JSON ---------- */
  await ev(`__t.step('PRD'); return true;`);
  await waitUntil(`document.querySelector('#prd-textarea')`, 5000, 'kembali ke PRD');
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ekspor lengkap').click(); return true;`);
  const bundleFile = await waitFile('prd-aplikasi-kasir-warung-lengkap.md');
  const bundle = bundleFile ? fs.readFileSync(bundleFile, 'utf8') : '';
  const bundleNeeds = ['## 1. Ide', '## 2. Tech Stack', '## 3. PRD', '## 8. API Contract', '## 4. Fitur & Spesifikasi', '### Fitur Sistem', '#### Prototipe', '#### Fase 1', '##### Manajemen Produk', '###### Sub-fitur: Tambah & Edit Produk', '## 5. Roadmap', '## 6. Task', '### Umum', '- [x] Bikin prototipe halaman & upload ke canvas Desain'];
  check('Ekspor lengkap (.md) memuat PRD + fitur + roadmap + task', !!bundleFile && bundleNeeds.every((s) => bundle.includes(s)), { len: bundle.length, missing: bundleNeeds.filter((s) => !bundle.includes(s)) });
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ekspor JSON').click(); return true;`);
  const jsonFile = await waitFile('prd-aplikasi-kasir-warung-proyek.json');
  let jsonOk = false;
  let jsonInfo = null;
  if (jsonFile) {
    const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    jsonInfo = { docs: j.documents.length, features: j.features.length, tasks: j.tasks.length, phases: j.roadmap?.phases?.length };
    jsonOk = j.documents.length === 3 && j.features.length === 12 && j.tasks.length === 21 && j.roadmap.phases.length === 4;
  }
  check('Ekspor JSON proyek lengkap', jsonOk, jsonInfo);

  /* ---------- 12. Dasbor: kartu proyek ---------- */
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('.project-card')`, 10000, 'dasbor dengan proyek');
  const card = await cdp.eval(`({ cards: document.querySelectorAll('.project-card').length, title: document.querySelector('.project-card h3')?.textContent, badges: [...document.querySelectorAll('.project-card .badge')].map(n => n.textContent), chips: __t.chipTexts('.project-card .chip') })`);
  check('kartu proyek di dasbor (judul, PRD v3, 9 fitur, 21 task)', card.cards === 1 && card.title === 'Aplikasi Kasir Warung' && card.badges.includes('PRD v3') && card.chips.includes('9 fitur') && card.chips.includes('21 task'), card);

  /* ---------- 13. Handoff: approval, kontrak mesin, unduh bundle, gate ---------- */
  await cdp.eval(`location.hash = '#/project/${projAfterPrd.id}'`);
  await waitUntil(`document.querySelector('.project-title-row h1')`, 10000, 'buka proyek lagi');
  await installHelpers();
  await ev(`__t.step('Handoff'); return true;`);
  await waitUntil(`/Handoff ke AI coding/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step handoff');
  await waitUntil(`document.querySelector('.readiness-score')?.textContent === '91' && /BELUM SIAP/.test(document.querySelector('.readiness-card .badge')?.textContent || '')`, 15000, 'readiness penuh sebelum kontrak di handoff');
  const h1 = await cdp.eval(`({
    boxes: document.querySelectorAll('.handoff-box').length,
    files: document.querySelectorAll('.handoff-file').length,
    allDisabled: document.getElementById('handoff-all-btn').disabled,
    approvalText: document.querySelector('.handoff-box p')?.textContent || '',
    approveBtn: [...document.querySelectorAll('.handoff-box button')].some(b => /Setujui PRD v3/.test(b.textContent)),
    contractBtn: [...document.querySelectorAll('.handoff-box button')].some(b => /Generate kontrak mesin/.test(b.textContent)),
    testBtn: [...document.querySelectorAll('.handoff-box button')].some(b => /Generate test scaffold/.test(b.textContent)),
  })`);
  check('handoff awal: 4 kotak (approval, kontrak, test scaffold, bundle) + 11 file, tombol unduh terkunci', h1.boxes === 4 && h1.files === 11 && h1.allDisabled === true && h1.approveBtn === true && h1.contractBtn === true && h1.testBtn === true && /Belum disetujui/.test(h1.approvalText), { boxes: h1.boxes, files: h1.files, allDisabled: h1.allDisabled });

  await ev(`[...document.querySelectorAll('.handoff-box button')].find(b => /Setujui PRD v3/.test(b.textContent)).click(); return true;`);
  await waitUntil(`/Disetujui v3/.test(document.querySelector('.handoff-box .badge')?.textContent || '')`, 10000, 'approval');
  const approved = await cdp.eval(`({ badge: document.querySelector('.handoff-box .badge')?.textContent, text: document.querySelector('.handoff-box p')?.textContent, step8: [...document.querySelectorAll('.step-btn')][7]?.className })`);
  check('approval PRD v3 tersimpan (langkah Handoff ditandai selesai)', approved.badge === 'Disetujui v3' && /disetujui pada/.test(approved.text || '') && /done/.test(approved.step8 || ''), approved);

  await ev(`[...document.querySelectorAll('.handoff-box button')].find(b => /Generate kontrak mesin/.test(b.textContent)).click(); return true;`);
  await waitUntil(`[...document.querySelectorAll('.handoff-box p')].some(p => /Siap: openapi\\.yaml/.test(p.textContent))`, 20000, 'kontrak mesin');
  const contractState = await cdp.eval(`({ texts: [...document.querySelectorAll('.handoff-box p')].map(p => p.textContent).filter(t => /openapi\\.yaml/.test(t)), btn: [...document.querySelectorAll('.handoff-box button')].map(b => b.textContent.trim()).filter(t => /kontrak/i.test(t)), validation: [...document.querySelectorAll('.handoff-box strong')].map(n => n.textContent).filter(t => /Validasi statis/.test(t)) })`);
  check('kontrak mesin (OpenAPI + SQL) ter-generate & lolos validasi statis', contractState.texts.some((t) => /openapi\.yaml [\d.]+ karakter/.test(t)) && contractState.btn.includes('Generate ulang kontrak') && contractState.validation.some((t) => /0 error/.test(t)), contractState);
  const projWithContracts = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}`)).json()).project;
  check('kontrak tersimpan valid di proyek (validasi statis 0 error)', projWithContracts.contracts && /openapi:\s*3\.1\.0/.test(projWithContracts.contracts.openapiYaml) && /CREATE TABLE users/.test(projWithContracts.contracts.schemaSql) && projWithContracts.contracts.validation && projWithContracts.contracts.validation.ok === true && projWithContracts.contracts.validation.errors.length === 0, { yaml: projWithContracts.contracts?.openapiYaml?.length, sql: projWithContracts.contracts?.schemaSql?.length, ok: projWithContracts.contracts?.validation?.ok });

  await ev(`[...document.querySelectorAll('.handoff-box button')].find(b => /Generate test scaffold/.test(b.textContent)).click(); return true;`);
  await waitUntil(`[...document.querySelectorAll('.handoff-box p')].some(p => /Siap: 4 file test/.test(p.textContent))`, 20000, 'test scaffold');
  const testState = await cdp.eval(`({ texts: [...document.querySelectorAll('.handoff-box p')].map(p => p.textContent).filter(t => /file test/.test(t)), btn: [...document.querySelectorAll('.handoff-box button')].map(b => b.textContent.trim()).filter(t => /test/i.test(t)), files: document.querySelectorAll('.handoff-file').length })`);
  check('test scaffold (Playwright + Vitest) ter-generate: 4 file, total 15 file bundle', testState.texts.some((t) => /Playwright \+ Vitest|Playwright.*Vitest/.test(t)) && testState.btn.includes('Generate ulang test') && testState.files === 15, testState);
  const projWithTests = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}`)).json()).project;
  check('test scaffold tersimpan (Playwright + Vitest)', projWithTests.tests && projWithTests.tests.files.length === 4 && projWithTests.tests.hasPlaywright === true && projWithTests.tests.hasVitest === true && projWithTests.tests.files.every((f) => f.path.startsWith('tests/')), { files: projWithTests.tests?.files?.map((f) => f.path) });

  await waitUntil(`document.querySelector('.readiness-score')?.textContent === '100' && /SIAP/.test(document.querySelector('.readiness-card .badge')?.textContent || '')`, 15000, 'readiness penuh 100 setelah kontrak + test scaffold');
  const readyFinal = await cdp.eval(`({ allDisabled: document.getElementById('handoff-all-btn').disabled, score: document.querySelector('.readiness-score')?.textContent, badge: document.querySelector('.readiness-card .badge')?.textContent })`);
  check('readiness penuh setelah kontrak + test scaffold: 100, SIAP, tombol unduh aktif', readyFinal.score === '100' && readyFinal.badge === 'SIAP' && readyFinal.allDisabled === false, readyFinal);
  await shot('e2e-08-handoff.png');

  // Unduh satu file (PRD.md) lalu semua file
  await ev(`document.querySelectorAll('.handoff-file')[0].querySelector('button').click(); return true;`);
  const prdFile = await waitFile('PRD.md');
  check('unduh PRD.md dari bundle handoff', !!prdFile && fs.readFileSync(prdFile, 'utf8').includes('## 15. Out of Scope, Asumsi, Glossary & Open Questions'), prdFile ? `${fs.statSync(prdFile).size} bytes` : 'tidak ada');
  await ev(`document.getElementById('handoff-all-btn').click(); return true;`);
  const bundleNames = ['openapi.yaml', 'schema.sql', 'acceptance-tests.md', 'traceability.md', 'tasks.json', 'AGENTS.md', 'PROJECT_STRUCTURE.md', '.env.example', 'definition-of-done.md', 'readiness-report.md'];
  const got = {};
  const dlMap = {}; // nama di bundle → nama file aktual di folder unduhan (browser bisa menormalisasi nama)
  const expectedDl = [...bundleNames, ...projWithTests.tests.files.map((f) => f.path)];
  const existsDl = (n) => { try { return fs.statSync(path.join(downloadDir, n)).isFile(); } catch { return false; } };
  const resolveDl = (name) => {
    const cands = [name];
    if (name.startsWith('.')) cands.push(name.replace(/^\./, ''));
    if (name.includes('/')) { cands.push(name.replace(/\//g, '_')); cands.push(path.basename(name)); }
    return cands.find(existsDl) || null;
  };
  for (let i = 0; i < 120; i += 1) {
    for (const n of expectedDl) if (!dlMap[n]) { const r = resolveDl(n); if (r) dlMap[n] = r; }
    if (expectedDl.every((n) => dlMap[n])) break;
    await sleep(250);
  }
  const testDl = {};
  for (const tf of projWithTests.tests.files) testDl[tf.path] = !!dlMap[tf.path];
  for (const name of bundleNames) got[name] = !!dlMap[name];
  const dlListing = fs.readdirSync(downloadDir).sort();
  check('Unduh semua file: 15 artefak lengkap (10 statis + 4 test scaffold)', bundleNames.every((n) => got[n]) && Object.values(testDl).every(Boolean), { got, testDl, dlListing });
  const readDl = (name) => { try { return fs.readFileSync(path.join(downloadDir, dlMap[name] || name), 'utf8'); } catch { return ''; } };
  const openapi = readDl('openapi.yaml');
  const sql = readDl('schema.sql');
  const agents = readDl('AGENTS.md');
  const trace = readDl('traceability.md');
  const report = readDl('readiness-report.md');
  const accTests = readDl('acceptance-tests.md');
  const structure = readDl('PROJECT_STRUCTURE.md');
  const envEx = readDl('.env.example');
  let tasksJson = null;
  try { tasksJson = JSON.parse(readDl('tasks.json')); } catch { /* ignore */ }
  check('isi openapi.yaml & schema.sql valid', /openapi:\s*3\.1\.0/.test(openapi) && /\/api\/transactions:/.test(openapi) && /CREATE TABLE users/.test(sql) && /CREATE INDEX/.test(sql), { yaml: openapi.length, sql: sql.length });
  check('AGENTS.md memuat instruksi, pin versi & lockfile, referensi bundle', /PRD\.md/.test(agents) && /openapi\.yaml/.test(agents) && /schema\.sql/.test(agents) && /acceptance-tests\.md/.test(agents) && /PROJECT_STRUCTURE\.md/.test(agents) && /\.env\.example/.test(agents) && /lockfile/.test(agents) && /FR-001/.test(agents) && /Jangan menambah fitur di luar PRD/.test(agents), agents.length);
  check('PROJECT_STRUCTURE.md & .env.example lengkap', /tests\/e2e\//.test(structure) && /tests\/api\//.test(structure) && /tests\/e2e\/cashier-flow\.spec\.ts/.test(structure) && /DATABASE_URL=/.test(envEx) && /E2E_BASE_URL=/.test(envEx) && /API_BASE_URL=/.test(envEx), { structure: structure.length, env: envEx.length });
  check('traceability.md: semua FR terpetakan ke endpoint, tabel, test, task, 0 yatim', /Total FR: 10 · FR yatim: 0 · FR dengan endpoint: 10 · FR dengan tabel: 10 · FR dengan test case: 10 · FR dengan task: 10/.test(trace) && /\| FR-001 \| Autentikasi & Peran \|/.test(trace) && /POST \/api\/transactions/.test(trace) && /TC-\d+/.test(trace), trace.split('\n').slice(-1).join(' ').slice(0, 140));
  check('acceptance-tests.md memuat Gherkin semua fitur produk', /Skenario: Menambah produk valid/.test(accTests) && /Given pemilik sudah login/.test(accTests) && (accTests.match(/```gherkin/g) || []).length === 9, { gherkinBlocks: (accTests.match(/```gherkin/g) || []).length });
  check('tasks.json valid (21 task) & readiness-report 100/100 + kontrak valid', tasksJson && tasksJson.tasks.length === 21 && /Skor: \*\*100\/100\*\*/.test(report) && /Status: \*\*SIAP\*\*/.test(report) && /Kontrak mesin: valid \(0 error\)/.test(report) && /File test: 4/.test(report), { tasks: tasksJson?.tasks?.length });

  // Gate: PRD diubah dengan TBD → readiness turun, handoff 409 & tombol unduh nonaktif
  await ev(`__t.step('PRD'); return true;`);
  await waitUntil(`document.querySelector('#prd-textarea')`, 5000, 'PRD untuk gate');
  await ev(`
    const ta = document.getElementById('prd-textarea');
    ta.value = ta.value + '\\n\\nTBD: bagian ini belum diputuskan.';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    __t.btn('Simpan versi');
    return true;
  `);
  await waitUntil(`document.querySelectorAll('select[aria-label="Pilih versi PRD"] option').length === 4`, 10000, 'versi 4 (TBD)');
  await waitUntil(`document.querySelector('.readiness-card .badge')?.textContent === 'BELUM SIAP'`, 15000, 'readiness turun');
  const gate1 = await cdp.eval(`({ score: document.querySelector('.readiness-score')?.textContent, badge: document.querySelector('.readiness-card .badge')?.textContent, blockers: [...document.querySelectorAll('.readiness-blockers li')].map(n => n.textContent) })`);
  check('gate: PRD dengan TBD → BELUM SIAP + blocker TBD', gate1.badge === 'BELUM SIAP' && gate1.blockers.some((b) => /TBD/.test(b)), { score: gate1.score, blockers: gate1.blockers.length });
  const handoff409 = await fetch(`${APP}/api/projects/${projAfterPrd.id}/handoff`);
  const h409 = await handoff409.json();
  check('gate: endpoint handoff menolak (409) saat belum siap', handoff409.status === 409 && /belum siap/i.test(h409.error || '') && h409.readiness?.ready === false, { status: handoff409.status, error: h409.error?.slice(0, 70) });
  await ev(`__t.step('Handoff'); return true;`);
  await waitUntil(`document.querySelector('.readiness-score')?.textContent !== '100'`, 15000, 'handoff belum siap');
  await sleep(200);
  const gate2 = await cdp.eval(`({ allDisabled: document.getElementById('handoff-all-btn').disabled, fileBtnsDisabled: [...document.querySelectorAll('.handoff-file button')].every(b => b.disabled), contractsCleared: ![...document.querySelectorAll('.handoff-box p')].some(p => /Siap: openapi\\.yaml/.test(p.textContent)), testsCleared: ![...document.querySelectorAll('.handoff-box p')].some(p => /Siap: \\d+ file test/.test(p.textContent)), approvalStale: [...document.querySelectorAll('.handoff-box p')].some(p => /berubah sejak versi 3 disetujui/.test(p.textContent)) })`);
  check('gate UI: tombol unduh nonaktif, kontrak & test scaffold lama direset, approval kedaluwarsa', gate2.allDisabled === true && gate2.fileBtnsDisabled === true && gate2.contractsCleared === true && gate2.testsCleared === true && gate2.approvalStale === true, gate2);
  await shot('e2e-09-handoff-gate.png');

  /* ---------- 14. Jalur error LLM (model mock-error) ---------- */
  await cdp.eval(`location.hash = '#/settings'`);
  await waitUntil(`document.querySelector('#set-model')`, 10000, 'settings lagi');
  await ev(`__t.set('#set-model', 'mock-error'); __t.btn('Simpan pengaturan'); return true;`);
  await waitUntil(`document.getElementById('llm-chip').textContent === 'mock-error'`, 10000, 'simpan model error');
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('#hero-idea')`, 10000, 'hero lagi');
  await ev(`__t.set('#hero-idea', 'Aplikasi absensi sederhana untuk sekolah menengah'); __t.btn('Mulai buat PRD'); return true;`);
  await waitUntil(`document.querySelector('.empty-block strong') && /Belum ada pertanyaan/.test(document.querySelector('.empty-block strong').textContent)`, 25000, 'error state pertanyaan');
  const errState = await cdp.eval(`({ toast: __t.toast(), kind: document.getElementById('toast')?.dataset.kind, retry: !!document.querySelector('.empty-block button') })`);
  check('error LLM tampil jelas di langkah pertanyaan + tombol coba lagi', /Mock error dari model mock-error/.test(errState.toast) && errState.kind === 'error' && errState.retry, errState.toast.slice(0, 80));

  await cdp.eval(`location.hash = '#/settings'`);
  await waitUntil(`document.querySelector('#set-model')`, 10000, 'settings ke-3');
  await ev(`__t.set('#set-model', 'mock-pro'); __t.btn('Simpan pengaturan'); return true;`);
  await waitUntil(`document.getElementById('llm-chip').textContent === 'mock-pro'`, 10000, 'pulihkan model');
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelectorAll('.project-card').length === 2`, 10000, 'dua kartu proyek');
  await ev(`document.querySelectorAll('.project-card .btn.icon')[0].click(); return true;`);
  await waitUntil(`!document.getElementById('modal').classList.contains('hidden')`, 5000, 'modal hapus');
  const modal = await cdp.eval(`({ title: document.getElementById('modal-title').textContent, confirm: document.getElementById('modal-confirm').textContent, danger: document.getElementById('modal-confirm').classList.contains('danger') })`);
  check('hapus proyek memakai modal konfirmasi', /Hapus proyek/.test(modal.title) && modal.confirm === 'Hapus permanen' && modal.danger === true, modal);
  await ev(`document.getElementById('modal-confirm').click(); return true;`);
  await waitUntil(`document.querySelectorAll('.project-card').length === 1`, 10000, 'kartu berkurang');
  const projectsLeft = (await (await fetch(`${APP}/api/projects`)).json()).projects;
  check('proyek terhapus dari server lokal (tinggal 1)', projectsLeft.length === 1 && projectsLeft[0].title === 'Aplikasi Kasir Warung', projectsLeft.map((p) => p.title));

  /* ---------- 15. Exception JS ---------- */
  const exceptions = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown');
  const logErrors = cdp.events.filter((e) => e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error' && !/Failed to load resource/.test(e.params?.entry?.text || ''));
  check('tidak ada exception JS di halaman', exceptions.length === 0, exceptions.slice(0, 2).map((e) => e.params?.exceptionDetails?.text));
  check('tidak ada error log tak terduga', logErrors.length === 0, logErrors.slice(0, 3).map((e) => e.params?.entry?.text));

  exitCode = results.every((r) => r.ok) ? 0 : 1;
}

try {
  await main();
} catch (e) {
  console.error('E2E fatal error:', e.message);
  exitCode = 1;
} finally {
  if (cdp) cdp.close();
  for (const p of [chromeProc, appProc, mockProc]) { if (p) { try { p.kill(); } catch { /* ignore */ } } }
  await sleep(500);
  try { fs.rmSync(runDir, { recursive: true, force: true }); } catch { /* ignore */ }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\nSUMMARY: ${passed}/${results.length} checks passed`);
  process.exit(exitCode);
}
