// PRD Studio lokal — server HTTP (127.0.0.1) tanpa dependensi eksternal.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  PUBLIC_DIR, loadConfig, saveConfig, publicConfig, createProject, getProject, saveProject,
  deleteProject, listProjects, latestDocument, addDocument, newId, isValidId, ensureDirs,
} from './lib/store.mjs';
import { PROVIDERS, normalizeConfig, streamChat, complete, testConnection, listModels } from './lib/llm.mjs';
import {
  TECH_FIELDS, EXPERIENCE_OPTIONS, BUDGET_OPTIONS, DEFAULT_TECH_STACK,
} from './lib/options.mjs';
import {
  titleMessages, questionsMessages, prdMessages, reviseMessages, criticMessages, reviseIssuesMessages, compactMessages, contractsMessages, contractsRepairMessages, testsMessages,
  featuresMessages, featuresCompactMessages, featuresRepairMessages, roadmapMessages, tasksMessages,
  SYSTEM_FEATURES, SYSTEM_TASKS,
} from './lib/prompts.mjs';
import { extractJson, normalizeQuestions, normalizeFeatures, normalizeRoadmap, normalizeTasks, normalizeCritic, normalizeContracts, normalizeTests } from './lib/parse.mjs';
import { evaluateReadiness, allRequirementIds } from './lib/validate.mjs';
import { validateContracts, prdEndpoints } from './lib/contracts.mjs';
import { buildHandoffFiles } from './lib/handoff.mjs';

const PORT = Number(process.env.PORT || 4310);
const HOST = '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

/* ---------------- HTTP helpers ---------------- */

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 12 * 1024 * 1024) throw httpError(413, 'Body terlalu besar.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('bukan objek');
    return data;
  } catch {
    throw httpError(400, 'Body JSON tidak valid.');
  }
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function serveStatic(res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  let file = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (path.extname(rel)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    file = path.join(PUBLIC_DIR, 'index.html');
  }
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}

