const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { createProject } = require('./lib/project');
const { launchTool } = require('./lib/launcher');
const { checkAllStatus } = require('./lib/status');
const { startApiServer } = require('./lib/api-server');
const vault = require('./lib/vault');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 680,
    frame: false,
    resizable: false,
    backgroundColor: '#0a0e1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    icon: path.join(__dirname, 'icon.ico')
  });

  mainWindow.loadFile('renderer/index.html');
}

app.whenReady().then(() => {
  createWindow();
  // Start REST API server for external integrations (JARVIS, scripts, etc.)
  try { startApiServer(3211); } catch (err) {
    console.error('[Orchestrator] API server failed to start:', err.message);
  }
});
app.on('window-all-closed', () => app.quit());

// Window controls
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-close', () => mainWindow?.close());

// Folder picker
ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    defaultPath: 'C:\\Users\\oliver\\Desktop'
  });
  return result.canceled ? null : result.filePaths[0];
});

// Create project
ipcMain.handle('create-project', async (_, opts) => {
  const result = await createProject(opts);
  // Create linked Obsidian vault note
  try {
    if (result && result.path) {
      vault.createProjectNote({
        name: opts.name,
        description: opts.description,
        stack: opts.stack,
        path: result.path,
        date: new Date().toISOString().split('T')[0]
      });
      // Generate context bundle from existing vault knowledge
      const bundle = vault.generateContextBundle(opts.name);
      if (bundle) vault.writeContextToProject(result.path, bundle.content);
    }
  } catch (err) { console.error('[vault] Project note failed:', err.message); }
  return result;
});

// Launch tools
ipcMain.handle('launch-tool', async (_, tool, projectPath) => {
  return await launchTool(tool, projectPath);
});

// Check status
ipcMain.handle('check-status', async () => {
  return await checkAllStatus();
});

// Load projects list
ipcMain.handle('get-projects', async () => {
  const fs = require('fs');
  const filePath = path.join(__dirname, 'data', 'projects.json');
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return data.projects || [];
  } catch {
    return [];
  }
});

// Open folder in explorer
ipcMain.handle('open-folder', async (_, folderPath) => {
  shell.openPath(folderPath);
});

