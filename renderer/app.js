// === QUICK COMMANDS DATA ===
const COMMANDS = [
  {
    category: 'PROJECT SETUP',
    desc: 'Say these in Claude Code when starting a new project',
    commands: [
      'Read .ai-hub/context.md and help me plan this project',
      'Read .ai-hub/tasks.md and pick the next unclaimed task',
      'Update .ai-hub/context.md with the current architecture',
      'Write a handoff to .ai-hub/handoff.md for Cursor to continue'
    ]
  },
  {
    category: 'RESEARCH (ChatGPT via Proxima)',
    desc: 'Route research to ChatGPT — unlimited, $0 cost',
    commands: [
      'Use proxima to ask ChatGPT to research best practices for [topic]',
      'Use proxima to ask ChatGPT to review this architecture: [paste code]',
      'Use proxima to ask ChatGPT to compare [X] vs [Y] for this project',
      'Use proxima to ask ChatGPT to write documentation for [module]'
    ]
  },
  {
    category: 'CURSOR COMMANDS',
    desc: 'Say these inside Cursor Agent mode',
    commands: [
      'Read .ai-hub/context.md then implement [feature]',
      'Use claude-code to refactor [file]',
      'Read .ai-hub/handoff.md and continue the work',
      'Run the tests and update .ai-hub/tasks.md with results'
    ]
  },
  {
    category: 'CLAUDE CODE — ARCHITECTURE',
    desc: 'Complex multi-file work — Claude Code excels here',
    commands: [
      'Analyze the entire codebase and update .ai-hub/context.md',
      'Refactor [module] — plan first, then implement',
      'Debug this error: [paste error]. Check all related files.',
      'Review [file] for bugs, security issues, and performance'
    ]
  },
  {
    category: 'CLAUDE CODE — HANDOFFS',
    desc: 'Passing work between AIs',
    commands: [
      'Write a detailed handoff to .ai-hub/handoff.md for Cursor',
      'Read .ai-hub/handoff.md — ChatGPT left notes for you',
      'Summarize what you did today and append to .ai-hub/log.md'
    ]
  },
  {
    category: 'AIDER',
    desc: 'Quick targeted edits from terminal',
    commands: [
      'aider brain/agent.py',
      'aider --model claude-3-5-sonnet',
      'aider --auto-commits'
    ]
  },
  {
    category: 'ORCHESTRATOR',
    desc: 'Commands for the input bar below',
    commands: [
      'new — Open new project form',
      'open [project-name] — Launch in Cursor + Claude Code',
      'chatgpt — Open ChatGPT Desktop',
      'proxima start — Start Proxima gateway',
      'status — Refresh all tool indicators',
      'run [command] — Execute a project command in Claude Code',
      'research [topic] — Fetch data via ChatGPT/Perplexity, save as JSON',
      'sync — Show project tasks and activity log',
      'dashboard — Live build progress for active project',
      'commands — List available project commands',
      'test-all — Seed all mock data for dashboard testing',
      'test-cost / test-phases / test-handoff / test-tasks — Seed individual test data',
      'test-reset — Clear all test data'
    ]
  },
  {
    category: 'OBSIDIAN VAULT',
    desc: 'Knowledge management commands',
    commands: [
      'vault — Open vault browser',
      'vault search [query] — Search vault notes',
      'vault capture [text] — Quick capture to inbox',
      'vault bundle — Create context bundle for active project',
      'vault open — Open vault in Obsidian app'
    ]
  }
];

const WHEN_TO_USE = [
  ['Quick typo / small fix', 'Cursor (free)', 'Instant, zero cost'],
  ['Research a topic', 'ChatGPT (Proxima)', 'Unlimited, broad knowledge'],
  ['Multi-file refactor', 'Claude Code', 'Deep context, most accurate'],
  ['Code review', 'ChatGPT + Claude', 'Cross-check catches more'],
  ['Write tests', 'Cursor or Cline', 'Fast iteration in IDE'],
  ['Debug complex error', 'Claude Code', 'Can trace across files'],
  ['Documentation', 'ChatGPT (Proxima)', 'Great at writing docs'],
  ['Quick file edit', 'Aider', 'Git-aware, auto-commits'],
  ['Data research', 'ChatGPT/Perplexity', 'Free, saves tokens for Claude']
];

// === COMMAND ROUTING MAP ===
const ROUTE_MAP = {
  claude: { label: 'CLAUDE CODE', color: '#50ffa0' },
  chatgpt: { label: 'CHATGPT', color: '#ffa040' },
  cursor: { label: 'CURSOR', color: '#40a0ff' }
};

function getCommandTarget(content) {
  const match = content.match(/<!--\s*target:\s*(claude|chatgpt|cursor)\s*-->/i);
  return match ? match[1].toLowerCase() : 'claude';
}

// === ACTIVE PROJECT STATE ===
let activeProject = null;
let projectCommands = [];

async function setActiveProject(project) {
  activeProject = project;
  const indicator = document.getElementById('active-project-indicator');
  if (project) {
    indicator.innerHTML = `<span class="active-label">ACTIVE</span> <span class="active-name">${project.name}</span>`;
    indicator.style.display = 'flex';
    projectCommands = await orchestrator.getProjectCommands(project.path);
    document.getElementById('cmd-input').placeholder = `${project.name} > Type a command... (try 'run setup' or 'help')`;
  } else {
    indicator.style.display = 'none';
    projectCommands = [];
    document.getElementById('cmd-input').placeholder = "Type a command... (try 'help')";
  }
  buildCommandsList(document.getElementById('cmd-search')?.value || '');
}

// === SCREEN NAVIGATION ===
function showScreen(id) {
  if (id !== 'screen-dashboard' && dashboardInterval) {
    hideDashboard();
  }
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  // Refresh vault health when returning to home
  if (id === 'screen-home' && typeof loadVaultHealth === 'function') {
    loadVaultHealth();
  }
}

// === TOAST NOTIFICATIONS ===
function showToast(msg, type = '') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast' + (type ? ` toast-${type}` : '');
  toast.textContent = msg;
  container.appendChild(toast);
  setTimeout(() => { if (toast.parentNode) toast.remove(); }, 3000);
}

// === BUILD DASHBOARD ===
let dashboardInterval = null;
let dashRefreshFailCount = 0;
let autoModeEnabled = false;
let lastAutoDispatchedPhase = -1;

function parseTasks(md) {
  if (!md) return { inProgress: [], ready: [], completed: [], total: 0, completedCount: 0, percentage: 0 };
  const lines = md.split('\n');
  let section = null;
  const inProgress = [], ready = [], completed = [];

  for (const line of lines) {
    const t = line.trim();
    if (/^##\s+In\s+Progress/i.test(t)) { section = 'ip'; continue; }
    if (/^##\s+Ready/i.test(t)) { section = 'ready'; continue; }
    if (/^##\s+Completed/i.test(t)) { section = 'done'; continue; }
    if (/^##?\s+/.test(t) && section) { section = null; continue; }

    const unchecked = t.match(/^-\s+\[\s*\]\s+(.+)$/);
    const checked = t.match(/^-\s+\[x\]\s+(.+)$/i);

    if (unchecked) {
      const text = unchecked[1];
      const am = text.match(/\[([^\]]+)\]\s*$/);
      const agent = am ? am[1] : null;
      const clean = agent ? text.replace(/\s*\[[^\]]+\]\s*$/, '') : text;
      if (section === 'ip') inProgress.push({ text: clean, agent });
      else ready.push({ text: clean, agent });
    } else if (checked) {
      const text = checked[1];
      const am = text.match(/\[([^\]]+)\]\s+/);
      const agent = am ? am[1] : null;
      const clean = agent ? text.replace(/\[[^\]]+\]\s+/, '') : text;
      completed.push({ text: clean, agent });
    }
  }

  const total = inProgress.length + ready.length + completed.length;
  const completedCount = completed.length;
  const percentage = total > 0 ? Math.round((completedCount / total) * 100) : 0;
  return { inProgress, ready, completed, total, completedCount, percentage };
}

function parseLog(md) {
  if (!md) return [];
  const lines = md.split('\n');
  const entries = [];
  let currentDate = '';

  for (const line of lines) {
    const t = line.trim();
    const dm = t.match(/^##\s+(\d{4}-\d{2}-\d{2})/);
    if (dm) { currentDate = dm[1]; entries.push({ type: 'date', date: currentDate }); continue; }
    const em = t.match(/^-\s+(\d{1,2}:\d{2})\s+\[([^\]]+)\]\s+(.+)$/);
    if (em) entries.push({ type: 'entry', time: em[1], agent: em[2], message: em[3], date: currentDate });
  }
  return entries;
}

