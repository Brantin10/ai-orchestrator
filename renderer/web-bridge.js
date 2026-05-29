// web-bridge.js — Shim for running Orchestrator UI in a browser
// Maps window.orchestrator IPC calls to REST API calls on port 3211
// Only loaded when NOT in Electron (window.orchestrator is undefined)

(function() {
  if (window.orchestrator) return; // Electron mode — skip

  const API = 'http://localhost:3211/api';

  async function apiGet(path) {
    const res = await fetch(`${API}${path}`);
    return res.json();
  }
  async function apiPost(path, body) {
    const res = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  }
  async function apiPut(path, body) {
    const res = await fetch(`${API}${path}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    return res.json();
  }

  window.orchestrator = {
    // Window controls (no-op in browser)
    minimize: () => {},
    close: () => {},

    // Folder picker (no-op in browser)
    selectFolder: async () => null,

    // Projects
    getProjects: async () => {
      const r = await apiGet('/projects');
      return r.projects || [];
    },
    createProject: async (opts) => {
      // In web mode, just return mock — project creation needs Electron
      console.warn('[web-bridge] createProject not available in web mode');
      return { success: false, error: 'Not available in web mode' };
    },

    // Tools
    launchTool: async (tool, path) => {
      console.warn(`[web-bridge] launchTool(${tool}) not available in web mode`);
      return { success: false };
    },
    checkStatus: async () => (await apiGet('/health')).status === 'ok'
      ? { cursor: 'offline', claude: 'offline', chatgpt: 'offline', proxima: 'offline', aider: 'offline', obsidian: 'ready' }
      : {},
    openFolder: async () => {},
    getProjectCommands: async () => [],
    runClaudeCommand: async () => ({ success: false }),

    // Project context
    readProjectContext: async (projectPath) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectPath);
      if (!p) return {};
      const r = await apiGet(`/projects/${encodeURIComponent(p.name)}/context`);
      return r.files || {};
    },
    saveBrief: async () => ({ success: false }),
    savePlan: async () => ({ success: false }),

    // Research
    askChatGPT: async () => ({ success: false, message: 'Not available in web mode' }),
    researchData: async () => ({ success: false }),
    listResearchFiles: async () => [],
    appendToFile: async () => ({ success: false }),

    // Tasks
    readTaskStatus: async (projectPath) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectPath);
      if (!p) return { tasks: null, log: null };
      const r = await apiGet(`/projects/${encodeURIComponent(p.name)}/tasks`);
      return { tasks: r.tasks, log: r.log };
    },

    // Research batch
    generateResearchPlan: async () => ({ success: false }),
    executeResearchBatch: async () => ({ success: false }),

    // Cost Tracker
    logUsage: async () => ({ success: false }),
    readUsage: async () => ({}),

    // Phases
    initPhases: async (projectDir) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectDir);
      if (!p) return { success: false };
      return apiGet(`/projects/${encodeURIComponent(p.name)}/phases`);
    },
    readPhases: async (projectDir) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectDir);
      if (!p) return { success: true, phases: [] };
      const r = await apiGet(`/projects/${encodeURIComponent(p.name)}/phases`);
      return { success: true, phases: r.phases || [] };
    },
    updatePhase: async ({ projectDir, phaseNumber, status }) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectDir);
      if (!p) return { success: false };
      return apiPut(`/projects/${encodeURIComponent(p.name)}/phases/${phaseNumber}`, { status });
    },
    getPhaseContent: async ({ projectDir, phaseNumber }) => {
      const projects = await window.orchestrator.getProjects();
      const p = projects.find(pr => pr.path === projectDir);
      if (!p) return { success: false };
      return apiGet(`/projects/${encodeURIComponent(p.name)}/phases/${phaseNumber}/content`);
    },

    // Handoff
    generateHandoff: async () => ({ success: false }),
    dispatchPhase: async () => ({ success: false }),

    // Templates
    saveTemplate: async () => ({ success: false }),
    getTemplates: async () => [],
    applyTemplate: async () => ({ success: false }),

    // Test helpers
    writeTestFile: async () => ({ success: false }),
    deleteTestFile: async () => ({ success: false }),

    // Obsidian Vault
    vaultListNotes: async (folder, type) => {
      let url = '/vault/notes?';
      if (folder) url += `folder=${encodeURIComponent(folder)}&`;
      if (type) url += `type=${encodeURIComponent(type)}`;
      return apiGet(url);
    },
    vaultReadNote: async (path) => apiGet(`/vault/note?path=${encodeURIComponent(path)}`),
    vaultWriteNote: async (path, fm, content) => apiPost('/vault/notes', { path, frontmatter: fm, content }),
    vaultSearch: async (query) => apiGet(`/vault/search?q=${encodeURIComponent(query)}`),
    vaultCreateProjectNote: async (data) => apiPost('/vault/notes', {
      path: `01-Projects/${data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
      frontmatter: { title: data.name, type: 'project', status: 'active', stack: data.stack || '', tags: ['project', 'project/active'] },
      content: `# ${data.name}\n\n${data.description || ''}`
    }),
    vaultCreateBundle: async (project) => apiPost('/vault/bundles', { project }),
    vaultGetBundles: async (project) => apiGet(`/vault/bundles?project=${encodeURIComponent(project)}`),
    vaultOpenInObsidian: async () => {
      console.warn('[web-bridge] vaultOpenInObsidian not available in web mode');
    },
    vaultHealth: async () => apiGet('/vault/health')
  };

  console.log('[web-bridge] Running in web mode — Orchestrator UI served via REST API');
})();
