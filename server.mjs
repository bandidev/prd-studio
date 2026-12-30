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
  titleMessages, questionsMessages, prdMessages, reviseMessages, featuresMessages, roadmapMessages, tasksMessages,
  SYSTEM_FEATURES, SYSTEM_TASKS,
} from './lib/prompts.mjs';
import { extractJson, normalizeQuestions, normalizeFeatures, normalizeRoadmap, normalizeTasks } from './lib/parse.mjs';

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

async function streamPrd(res, project, { kind, instruction }) {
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
  send('start', { kind });
  try {
    const current = latestDocument(project);
    if (kind === 'revise' && !current) throw httpError(400, 'Belum ada PRD untuk direvisi.');
    const prompts = kind === 'revise'
      ? reviseMessages(project, current.content, instruction)
      : prdMessages(project);
    const text = await streamChat(config, {
      system: prompts.system,
      messages: prompts.messages,
      onDelta: (delta) => send('delta', { text: delta }),
      signal: ac.signal,
    });
    const clean = String(text || '').trim();
    if (!clean) throw new Error('LLM mengembalikan PRD kosong.');
    const doc = addDocument(project, clean, 'PRD');
    project.step = Math.max(Number(project.step) || 1, 4);
    if (kind === 'revise') {
      if (!Array.isArray(project.chat)) project.chat = [];
      project.chat.push({ role: 'user', content: instruction, createdAt: new Date().toISOString() });
      project.chat.push({ role: 'assistant', content: `PRD direvisi → versi ${doc.version}`, version: doc.version, createdAt: new Date().toISOString() });
    }
    saveProject(project);
    send('done', { document: doc, version: doc.version });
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
  const doc = addDocument(project, content, 'PRD');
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
  const raw = await complete(config, featuresMessages(project, prd.content));
  const product = normalizeFeatures(extractJson(raw));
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

  if (method !== 'POST') return sendJson(res, 405, { error: 'Method not allowed.' });

  if (action === 'title') return handleTitle(project, res);
  if (action === 'questions') return handleQuestions(project, res);
  if (action === 'prd') return streamPrd(res, project, { kind: 'generate' });
  if (action === 'revise') return handleRevise(project, req, res);
  if (action === 'documents') return handleDocuments(project, req, res);
  if (action === 'features') return handleFeatures(project, res);
  if (action === 'roadmap') return handleRoadmap(project, res);
  if (action === 'tasks') return handleTasks(project, res);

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