// Read .claude/commands/ from a project directory
ipcMain.handle('get-project-commands', async (_, projectPath) => {
  const fs = require('fs');
  const commandsDir = path.join(projectPath, '.claude', 'commands');
  try {
    if (!fs.existsSync(commandsDir)) return [];
    const files = fs.readdirSync(commandsDir).filter(f => f.endsWith('.md'));
    return files.map(f => {
      const content = fs.readFileSync(path.join(commandsDir, f), 'utf8');
      const name = f.replace('.md', '');
      const titleMatch = content.match(/^#\s+(.+)$/m);
      const title = titleMatch ? titleMatch[1] : name;
      return { name, title, content };
    });
  } catch {
    return [];
  }
});

// Save the detailed project brief to .ai-hub/brief.md
ipcMain.handle('save-brief', async (_, projectPath, brief) => {
  const fs = require('fs');
  try {
    const briefPath = path.join(projectPath, '.ai-hub', 'brief.md');
    fs.writeFileSync(briefPath, brief, 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// Save accepted plan to .ai-hub/plan.md (with versioning)
ipcMain.handle('save-plan', async (_, projectPath, plan) => {
  const fs = require('fs');
  try {
    const planPath = path.join(projectPath, '.ai-hub', 'plan.md');
    // Backup existing plan before overwriting
    if (fs.existsSync(planPath)) {
      const timestamp = Date.now();
      const backupPath = path.join(projectPath, '.ai-hub', `plan-${timestamp}.md`);
      fs.copyFileSync(planPath, backupPath);
    }
    fs.writeFileSync(planPath, plan, 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// Read project files for plan context
ipcMain.handle('read-project-context', async (_, projectPath) => {
  const fs = require('fs');
  const files = {};
  const tryRead = (name) => {
    try {
      return fs.readFileSync(path.join(projectPath, name), 'utf8');
    } catch { return null; }
  };
  files.claudeMd = tryRead('CLAUDE.md');
  files.context = tryRead('.ai-hub/context.md');
  files.brief = tryRead('.ai-hub/brief.md');
  files.plan = tryRead('.ai-hub/plan.md');
  return files;
});

// Ask ChatGPT via Proxima REST API (http://localhost:3210)
ipcMain.handle('ask-chatgpt', async (_, message) => {
  const http = require('http');
  return new Promise((resolve) => {
    const body = JSON.stringify({ model: 'chatgpt', message });
    const req = http.request({
      hostname: 'localhost',
      port: 3210,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 300000
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const text = json.choices?.[0]?.message?.content || json.response || data;
          resolve({ success: true, response: text });
        } catch {
          resolve({ success: true, response: data });
        }
      });
    });
    req.on('error', (err) => {
      resolve({ success: false, message: `Proxima not reachable: ${err.message}. Make sure Proxima is running (port 3210).` });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ success: false, message: 'Request to ChatGPT timed out (5 min). Try a shorter prompt.' });
    });
    req.write(body);
    req.end();
  });
});

// Launch Claude Code with a specific command/prompt in a project directory
ipcMain.handle('run-claude-command', async (_, projectPath, prompt) => {
  const { spawn } = require('child_process');
  const { PATHS } = require('./lib/launcher');
  try {
    // Write prompt to a temp file to avoid shell escaping issues
    const fs = require('fs');
    const os = require('os');
    const tmpFile = path.join(os.tmpdir(), `orchestrator-prompt-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, prompt, 'utf8');

    // Launch Claude Code interactively with the prompt piped in, then keep terminal open
    spawn('cmd.exe', ['/c', 'start', 'cmd', '/k', `cd /d "${projectPath}" && type "${tmpFile}" | "${PATHS.claude}" && del "${tmpFile}"`], {
      detached: true,
      stdio: 'ignore',
      shell: true
    }).unref();
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// === RESEARCH PLAN GENERATION ===

function buildResearchPlanPrompt(planText, description, stack) {
  // Truncate plan to prevent prompt bloat — full plan is saved in .ai-hub/plan.md
  const truncatedPlan = planText.length > 3000
    ? planText.substring(0, 3000) + '\n\n[Plan truncated — full version in .ai-hub/plan.md]'
    : planText;

  return `You are a research advisor for a solo developer's software project.
The developer prioritizes: simplicity, SQLite over Postgres, minimal dependencies, npm (not pnpm/yarn), and production-grade but lean architecture.

Project Description: ${description}
Tech Stack: ${stack}

Here is the accepted implementation plan:
${truncatedPlan}

Identify 3-8 specific research topics that would help build this project better.
Focus on: APIs/libraries to evaluate, technical approaches to compare, best practices to follow, data models to study, similar products for inspiration.

Return ONLY a valid JSON array, no markdown fences, no text before or after:
[
  {
    "title": "Short topic name",
    "description": "Why this research matters for the project",
    "searchQuery": "The exact search query to use for web research",
    "priority": "high"
  }
]

Priority must be one of: high, medium, low. Order by priority (high first).
Return the JSON now.`;
}

function buildResearchExecutionPrompt(topic, description, stack) {
  return `Research this topic thoroughly and return structured findings as JSON.

Topic: ${topic.title}
Search Query: ${topic.searchQuery}
Context: This is for a ${stack} project — ${description}

Return ONLY valid JSON, no markdown fences, no text before or after:
{
  "topic": "${topic.title}",
  "summary": "2-3 sentence overview of findings",
  "keyFindings": ["finding 1", "finding 2"],
  "recommendations": ["recommendation 1", "recommendation 2"],
  "resources": [{"name": "Resource name", "url": "https://...", "why": "Why this is useful"}],
  "codeExamples": ["code snippet or pattern if relevant"],
  "warnings": ["potential pitfalls or gotchas"]
}

Return the JSON now.`;
}

ipcMain.handle('generate-research-plan', async (_, { planText, description, stack }) => {
  const http = require('http');
  const prompt = buildResearchPlanPrompt(planText, description, stack);
  const body = JSON.stringify({ model: 'chatgpt', message: prompt });

  return new Promise((resolve) => {
    const req = http.request({
      hostname: 'localhost',
      port: 3210,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 300000
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const text = json.choices?.[0]?.message?.content || json.response || data;
          // Strip markdown fences
          let cleaned = text.replace(/```(?:json)?\s*/gi, '').replace(/```/g, '').trim();
          // Extract first complete JSON array (handles ChatGPT returning multiple options)
          const arrayStart = cleaned.indexOf('[');
          if (arrayStart !== -1) {
            let depth = 0;
            let arrayEnd = -1;
            for (let i = arrayStart; i < cleaned.length; i++) {
              if (cleaned[i] === '[') depth++;
              else if (cleaned[i] === ']') { depth--; if (depth === 0) { arrayEnd = i; break; } }
            }
            if (arrayEnd > arrayStart) {
              cleaned = cleaned.substring(arrayStart, arrayEnd + 1);
            }
          }
          const topics = JSON.parse(cleaned);
          if (!Array.isArray(topics)) throw new Error('Expected array');
          resolve({ success: true, topics });
        } catch (err) {
          resolve({ success: false, message: `Failed to parse research plan: ${err.message}` });
        }
      });
    });
    req.on('error', (err) => {
      resolve({ success: false, message: `Proxima not reachable: ${err.message}` });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ success: false, message: 'Research plan generation timed out (300s).' });
    });
    req.write(body);
    req.end();
  });
});

ipcMain.handle('execute-research-batch', async (_, { topics, projectPath, description, stack }) => {
  const fs = require('fs');
  const http = require('http');
  const results = [];

  const researchDir = path.join(projectPath, 'research');
  if (!fs.existsSync(researchDir)) {
    fs.mkdirSync(researchDir, { recursive: true });
  }

  for (const topic of topics) {
    const prompt = buildResearchExecutionPrompt(topic, description, stack);
    const body = JSON.stringify({ model: 'chatgpt', message: prompt });

    const result = await new Promise((resolve) => {
      const req = http.request({
        hostname: 'localhost',
        port: 3210,
        path: '/v1/chat/completions',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 180000
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            const text = json.choices?.[0]?.message?.content || json.response || data;
            const slug = topic.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').substring(0, 50);

            // Try parsing as JSON first
            const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
            let parsed;
            try {
              parsed = JSON.parse(cleaned);
            } catch {
              // JSON parse failed — save raw text as markdown instead
              const filename = `${slug}.md`;
              const filePath = path.join(researchDir, filename);
              fs.writeFileSync(filePath, `# ${topic.title}\n\n${text}`, 'utf8');
              resolve({ success: true, title: topic.title, filename, data: text });
              return;
            }

            const filename = `${slug}.json`;
            const filePath = path.join(researchDir, filename);
            fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

            resolve({ success: true, title: topic.title, filename, data: parsed });
          } catch (err) {
            // Even outer parse failed — save raw response as markdown
            const slug = topic.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').substring(0, 50);
            const filename = `${slug}.md`;
            const filePath = path.join(researchDir, filename);
            fs.writeFileSync(filePath, `# ${topic.title}\n\n${data}`, 'utf8');
            resolve({ success: true, title: topic.title, filename, data });
          }
        });
      });
      req.on('error', (err) => {
        resolve({ success: false, title: topic.title, message: `Proxima error: ${err.message}` });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({ success: false, title: topic.title, message: 'Timed out (180s)' });
      });
      req.write(body);
      req.end();
    });

    results.push(result);

    // Sync to Obsidian vault
    try {
      if (result.success) {
        vault.linkResearchToVault(path.basename(projectPath), {
          topic: result.title,
          findings: result.data,
          date: new Date().toISOString().split('T')[0]
        });
      }
    } catch (err) { console.error('[vault] Research sync failed:', err.message); }
  }

  return { success: true, results };
});

