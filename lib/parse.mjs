import crypto from 'node:crypto';

export function newId() {
  return crypto.randomUUID();
}

/* ---------------- JSON extraction ---------------- */

export function extractJson(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Respons AI kosong.');
  let t = text.trim();
  const wholeFence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (wholeFence) t = wholeFence[1].trim();
  try { return JSON.parse(t); } catch { /* lanjut */ }

  const starts = [];
  const oi = t.indexOf('{');
  const ai = t.indexOf('[');
  if (oi !== -1) starts.push([oi, '}']);
  if (ai !== -1) starts.push([ai, ']']);
  starts.sort((a, b) => a[0] - b[0]);
  for (const [start, close] of starts) {
    const end = t.lastIndexOf(close);
    if (end > start) {
      const candidate = t.slice(start, end + 1);
      try { return JSON.parse(candidate); } catch { /* coba perbaikan ringan */ }
      try { return JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1')); } catch { /* coba berikutnya */ }
    }
  }
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try { return JSON.parse(fence[1].trim()); } catch { /* lanjut */ }
  }
  throw new Error('Respons AI bukan JSON yang valid.');
}

/* ---------------- Questions ---------------- */

export function normalizeQuestions(raw) {
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.questions) ? raw.questions : null);
  if (!arr) throw new Error('Format pertanyaan dari AI tidak dikenali.');
  const out = [];
  const seen = new Set();

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const question = String(item.question || item.q || '').trim();
    if (!question) continue;

    let id = String(item.id || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || `q-${out.length + 1}`;
    while (seen.has(id)) id = `${id}-${out.length + 1}`;
    seen.add(id);

    let type = String(item.type || 'text').toLowerCase().replace(/[\s-]+/g, '_');
    if (['single_choice', 'single', 'choice', 'select', 'radio'].includes(type)) type = 'single_choice';
    else if (['multi_choice', 'multi', 'multiple', 'multiple_choice', 'checkbox', 'checkboxes'].includes(type)) type = 'multi_choice';
    else type = 'text';

    let options = Array.isArray(item.options) ? item.options.map((o) => String(o).trim()).filter(Boolean) : [];
    options = [...new Set(options)];
    let suggested = item.suggested ?? item.suggestion ?? '';

    if (type === 'text') {
      suggested = Array.isArray(suggested) ? suggested.join(' ') : String(suggested).trim();
      options = [];
    } else if (type === 'single_choice') {
      suggested = Array.isArray(suggested) ? String(suggested[0] || '') : String(suggested).trim();
      if (!options.length && suggested) options = [suggested];
      if (suggested && !options.includes(suggested)) options.unshift(suggested);
      if (!suggested && options.length) suggested = options[0];
      if (!options.length) { type = 'text'; suggested = ''; }
    } else {
      suggested = Array.isArray(suggested) ? suggested.map(String) : (suggested ? [String(suggested)] : []);
      for (const s of suggested) if (!options.includes(s)) options.push(s);
      if (!options.length) { type = 'text'; suggested = ''; }
    }

    out.push({
      id,
      question,
      type,
      options,
      required: item.required !== false,
      suggested,
      basis: item.basis === 'chat' ? 'chat' : 'guess',
    });
    if (out.length >= 8) break;
  }
  if (!out.length) throw new Error('AI tidak mengembalikan pertanyaan yang valid.');
  return out;
}

/* ---------------- Features ---------------- */

function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanName(value, max = 60) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanReqIds(value) {
  const arr = Array.isArray(value) ? value : (typeof value === 'string' ? value.split(/[,\s;]+/) : []);
  const out = [];
  for (const x of arr) {
    const id = String(x || '').trim().toUpperCase();
    if (/^(FR|NFR|BR)-\d{1,4}$/.test(id) && !out.includes(id)) out.push(id);
    if (out.length >= 20) break;
  }
  return out;
}