function renderDashboard(taskData, logEntries, usageData, phasesData) {
  // Progress bar + counts
  document.getElementById('dash-progress-fill').style.width = taskData.percentage + '%';
  document.getElementById('dash-progress-pct').textContent = taskData.percentage + '%';
  document.getElementById('dash-count-completed').textContent = taskData.completedCount;
  document.getElementById('dash-count-inprogress').textContent = taskData.inProgress.length;
  document.getElementById('dash-count-ready').textContent = taskData.ready.length;

  const subtitle = document.getElementById('dash-subtitle');
  if (taskData.percentage === 100) {
    subtitle.textContent = 'Build complete!';
    subtitle.style.color = 'var(--green)';
  } else if (taskData.inProgress.length > 0) {
    subtitle.textContent = `Building... ${taskData.completedCount}/${taskData.total} tasks done`;
    subtitle.style.color = '';
  } else if (taskData.total === 0) {
    subtitle.textContent = 'Waiting for tasks...';
    subtitle.style.color = '';
  } else {
    subtitle.textContent = `${taskData.completedCount}/${taskData.total} tasks done`;
    subtitle.style.color = '';
  }

  // Usage tracker
  if (usageData) {
    document.getElementById('dash-usage-chatgpt').textContent = usageData.chatgpt || 0;
    document.getElementById('dash-usage-claude').textContent = usageData.claude || 0;
    document.getElementById('dash-usage-perplexity').textContent = usageData.perplexity || 0;
  }

  // Phase indicator
  const phaseIndicator = document.getElementById('dash-phase-indicator');
  const phases = phasesData || [];
  if (phases.length > 0) {
    phaseIndicator.style.display = 'flex';
    const active = phases.find(p => p.status === 'in_progress');
    const label = document.getElementById('dash-phase-label');
    const name = document.getElementById('dash-phase-name');
    if (active) {
      label.textContent = `PHASE ${active.number}`;
      name.textContent = active.name;
    } else {
      const allDone = phases.every(p => p.status === 'completed');
      label.textContent = allDone ? 'ALL PHASES' : 'PHASES';
      name.textContent = allDone ? 'Complete' : 'Waiting...';
    }
    // Phase dots
    const dotsEl = document.getElementById('dash-phase-dots');
    dotsEl.innerHTML = '';
    phases.forEach(p => {
      const dot = document.createElement('div');
      dot.className = 'dash-phase-dot ' +
        (p.status === 'completed' ? 'phase-done' : p.status === 'in_progress' ? 'phase-active' : 'phase-pending');
      dot.title = `Phase ${p.number}: ${p.name} (${p.status})`;
      dotsEl.appendChild(dot);
    });
    // Next phase button
    const nextBtn = document.getElementById('btn-phase-next');
    const activeIdx = phases.findIndex(p => p.status === 'in_progress');
    const activePhase = activeIdx >= 0 ? phases[activeIdx] : null;
    // Show next button if active phase has all tasks completed (heuristic: taskData.percentage === 100 or active phase task count matches)
    const hasNextPhase = activePhase && activeIdx < phases.length - 1;
    nextBtn.style.display = hasNextPhase && taskData.inProgress.length === 0 && taskData.ready.length === 0 && taskData.completedCount > 0 ? '' : 'none';
  } else {
    phaseIndicator.style.display = 'none';
  }

  // Template button — show only when build is 100% complete
  const templateBtn = document.getElementById('btn-save-template');
  templateBtn.style.display = taskData.percentage === 100 ? '' : 'none';

  // Task list
  const taskList = document.getElementById('dash-task-list');
  taskList.innerHTML = '';

  function addSection(label, tasks, cls, icon) {
    if (tasks.length === 0) return;
    const lbl = document.createElement('div');
    lbl.className = 'dash-section-label';
    lbl.textContent = `${label} (${tasks.length})`;
    taskList.appendChild(lbl);
    tasks.forEach(task => {
      const el = document.createElement('div');
      el.className = `dash-task ${cls}`;
      const agentHtml = task.agent ? `<span class="dash-task-agent">${escapeHtml(task.agent)}</span>` : '';
      el.innerHTML = `<span class="dash-task-icon">${icon}</span><span>${escapeHtml(task.text)}</span>${agentHtml}`;
      taskList.appendChild(el);
    });
  }

  addSection('IN PROGRESS', taskData.inProgress, 'task-inprogress', '\u25B6');
  addSection('READY', taskData.ready, 'task-ready', '\u25CB');
  addSection('COMPLETED', taskData.completed, 'task-completed', '\u2713');

  // Activity log
  const logEl = document.getElementById('dash-log');
  const atBottom = logEl.scrollHeight - logEl.clientHeight <= logEl.scrollTop + 30;
  logEl.innerHTML = '';

  logEntries.forEach(entry => {
    if (entry.type === 'date') {
      const d = document.createElement('div');
      d.className = 'dash-log-date';
      d.textContent = entry.date;
      logEl.appendChild(d);
    } else {
      const d = document.createElement('div');
      const isHandoff = entry.message && entry.message.includes('HANDOFF');
      d.className = 'dash-log-entry' + (isHandoff ? ' log-handoff' : '');
      const badgeHtml = isHandoff ? ' <span class="dash-log-handoff-badge">HANDOFF</span>' : '';
      d.innerHTML = `<span class="dash-log-time">${entry.time}</span> <span class="dash-log-agent">[${escapeHtml(entry.agent)}]</span> ${escapeHtml(entry.message)}${badgeHtml}`;
      logEl.appendChild(d);
    }
  });

  if (atBottom) logEl.scrollTop = logEl.scrollHeight;
}

async function refreshDashboard() {
  if (!activeProject) return;
  try {
    const [taskResult, usageResult, phaseResult, toolResult] = await Promise.allSettled([
      orchestrator.readTaskStatus(activeProject.path),
      orchestrator.readUsage(activeProject.path),
      orchestrator.readPhases(activeProject.path),
      orchestrator.checkStatus()
    ]);

    const status = taskResult.status === 'fulfilled' ? taskResult.value : { tasks: null, log: null };
    const taskData = parseTasks(status.tasks);
    const logEntries = parseLog(status.log);

    const usageData = usageResult.status === 'fulfilled' && usageResult.value.success ? usageResult.value.data : { chatgpt: 0, claude: 0, perplexity: 0 };
    let phasesData = phaseResult.status === 'fulfilled' && phaseResult.value.success ? phaseResult.value.phases : [];

    // Auto-init phases if none found (plan.md may exist but phases.json wasn't created yet)
    if (phasesData.length === 0 && activeProject) {
      const initResult = await orchestrator.initPhases(activeProject.path);
      if (initResult.success && initResult.phases && initResult.phases.length > 0) {
        phasesData = initResult.phases;
      }
    }

    renderDashboard(taskData, logEntries, usageData, phasesData);

    if (toolResult.status === 'fulfilled') {
      const toolStatus = toolResult.value;
      const cd = document.getElementById('dash-st-cursor');
      const cl = document.getElementById('dash-st-claude');
      if (cd) cd.className = 'status-dot ' + (toolStatus.cursor || '');
      if (cl) cl.className = 'status-dot ' + (toolStatus.claude || '');
    }

    dashRefreshFailCount = 0;
    const offlineBadge = document.getElementById('dash-offline-badge');
    if (offlineBadge) offlineBadge.remove();

    // AUTO MODE CHECK
    if (autoModeEnabled && phasesData.length > 0) {
      const autoActiveIdx = phasesData.findIndex(p => p.status === 'in_progress');
      const autoActivePhase = autoActiveIdx >= 0 ? phasesData[autoActiveIdx] : null;
      const hasAutoNextPhase = autoActivePhase && autoActiveIdx < phasesData.length - 1;
      if (hasAutoNextPhase &&
          taskData.inProgress.length === 0 &&
          taskData.ready.length === 0 &&
          taskData.completedCount > 0 &&
          lastAutoDispatchedPhase !== autoActivePhase.number) {
        lastAutoDispatchedPhase = autoActivePhase.number;
        showToast(`AUTO: Advancing from Phase ${autoActivePhase.number}...`, 'success');
        document.getElementById('btn-phase-next').click();
      }
    }
  } catch (err) {
    console.error('[dashboard] refresh failed:', err.message);
    dashRefreshFailCount++;
    if (dashRefreshFailCount >= 3) {
      const header = document.querySelector('.dash-header-info');
      if (header && !document.getElementById('dash-offline-badge')) {
        const badge = document.createElement('span');
        badge.id = 'dash-offline-badge';
        badge.className = 'dash-offline-badge';
        badge.textContent = 'OFFLINE';
        header.appendChild(badge);
      }
    }
  }
}

// === PHASE DISPATCH ===

function buildDispatchPrompt({ phaseContent, phaseNumber, targetTool, fromTool, tasks, log }) {
  const recentLog = log ? log.split('\n').slice(-15).join('\n') : 'No activity log yet.';
  let prompt = `# Phase ${phaseNumber} — Instructions from AI Orchestrator

You are continuing a multi-phase project build. ${fromTool} just completed the previous phase and handed off to you.

## Your Phase
${phaseContent}

## Handoff Context
Read .ai-hub/handoff.md for detailed context from the previous phase.

## Current Task Status
${tasks ? tasks.substring(0, 600) : 'Check .ai-hub/tasks.md for current task status.'}

## Recent Activity
${recentLog}

## IMPORTANT — After completing your work:
1. Update .ai-hub/tasks.md — move completed items to "## Completed", add any new tasks to "## Ready"
2. Append a summary of what you did to .ai-hub/log.md under today's date
3. Update .ai-hub/context.md if you made architectural decisions
`;
  if (targetTool === 'Cursor') {
    prompt += `\n## Cursor-Specific Notes\n- This file is at .ai-hub/current-phase.md\n- Also read .ai-hub/handoff.md and CLAUDE.md for full project context\n- Focus on implementing the tasks listed in your phase above\n`;
  }
  // Include vault mode preference
  const vaultMode = getVaultMode();
  if (vaultMode && vaultMode !== 'auto') {
    prompt += `\n## Vault Mode: ${vaultMode.toUpperCase()}\nUse ${vaultMode === 'nexus' ? 'Nexus MCP tools (getTools/useTools)' : vaultMode === 'mcp' ? 'Claude MCP auto-discovered tools' : 'REST API (curl localhost:3211) or direct file reads'} for vault access.\n`;
  }
  return prompt;
}