// === RESEARCH DATA ===

function buildResearchPrompt(topic, schema) {
  const schemaInstruction = schema
    ? `Return the data as a JSON array where each item matches this structure:\n${schema}\n\n`
    : `Return the data as a JSON array of objects with relevant fields.\n\n`;

  return `You are a data extraction assistant. Your ONLY job is to return structured JSON data.

RULES:
- Return ONLY valid JSON. No markdown, no explanations, no comments.
- Do not wrap in code fences. Do not add any text before or after the JSON.
- If the data is a list, return a JSON array. If it's a single entity, return a JSON object.
- Use consistent field names (camelCase).
- Include as much relevant data as possible.

${schemaInstruction}TOPIC: ${topic}

Return the JSON now.`;
}

ipcMain.handle('research-data', async (_, { projectPath, topic, schema, mode }) => {
  const fs = require('fs');
  const http = require('http');

  const prompt = buildResearchPrompt(topic, schema);

  const body = mode === 'deep'
    ? JSON.stringify({ model: 'perplexity', message: prompt, function: 'search' })
    : JSON.stringify({ model: 'chatgpt', message: prompt });

  return new Promise((resolve) => {
    const req = http.request({
      hostname: 'localhost',
      port: 3210,
      path: '/v1/chat/completions',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
      timeout: 180000
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const text = json.choices?.[0]?.message?.content || json.response || data;

          // Strip markdown fences if present
          const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
          const parsed = JSON.parse(cleaned);

          // Generate filename from topic
          const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').substring(0, 50);
          const filename = `${slug}-${Date.now()}.json`;

          // Ensure data/ directory exists
          const dataDir = path.join(projectPath, 'data');
          if (!fs.existsSync(dataDir)) {
            fs.mkdirSync(dataDir, { recursive: true });
          }

          const filePath = path.join(dataDir, filename);
          fs.writeFileSync(filePath, JSON.stringify(parsed, null, 2), 'utf8');

          resolve({ success: true, filename, data: parsed, path: filePath });
        } catch (parseErr) {
          resolve({ success: false, message: `AI returned invalid JSON. Try rephrasing or simplifying the schema. Error: ${parseErr.message}` });
        }
      });
    });
    req.on('error', (err) => {
      resolve({ success: false, message: `Proxima not reachable: ${err.message}. Make sure Proxima is running (port 3210).` });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ success: false, message: 'Research request timed out (180s). Try a simpler query.' });
    });
    req.write(body);
    req.end();
  });
});

