import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
export const DATA_DIR = process.env.PRD_STUDIO_DATA_DIR
  ? path.resolve(process.env.PRD_STUDIO_DATA_DIR)
  : path.join(ROOT_DIR, 'data');
export const CONFIG_PATH = process.env.PRD_STUDIO_CONFIG_PATH
  ? path.resolve(process.env.PRD_STUDIO_CONFIG_PATH)
  : path.join(ROOT_DIR, 'config.json');

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const DEFAULT_CONFIG = {
  provider: 'openai',
  baseUrl: '',
  apiKey: '',
  model: '',
  temperature: 0.7,
  maxTokens: 8192,
};

export function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function newId() {
  return crypto.randomUUID();
}

export function isValidId(id) {
  return ID_RE.test(String(id || ''));
}

/* ---------------- Config ---------------- */

export function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    return { ...DEFAULT_CONFIG, ...raw };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config) {
  const next = { ...DEFAULT_CONFIG, ...config };
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2));
  return next;
}

export function publicConfig() {
  const c = loadConfig();
  return {
    provider: c.provider,
    baseUrl: c.baseUrl,
    model: c.model,
    temperature: c.temperature,
    maxTokens: c.maxTokens,
    hasApiKey: !!c.apiKey,
  };
}

/* ---------------- Projects ---------------- */

function projectPath(id) {
  if (!isValidId(id)) throw new Error('ID proyek tidak valid.');
  return path.join(DATA_DIR, `${id}.json`);
}

export function createProject({ idea, language }) {
  ensureDirs();
  const now = new Date().toISOString();
  const project = {
    id: newId(),
    idea: String(idea || '').trim(),
    language: language === 'en' ? 'en' : 'id',
    title: '',
    status: 'draft',
    step: 1,
    techStack: { backend: 'ai-pilih', database: 'ai-pilih', frontend: 'ai-pilih', deployment: 'ai-pilih' },
    experience: '',
    budget: '',
    extras: [],
    questionAnswers: { questions: [], answers: {} },
    documents: [],
    features: [],
    roadmap: null,
    tasks: [],
    chat: [],
    strictMode: true,
    contracts: null,
    tests: null,
    approval: null,
    createdAt: now,
    updatedAt: now,
  };
  fs.writeFileSync(projectPath(project.id), JSON.stringify(project, null, 2));
  return project;
}

export function getProject(id) {
  try {
    return JSON.parse(fs.readFileSync(projectPath(id), 'utf8'));
  } catch {
    return null;
  }
}

export function saveProject(project) {
  ensureDirs();
  project.updatedAt = new Date().toISOString();
  fs.writeFileSync(projectPath(project.id), JSON.stringify(project, null, 2));
  return project;
}

export function deleteProject(id) {
  try {
    fs.unlinkSync(projectPath(id));
    return true;
  } catch {
    return false;
  }
}

export function listProjects() {
  ensureDirs();
  const out = [];
  for (const file of fs.readdirSync(DATA_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const p = JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
      if (!p || !p.id) continue;
      out.push({
        id: p.id,
        title: p.title || 'Tanpa judul',
        idea: p.idea || '',
        status: p.status || 'draft',
        step: p.step || 1,
        hasPrd: Array.isArray(p.documents) && p.documents.length > 0,
        prdVersion: Array.isArray(p.documents) ? p.documents.length : 0,
        featureCount: Array.isArray(p.features) ? p.features.filter((f) => f && f.kind === 'feature').length : 0,
        taskCount: Array.isArray(p.tasks) ? p.tasks.length : 0,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      });
    } catch {
      /* abaikan file rusak */
    }
  }
  out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return out;
}

export function latestDocument(project) {
  const docs = Array.isArray(project.documents) ? project.documents : [];
  return docs.length ? docs[docs.length - 1] : null;
}

export function addDocument(project, content, title = 'PRD', note = '') {
  const docs = Array.isArray(project.documents) ? project.documents : [];
  const version = docs.reduce((max, d) => Math.max(max, Number(d.version) || 0), 0) + 1;
  const doc = { version, title, content: String(content || '').trim(), note: String(note || ''), createdAt: new Date().toISOString() };
  docs.push(doc);
  project.documents = docs;
  project.status = 'completed';
  // Kontrak mesin (OpenAPI/SQL) & scaffold test lama tidak lagi sinkron dengan versi PRD baru.
  if ('contracts' in project) project.contracts = null;
  if ('tests' in project) project.tests = null;
  return doc;
}
