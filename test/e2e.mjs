// E2E PRD Studio: server lokal + mock LLM (OpenAI-compatible) + Chrome/Edge headless via CDP.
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
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail).slice(0, 200) : ''}`);
}

let appProc = null;
let mockProc = null;
let chromeProc = null;
let cdp = null;
let exitCode = 1;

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
  const waitUntil = async (expr, timeout = 20000, label = '') => {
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
  const waitFile = async (name, timeout = 12000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const f = path.join(downloadDir, name);
      if (fs.existsSync(f) && fs.statSync(f).size > 0) { await sleep(150); return f; }
      await sleep(150);
    }
    return null;
  };

  /* ---------- helpers in page ---------- */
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
  const set0 = await cdp.eval(`({ providers: [...document.querySelectorAll('#set-provider option')].map(o => o.textContent), keyPh: document.getElementById('set-apikey').placeholder })`);
  check('pengaturan: 3 provider & placeholder API key', set0.providers.length === 3 && /Masukkan API key/.test(set0.keyPh), set0.providers.length);
  await ev(`
    __t.set('#set-baseurl', 'http://127.0.0.1:${MOCK_PORT}/v1');
    __t.set('#set-apikey', 'test-key');
    __t.btn('Ambil daftar model');
    return true;
  `);
  await waitUntil(`document.querySelectorAll('#model-options option').length === 3`, 10000, 'daftar model');
  await ev(`__t.set('#set-model', 'mock-pro'); return true;`);
  await ev(`__t.btn('Tes koneksi'); return true;`);
  await waitUntil(`document.querySelector('.notice.ok')`, 10000, 'tes koneksi');
  const testOk = await cdp.eval(`document.querySelector('.notice.ok')?.textContent || ''`);
  check('tes koneksi berhasil (balasan OK)', /Koneksi berhasil/.test(testOk) && /OK/.test(testOk), testOk);
  // tes API key salah
  await ev(`__t.set('#set-apikey', 'bad-key'); __t.btn('Tes koneksi'); return true;`);
  await waitUntil(`document.querySelector('.notice.err')`, 10000, 'tes koneksi gagal');
  const testErr = await cdp.eval(`document.querySelector('.notice.err')?.textContent || ''`);
  check('tes koneksi dengan API key salah → pesan error jelas', /Invalid API key/.test(testErr), testErr.slice(0, 80));
  await ev(`__t.set('#set-apikey', 'test-key'); __t.btn('Simpan pengaturan'); return true;`);
  await waitUntil(`document.getElementById('llm-chip').textContent === 'mock-pro'`, 10000, 'simpan config');
  const savedCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  check('config tersimpan di config.json lokal', savedCfg.baseUrl === `http://127.0.0.1:${MOCK_PORT}/v1` && savedCfg.model === 'mock-pro' && savedCfg.apiKey === 'test-key', { baseUrl: savedCfg.baseUrl, model: savedCfg.model, hasKey: !!savedCfg.apiKey });
  const keyPhAfter = await cdp.eval(`document.getElementById('set-apikey').placeholder`);
  check('API key tidak ditampilkan ulang di form', /tersimpan/.test(keyPhAfter), keyPhAfter);
  await shot('e2e-02-settings.png');

  /* ---------- 3. Buat proyek dari hero → pertanyaan otomatis ---------- */
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('#hero-idea')`, 10000, 'hero');
  await ev(`
    __t.set('#hero-idea', 'Aplikasi kasir sederhana untuk warung kelontong: catat penjualan, stok, dan utang pelanggan');
    __t.btn('Mulai buat PRD');
    return true;
  `);
  await waitUntil(`location.hash.startsWith('#/project/')`, 10000, 'navigasi proyek');
  await waitUntil(`document.querySelectorAll('.question-card').length === 5`, 20000, 'pertanyaan');
  const q1 = await cdp.eval(`({
    title: document.querySelector('.project-title-row h1')?.textContent,
    active: document.querySelector('.step-btn.active')?.textContent,
    cards: document.querySelectorAll('.question-card').length,
    textareas: document.querySelectorAll('.question-card textarea').length,
    selects: document.querySelectorAll('.question-card select').length,
    checks: document.querySelectorAll('.question-card input[type=checkbox]').length,
    checked: document.querySelectorAll('.question-card input[type=checkbox]:checked').length,
    firstValue: document.querySelector('.question-card textarea')?.value.slice(0, 40),
    firstBadges: [...document.querySelectorAll('.question-card .badge')].slice(0, 2).map(n => n.textContent),
  })`);
  check('proyek dibuat: judul otomatis + 5 pertanyaan', q1.title === 'Aplikasi Kasir Warung' && q1.cards === 5 && /2Pertanyaan/.test(q1.active || ''), { title: q1.title, active: q1.active });
  check('form pertanyaan sesuai tipe (1 teks, 3 pilih satu, 1 multi)', q1.textareas === 1 && q1.selects === 3 && q1.checks === 6 && q1.checked === 3, q1);
  check('saran jawaban sudah terisi', /Pemilik warung kelontong/.test(q1.firstValue || ''), q1.firstValue);
  await shot('e2e-03-questions.png');

  // edit jawaban & multi choice
  await ev(`
    const ta = document.querySelector('.question-card textarea');
    ta.value = ta.value + ' (diedit e2e)';
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    const cbs = [...document.querySelectorAll('.question-card input[type=checkbox]')];
    const extra = cbs.find(c => c.closest('label').textContent.includes('Ekspor laporan'));
    extra.click();
    return true;
  `);
  const checkedAfter = await cdp.eval(`document.querySelectorAll('.question-card input[type=checkbox]:checked').length`);
  check('jawaban bisa diedit & multi-choice bisa ditambah', checkedAfter === 4, { checkedAfter });
  await ev(`__t.btn('Lanjut ke tech stack'); return true;`);
  await waitUntil(`document.querySelector('select[aria-label="Backend"]')`, 10000, 'step 3');
  const step3 = await cdp.eval(`({ active: document.querySelector('.step-btn.active')?.textContent, fields: [...document.querySelectorAll('.step-card select')].map(s => s.getAttribute('aria-label')) })`);
  check('lanjut ke tech stack (4 pilihan + preferensi)', /3Tech Stack/.test(step3.active || '') && step3.fields.length >= 6, step3.fields);

  /* ---------- 4. Tech stack → streaming PRD ---------- */
  await ev(`
    __t.set('select[aria-label="Backend"]', 'nodejs');
    __t.set('select[aria-label="Database"]', 'postgresql');
    __t.set('select[aria-label="Deployment"]', 'docker');
    __t.set('select[aria-label="Pengalaman"]', 'intermediate');
    __t.set('select[aria-label="Budget"]', 'Belum tahu');
    __t.set('textarea[aria-label="Catatan tambahan"]', 'Utamakan tampilan sederhana untuk layar ponsel.');
    window.__sawStream = false;
    new MutationObserver(() => { if (document.getElementById('stream-pre')) window.__sawStream = true; }).observe(document.getElementById('app'), { childList: true, subtree: true });
    __t.btn('Simpan & buat PRD');
    return true;
  `);
  await waitUntil(`document.querySelector('#prd-textarea')`, 30000, 'PRD selesai streaming');
  const prd1 = await cdp.eval(`({
    sawStream: window.__sawStream,
    len: document.getElementById('prd-textarea').value.length,
    content: document.getElementById('prd-textarea').value,
    versions: [...document.querySelectorAll('select[aria-label="Pilih versi PRD"] option')].map(o => o.textContent),
    toast: __t.toast(),
  })`);
  const heads = ['# PRD — Project Requirements Document', '## 1. Overview', '## 2. Requirements', '## 3. Core Features', '## 4. User Flow', '## 5. Architecture', '## 6. Database Schema', '## 7. Tech Stack'];
  check('streaming PRD terlihat & selesai', prd1.sawStream === true && prd1.len > 3000, { sawStream: prd1.sawStream, len: prd1.len });
  check('PRD berisi 7 bagian wajib persis', heads.every((h) => prd1.content.includes(h)), heads.length);
  check('PRD tersimpan sebagai versi 1', prd1.versions.length === 1 && /Versi 1 \(terbaru\)/.test(prd1.versions[0]) && /versi 1/.test(prd1.toast), { versions: prd1.versions.length, toast: prd1.toast });
  const projAfterPrd = (await (await fetch(`${APP}/api/projects`)).json()).projects[0];
  const full1 = (await (await fetch(`${APP}/api/projects/${projAfterPrd.id}`)).json()).project;
  check('data proyek tersimpan di server lokal', full1.techStack.backend === 'nodejs' && full1.techStack.database === 'postgresql' && full1.techStack.deployment === 'docker' && full1.documents.length === 1 && full1.questionAnswers.answers['real-user'].includes('(diedit e2e)'), { stack: full1.techStack, docs: full1.documents.length });
  check('jawaban multi-choice tersimpan 4 pilihan', Array.isArray(full1.questionAnswers.answers['must-have-features']) && full1.questionAnswers.answers['must-have-features'].length === 4, full1.questionAnswers.answers['must-have-features']);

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
  check('edit manual tersimpan sebagai versi 2', v2.versions.length === 2 && v2.hasEdit && /versi 2/.test(v2.toast), { versions: v2.versions.length, toast: v2.toast });

  /* ---------- 6. Revisi via AI → versi 3 ---------- */
  await ev(`
    __t.set('.revise-box textarea', 'Tambahkan bagian keamanan');
    window.__sawStream = false;
    new MutationObserver(() => { if (document.getElementById('stream-pre')) window.__sawStream = true; }).observe(document.getElementById('app'), { childList: true, subtree: true });
    __t.btn('Revisi dengan AI');
    return true;
  `);
  await waitUntil(`document.getElementById('prd-textarea') && document.querySelectorAll('select[aria-label="Pilih versi PRD"] option').length === 3`, 30000, 'revisi selesai');
  const v3 = await cdp.eval(`({
    sawStream: window.__sawStream,
    hasRevision: document.getElementById('prd-textarea').value.includes('> Catatan revisi: Tambahkan bagian keamanan'),
    chatItems: [...document.querySelectorAll('.chat-log li')].map(n => n.textContent),
    toast: __t.toast(),
    versions: [...document.querySelectorAll('select[aria-label="Pilih versi PRD"] option')].map(o => o.textContent),
  })`);
  check('revisi AI streaming & tersimpan sebagai versi 3', v3.sawStream === true && v3.hasRevision && v3.versions.length === 3 && /versi 3/.test(v3.toast), { sawStream: v3.sawStream, hasRevision: v3.hasRevision, toast: v3.toast });
  check('riwayat revisi tercatat (instruksi + hasil)', v3.chatItems.length === 2 && /Instruksi: Tambahkan bagian keamanan/.test(v3.chatItems[0]) && /versi 3/.test(v3.chatItems[1]), v3.chatItems);

  /* ---------- 7. Riwayat versi, pratinjau, unduhan ---------- */
  await ev(`__t.set('select[aria-label="Pilih versi PRD"]', '1'); return true;`);
  await waitUntil(`document.querySelector('.version-banner')`, 5000, 'banner versi lama');
  const oldV = await cdp.eval(`({ banner: document.querySelector('.version-banner')?.textContent || '', hasEdit: document.getElementById('prd-textarea').value.includes('edit manual e2e'), hasRev: document.getElementById('prd-textarea').value.includes('Catatan revisi') })`);
  check('versi lama bisa dibuka (v1 tanpa edit/revisi)', /versi 1/.test(oldV.banner) && oldV.hasEdit === false && oldV.hasRev === false, oldV.banner.slice(0, 60));
  await ev(`__t.btn('Kembali ke versi terbaru'); return true;`);
  await waitUntil(`!document.querySelector('.version-banner')`, 5000, 'kembali terbaru');
  const latestAgain = await cdp.eval(`document.getElementById('prd-textarea').value.includes('Catatan revisi')`);
  check('kembali ke versi terbaru (v3)', latestAgain === true);

  await ev(`__t.btn('Pratinjau'); return true;`);
  await waitUntil(`document.querySelector('#prd-preview')`, 5000, 'pratinjau');
  const prev = await cdp.eval(`({ h2: [...document.querySelectorAll('#prd-preview .md-h2')].map(n => n.textContent), tables: document.querySelectorAll('#prd-preview table').length, code: document.querySelectorAll('#prd-preview pre.md-pre').length, nested: document.querySelectorAll('#prd-preview .md-list .md-list').length, strong: document.querySelectorAll('#prd-preview strong').length })`);
  check('pratinjau Markdown: 7 bagian, tabel, blok kode, list bertingkat', prev.h2.length === 7 && prev.tables === 1 && prev.code === 1 && prev.nested >= 3 && prev.strong > 0, prev);
  await shot('e2e-04-prd-preview.png');
  await ev(`__t.btn('Tulis'); return true;`);
  await waitUntil(`document.querySelector('#prd-textarea')`, 5000, 'kembali ke editor');

  await ev(`__t.btn('Unduh .md'); return true;`);
  const mdFile = await waitFile('prd-aplikasi-kasir-warung.md');
  const mdText = mdFile ? fs.readFileSync(mdFile, 'utf8') : '';
  check('Unduh .md → file dengan nama benar & isi PRD terbaru', !!mdFile && mdText.includes('# PRD — Project Requirements Document') && mdText.includes('Catatan revisi: Tambahkan bagian keamanan'), mdFile ? `${mdText.length} char` : 'tidak ada file');
  await ev(`__t.btn('Salin'); return true;`);
  await waitUntil(`/disalin ke clipboard/.test(__t.toast())`, 5000, 'toast salin');
  check('Salin PRD → toast sukses', /disalin ke clipboard/.test(await cdp.eval(`__t.toast()`)));

  /* ---------- 8. Fitur ---------- */
  await ev(`[...document.querySelectorAll('.step-btn')].find(b => b.textContent.includes('Fitur')).click(); return true;`);
  await waitUntil(`document.querySelector('.step-card') && /Fitur & spesifikasi/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step fitur');
  await ev(`__t.btn('Generate fitur & spesifikasi'); return true;`);
  await waitUntil(`document.querySelectorAll('.feature-card').length > 0`, 20000, 'fitur selesai');
  const fit = await cdp.eval(`({
    sections: [...document.querySelectorAll('.section-heading')].map(n => n.textContent),
    phases: [...document.querySelectorAll('.phase-title')].map(n => n.textContent),
    cards: document.querySelectorAll('.feature-card').length,
    system: [...document.querySelectorAll('.feature-section')][0] ? [...document.querySelectorAll('.feature-section')[0].querySelectorAll('.feature-name')].map(n => n.textContent) : [],
    subs: document.querySelectorAll('.subfeatures .feature-card').length,
    details: document.querySelectorAll('details.spec').length,
    chips: __t.chipTexts('.toolbar-row .chip'),
    active: document.querySelector('.step-btn.active')?.textContent,
  })`);
  check('generate fitur: fitur sistem + produk per fase', fit.cards === 10 && fit.system.join('|') === 'Prototipe|Implementasi|Testing' && fit.phases.join('|') === 'Fase 1|Fase 2|Fase 3', { cards: fit.cards, system: fit.system, phases: fit.phases });
  check('sub-fitur bersarang & spesifikasi bisa dibuka', fit.subs === 3 && fit.details === 10 && fit.chips.includes('4 fitur utama') && fit.chips.includes('3 sub-fitur'), { subs: fit.subs, details: fit.details, chips: fit.chips });
  await ev(`const d = document.querySelector('details.spec'); d.open = true; return true;`);
  const specText = await cdp.eval(`document.querySelector('details.spec .spec-body')?.textContent || ''`);
  check('spesifikasi fitur berisi "Tujuan / Selesai bila"', specText.length > 40 && /Sebelum membangun aplikasi/.test(specText), specText.slice(0, 60));
  await shot('e2e-05-fitur.png');

  /* ---------- 9. Roadmap ---------- */
  await ev(`[...document.querySelectorAll('.step-btn')].find(b => b.textContent.includes('Roadmap')).click(); return true;`);
  await waitUntil(`/Roadmap/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step roadmap');
  await ev(`__t.btn('Generate roadmap'); return true;`);
  await waitUntil(`document.querySelectorAll('.roadmap-card').length === 3`, 20000, 'roadmap selesai');
  const rm = await cdp.eval(`({ phases: [...document.querySelectorAll('.roadmap-card h4')].map(n => n.textContent), stages: [...document.querySelectorAll('.stage-card h4')].map(n => n.textContent), chips: __t.chipTexts('.toolbar-row .chip'), featChips: document.querySelectorAll('.roadmap-card .chip').length, lists: document.querySelectorAll('.roadmap-card .roadmap-list').length })`);
  check('generate roadmap: 3 fase + 2 tahap', rm.phases.length === 3 && rm.stages.length === 2 && rm.chips.includes('3 fase') && rm.chips.includes('2 tahap'), { phases: rm.phases, stages: rm.stages });
  check('roadmap memuat fitur, deliverables, exit criteria', rm.featChips >= 4 && rm.lists >= 6, { featChips: rm.featChips, lists: rm.lists });
  await shot('e2e-06-roadmap.png');

  /* ---------- 10. Task ---------- */
  await ev(`[...document.querySelectorAll('.step-btn')].find(b => b.textContent.includes('Task')).click(); return true;`);
  await waitUntil(`/Task implementasi/.test(document.querySelector('.step-head h2')?.textContent || '')`, 5000, 'step task');
  await ev(`__t.btn('Generate task'); return true;`);
  await waitUntil(`document.querySelectorAll('.task-card').length === 18`, 20000, 'task selesai');
  const tk = await cdp.eval(`({ cards: document.querySelectorAll('.task-card').length, groups: [...document.querySelectorAll('.task-group-title')].map(n => n.textContent.replace(/\\d+$/, '').trim()), chips: __t.chipTexts('.toolbar-row .chip'), layers: [...new Set([...document.querySelectorAll('.task-badges .badge')].map(n => n.textContent))] })`);
  check('generate task: 6 task standar + 12 task AI (18 total)', tk.cards === 18 && tk.groups.length === 10 && tk.groups.includes('Umum') && tk.groups.includes('Implementasi') && tk.groups.includes('Prototipe') && tk.groups.includes('Testing'), { cards: tk.cards, groups: tk.groups.length });
  check('task punya layer & prioritas', tk.layers.includes('frontend') && tk.layers.includes('backend') && tk.layers.includes('high') && tk.layers.includes('medium'), tk.layers);
  await ev(`
    const btn = document.querySelector('.task-status');
    btn.click(); await new Promise(r => setTimeout(r, 80));
    const btn2 = document.querySelector('.task-status');
    btn2.click(); await new Promise(r => setTimeout(r, 80));
    return true;
  `);
  const taskDone = await cdp.eval(`({ cls: document.querySelector('.task-status')?.className, doneCard: document.querySelector('.task-card')?.classList.contains('is-done'), chips: __t.chipTexts('.toolbar-row .chip') })`);
  check('klik status task: todo → doing → done', /done/.test(taskDone.cls) && taskDone.doneCard === true && taskDone.chips.includes('1 selesai'), { cls: taskDone.cls, chips: taskDone.chips });
  await shot('e2e-07-tasks.png');

  // reload: status & langkah terakhir tersimpan
  await sleep(400);
  await cdp.send('Page.reload');
  await waitUntil(`document.querySelectorAll('.task-card').length === 18`, 15000, 'reload task');
  await installHelpers();
  const afterReload = await cdp.eval(`({ active: document.querySelector('.step-btn.active')?.textContent, doneCard: document.querySelector('.task-card')?.classList.contains('is-done'), chips: __t.chipTexts('.toolbar-row .chip'), title: document.querySelector('.project-title-row h1')?.textContent })`);
  check('reload: proyek, langkah terakhir, dan status task tersimpan', afterReload.title === 'Aplikasi Kasir Warung' && /7Task/.test(afterReload.active || '') && afterReload.doneCard === true && afterReload.chips.includes('1 selesai'), afterReload);

  /* ---------- 11. Ekspor lengkap & JSON ---------- */
  await ev(`[...document.querySelectorAll('.step-btn')].find(b => b.textContent.includes('PRD')).click(); return true;`);
  await waitUntil(`document.querySelector('#prd-textarea')`, 5000, 'kembali ke PRD');
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ekspor lengkap').click(); return true;`);
  const bundleFile = await waitFile('prd-aplikasi-kasir-warung-lengkap.md');
  const bundle = bundleFile ? fs.readFileSync(bundleFile, 'utf8') : '';
  const bundleNeeds = ['## 1. Ide', '## 2. Tech Stack', '## 3. PRD', '## 4. Fitur & Spesifikasi', '### Fitur Sistem', '#### Prototipe', '#### Fase 1', '##### Manajemen Produk', '###### Sub-fitur: Tambah & Edit Produk', '## 5. Roadmap', '## 6. Task', '### Umum', '- [x] Bikin prototipe halaman & upload ke canvas Desain'];
  check('Ekspor lengkap (.md) memuat PRD + fitur + roadmap + task', !!bundleFile && bundleNeeds.every((s) => bundle.includes(s)), { len: bundle.length, missing: bundleNeeds.filter((s) => !bundle.includes(s)) });
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Ekspor JSON').click(); return true;`);
  const jsonFile = await waitFile('prd-aplikasi-kasir-warung-proyek.json');
  let jsonOk = false;
  let jsonInfo = null;
  if (jsonFile) {
    const j = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
    jsonInfo = { docs: j.documents.length, features: j.features.length, tasks: j.tasks.length, phases: j.roadmap?.phases?.length };
    jsonOk = j.documents.length === 3 && j.features.length === 10 && j.tasks.length === 18 && j.roadmap.phases.length === 3;
  }
  check('Ekspor JSON proyek lengkap', jsonOk, jsonInfo);

  /* ---------- 12. Dasbor: kartu proyek & hapus ---------- */
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('.project-card')`, 10000, 'dasbor dengan proyek');
  const card = await cdp.eval(`({ cards: document.querySelectorAll('.project-card').length, title: document.querySelector('.project-card h3')?.textContent, badges: [...document.querySelectorAll('.project-card .badge')].map(n => n.textContent), chips: __t.chipTexts('.project-card .chip') })`);
  check('kartu proyek di dasbor (judul, PRD v3, 7 fitur, 18 task)', card.cards === 1 && card.title === 'Aplikasi Kasir Warung' && card.badges.includes('PRD v3') && card.chips.includes('7 fitur') && card.chips.includes('18 task'), card);

  /* ---------- 13. Jalur error LLM (model mock-error) ---------- */
  await cdp.eval(`location.hash = '#/settings'`);
  await waitUntil(`document.querySelector('#set-model')`, 10000, 'settings lagi');
  await ev(`__t.set('#set-model', 'mock-error'); __t.btn('Simpan pengaturan'); return true;`);
  await waitUntil(`document.getElementById('llm-chip').textContent === 'mock-error'`, 10000, 'simpan model error');
  await cdp.eval(`location.hash = '#/'`);
  await waitUntil(`document.querySelector('#hero-idea')`, 10000, 'hero lagi');
  await ev(`__t.set('#hero-idea', 'Aplikasi absensi sederhana untuk sekolah menengah'); __t.btn('Mulai buat PRD'); return true;`);
  await waitUntil(`document.querySelector('.empty-block strong') && /Belum ada pertanyaan/.test(document.querySelector('.empty-block strong').textContent)`, 20000, 'error state pertanyaan');
  const errState = await cdp.eval(`({ toast: __t.toast(), kind: document.getElementById('toast')?.dataset.kind, text: document.querySelector('.empty-block')?.textContent || '', retry: !!document.querySelector('.empty-block button') })`);
  check('error LLM tampil jelas di langkah pertanyaan + tombol coba lagi', /Mock error dari model mock-error/.test(errState.toast) && errState.kind === 'error' && errState.retry, errState.toast.slice(0, 80));

  // kembalikan model ke mock-pro, lalu hapus proyek kedua dari dasbor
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

  /* ---------- 14. Exception JS ---------- */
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