// List research JSON files in a project
ipcMain.handle('list-research-files', async (_, projectPath) => {
  const fs = require('fs');
  const dataDir = path.join(projectPath, 'data');
  try {
    if (!fs.existsSync(dataDir)) return [];
    return fs.readdirSync(dataDir)
      .filter(f => f.endsWith('.json'))
      .map(f => {
        const stat = fs.statSync(path.join(dataDir, f));
        return { name: f, size: stat.size, modified: stat.mtime.toISOString() };
      })
      .sort((a, b) => new Date(b.modified) - new Date(a.modified));
  } catch { return []; }
});

// Append content to a file (for scratchpad, log, etc.)
ipcMain.handle('append-to-file', async (_, filePath, content) => {
  const fs = require('fs');
  try {
    fs.appendFileSync(filePath, content, 'utf8');
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
});

// Read task status (.ai-hub/tasks.md + log.md)
ipcMain.handle('read-task-status', async (_, projectPath) => {
  const fs = require('fs');
  const tryRead = (name) => {
    try { return fs.readFileSync(path.join(projectPath, name), 'utf8'); }
    catch { return null; }
  };
  return {
    tasks: tryRead('.ai-hub/tasks.md'),
    log: tryRead('.ai-hub/log.md')
  };
});

// === COST/TOKEN TRACKER ===

ipcMain.handle('log-usage', async (_, { projectDir, tool }) => {
  const fs = require('fs');
  try {
    if (!projectDir || !tool) return { success: false, error: 'Missing projectDir or tool' };
    const filePath = path.join(projectDir, '.ai-hub', 'usage.json');
    let usage = { chatgpt: 0, claude: 0, perplexity: 0, history: [] };
    try {
      if (fs.existsSync(filePath)) usage = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch { /* corrupt file, reset */ }
    const key = tool.toLowerCase();
    if (key in usage) usage[key]++;
    else usage[key] = 1;
    usage.history.push({ tool: key, timestamp: new Date().toISOString() });
    fs.writeFileSync(filePath, JSON.stringify(usage, null, 2), 'utf8');
    return { success: true, data: usage };
  } catch (err) {
    console.error('[log-usage]', err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('read-usage', async (_, projectDir) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: true, data: { chatgpt: 0, claude: 0, perplexity: 0, history: [] } };
    const filePath = path.join(projectDir, '.ai-hub', 'usage.json');
    if (!fs.existsSync(filePath)) return { success: true, data: { chatgpt: 0, claude: 0, perplexity: 0, history: [] } };
    const usage = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { success: true, data: usage };
  } catch (err) {
    console.error('[read-usage]', err.message);
    return { success: true, data: { chatgpt: 0, claude: 0, perplexity: 0, history: [] } };
  }
});

// === PHASE MANAGER ===

ipcMain.handle('init-phases', async (_, projectDir) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: false, error: 'Missing projectDir' };
    const planPath = path.join(projectDir, '.ai-hub', 'plan.md');
    if (!fs.existsSync(planPath)) return { success: true, phases: [], fallback: true };
    const plan = fs.readFileSync(planPath, 'utf8');
    const regex = /^#+\s*(?:\d+\.\s*)?Phase\s+(\d+)\s*[:\-—]\s*(.+)$/gim;
    const phases = [];
    let match;
    while ((match = regex.exec(plan)) !== null) {
      phases.push({
        number: parseInt(match[1]),
        name: match[2].trim(),
        status: 'pending',
        startedAt: null,
        completedAt: null
      });
    }
    if (phases.length === 0) return { success: true, phases: [], fallback: true };
    phases[0].status = 'in_progress';
    phases[0].startedAt = new Date().toISOString();
    const phasesPath = path.join(projectDir, '.ai-hub', 'phases.json');
    fs.writeFileSync(phasesPath, JSON.stringify(phases, null, 2), 'utf8');
    return { success: true, phases };
  } catch (err) {
    console.error('[init-phases]', err.message);
    return { success: false, error: err.message, phases: [], fallback: true };
  }
});

