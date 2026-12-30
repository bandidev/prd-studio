/* PRD Studio lokal — vanilla JS SPA. Data & API key tersimpan di komputermu sendiri. */
(() => {
  'use strict';

  /* =====================================================================
   * State
   * ===================================================================== */

  const state = {
    route: { name: 'dashboard' },
    config: null,
    options: null,
    projects: [],
    project: null,
    step: 1,
    loading: {
      projects: false,
      project: false,
      questions: false,
      features: false,
      roadmap: false,
      tasks: false,
      savingDoc: false,
    },
    stream: null, // { kind, text, phase, phaseLabel, critic, controller }
    editor: { version: null, content: '', loadedContent: '', mode: 'write' },
    answers: {},
    reviseText: '',
    autoQuestions: false,
    readiness: null,
    showReadiness: false,
    handoffFiles: null,
    approvalBusy: false,
    contractsBusy: false,
    testsBusy: false,
    settings: null,
    settingsUi: { models: [], modelsLoading: false, modelsError: null, testing: false, testResult: null, saving: false },
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
    copy: 'M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z M5 15H4a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1',
    plus: 'M12 5v14 M5 12h14',
    trash: 'M3 6h18 M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6 M10 11v6 M14 11v6',
    arrowLeft: 'M19 12H5 M12 19l-7-7 7-7',
    arrowRight: 'M5 12h14 M12 5l7 7-7 7',
    refresh: 'M21 12a9 9 0 1 1-2.64-6.36 M21 3v6h-6',
    sparkles: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z',
    check: 'M20 6L9 17l-5-5',
    external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3',
  };

  /* =====================================================================
   * DOM helpers
   * ===================================================================== */

  function appendChildren(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    appendChildren(node, children);
    return node;
  }

  function svgIcon(name, size = 15) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[name] || '');
    svg.append(path);
    return svg;
  }

  function badge(text, cls = '') {
    return el('span', { class: `badge ${cls}`.trim(), text });
  }

  function chip(text, cls = '') {
    return el('span', { class: `chip ${cls}`.trim(), text });
  }

  function spinner(small = false) {
    return el('span', { class: `spinner${small ? ' sm' : ''}`, 'aria-hidden': 'true' });
  }

  /* =====================================================================
   * Formatting helpers
   * ===================================================================== */

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function formatDate(iso, withTime = false) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('id-ID', withTime
        ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
        : { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
  }

  function cloneAnswers(answers) {
    const out = {};
    for (const [k, v] of Object.entries(answers || {})) out[k] = Array.isArray(v) ? [...v] : v;
    return out;
  }

  function latestDoc(project) {
    const docs = (project && project.documents) || [];
    return docs.length ? docs[docs.length - 1] : null;
  }

  function techLabel(key, value) {
    const field = (state.options && state.options.techFields || []).find((f) => f.key === key);
    const found = field && field.options.find((o) => o.value === value);
    return found ? found.label : (value || '-');
  }

  function stackLabelsFor(project) {
    const out = {};
    for (const field of (state.options && state.options.techFields) || []) {
      out[field.key] = techLabel(field.key, (project.techStack && project.techStack[field.key]) || 'ai-pilih');
    }
    return out;
  }

  function providerById(id) {
    const list = (state.config && state.config.providers) || [];
    return list.find((p) => p.id === id) || list[0] || null;
  }

  function configReady() {
    const c = state.config;
    if (!c || !c.model) return false;
    if (c.provider === 'openai') return true; // OpenAI-compatible boleh tanpa key (Ollama/LM Studio)
    return !!c.hasApiKey;
  }

  /* =====================================================================
   * API & streaming
   * ===================================================================== */

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method,
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('Tidak dapat terhubung ke server lokal PRD Studio. Pastikan `node server.mjs` masih berjalan.');
    }
    const ct = res.headers.get('content-type') || '';
    if (!res.ok) {
      let message = `Permintaan gagal (HTTP ${res.status}).`;
      if (ct.includes('json')) {
        try { const j = await res.json(); if (j && j.error) message = j.error; } catch { /* ignore */ }
      }
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    if (!ct.includes('json')) return res.text();
    return res.json();
  }

  async function streamPost(path, body, { onDelta, onEvent, signal } = {}) {
    let res;
    try {
      res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal,
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      throw new Error('Tidak dapat terhubung ke server lokal PRD Studio.');
    }
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('event-stream')) {
      let message = `Permintaan gagal (HTTP ${res.status}).`;
      if (ct.includes('json')) {
        try { const j = await res.json(); if (j && j.error) message = j.error; } catch { /* ignore */ }
      }
      throw new Error(message);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let final = null;
    let streamErr = null;

    const handleEvent = (raw) => {
      const lines = raw.split(/\r?\n/);
      let event = 'message';
      const dataLines = [];
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
      }
      if (!dataLines.length) return;
      let data;
      try { data = JSON.parse(dataLines.join('\n')); } catch { return; }
      if (event === 'delta' && data.text) { if (onDelta) onDelta(data.text); }
      else if (event === 'done') final = data;
      else if (event === 'error') streamErr = data.message || 'Terjadi kesalahan.';
      else if (onEvent) onEvent(event, data);
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      while (true) {
        const m = buf.match(/\r?\n\r?\n/);
        if (!m) break;
        handleEvent(buf.slice(0, m.index));
        buf = buf.slice(m.index + m[0].length);
      }
    }
    buf += decoder.decode();
    if (buf.trim()) handleEvent(buf);
    if (streamErr) throw new Error(streamErr);
    if (!final) throw new Error('Streaming selesai tanpa hasil.');
    return final;
  }

  async function loadConfig() {
    const data = await api('/api/config');
    state.config = data;
  }

  async function loadOptions() {
    if (!state.options) state.options = await api('/api/options');
  }

  async function loadProjects() {
    state.loading.projects = true;
    try {
      const data = await api('/api/projects');
      state.projects = Array.isArray(data.projects) ? data.projects : [];
    } catch (e) {
      state.projects = [];
      toast(e.message, 'error');
    } finally {
      state.loading.projects = false;
    }
  }

  /* =====================================================================
   * Safe markdown renderer (DOM only)
   * ===================================================================== */

  function inlineMd(text) {
    const frag = document.createDocumentFragment();
    const re = /(\*\*[^*]+\*\*)|(`[^`]+`)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|\n/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      if (m.index > last) frag.append(document.createTextNode(text.slice(last, m.index)));
      if (m[1]) frag.append(el('strong', {}, m[1].slice(2, -2)));
      else if (m[2]) frag.append(el('code', { class: 'md-code' }, m[2].slice(1, -1)));
      else if (m[3]) {
        const label = m[3].slice(1, m[3].indexOf(']('));
        frag.append(el('a', { href: m[4], target: '_blank', rel: 'noopener noreferrer', class: 'md-link' }, label));
      } else if (m[0] === '\n') {
        frag.append(el('br'));
      }
      last = re.lastIndex;
    }
    if (last < text.length) frag.append(document.createTextNode(text.slice(last)));
    return frag;
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    return s.split('|').map((c) => c.trim());
  }

  function isTableSeparator(line) {
    return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
  }

  function renderMarkdown(container, markdown) {
    const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
    let i = 0;
    let code = null;
    const listStack = [];

    const closeCode = () => { if (code) { container.append(code.pre); code = null; } };
    const closeLists = (minIndent = -1) => {
      while (listStack.length && listStack[listStack.length - 1].indent > minIndent) listStack.pop();
    };

    while (i < lines.length) {
      const line = lines[i];

      if (/^\s*```/.test(line)) {
        closeLists();
        if (code) closeCode();
        else {
          const codeEl = el('code');
          const pre = el('pre', { class: 'md-pre' }, codeEl);
          code = { pre, codeEl, hasLine: false };
        }
        i += 1;
        continue;
      }
      if (code) {
        code.codeEl.append(document.createTextNode(`${code.hasLine ? '\n' : ''}${line}`));
        code.hasLine = true;
        i += 1;
        continue;
      }
      if (!line.trim()) {
        closeLists();
        i += 1;
        continue;
      }

      const heading = line.match(/^(#{1,5})\s+(.*)$/);
      if (heading) {
        closeLists();
        const level = heading[1].length;
        container.append(el(`h${level}`, { class: `md-h${level}` }, inlineMd(heading[2].trim())));
        i += 1;
        continue;
      }

      if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
        closeLists();
        container.append(el('hr', { class: 'md-hr' }));
        i += 1;
        continue;
      }

      // Tabel Markdown
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        closeLists();
        const header = splitTableRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { rows.push(splitTableRow(lines[i])); i += 1; }
        const table = el('table', { class: 'md-table' });
        const thead = el('thead');
        const trh = el('tr');
        for (const h of header) trh.append(el('th', {}, inlineMd(h)));
        thead.append(trh);
        table.append(thead);
        const tbody = el('tbody');
        for (const row of rows) {
          const tr = el('tr');
          for (let c = 0; c < header.length; c += 1) tr.append(el('td', {}, inlineMd(row[c] || '')));
          tbody.append(tr);
        }
        table.append(tbody);
        container.append(el('div', { class: 'md-table-wrap' }, table));
        continue;
      }

      // List (mendukung nested berdasarkan indentasi)
      const liMatch = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (liMatch) {
        const indent = liMatch[1].replace(/\t/g, '  ').length;
        const tag = /\d/.test(liMatch[2]) ? 'ol' : 'ul';
        while (listStack.length && indent < listStack[listStack.length - 1].indent) listStack.pop();
        let top = listStack[listStack.length - 1];
        if (!top || indent > top.indent) {
          const parent = top ? top.list.lastElementChild : container;
          const list = el(tag, { class: 'md-list' });
          (parent || container).append(list);
          top = { indent, tag, list };
          listStack.push(top);
        } else if (top.tag !== tag) {
          listStack.pop();
          const parentTop = listStack[listStack.length - 1];
          const parent = parentTop ? parentTop.list.lastElementChild : container;
          const list = el(tag, { class: 'md-list' });
          (parent || container).append(list);
          top = { indent, tag, list };
          listStack.push(top);
        }
        top.list.append(el('li', {}, inlineMd(liMatch[3])));
        i += 1;
        continue;
      }

      if (/^\s*>\s?/.test(line)) {
        closeLists();
        const quote = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^\s*>\s?/, '')); i += 1; }
        container.append(el('blockquote', { class: 'md-quote' }, inlineMd(quote.join(' '))));
        continue;
      }

      closeLists();
      const para = [line];
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^#{1,5}\s+/.test(lines[i]) &&
        !/^\s*```/.test(lines[i]) &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+[.)]\s+/.test(lines[i]) &&
        !/^\s*>\s?/.test(lines[i]) &&
        !/^\s*\|.*\|\s*$/.test(lines[i])
      ) {
        para.push(lines[i]);
        i += 1;
      }
      container.append(el('p', { class: 'md-p' }, inlineMd(para.join('\n'))));
    }
    closeCode();
  }

  function mdBlock(text) {
    const wrap = el('div', { class: 'md' });
    renderMarkdown(wrap, text);
    return wrap;
  }

  /* =====================================================================
   * Toast, modal, files
   * ===================================================================== */

  let toastTimer = null;
  function toast(message, kind = 'info') {
    const node = document.getElementById('toast');
    if (!node) return;
    node.textContent = message;
    node.dataset.kind = kind;
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 4200);
  }

  function confirmModal({ title, text, confirmLabel = 'Lanjut', cancelLabel = 'Batal', danger = false }) {
    return new Promise((resolve) => {
      const modal = document.getElementById('modal');
      document.getElementById('modal-title').textContent = title;
      document.getElementById('modal-text').textContent = text;
      const ok = document.getElementById('modal-confirm');
      const cancel = document.getElementById('modal-cancel');
      ok.textContent = confirmLabel;
      cancel.textContent = cancelLabel;
      ok.classList.toggle('danger', !!danger);
      ok.classList.toggle('primary', !danger);
      modal.classList.remove('hidden');
      const finish = (value) => {
        modal.classList.add('hidden');
        ok.removeEventListener('click', onOk);
        cancel.removeEventListener('click', onCancel);
        modal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKey);
        resolve(value);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);
      const onBackdrop = (e) => { if (e.target === modal) finish(false); };
      const onKey = (e) => { if (e.key === 'Escape') finish(false); };
      ok.addEventListener('click', onOk);
      cancel.addEventListener('click', onCancel);
      modal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKey);
      ok.focus();
    });
  }

  async function saveFile(filename, content, mime = 'text/markdown') {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: filename, style: 'display:none' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0;opacity:0' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
      return ok;
    }
  }

  /* =====================================================================
   * Topbar & router
   * ===================================================================== */

  function renderTopbar() {
    const home = document.getElementById('nav-home');
    const settings = document.getElementById('nav-settings');
    const chipEl = document.getElementById('llm-chip');
    if (!home || !settings || !chipEl) return;
    home.classList.toggle('active', state.route.name === 'dashboard');
    settings.classList.toggle('active', state.route.name === 'settings');
    chipEl.classList.remove('is-ready', 'is-missing');
    const c = state.config;
    if (c && c.model && (c.provider === 'openai' || c.hasApiKey)) {
      chipEl.textContent = c.model;
      chipEl.classList.add('is-ready');
      chipEl.title = `LLM aktif: ${c.model} (${c.provider})`;
    } else if (c && c.model) {
      chipEl.textContent = 'API key belum diisi';
      chipEl.classList.add('is-missing');
      chipEl.title = 'Isi API key di Pengaturan LLM';
    } else {
      chipEl.textContent = 'LLM belum diatur';
      chipEl.classList.add('is-missing');
      chipEl.title = 'Atur model LLM di Pengaturan';
    }
  }

  function parseRoute() {
    const hash = (location.hash || '').replace(/^#/, '') || '/';
    if (hash === '/' || hash === '') return { name: 'dashboard' };
    if (hash === '/settings') return { name: 'settings' };
    const m = hash.match(/^\/project\/([0-9a-f-]{36})/i);
    if (m) return { name: 'project', id: m[1] };
    return { name: 'dashboard' };
  }

  async function handleRoute() {
    if (state.stream && state.stream.controller) {
      // batalkan streaming bila pengguna pindah halaman
      try { state.stream.controller.abort(); } catch { /* ignore */ }
      state.stream = null;
    }
    const route = parseRoute();
    state.route = route;
    render();
    try {
      if (route.name === 'dashboard') {
        await Promise.all([loadConfig().catch(() => {}), loadOptions().catch(() => {})]);
        await loadProjects();
        render();
      } else if (route.name === 'settings') {
        await Promise.all([loadConfig(), loadOptions().catch(() => {})]);
        initSettingsForm();
        render();
      } else if (route.name === 'project') {
        await Promise.all([loadOptions().catch(() => {}), state.config ? Promise.resolve() : loadConfig().catch(() => {})]);
        await openProject(route.id);
      }
    } catch (e) {
      toast(e.message || 'Terjadi kesalahan.', 'error');
    }
  }

  function render() {
    renderTopbar();
    const app = document.getElementById('app');
    if (!app) return;
    app.replaceChildren();
    if (state.route.name === 'dashboard') renderDashboard(app);
    else if (state.route.name === 'settings') renderSettings(app);
    else if (state.route.name === 'project') renderProject(app);
  }

  /* =====================================================================
   * Dashboard
   * ===================================================================== */

  function renderDashboard(app) {
    const ready = configReady();
    const heroTa = el('textarea', {
      class: 'input', id: 'hero-idea', rows: '4', placeholder: 'Contoh: Aplikasi kasir sederhana untuk warung kelontong — catat penjualan, stok, dan utang pelanggan…',
      'aria-label': 'Ide aplikasi',
    });
    heroTa.value = state.heroIdea || '';
    heroTa.addEventListener('input', () => { state.heroIdea = heroTa.value; });
    const langSel = el('select', { class: 'input', id: 'hero-lang', 'aria-label': 'Bahasa PRD' },
      el('option', { value: 'id' }, 'Bahasa Indonesia'),
      el('option', { value: 'en' }, 'English'));
    langSel.value = state.heroLang || 'id';
    langSel.addEventListener('change', () => { state.heroLang = langSel.value; });

    const startBtn = el('button', { class: 'btn primary', type: 'button', id: 'hero-start', onclick: () => createFromHero() }, svgIcon('sparkles', 16), 'Mulai buat PRD');
    const hint = ready
      ? el('span', { class: 'hero-hint' }, 'LLM: ', el('strong', { style: 'color:#cdd3e3;font-weight:600' }, state.config.model))
      : el('span', { class: 'hero-hint' }, 'LLM belum diatur — ', el('a', { href: '#/settings', style: 'color:var(--primary-2)' }, 'atur dulu di Pengaturan'));

    const hero = el('section', { class: 'hero' },
      el('span', { class: 'hero-kicker' }, 'Ide → Pertanyaan → Tech Stack → PRD → Fitur → Roadmap → Task'),
      el('h1', {}, 'Mau bikin apa hari ini?'),
      el('p', { class: 'hero-sub' }, 'Tulis idemu, lalu AI milikmu (lewat 9router atau provider OpenAI-compatible lain) akan menyusun pertanyaan klarifikasi dan menulis PRD lengkap dengan format yang sama seperti BikinPakeAI. Semua data tersimpan lokal di komputermu.'),
      el('div', { class: 'hero-form' },
        heroTa,
        el('div', { class: 'hero-row' }, langSel, startBtn, hint)
      )
    );

    const projectsWrap = el('section', {},
      el('div', { class: 'section-title' },
        el('h2', {}, 'Proyek saya'),
        el('span', { class: 'faint small' }, state.projects.length ? `${state.projects.length} proyek` : '')
      )
    );

    if (state.loading.projects) {
      projectsWrap.append(el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'Memuat proyek…')));
    } else if (!state.projects.length) {
      projectsWrap.append(el('div', { class: 'empty-block' },
        el('strong', {}, 'Belum ada proyek'),
        el('p', {}, 'Tulis ide di atas dan klik "Mulai buat PRD". Proyek pertamamu akan muncul di sini.'),
        el('p', { class: 'faint small' }, ready ? 'Semua proyek tersimpan sebagai file JSON di folder data/ pada komputermu.' : 'Atur LLM dulu di Pengaturan LLM (mis. base URL 9router: http://localhost:<port>/v1).')
      ));
    } else {
      const grid = el('div', { class: 'project-grid' });
      for (const proj of state.projects) grid.append(projectCard(proj));
      projectsWrap.append(grid);
    }

    app.append(hero, projectsWrap);
  }

  function projectCard(proj) {
    const open = () => { location.hash = `#/project/${proj.id}`; };
    const delBtn = el('button', {
      class: 'btn ghost icon sm', type: 'button', title: 'Hapus proyek', 'aria-label': `Hapus proyek ${proj.title}`,
      onclick: (e) => { e.stopPropagation(); deleteProjectFlow(proj); },
    }, svgIcon('trash', 14));
    return el('article', { class: 'project-card', role: 'button', tabindex: '0',
      onclick: open,
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } },
    },
      el('div', { class: 'project-card-top' },
        el('h3', {}, proj.title || 'Tanpa judul'),
        proj.hasPrd ? badge(`PRD v${proj.prdVersion}`, 'green') : badge('Draft', 'yellow')
      ),
      el('p', { class: 'idea' }, proj.idea || ''),
      el('div', { class: 'chips' },
        el('span', { class: 'chip' }, `${proj.featureCount || 0} fitur`),
        el('span', { class: 'chip' }, `${proj.taskCount || 0} task`)
      ),
      el('div', { class: 'meta' },
        el('span', {}, `Diperbarui ${formatDate(proj.updatedAt, true)}`),
        delBtn
      )
    );
  }

  async function createFromHero() {
    const ta = document.getElementById('hero-idea');
    const lang = document.getElementById('hero-lang');
    const idea = (ta && ta.value ? ta.value : '').trim();
    if (idea.length < 8) { toast('Tulis idemu dulu (minimal 8 karakter).', 'error'); if (ta) ta.focus(); return; }
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM (provider, model, API key).', 'error'); location.hash = '#/settings'; return; }
    const btn = document.getElementById('hero-start');
    if (btn) { btn.disabled = true; btn.textContent = 'Menyiapkan proyek…'; }
    try {
      const data = await api('/api/projects', { method: 'POST', body: { idea, language: lang ? lang.value : 'id' } });
      state.heroIdea = '';
      state.autoQuestions = true;
      location.hash = `#/project/${data.project.id}`;
    } catch (e) {
      toast(e.message || 'Gagal membuat proyek.', 'error');
      if (btn) { btn.disabled = false; btn.textContent = 'Mulai buat PRD'; }
    }
  }

  async function deleteProjectFlow(proj) {
    const ok = await confirmModal({
      title: 'Hapus proyek ini?',
      text: `“${proj.title || 'Tanpa judul'}” beserta seluruh PRD, fitur, roadmap, dan task-nya akan dihapus permanen dari komputermu.`,
      confirmLabel: 'Hapus permanen',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/api/projects/${proj.id}`, { method: 'DELETE' });
      state.projects = state.projects.filter((p) => p.id !== proj.id);
      toast('Proyek dihapus.', 'success');
      render();
    } catch (e) {
      toast(e.message || 'Gagal menghapus proyek.', 'error');
    }
  }

  /* =====================================================================
   * Project view — shell
   * ===================================================================== */

  async function openProject(id) {
    state.route = { name: 'project', id };
    state.project = null;
    state.loading.project = true;
    state.stream = null;
    state.reviseText = '';
    state.readiness = null;
    state.showReadiness = false;
    state.handoffFiles = null;
    render();
    try {
      const data = await api(`/api/projects/${id}`);
      const p = data.project;
      if (!p.techStack) p.techStack = { ...(state.options.defaultTechStack || { backend: 'ai-pilih', database: 'ai-pilih', frontend: 'ai-pilih', deployment: 'ai-pilih' }) };
      for (const key of ['backend', 'database', 'frontend', 'deployment']) if (!p.techStack[key]) p.techStack[key] = 'ai-pilih';
      state.project = p;
      const hasPrd = (p.documents || []).length > 0;
      state.step = Math.min(8, Math.max(1, Number(p.step) || 1));
      if (state.step >= 5 && !hasPrd) state.step = 4;
      syncAnswersFromProject();
      resetEditorFromProject();
    } catch (e) {
      state.project = null;
      toast(e.message || 'Gagal memuat proyek.', 'error');
    } finally {
      state.loading.project = false;
    }
    render();
    if (state.project && (state.step === 4 || state.step === 8)) refreshReadiness();
    if (state.project && state.autoQuestions) {
      state.autoQuestions = false;
      if (!((state.project.questionAnswers && state.project.questionAnswers.questions) || []).length) {
        await runQuestions();
      }
    }
  }

  function syncAnswersFromProject() {
    const p = state.project;
    state.answers = cloneAnswers((p && p.questionAnswers && p.questionAnswers.answers) || {});
  }

  function resetEditorFromProject(version = null) {
    const docs = (state.project && state.project.documents) || [];
    const doc = version ? docs.find((d) => d.version === version) : (docs.length ? docs[docs.length - 1] : null);
    state.editor = {
      version: doc ? doc.version : null,
      content: doc ? doc.content : '',
      loadedContent: doc ? doc.content : '',
      mode: 'write',
    };
  }

  function goStep(n) {
    const p = state.project;
    if (!p) return;
    const hasPrd = (p.documents || []).length > 0;
    if (n >= 5 && !hasPrd) { toast('Buat PRD dulu sebelum membuka tahap ini.', 'error'); return; }
    state.step = n;
    state.stream = null;
    if (n === 2) syncAnswersFromProject();
    if (n === 4) resetEditorFromProject();
    p.step = n;
    api(`/api/projects/${p.id}`, { method: 'PATCH', body: { step: n } }).catch(() => {});
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (n === 4 || n === 8) refreshReadiness();
  }

  async function refreshReadiness() {
    const p = state.project;
    if (!p) return;
    const hasFeatures = (p.features || []).some((f) => f.kind === 'feature');
    const stage = (state.step === 8 || hasFeatures) ? 'full' : 'prd';
    try {
      const data = await api(`/api/projects/${p.id}/readiness?stage=${stage}`);
      if (state.project && state.project.id === p.id) {
        state.readiness = data.readiness;
        if (state.route.name === 'project' && (state.step === 4 || state.step === 8) && !state.stream) render();
      }
    } catch { /* abaikan; readiness dihitung ulang saat dibutuhkan */ }
  }

  function renderProject(app) {
    if (!state.project) {
      app.append(el('div', { class: 'loading-block' }, state.loading.project ? spinner() : null, el('p', {}, state.loading.project ? 'Memuat proyek…' : 'Proyek tidak ditemukan.')));
      return;
    }
    const p = state.project;
    const wrap = el('div', { class: 'project' });
    wrap.append(projectHeader(p), stepper(p));
    const stepWrap = el('div', { class: 'step-wrap' });
    if (state.step === 1) stepWrap.append(renderStepIde(p));
    else if (state.step === 2) stepWrap.append(renderStepQuestions(p));
    else if (state.step === 3) stepWrap.append(renderStepTech(p));
    else if (state.step === 4) stepWrap.append(renderStepPrd(p));
    else if (state.step === 5) stepWrap.append(renderStepFeatures(p));
    else if (state.step === 6) stepWrap.append(renderStepRoadmap(p));
    else if (state.step === 7) stepWrap.append(renderStepTasks(p));
    else if (state.step === 8) stepWrap.append(renderStepHandoff(p));
    wrap.append(stepWrap);
    app.append(wrap);
  }

  function projectHeader(p) {
    const docs = p.documents || [];
    const features = (p.features || []).filter((f) => f.kind === 'feature');
    const tasks = p.tasks || [];
    const actions = el('div', { class: 'toolbar-group' });
    if (docs.length) {
      actions.append(
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => exportBundle(p) }, svgIcon('download', 14), 'Ekspor lengkap'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => exportJson(p) }, svgIcon('file', 14), 'JSON')
      );
    }
    return el('div', { class: 'project-top' },
      el('a', { class: 'back-link', href: '#/' }, svgIcon('arrowLeft', 15), 'Dasbor'),
      el('div', { class: 'project-title-row' },
        el('div', { style: 'min-width:0' },
          el('h1', {}, p.title || 'Tanpa judul'),
          el('p', { class: 'project-idea' }, p.idea || '')
        ),
        actions
      ),
      el('div', { class: 'chips' },
        p.status === 'completed' ? badge('PRD selesai', 'green') : badge('Draft', 'yellow'),
        docs.length ? chip(`PRD v${docs[docs.length - 1].version}`, 'green') : null,
        state.readiness ? chip(`Kesiapan ${state.readiness.score}/100`, state.readiness.ready ? 'green' : 'orange') : null,
        chip(`${features.length} fitur`),
        chip(`${tasks.length} task`),
        el('span', { class: 'faint small', style: 'margin-left:4px' }, `Diperbarui ${formatDate(p.updatedAt, true)}`)
      )
    );
  }

  function stepper(p) {
    const docs = p.documents || [];
    const hasPrd = docs.length > 0;
    const latestVersion = hasPrd ? docs[docs.length - 1].version : null;
    const approvedLatest = !!(p.approval && latestVersion && Number(p.approval.version) === Number(latestVersion));
    const steps = [
      { n: 1, label: 'Ide', done: !!(p.idea && (p.questionAnswers && (p.questionAnswers.questions || []).length)) },
      { n: 2, label: 'Pertanyaan', done: ((p.questionAnswers && p.questionAnswers.questions) || []).length > 0 },
      { n: 3, label: 'Tech Stack', done: hasPrd },
      { n: 4, label: 'PRD', done: hasPrd },
      { n: 5, label: 'Fitur', done: (p.features || []).length > 0 },
      { n: 6, label: 'Roadmap', done: !!p.roadmap },
      { n: 7, label: 'Task', done: (p.tasks || []).length > 0 },
      { n: 8, label: 'Handoff', done: approvedLatest },
    ];
    const nav = el('nav', { class: 'stepper', 'aria-label': 'Langkah pembuatan PRD' });
    for (const s of steps) {
      const locked = s.n >= 5 && !hasPrd;
      const cls = ['step-btn'];
      if (state.step === s.n) cls.push('active');
      if (s.done) cls.push('done');
      nav.append(el('button', {
        class: cls.join(' '), type: 'button', disabled: locked, 'aria-current': state.step === s.n ? 'step' : undefined,
        onclick: () => goStep(s.n),
      }, el('span', { class: 'step-num' }, s.done && state.step !== s.n ? '✓' : String(s.n)), s.label));
    }
    return nav;
  }

  /* =====================================================================
   * Step 1 — Ide & Judul
   * ===================================================================== */

  function renderStepIde(p) {
    const ideaTa = el('textarea', { class: 'input', rows: '5', placeholder: 'Contoh: Aplikasi kasir sederhana untuk warung kelontong…', 'aria-label': 'Ide aplikasi' });
    ideaTa.value = p.idea || '';
    ideaTa.addEventListener('input', () => { p.idea = ideaTa.value; });
    const langSel = el('select', { class: 'input', 'aria-label': 'Bahasa PRD' }, el('option', { value: 'id' }, 'Bahasa Indonesia'), el('option', { value: 'en' }, 'English'));
    langSel.value = p.language || 'id';
    langSel.addEventListener('change', () => { p.language = langSel.value; });
    const titleInput = el('input', { class: 'input', type: 'text', placeholder: 'Judul otomatis dari AI (bisa diedit)', maxlength: '120', 'aria-label': 'Judul proyek' });
    titleInput.value = p.title || '';
    titleInput.addEventListener('input', () => { p.title = titleInput.value; });
    const hasQuestions = ((p.questionAnswers && p.questionAnswers.questions) || []).length > 0;

    return el('section', { class: 'card step-card' },
      el('div', { class: 'step-head' },
        el('span', { class: 'step-kicker' }, 'Langkah 1'),
        el('h2', {}, 'Ide aplikasi'),
        el('p', { class: 'muted' }, 'Tulis idemu sedetail mungkin. Setelah lanjut, AI milikmu akan membuat judul dan 5–6 pertanyaan klarifikasi — sama seperti alur di BikinPakeAI.')
      ),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Ide aplikasi'), ideaTa),
      el('div', { class: 'grid-2' },
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Bahasa PRD'), langSel),
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Judul'), titleInput)
      ),
      el('div', { class: 'actions-row' },
        hasQuestions ? el('span', { class: 'faint small left' }, 'Mengubah ide tidak otomatis mengubah PRD. Buat ulang PRD di langkah PRD bila perlu.') : null,
        el('button', { class: 'btn', type: 'button', disabled: state.loading.questions, onclick: () => saveStepIde(p, false) }, 'Simpan'),
        el('button', { class: 'btn primary', type: 'button', disabled: state.loading.questions, onclick: () => saveStepIde(p, true) }, state.loading.questions ? 'AI sedang menyusun pertanyaan…' : (hasQuestions ? 'Simpan & buat ulang pertanyaan →' : 'Simpan & buat pertanyaan →'))
      )
    );
  }

  async function saveStepIde(p, next) {
    const idea = String(p.idea || '').trim();
    if (idea.length < 8) { toast('Ide terlalu pendek (minimal 8 karakter).', 'error'); return; }
    if (next && !configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    try {
      const data = await api(`/api/projects/${p.id}`, { method: 'PATCH', body: { idea, language: p.language || 'id', title: (p.title || '').trim() } });
      state.project = data.project;
      if (!next) { toast('Ide disimpan.', 'success'); return; }
      const hasQuestions = ((state.project.questionAnswers && state.project.questionAnswers.questions) || []).length > 0;
      if (hasQuestions) {
        const ok = await confirmModal({
          title: 'Buat ulang pertanyaan?',
          text: 'AI akan menyusun pertanyaan baru dari ide terbaru. Jawaban lama dipertahankan untuk pertanyaan dengan id yang sama.',
          confirmLabel: 'Buat ulang',
        });
        if (!ok) return;
      }
      await runQuestions();
    } catch (e) {
      toast(e.message || 'Gagal menyimpan ide.', 'error');
    }
  }

  /* =====================================================================
   * Step 2 — Pertanyaan
   * ===================================================================== */

  async function runQuestions() {
    const p = state.project;
    if (!p) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    state.loading.questions = true;
    state.step = 2;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/questions`, { method: 'POST', body: {} });
      state.project = data.project;
      syncAnswersFromProject();
      state.loading.questions = false;
      render();
      toast('Pertanyaan siap. Saran jawaban sudah diisi — edit bila perlu.', 'success');
    } catch (e) {
      state.loading.questions = false;
      render();
      toast(e.message || 'Gagal membuat pertanyaan.', 'error');
    }
  }

  function typeLabel(type) {
    if (type === 'single_choice') return 'Pilih satu';
    if (type === 'multi_choice') return 'Pilih beberapa';
    return 'Isian';
  }

  function questionInput(q, answer) {
    if (q.type === 'single_choice') {
      const options = [...(q.options || [])];
      const current = String(answer ?? q.suggested ?? options[0] ?? '');
      if (current && !options.includes(current)) options.unshift(current);
      const sel = el('select', { class: 'input q-input', 'aria-label': q.question });
      for (const opt of options) sel.append(el('option', { value: opt }, opt));
      sel.value = current;
      sel.addEventListener('change', () => { state.answers[q.id] = sel.value; });
      return sel;
    }
    if (q.type === 'multi_choice') {
      const selected = Array.isArray(answer) ? [...answer] : (Array.isArray(q.suggested) ? [...q.suggested] : []);
      const options = [...new Set([...(q.options || []), ...selected])];
      const grid = el('div', { class: 'check-grid', role: 'group', 'aria-label': q.question });
      for (const opt of options) {
        const cb = el('input', { type: 'checkbox' });
        cb.checked = selected.includes(opt);
        cb.addEventListener('change', () => {
          const cur = Array.isArray(state.answers[q.id]) ? [...state.answers[q.id]] : [];
          if (cb.checked) { if (!cur.includes(opt)) cur.push(opt); }
          else { const idx = cur.indexOf(opt); if (idx !== -1) cur.splice(idx, 1); }
          state.answers[q.id] = cur;
        });
        grid.append(el('label', { class: 'check-chip' }, cb, el('span', {}, opt)));
      }
      return grid;
    }
    const ta = el('textarea', { class: 'input q-input', rows: '2', placeholder: 'Tulis jawabanmu…', 'aria-label': q.question });
    ta.value = String(answer ?? q.suggested ?? '');
    ta.addEventListener('input', () => { state.answers[q.id] = ta.value; });
    return ta;
  }

  function renderStepQuestions(p) {
    const questions = (p.questionAnswers && p.questionAnswers.questions) || [];
    const head = el('div', { class: 'step-head' },
      el('span', { class: 'step-kicker' }, 'Langkah 2'),
      el('h2', {}, 'Pertanyaan klarifikasi'),
      el('p', { class: 'muted' }, 'AI menyiapkan pertanyaan penting sebelum menulis PRD. Saran jawaban sudah terisi otomatis — ubah sesuai kebutuhanmu, lalu lanjut ke tech stack.')
    );
    if (state.loading.questions) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'AI sedang menyusun pertanyaan…'), el('p', { class: 'faint small' }, 'Biasanya 5–25 detik tergantung model di 9router.')));
    }
    if (!questions.length) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' },
          el('strong', {}, 'Belum ada pertanyaan'),
          el('p', {}, 'Klik tombol di bawah untuk meminta AI menyusun pertanyaan klarifikasi dari idemu.'),
          el('button', { class: 'btn primary', type: 'button', onclick: () => runQuestions() }, svgIcon('sparkles', 15), 'Buat pertanyaan dengan AI')));
    }
    const list = el('div', { class: 'question-list' });
    questions.forEach((q, idx) => {
      list.append(el('div', { class: 'question-card' },
        el('div', { class: 'question-head' },
          el('span', { class: 'q-num' }, String(idx + 1)),
          el('p', { class: 'q-text' }, q.question),
          el('div', { class: 'q-badges' }, badge(typeLabel(q.type), q.type === 'text' ? 'blue' : 'orange'), badge(q.basis === 'chat' ? 'dari ide' : 'asumsi', 'gray'))
        ),
        questionInput(q, state.answers[q.id])
      ));
    });

    return el('section', { class: 'card step-card' }, head, list,
      el('div', { class: 'actions-row' },
        el('button', { class: 'btn ghost left', type: 'button', onclick: () => runQuestions() }, svgIcon('refresh', 14), 'Buat ulang pertanyaan'),
        el('button', { class: 'btn', type: 'button', onclick: () => saveAnswers(false) }, 'Simpan jawaban'),
        el('button', { class: 'btn primary', type: 'button', onclick: () => saveAnswers(true) }, 'Lanjut ke tech stack', svgIcon('arrowRight', 15))
      )
    );
  }

  async function saveAnswers(next) {
    const p = state.project;
    if (!p) return;
    try {
      const data = await api(`/api/projects/${p.id}`, { method: 'PATCH', body: { questionAnswers: { answers: state.answers } } });
      state.project = data.project;
      if (!next) { toast('Jawaban disimpan.', 'success'); return; }
      goStep(3);
    } catch (e) {
      toast(e.message || 'Gagal menyimpan jawaban.', 'error');
    }
  }

  /* =====================================================================
   * Step 3 — Tech stack & preferensi
   * ===================================================================== */

  function renderStepTech(p) {
    const fields = (state.options && state.options.techFields) || [];
    const grid = el('div', { class: 'grid-2' });
    for (const field of fields) {
      const sel = el('select', { class: 'input', 'aria-label': field.label });
      for (const opt of field.options) sel.append(el('option', { value: opt.value }, opt.label));
      sel.value = (p.techStack && p.techStack[field.key]) || 'ai-pilih';
      sel.addEventListener('change', () => {
        if (!p.techStack) p.techStack = {};
        p.techStack[field.key] = sel.value;
      });
      grid.append(el('label', { class: 'field' }, el('span', { class: 'field-label' }, field.label), sel));
    }

    const expSel = el('select', { class: 'input', 'aria-label': 'Pengalaman' });
    for (const opt of (state.options && state.options.experience) || []) expSel.append(el('option', { value: opt.value }, opt.label));
    expSel.value = p.experience || '';
    expSel.addEventListener('change', () => { p.experience = expSel.value; });

    const budgetSel = el('select', { class: 'input', 'aria-label': 'Budget' });
    for (const opt of (state.options && state.options.budget) || []) budgetSel.append(el('option', { value: opt.value }, opt.label));
    budgetSel.value = p.budget || '';
    budgetSel.addEventListener('change', () => { p.budget = budgetSel.value; });

    const notesTa = el('textarea', { class: 'input', rows: '2', placeholder: 'Opsional: batasan, integrasi wajib, preferensi khusus…', 'aria-label': 'Catatan tambahan' });
    notesTa.value = (p.extras || []).join('\n');
    notesTa.addEventListener('input', () => { p.extras = notesTa.value.trim() ? [notesTa.value.trim()] : []; });

    const strictCb = el('input', { type: 'checkbox', id: 'strict-mode' });
    strictCb.checked = p.strictMode !== false;
    strictCb.addEventListener('change', () => { p.strictMode = strictCb.checked; });

    const hasPrd = (p.documents || []).length > 0;
    return el('section', { class: 'card step-card' },
      el('div', { class: 'step-head' },
        el('span', { class: 'step-kicker' }, 'Langkah 3'),
        el('h2', {}, 'Tech stack & preferensi'),
        el('p', { class: 'muted' }, 'Biarkan "Biarkan AI pilih" bila tidak punya preferensi. Pilihan ini dipakai di prompt PRD bagian Tech Stack dan Architecture.')
      ),
      grid,
      el('div', { class: 'grid-2' },
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Pengalaman'), expSel),
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Budget'), budgetSel)
      ),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Catatan tambahan'), notesTa),
      el('label', { class: 'strict-toggle' },
        strictCb,
        el('span', {},
          el('strong', {}, 'Mode ketat Execution-Ready (disarankan)'),
          el('span', { class: 'faint small' }, 'Draft PRD 15 bagian → reviewer menilai dengan rubrik → revisi otomatis → validator menghitung skor kesiapan. Lebih lama & lebih banyak token, hasil lebih lengkap.')
        )
      ),
      el('div', { class: 'actions-row' },
        el('button', { class: 'btn', type: 'button', onclick: () => saveStepTech(false) }, 'Simpan'),
        el('button', { class: 'btn primary', type: 'button', onclick: () => onGeneratePrdClick() }, svgIcon('sparkles', 15), hasPrd ? 'Simpan & buat versi baru PRD' : 'Simpan & buat PRD')
      )
    );
  }

  async function saveStepTech(next) {
    const p = state.project;
    if (!p) return false;
    try {
      const data = await api(`/api/projects/${p.id}`, { method: 'PATCH', body: {
        techStack: p.techStack, experience: p.experience || '', budget: p.budget || '', extras: p.extras || [],
        strictMode: p.strictMode !== false,
      } });
      state.project = data.project;
      if (!next) { toast('Preferensi disimpan.', 'success'); return true; }
      return true;
    } catch (e) {
      toast(e.message || 'Gagal menyimpan preferensi.', 'error');
      return false;
    }
  }

  async function onGeneratePrdClick() {
    const p = state.project;
    if (!p) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    const hasPrd = (p.documents || []).length > 0;
    if (hasPrd) {
      const ok = await confirmModal({
        title: 'Buat versi baru PRD?',
        text: 'AI akan menulis PRD baru dari ide, jawaban, dan tech stack saat ini. Versi lama tetap tersimpan di riwayat versi.',
        confirmLabel: 'Buat versi baru',
      });
      if (!ok) return;
    }
    if (!(await saveStepTech(true))) return;
    await startPrdStream('generate');
  }

  /* =====================================================================
   * Step 4 — PRD (streaming, editor, versi, revisi, ekspor)
   * ===================================================================== */

  async function startPrdStream(kind, instruction) {
    const p = state.project;
    if (!p || state.stream) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    const controller = new AbortController();
    state.stream = {
      kind,
      text: '',
      phase: kind === 'revise' ? 'revise' : 'draft',
      phaseLabel: kind === 'revise' ? 'AI sedang merevisi PRD…' : (p.strictMode !== false ? 'Menulis draft PRD (15 bagian)…' : 'Menulis PRD (15 bagian)…'),
      critic: null,
      critics: [],
      controller,
    };
    state.step = 4;
    render();
    try {
      const path = `/api/projects/${p.id}/${kind === 'revise' ? 'revise' : 'prd'}`;
      const body = kind === 'revise' ? { instruction } : { strict: p.strictMode !== false };
      const result = await streamPost(path, body, {
        signal: controller.signal,
        onDelta: (text) => {
          if (!state.stream) return;
          state.stream.text += text;
          const pre = document.getElementById('stream-pre');
          if (pre) { pre.textContent = state.stream.text; pre.scrollTop = pre.scrollHeight; }
          const cnt = document.getElementById('stream-count');
          if (cnt) cnt.textContent = `${state.stream.text.length.toLocaleString('id-ID')} karakter`;
        },
        onEvent: (event, data) => {
          if (!state.stream) return;
          if (event === 'phase') {
            state.stream.phase = data.phase;
            state.stream.phaseLabel = data.label || state.stream.phaseLabel;
            if (data.phase === 'revise' && state.stream.kind !== 'revise') state.stream.text = '';
            updateStreamDom();
          } else if (event === 'critic') {
            state.stream.critic = data;
            if (Array.isArray(state.stream.critics)) state.stream.critics.push(data);
            updateStreamDom();
          }
        },
      });
      state.stream = null;
      const data = await api(`/api/projects/${p.id}`);
      state.project = data.project;
      resetEditorFromProject();
      render();
      toast(kind === 'revise' ? `PRD direvisi dan disimpan sebagai versi ${result.version}.` : `PRD selesai dan disimpan sebagai versi ${result.version}.`, 'success');
      refreshReadiness();
    } catch (e) {
      const aborted = e && e.name === 'AbortError';
      state.stream = null;
      render();
      if (aborted) toast('Dihentikan. Tidak ada versi yang disimpan.', 'info');
      else toast(e.message || 'Gagal membuat PRD.', 'error');
    }
  }

  function updateStreamDom() {
    const s = state.stream;
    if (!s) return;
    const title = document.getElementById('stream-title-text');
    if (title) title.textContent = s.phaseLabel || 'AI sedang menulis PRD…';
    const pre = document.getElementById('stream-pre');
    if (pre) {
      pre.textContent = s.text || (s.phase === 'critic' ? 'Reviewer sedang menilai draft dengan rubrik kesiapan…' : 'Menunggu respons LLM…');
      pre.scrollTop = pre.scrollHeight;
    }
    const cnt = document.getElementById('stream-count');
    if (cnt) cnt.textContent = `${s.text.length.toLocaleString('id-ID')} karakter`;
    const criticEl = document.getElementById('stream-critic');
    if (criticEl) {
      const list = Array.isArray(s.critics) ? s.critics : [];
      if (list.length) {
        criticEl.textContent = list.map((cr) => `Reviewer putaran ${cr.round || list.indexOf(cr) + 1}${cr.maxRounds ? `/${cr.maxRounds}` : ''}: skor ${cr.score ?? '-'} · ${(cr.issues || []).length} isu${cr.verdict ? ` · ${cr.verdict}` : ''}${cr.summary ? ` — ${cr.summary}` : ''}`).join(' | ');
        criticEl.classList.remove('hidden');
      } else if (s.critic) {
        criticEl.textContent = `Reviewer: skor ${s.critic.score ?? '-'} · ${(s.critic.issues || []).length} isu${s.critic.summary ? ` — ${s.critic.summary}` : ''}`;
        criticEl.classList.remove('hidden');
      } else {
        criticEl.classList.add('hidden');
      }
    }
  }

  function renderStreamPanel() {
    const s = state.stream;
    const pre = el('pre', { class: 'stream-pre', id: 'stream-pre', text: s.text || (s.phase === 'critic' ? 'Reviewer sedang menilai draft…' : 'Menunggu respons LLM…') });
    const panel = el('section', { class: 'stream-panel' },
      el('div', { class: 'stream-top' },
        el('div', { class: 'stream-title' }, spinner(), el('span', { id: 'stream-title-text' }, s.phaseLabel || 'AI sedang menulis PRD…')),
        el('div', { class: 'toolbar-group' },
          el('span', { class: 'faint small', id: 'stream-count' }, `${s.text.length.toLocaleString('id-ID')} karakter`),
          el('button', { class: 'btn ghost sm', type: 'button', onclick: () => { if (state.stream && state.stream.controller) state.stream.controller.abort(); } }, 'Hentikan')
        )
      ),
      el('p', { class: 'muted small', style: 'margin:0 0 8px' }, s.kind === 'revise'
        ? 'Teks muncul bertahap dari LLM milikmu. Versi baru disimpan otomatis setelah selesai — jangan tutup halaman ini.'
        : (state.project && state.project.strictMode !== false
          ? 'Mode ketat: draft → reviewer 2 putaran (critic → revisi otomatis → critic) → validator. Versi final disimpan setelah selesai — jangan tutup halaman ini.'
          : 'Teks muncul bertahap dari LLM milikmu. Versi baru disimpan otomatis setelah selesai — jangan tutup halaman ini.')),
      el('p', { class: 'stream-critic hidden', id: 'stream-critic' }),
      pre
    );
    requestAnimationFrame(() => updateStreamDom());
    return panel;
  }

  function readinessPanel() {
    const r = state.readiness;
    if (!r) {
      return el('div', { class: 'readiness-card' },
        el('div', { class: 'readiness-head' },
          el('div', { class: 'readiness-title' }, spinner(true), el('strong', {}, 'Menghitung kesiapan PRD…'))
        )
      );
    }
    const cls = r.ready ? 'ok' : (r.score >= 70 ? 'warn' : 'bad');
    const head = el('div', { class: 'readiness-head' },
      el('div', { class: 'readiness-title' },
        el('span', { class: `readiness-score ${cls}` }, String(r.score)),
        el('div', {},
          el('strong', {}, 'Kesiapan PRD'),
          el('span', { class: 'faint small', style: 'display:block' }, `Ambang siap: skor ≥ ${r.threshold} & 0 blocker · ${r.stage === 'prd' ? 'tahap PRD' : 'termasuk fitur & task'}`)
        ),
        r.ready ? badge('SIAP', 'green') : badge('BELUM SIAP', 'red')
      ),
      el('button', { class: 'btn ghost sm', type: 'button', onclick: () => { state.showReadiness = !state.showReadiness; render(); } }, state.showReadiness ? 'Sembunyikan detail' : 'Lihat detail')
    );
    const bar = el('div', { class: 'readiness-bar' }, el('div', { class: `readiness-bar-fill ${cls}`, style: `width:${Math.max(2, Math.min(100, r.score))}%` }));
    const wrap = el('div', { class: 'readiness-card' }, head, bar);
    if (r.blockers.length) {
      wrap.append(el('div', { class: 'readiness-blockers' },
        el('strong', {}, `Blocker (${r.blockers.length})`),
        el('ul', {}, ...r.blockers.slice(0, state.showReadiness ? 20 : 4).map((b) => el('li', {}, b))),
        (!state.showReadiness && r.blockers.length > 4) ? el('span', { class: 'faint small' }, `+${r.blockers.length - 4} lainnya`) : null
      ));
    }
    if (r.warnings.length && state.showReadiness) {
      wrap.append(el('div', { class: 'readiness-warnings' },
        el('strong', {}, `Peringatan (${r.warnings.length})`),
        el('ul', {}, ...r.warnings.map((w) => el('li', {}, w)))
      ));
    }
    if (state.showReadiness) {
      const cats = el('div', { class: 'readiness-cats' });
      for (const cat of r.categories) {
        cats.append(el('details', { class: 'readiness-cat' },
          el('summary', {},
            el('span', { class: 'rc-label' }, cat.label),
            el('span', { class: `rc-score ${cat.score === cat.weight ? 'ok' : (cat.score >= cat.weight * 0.6 ? 'warn' : 'bad')}` }, `${cat.score}/${cat.weight}`)
          ),
          el('ul', { class: 'rc-checks' }, ...cat.checks.map((c) => el('li', { class: c.ok ? 'ok' : (c.blocker ? 'bad' : 'warn') }, `${c.ok ? '✅' : (c.blocker ? '⛔' : '⚠️')} ${c.label}${c.detail ? ` — ${c.detail}` : ''}`)))
        ));
      }
      wrap.append(cats);
    }
    return wrap;
  }

  function renderStepPrd(p) {
    if (state.stream) return renderStreamPanel();
    const docs = p.documents || [];
    if (!docs.length) {
      return el('section', { class: 'card step-card' },
        el('div', { class: 'step-head' },
          el('span', { class: 'step-kicker' }, 'Langkah 4'),
          el('h2', {}, 'PRD'),
          el('p', { class: 'muted' }, 'PRD belum dibuat. AI akan menulis PRD Execution-Ready 15 bagian (Overview, Requirements, Core Features, User Flow, Architecture, Database Schema, Tech Stack, API Contract, RBAC & State Machine, NFR & Operasional, Security, UI/UX, Testing & DoD, Data Awal & Analytics, Out of Scope/Glossary) dari ide, jawaban, dan tech stack di langkah sebelumnya.')
        ),
        el('div', { class: 'empty-block' },
          el('p', {}, 'Pastikan langkah 1–3 sudah terisi. Kamu bisa kembali ke langkah sebelumnya kapan saja lewat stepper di atas.'),
          el('button', { class: 'btn primary', type: 'button', onclick: () => onGeneratePrdClick() }, svgIcon('sparkles', 15), 'Generate PRD dengan AI')
        )
      );
    }

    const latest = docs[docs.length - 1];
    const ed = state.editor;
    const current = docs.find((d) => d.version === ed.version) || latest;
    const isLatest = current.version === latest.version;

    const versionSel = el('select', { class: 'input input-sm', 'aria-label': 'Pilih versi PRD', onchange: (e) => selectVersion(e.target.value) });
    for (const d of [...docs].reverse()) {
      const note = d.note ? ` · ${String(d.note).slice(0, 42)}` : '';
      versionSel.append(el('option', { value: String(d.version) }, `Versi ${d.version}${d.version === latest.version ? ' (terbaru)' : ''}${note} · ${formatDate(d.createdAt, true)}`));
    }
    versionSel.value = String(current.version);

    const writeTab = el('button', { class: `mini-tab${ed.mode === 'write' ? ' active' : ''}`, type: 'button', role: 'tab', 'aria-selected': ed.mode === 'write' ? 'true' : 'false', onclick: () => setEditorMode('write') }, 'Tulis');
    const previewTab = el('button', { class: `mini-tab${ed.mode === 'preview' ? ' active' : ''}`, type: 'button', role: 'tab', 'aria-selected': ed.mode === 'preview' ? 'true' : 'false', onclick: () => setEditorMode('preview') }, 'Pratinjau');

    const saveBtn = el('button', { class: 'btn primary sm', type: 'button', id: 'save-doc-btn', disabled: !editorDirty() || state.loading.savingDoc || ed.content.trim().length < 20, onclick: () => saveDocVersion() }, state.loading.savingDoc ? 'Menyimpan…' : 'Simpan versi');

    const toolbar1 = el('div', { class: 'toolbar-row' },
      el('div', { class: 'toolbar-group' }, versionSel, el('div', { class: 'editor-tabs', role: 'tablist', 'aria-label': 'Mode editor' }, writeTab, previewTab)),
      el('div', { class: 'toolbar-group' }, saveBtn, el('button', { class: 'btn ghost sm', type: 'button', onclick: () => onGeneratePrdClick() }, svgIcon('refresh', 14), 'Buat ulang PRD'))
    );

    const toolbar2 = el('div', { class: 'toolbar-row' },
      el('span', { class: 'faint small' }, `Versi ${current.version} dari ${docs.length}${current.note ? ` · ${current.note}` : ''} · ${formatDate(current.createdAt, true)}`),
      el('div', { class: 'toolbar-group' },
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => exportPrdMd(p) }, svgIcon('download', 14), 'Unduh .md'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => copyPrd(p) }, svgIcon('copy', 14), 'Salin'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => exportBundle(p) }, svgIcon('download', 14), 'Ekspor lengkap'),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => exportJson(p) }, svgIcon('file', 14), 'Ekspor JSON')
      )
    );

    const banner = !isLatest
      ? el('div', { class: 'version-banner' },
          el('span', {}, `Kamu sedang melihat versi ${current.version} (bukan terbaru). Menyimpan akan membuat versi baru dari isi ini.`),
          el('button', { class: 'btn ghost sm', type: 'button', onclick: () => { resetEditorFromProject(); render(); } }, 'Kembali ke versi terbaru')
        )
      : null;

    let editorArea;
    if (ed.mode === 'preview') {
      const preview = el('div', { class: 'prd-preview md', id: 'prd-preview' });
      renderMarkdown(preview, ed.content);
      editorArea = preview;
    } else {
      const ta = el('textarea', { class: 'prd-textarea', id: 'prd-textarea', spellcheck: 'false', 'aria-label': 'Isi PRD Markdown' });
      ta.value = ed.content;
      ta.addEventListener('input', () => {
        state.editor.content = ta.value;
        updateEditorMeta();
      });
      editorArea = ta;
    }

    const chat = Array.isArray(p.chat) ? p.chat : [];
    const chatItems = chat.slice(-6).map((c) => el('li', { class: c.role === 'user' ? 'user' : 'assistant' }, c.role === 'user' ? `Instruksi: ${c.content}` : c.content));

    const reviseTa = el('textarea', { class: 'input', rows: '2', placeholder: 'Contoh: Tambahkan integrasi pembayaran QRIS dan perjelas alur refund.', 'aria-label': 'Instruksi revisi' });
    reviseTa.value = state.reviseText || '';
    reviseTa.addEventListener('input', () => { state.reviseText = reviseTa.value; });
    reviseTa.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); startRevise(); } });

    const reviseBox = el('div', { class: 'revise-box' },
      el('h3', {}, 'Minta AI revisi PRD ini'),
      el('p', { class: 'faint small', style: 'margin:0' }, 'AI akan menulis ulang PRD lengkap sesuai instruksimu, lalu menyimpannya sebagai versi baru.'),
      el('div', { class: 'revise-row' },
        reviseTa,
        el('button', { class: 'btn primary sm', type: 'button', onclick: () => startRevise() }, svgIcon('sparkles', 14), 'Revisi dengan AI')
      ),
      chatItems.length ? el('ul', { class: 'chat-log' }, chatItems) : null
    );

    return el('section', { class: 'card step-card' },
      el('div', { class: 'step-head' },
        el('span', { class: 'step-kicker' }, 'Langkah 4'),
        el('h2', {}, 'PRD'),
        el('p', { class: 'muted' }, 'Edit langsung di editor atau minta AI merevisi. Setiap simpan membuat versi baru — versi lama tetap bisa dibuka lewat dropdown versi.')
      ),
      toolbar1,
      toolbar2,
      banner,
      readinessPanel(),
      editorArea,
      el('div', { class: 'editor-meta' },
        el('span', { id: 'editor-count' }, `${ed.content.trim().length.toLocaleString('id-ID')} karakter`),
        el('span', {}, editorDirty() ? 'Ada perubahan belum disimpan.' : 'Tersimpan.')
      ),
      reviseBox
    );
  }

  function editorDirty() {
    return state.editor.content !== state.editor.loadedContent;
  }

  function updateEditorMeta() {
    const ed = state.editor;
    const cnt = document.getElementById('editor-count');
    if (cnt) cnt.textContent = `${ed.content.trim().length.toLocaleString('id-ID')} karakter`;
    const btn = document.getElementById('save-doc-btn');
    if (btn) {
      btn.disabled = !editorDirty() || state.loading.savingDoc || ed.content.trim().length < 20;
      btn.textContent = state.loading.savingDoc ? 'Menyimpan…' : 'Simpan versi';
    }
  }

  function setEditorMode(mode) {
    if (state.editor.mode === mode) return;
    state.editor.mode = mode;
    render();
  }

  function selectVersion(value) {
    const v = Number.parseInt(value, 10);
    resetEditorFromProject(Number.isNaN(v) ? null : v);
    render();
  }

  async function saveDocVersion() {
    const p = state.project;
    if (!p || state.loading.savingDoc) return;
    const content = state.editor.content.trim();
    if (content.length < 20) { toast('Isi PRD terlalu pendek (minimal 20 karakter).', 'error'); return; }
    state.loading.savingDoc = true;
    updateEditorMeta();
    try {
      const data = await api(`/api/projects/${p.id}/documents`, { method: 'POST', body: { content } });
      state.project = data.project;
      resetEditorFromProject();
      render();
      toast(`PRD tersimpan sebagai versi ${data.version}.`, 'success');
      refreshReadiness();
    } catch (e) {
      toast(e.message || 'Gagal menyimpan PRD.', 'error');
    } finally {
      state.loading.savingDoc = false;
      updateEditorMeta();
    }
  }

  function startRevise() {
    const instruction = String(state.reviseText || '').trim();
    if (instruction.length < 3) { toast('Tulis instruksi revisi dulu.', 'error'); return; }
    if (state.stream) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    state.reviseText = '';
    startPrdStream('revise', instruction);
  }

  /* ---------------- Export builders ---------------- */

  function buildBundleMd(p) {
    const docs = p.documents || [];
    const latest = docs[docs.length - 1];
    const features = p.features || [];
    const tasks = p.tasks || [];
    const stack = stackLabelsFor(p);
    const lines = [];
    lines.push(`# ${p.title || 'Tanpa judul'}`, '');
    lines.push(`- **Ide:** ${String(p.idea || '').replace(/\s+/g, ' ').trim()}`);
    lines.push(`- **Bahasa:** ${p.language === 'en' ? 'English' : 'Bahasa Indonesia'}`);
    lines.push(`- **Tech Stack:** Frontend: ${stack.frontend} · Backend: ${stack.backend} · Database: ${stack.database} · Deployment: ${stack.deployment}`);
    lines.push(`- **Dibuat:** ${formatDate(p.createdAt, true)} · **Diperbarui:** ${formatDate(p.updatedAt, true)}`);
    lines.push(`- **PRD:** ${docs.length ? `versi ${latest.version}` : 'belum ada'} · **Fitur:** ${features.filter((f) => f.kind === 'feature').length} · **Task:** ${tasks.length}`);
    lines.push('', '---', '');

    lines.push('## 1. Ide', '', String(p.idea || '').trim(), '');
    lines.push('## 2. Tech Stack', '');
    lines.push(`- **Frontend**: ${stack.frontend}`, `- **Backend**: ${stack.backend}`, `- **Database**: ${stack.database}`, `- **Deployment**: ${stack.deployment}`);
    if (p.experience) lines.push(`- **Pengalaman**: ${p.experience}`);
    if (p.budget) lines.push(`- **Budget**: ${p.budget}`);
    if ((p.extras || []).length) lines.push(`- **Catatan**: ${p.extras.join(' ')}`);
    lines.push('');

    lines.push('## 3. PRD', '');
    lines.push(latest ? latest.content.trim() : '_PRD belum dibuat._', '');

    lines.push('## 4. Fitur & Spesifikasi', '');
    const system = features.filter((f) => f.kind !== 'feature');
    const product = features.filter((f) => f.kind === 'feature');
    const roots = product.filter((f) => !f.parentId);
    const childrenOf = new Map();
    for (const f of product) {
      if (f.parentId) {
        if (!childrenOf.has(f.parentId)) childrenOf.set(f.parentId, []);
        childrenOf.get(f.parentId).push(f);
      }
    }
    const kindLabels = { prototype: 'prototype', implementation: 'implementation', testing: 'testing' };
    if (system.length) {
      lines.push('### Fitur Sistem', '');
      for (const f of system) {
        lines.push(`#### ${f.name} _(${kindLabels[f.kind] || f.kind})_`, '');
        if (f.summary) lines.push(String(f.summary).trim(), '');
        if (f.spec) lines.push(String(f.spec).trim(), '');
      }
    }
    if (product.length) {
      lines.push('### Fitur Produk', '');
      const phases = [...new Set(roots.map((f) => f.phase || 1))].sort((a, b) => a - b);
      for (const phase of phases) {
        lines.push(`#### Fase ${phase}`, '');
        for (const f of roots.filter((r) => (r.phase || 1) === phase)) {
          lines.push(`##### ${f.name}`, '');
          if (f.summary) lines.push(String(f.summary).trim(), '');
          if (f.spec) lines.push(String(f.spec).trim(), '');
          const subs = childrenOf.get(f.id) || [];
          for (const sub of subs) {
            lines.push(`###### Sub-fitur: ${sub.name}`, '');
            if (sub.summary) lines.push(String(sub.summary).trim(), '');
            if (sub.spec) lines.push(String(sub.spec).trim(), '');
          }
        }
      }
    }
    if (!features.length) lines.push('_Belum ada fitur._', '');

    lines.push('## 5. Roadmap', '');
    if (p.roadmap && (p.roadmap.phases || []).length) {
      for (const ph of p.roadmap.phases) {
        lines.push(`### ${ph.name}`, '');
        if (ph.goal) lines.push(ph.goal, '');
        if (ph.features && ph.features.length) lines.push(`- **Fitur:** ${ph.features.join(', ')}`);
        if (ph.deliverables && ph.deliverables.length) lines.push(`- **Deliverables:** ${ph.deliverables.join('; ')}`);
        if (ph.exitCriteria && ph.exitCriteria.length) lines.push(`- **Exit criteria:** ${ph.exitCriteria.join('; ')}`);
        lines.push('');
      }
      if ((p.roadmap.stages || []).length) {
        lines.push('### Tahapan', '');
        for (const st of p.roadmap.stages) {
          lines.push(`- **${st.name}**: ${st.description || ''}${(st.phases || []).length ? ` _(fase ${st.phases.join(', ')})_` : ''}`);
        }
        lines.push('');
      }
    } else {
      lines.push('_Belum ada roadmap._', '');
    }

    lines.push('## 6. Task', '');
    if (tasks.length) {
      const fname = new Map(features.map((f) => [f.id, f.name]));
      const groups = new Map();
      for (const t of tasks) {
        const key = t.featureId && fname.has(t.featureId) ? t.featureId : '__none__';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(t);
      }
      const order = [...features.map((f) => f.id), '__none__'].filter((k) => groups.has(k));
      for (const key of order) {
        lines.push(`### ${key === '__none__' ? 'Umum' : fname.get(key)}`, '');
        for (const t of groups.get(key)) {
          const box = t.status === 'done' ? 'x' : ' ';
          const extra = [t.layer && `layer: ${t.layer}`, t.priority && `prioritas: ${t.priority}`].filter(Boolean).join(', ');
          lines.push(`- [${box}] ${t.title}${extra ? ` _(${extra})_` : ''}`);
          if (t.description) lines.push(`  ${String(t.description).replace(/\s*\n+\s*/g, ' ').trim()}`);
        }
        lines.push('');
      }
    } else {
      lines.push('_Belum ada task._', '');
    }

    return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
  }

  function currentPrdText(p) {
    if (state.editor.content.trim()) return state.editor.content.trim();
    const doc = latestDoc(p);
    return doc ? doc.content : '';
  }

  async function exportPrdMd(p) {
    const text = currentPrdText(p);
    if (!text) { toast('Belum ada PRD untuk diunduh.', 'error'); return; }
    try {
      await saveFile(`prd-${slugify(p.title || 'proyek') || 'proyek'}.md`, `${text}\n`, 'text/markdown');
      toast('PRD diunduh sebagai Markdown.', 'success');
    } catch (e) { toast(e.message || 'Gagal mengunduh PRD.', 'error'); }
  }

  async function copyPrd(p) {
    const text = currentPrdText(p);
    if (!text) { toast('Belum ada PRD untuk disalin.', 'error'); return; }
    const ok = await copyText(text);
    toast(ok ? 'PRD disalin ke clipboard.' : 'Gagal menyalin PRD.', ok ? 'success' : 'error');
  }

  async function exportBundle(p) {
    try {
      await saveFile(`prd-${slugify(p.title || 'proyek') || 'proyek'}-lengkap.md`, buildBundleMd(p), 'text/markdown');
      toast('Paket lengkap diunduh (PRD + fitur + roadmap + task).', 'success');
    } catch (e) { toast(e.message || 'Gagal mengunduh paket lengkap.', 'error'); }
  }

  async function exportJson(p) {
    try {
      await saveFile(`prd-${slugify(p.title || 'proyek') || 'proyek'}-proyek.json`, JSON.stringify(p, null, 2), 'application/json');
      toast('Data proyek (JSON) diunduh.', 'success');
    } catch (e) { toast(e.message || 'Gagal mengunduh JSON.', 'error'); }
  }

  /* =====================================================================
   * Step 5 — Fitur & spesifikasi
   * ===================================================================== */

  function kindLabel(kind) {
    return { prototype: 'prototype', implementation: 'implementation', testing: 'testing' }[kind] || kind;
  }

  function featureCard(f, children = [], opts = {}) {
    const badges = [];
    if (f.kind && f.kind !== 'feature') badges.push(badge(kindLabel(f.kind), f.kind === 'prototype' ? 'blue' : f.kind === 'implementation' ? 'orange' : 'green'));
    if (opts.showPhase && typeof f.phase === 'number') badges.push(badge(`Fase ${f.phase}`, 'gray'));
    for (const id of (f.requirementIds || [])) badges.push(badge(id, 'blue'));
    const body = el('div', { class: 'feature-card' },
      el('div', { class: 'feature-head' },
        el('h4', { class: 'feature-name', text: f.name || 'Tanpa nama' }),
        badges.length ? el('div', { class: 'chips', style: 'flex:none;justify-content:flex-end' }, badges) : null
      ),
      f.summary ? el('p', { class: 'feature-summary', text: f.summary }) : null
    );
    if (f.spec || f.acceptanceCriteria) {
      const bodyEl = el('div', { class: 'spec-body' });
      if (f.spec) {
        const md = el('div', { class: 'md' });
        renderMarkdown(md, f.spec);
        bodyEl.append(md);
      }
      if (f.acceptanceCriteria) {
        bodyEl.append(el('div', { class: 'ac-title' }, 'Acceptance Criteria (Gherkin)'));
        const ac = el('div', { class: 'ac-body md' });
        renderMarkdown(ac, f.acceptanceCriteria);
        bodyEl.append(ac);
      }
      body.append(el('details', { class: 'spec' }, el('summary', {}, 'Lihat spesifikasi & acceptance criteria'), bodyEl));
    }
    if (children.length) {
      const sub = el('div', { class: 'subfeatures' });
      for (const child of children) sub.append(featureCard(child, [], {}));
      body.append(sub);
    }
    return body;
  }

  function renderStepFeatures(p) {
    const hasPrd = (p.documents || []).length > 0;
    const head = el('div', { class: 'step-head' },
      el('span', { class: 'step-kicker' }, 'Langkah 5'),
      el('h2', {}, 'Fitur & spesifikasi'),
      el('p', { class: 'muted' }, 'PRD dipecah menjadi fitur produk per fase (dengan sub-fitur dan spesifikasi "Tujuan / Selesai bila"), ditambah fitur sistem Prototipe, Implementasi, dan Testing — sama seperti hasil generate fitur di BikinPakeAI.')
    );
    if (!hasPrd) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' }, el('strong', {}, 'Buat PRD dulu'), el('p', {}, 'Fitur dibuat dari PRD yang sudah ada.'), el('button', { class: 'btn', type: 'button', onclick: () => goStep(4) }, 'Ke langkah PRD')));
    }
    if (state.loading.features) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'AI sedang memecah PRD menjadi fitur & spesifikasi…'), el('p', { class: 'faint small' }, 'Biasanya 20–90 detik tergantung model di 9router.')));
    }
    const features = p.features || [];
    if (!features.length) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' },
          el('strong', {}, 'Belum ada fitur'),
          el('p', {}, 'AI akan membuat 4–8 fitur utama (masing-masing boleh punya sub-fitur) dengan spesifikasi bergaya "Tujuan / Selesai bila".'),
          el('button', { class: 'btn primary', type: 'button', onclick: () => generateFeatures() }, svgIcon('sparkles', 15), 'Generate fitur & spesifikasi')));
    }
    const system = features.filter((f) => f.kind !== 'feature');
    const product = features.filter((f) => f.kind === 'feature');
    const roots = product.filter((f) => !f.parentId);
    const childrenOf = new Map();
    for (const f of product) {
      if (f.parentId) {
        if (!childrenOf.has(f.parentId)) childrenOf.set(f.parentId, []);
        childrenOf.get(f.parentId).push(f);
      }
    }
    const subCount = product.filter((f) => f.parentId).length;
    const toolbar = el('div', { class: 'toolbar-row' },
      el('div', { class: 'chips' },
        chip(`${roots.length} fitur utama`, 'orange'), chip(`${subCount} sub-fitur`), chip(`${system.length} fitur sistem`)
      ),
      el('div', { class: 'toolbar-group' },
        el('button', { class: 'btn ghost sm', type: 'button', onclick: () => generateFeatures() }, svgIcon('refresh', 14), 'Generate ulang')
      )
    );
    const wrap = el('div', {}, toolbar);
    if (system.length) {
      const sec = el('div', { class: 'feature-section' }, el('h3', { class: 'section-heading' }, 'Fitur sistem'));
      const list = el('div', { class: 'feature-list' });
      for (const f of system) list.append(featureCard(f, []));
      sec.append(list);
      wrap.append(sec);
    }
    if (product.length) {
      const sec = el('div', { class: 'feature-section' }, el('h3', { class: 'section-heading' }, 'Fitur produk'));
      const phases = [...new Set(roots.map((f) => f.phase || 1))].sort((a, b) => a - b);
      for (const phase of phases) {
        const block = el('div', { class: 'phase-block' }, el('h4', { class: 'phase-title' }, `Fase ${phase}`));
        const list = el('div', { class: 'feature-list' });
        for (const root of roots.filter((r) => (r.phase || 1) === phase)) list.append(featureCard(root, childrenOf.get(root.id) || [], { showPhase: false }));
        block.append(list);
        sec.append(block);
      }
      wrap.append(sec);
    }
    return el('section', { class: 'card step-card' }, head, wrap);
  }

  async function generateFeatures() {
    const p = state.project;
    if (!p || state.loading.features) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    if ((p.features || []).length) {
      const ok = await confirmModal({
        title: 'Generate ulang fitur?',
        text: 'Fitur dan task yang ada akan diganti dengan hasil baru dari AI. Roadmap tetap disimpan (mungkin perlu generate ulang).',
        confirmLabel: 'Generate ulang',
      });
      if (!ok) return;
    }
    state.loading.features = true;
    state.step = 5;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/features`, { method: 'POST', body: {} });
      state.project.features = data.features;
      state.project.tasks = [];
      state.loading.features = false;
      render();
      const productCount = data.features.filter((f) => f.kind === 'feature' && !f.parentId).length;
      toast(`${productCount} fitur utama + fitur sistem berhasil dibuat.`, 'success');
      refreshReadiness();
    } catch (e) {
      state.loading.features = false;
      render();
      toast(e.message || 'Gagal generate fitur.', 'error');
    }
  }

  /* =====================================================================
   * Step 6 — Roadmap
   * ===================================================================== */

  function renderStepRoadmap(p) {
    const hasPrd = (p.documents || []).length > 0;
    const head = el('div', { class: 'step-head' },
      el('span', { class: 'step-kicker' }, 'Langkah 6'),
      el('h2', {}, 'Roadmap'),
      el('p', { class: 'muted' }, 'Roadmap mengelompokkan fitur ke fase-fase berurutan (goal, deliverables, exit criteria) lalu ke tahapan besar seperti MVP dan rilis.')
    );
    if (!hasPrd) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' }, el('strong', {}, 'Buat PRD dulu'), el('p', {}, 'Roadmap disusun dari PRD dan daftar fitur.'), el('button', { class: 'btn', type: 'button', onclick: () => goStep(4) }, 'Ke langkah PRD')));
    }
    if (state.loading.roadmap) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'AI sedang menyusun roadmap…'), el('p', { class: 'faint small' }, 'Biasanya 15–60 detik tergantung model.')));
    }
    const roadmap = p.roadmap;
    if (!roadmap || !(roadmap.phases || []).length) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' },
          el('strong', {}, 'Belum ada roadmap'),
          el('p', {}, 'AI akan menyusun 3–5 fase pengembangan dan 2–4 tahapan besar berdasarkan PRD' + ((p.features || []).length ? ' dan daftar fitur.' : '. (Saran: generate fitur dulu agar fase memakai nama fitur.)')),
          el('button', { class: 'btn primary', type: 'button', onclick: () => generateRoadmap() }, svgIcon('sparkles', 15), 'Generate roadmap')));
    }
    const phases = roadmap.phases || [];
    const stages = roadmap.stages || [];
    const wrap = el('div', {});
    wrap.append(el('div', { class: 'toolbar-row' },
      el('div', { class: 'chips' }, chip(`${phases.length} fase`, 'orange'), chip(`${stages.length} tahap`)),
      el('div', { class: 'toolbar-group' }, el('button', { class: 'btn ghost sm', type: 'button', onclick: () => generateRoadmap() }, svgIcon('refresh', 14), 'Generate ulang'))
    ));
    const phaseGrid = el('div', { class: 'roadmap-grid' });
    for (const ph of phases) {
      const card = el('article', { class: 'roadmap-card' },
        el('h4', {}, ph.name),
        ph.goal ? el('p', { class: 'roadmap-goal' }, ph.goal) : null
      );
      if (ph.features && ph.features.length) card.append(el('div', { class: 'chips' }, ...ph.features.map((f) => chip(f, 'blue'))));
      if (ph.deliverables && ph.deliverables.length) {
        card.append(el('div', {}, el('p', { class: 'roadmap-sub' }, 'Deliverables'), el('ul', { class: 'roadmap-list' }, ...ph.deliverables.map((d) => el('li', {}, d)))));
      }
      if (ph.exitCriteria && ph.exitCriteria.length) {
        card.append(el('div', {}, el('p', { class: 'roadmap-sub' }, 'Exit criteria'), el('ul', { class: 'roadmap-list' }, ...ph.exitCriteria.map((d) => el('li', {}, d)))));
      }
      phaseGrid.append(card);
    }
    wrap.append(el('div', { class: 'feature-section' }, el('h3', { class: 'section-heading' }, 'Fase'), phaseGrid));
    if (stages.length) {
      const stageList = el('div', { class: 'stage-list' });
      for (const st of stages) {
        stageList.append(el('div', { class: 'stage-card' },
          el('div', { style: 'flex:1;min-width:0' },
            el('h4', {}, st.name),
            st.description ? el('p', {}, st.description) : null
          ),
          (st.phases || []).length ? el('div', { class: 'chips', style: 'flex:none' }, ...st.phases.map((n) => chip(`Fase ${n}`, 'orange'))) : null
        ));
      }
      wrap.append(el('div', { class: 'feature-section' }, el('h3', { class: 'section-heading' }, 'Tahapan'), stageList));
    }
    return el('section', { class: 'card step-card' }, head, wrap);
  }

  async function generateRoadmap() {
    const p = state.project;
    if (!p || state.loading.roadmap) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    if (p.roadmap) {
      const ok = await confirmModal({ title: 'Generate ulang roadmap?', text: 'Roadmap yang ada akan diganti dengan hasil baru dari AI.', confirmLabel: 'Generate ulang' });
      if (!ok) return;
    }
    state.loading.roadmap = true;
    state.step = 6;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/roadmap`, { method: 'POST', body: {} });
      state.project.roadmap = data.roadmap;
      state.loading.roadmap = false;
      render();
      toast(`Roadmap dibuat: ${data.roadmap.phases.length} fase, ${(data.roadmap.stages || []).length} tahap.`, 'success');
    } catch (e) {
      state.loading.roadmap = false;
      render();
      toast(e.message || 'Gagal generate roadmap.', 'error');
    }
  }

  /* =====================================================================
   * Step 7 — Task
   * ===================================================================== */

  function renderStepTasks(p) {
    const hasPrd = (p.documents || []).length > 0;
    const product = (p.features || []).filter((f) => f.kind === 'feature');
    const head = el('div', { class: 'step-head' },
      el('span', { class: 'step-kicker' }, 'Langkah 7'),
      el('h2', {}, 'Task implementasi'),
      el('p', { class: 'muted' }, 'Task dipecah per fitur (frontend/backend/database/devops/testing) ditambah 6 task standar untuk fitur sistem. Klik kotak status untuk mengubah todo → doing → done.')
    );
    if (!hasPrd) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' }, el('strong', {}, 'Buat PRD dulu'), el('p', {}, 'Task disusun dari PRD dan daftar fitur.'), el('button', { class: 'btn', type: 'button', onclick: () => goStep(4) }, 'Ke langkah PRD')));
    }
    if (state.loading.tasks) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'AI sedang memecah fitur menjadi task…'), el('p', { class: 'faint small' }, 'Biasanya 20–90 detik tergantung model.')));
    }
    if (!product.length) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' },
          el('strong', {}, 'Generate fitur dulu'),
          el('p', {}, 'Task dibuat dari daftar fitur produk. Buka langkah Fitur dan klik "Generate fitur & spesifikasi".'),
          el('button', { class: 'btn primary', type: 'button', onclick: () => goStep(5) }, 'Ke langkah Fitur')));
    }
    const tasks = p.tasks || [];
    if (!tasks.length) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' },
          el('strong', {}, 'Belum ada task'),
          el('p', {}, 'AI akan membuat 20–45 task per fitur plus 6 task standar (Siapkan proyek & template, Bikin prototipe halaman, Testing, Frontend dari prototipe, Bangun backend, Integrasi frontend & backend).'),
          el('button', { class: 'btn primary', type: 'button', onclick: () => generateTasks() }, svgIcon('sparkles', 15), 'Generate task')));
    }
    const done = tasks.filter((t) => t.status === 'done').length;
    const doing = tasks.filter((t) => t.status === 'doing').length;
    const features = p.features || [];
    const fname = new Map(features.map((f) => [f.id, f.name]));
    const groups = new Map();
    for (const t of tasks) {
      const key = t.featureId && fname.has(t.featureId) ? t.featureId : '__none__';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    const order = [...features.map((f) => f.id), '__none__'].filter((k) => groups.has(k));

    const wrap = el('div', {});
    wrap.append(el('div', { class: 'toolbar-row' },
      el('div', { class: 'chips' }, chip(`${tasks.length} task`, 'orange'), chip(`${done} selesai`, 'green'), chip(`${doing} dikerjakan`), chip(`${tasks.length - done - doing} todo`)),
      el('div', { class: 'toolbar-group' }, el('button', { class: 'btn ghost sm', type: 'button', onclick: () => generateTasks() }, svgIcon('refresh', 14), 'Generate ulang'))
    ));

    for (const key of order) {
      const list = groups.get(key);
      const group = el('div', { class: 'task-group' },
        el('h4', { class: 'task-group-title' }, key === '__none__' ? 'Umum' : fname.get(key), badge(String(list.length), 'gray'))
      );
      for (const t of list) {
        const statusBtn = el('button', {
          class: `task-status ${t.status || 'todo'}`, type: 'button',
          title: t.status === 'done' ? 'Selesai — klik untuk kembali ke todo' : (t.status === 'doing' ? 'Dikerjakan — klik untuk selesai' : 'Todo — klik untuk mulai dikerjakan'),
          'aria-label': `Ubah status ${t.title}`,
          onclick: () => cycleTaskStatus(t.id),
        }, t.status === 'done' ? '✓' : (t.status === 'doing' ? '•' : ''));
        group.append(el('div', { class: `task-card${t.status === 'done' ? ' is-done' : ''}` },
          statusBtn,
          el('div', { class: 'task-body' },
            el('div', { class: 'task-title', text: t.title }),
            t.description ? el('p', { class: 'task-desc', text: t.description }) : null
          ),
          el('div', { class: 'task-badges' },
            t.layer ? badge(t.layer, 'blue') : null,
            t.priority ? badge(t.priority, t.priority === 'high' ? 'orange' : (t.priority === 'low' ? 'gray' : 'yellow')) : null
          )
        ));
      }
      wrap.append(group);
    }
    return el('section', { class: 'card step-card' }, head, wrap);
  }

  function cycleTaskStatus(taskId) {
    const p = state.project;
    if (!p) return;
    const task = (p.tasks || []).find((t) => t.id === taskId);
    if (!task) return;
    const order = ['todo', 'doing', 'done'];
    task.status = order[(order.indexOf(task.status || 'todo') + 1) % order.length];
    render();
    api(`/api/projects/${p.id}`, { method: 'PATCH', body: { tasks: p.tasks } }).catch((e) => toast(e.message || 'Gagal menyimpan status task.', 'error'));
  }

  async function generateTasks() {
    const p = state.project;
    if (!p || state.loading.tasks) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    if ((p.tasks || []).length) {
      const ok = await confirmModal({ title: 'Generate ulang task?', text: 'Daftar task yang ada (termasuk status todo/doing/done) akan diganti dengan hasil baru dari AI.', confirmLabel: 'Generate ulang' });
      if (!ok) return;
    }
    state.loading.tasks = true;
    state.step = 7;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/tasks`, { method: 'POST', body: {} });
      state.project.tasks = data.tasks;
      state.loading.tasks = false;
      render();
      toast(`${data.tasks.length} task berhasil dibuat.`, 'success');
      refreshReadiness();
    } catch (e) {
      state.loading.tasks = false;
      render();
      toast(e.message || 'Gagal generate task.', 'error');
    }
  }

  /* =====================================================================
   * Step 8 — Handoff (Execution-Ready)
   * ===================================================================== */

  const HANDOFF_FILES = [
    ['PRD.md', 'PRD final (15 bagian)'],
    ['openapi.yaml', 'Kontrak API OpenAPI 3.1'],
    ['schema.sql', 'DDL PostgreSQL'],
    ['acceptance-tests.md', 'Skenario Gherkin per fitur'],
    ['traceability.md', 'Matriks FR → fitur → endpoint → tabel → test → task'],
    ['tasks.json', 'Daftar task implementasi'],
    ['AGENTS.md', 'Instruksi untuk AI coding agent (struktur & pin versi)'],
    ['PROJECT_STRUCTURE.md', 'Struktur folder wajib'],
    ['.env.example', 'Daftar environment variable'],
    ['definition-of-done.md', 'Checklist Definition of Done'],
    ['readiness-report.md', 'Laporan skor kesiapan & validasi kontrak'],
  ];

  function latestVersionOf(p) {
    const docs = (p && p.documents) || [];
    return docs.length ? docs[docs.length - 1].version : null;
  }

  function renderStepHandoff(p) {
    const docs = p.documents || [];
    const hasPrd = docs.length > 0;
    const head = el('div', { class: 'step-head' },
      el('span', { class: 'step-kicker' }, 'Langkah 8'),
      el('h2', {}, 'Handoff ke AI coding'),
      el('p', { class: 'muted' }, 'Bundle siap kirim ke AI coding agent: PRD 15 bagian, kontrak OpenAPI + DDL, acceptance tests Gherkin, traceability, task, AGENTS.md, dan Definition of Done. Ekspor hanya terbuka bila skor kesiapan ≥ 90 dan tidak ada blocker.')
    );
    if (!hasPrd) {
      return el('section', { class: 'card step-card' }, head,
        el('div', { class: 'empty-block' }, el('strong', {}, 'Buat PRD dulu'), el('p', {}, 'Handoff membutuhkan PRD yang sudah ada.'), el('button', { class: 'btn', type: 'button', onclick: () => goStep(4) }, 'Ke langkah PRD')));
    }
    const latest = docs[docs.length - 1];
    const readiness = state.readiness && state.readiness.stage === 'full' ? state.readiness : null;
    const ready = !!(readiness && readiness.ready);
    const approval = p.approval || null;
    const approvedLatest = !!(approval && Number(approval.version) === Number(latest.version));

    const wrap = el('div', {});

    // Readiness
    if (readiness) {
      wrap.append(readinessPanel());
    } else {
      wrap.append(el('div', { class: 'readiness-card' },
        el('div', { class: 'readiness-head' }, el('div', { class: 'readiness-title' }, spinner(true), el('strong', {}, 'Menghitung kesiapan penuh (termasuk fitur & task)…')))
      ));
      if (!state._handoffRefreshPending) {
        state._handoffRefreshPending = true;
        setTimeout(() => { state._handoffRefreshPending = false; refreshReadiness(); }, 60);
      }
    }

    // Approval box
    wrap.append(el('div', { class: `handoff-box${approvedLatest ? ' ok' : ''}` },
      el('div', { class: 'handoff-box-head' },
        el('div', {},
          el('h3', {}, 'Persetujuan PRD'),
          el('p', { class: 'muted small', style: 'margin:0' }, approvedLatest
            ? `PRD versi ${approval.version} disetujui pada ${formatDate(approval.approvedAt, true)}.`
            : (approval ? `PRD berubah sejak versi ${approval.version} disetujui — setujui ulang versi terbaru (v${latest.version}).` : `Belum disetujui. Tinjau PRD & readiness, lalu setujui versi ${latest.version} sebelum handoff.`))
        ),
        approvedLatest
          ? badge(`Disetujui v${approval.version}`, 'green')
          : el('button', { class: 'btn', type: 'button', disabled: state.approvalBusy, onclick: () => approvePrd() }, svgIcon('check', 14), `Setujui PRD v${latest.version}`)
      )
    ));

    // Contracts box
    const contracts = p.contracts;
    wrap.append(el('div', { class: 'handoff-box' },
      el('div', { class: 'handoff-box-head' },
        el('div', {},
          el('h3', {}, 'Kontrak mesin (OpenAPI + SQL)'),
          el('p', { class: 'muted small', style: 'margin:0' }, contracts
            ? `Siap: openapi.yaml ${contracts.openapiYaml.length.toLocaleString('id-ID')} karakter · schema.sql ${contracts.schemaSql.length.toLocaleString('id-ID')} karakter · digenerate ${formatDate(contracts.generatedAt, true)}`
            : 'Generate openapi.yaml + schema.sql dari PRD (bagian 6, 8, 9) untuk melengkapi bundle.')
        ),
        el('button', { class: 'btn', type: 'button', disabled: state.contractsBusy, onclick: () => generateContracts() },
          state.contractsBusy ? spinner(true) : svgIcon('file', 14), state.contractsBusy ? 'Menggenerate kontrak…' : (contracts ? 'Generate ulang kontrak' : 'Generate kontrak mesin'))
      ),
      contracts && contracts.validation ? (() => {
        const v = contracts.validation;
        const os = (v.openapi && v.openapi.stats) || {};
        const ss = (v.sql && v.sql.stats) || {};
        const cls = v.ok ? 'readiness-warnings' : 'readiness-blockers';
        return el('div', { class: cls, style: 'margin-top:10px' },
          el('strong', {}, v.ok ? `Validasi statis: 0 error (${contracts.attempts || 1} percobaan)` : `Validasi statis: ${v.errors.length} error`),
          el('span', { class: 'faint small', style: 'display:block' }, `OpenAPI ${os.operations || 0} operasi (cakupan ${os.total ? Math.round((os.coverage || 0) * 100) : 0}%) · SQL ${ss.tables || 0} tabel, ${ss.foreignKeys || 0} FK, ${ss.indexes || 0} index (cakupan ${ss.total ? Math.round((ss.coverage || 0) * 100) : 0}%) · validasi statis, bukan engine PostgreSQL nyata`),
          (v.errors || []).length ? el('ul', {}, ...v.errors.slice(0, 6).map((e) => el('li', {}, e))) : null
        );
      })() : null
    ));

    // Test scaffold box
    const testProj = p.tests;
    const testFileCount = testProj && Array.isArray(testProj.files) ? testProj.files.length : 0;
    wrap.append(el('div', { class: 'handoff-box' },
      el('div', { class: 'handoff-box-head' },
        el('div', {},
          el('h3', {}, 'Scaffold test executable (Playwright + Vitest)'),
          el('p', { class: 'muted small', style: 'margin:0' }, testProj
            ? `Siap: ${testFileCount} file test (${testProj.hasPlaywright ? 'Playwright' : 'tanpa Playwright'} + ${testProj.hasVitest ? 'Vitest' : 'tanpa Vitest'}) · digenerate ${formatDate(testProj.generatedAt, true)} · total ${testProj.files.reduce((s, f) => s + f.content.length, 0).toLocaleString('id-ID')} karakter`
            : 'Generate kerangka test executable (tests/e2e/*.spec.ts Playwright + tests/api/*.test.ts Vitest) dari PRD untuk melengkapi bundle.')
        ),
        el('button', { class: 'btn', type: 'button', disabled: state.testsBusy, onclick: () => generateTests() },
          state.testsBusy ? spinner(true) : svgIcon('file', 14), state.testsBusy ? 'Menggenerate test…' : (testProj ? 'Generate ulang test' : 'Generate test scaffold'))
      )
    ));

    // Files box
    const filesBox = el('div', { class: 'handoff-box' },
      el('div', { class: 'handoff-box-head' },
        el('div', {},
          el('h3', {}, 'Bundle file'),
          el('p', { class: 'muted small', style: 'margin:0' }, ready
            ? 'Semua file siap diunduh. Kirim seluruh bundle ini ke AI coding agent bersama PRD.'
            : `Belum bisa diunduh: skor ${readiness ? readiness.score : '-'}/100, ${readiness ? readiness.blockers.length : '-'} blocker. Selesaikan isu di panel Kesiapan PRD (atau buat ulang PRD dengan mode ketat) lalu kembali ke sini.`)
        ),
        el('div', { class: 'toolbar-group' },
          el('button', { class: 'btn ghost sm', type: 'button', onclick: () => goStep(4) }, 'Ke langkah PRD'),
          el('button', { class: 'btn primary sm', type: 'button', id: 'handoff-all-btn', disabled: !ready, onclick: () => downloadAllHandoff() }, svgIcon('download', 14), 'Unduh semua file')
        )
      )
    );
    const fileList = el('div', { class: 'handoff-files' });
    const allFiles = [...HANDOFF_FILES, ...((p.tests && Array.isArray(p.tests.files)) ? p.tests.files.map((f) => [f.path, 'Scaffold test executable']) : [])];
    for (const [name, desc] of allFiles) {
      fileList.append(el('div', { class: 'handoff-file' },
        el('div', { style: 'min-width:0' },
          el('code', { class: 'handoff-filename' }, name),
          el('span', { class: 'faint small' }, ` — ${desc}`)
        ),
        el('button', { class: 'btn ghost sm', type: 'button', disabled: !ready, onclick: () => downloadHandoffFile(name) }, svgIcon('download', 13), 'Unduh')
      ));
    }
    filesBox.append(fileList);
    wrap.append(filesBox);

    return el('section', { class: 'card step-card' }, head, wrap);
  }

  async function approvePrd() {
    const p = state.project;
    if (!p || state.approvalBusy) return;
    const version = latestVersionOf(p);
    if (!version) { toast('Belum ada PRD untuk disetujui.', 'error'); return; }
    state.approvalBusy = true;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/approve`, { method: 'POST', body: { version } });
      state.project = data.project;
      state.approvalBusy = false;
      toast(`PRD versi ${version} disetujui.`, 'success');
      render();
    } catch (e) {
      state.approvalBusy = false;
      render();
      toast(e.message || 'Gagal menyetujui PRD.', 'error');
    }
  }

  async function generateContracts() {
    const p = state.project;
    if (!p || state.contractsBusy) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    if (p.contracts) {
      const ok = await confirmModal({ title: 'Generate ulang kontrak mesin?', text: 'openapi.yaml dan schema.sql yang ada akan diganti dengan hasil baru dari AI.', confirmLabel: 'Generate ulang' });
      if (!ok) return;
    }
    state.contractsBusy = true;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/contracts`, { method: 'POST', body: {} });
      state.project.contracts = data.contracts;
      state.handoffFiles = null;
      state.contractsBusy = false;
      const v = data.contracts && data.contracts.validation;
      if (v && !v.ok) toast(`Kontrak dibuat, tetapi validasi statis menemukan ${v.errors.length} error. Lihat detail di kotak kontrak.`, 'error');
      else toast(`Kontrak mesin (OpenAPI + SQL) berhasil dibuat & lolos validasi statis.`, 'success');
      render();
      refreshReadiness();
    } catch (e) {
      state.contractsBusy = false;
      render();
      toast(e.message || 'Gagal generate kontrak mesin.', 'error');
    }
  }

  async function generateTests() {
    const p = state.project;
    if (!p || state.testsBusy) return;
    if (!configReady()) { toast('Atur LLM dulu di Pengaturan LLM.', 'error'); location.hash = '#/settings'; return; }
    if (p.tests) {
      const ok = await confirmModal({ title: 'Generate ulang scaffold test?', text: 'File test scaffold yang ada akan diganti dengan hasil baru dari AI.', confirmLabel: 'Generate ulang' });
      if (!ok) return;
    }
    state.testsBusy = true;
    render();
    try {
      const data = await api(`/api/projects/${p.id}/tests`, { method: 'POST', body: {} });
      state.project.tests = data.tests;
      state.handoffFiles = null;
      state.testsBusy = false;
      toast(`Test scaffold (${data.tests.files.length} file) berhasil dibuat.`, 'success');
      render();
      refreshReadiness();
    } catch (e) {
      state.testsBusy = false;
      render();
      toast(e.message || 'Gagal generate test scaffold.', 'error');
    }
  }

  async function loadHandoff() {
    const p = state.project;
    if (!p) return null;
    const version = latestVersionOf(p);
    if (state.handoffFiles && state.handoffFiles.projectId === p.id && state.handoffFiles.version === version) return state.handoffFiles.files;
    try {
      const data = await api(`/api/projects/${p.id}/handoff`);
      state.handoffFiles = { projectId: p.id, version, files: data.files };
      if (data.readiness) state.readiness = data.readiness;
      return data.files;
    } catch (e) {
      if (e.status === 409) { toast(e.message || 'PRD belum siap diekspor.', 'error'); refreshReadiness(); return null; }
      toast(e.message || 'Gagal mengambil bundle handoff.', 'error');
      return null;
    }
  }

  async function downloadHandoffFile(name) {
    const files = await loadHandoff();
    if (!files) return;
    const file = files.find((f) => f.name === name);
    if (!file) { toast('File tidak ditemukan di bundle.', 'error'); return; }
    try {
      await saveFile(file.name, file.content, file.kind === 'json' ? 'application/json' : 'text/plain');
      toast(`${file.name} diunduh.`, 'success');
    } catch (e) { toast(e.message || 'Gagal mengunduh file.', 'error'); }
  }

  async function downloadAllHandoff() {
    const files = await loadHandoff();
    if (!files) return;
    try {
      for (const file of files) {
        await saveFile(file.name, file.content, file.kind === 'json' ? 'application/json' : 'text/plain');
        await sleep(250);
      }
      toast(`${files.length} file bundle handoff diunduh.`, 'success');
    } catch (e) { toast(e.message || 'Gagal mengunduh bundle.', 'error'); }
  }

  /* =====================================================================
   * Settings
   * ===================================================================== */

  function initSettingsForm() {
    const c = state.config || {};
    state.settings = {
      provider: c.provider || 'openai',
      baseUrl: c.baseUrl || '',
      model: c.model || '',
      apiKey: '',
      temperature: c.temperature ?? 0.7,
      maxTokens: c.maxTokens ?? 8192,
      hasApiKey: !!c.hasApiKey,
    };
    state.settingsUi = { models: [], modelsLoading: false, modelsError: null, testing: false, testResult: null, saving: false };
  }

  function settingsPayload(includeKey = true) {
    const s = state.settings;
    const payload = {
      provider: s.provider,
      baseUrl: String(s.baseUrl || '').trim(),
      model: String(s.model || '').trim(),
      temperature: Number(s.temperature),
      maxTokens: Number(s.maxTokens),
    };
    if (includeKey && s.apiKey && s.apiKey.trim()) payload.apiKey = s.apiKey.trim();
    return payload;
  }

  function renderSettings(app) {
    if (!state.settings) { app.append(el('div', { class: 'loading-block' }, spinner(), el('p', {}, 'Memuat pengaturan…'))); return; }
    const s = state.settings;
    const ui = state.settingsUi;
    const providers = (state.config && state.config.providers) || [];
    const info = providerById(s.provider);
    const providerOptions = providers.map((p) => el('option', { value: p.id }, p.label));
    const providerSel = el('select', { class: 'input', id: 'set-provider', 'aria-label': 'Provider LLM' }, ...providerOptions);
    providerSel.value = s.provider;
    providerSel.addEventListener('change', () => onProviderChange(providerSel.value));

    const baseInput = el('input', { class: 'input', id: 'set-baseurl', type: 'text', placeholder: info ? info.defaultBaseUrl : 'https://…', autocomplete: 'off', spellcheck: 'false' });
    baseInput.value = s.baseUrl || '';
    baseInput.addEventListener('input', () => { s.baseUrl = baseInput.value; });

    const keyInput = el('input', { class: 'input', id: 'set-apikey', type: 'password', placeholder: s.hasApiKey ? '•••••••• (tersimpan — kosongkan bila tidak diubah)' : 'Masukkan API key…', autocomplete: 'off' });
    keyInput.value = s.apiKey || '';
    keyInput.addEventListener('input', () => { s.apiKey = keyInput.value; });

    const modelInput = el('input', { class: 'input', id: 'set-model', type: 'text', list: 'model-options', placeholder: info ? info.modelHint : 'nama model', autocomplete: 'off', spellcheck: 'false' });
    modelInput.value = s.model || '';
    modelInput.addEventListener('input', () => { s.model = modelInput.value; });
    const datalist = el('datalist', { id: 'model-options' });
    for (const m of ui.models) datalist.append(el('option', { value: m }));

    const fetchModelsBtn = el('button', { class: 'btn', type: 'button', id: 'btn-models', disabled: ui.modelsLoading, onclick: () => fetchModels() }, ui.modelsLoading ? 'Mengambil…' : 'Ambil daftar model');

    const tempInput = el('input', { class: 'input', id: 'set-temp', type: 'number', min: '0', max: '2', step: '0.1' });
    tempInput.value = String(s.temperature);
    tempInput.addEventListener('input', () => { s.temperature = tempInput.value; });
    const tempPresets = el('div', { class: 'preset-row' },
      ...[['Presisi (0.2)', 0.2], ['Seimbang (0.7)', 0.7], ['Kreatif (1.0)', 1.0]].map(([label, val]) => el('button', {
        class: `chip preset-chip${Number(s.temperature) === val ? ' active' : ''}`, type: 'button',
        onclick: () => { s.temperature = val; render(); },
      }, label))
    );
    const maxInput = el('input', { class: 'input', id: 'set-maxtok', type: 'number', min: '256', max: '262144', step: '256' });
    maxInput.value = String(s.maxTokens);
    maxInput.addEventListener('input', () => { s.maxTokens = maxInput.value; });

    const testBtn = el('button', { class: 'btn', type: 'button', id: 'btn-test', disabled: ui.testing, onclick: () => testLlm() }, ui.testing ? 'Menguji…' : 'Tes koneksi');
    const saveBtn = el('button', { class: 'btn primary', type: 'button', id: 'btn-save-config', disabled: ui.saving, onclick: () => saveSettings() }, ui.saving ? 'Menyimpan…' : 'Simpan pengaturan');

    const testNotice = ui.testResult
      ? el('div', { class: `notice ${ui.testResult.ok ? 'ok' : 'err'}` }, ui.testResult.ok ? `Koneksi berhasil. Balasan model: “${ui.testResult.reply}”` : `Tes koneksi gagal: ${ui.testResult.error}`)
      : null;

    const modelsNotice = ui.modelsError
      ? el('div', { class: 'notice err' }, `Gagal mengambil daftar model: ${ui.modelsError}`)
      : (ui.models.length ? el('p', { class: 'field-hint' }, `${ui.models.length} model ditemukan. Ketik untuk mencari atau pilih dari daftar di kolom Model.`) : null);

    const wrap = el('div', { class: 'settings-wrap' },
      el('section', { class: 'card step-card' },
        el('div', { class: 'step-head' },
          el('span', { class: 'step-kicker' }, 'Pengaturan'),
          el('h2', {}, 'LLM milikmu'),
          el('p', { class: 'muted' }, 'PRD Studio memanggil LLM langsung dari server lokal ini. Untuk 9router (OpenAI-compatible), isi Base URL sesuai alamat 9router-mu (biasanya berakhiran /v1), API key, lalu pilih model dari daftar.')
        ),
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Provider'), providerSel),
        el('label', { class: 'field' },
          el('span', { class: 'field-label' }, 'Base URL'),
          baseInput,
          el('p', { class: 'field-hint' }, s.provider === 'openai'
            ? 'Contoh 9router: http://localhost:20128/v1 · OpenAI: https://api.openai.com/v1 · OpenRouter: https://openrouter.ai/api/v1 · Ollama: http://localhost:11434/v1. Kosongkan untuk memakai default provider.'
            : `Kosongkan untuk memakai default (${info ? info.defaultBaseUrl : '-'}).`)
        ),
        el('label', { class: 'field' },
          el('span', { class: 'field-label' }, 'API Key'),
          keyInput,
          el('p', { class: 'field-hint' }, 'Disimpan hanya di file config.json di komputermu dan hanya dikirim ke Base URL di atas. Untuk Ollama/LM Studio lokal, API key boleh kosong.')
        ),
        el('div', { class: 'field' },
          el('span', { class: 'field-label' }, 'Model'),
          el('div', { class: 'model-row' }, modelInput, fetchModelsBtn),
          datalist,
          modelsNotice
        ),
        el('div', { class: 'form-row' },
          el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Temperature'), tempInput, tempPresets, el('p', { class: 'field-hint' }, '0 = konsisten, 2 = paling kreatif. Untuk PRD Execution-Ready disarankan 0.2–0.3 (presisi).')),
          el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Max token output'), maxInput, el('p', { class: 'field-hint' }, 'Maksimum 262144, sesuai batas model (mis. DeepSeek-V4.1-Flash: 128000). PRD panjang butuh ≥ 8192. Default 8192.'))
        ),
        testNotice,
        el('div', { class: 'actions-row' }, testBtn, saveBtn)
      ),
      el('div', { class: 'notice' },
        el('span', {}, '🔒 ', el('strong', {}, 'Semua lokal. '), 'Proyek tersimpan sebagai file JSON di folder data/, pengaturan LLM di config.json — keduanya di folder prd-studio pada komputermu. Aplikasi ini hanya mendengarkan di 127.0.0.1 dan tidak terhubung ke BikinPakeAI.')
      )
    );
    app.append(wrap);
  }

  function onProviderChange(value) {
    const s = state.settings;
    const oldInfo = providerById(s.provider);
    const newInfo = providerById(value);
    if (!s.baseUrl || (oldInfo && s.baseUrl === oldInfo.defaultBaseUrl)) s.baseUrl = newInfo ? newInfo.defaultBaseUrl : '';
    s.provider = value;
    state.settingsUi.testResult = null;
    state.settingsUi.modelsError = null;
    render();
  }

  async function fetchModels() {
    const ui = state.settingsUi;
    if (ui.modelsLoading) return;
    ui.modelsLoading = true;
    ui.modelsError = null;
    render();
    try {
      const data = await api('/api/models', { method: 'POST', body: settingsPayload() });
      ui.models = Array.isArray(data.models) ? data.models : [];
      ui.modelsError = ui.models.length ? null : 'Provider tidak mengembalikan model.';
    } catch (e) {
      ui.modelsError = e.message || 'Gagal mengambil daftar model.';
    } finally {
      ui.modelsLoading = false;
    }
    render();
  }

  async function testLlm() {
    const ui = state.settingsUi;
    if (ui.testing) return;
    ui.testing = true;
    ui.testResult = null;
    render();
    try {
      const data = await api('/api/config/test', { method: 'POST', body: settingsPayload() });
      ui.testResult = data.ok ? { ok: true, reply: data.reply || 'OK' } : { ok: false, error: data.error || 'Gagal.' };
    } catch (e) {
      ui.testResult = { ok: false, error: e.message || 'Gagal.' };
    } finally {
      ui.testing = false;
    }
    render();
  }

  async function saveSettings() {
    const ui = state.settingsUi;
    if (ui.saving) return;
    ui.saving = true;
    render();
    try {
      const data = await api('/api/config', { method: 'POST', body: settingsPayload() });
      state.config = data;
      initSettingsForm();
      toast('Pengaturan LLM disimpan.', 'success');
    } catch (e) {
      toast(e.message || 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      ui.saving = false;
    }
    render();
  }

  /* =====================================================================
   * Init
   * ===================================================================== */

  function init() {
    window.addEventListener('hashchange', () => { handleRoute(); });
    handleRoute();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