function cleanTitle(raw, fallbackIdea) {
  let title = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)[0] || '';
  title = title.replace(/^["'“”‘’#*\-\s]+|["'“”‘’#*.\s]+$/g, '').replace(/^(judul|title)\s*:\s*/i, '').slice(0, 80);
  if (!title) title = fallbackTitle(fallbackIdea);
  return title;
}

function fallbackTitle(idea) {
  const words = String(idea || '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 5);
  const title = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return title || 'Rencana Aplikasi';
}

/* ---------------- Streaming PRD (SSE) ---------------- */

async function streamPrd(res, project, { kind, instruction, strict = false }) {
  const config = loadConfig();
  const ac = new AbortController();
  let closed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      closed = true;
      ac.abort();
    }
  });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (event, data) => {
    if (!closed && !res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const deltaFor = (phase) => (text) => send('delta', { phase, text });
  send('start', { kind, strict });
  try {
    const current = latestDocument(project);
    if (kind === 'revise') {
      if (!current) throw httpError(400, 'Belum ada PRD untuk direvisi.');
      send('phase', { phase: 'revise', label: 'AI sedang merevisi PRD…' });
      const prompts = reviseMessages(project, current.content, instruction);
      const text = await streamChat(config, { system: prompts.system, messages: prompts.messages, onDelta: deltaFor('revise'), signal: ac.signal });
      const clean = String(text || '').trim();
      if (!clean) throw new Error('LLM mengembalikan PRD kosong.');
      const doc = addDocument(project, clean, 'PRD', `Revisi: ${instruction.slice(0, 80)}`);
      project.step = Math.max(Number(project.step) || 1, 4);
      if (!Array.isArray(project.chat)) project.chat = [];
      project.chat.push({ role: 'user', content: instruction, createdAt: new Date().toISOString() });
      project.chat.push({ role: 'assistant', content: `PRD direvisi → versi ${doc.version}`, version: doc.version, createdAt: new Date().toISOString() });
      saveProject(project);
      send('done', { document: doc, version: doc.version });
      return;
    }

    /* ---------- Generate PRD (opsional mode ketat: draft → critic → revisi) ---------- */
    send('phase', { phase: 'draft', label: strict ? 'Menulis draft PRD (15 bagian)…' : 'Menulis PRD (15 bagian)…' });
    const prompts = prdMessages(project);
    const draft = (await streamChat(config, { system: prompts.system, messages: prompts.messages, onDelta: deltaFor('draft'), signal: ac.signal })).trim();
    if (!draft) throw new Error('LLM mengembalikan PRD kosong.');

    let finalText = draft;
    let note = 'Generate PRD';
    let critic = null;
    const critics = [];
    let revisions = 0;

    if (strict) {
      /* Loop reviewer maks 2 putaran: critic → revisi → critic → revisi (bila perlu) → pilih kandidat terbaik. */
      const MAX_ROUNDS = 2;
      const evaluate = (text) => evaluateReadiness({ ...project, documents: [{ version: 999, content: text }] }, { stage: 'prd' });
      const criticAcceptable = (cr) => !!cr && cr.verdict === 'siap' && Number(cr.score) >= 90
        && !(cr.issues || []).some((i) => i.severity === 'blocker' || i.severity === 'major');
      const history = [];
      const candidates = [];
      let current = draft;
      let currentEval = evaluate(draft);

      for (let round = 1; round <= MAX_ROUNDS; round += 1) {
        send('phase', { phase: 'critic', round, maxRounds: MAX_ROUNDS, label: `Reviewer putaran ${round}/${MAX_ROUNDS} menilai PRD dengan rubrik kesiapan…` });
        let criticResult = null;
        try {
          const raw = await complete(config, criticMessages(project, current, { round, maxRounds: MAX_ROUNDS, history }));
          criticResult = normalizeCritic(extractJson(raw));
        } catch { criticResult = null; }
        const cr = criticResult || { score: null, verdict: 'perlu_perbaikan', summary: 'Reviewer tidak mengembalikan JSON valid; revisi memakai catatan validator.', issues: [] };
        critics.push({ ...cr, round });
        send('critic', { ...cr, round, maxRounds: MAX_ROUNDS });
        candidates.push({ text: current, eval: currentEval, critic: cr, round });
        const acceptable = criticAcceptable(cr) && currentEval.ready;
        history.push({ round, score: cr.score, issues: (cr.issues || []).length, fixed: false });
        if (acceptable) break;

        const validatorIssues = [...currentEval.blockers, ...currentEval.warnings].slice(0, 12);
        const hasIssues = (cr.issues && cr.issues.length > 0) || validatorIssues.length > 0;
        if (!hasIssues) break;

        send('phase', { phase: 'revise', round, maxRounds: MAX_ROUNDS, label: `Memperbaiki berdasarkan catatan reviewer (revisi ${round}/${MAX_ROUNDS})…` });
        try {
          const rp = reviseIssuesMessages(project, current, cr.issues || [], validatorIssues);
          const revised = (await streamChat(config, { system: rp.system, messages: rp.messages, onDelta: deltaFor('revise'), signal: ac.signal })).trim();
          if (!revised) break;
          current = revised;
          currentEval = evaluate(revised);
          history[history.length - 1].fixed = true;
          revisions += 1;
        } catch { break; }
      }
      // Revisi terakhir (setelah critic putaran terakhir) ikut menjadi kandidat meski belum dinilai critic lagi.
      const lastCandidate = candidates[candidates.length - 1];
      if (lastCandidate && current !== lastCandidate.text) {
        candidates.push({ text: current, eval: currentEval, critic: null, round: MAX_ROUNDS, finalRevision: true });
      }

      // Pemilihan akhir: kandidat siap & diterima reviewer dulu, utamakan yang ringkas (≤ 30.000 karakter),
      // lalu skor validator (+ setengah skor critic) tertinggi.
      const ranked = candidates.map((cand, idx) => {
        const criticScore = cand.critic && Number.isFinite(Number(cand.critic.score))
          ? Number(cand.critic.score)
          : (critics.length ? Number(critics[critics.length - 1].score) || 0 : 0);
        const rank = (cand.eval.ready ? 1000 : 0)
          + (criticAcceptable(cand.critic) ? 500 : 0)
          + (cand.text.length <= 30000 ? 200 : 0)
          + cand.eval.score + criticScore / 2 + idx * 0.01;
        return { cand, rank };
      }).sort((a, b) => b.rank - a.rank);
      let best = ranked[0].cand;
      // Bila kandidat terbaik masih melebihi batas keras 30.000 karakter, lakukan kompaksi (maks 2 percobaan).
      let compactSource = best.text;
      for (let attempt = 1; attempt <= 2 && compactSource.length > 30000; attempt += 1) {
        send('phase', { phase: 'revise', round: MAX_ROUNDS, maxRounds: MAX_ROUNDS, label: `Meringkas PRD agar ≤ 30.000 karakter (kompaksi ${attempt}/2, ${compactSource.length} karakter)…` });
        try {
          const cp = compactMessages(project, compactSource, { target: attempt === 1 ? 28000 : 27500, attempt });
          const compacted = (await streamChat(config, { system: cp.system, messages: cp.messages, onDelta: deltaFor('revise'), signal: ac.signal })).trim();
          if (!compacted || compacted.length >= compactSource.length) break;
          compactSource = compacted;
          const compactEval = evaluate(compacted);
          if (compacted.length <= 30000 && compactEval.ready) {
            best = { text: compacted, eval: compactEval, critic: best.critic, round: best.round, compacted: true };
            candidates.push({ text: compacted, eval: compactEval, critic: best.critic, round: MAX_ROUNDS, compacted: true });
            break;
          }
        } catch { break; }
      }
      finalText = best.text;
      if (best.critic) critic = best.critic;
      else if (critics.length) critic = critics[critics.length - 1];
      note = 'Generate PRD (mode ketat)';
      // Simpan ringkasan putaran reviewer untuk riwayat & audit.
      project.prdReview = {
        rounds: critics.length,
        revisions,
        history,
        candidates: candidates.map((cand) => ({
          round: cand.round,
          chars: cand.text.length,
          validatorScore: cand.eval.score,
          ready: cand.eval.ready,
          criticScore: cand.critic ? cand.critic.score : null,
          criticVerdict: cand.critic ? cand.critic.verdict : null,
          compacted: !!cand.compacted,
          chosen: cand === best,
        })),
      };
    }

    const doc = addDocument(project, finalText, 'PRD', note);
    project.step = Math.max(Number(project.step) || 1, 4);
    if (critic) {
      if (!Array.isArray(project.chat)) project.chat = [];
      const roundText = critics.map((cr, i) => `putaran ${i + 1}/${critics.length}: skor ${cr.score ?? '-'} · ${(cr.issues || []).length} isu`).join(' → ');
      const revisedNote = revisions > 0 ? `PRD diperbaiki otomatis (${revisions} revisi)` : 'draft dipakai';
      project.chat.push({
        role: 'assistant',
        content: `Reviewer ${roundText} · ${revisedNote}`,
        version: doc.version,
        createdAt: new Date().toISOString(),
      });
    }
    saveProject(project);
    send('done', { document: doc, version: doc.version, critic, critics, revisions });
  } catch (err) {
    send('error', { message: (err && err.message) || 'Gagal membuat PRD.' });
  } finally {
    if (!res.writableEnded) res.end();
  }
}

/* ---------------- API handlers ---------------- */

async function handleConfigPost(req, res) {
  const body = await readJson(req);
  const current = loadConfig();
  const provider = PROVIDERS.some((p) => p.id === body.provider) ? body.provider : current.provider;
  const next = normalizeConfig({
    provider,
    baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : current.baseUrl,
    apiKey: body.clearApiKey ? '' : (typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : current.apiKey),
    model: typeof body.model === 'string' ? body.model : current.model,
    temperature: body.temperature !== undefined ? body.temperature : current.temperature,
    maxTokens: body.maxTokens !== undefined ? body.maxTokens : current.maxTokens,
  });
  saveConfig(next);
  sendJson(res, 200, { ...publicConfig(), providers: PROVIDERS });
}

// Gabungkan config tersimpan dengan override dari form (tanpa menyimpan).
function configFromBody(body = {}) {
  const saved = loadConfig();
  return normalizeConfig({
    provider: PROVIDERS.some((p) => p.id === body.provider) ? body.provider : saved.provider,
    baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : saved.baseUrl,
    apiKey: typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : saved.apiKey,
    model: typeof body.model === 'string' ? body.model : saved.model,
    temperature: body.temperature !== undefined ? body.temperature : saved.temperature,
    maxTokens: body.maxTokens !== undefined ? body.maxTokens : saved.maxTokens,
  });
}

async function handleTitle(project, res) {
  if (!project.idea) throw httpError(400, 'Ide belum diisi.');
  const config = loadConfig();
  let title = '';
  try {
    const raw = await complete(config, titleMessages(project));
    title = cleanTitle(raw, project.idea);
  } catch {
    title = fallbackTitle(project.idea);
  }
  project.title = title;
  saveProject(project);
  sendJson(res, 200, { title, project });
}

async function handleQuestions(project, res) {
  if (!project.idea) throw httpError(400, 'Ide belum diisi.');
  const config = loadConfig();
  if (!project.title) {
    try {
      project.title = cleanTitle(await complete(config, titleMessages(project)), project.idea);
    } catch {
      project.title = fallbackTitle(project.idea);
    }
  }
  const raw = await complete(config, questionsMessages(project));
  const questions = normalizeQuestions(extractJson(raw));
  const oldAnswers = (project.questionAnswers && project.questionAnswers.answers) || {};
  const answers = {};
  for (const q of questions) {
    if (oldAnswers[q.id] !== undefined) answers[q.id] = oldAnswers[q.id];
    else answers[q.id] = Array.isArray(q.suggested) ? [...q.suggested] : (q.suggested || '');
  }
  project.questionAnswers = { questions, answers };
  project.step = Math.max(Number(project.step) || 1, 2);
  saveProject(project);
  sendJson(res, 200, { questions, questionAnswers: project.questionAnswers, title: project.title, project });
}

async function handleDocuments(project, req, res) {
  const body = await readJson(req);
  const content = String(body.content || '').trim();
  if (content.length < 20) throw httpError(400, 'Isi PRD terlalu pendek (minimal 20 karakter).');
  const doc = addDocument(project, content, 'PRD', String(body.note || 'Edit manual').slice(0, 100));
  project.step = Math.max(Number(project.step) || 1, 4);
  saveProject(project);
  sendJson(res, 200, { document: doc, version: doc.version, documents: project.documents, project });
}

async function handleRevise(project, req, res) {
  const body = await readJson(req);
  const instruction = String(body.instruction || '').trim();
  if (instruction.length < 3) throw httpError(400, 'Tulis instruksi revisi dulu.');
  if (!latestDocument(project)) throw httpError(400, 'Belum ada PRD untuk direvisi.');
  await streamPrd(res, project, { kind: 'revise', instruction });
}

async function handleFeatures(project, res) {
  const prd = latestDocument(project);
  if (!prd) throw httpError(400, 'Buat PRD dulu sebelum generate fitur.');
  const config = loadConfig();
  let product = null;
  let lastErr = null;
  // Coba prompt normal; bila output JSON tidak valid/terlalu panjang, ulangi sekali dengan prompt ringkas.
  for (const promptFn of [featuresMessages, featuresCompactMessages]) {
    try {
      const raw = await complete(config, promptFn(project, prd.content));
      product = normalizeFeatures(extractJson(raw));
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!product) throw new Error(`Gagal generate fitur: ${(lastErr && lastErr.message) || 'JSON tidak valid'}. Coba lagi atau gunakan model lain.`);

  // Perbaikan otomatis sekali bila ada FR di PRD yang belum tercakup requirementIds fitur.
  try {
    const frAll = allRequirementIds(prd.content, 'FR');
    const covered = new Set(product.flatMap((f) => f.requirementIds || []));
    const orphan = frAll.filter((id) => !covered.has(id));
    if (orphan.length) {
      const raw2 = await complete(config, featuresRepairMessages(project, prd.content, orphan));
      const repaired = normalizeFeatures(extractJson(raw2));
      const covered2 = new Set(repaired.flatMap((f) => f.requirementIds || []));
      const orphan2 = frAll.filter((id) => !covered2.has(id));
      if (orphan2.length < orphan.length) product = repaired;
    }
  } catch { /* pakai hasil pertama */ }

  let position = 0;
  const systemFeatures = SYSTEM_FEATURES.map((f) => ({
    id: newId(), parentId: null, name: f.name, summary: f.summary, spec: f.spec, phase: f.phase, kind: f.kind, status: 'planned', position: position++,
  }));
  const productFeatures = product.map((f) => ({ ...f, position: position++ }));
  project.features = [...systemFeatures, ...productFeatures];
  project.tasks = [];
  project.step = Math.max(Number(project.step) || 1, 5);
  saveProject(project);
  sendJson(res, 200, { features: project.features });
}

async function handleContracts(project, res) {
  const prd = latestDocument(project);
  if (!prd) throw httpError(400, 'Buat PRD dulu sebelum generate kontrak mesin.');
  const config = loadConfig();
  const build = async (prompts) => {
    const raw = await complete(config, prompts);
    const contracts = normalizeContracts(extractJson(raw));
    const validation = validateContracts(contracts, prd.content);
    return { contracts, validation };
  };
  let attempt = null;
  let firstErr = null;
  try { attempt = await build(contractsMessages(project, prd.content)); }
  catch (e) { firstErr = e; }

  // Bila hasil pertama gagal validasi statis (YAML/SQL), coba perbaiki sekali dengan umpan balik validator.
  let repaired = null;
  if (!attempt || !attempt.validation.ok) {
    try {
      const prev = attempt ? attempt.contracts : { openapiYaml: '', schemaSql: '' };
      const errors = attempt ? attempt.validation.errors : [`Hasil sebelumnya tidak bisa diproses: ${(firstErr && firstErr.message) || 'JSON tidak valid'}`];
      repaired = await build(contractsRepairMessages(project, prd.content, prev, errors));
    } catch { /* simpan hasil yang ada */ }
  }
  let pick = attempt;
  if (!pick) pick = repaired;
  else if (repaired) {
    const aOk = attempt.validation.ok;
    const rOk = repaired.validation.ok;
    if (!aOk && (rOk || repaired.validation.errors.length <= attempt.validation.errors.length)) pick = repaired;
  }
  if (!pick) throw new Error(`Gagal generate kontrak mesin: ${(firstErr && firstErr.message) || 'JSON tidak valid'}. Coba lagi atau gunakan model lain.`);

  project.contracts = {
    ...pick.contracts,
    generatedAt: new Date().toISOString(),
    model: config.model || '',
    prdVersion: prd.version,
    validation: pick.validation,
    attempts: repaired ? 2 : 1,
  };
  saveProject(project);
  sendJson(res, 200, { contracts: project.contracts });
}

async function handleTests(project, res) {
  const prd = latestDocument(project);
  if (!prd) throw httpError(400, 'Buat PRD dulu sebelum generate scaffold test.');
  const config = loadConfig();
  const raw = await complete(config, testsMessages(project, prd.content, prdEndpoints(prd.content)));
  const files = normalizeTests(extractJson(raw));
  project.tests = {
    files,
    generatedAt: new Date().toISOString(),
    model: config.model || '',
    prdVersion: prd.version,
    hasPlaywright: files.some((f) => /@playwright\/test/.test(f.content) || /\.spec\.(ts|js)$/.test(f.path)),
    hasVitest: files.some((f) => /from\s+['"]vitest['"]/.test(f.content) || /\.test\.(ts|js)$/.test(f.path)),
  };
  saveProject(project);
  sendJson(res, 200, { tests: project.tests });
}

async function handleRoadmap(project, res) {
  const prd = latestDocument(project);
  if (!prd) throw httpError(400, 'Buat PRD dulu sebelum generate roadmap.');
  const config = loadConfig();
  const product = (project.features || []).filter((f) => f.kind === 'feature');
  const list = product.length ? product : [{ name: '(belum ada daftar fitur — ambil dari PRD)', phase: 1, summary: '' }];
  const raw = await complete(config, roadmapMessages(project, prd.content, list));
  const roadmap = normalizeRoadmap(extractJson(raw));
  project.roadmap = roadmap;
  project.step = Math.max(Number(project.step) || 1, 6);
  saveProject(project);
  sendJson(res, 200, { roadmap });
}

async function handleTasks(project, res) {
  const prd = latestDocument(project);
  if (!prd) throw httpError(400, 'Buat PRD dulu sebelum generate task.');
  const product = (project.features || []).filter((f) => f.kind === 'feature');
  if (!product.length) throw httpError(400, 'Generate fitur dulu sebelum generate task.');
  const config = loadConfig();
  const raw = await complete(config, tasksMessages(project, prd.content, product));
  const generated = normalizeTasks(extractJson(raw), project.features);
  const systemIds = new Map((project.features || [])
    .filter((f) => ['prototype', 'implementation', 'testing'].includes(f.kind))
    .map((f) => [f.name.toLowerCase(), f.id]));
  const standard = SYSTEM_TASKS.map((t, i) => ({
    id: newId(), featureId: systemIds.get(t.feature.toLowerCase()) || null, title: t.title, description: t.description,
    layer: t.layer, priority: t.priority, status: 'todo', position: i,
  }));
  const rest = generated.map((t, i) => ({ ...t, position: standard.length + i }));
  project.tasks = [...standard, ...rest];
  project.step = Math.max(Number(project.step) || 1, 7);
  saveProject(project);
  sendJson(res, 200, { tasks: project.tasks });
}

function handlePatch(project, body) {
  if (typeof body.idea === 'string') project.idea = body.idea.trim().slice(0, 8000);
  if (body.language === 'id' || body.language === 'en') project.language = body.language;
  if (typeof body.title === 'string') project.title = body.title.trim().slice(0, 120);
  if (Number.isFinite(Number(body.step))) project.step = Math.min(7, Math.max(1, Math.round(Number(body.step))));
  if (body.techStack && typeof body.techStack === 'object') {
    const next = { ...(project.techStack || {}) };
    for (const key of ['backend', 'database', 'frontend', 'deployment']) {
      if (typeof body.techStack[key] === 'string') next[key] = body.techStack[key];
    }
    project.techStack = next;
  }
  if (typeof body.strictMode === 'boolean') project.strictMode = body.strictMode;
  if (typeof body.experience === 'string') project.experience = body.experience;
  if (typeof body.budget === 'string') project.budget = body.budget;
  if (Array.isArray(body.extras)) project.extras = body.extras.map((x) => String(x)).filter(Boolean).slice(0, 20);
  if (body.questionAnswers && typeof body.questionAnswers === 'object' && body.questionAnswers.answers && typeof body.questionAnswers.answers === 'object') {
    project.questionAnswers = project.questionAnswers || { questions: [], answers: {} };
    project.questionAnswers.answers = body.questionAnswers.answers;
  }
  if (Array.isArray(body.tasks)) {
    const statusById = new Map(body.tasks.filter((t) => t && t.id).map((t) => [t.id, t.status]));
    project.tasks = (project.tasks || []).map((t) => (statusById.has(t.id) && ['todo', 'doing', 'done'].includes(statusById.get(t.id))
      ? { ...t, status: statusById.get(t.id) }
      : t));
  }
  return project;
}

/* ---------------- Router ---------------- */

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);
  const pathname = decodeURIComponent(url.pathname);
  const method = req.method || 'GET';

  if (!pathname.startsWith('/api/')) {
    if (method !== 'GET' && method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
    return serveStatic(res, pathname);
  }

  if (pathname === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true });

  if (pathname === '/api/options' && method === 'GET') {
    return sendJson(res, 200, {
      techFields: TECH_FIELDS,
      experience: EXPERIENCE_OPTIONS,
      budget: BUDGET_OPTIONS,
      defaultTechStack: DEFAULT_TECH_STACK,
    });
  }

  if (pathname === '/api/config' && method === 'GET') {
    return sendJson(res, 200, { ...publicConfig(), providers: PROVIDERS });
  }
  if (pathname === '/api/config' && method === 'POST') return handleConfigPost(req, res);
  if (pathname === '/api/config/test' && method === 'POST') {
    try {
      const body = await readJson(req);
      const reply = await testConnection(configFromBody(body));
      return sendJson(res, 200, { ok: true, reply });
    } catch (err) {
      return sendJson(res, 200, { ok: false, error: err.message || 'Tes koneksi gagal.' });
    }
  }
  if (pathname === '/api/models' && (method === 'GET' || method === 'POST')) {
    try {
      const cfg = method === 'POST' ? configFromBody(await readJson(req)) : loadConfig();
      const models = await listModels(cfg);
      return sendJson(res, 200, { models });
    } catch (err) {
      return sendJson(res, 400, { error: err.message || 'Gagal mengambil daftar model.' });
    }
  }

  if (pathname === '/api/projects' && method === 'GET') {
    return sendJson(res, 200, { projects: listProjects() });
  }
  if (pathname === '/api/projects' && method === 'POST') {
    const body = await readJson(req);
    const idea = String(body.idea || '').trim();
    if (idea.length < 8) return sendJson(res, 400, { error: 'Ide terlalu pendek (minimal 8 karakter).' });
    const project = createProject({ idea, language: body.language });
    return sendJson(res, 201, { project });
  }

  const match = pathname.match(/^\/api\/projects\/([^/]+)(?:\/([a-z-]+))?$/);
  if (!match) return sendJson(res, 404, { error: 'Endpoint tidak ditemukan.' });
  const id = match[1];
  const action = match[2] || '';
  if (!isValidId(id)) return sendJson(res, 404, { error: 'Proyek tidak ditemukan.' });
  const project = getProject(id);
  if (!project) return sendJson(res, 404, { error: 'Proyek tidak ditemukan.' });

  if (!action) {
    if (method === 'GET') return sendJson(res, 200, { project });
    if (method === 'PATCH') {
      const body = await readJson(req);
      handlePatch(project, body);
      saveProject(project);
      return sendJson(res, 200, { project });
    }
    if (method === 'DELETE') {
      deleteProject(id);
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }

  if (action === 'readiness') {
    if (method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
    const stage = url.searchParams.get('stage') === 'prd' ? 'prd' : 'full';
    return sendJson(res, 200, { readiness: evaluateReadiness(project, { stage }) });
  }
  if (action === 'handoff') {
    if (method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed.' });
    const readiness = evaluateReadiness(project, { stage: 'full' });
    if (!readiness.ready && url.searchParams.get('force') !== '1') {
      return sendJson(res, 409, { error: `PRD belum siap diekspor (skor ${readiness.score}/100, ${readiness.blockers.length} blocker). Selesaikan isu dulu.`, readiness });
    }
    const files = buildHandoffFiles(project, readiness);
    return sendJson(res, 200, { files, readiness, approval: project.approval || null });
  }

  if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });

  if (action === 'title') return handleTitle(project, res);
  if (action === 'questions') return handleQuestions(project, res);
  if (action === 'prd') {
    const body = await readJson(req);
    const strict = body.strict !== undefined ? !!body.strict : project.strictMode !== false;
    return streamPrd(res, project, { kind: 'generate', strict });
  }
  if (action === 'revise') return handleRevise(project, req, res);
  if (action === 'documents') return handleDocuments(project, req, res);
  if (action === 'features') return handleFeatures(project, res);
  if (action === 'roadmap') return handleRoadmap(project, res);
  if (action === 'tasks') return handleTasks(project, res);
  if (action === 'contracts') return handleContracts(project, res);
  if (action === 'tests') return handleTests(project, res);
  if (action === 'approve') {
    const body = await readJson(req);
    const version = Number.parseInt(body.version, 10);
    const docs = Array.isArray(project.documents) ? project.documents : [];
    const doc = docs.find((d) => Number(d.version) === version) || docs[docs.length - 1];
    if (!doc) return sendJson(res, 400, { error: 'Belum ada PRD untuk disetujui.' });
    project.approval = { version: doc.version, approvedAt: new Date().toISOString() };
    saveProject(project);
    return sendJson(res, 200, { approval: project.approval, project });
  }

  return sendJson(res, 404, { error: 'Aksi tidak ditemukan.' });
}

const server = http.createServer(async (req, res) => {
  try {
    await route(req, res);
  } catch (err) {
    const status = Number(err && err.status) || 500;
    const message = (err && err.message) || 'Terjadi kesalahan server.';
    if (!res.headersSent) sendJson(res, status, { error: message });
    else {
      try { res.end(); } catch { /* ignore */ }
    }
  }
});

ensureDirs();
server.listen(PORT, HOST, () => {
  console.log(`PRD Studio berjalan di http://${HOST}:${PORT}`);
  console.log(`Data proyek: ${process.env.PRD_STUDIO_DATA_DIR ? path.resolve(process.env.PRD_STUDIO_DATA_DIR) : 'data/'} (relatif terhadap folder prd-studio)`);
  console.log('Buka alamat di atas di browser. Atur LLM di menu "Pengaturan LLM".');
});