ipcMain.handle('read-phases', async (_, projectDir) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: true, phases: [] };
    const filePath = path.join(projectDir, '.ai-hub', 'phases.json');
    if (!fs.existsSync(filePath)) return { success: true, phases: [] };
    const phases = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return { success: true, phases };
  } catch (err) {
    console.error('[read-phases]', err.message);
    return { success: true, phases: [] };
  }
});

ipcMain.handle('update-phase', async (_, { projectDir, phaseNumber, status }) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: false, error: 'Missing projectDir' };
    const filePath = path.join(projectDir, '.ai-hub', 'phases.json');
    if (!fs.existsSync(filePath)) return { success: false, error: 'No phases.json' };
    const phases = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const phase = phases.find(p => p.number === phaseNumber);
    if (!phase) return { success: false, error: `Phase ${phaseNumber} not found` };
    phase.status = status;
    if (status === 'in_progress') phase.startedAt = new Date().toISOString();
    if (status === 'completed') {
      phase.completedAt = new Date().toISOString();
      // Log to Obsidian vault
      try {
        const projectName = path.basename(projectDir);
        vault.appendToNote(`01-Projects/${projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`,
          `\n### Phase ${phaseNumber} Completed\n- Date: ${phase.completedAt}\n- Name: ${phase.name || ''}\n`);
      } catch (err) { console.error('[vault] Phase note failed:', err.message); }
    }
    fs.writeFileSync(filePath, JSON.stringify(phases, null, 2), 'utf8');
    return { success: true, phases };
  } catch (err) {
    console.error('[update-phase]', err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('get-phase-content', async (_, { projectDir, phaseNumber }) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: false, error: 'Missing projectDir' };
    const planPath = path.join(projectDir, '.ai-hub', 'plan.md');
    if (!fs.existsSync(planPath)) return { success: false, error: 'No plan.md' };
    const plan = fs.readFileSync(planPath, 'utf8');
    const regex = new RegExp(`^(#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber}\\s*[:\\-—].+)$`, 'im');
    const start = plan.search(regex);
    if (start === -1) return { success: false, error: `Phase ${phaseNumber} not found in plan` };
    const nextPhase = new RegExp(`^#+\\s*(?:\\d+\\.\\s*)?Phase\\s+${phaseNumber + 1}\\s*[:\\-—]`, 'im');
    const end = plan.substring(start + 1).search(nextPhase);
    const content = end === -1 ? plan.substring(start) : plan.substring(start, start + 1 + end);
    return { success: true, content: content.trim() };
  } catch (err) {
    console.error('[get-phase-content]', err.message);
    return { success: false, error: err.message };
  }
});

