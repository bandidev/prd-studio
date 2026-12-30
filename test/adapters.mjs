// Uji adapter LLM (OpenAI-compatible, Gemini, Anthropic) terhadap mock server lokal.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { streamChat, complete, testConnection, listModels } from '../lib/llm.mjs';
import { titleMessages, prdMessages } from '../lib/prompts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.ADAPTER_MOCK_PORT || 4397);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
let fail = 0;
function t(name, fn) {
  return Promise.resolve().then(fn).then(() => { pass += 1; console.log('PASS ', name); }).catch((e) => { fail += 1; console.log('FAIL ', name, '→', e.message); });
}
async function expectReject(promise, pattern) {
  try { await promise; throw new Error('seharusnya gagal'); } catch (e) { if (!pattern.test(e.message)) throw new Error(`pesan tidak cocok: ${e.message}`); }
}

const mock = spawn(process.execPath, [path.join(ROOT, 'test', 'mock-llm.mjs')], {
  cwd: ROOT, env: { ...process.env, MOCK_PORT: String(PORT), MOCK_DELAY: '1' }, stdio: ['ignore', 'ignore', 'pipe'],
});

try {
  let ready = false;
  for (let i = 0; i < 60 && !ready; i += 1) {
    try { ready = (await fetch(`http://127.0.0.1:${PORT}/v1/models`)).ok; } catch { await sleep(120); }
  }
  if (!ready) throw new Error('mock tidak siap');

  const project = { idea: 'Aplikasi kasir warung', language: 'id', techStack: { backend: 'nodejs', database: 'postgresql', frontend: 'react', deployment: 'docker' }, questionAnswers: { questions: [], answers: {} }, extras: [] };

  /* ---------- OpenAI-compatible ---------- */
  const openai = { provider: 'openai', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: 'test-key', model: 'mock-pro', temperature: 0.7, maxTokens: 4096 };
  await t('openai: listModels', async () => {
    const models = await listModels(openai);
    if (!models.includes('mock-pro') || !models.includes('mock-fast')) throw new Error('daftar model tidak lengkap: ' + models.join(','));
  });
  await t('openai: testConnection → OK', async () => {
    const reply = await testConnection(openai);
    if (reply !== 'OK') throw new Error('balasan: ' + reply);
  });
  await t('openai: streamChat judul + delta akumulatif', async () => {
    const p = titleMessages(project);
    let streamed = '';
    const text = await streamChat(openai, { system: p.system, messages: p.messages, onDelta: (d) => { streamed += d; } });
    if (text !== 'Aplikasi Kasir Warung' || streamed !== text) throw new Error(`text="${text}" streamed="${streamed}"`);
  });
  await t('openai: streamChat PRD lengkap 7 bagian', async () => {
    const p = prdMessages(project);
    const text = await complete(openai, { system: p.system, messages: p.messages });
    for (const h of ['# PRD — Project Requirements Document', '## 1. Overview', '## 7. Tech Stack']) if (!text.includes(h)) throw new Error('tidak memuat ' + h);
    if (text.length < 3000) throw new Error('terlalu pendek: ' + text.length);
  });
  await t('openai: model mock-error → error jelas', async () => {
    await expectReject(streamChat({ ...openai, model: 'mock-error' }, { system: 'x', messages: [{ role: 'user', content: 'hai' }] }), /Mock error dari model mock-error/);
  });
  await t('openai: API key salah → 401 jelas', async () => {
    await expectReject(testConnection({ ...openai, apiKey: 'bad-key' }), /Invalid API key/);
  });
  await t('openai: base URL tak terjangkau → pesan koneksi', async () => {
    await expectReject(testConnection({ ...openai, baseUrl: 'http://127.0.0.1:1/v1' }), /Tidak dapat terhubung ke LLM/);
  });
  await t('openai: model kosong → error', async () => {
    await expectReject(streamChat({ ...openai, model: '' }, { system: 'x', messages: [{ role: 'user', content: 'hai' }] }), /Model belum diisi/);
  });

  /* ---------- Gemini ---------- */
  const gemini = { provider: 'gemini', baseUrl: `http://127.0.0.1:${PORT}/v1beta`, apiKey: 'test-key', model: 'gemini-mock', temperature: 0.7, maxTokens: 4096 };
  await t('gemini: listModels', async () => {
    const models = await listModels(gemini);
    if (models.join(',') !== 'gemini-mock,gemini-mock-pro') throw new Error('models: ' + models.join(','));
  });
  await t('gemini: testConnection → OK', async () => {
    const reply = await testConnection(gemini);
    if (reply !== 'OK') throw new Error('balasan: ' + reply);
  });
  await t('gemini: streamChat judul + delta', async () => {
    const p = titleMessages(project);
    let streamed = '';
    const text = await streamChat(gemini, { system: p.system, messages: p.messages, onDelta: (d) => { streamed += d; } });
    if (text !== 'Aplikasi Kasir Warung' || streamed !== text) throw new Error(`text="${text}" streamed="${streamed}"`);
  });
  await t('gemini: PRD lengkap', async () => {
    const p = prdMessages(project);
    const text = await complete(gemini, { system: p.system, messages: p.messages });
    if (!text.includes('## 6. Database Schema') || text.length < 3000) throw new Error('PRD tidak lengkap');
  });
  await t('gemini: model mock-error → error', async () => {
    await expectReject(testConnection({ ...gemini, model: 'mock-error' }), /Mock error dari model mock-error/);
  });
  await t('gemini: API key salah → error', async () => {
    await expectReject(testConnection({ ...gemini, apiKey: 'bad-key' }), /Invalid API key/);
  });
  await t('gemini: tanpa API key → error', async () => {
    await expectReject(testConnection({ ...gemini, apiKey: '' }), /API key belum diisi/);
  });

  /* ---------- Anthropic ---------- */
  const anthropic = { provider: 'anthropic', baseUrl: `http://127.0.0.1:${PORT}/v1`, apiKey: 'test-key', model: 'mock-pro', temperature: 0.7, maxTokens: 4096 };
  await t('anthropic: listModels', async () => {
    const models = await listModels(anthropic);
    if (!models.includes('mock-pro')) throw new Error('models: ' + models.join(','));
  });
  await t('anthropic: testConnection → OK', async () => {
    const reply = await testConnection(anthropic);
    if (reply !== 'OK') throw new Error('balasan: ' + reply);
  });
  await t('anthropic: streamChat judul + delta', async () => {
    const p = titleMessages(project);
    let streamed = '';
    const text = await streamChat(anthropic, { system: p.system, messages: p.messages, onDelta: (d) => { streamed += d; } });
    if (text !== 'Aplikasi Kasir Warung' || streamed !== text) throw new Error(`text="${text}" streamed="${streamed}"`);
  });
  await t('anthropic: PRD lengkap', async () => {
    const p = prdMessages(project);
    const text = await complete(anthropic, { system: p.system, messages: p.messages });
    if (!text.includes('## 5. Architecture') || text.length < 3000) throw new Error('PRD tidak lengkap');
  });
  await t('anthropic: model mock-error → error', async () => {
    await expectReject(testConnection({ ...anthropic, model: 'mock-error' }), /Mock error dari model mock-error/);
  });
  await t('anthropic: API key salah → error', async () => {
    await expectReject(testConnection({ ...anthropic, apiKey: 'bad-key' }), /Invalid API key/);
  });
} catch (e) {
  fail += 1;
  console.log('FAIL  adapter fatal →', e.message);
} finally {
  try { mock.kill(); } catch { /* ignore */ }
  console.log(`\nADAPTER SUMMARY: ${pass}/${pass + fail} checks passed`);
  process.exit(fail ? 1 : 0);
}
