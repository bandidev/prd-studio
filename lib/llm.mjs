// Adapter LLM: OpenAI-compatible (9router/OpenAI/OpenRouter/DeepSeek/Ollama/...), Google Gemini, Anthropic.
// Semua panggilan dilakukan dari server lokal (tidak ada CORS, API key tidak pernah dikirim ke pihak lain).

export const PROVIDERS = [
  {
    id: 'openai',
    label: 'OpenAI-compatible (9router, OpenAI, OpenRouter, DeepSeek, Ollama, dll.)',
    defaultBaseUrl: 'https://api.openai.com/v1',
    modelHint: 'mis. nama model di 9router / gpt-4.1-mini',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    modelHint: 'mis. gemini-2.5-flash',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    modelHint: 'mis. claude-sonnet-4-5',
  },
];

export function providerInfo(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

export function normalizeConfig(config = {}) {
  const provider = PROVIDERS.some((p) => p.id === config.provider) ? config.provider : 'openai';
  const temperature = Number.isFinite(Number(config.temperature)) ? Math.min(2, Math.max(0, Number(config.temperature))) : 0.7;
  const maxTokens = Number.isFinite(Number(config.maxTokens)) ? Math.min(262144, Math.max(256, Math.round(Number(config.maxTokens)))) : 8192;
  return {
    provider,
    baseUrl: String(config.baseUrl || '').trim().replace(/\/+$/, ''),
    apiKey: String(config.apiKey || '').trim(),
    model: String(config.model || '').trim(),
    temperature,
    maxTokens,
  };
}

export function resolveBaseUrl(config) {
  const cfg = normalizeConfig(config);
  return cfg.baseUrl || providerInfo(cfg.provider).defaultBaseUrl;
}

async function readError(res) {
  let text = '';
  try { text = await res.text(); } catch { /* ignore */ }
  let message = text.slice(0, 500);
  try {
    const j = JSON.parse(text);
    const e = j.error;
    if (e) message = typeof e === 'string' ? e : (e.message || JSON.stringify(e));
    else if (j.message) message = j.message;
    else if (j.detail) message = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
  } catch { /* bukan JSON */ }
  return `LLM error (HTTP ${res.status})${message ? `: ${message}` : ''}`;
}

// Pembaca Server-Sent Events yang toleran terhadap \r\n dan potongan chunk.
async function readSSE(res, onData) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  const emit = async (rawEvent) => {
    const dataLines = rawEvent
      .split(/\r?\n/)
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).replace(/^ /, ''));
    if (dataLines.length) await onData(dataLines.join('\n'));
  };
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    while (true) {
      const m = buf.match(/\r?\n\r?\n/);
      if (!m) break;
      const rawEvent = buf.slice(0, m.index);
      buf = buf.slice(m.index + m[0].length);
      await emit(rawEvent);
    }
  }
  buf += decoder.decode();
  if (buf.trim()) await emit(buf);
}

function sseErrorMessage(data) {
  if (!data || data === '[DONE]') return null;
  try {
    const j = JSON.parse(data);
    if (j && j.error) {
      const e = j.error;
      return typeof e === 'string' ? e : (e.message || JSON.stringify(e));
    }
  } catch { /* bukan JSON */ }
  return null;
}

/* ---------------- OpenAI-compatible ---------------- */

async function openaiStream(cfg, { system, messages, onDelta, signal }) {
  const base = resolveBaseUrl(cfg);
  const url = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
  const body = {
    model: cfg.model,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      ...messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '') })),
    ],
    stream: true,
    temperature: cfg.temperature,
    max_tokens: cfg.maxTokens,
  };
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error(await readError(res));
  const ct = res.headers.get('content-type') || '';
  let full = '';
  if (!ct.includes('event-stream')) {
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      const choice = j.choices && j.choices[0];
      full = (choice && ((choice.message && choice.message.content) || choice.text)) || '';
    } catch {
      full = text;
    }
    if (full) {
      if (onDelta) onDelta(full);
      return full;
    }
    throw new Error('LLM mengembalikan respons kosong.');
  }
  await readSSE(res, async (data) => {
    if (data === '[DONE]') return;
    const sseErr = sseErrorMessage(data);
    if (sseErr) throw new Error(`LLM error: ${sseErr}`);
    let j;
    try { j = JSON.parse(data); } catch { return; }
    const choice = j.choices && j.choices[0];
    if (!choice) return;
    let text = '';
    const delta = choice.delta || choice.message;
    if (delta) {
      if (typeof delta.content === 'string') text = delta.content;
      else if (Array.isArray(delta.content)) text = delta.content.map((p) => (typeof p === 'string' ? p : (p && p.text) || '')).join('');
    } else if (typeof choice.text === 'string') {
      text = choice.text;
    }
    if (text) {
      full += text;
      if (onDelta) onDelta(text);
    }
  });
  return full;
}

/* ---------------- Google Gemini ---------------- */