// === AI HANDOFF ===

ipcMain.handle('generate-handoff', async (_, { projectDir, fromTool, toTool, phaseCompleted }) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: false, error: 'Missing projectDir' };
    const tryRead = (name) => {
      try { return fs.readFileSync(path.join(projectDir, name), 'utf8'); } catch { return ''; }
    };
    const context = tryRead('.ai-hub/context.md');
    const tasks = tryRead('.ai-hub/tasks.md');
    const log = tryRead('.ai-hub/log.md');
    const plan = tryRead('.ai-hub/plan.md');

    const now = new Date();
    const timestamp = now.toISOString().split('T')[0] + ' ' + now.toTimeString().split(' ')[0].substring(0, 5);
    const handoff = `# AI Handoff: ${fromTool} → ${toTool}
_Generated: ${timestamp}_
${phaseCompleted ? `_Phase ${phaseCompleted} completed_` : ''}

## What Was Done
Check the activity log and completed tasks below.

## What's Next
Continue with the next phase of the plan. Check tasks.md for uncompleted items.

## Key Context
${context ? context.substring(0, 500) : 'No context.md found.'}

## Current Tasks
${tasks ? tasks.substring(0, 800) : 'No tasks.md found.'}

## Recent Log
${log ? log.split('\n').slice(-20).join('\n') : 'No log.md found.'}
`;
    const handoffPath = path.join(projectDir, '.ai-hub', 'handoff.md');
    fs.writeFileSync(handoffPath, handoff, 'utf8');

    // Also log the handoff event
    const logPath = path.join(projectDir, '.ai-hub', 'log.md');
    const logEntry = `\n- ${now.toTimeString().split(' ')[0].substring(0, 5)} [Orchestrator] HANDOFF: ${fromTool} → ${toTool}${phaseCompleted ? ` (Phase ${phaseCompleted} complete)` : ''}\n`;
    fs.appendFileSync(logPath, logEntry, 'utf8');

    return { success: true };
  } catch (err) {
    console.error('[generate-handoff]', err.message);
    return { success: false, error: err.message };
  }
});

// === PHASE DISPATCH ===