async function dispatchPhase(projectDir, nextPhaseNumber, targetTool, fromTool) {
  const phaseContentResult = await orchestrator.getPhaseContent({ projectDir, phaseNumber: nextPhaseNumber });
  if (!phaseContentResult.success) {
    showToast(`Could not read phase ${nextPhaseNumber}: ${phaseContentResult.error}`, 'error');
    return false;
  }

  const taskStatus = await orchestrator.readTaskStatus(projectDir);
  const prompt = buildDispatchPrompt({
    phaseContent: phaseContentResult.content,
    phaseNumber: nextPhaseNumber,
    targetTool,
    fromTool,
    tasks: taskStatus?.tasks || '',
    log: taskStatus?.log || ''
  });

  const toolKey = targetTool === 'Cursor' ? 'cursor' : 'claude';
  const result = await orchestrator.dispatchPhase({ projectDir, phaseNumber: nextPhaseNumber, targetTool: toolKey, prompt });

  if (result.success) {
    orchestrator.logUsage({ projectDir, tool: toolKey });
    showToast(`Phase ${nextPhaseNumber} dispatched to ${targetTool}`, 'success');
    return true;
  } else {
    showToast(`Dispatch failed: ${result.error}`, 'error');
    return false;
  }
}

function showDashboard() {
  if (!activeProject) return;
  document.getElementById('dash-project-name').textContent = activeProject.name;
  showScreen('screen-dashboard');
  // Restore vault mode for this project
  const modeSelect = document.getElementById('dash-vault-mode');
  if (modeSelect) modeSelect.value = getVaultMode();
  refreshDashboard();
  if (dashboardInterval) clearInterval(dashboardInterval);
  dashboardInterval = setInterval(refreshDashboard, 8000);
}

function hideDashboard() {
  if (dashboardInterval) { clearInterval(dashboardInterval); dashboardInterval = null; }
  autoModeEnabled = false;
  lastAutoDispatchedPhase = -1;
  const autoBtn = document.getElementById('btn-auto-mode');
  if (autoBtn) { autoBtn.classList.remove('auto-active'); autoBtn.textContent = 'AUTO'; }
}

// === TITLE BAR ===
document.getElementById('btn-minimize').onclick = () => orchestrator.minimize();
document.getElementById('btn-close').onclick = () => orchestrator.close();

// === HOME SCREEN ===
document.getElementById('btn-new-project').onclick = () => showScreen('screen-new');
document.getElementById('btn-help').onclick = () => {
  document.getElementById('modal-commands').classList.add('active');
  document.getElementById('cmd-search').focus();
};

// === NEW PROJECT SCREEN ===
document.getElementById('btn-back').onclick = () => showScreen('screen-home');

document.getElementById('btn-browse').onclick = async () => {
  const folder = await orchestrator.selectFolder();
  if (folder) document.getElementById('inp-location').value = folder;
};

// Stack selection
document.querySelectorAll('.stack-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.stack-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
  };
});

// === EXPAND DESCRIPTION MODAL ===
document.getElementById('btn-expand-desc').onclick = () => {
  const current = document.getElementById('inp-desc').value;
  const textarea = document.getElementById('inp-desc-expanded');
  textarea.value = expandedDescription || current;
  updateDescCounter();
  document.getElementById('modal-expand').classList.add('active');
  setTimeout(() => textarea.focus(), 100);
};

document.getElementById('btn-expand-close').onclick = () => {
  document.getElementById('modal-expand').classList.remove('active');
};

document.getElementById('modal-expand').onclick = (e) => {
  if (e.target.id === 'modal-expand') {
    document.getElementById('modal-expand').classList.remove('active');
  }
};

let expandedDescription = '';

document.getElementById('inp-desc-expanded').addEventListener('input', updateDescCounter);

function updateDescCounter() {
  const len = document.getElementById('inp-desc-expanded').value.length;
  document.getElementById('desc-counter').textContent = `${len} chars`;
}

document.getElementById('btn-expand-save').onclick = () => {
  const text = document.getElementById('inp-desc-expanded').value.trim();
  expandedDescription = text;
  // Show a truncated version in the single-line input
  const preview = text.length > 60 ? text.substring(0, 57) + '...' : text;
  if (preview) document.getElementById('inp-desc').value = preview;
  document.getElementById('modal-expand').classList.remove('active');
};

// === CREATE PROJECT (Two-Phase Flow) ===
document.getElementById('btn-create').onclick = async () => {
  const name = document.getElementById('inp-name').value.trim();
  const shortDesc = document.getElementById('inp-desc').value.trim();
  const desc = expandedDescription || shortDesc;
  const location = document.getElementById('inp-location').value.trim();
  const stack = document.querySelector('.stack-btn.selected')?.dataset.stack || 'Not specified';
  const statusEl = document.getElementById('create-status');

  if (!name) {
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = 'Project name is required';
    return;
  }

  statusEl.style.color = 'var(--gold-dim)';
  statusEl.textContent = 'Creating project scaffold...';

  // Phase 1: Scaffold the project files
  const result = await orchestrator.createProject({ name, description: desc, location, stack });

  if (!result.success) {
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = `Error: ${result.message}`;
    return;
  }

  statusEl.style.color = 'var(--green)';
  statusEl.textContent = 'Scaffold created. Starting plan phase...';

  // Save the full brief
  if (desc) {
    await orchestrator.saveBrief(result.path, `# ${name} — Project Brief\n\n${desc}`);
  }

  // Set as active project
  await setActiveProject({ name, path: result.path, stack });
  await loadProjects();

  // Phase 2: Enter Plan Phase with ChatGPT
  setTimeout(() => {
    startPlanPhase(name, desc, stack, result.path);
  }, 800);
};

// === PLAN PHASE ===
let planMessages = [];
let planProjectPath = '';
let planProjectName = '';
let currentPlan = '';

async function startPlanPhase(name, description, stack, projectPath) {
  planProjectPath = projectPath;
  planProjectName = name;
  planMessages = [];
  currentPlan = '';

  document.getElementById('plan-project-name').textContent = name;
  document.getElementById('plan-status').textContent = 'Loading vault context...';
  document.getElementById('plan-chat').innerHTML = '';
  document.getElementById('plan-input').value = '';
  document.getElementById('btn-copy-prompt').style.display = 'none';

  showScreen('screen-plan');

  // Fetch matching vault patterns/ADRs for this stack
  let vaultContext = '';
  try {
    const keywords = stack.toLowerCase().split(/[+,&\s]/).map(s => s.trim()).filter(Boolean);
    const seen = new Set();
    for (const kw of keywords.slice(0, 3)) {
      const results = await orchestrator.vaultSearch(kw);
      if (results?.results) {
        for (const r of results.results.slice(0, 4)) {
          if (!seen.has(r.title)) {
            seen.add(r.title);
            vaultContext += `- ${r.title} (${r.type || 'note'})\n`;
          }
        }
      }
    }
  } catch (_) { /* vault search is best-effort */ }

  document.getElementById('plan-status').textContent = 'Generating plan with ChatGPT...';

  const systemPrompt = buildPlanPrompt(name, description, stack, vaultContext);
  addPlanMessage('system', 'Sending project brief to ChatGPT via Proxima...');
  sendToChatGPT(systemPrompt);
}

function buildPlanPrompt(name, description, stack, vaultContext) {
  let prompt = `You are a senior software architect helping a solo developer plan a new project.

BUILDER PHILOSOPHY (follow strictly):
- Solo builder — use "I"/"my" not "we"/"our" in all documentation
- Simplicity First — minimal file count, only build what's needed now
- Use SQLite over PostgreSQL for single-user/desktop apps
- Use npm, not pnpm or yarn
- This is a FOUNDATION — keep it lean, expandable later
- Production-grade code quality, but don't over-engineer
- No repository pattern unless the app has 10+ models
- No Docker/infra setup unless explicitly requested
- Security: contextIsolation true, nodeIntegration false for Electron

PROJECT: ${name}
TECH STACK: ${stack}
DESCRIPTION: ${description}
`;

  if (vaultContext && vaultContext.trim()) {
    prompt += `
EXISTING KNOWLEDGE (from developer's vault — respect these decisions):
${vaultContext}
Use these existing patterns and decisions as constraints. Do not contradict them.
`;
  }

  prompt += `
Create an execution plan optimized for Claude Code (an AI coding assistant). The plan should:

1. **Project Structure** — Exact folders and files to create (keep it minimal)
2. **Phase 1: Foundation** — Core setup tasks (dependencies, config, entry points)
3. **Phase 2: Backend** — API routes, database models, services
4. **Phase 3: Frontend** — Components, pages, state management, styling
5. **Phase 4: Integration** — Connect frontend to backend, data flow
6. **Phase 5: Polish** — Error handling, validation, loading states

For each task:
- Be specific about file paths and what goes in each file
- Keep individual tasks small (one file or one feature per task)
- Include exact dependencies to install
- Note any security considerations
- Aim for under 50 files total for the foundation

Format as a clean markdown checklist that Claude Code can follow step by step.
Write the plan now.`;

  return prompt;
}

let manualMode = false;
let lastPlanPrompt = '';

async function sendToChatGPT(message) {
  document.getElementById('plan-status').textContent = 'ChatGPT is thinking...';

  const result = await orchestrator.askChatGPT(message);

  if (result.success && result.response && result.response !== 'No response captured') {
    currentPlan = result.response;
    addPlanMessage('ai', result.response);
    document.getElementById('plan-status').textContent = 'Plan ready. Review and iterate, or accept to build.';
    if (planProjectPath) orchestrator.logUsage({ projectDir: planProjectPath, tool: 'chatgpt' });
  } else if (result.success && result.response === 'No response captured') {
    // Proxima connected but couldn't capture — switch to manual mode
    enterManualMode(message);
  } else {
    addPlanMessage('system', `Error: ${result.message}`);
    document.getElementById('plan-status').textContent = 'Failed to reach ChatGPT. Is Proxima running?';
  }
}