export function normalizeFeatures(raw) {
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.features) ? raw.features : null);
  if (!arr) throw new Error('Format fitur dari AI tidak dikenali.');
  const flat = [];
  let rootPos = 0;

  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const name = cleanName(item.name || item.title);
    if (!name) continue;
    if (/^(prototipe|implementasi|testing)$/i.test(name)) continue; // fitur sistem ditambahkan terpisah
    const phase = clampInt(item.phase, 1, 9, 1);
    const summary = String(item.summary || item.description || '').replace(/\s+/g, ' ').trim();
    const spec = String(item.spec || item.specification || '').trim();
    const acceptanceCriteria = String(item.acceptanceCriteria || item.acceptance_criteria || item.acceptance || '').trim();
    const requirementIds = cleanReqIds(item.requirementIds || item.requirement_ids || item.frIds || item.requirements);
    const rootId = newId();
    flat.push({
      id: rootId,
      parentId: null,
      name,
      summary,
      spec,
      acceptanceCriteria,
      requirementIds,
      phase,
      kind: 'feature',
      status: 'planned',
      position: rootPos,
    });
    rootPos += 1;

    const subs = item.subFeatures || item.subfeatures || item.sub_features || item.children || [];
    if (Array.isArray(subs)) {
      let subPos = 0;
      for (const sub of subs.slice(0, 8)) {
        if (!sub || typeof sub !== 'object') continue;
        const subName = cleanName(sub.name || sub.title);
        if (!subName) continue;
        flat.push({
          id: newId(),
          parentId: rootId,
          name: subName,
          summary: String(sub.summary || sub.description || '').replace(/\s+/g, ' ').trim(),
          spec: String(sub.spec || sub.specification || '').trim(),
          acceptanceCriteria: String(sub.acceptanceCriteria || sub.acceptance_criteria || sub.acceptance || '').trim(),
          requirementIds: cleanReqIds(sub.requirementIds || sub.requirement_ids || sub.frIds || sub.requirements),
          phase,
          kind: 'feature',
          status: 'planned',
          position: subPos,
        });
        subPos += 1;
      }
    }
    if (rootPos >= 12) break;
  }
  if (!flat.length) throw new Error('AI tidak mengembalikan fitur yang valid.');
  return flat;
}

/* ---------------- Critic (reviewer PRD) ---------------- */

export function normalizeCritic(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const score = Math.min(100, Math.max(0, Math.round(Number(src.score) || 0)));
  const verdict = src.verdict === 'siap' ? 'siap' : 'perlu_perbaikan';
  const issues = (Array.isArray(src.issues) ? src.issues : []).slice(0, 15).map((x) => ({
    section: cleanName(x && (x.section || x.bagian), 80),
    severity: ['blocker', 'major', 'minor'].includes(x && x.severity) ? x.severity : 'major',
    problem: String((x && (x.problem || x.issue || x.message)) || '').trim(),
    fix: String((x && (x.fix || x.suggestion || x.recommendation)) || '').trim(),
  })).filter((x) => x.problem || x.fix);
  return { score, verdict, summary: String(src.summary || '').trim(), issues };
}

/* ---------------- Kontrak mesin (OpenAPI + SQL) ---------------- */

function stripFence(text) {
  let t = String(text || '').trim();
  const m = t.match(/^```[a-zA-Z0-9_-]*\s*\r?\n([\s\S]*?)\r?\n```$/);
  if (m) t = m[1].trim();
  return t;
}

export function normalizeContracts(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const openapiYaml = stripFence(src.openapiYaml || src.openapi_yaml || src.openapi || '');
  const schemaSql = stripFence(src.schemaSql || src.schema_sql || src.schema || src.sql || '');
  if (!openapiYaml || !/openapi\s*:/i.test(openapiYaml) || !/paths\s*:/i.test(openapiYaml)) {
    throw new Error('OpenAPI YAML dari AI tidak valid (harus memuat "openapi:" dan "paths:").');
  }
  if (!schemaSql || !/create\s+table/i.test(schemaSql)) {
    throw new Error('DDL SQL dari AI tidak valid (harus memuat CREATE TABLE).');
  }
  return { openapiYaml, schemaSql };
}

/* ---------------- Scaffold test executable ---------------- */