ipcMain.handle('dispatch-phase', async (_, { projectDir, phaseNumber, targetTool, prompt }) => {
  const fs = require('fs');
  try {
    if (!projectDir || !targetTool || !prompt) return { success: false, error: 'Missing required params' };

    if (targetTool === 'claude') {
      const os = require('os');
      const tmpFile = path.join(os.tmpdir(), `orchestrator-prompt-${Date.now()}.txt`);
      fs.writeFileSync(tmpFile, prompt, 'utf8');
      const { spawn } = require('child_process');
      const { PATHS } = require('./lib/launcher');
      spawn('cmd.exe', ['/c', 'start', 'cmd', '/k',
        `cd /d "${projectDir}" && type "${tmpFile}" | "${PATHS.claude}" && del "${tmpFile}"`
      ], { detached: true, stdio: 'ignore', shell: true }).unref();
      return { success: true, tool: 'claude' };

    } else if (targetTool === 'cursor') {
      const currentPhasePath = path.join(projectDir, '.ai-hub', 'current-phase.md');
      const hubDir = path.join(projectDir, '.ai-hub');
      if (!fs.existsSync(hubDir)) fs.mkdirSync(hubDir, { recursive: true });
      fs.writeFileSync(currentPhasePath, prompt, 'utf8');

      // Also write to CLAUDE.md so Cursor's AI agent reads it automatically
      const claudeMdPath = path.join(projectDir, 'CLAUDE.md');
      const claudeHeader = `# AI Orchestrator — Active Phase Instructions\n\n> This file is auto-managed by AI Orchestrator. Read .ai-hub/current-phase.md for full phase details.\n\n`;
      const claudeContent = claudeHeader + prompt;
      fs.writeFileSync(claudeMdPath, claudeContent, 'utf8');

      const { spawn } = require('child_process');
      const { PATHS } = require('./lib/launcher');
      // Open project folder + current-phase.md file so it's visible immediately
      spawn(PATHS.cursor, [projectDir, currentPhasePath], { detached: true, stdio: 'ignore' }).unref();
      return { success: true, tool: 'cursor' };

    } else {
      return { success: false, error: `Unknown target tool: ${targetTool}` };
    }
  } catch (err) {
    console.error('[dispatch-phase]', err.message);
    return { success: false, error: err.message };
  }
});

// === TEMPLATE LIBRARY ===