function enterManualMode(prompt) {
  manualMode = true;
  lastPlanPrompt = prompt;
  navigator.clipboard.writeText(prompt).catch(() => {});
  addPlanMessage('system', 'Proxima connected but ChatGPT response capture failed. Switching to manual mode.');
  addPlanMessage('system', '1. The plan prompt has been COPIED TO YOUR CLIPBOARD.\n2. Paste it into ChatGPT.\n3. Copy ChatGPT\'s response.\n4. Click PASTE RESPONSE below (or paste in the input bar).');
  document.getElementById('plan-status').textContent = 'Manual mode — paste ChatGPT\'s response below.';
  document.getElementById('plan-input').placeholder = 'Paste ChatGPT\'s plan here, then press Enter...';
  document.getElementById('btn-copy-prompt').style.display = '';
}

function addPlanMessage(type, text) {
  const chat = document.getElementById('plan-chat');
  const msg = document.createElement('div');
  msg.className = `plan-msg from-${type}`;

  let label = '';
  if (type === 'ai') label = '<span class="msg-label">CHATGPT</span>';
  if (type === 'user') label = '<span class="msg-label">YOU</span>';

  msg.innerHTML = `${label}${escapeHtml(text)}`;
  chat.appendChild(msg);
  chat.scrollTop = chat.scrollHeight;

  planMessages.push({ role: type, content: text });
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Plan input bar
document.getElementById('plan-input').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const input = e.target.value.trim();
  e.target.value = '';
  if (!input) return;

  if (input.toLowerCase() === 'accept') {
    acceptPlan();
    return;
  }

  // Manual mode: user is pasting ChatGPT's response directly
  if (manualMode && !currentPlan) {
    currentPlan = input;
    addPlanMessage('ai', input);
    manualMode = false;
    document.getElementById('plan-status').textContent = 'Plan ready. Review and iterate, or accept to build.';
    document.getElementById('plan-input').placeholder = 'Give feedback, ask changes, or type \'accept\' to finalize...';
    return;
  }

  addPlanMessage('user', input);

  // If in manual mode for iteration, copy feedback prompt to clipboard
  if (manualMode) {
    const feedbackPrompt = `Update the plan based on this feedback:\n\n${input}\n\nReturn the full updated plan.`;
    navigator.clipboard.writeText(feedbackPrompt).catch(() => {});
    addPlanMessage('system', 'Feedback prompt copied to clipboard. Paste into ChatGPT, then paste the updated plan back here.');
    document.getElementById('plan-input').placeholder = 'Paste updated plan here...';
    currentPlan = '';
    return;
  }

  // Build conversation context for ChatGPT
  const contextMsg = `The user is iterating on the project plan. Here is the conversation so far:

Previous plan:
${currentPlan}

User feedback: ${input}

Update the plan based on this feedback. Return the full updated plan.`;

  await sendToChatGPT(contextMsg);
});

// Copy prompt button (manual mode)
document.getElementById('btn-copy-prompt').onclick = () => {
  if (lastPlanPrompt) {
    navigator.clipboard.writeText(lastPlanPrompt).then(() => {
      const btn = document.getElementById('btn-copy-prompt');
      btn.querySelector('span').textContent = 'COPIED!';
      setTimeout(() => { btn.querySelector('span').textContent = 'COPY PROMPT'; }, 2000);
    });
  }
};

// Accept plan button
document.getElementById('btn-accept-plan').onclick = () => acceptPlan();

async function acceptPlan() {
  if (!currentPlan) {
    addPlanMessage('system', 'No plan to accept yet. Wait for ChatGPT to generate one.');
    return;
  }

  document.getElementById('plan-status').textContent = 'Saving plan...';
  addPlanMessage('system', 'Plan accepted! Saving to .ai-hub/plan.md...');

  // Save plan
  await orchestrator.savePlan(planProjectPath, `# ${planProjectName} — Execution Plan\n\nGenerated by ChatGPT via Proxima\n\n${currentPlan}`);

  // Enter research phase
  startResearchPhase();
}

// === RESEARCH PHASE (after plan acceptance) ===
let planDescription = '';
let planStack = '';
let researchTopics = [];

async function startResearchPhase() {
  // Hide plan chat UI, show research phase
  document.getElementById('plan-chat').style.display = 'none';
  document.querySelector('.plan-input-bar').style.display = 'none';
  document.getElementById('plan-actions-bar').style.display = 'none';
  document.getElementById('research-phase').style.display = '';
  document.getElementById('plan-status').textContent = 'Generating research plan from your project plan...';
  document.getElementById('research-phase-status').textContent = 'Asking ChatGPT to analyze your plan...';

  // Get the description and stack from the create form
  planDescription = expandedDescription || document.getElementById('inp-desc').value.trim();
  planStack = document.querySelector('.stack-btn.selected')?.dataset.stack || 'Not specified';

  const result = await orchestrator.generateResearchPlan({
    planText: currentPlan,
    description: planDescription,
    stack: planStack
  });

  if (!result.success) {
    document.getElementById('research-phase-status').textContent = `Failed: ${result.message}`;
    document.getElementById('research-phase-status').style.color = 'var(--red)';
    // Still allow skipping to build
    return;
  }

  researchTopics = result.topics;
  renderResearchTopics(researchTopics);
  document.getElementById('research-phase-status').textContent = `${researchTopics.length} research topics identified. Select and research, or skip to build.`;
  document.getElementById('plan-status').textContent = 'Research phase — select topics to research';
}

function renderResearchTopics(topics) {
  const list = document.getElementById('research-topics-list');
  list.innerHTML = '';

  topics.forEach((topic, i) => {
    const item = document.createElement('div');
    item.className = 'research-topic-item';
    const priorityClass = `priority-${topic.priority || 'medium'}`;
    item.innerHTML = `
      <label class="research-topic-label">
        <input type="checkbox" class="research-topic-check" data-index="${i}" checked>
        <span class="research-topic-priority ${priorityClass}">${(topic.priority || 'medium').toUpperCase()}</span>
        <span class="research-topic-title">${escapeHtml(topic.title)}</span>
      </label>
      <div class="research-topic-desc">${escapeHtml(topic.description)}</div>
      <div class="research-topic-query">${escapeHtml(topic.searchQuery)}</div>
    `;
    list.appendChild(item);
  });
}

// Select all button
document.getElementById('btn-research-select-all').onclick = () => {
  const checks = document.querySelectorAll('.research-topic-check');
  const allChecked = Array.from(checks).every(c => c.checked);
  checks.forEach(c => c.checked = !allChecked);
  document.getElementById('btn-research-select-all').querySelector('span').textContent = allChecked ? 'SELECT ALL' : 'DESELECT ALL';
};

// Execute research button
document.getElementById('btn-research-execute').onclick = () => executeSelectedResearch();

async function executeSelectedResearch() {
  const checks = document.querySelectorAll('.research-topic-check:checked');
  if (checks.length === 0) {
    document.getElementById('research-phase-status').textContent = 'Select at least one topic to research.';
    document.getElementById('research-phase-status').style.color = 'var(--red)';
    return;
  }

  const selectedTopics = Array.from(checks).map(c => researchTopics[parseInt(c.dataset.index)]);

  // Disable buttons during execution
  document.getElementById('btn-research-execute').disabled = true;
  document.getElementById('btn-research-skip').disabled = true;
  document.getElementById('btn-research-select-all').disabled = true;

  // Show progress
  const progressDiv = document.getElementById('research-progress');
  const progressFill = document.getElementById('research-progress-fill');
  const progressText = document.getElementById('research-progress-text');
  progressDiv.style.display = '';
  progressFill.style.width = '0%';
  progressText.textContent = `0 / ${selectedTopics.length}`;

  document.getElementById('research-phase-status').textContent = 'Researching via Perplexity...';
  document.getElementById('research-phase-status').style.color = '';
  document.getElementById('plan-status').textContent = `Researching 0/${selectedTopics.length}...`;

  const result = await orchestrator.executeResearchBatch({
    topics: selectedTopics,
    projectPath: planProjectPath,
    description: planDescription,
    stack: planStack
  });

  if (result.success) {
    const succeeded = result.results.filter(r => r.success).length;
    const failed = result.results.filter(r => !r.success).length;

    progressFill.style.width = '100%';
    progressText.textContent = `${selectedTopics.length} / ${selectedTopics.length}`;

    let statusMsg = `Research complete! ${succeeded} saved to research/`;
    if (failed > 0) statusMsg += ` (${failed} failed)`;
    document.getElementById('research-phase-status').textContent = statusMsg;
    document.getElementById('research-phase-status').style.color = 'var(--green)';
    document.getElementById('plan-status').textContent = 'Research complete. Launching build phase...';

    // Mark completed topics visually
    result.results.forEach((r, i) => {
      const items = document.querySelectorAll('.research-topic-item');
      const checkedIndexes = Array.from(checks).map(c => parseInt(c.dataset.index));
      if (items[checkedIndexes[i]]) {
        items[checkedIndexes[i]].classList.add(r.success ? 'topic-done' : 'topic-failed');
      }
    });
  }

  // Wait a moment then launch build
  setTimeout(() => launchBuildPhase(), 2000);
}

// Skip research button
document.getElementById('btn-research-skip').onclick = () => {
  document.getElementById('plan-status').textContent = 'Skipping research. Launching build phase...';
  launchBuildPhase();
};

