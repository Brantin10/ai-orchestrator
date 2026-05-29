const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orchestrator', {
  minimize: () => ipcRenderer.send('window-minimize'),
  close: () => ipcRenderer.send('window-close'),
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  createProject: (opts) => ipcRenderer.invoke('create-project', opts),
  launchTool: (tool, path) => ipcRenderer.invoke('launch-tool', tool, path),
  checkStatus: () => ipcRenderer.invoke('check-status'),
  getProjects: () => ipcRenderer.invoke('get-projects'),
  openFolder: (path) => ipcRenderer.invoke('open-folder', path),
  getProjectCommands: (path) => ipcRenderer.invoke('get-project-commands', path),
  runClaudeCommand: (path, prompt) => ipcRenderer.invoke('run-claude-command', path, prompt),
  saveBrief: (path, brief) => ipcRenderer.invoke('save-brief', path, brief),
  savePlan: (path, plan) => ipcRenderer.invoke('save-plan', path, plan),
  readProjectContext: (path) => ipcRenderer.invoke('read-project-context', path),
  askChatGPT: (message) => ipcRenderer.invoke('ask-chatgpt', message),
  researchData: (opts) => ipcRenderer.invoke('research-data', opts),
  listResearchFiles: (path) => ipcRenderer.invoke('list-research-files', path),
  appendToFile: (filePath, content) => ipcRenderer.invoke('append-to-file', filePath, content),
  readTaskStatus: (path) => ipcRenderer.invoke('read-task-status', path),
  generateResearchPlan: (opts) => ipcRenderer.invoke('generate-research-plan', opts),
  executeResearchBatch: (opts) => ipcRenderer.invoke('execute-research-batch', opts),
  // Cost Tracker
  logUsage: (opts) => ipcRenderer.invoke('log-usage', opts),
  readUsage: (projectDir) => ipcRenderer.invoke('read-usage', projectDir),
  // Phase Manager
  initPhases: (projectDir) => ipcRenderer.invoke('init-phases', projectDir),
  readPhases: (projectDir) => ipcRenderer.invoke('read-phases', projectDir),
  updatePhase: (opts) => ipcRenderer.invoke('update-phase', opts),
  getPhaseContent: (opts) => ipcRenderer.invoke('get-phase-content', opts),
  // AI Handoff
  generateHandoff: (opts) => ipcRenderer.invoke('generate-handoff', opts),
  // Phase Dispatch
  dispatchPhase: (opts) => ipcRenderer.invoke('dispatch-phase', opts),
  // Template Library
  saveTemplate: (opts) => ipcRenderer.invoke('save-template', opts),
  getTemplates: () => ipcRenderer.invoke('get-templates'),
  applyTemplate: (opts) => ipcRenderer.invoke('apply-template', opts),
  // Test helpers
  writeTestFile: (opts) => ipcRenderer.invoke('write-test-file', opts),
  deleteTestFile: (filePath) => ipcRenderer.invoke('delete-test-file', filePath),
  // Obsidian Vault
  vaultListNotes: (folder, type) => ipcRenderer.invoke('vault-list-notes', folder, type),
  vaultReadNote: (path) => ipcRenderer.invoke('vault-read-note', path),
  vaultWriteNote: (path, fm, content) => ipcRenderer.invoke('vault-write-note', path, fm, content),
  vaultSearch: (query) => ipcRenderer.invoke('vault-search', query),
  vaultCreateProjectNote: (data) => ipcRenderer.invoke('vault-create-project-note', data),
  vaultCreateBundle: (project) => ipcRenderer.invoke('vault-create-bundle', project),
  vaultGetBundles: (project) => ipcRenderer.invoke('vault-get-bundles', project),
  vaultOpenInObsidian: (path) => ipcRenderer.invoke('vault-open-in-obsidian', path)
});