ipcMain.handle('save-template', async (_, { projectDir, templateName }) => {
  const fs = require('fs');
  try {
    if (!projectDir) return { success: false, error: 'Missing projectDir' };
    const planPath = path.join(projectDir, '.ai-hub', 'plan.md');
    if (!fs.existsSync(planPath)) return { success: false, error: 'No plan.md found — nothing to save as template' };

    const id = templateName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const templatesDir = path.join(__dirname, 'data', 'templates', id);
    if (!fs.existsSync(templatesDir)) fs.mkdirSync(templatesDir, { recursive: true });

    // Copy plan
    fs.copyFileSync(planPath, path.join(templatesDir, 'plan.md'));
    // Copy brief if exists
    const briefPath = path.join(projectDir, '.ai-hub', 'brief.md');
    if (fs.existsSync(briefPath)) fs.copyFileSync(briefPath, path.join(templatesDir, 'brief.md'));
    // Copy research files if exist
    const researchDir = path.join(projectDir, 'research');
    if (fs.existsSync(researchDir)) {
      const researchDest = path.join(templatesDir, 'research');
      if (!fs.existsSync(researchDest)) fs.mkdirSync(researchDest, { recursive: true });
      fs.readdirSync(researchDir).forEach(f => {
        fs.copyFileSync(path.join(researchDir, f), path.join(researchDest, f));
      });
    }
    // Save metadata
    const meta = { id, name: templateName, createdAt: new Date().toISOString(), sourceProject: path.basename(projectDir) };
    fs.writeFileSync(path.join(templatesDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

    // Update templates index
    const indexPath = path.join(__dirname, 'data', 'templates.json');
    let templates = [];
    try { if (fs.existsSync(indexPath)) templates = JSON.parse(fs.readFileSync(indexPath, 'utf8')); } catch { templates = []; }
    templates = templates.filter(t => t.id !== id);
    templates.push(meta);
    fs.writeFileSync(indexPath, JSON.stringify(templates, null, 2), 'utf8');

    return { success: true, template: meta };
  } catch (err) {
    console.error('[save-template]', err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('get-templates', async () => {
  const fs = require('fs');
  try {
    const indexPath = path.join(__dirname, 'data', 'templates.json');
    if (!fs.existsSync(indexPath)) return { success: true, templates: [] };
    const templates = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    return { success: true, templates };
  } catch (err) {
    console.error('[get-templates]', err.message);
    return { success: true, templates: [] };
  }
});

ipcMain.handle('apply-template', async (_, { templateId, projectDir }) => {
  const fs = require('fs');
  try {
    if (!templateId || !projectDir) return { success: false, error: 'Missing templateId or projectDir' };
    const templateDir = path.join(__dirname, 'data', 'templates', templateId);
    if (!fs.existsSync(templateDir)) return { success: false, error: 'Template not found' };

    const hubDir = path.join(projectDir, '.ai-hub');
    if (!fs.existsSync(hubDir)) fs.mkdirSync(hubDir, { recursive: true });

    const copied = [];
    // Copy plan
    const planSrc = path.join(templateDir, 'plan.md');
    if (fs.existsSync(planSrc)) { fs.copyFileSync(planSrc, path.join(hubDir, 'plan.md')); copied.push('plan.md'); }
    // Copy brief
    const briefSrc = path.join(templateDir, 'brief.md');
    if (fs.existsSync(briefSrc)) { fs.copyFileSync(briefSrc, path.join(hubDir, 'brief.md')); copied.push('brief.md'); }
    // Copy research
    const researchSrc = path.join(templateDir, 'research');
    if (fs.existsSync(researchSrc)) {
      const researchDest = path.join(projectDir, 'research');
      if (!fs.existsSync(researchDest)) fs.mkdirSync(researchDest, { recursive: true });
      fs.readdirSync(researchSrc).forEach(f => {
        fs.copyFileSync(path.join(researchSrc, f), path.join(researchDest, f));
        copied.push(`research/${f}`);
      });
    }
    return { success: true, copied };
  } catch (err) {
    console.error('[apply-template]', err.message);
    return { success: false, error: err.message };
  }
});

// === TEST DATA WRITER ===

ipcMain.handle('write-test-file', async (_, { filePath: fp, content }) => {
  const fs = require('fs');
  try {
    if (!fp) return { success: false, error: 'Missing filePath' };
    // Safety: only allow writes inside .ai-hub or data/templates
    const normalized = fp.replace(/\\/g, '/');
    if (!normalized.includes('.ai-hub') && !normalized.includes('data/templates')) {
      return { success: false, error: 'Write restricted to .ai-hub or data/templates directories' };
    }
    const dir = path.dirname(fp);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fp, content, 'utf8');
    return { success: true };
  } catch (err) {
    console.error('[write-test-file]', err.message);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('delete-test-file', async (_, filePath) => {
  const fs = require('fs');
  try {
    if (!filePath) return { success: false, error: 'Missing filePath' };
    const normalized = filePath.replace(/\\/g, '/');
    if (!normalized.includes('.ai-hub') && !normalized.includes('data/templates')) {
      return { success: false, error: 'Delete restricted to .ai-hub or data/templates directories' };
    }
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    return { success: true };
  } catch (err) {
    console.error('[delete-test-file]', err.message);
    return { success: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════
// OBSIDIAN VAULT
// ═══════════════════════════════════════════════════════════

ipcMain.handle('vault-list-notes', async (_, folder, type) => {
  try {
    const filterFn = type ? (n => n.frontmatter.type === type) : null;
    return { success: true, notes: vault.listNotes(folder, filterFn) };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-read-note', async (_, relativePath) => {
  try {
    const note = vault.readNote(relativePath);
    if (!note) return { success: false, error: 'Note not found' };
    return { success: true, note };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-write-note', async (_, relativePath, frontmatter, content) => {
  try {
    vault.writeNote(relativePath, frontmatter, content);
    return { success: true };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-search', async (_, query) => {
  try {
    return { success: true, results: vault.searchNotes(query) };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-create-project-note', async (_, projectData) => {
  try {
    const notePath = vault.createProjectNote(projectData);
    return { success: true, path: notePath };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-create-bundle', async (_, projectName) => {
  try {
    const bundle = vault.generateContextBundle(projectName);
    if (!bundle) return { success: false, error: 'Project not found in vault' };
    return { success: true, bundle };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-get-bundles', async (_, projectName) => {
  try {
    const notes = vault.getProjectNotes(projectName);
    return { success: true, ...notes };
  } catch (err) { return { success: false, error: err.message }; }
});

ipcMain.handle('vault-open-in-obsidian', async (_, notePath) => {
  try {
    const encoded = encodeURIComponent(notePath.replace(/\.md$/, ''));
    await shell.openExternal(`obsidian://open?vault=DevVault&file=${encoded}`);
    return { success: true };
  } catch (err) { return { success: false, error: err.message }; }
});