async function launchBuildPhase() {
  const chkCursor = document.getElementById('chk-cursor');
  const chkClaude = document.getElementById('chk-claude');

  // Try to init phases from the plan
  try {
    await orchestrator.initPhases(planProjectPath);
  } catch { /* no phases found, that's fine */ }

  if (chkCursor && chkCursor.checked) {
    await orchestrator.launchTool('cursor', planProjectPath);
  }
  if (chkClaude && chkClaude.checked) {
    const buildPrompt = `Read .ai-hub/plan.md and CLAUDE.md. Check the research/ folder for any research data that was gathered for this project — use it to inform your implementation. Follow the execution plan step by step. Start with Phase 1 (Foundation). After EACH task, update .ai-hub/tasks.md with progress. When done with a phase, log a summary to .ai-hub/log.md before continuing.`;
    await orchestrator.runClaudeCommand(planProjectPath, buildPrompt);
    orchestrator.logUsage({ projectDir: planProjectPath, tool: 'claude' });
  }

  setTimeout(() => {
    document.getElementById('plan-status').textContent = 'Build phase launched! Check your tools.';
  }, 1000);

  // Navigate to dashboard after a delay
  setTimeout(async () => {
    // Reset research phase UI
    document.getElementById('research-phase').style.display = 'none';
    document.getElementById('plan-chat').style.display = '';
    document.querySelector('.plan-input-bar').style.display = '';
    document.getElementById('plan-actions-bar').style.display = '';
    document.getElementById('btn-research-execute').disabled = false;
    document.getElementById('btn-research-skip').disabled = false;
    document.getElementById('btn-research-select-all').disabled = false;
    document.getElementById('research-progress').style.display = 'none';

    await loadProjects();
    expandedDescription = '';

    // Set active project and show dashboard
    await setActiveProject({ name: planProjectName, path: planProjectPath });
    showDashboard();
  }, 3000);
}

// Plan back button
document.getElementById('btn-plan-back').onclick = () => {
  showScreen('screen-new');
};

// Dashboard back button
document.getElementById('btn-dash-back').onclick = () => {
  hideDashboard();
  showScreen('screen-home');
};

// Next Phase button
document.getElementById('btn-phase-next').onclick = async () => {
  if (!activeProject) return;
  const phaseResult = await orchestrator.readPhases(activeProject.path);
  if (!phaseResult.success || !phaseResult.phases.length) return;
  const phases = phaseResult.phases;
  const activeIdx = phases.findIndex(p => p.status === 'in_progress');
  if (activeIdx < 0) return;
  const currentPhase = phases[activeIdx];

  // Complete current phase
  await orchestrator.updatePhase({ projectDir: activeProject.path, phaseNumber: currentPhase.number, status: 'completed' });

  // Generate handoff if there's a next phase
  if (activeIdx < phases.length - 1) {
    const nextPhase = phases[activeIdx + 1];
    const fromTool = activeIdx % 2 === 0 ? 'Claude Code' : 'Cursor';
    const toTool = activeIdx % 2 === 0 ? 'Cursor' : 'Claude Code';
    await orchestrator.generateHandoff({ projectDir: activeProject.path, fromTool, toTool, phaseCompleted: currentPhase.number });
    // Start next phase
    await orchestrator.updatePhase({ projectDir: activeProject.path, phaseNumber: nextPhase.number, status: 'in_progress' });
    showToast(`Handoff: ${fromTool} → ${toTool}`, 'success');

    // Dispatch work to the target tool
    await dispatchPhase(activeProject.path, nextPhase.number, toTool, fromTool);
  } else {
    showToast('All phases complete!', 'success');
  }
  refreshDashboard();
};

// Auto mode toggle
document.getElementById('btn-auto-mode').onclick = () => {
  autoModeEnabled = !autoModeEnabled;
  lastAutoDispatchedPhase = -1;
  const btn = document.getElementById('btn-auto-mode');
  btn.classList.toggle('auto-active', autoModeEnabled);
  btn.textContent = autoModeEnabled ? 'AUTO ON' : 'AUTO';
  showToast(autoModeEnabled ? 'Auto mode ON — phases advance automatically' : 'Auto mode OFF', autoModeEnabled ? 'success' : '');
};

// Save as Template button
document.getElementById('btn-save-template').onclick = async () => {
  if (!activeProject) return;
  const name = activeProject.name;
  const result = await orchestrator.saveTemplate({ projectDir: activeProject.path, templateName: name });
  if (result.success) {
    showToast(`Template "${name}" saved!`, 'success');
  } else {
    showToast(`Failed: ${result.error}`, 'error');
  }
};

// === TEST DATA SEEDING ===

async function seedTestData(feature) {
  if (!activeProject) { showToast('Set active project first'); return; }
  const hubDir = activeProject.path + '\\.ai-hub';

  const mockUsage = { chatgpt: 12, claude: 5, perplexity: 3, history: [
    { tool: 'chatgpt', timestamp: '2026-03-10T10:00:00Z' },
    { tool: 'claude', timestamp: '2026-03-10T10:05:00Z' },
    { tool: 'chatgpt', timestamp: '2026-03-10T10:10:00Z' }
  ]};

  const mockPhases = [
    { number: 1, name: 'Foundation & Setup', status: 'completed', startedAt: '2026-03-10T09:00:00Z', completedAt: '2026-03-10T09:30:00Z' },
    { number: 2, name: 'Backend API', status: 'in_progress', startedAt: '2026-03-10T09:30:00Z', completedAt: null },
    { number: 3, name: 'Frontend UI', status: 'pending', startedAt: null, completedAt: null },
    { number: 4, name: 'Testing & Deploy', status: 'pending', startedAt: null, completedAt: null }
  ];

  const mockPlan = `# Project Plan

## Phase 1: Foundation & Setup
- Initialize project structure
- Set up database
- Configure environment

## Phase 2: Backend API
- Create REST endpoints
- Add authentication
- Connect to database

## Phase 3: Frontend UI
- Build components
- Add routing
- Style with CSS

## Phase 4: Testing & Deploy
- Write unit tests
- Integration tests
- Deploy to production
`;

  const mockTasks = `# Tasks

## In Progress
- [ ] Build REST API endpoints [Claude Code]
- [ ] Set up authentication middleware [Claude Code]

## Ready
- [ ] Create React components [Cursor]
- [ ] Add form validation [Cursor]
- [ ] Write API documentation [ChatGPT]

## Completed
- [x] [Claude Code] Initialize project structure
- [x] [Claude Code] Set up database schema
- [x] [Cursor] Configure environment variables
`;

  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const mockLog = `# Activity Log

## ${dateStr}
- 09:00 [Orchestrator] Project created
- 09:05 [Claude Code] Started Phase 1: Foundation & Setup
- 09:15 [Claude Code] Database schema created
- 09:25 [Claude Code] Project structure initialized
- 09:30 [Orchestrator] Phase 1 complete
- 09:30 [Orchestrator] HANDOFF: Claude Code → Cursor (Phase 1 complete)
- 09:35 [Claude Code] Started Phase 2: Backend API
- 10:00 [ChatGPT] Research: best practices for REST API design
`;

  try {
    switch (feature) {
      case 'cost':
        await orchestrator.writeTestFile({ filePath: hubDir + '\\usage.json', content: JSON.stringify(mockUsage, null, 2) });
        showToast('Test usage data seeded', 'success');
        break;
      case 'phases':
        await orchestrator.writeTestFile({ filePath: hubDir + '\\phases.json', content: JSON.stringify(mockPhases, null, 2) });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\plan.md', content: mockPlan });
        showToast('Test phase data seeded', 'success');
        break;
      case 'handoff':
        await orchestrator.writeTestFile({ filePath: hubDir + '\\log.md', content: mockLog });
        showToast('Test handoff log seeded', 'success');
        break;
      case 'tasks':
        await orchestrator.writeTestFile({ filePath: hubDir + '\\tasks.md', content: mockTasks });
        showToast('Test task data seeded', 'success');
        break;
      case 'all':
        await orchestrator.writeTestFile({ filePath: hubDir + '\\usage.json', content: JSON.stringify(mockUsage, null, 2) });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\phases.json', content: JSON.stringify(mockPhases, null, 2) });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\plan.md', content: mockPlan });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\tasks.md', content: mockTasks });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\log.md', content: mockLog });
        showToast('All test data seeded!', 'success');
        break;
      case 'next-phase': {
        const allDoneTasks = `# Tasks\n\n## Completed\n- [x] [Claude Code] Build REST API endpoints\n- [x] [Claude Code] Set up authentication middleware\n- [x] [Cursor] Create React components\n- [x] [Cursor] Add form validation\n- [x] [ChatGPT] Write API documentation\n- [x] [Claude Code] Initialize project structure\n- [x] [Claude Code] Set up database schema\n- [x] [Cursor] Configure environment variables\n`;
        await orchestrator.writeTestFile({ filePath: hubDir + '\\tasks.md', content: allDoneTasks });
        showToast('All tasks set to completed — NEXT PHASE button should appear', 'success');
        break;
      }
      case 'dispatch': {
        const dispatchPhases = [
          { number: 1, name: 'Foundation & Setup', status: 'completed', startedAt: '2026-03-10T09:00:00Z', completedAt: '2026-03-10T09:30:00Z' },
          { number: 2, name: 'Backend API', status: 'in_progress', startedAt: '2026-03-10T09:30:00Z', completedAt: null },
          { number: 3, name: 'Frontend UI', status: 'pending', startedAt: null, completedAt: null },
          { number: 4, name: 'Testing & Deploy', status: 'pending', startedAt: null, completedAt: null }
        ];
        const dispatchTasks = `# Tasks\n\n## Completed\n- [x] [Claude Code] Build REST API endpoints\n- [x] [Claude Code] Set up authentication middleware\n- [x] [Claude Code] Add database models\n`;
        const dispatchPlan = `# Project Plan\n\n## Phase 1: Foundation & Setup\n- Initialize project structure\n- Set up database\n\n## Phase 2: Backend API\n- Create REST endpoints\n- Add authentication\n\n## Phase 3: Frontend UI\n- Build React components\n- Add routing and navigation\n- Style with Tailwind CSS\n\n## Phase 4: Testing & Deploy\n- Write unit tests\n- Deploy to production\n`;
        await orchestrator.writeTestFile({ filePath: hubDir + '\\phases.json', content: JSON.stringify(dispatchPhases, null, 2) });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\tasks.md', content: dispatchTasks });
        await orchestrator.writeTestFile({ filePath: hubDir + '\\plan.md', content: dispatchPlan });
        showToast('Dispatch test ready — NEXT PHASE should appear. Click it to dispatch.', 'success');
        break;
      }
      case 'reset':
        await orchestrator.deleteTestFile(hubDir + '\\usage.json');
        await orchestrator.deleteTestFile(hubDir + '\\phases.json');
        await orchestrator.deleteTestFile(hubDir + '\\tasks.md');
        await orchestrator.deleteTestFile(hubDir + '\\log.md');
        showToast('Test data cleared', 'success');
        break;
    }
    refreshDashboard();
  } catch (err) {
    showToast('Seed error: ' + err.message, 'error');
  }
}