async function geminiStream(cfg, { system, messages, onDelta, signal }) {
  const base = resolveBaseUrl(cfg);
  const url = `${base}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey || '')}`;
  const body = {
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content ?? '') }] })),
    generationConfig: { temperature: cfg.temperature, maxOutputTokens: cfg.maxTokens },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(await readError(res));
  const ct = res.headers.get('content-type') || '';
  let full = '';
  const handle = (j) => {
    if (!j || typeof j !== 'object') return;
    if (j.error) throw new Error(`LLM error: ${j.error.message || JSON.stringify(j.error)}`);
    if (j.promptFeedback && j.promptFeedback.blockReason && !full) throw new Error(`LLM memblokir prompt (${j.promptFeedback.blockReason}).`);
    const cand = j.candidates && j.candidates[0];
    if (!cand) return;
    const parts = (cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
    const text = parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
    if (text) {
      full += text;
      if (onDelta) onDelta(text);
    }
  };
  if (!ct.includes('event-stream')) {
    const text = await res.text();
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('Respons Gemini tidak valid.'); }
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) handle(item);
    return full;
  }
  await readSSE(res, async (data) => {
    let j;
    try { j = JSON.parse(data); } catch { return; }
    handle(j);
  });
  return full;
}

/* ---------------- Anthropic ---------------- */

async function anthropicStream(cfg, { system, messages, onDelta, signal }) {
  const base = resolveBaseUrl(cfg);
  const url = /\/messages$/.test(base) ? base : `${base}/messages`;
  const body = {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    temperature: cfg.temperature,
    ...(system ? { system } : {}),
    messages: messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content ?? '') })),
    stream: true,
  };
  const headers = { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' };
  if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  if (!res.ok) throw new Error(await readError(res));
  const ct = res.headers.get('content-type') || '';
  let full = '';
  if (!ct.includes('event-stream')) {
    const text = await res.text();
    let j;
    try { j = JSON.parse(text); } catch { throw new Error('Respons Anthropic tidak valid.'); }
    const t = (Array.isArray(j.content) ? j.content : []).map((p) => p.text || '').join('');
    if (t) {
      full = t;
      if (onDelta) onDelta(t);
    }
    return full;
  }
  await readSSE(res, async (data) => {
    let j;
    try { j = JSON.parse(data); } catch { return; }
    if (j.type === 'error') throw new Error(`LLM error: ${(j.error && j.error.message) || 'unknown'}`);
    if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta' && j.delta.text) {
      full += j.delta.text;
      if (onDelta) onDelta(j.delta.text);
    }
  });
  return full;
}

/* ---------------- Public API ---------------- */

export async function streamChat(config, { system = '', messages = [], onDelta, signal } = {}) {
  const cfg = normalizeConfig(config);
  if (!cfg.model) throw new Error('Model belum diisi. Buka Pengaturan LLM untuk memilih model.');
  if ((cfg.provider === 'gemini' || cfg.provider === 'anthropic') && !cfg.apiKey) {
    throw new Error('API key belum diisi di Pengaturan LLM.');
  }
  const timeout = AbortSignal.timeout(300000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const fn = cfg.provider === 'gemini' ? geminiStream : cfg.provider === 'anthropic' ? anthropicStream : openaiStream;
  try {
    const text = await fn(cfg, { system, messages, onDelta, signal: combined });
    if (!text || !text.trim()) throw new Error('LLM mengembalikan respons kosong.');
    return text;
  } catch (err) {
    if (err && err.name === 'TimeoutError') throw new Error('LLM tidak merespons (timeout 5 menit). Coba lagi atau turunkan max token.');
    if (err && err.name === 'AbortError') throw new Error('Permintaan dibatalkan.');
    if (err instanceof TypeError && /fetch failed/i.test(String(err.message))) {
      throw new Error('Tidak dapat terhubung ke LLM. Periksa Base URL dan pastikan server LLM (mis. 9router) berjalan.');
    }
    throw err;
  }
}

export async function complete(config, { system = '', messages = [], signal } = {}) {
  return streamChat(config, { system, messages, signal });
}

export async function testConnection(config) {
  const reply = await streamChat(config, {
    system: 'Kamu asisten yang patuh. Balas sangat singkat.',
    messages: [{ role: 'user', content: 'Balas persis satu kata: OK' }],
  });
  return reply.trim().slice(0, 80);
}

export async function listModels(config) {
  const cfg = normalizeConfig(config);
  const base = resolveBaseUrl(cfg);
  const signal = AbortSignal.timeout(30000);
  let ids = [];
  try {
    if (cfg.provider === 'gemini') {
      const res = await fetch(`${base}/models?key=${encodeURIComponent(cfg.apiKey || '')}`, { signal });
      if (!res.ok) throw new Error(await readError(res));
      const j = await res.json();
      ids = (j.models || []).map((m) => String(m.name || '').replace(/^models\//, '')).filter(Boolean);
    } else if (cfg.provider === 'anthropic') {
      const res = await fetch(`${base}/models`, {
        headers: { 'x-api-key': cfg.apiKey || '', 'anthropic-version': '2023-06-01' },
        signal,
      });
      if (!res.ok) throw new Error(await readError(res));
      const j = await res.json();
      ids = (j.data || []).map((m) => m.id).filter(Boolean);
    } else {
      const headers = {};
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      const res = await fetch(`${base}/models`, { headers, signal });
      if (!res.ok) throw new Error(await readError(res));
      const j = await res.json();
      const arr = Array.isArray(j.data) ? j.data : (Array.isArray(j.models) ? j.models : []);
      ids = arr.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean).map((s) => String(s).replace(/^models\//, ''));
    }
  } catch (err) {
    if (err && err.name === 'TimeoutError') throw new Error('Timeout saat mengambil daftar model.');
    if (err instanceof TypeError) throw new Error('Tidak dapat terhubung ke LLM untuk mengambil daftar model.');
    throw err;
  }
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}
