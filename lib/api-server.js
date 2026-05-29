/**
 * Orchestrator REST API Server
 *
 * Exposes Orchestrator project/phase operations over HTTP so external
 * tools (JARVIS, scripts, etc.) can integrate without Electron IPC.
 *
 * Runs on port 3211 by default, started from main.js at app boot.
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const http = require('http');

const DATA_DIR = path.join(__dirname, '..', 'data');

// ── Helper: resolve project name → path ──────────────────────────────

function getProjectsFile() {
  return path.join(DATA_DIR, 'projects.json');
}

function loadProjects() {
  try {
    const data = JSON.parse(fs.readFileSync(getProjectsFile(), 'utf8'));
    return data.projects || [];
  } catch {
    return [];
  }
}

function resolveProject(name) {
  const projects = loadProjects();
  // Try exact match first, then case-insensitive
  let project = projects.find(p => p.name === name);
  if (!project) {
    project = projects.find(p => p.name.toLowerCase() === name.toLowerCase());
  }
  return project || null;
}

function tryRead(projectPath, relPath) {
  try {
    return fs.readFileSync(path.join(projectPath, relPath), 'utf8');
  } catch {
    return null;
  }
}

// ── Proxima helper ───────────────────────────────────────────────────

function proximaChat(message, model = 'chatgpt') {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ model, message });
    const req = http.request({
      hostname: 'localhost',
      port: 3210,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 120000
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const text = json.choices?.[0]?.message?.content || json.response || data;
          resolve(text);
        } catch {
          resolve(data);
        }
      });
    });
    req.on('error', (err) => reject(err));
    req.on('timeout', () => { req.destroy(); reject(new Error('Proxima timeout')); });
    req.write(body);
    req.end();
  });
}

// ── Express App ──────────────────────────────────────────────────────

function createApp() {
  const app = express();
  app.use(cors({ origin: ['http://localhost:3210', 'http://localhost:3211', 'http://127.0.0.1:3210', 'http://127.0.0.1:3211'] }));
  app.use(express.json({ limit: '1mb' }));

  // Serve renderer UI as static files (web preview mode)
  app.use(express.static(path.join(__dirname, '..', 'renderer')));

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'orchestrator', version: '1.0.0' });
  });

  // List all projects
  app.get('/api/projects', (req, res) => {
    const projects = loadProjects();
    res.json({ success: true, projects });
  });

  // Get project context (.ai-hub/ files)
  app.get('/api/projects/:name/context', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    res.json({
      success: true,
      project: { name: project.name, path: project.path, stack: project.stack },
      files: {
        claudeMd: tryRead(project.path, 'CLAUDE.md'),
        context: tryRead(project.path, '.ai-hub/context.md'),
        brief: tryRead(project.path, '.ai-hub/brief.md'),
        plan: tryRead(project.path, '.ai-hub/plan.md'),
      }
    });
  });

  // Get phases
  app.get('/api/projects/:name/phases', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    try {
      const filePath = path.join(project.path, '.ai-hub', 'phases.json');
      if (!fs.existsSync(filePath)) return res.json({ success: true, phases: [] });
      const phases = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      res.json({ success: true, phases });
    } catch (err) {
      res.json({ success: true, phases: [] });
    }
  });

  // Update a phase status
  app.put('/api/projects/:name/phases/:num', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const phaseNumber = parseInt(req.params.num);
    if (isNaN(phaseNumber)) return res.status(400).json({ success: false, error: 'Phase number must be a number' });
    const { status } = req.body;
    if (!status) return res.status(400).json({ success: false, error: 'Missing status in body' });
    const validStatuses = ['pending', 'in_progress', 'completed'];
    if (!validStatuses.includes(status)) return res.status(400).json({ success: false, error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });

    try {
      const filePath = path.join(project.path, '.ai-hub', 'phases.json');
      if (!fs.existsSync(filePath)) return res.status(404).json({ success: false, error: 'No phases.json' });
      const phases = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const phase = phases.find(p => p.number === phaseNumber);
      if (!phase) return res.status(404).json({ success: false, error: `Phase ${phaseNumber} not found` });

      phase.status = status;
      if (status === 'in_progress') phase.startedAt = new Date().toISOString();
      if (status === 'completed') phase.completedAt = new Date().toISOString();
      fs.writeFileSync(filePath, JSON.stringify(phases, null, 2), 'utf8');
      res.json({ success: true, phase, phases });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Get phase content (markdown from plan.md)
  app.get('/api/projects/:name/phases/:num/content', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const phaseNumber = parseInt(req.params.num);
    if (isNaN(phaseNumber)) return res.status(400).json({ success: false, error: 'Phase number must be a number' });
    try {
      const planPath = path.join(project.path, '.ai-hub', 'plan.md');
      if (!fs.existsSync(planPath)) return res.status(404).json({ success: false, error: 'No plan.md' });
      const plan = fs.readFileSync(planPath, 'utf8');

      const regex = new RegExp(`^(#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber}\\s*[:\\-—].+)$`, 'im');
      const start = plan.search(regex);
      if (start === -1) return res.status(404).json({ success: false, error: `Phase ${phaseNumber} not found in plan` });

      const nextPhase = new RegExp(`^#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber + 1}\\s*[:\\-—]`, 'im');
      const end = plan.substring(start + 1).search(nextPhase);
      const content = end === -1 ? plan.substring(start) : plan.substring(start, start + 1 + end);
      res.json({ success: true, content: content.trim() });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Get tasks (tasks.md + log.md)
  app.get('/api/projects/:name/tasks', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    res.json({
      success: true,
      tasks: tryRead(project.path, '.ai-hub/tasks.md'),
      log: tryRead(project.path, '.ai-hub/log.md')
    });
  });

  // Dispatch phase to external tool (claude, cursor)
  app.post('/api/projects/:name/dispatch', (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const phaseNumber = parseInt(req.body.phaseNumber);
    const tool = req.body.tool;
    if (isNaN(phaseNumber) || !tool) {
      return res.status(400).json({ success: false, error: 'Missing or invalid phaseNumber or tool' });
    }

    try {
      // Write current phase context
      const planPath = path.join(project.path, '.ai-hub', 'plan.md');
      if (!fs.existsSync(planPath)) {
        return res.status(404).json({ success: false, error: 'No plan.md' });
      }
      const plan = fs.readFileSync(planPath, 'utf8');
      const regex = new RegExp(`^(#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber}\\s*[:\\-—].+)$`, 'im');
      const start = plan.search(regex);
      if (start === -1) {
        return res.status(404).json({ success: false, error: `Phase ${phaseNumber} not found in plan` });
      }
      const nextPhase = new RegExp(`^#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber + 1}\\s*[:\\-—]`, 'im');
      const end = plan.substring(start + 1).search(nextPhase);
      const content = end === -1 ? plan.substring(start) : plan.substring(start, start + 1 + end);

      const currentPhasePath = path.join(project.path, '.ai-hub', 'current-phase.md');
      fs.writeFileSync(currentPhasePath, content.trim(), 'utf8');

      // Launch the tool
      const { launchTool } = require('./launcher');
      launchTool(tool, project.path);

      res.json({ success: true, message: `Phase ${phaseNumber} dispatched to ${tool}` });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Research via Proxima
  app.post('/api/projects/:name/research', async (req, res) => {
    const project = resolveProject(req.params.name);
    if (!project) return res.status(404).json({ success: false, error: 'Project not found' });

    const { query, mode } = req.body;
    if (!query) return res.status(400).json({ success: false, error: 'Missing query' });

    try {
      const model = mode === 'deep' ? 'perplexity' : 'chatgpt';
      const response = await proximaChat(query, model);
      res.json({ success: true, response });
    } catch (err) {
      res.status(500).json({ success: false, error: `Proxima error: ${err.message}` });
    }
  });

  // ── Obsidian Vault Endpoints ──────────────────────────────────────

  const vault = require('./vault');

  // List notes in a folder, optionally filter by type
  app.get('/api/vault/notes', (req, res) => {
    try {
      const { folder, type } = req.query;
      const filterFn = type ? (n => n.frontmatter.type === type) : null;
      const notes = vault.listNotes(folder || '', filterFn);
      res.json({ success: true, notes });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Read a specific note by path query: /api/vault/note?path=01-Projects/my-project.md
  app.get('/api/vault/note', (req, res) => {
    try {
      const notePath = req.query.path;
      if (!notePath) return res.status(400).json({ success: false, error: 'Missing path query param' });
      const note = vault.readNote(notePath);
      if (!note) return res.status(404).json({ success: false, error: 'Note not found' });
      res.json({ success: true, note });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Create or update a note
  app.post('/api/vault/notes', (req, res) => {
    try {
      const { path: notePath, frontmatter, content } = req.body;
      if (!notePath) return res.status(400).json({ success: false, error: 'Missing path' });
      vault.writeNote(notePath, frontmatter || {}, content || '');
      res.json({ success: true, path: notePath });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Search vault
  app.get('/api/vault/search', (req, res) => {
    try {
      const { q } = req.query;
      if (!q) return res.status(400).json({ success: false, error: 'Missing query parameter q' });
      const results = vault.searchNotes(q);
      res.json({ success: true, results });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Create context bundle
  app.post('/api/vault/bundles', (req, res) => {
    try {
      const { project } = req.body;
      if (!project) return res.status(400).json({ success: false, error: 'Missing project name' });
      const bundle = vault.generateContextBundle(project);
      if (!bundle) return res.status(404).json({ success: false, error: 'Project not found in vault' });

      // Persist bundle to project's .ai-hub/vault-context.md
      const projects = loadProjects();
      const proj = projects.find(p => p.name.toLowerCase() === project.toLowerCase());
      if (proj && proj.path) {
        try { vault.writeContextToProject(proj.path, bundle.content); } catch (_) {}
      }

      res.json({ success: true, bundle });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Get bundles for a project
  app.get('/api/vault/bundles', (req, res) => {
    try {
      const { project } = req.query;
      if (!project) return res.status(400).json({ success: false, error: 'Missing project query param' });
      const notes = vault.getProjectNotes(project);
      res.json({ success: true, ...notes });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Quick capture to inbox
  app.post('/api/vault/capture', (req, res) => {
    try {
      const { content } = req.body;
      if (!content) return res.status(400).json({ success: false, error: 'Missing content' });
      const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
      const line = `- ${content} (${timestamp})`;
      // Append to inbox.md, create if needed
      const inboxPath = 'inbox.md';  // vault relative
      const fullPath = path.join(vault.VAULT_PATH, '00-Inbox', inboxPath);
      if (!fs.existsSync(fullPath)) {
        vault.writeNote(`00-Inbox/${inboxPath}`, { title: 'Inbox', type: 'inbox', tags: ['inbox'] }, '# Inbox\n');
      }
      vault.appendToNote(`00-Inbox/${inboxPath}`, line);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  // Vault health & stats
  app.get('/api/vault/health', (req, res) => {
    try {
      const health = vault.getVaultHealth();
      const warnings = vault.getWarnings();
      const access = vault.getAccessStats();
      res.json({ success: true, ...health, warnings, access });
    } catch (err) { res.status(500).json({ success: false, error: err.message }); }
  });

  return app;
}

// ── Start Server ─────────────────────────────────────────────────────

function startApiServer(port = 3211) {
  const app = createApp();
  const server = app.listen(port, () => {
    console.log(`[Orchestrator API] REST server running on http://localhost:${port}`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[Orchestrator API] Port ${port} already in use — API server not started`);
    } else {
      console.error(`[Orchestrator API] Server error: ${err.message}`);
    }
  });
  return server;
}

module.exports = { startApiServer, createApp };