// Dashboard command bar
document.getElementById('dash-cmd-input').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const raw = e.target.value.trim();
  const input = raw.toLowerCase();
  e.target.value = '';
  if (!input) return;

  if (input === 'home' || input === 'back') {
    hideDashboard();
    showScreen('screen-home');
  } else if (input === 'refresh' || input === 'status') {
    refreshDashboard();
  } else if (input === 'start') {
    // Dispatch current active phase to its target tool
    if (!activeProject) { showToast('No active project'); return; }
    const pr = await orchestrator.readPhases(activeProject.path);
    if (!pr.success || !pr.phases.length) { showToast('No phases found', 'error'); return; }
    const activeIdx = pr.phases.findIndex(p => p.status === 'in_progress');
    if (activeIdx < 0) { showToast('No active phase', 'error'); return; }
    const phase = pr.phases[activeIdx];
    const targetTool = activeIdx % 2 === 0 ? 'Cursor' : 'Claude Code';
    const fromTool = activeIdx % 2 === 0 ? 'Claude Code' : 'Cursor';
    showToast(`Dispatching Phase ${phase.number} to ${targetTool}...`);
    await dispatchPhase(activeProject.path, phase.number, targetTool, fromTool);
  } else if (input === 'test-cost') {
    await seedTestData('cost');
  } else if (input === 'test-phases') {
    await seedTestData('phases');
  } else if (input === 'test-handoff') {
    await seedTestData('handoff');
  } else if (input === 'test-tasks') {
    await seedTestData('tasks');
  } else if (input === 'test-all') {
    await seedTestData('all');
  } else if (input === 'test-next-phase') {
    await seedTestData('next-phase');
  } else if (input === 'test-dispatch') {
    await seedTestData('dispatch');
  } else if (input === 'test-reset') {
    await seedTestData('reset');
  } else {
    // Forward to main command bar
    document.getElementById('cmd-input').value = raw;
    document.getElementById('cmd-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  }
});

// === PROJECTS LIST ===
async function loadProjects() {
  const projects = await orchestrator.getProjects();
  const list = document.getElementById('projects-list');
  list.innerHTML = '';

  if (projects.length === 0) {
    list.innerHTML = '<div style="color: var(--gold-dim); padding: 12px; font-size: 11px;">No projects yet. Create your first one!</div>';
    return;
  }

  projects.forEach(p => {
    const isActive = activeProject && activeProject.path === p.path;
    const row = document.createElement('div');
    row.className = 'project-row' + (isActive ? ' project-active' : '');
    row.innerHTML = `
      <div class="project-info">
        <span class="project-name">${p.name}</span>
        <span class="project-path">${p.path} &middot; ${p.stack}</span>
      </div>
      <div class="project-actions">
        <button class="action-btn action-select ${isActive ? 'is-active' : ''}" data-path="${p.path}" data-name="${p.name}" data-stack="${p.stack}" title="Set as active project">&#9679;</button>
        <button class="action-btn" data-action="cursor" data-path="${p.path}">CURSOR</button>
        <button class="action-btn" data-action="claude" data-path="${p.path}">CLAUDE</button>
        <button class="action-btn" data-action="chatgpt" data-path="${p.path}">GPT</button>
        <button class="action-btn" data-action="folder" data-path="${p.path}">FOLDER</button>
      </div>
    `;
    list.appendChild(row);
  });

  // Select/active button
  list.querySelectorAll('.action-select').forEach(btn => {
    btn.onclick = async () => {
      const project = { name: btn.dataset.name, path: btn.dataset.path, stack: btn.dataset.stack };
      await setActiveProject(project);
      await loadProjects();
    };
  });

  // Tool action buttons
  list.querySelectorAll('.action-btn:not(.action-select)').forEach(btn => {
    btn.onclick = () => {
      const action = btn.dataset.action;
      const path = btn.dataset.path;
      if (action === 'folder') orchestrator.openFolder(path);
      else orchestrator.launchTool(action, path);
    };
  });
}

// === STATUS ===
async function refreshStatus() {
  const status = await orchestrator.checkStatus();
  for (const [tool, state] of Object.entries(status)) {
    const dot = document.getElementById(`st-${tool}`);
    if (dot) {
      dot.className = 'status-dot ' + state;
    }
  }
}

// === COMMAND BAR ===
document.getElementById('cmd-input').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const raw = e.target.value.trim();
  const input = raw.toLowerCase();
  e.target.value = '';

  if (input === 'new' || input === 'create') {
    showScreen('screen-new');
  } else if (input === 'help') {
    document.getElementById('modal-commands').classList.add('active');
    document.getElementById('cmd-search').focus();
  } else if (input === 'status') {
    refreshStatus();
  } else if (input === 'chatgpt' || input === 'gpt') {
    orchestrator.launchTool('chatgpt');
  } else if (input === 'proxima start' || input === 'proxima') {
    orchestrator.launchTool('proxima');
  } else if (input === 'commands' || input === 'cmds') {
    document.getElementById('modal-commands').classList.add('active');
    document.getElementById('cmd-search').value = 'PROJECT COMMANDS';
    buildCommandsList('PROJECT COMMANDS');
    document.getElementById('cmd-search').focus();
  } else if (input.startsWith('run ')) {
    if (!activeProject) {
      showCommandFeedback('No active project. Click the dot next to a project first.');
      return;
    }
    const parts = raw.substring(4).trim();
    const cmdName = parts.split(/\s+/)[0].toLowerCase();
    const args = parts.substring(cmdName.length).trim();
    const cmd = projectCommands.find(c => c.name === cmdName);
    if (cmd) {
      let prompt = cmd.content;
      if (args) prompt = prompt.replace('$ARGUMENTS', args);
      const target = getCommandTarget(cmd.content);
      routeCommand(target, cmd, prompt);
    } else {
      showCommandFeedback(`Command "${cmdName}" not found. Type "commands" to see available.`);
    }
  } else if (input.startsWith('research ')) {
    if (!activeProject) {
      showCommandFeedback('No active project. Click the dot next to a project first.');
      return;
    }
    const topic = raw.substring(9).trim();
    if (!topic) {
      showCommandFeedback('Usage: research [topic] — e.g., research top 10 sushi restaurants in London');
      return;
    }
    openResearchModal(topic);
  } else if (input === 'sync') {
    if (!activeProject) {
      showCommandFeedback('No active project. Click the dot next to a project first.');
      return;
    }
    openSyncModal();
  } else if (input === 'dashboard' || input === 'dash') {
    if (!activeProject) {
      showCommandFeedback('No active project. Click the dot next to a project first.');
      return;
    }
    showDashboard();
  } else if (input === 'home') {
    hideDashboard();
    showScreen('screen-home');
  } else if (input === 'vault') {
    showScreen('screen-vault');
    loadVaultFolder('01-Projects');
  } else if (input.startsWith('vault search ')) {
    const query = raw.slice(13).trim();
    if (query) { showScreen('screen-vault'); searchVault(query); }
  } else if (input.startsWith('vault capture ')) {
    const text = raw.slice(14).trim();
    if (text) { await vaultQuickCapture(text); showToast('Captured to vault inbox', 'success'); }
  } else if (input === 'vault bundle') {
    if (!activeProject) { showCommandFeedback('No active project.'); return; }
    const result = await orchestrator.vaultCreateBundle(activeProject.name);
    if (result.success) showToast('Context bundle created', 'success');
    else showToast('Bundle failed: ' + (result.error || 'unknown'), 'error');
  } else if (input === 'vault open') {
    orchestrator.vaultOpenInObsidian('');
  } else if (input.startsWith('open ')) {
    const projectName = input.slice(5).trim();
    const projects = await orchestrator.getProjects();
    const match = projects.find(p => p.name.toLowerCase().includes(projectName));
    if (match) {
      orchestrator.launchTool('cursor', match.path);
      orchestrator.launchTool('claude', match.path);
      await setActiveProject(match);
      await loadProjects();
    }
  }
});