export function normalizeTests(raw) {
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.files) ? raw.files : null);
  if (!arr) throw new Error('Format file test dari AI tidak dikenali.');
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    let p = String(item.path || item.name || item.file || '').trim().replace(/\\/g, '/').replace(/^\.?\//, '');
    let content = stripFence(item.content || item.code || '');
    if (!p || !content) continue;
    if (!p.startsWith('tests/')) p = `tests/${p}`;
    if (!/\.(ts|tsx|js|mjs|cjs)$/i.test(p)) p += '.ts';
    if (p.length > 120 || !/^[A-Za-z0-9_\-./]+$/.test(p) || p.split('/').includes('..')) continue;
    if (seen.has(p)) continue;
    seen.add(p);
    if (content.length > 20000) content = content.slice(0, 20000);
    out.push({ path: p, content });
    if (out.length >= 12) break;
  }
  if (!out.length) throw new Error('AI tidak mengembalikan file test yang valid.');
  return out;
}

/* ---------------- Roadmap ---------------- */

export function normalizeRoadmap(raw) {
  const src = Array.isArray(raw) ? { phases: raw, stages: [] } : (raw || {});
  const phases = [];
  for (const p of Array.isArray(src.phases) ? src.phases : []) {
    if (!p || typeof p !== 'object') continue;
    const name = cleanName(p.name || p.title, 80);
    if (!name) continue;
    phases.push({
      name,
      goal: String(p.goal || p.description || '').trim(),
      features: (Array.isArray(p.features) ? p.features : []).map((f) => cleanName(typeof f === 'string' ? f : f && f.name, 80)).filter(Boolean),
      deliverables: (Array.isArray(p.deliverables) ? p.deliverables : []).map((d) => String(d).trim()).filter(Boolean),
      exitCriteria: (Array.isArray(p.exitCriteria) ? p.exitCriteria : (Array.isArray(p.exit_criteria) ? p.exit_criteria : [])).map((d) => String(d).trim()).filter(Boolean),
    });
    if (phases.length >= 6) break;
  }
  const stages = [];
  for (const s of Array.isArray(src.stages) ? src.stages : []) {
    if (!s || typeof s !== 'object') continue;
    const name = cleanName(s.name || s.title, 80);
    if (!name) continue;
    stages.push({
      name,
      description: String(s.description || s.goal || '').trim(),
      phases: (Array.isArray(s.phases) ? s.phases : []).map((x) => {
        const n = Number.parseInt(x, 10);
        return Number.isNaN(n) ? String(x).trim() : n;
      }).filter((x) => x !== ''),
    });
    if (stages.length >= 5) break;
  }
  if (!phases.length) throw new Error('AI tidak mengembalikan roadmap yang valid.');
  return { phases, stages };
}

/* ---------------- Tasks ---------------- */

const LAYERS = ['frontend', 'backend', 'database', 'devops', 'testing', 'prototype', 'other'];
const PRIORITIES = ['high', 'medium', 'low'];

export function normalizeTasks(raw, features) {
  const arr = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.tasks) ? raw.tasks : null);
  if (!arr) throw new Error('Format task dari AI tidak dikenali.');

  const byName = new Map();
  const byId = new Map();
  for (const f of features || []) {
    byName.set(String(f.name || '').trim().toLowerCase(), f.id);
    byId.set(f.id, f.id);
  }
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const title = cleanName(item.title || item.name, 120);
    if (!title) continue;
    const featureRaw = String(item.feature || item.featureName || item.feature_name || '').trim();
    const featureId = byId.get(featureRaw) || byName.get(featureRaw.toLowerCase()) || null;
    const key = `${featureId || 'none'}::${title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let layer = String(item.layer || '').toLowerCase().trim();
    if (!LAYERS.includes(layer)) layer = null;
    let priority = String(item.priority || '').toLowerCase().trim();
    if (!PRIORITIES.includes(priority)) priority = 'medium';
    out.push({
      id: newId(),
      featureId,
      title,
      description: String(item.description || '').trim(),
      layer,
      priority,
      status: 'todo',
      position: out.length,
    });
    if (out.length >= 250) break;
  }
  if (!out.length) throw new Error('AI tidak mengembalikan task yang valid.');
  return out;
}