// === COMMAND ROUTING ===
async function routeCommand(target, cmd, prompt) {
  const route = ROUTE_MAP[target] || ROUTE_MAP.claude;

  switch (target) {
    case 'chatgpt': {
      showCommandFeedback(`Routing "${cmd.title}" to ChatGPT via Proxima...`);
      const result = await orchestrator.askChatGPT(prompt);
      if (result.success) {
        // Log usage
        if (activeProject) orchestrator.logUsage({ projectDir: activeProject.path, tool: 'chatgpt' });
        // Save ChatGPT response to .ai-hub/scratchpad.md
        const scratchContent = `\n\n## ChatGPT: ${cmd.title}\n_${new Date().toLocaleString()}_\n\n${result.response}`;
        const scratchPath = activeProject.path + '\\.ai-hub\\scratchpad.md';
        await orchestrator.appendToFile(scratchPath, scratchContent);
        showCommandFeedback(`ChatGPT response saved to .ai-hub/scratchpad.md`);
      } else {
        showCommandFeedback(`ChatGPT error: ${result.message}`);
      }
      break;
    }
    case 'cursor': {
      showCommandFeedback(`Opening "${cmd.title}" in Cursor...`);
      orchestrator.launchTool('cursor', activeProject.path);
      break;
    }
    case 'claude':
    default: {
      orchestrator.runClaudeCommand(activeProject.path, prompt);
      if (activeProject) orchestrator.logUsage({ projectDir: activeProject.path, tool: 'claude' });
      showCommandFeedback(`Running "${cmd.title}" in Claude Code...`);
      break;
    }
  }
}

function showCommandFeedback(msg) {
  const bar = document.getElementById('cmd-input');
  bar.placeholder = msg;
  bar.classList.add('feedback');
  setTimeout(() => {
    bar.placeholder = activeProject
      ? `${activeProject.name} > Type a command... (try 'run setup' or 'help')`
      : "Type a command... (try 'help')";
    bar.classList.remove('feedback');
  }, 3000);
}

// === COMMANDS MODAL ===
document.getElementById('btn-modal-close').onclick = () => {
  document.getElementById('modal-commands').classList.remove('active');
};

document.getElementById('modal-commands').onclick = (e) => {
  if (e.target.id === 'modal-commands') {
    document.getElementById('modal-commands').classList.remove('active');
  }
};

function buildCommandsList(filter = '') {
  const container = document.getElementById('commands-list');
  container.innerHTML = '';
  const lowerFilter = filter.toLowerCase();

  // Project-specific commands (shown first if active project exists)
  if (projectCommands.length > 0) {
    const projFiltered = filter
      ? projectCommands.filter(c =>
          c.name.toLowerCase().includes(lowerFilter) ||
          c.title.toLowerCase().includes(lowerFilter) ||
          c.content.toLowerCase().includes(lowerFilter) ||
          'project commands'.includes(lowerFilter))
      : projectCommands;

    if (projFiltered.length > 0 || 'project commands'.includes(lowerFilter)) {
      const div = document.createElement('div');
      div.className = 'cmd-category';
      div.innerHTML = `
        <div class="cmd-cat-title project-cmd-title">PROJECT COMMANDS — ${activeProject?.name || 'Active Project'}</div>
        <div class="cmd-cat-desc">Type "run [name]" in the command bar, or click to launch. Routed to the best AI automatically.</div>
      `;

      const cmds = projFiltered.length > 0 ? projFiltered : projectCommands;
      cmds.forEach(cmd => {
        const entry = document.createElement('div');
        entry.className = 'cmd-entry project-cmd-entry';
        const hasArgs = cmd.content.includes('$ARGUMENTS');
        const target = getCommandTarget(cmd.content);
        const route = ROUTE_MAP[target] || ROUTE_MAP.claude;
        entry.innerHTML = `
          <div class="cmd-entry-left">
            <span class="cmd-name">run ${cmd.name}${hasArgs ? ' [args]' : ''}</span>
            <span class="cmd-title">${cmd.title} <span style="color: ${route.color}; font-size: 9px; letter-spacing: 1px;">[${route.label}]</span></span>
          </div>
          <span class="cmd-run">CLICK TO RUN</span>
        `;
        entry.onclick = () => {
          if (!activeProject) return;
          if (hasArgs) {
            document.getElementById('cmd-input').value = `run ${cmd.name} `;
            document.getElementById('cmd-input').focus();
            document.getElementById('modal-commands').classList.remove('active');
          } else {
            const prompt = cmd.content;
            routeCommand(target, cmd, prompt);
            const runEl = entry.querySelector('.cmd-run');
            runEl.textContent = 'LAUNCHED!';
            runEl.classList.add('launched');
            setTimeout(() => {
              runEl.textContent = 'CLICK TO RUN';
              runEl.classList.remove('launched');
            }, 2000);
          }
        };
        div.appendChild(entry);
      });

      container.appendChild(div);
    }
  }

  // Standard commands
  COMMANDS.forEach(cat => {
    const filtered = filter
      ? cat.commands.filter(c => c.toLowerCase().includes(lowerFilter))
      : cat.commands;

    if (filtered.length === 0 && !cat.category.toLowerCase().includes(lowerFilter)) return;

    const div = document.createElement('div');
    div.className = 'cmd-category';
    div.innerHTML = `
      <div class="cmd-cat-title">${cat.category}</div>
      <div class="cmd-cat-desc">${cat.desc}</div>
    `;

    const cmds = filtered.length > 0 ? filtered : cat.commands;
    cmds.forEach(cmd => {
      const entry = document.createElement('div');
      entry.className = 'cmd-entry';
      entry.innerHTML = `
        <span class="cmd-text">${cmd}</span>
        <span class="cmd-copy">CLICK TO COPY</span>
      `;
      entry.onclick = () => {
        navigator.clipboard.writeText(cmd);
        const copyEl = entry.querySelector('.cmd-copy');
        copyEl.textContent = 'COPIED!';
        copyEl.classList.add('copied');
        setTimeout(() => {
          copyEl.textContent = 'CLICK TO COPY';
          copyEl.classList.remove('copied');
        }, 1500);
      };
      div.appendChild(entry);
    });

    container.appendChild(div);
  });

  // "When to use" table
  if (!filter || 'when to use which ai'.includes(lowerFilter) ||
      WHEN_TO_USE.some(r => r.some(c => c.toLowerCase().includes(lowerFilter)))) {
    const tableDiv = document.createElement('div');
    tableDiv.className = 'cmd-category';
    tableDiv.innerHTML = `
      <div class="cmd-cat-title">WHEN TO USE WHICH AI</div>
      <table class="cmd-table">
        <thead><tr><th>TASK</th><th>BEST AI</th><th>WHY</th></tr></thead>
        <tbody>
          ${WHEN_TO_USE.map(r => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}
        </tbody>
      </table>
    `;
    container.appendChild(tableDiv);
  }
}

document.getElementById('cmd-search').addEventListener('input', (e) => {
  buildCommandsList(e.target.value);
});

// Escape to close modals
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.getElementById('modal-commands').classList.remove('active');
    document.getElementById('modal-expand').classList.remove('active');
    document.getElementById('modal-research').classList.remove('active');
    document.getElementById('modal-sync').classList.remove('active');
  }
});

// === INIT ===
async function init() {
  await loadProjects();
  refreshStatus();
  buildCommandsList();

  // Auto-select the most recent project as active
  const projects = await orchestrator.getProjects();
  if (projects.length > 0) {
    await setActiveProject(projects[0]);
    await loadProjects();
  }
}

init();

// Refresh status every 30s
setInterval(refreshStatus, 30000);

// === RESEARCH DATA MODAL ===
let researchMode = 'quick';

function openResearchModal(prefillTopic = '') {
  const modal = document.getElementById('modal-research');
  document.getElementById('research-topic').value = prefillTopic;
  document.getElementById('research-schema').value = '';
  document.getElementById('research-result').textContent = '';
  document.getElementById('research-status').textContent = '';

  // Reset mode to quick
  document.querySelectorAll('.research-mode-btn').forEach(b => b.classList.remove('selected'));
  document.querySelector('.research-mode-btn[data-mode="quick"]').classList.add('selected');
  researchMode = 'quick';

  modal.classList.add('active');
  if (!prefillTopic) document.getElementById('research-topic').focus();
}

// Mode toggle
document.querySelectorAll('.research-mode-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.research-mode-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    researchMode = btn.dataset.mode;
  };
});

// Fetch data button
document.getElementById('btn-research-go').onclick = () => executeResearch();

async function executeResearch() {
  const topic = document.getElementById('research-topic').value.trim();
  const schema = document.getElementById('research-schema').value.trim();
  const statusEl = document.getElementById('research-status');
  const resultEl = document.getElementById('research-result');

  if (!topic) {
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = 'Enter a research topic.';
    return;
  }

  // Need an active project to save to
  const projectPath = activeProject?.path || planProjectPath;
  if (!projectPath) {
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = 'No active project. Create or select one first.';
    return;
  }

  const modeLabel = researchMode === 'deep' ? 'Perplexity (web search)' : 'ChatGPT (training data)';
  statusEl.style.color = 'var(--gold-dim)';
  statusEl.textContent = `Researching via ${modeLabel}...`;
  resultEl.textContent = '';

  const result = await orchestrator.researchData({
    projectPath,
    topic,
    schema: schema || null,
    mode: researchMode
  });

  if (result.success) {
    statusEl.style.color = 'var(--green)';
    statusEl.textContent = `Saved to data/${result.filename}`;
    const preview = JSON.stringify(result.data, null, 2);
    resultEl.textContent = preview.length > 800 ? preview.substring(0, 800) + '\n...' : preview;
  } else {
    statusEl.style.color = 'var(--red)';
    statusEl.textContent = result.message;
  }
}

// Close research modal
document.getElementById('btn-research-close').onclick = () => {
  document.getElementById('modal-research').classList.remove('active');
};
document.getElementById('modal-research').onclick = (e) => {
  if (e.target.id === 'modal-research') {
    document.getElementById('modal-research').classList.remove('active');
  }
};

// Plan phase research button
document.getElementById('btn-plan-research').onclick = () => {
  if (!activeProject && planProjectPath) {
    activeProject = { name: planProjectName, path: planProjectPath };
  }
  openResearchModal();
};

// === SYNC STATUS MODAL ===
async function openSyncModal() {
  const modal = document.getElementById('modal-sync');
  const tasksEl = document.getElementById('sync-tasks');
  const logEl = document.getElementById('sync-log');

  tasksEl.textContent = 'Loading...';
  logEl.textContent = 'Loading...';
  modal.classList.add('active');

  const status = await orchestrator.readTaskStatus(activeProject.path);
  tasksEl.textContent = status.tasks || 'No tasks file found (.ai-hub/tasks.md)';
  logEl.textContent = status.log || 'No log file found (.ai-hub/log.md)';
}

document.getElementById('btn-sync-close').onclick = () => {
  document.getElementById('modal-sync').classList.remove('active');
};
document.getElementById('modal-sync').onclick = (e) => {
  if (e.target.id === 'modal-sync') {
    document.getElementById('modal-sync').classList.remove('active');
  }
};

// ═══════════════════════════════════════════════════════════
// VAULT MODE SELECTOR
// ═══════════════════════════════════════════════════════════

function getVaultMode() {
  if (!activeProject) return 'auto';
  return localStorage.getItem(`vault-mode-${activeProject.name}`) || 'auto';
}

function setVaultMode(mode) {
  if (!activeProject) return;
  localStorage.setItem(`vault-mode-${activeProject.name}`, mode);
}

// Sync dropdown with stored preference on dashboard open
const vaultModeSelect = document.getElementById('dash-vault-mode');
if (vaultModeSelect) {
  vaultModeSelect.addEventListener('change', (e) => {
    setVaultMode(e.target.value);
    showToast(`Vault mode: ${e.target.value.toUpperCase()}`, '');
  });
}

// Restore vault mode when dashboard opens (hook into showDashboard)
const _origShowDashboard = typeof showDashboard === 'function' ? showDashboard : null;

// ═══════════════════════════════════════════════════════════
// VAULT BROWSER
// ═══════════════════════════════════════════════════════════

let currentVaultFolder = '01-Projects';
let vaultNotes = [];

// Navigation
document.getElementById('btn-vault-back').onclick = () => showScreen('screen-home');
document.getElementById('btn-vault-open-obsidian').onclick = () => orchestrator.vaultOpenInObsidian('');

document.querySelectorAll('.vault-nav-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.vault-nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentVaultFolder = btn.dataset.folder;
    loadVaultFolder(currentVaultFolder);
  };
});

// Search
document.getElementById('vault-search-input').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const query = e.target.value.trim();
  if (query) await searchVault(query);
});

async function loadVaultFolder(folder) {
  const listEl = document.getElementById('vault-note-list');
  const previewEl = document.getElementById('vault-preview');
  listEl.innerHTML = '<div class="vault-empty">Loading...</div>';
  previewEl.innerHTML = '<div class="vault-empty">Select a note to preview</div>';

  const result = await orchestrator.vaultListNotes(folder);
  if (!result.success || !result.notes.length) {
    listEl.innerHTML = '<div class="vault-empty">No notes in this folder</div>';
    return;
  }

  vaultNotes = result.notes;
  renderNoteList(vaultNotes);
}

async function searchVault(query) {
  const listEl = document.getElementById('vault-note-list');
  const previewEl = document.getElementById('vault-preview');
  listEl.innerHTML = '<div class="vault-empty">Searching...</div>';
  previewEl.innerHTML = '<div class="vault-empty">Select a note to preview</div>';
  document.getElementById('vault-search-input').value = query;

  // Deactivate folder buttons during search
  document.querySelectorAll('.vault-nav-btn').forEach(b => b.classList.remove('active'));

  const result = await orchestrator.vaultSearch(query);
  if (!result.success || !result.results.length) {
    listEl.innerHTML = '<div class="vault-empty">No results found</div>';
    return;
  }

  vaultNotes = result.results;
  renderNoteList(vaultNotes);
}

function renderNoteList(notes) {
  const listEl = document.getElementById('vault-note-list');
  listEl.innerHTML = '';
  for (const note of notes) {
    const item = document.createElement('div');
    item.className = 'vault-note-item';
    const type = note.type || note.frontmatter?.type || '';
    item.innerHTML = `
      <span class="vault-note-title">${note.title || note.path.split('/').pop().replace('.md', '')}</span>
      ${type ? `<span class="vault-note-type" data-type="${type}">${type}</span>` : ''}
    `;
    item.onclick = () => selectVaultNote(note.path, item);
    listEl.appendChild(item);
  }
}

async function selectVaultNote(notePath, itemEl) {
  // Highlight selected
  document.querySelectorAll('.vault-note-item').forEach(el => el.classList.remove('selected'));
  if (itemEl) itemEl.classList.add('selected');

  const previewEl = document.getElementById('vault-preview');
  previewEl.innerHTML = '<div class="vault-empty">Loading...</div>';

  const result = await orchestrator.vaultReadNote(notePath);
  if (!result.success) {
    previewEl.innerHTML = '<div class="vault-empty">Failed to load note</div>';
    return;
  }

  const { note } = result;
  let html = '';

  // Show frontmatter as header
  if (note.frontmatter && Object.keys(note.frontmatter).length) {
    html += '<div style="color: var(--gold-dim); margin-bottom: 12px; font-size: 10px; border-bottom: 1px solid var(--gold-border); padding-bottom: 8px;">';
    for (const [k, v] of Object.entries(note.frontmatter)) {
      const val = Array.isArray(v) ? v.join(', ') : v;
      html += `<div>${k}: ${val}</div>`;
    }
    html += '</div>';
  }

  // Render content (basic markdown rendering)
  html += escapeHtml(note.content);
  previewEl.innerHTML = html;
}

function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Dashboard VAULT button
document.getElementById('btn-dash-vault').onclick = () => {
  showScreen('screen-vault');
  if (activeProject) {
    const slug = activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    searchVault(slug);
  } else {
    loadVaultFolder('01-Projects');
  }
};

// Vault actions
document.getElementById('btn-vault-bundle').onclick = async () => {
  if (!activeProject) {
    showToast('No active project — select one first', 'error');
    return;
  }
  const result = await orchestrator.vaultCreateBundle(activeProject.name);
  if (result.success) {
    showToast('Context bundle created!', 'success');
    loadVaultFolder('01-Projects');
  } else {
    showToast('Bundle failed: ' + (result.error || 'unknown'), 'error');
  }
};

document.getElementById('btn-vault-capture').onclick = async () => {
  const text = prompt('Quick capture:');
  if (text && text.trim()) {
    await vaultQuickCapture(text.trim());
    showToast('Captured to vault inbox', 'success');
  }
};

document.getElementById('btn-vault-new-note').onclick = () => {
  showToast('Create notes in Obsidian — opening vault...', '');
  orchestrator.vaultOpenInObsidian('');
};

// ═══════════════════════════════════════════════════════════
// VAULT HEALTH WIDGET (Home Screen)
// ═══════════════════════════════════════════════════════════

document.getElementById('btn-open-vault-browser').onclick = () => showScreen('screen-vault');

async function loadVaultHealth() {
  const panel = document.getElementById('vault-health-panel');
  if (!panel) return;
  try {
    const res = await fetch('http://localhost:3211/api/vault/health');
    const data = await res.json();
    if (!data.success) {
      panel.innerHTML = '<div class="vault-health-loading">Vault not available</div>';
      return;
    }
    let html = '<div class="vault-health-stats">';
    html += `<div class="vault-health-stat"><span class="stat-num">${data.total}</span><span class="stat-label">Notes</span></div>`;
    html += `<div class="vault-health-stat"><span class="stat-num">${data.indexStats?.buildMs || 0}ms</span><span class="stat-label">Index</span></div>`;
    if (data.access) {
      html += `<div class="vault-health-stat"><span class="stat-num">${data.access.totalReads || 0}</span><span class="stat-label">Reads</span></div>`;
      html += `<div class="vault-health-stat"><span class="stat-num">${data.access.neverRead?.length || 0}</span><span class="stat-label">Unread</span></div>`;
    }
    html += '</div>';

    // Type badges
    if (data.byType && Object.keys(data.byType).length) {
      html += '<div class="vault-health-types">';
      for (const [type, count] of Object.entries(data.byType)) {
        html += `<span class="vault-type-badge" data-type="${type}">${type}: ${count}</span>`;
      }
      html += '</div>';
    }

    // Warnings
    if (data.warnings && data.warnings.length) {
      html += '<div class="vault-health-warnings">';
      for (const w of data.warnings) {
        html += `<div class="vault-warning" data-level="${w.level}">${w.message}</div>`;
      }
      html += '</div>';
    }

    // Top accessed notes
    if (data.access?.topNotes?.length) {
      html += '<div class="vault-health-access">Most used: ';
      const top3 = data.access.topNotes.slice(0, 3);
      for (const n of top3) {
        const name = n.path.split('/').pop().replace('.md', '');
        html += `<span class="top-note">${name} (${n.reads})</span>`;
      }
      html += '</div>';
    }

    panel.innerHTML = html;
  } catch {
    panel.innerHTML = '<div class="vault-health-loading">Vault offline — start Orchestrator API</div>';
  }
}

// Load vault health on home screen show
loadVaultHealth();

async function vaultQuickCapture(text) {
  try {
    const response = await fetch('http://localhost:3211/api/vault/capture', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: text })
    });
    return await response.json();
  } catch {
    // Fallback: write directly via IPC
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
    return orchestrator.vaultWriteNote('00-Inbox/capture.md',
      { title: 'Quick Captures', type: 'inbox', tags: ['inbox'] },
      `- ${text} (${timestamp})`);
  }
}
