const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const TEMPLATE_DIR = 'C:\\Users\\oliver\\.ai-hub-template';
const PROJECTS_FILE = path.join(__dirname, '..', 'data', 'projects.json');

function createProject({ name, description, location, stack }) {
  const projectPath = path.join(location, name);
  const date = new Date().toISOString().split('T')[0];

  // Create project directory
  if (!fs.existsSync(projectPath)) {
    fs.mkdirSync(projectPath, { recursive: true });
  }

  // Create .ai-hub
  const hubDir = path.join(projectPath, '.ai-hub');
  fs.mkdirSync(hubDir, { recursive: true });

  // Create data/ directory for research JSON files
  const dataDir = path.join(projectPath, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, '.gitkeep'), '');

  // Create research/ directory for auto-research results
  const researchDir = path.join(projectPath, 'research');
  fs.mkdirSync(researchDir, { recursive: true });
  fs.writeFileSync(path.join(researchDir, '.gitkeep'), '');

  // Context file
  fs.writeFileSync(path.join(hubDir, 'context.md'),
`# ${name} — Project Context
Last updated: ${date} by [Claude Code]

## Architecture Summary
- **What**: ${description}
- **Tech Stack**: ${stack}
- **Created**: ${date}

## Active Decisions
- [${date}] Project initialized with multi-AI orchestrator

## Conventions
<!-- Code style, naming conventions, file organization rules -->

## Key File Map
<!-- List the most important files and their purposes -->
`);

  fs.writeFileSync(path.join(hubDir, 'tasks.md'),
`# ${name} — Task Board

## In Progress

## Ready (Unclaimed)
- [ ] Set up project structure and dependencies
- [ ] Define architecture and key components

## Completed
- [x] [Orchestrator] Project initialized with AI Hub
`);

  fs.writeFileSync(path.join(hubDir, 'handoff.md'),
`# ${name} — Handoff Notes

<!-- Template:
## [DATE TIME] Source_AI -> Target_AI
**Topic**: What this is about
**Status**: Analysis complete / Ready for implementation / Needs review
**What was done**: Summary of completed work
**What's next**: What the receiving AI should do
**Key files**: List of relevant files
**Gotchas**: Any warnings or edge cases
-->
`);

  const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  fs.writeFileSync(path.join(hubDir, 'log.md'),
`# ${name} — Activity Log

## ${date}
- ${time} [Orchestrator] Project created: ${description}
- ${time} [Orchestrator] Tech stack: ${stack}
- ${time} [Orchestrator] AI Hub initialized
`);

  fs.writeFileSync(path.join(hubDir, 'scratchpad.md'),
`# ${name} — Scratchpad

<!-- Temporary brainstorms, working notes, ideas -->
`);

  // Create .claude/ config (CLAUDE.md + custom commands)
  generateClaudeConfig(projectPath, { name, description, stack });

  // Create .gitignore
  const gitignorePath = path.join(projectPath, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath,
`# Environment
.env
.venv/
venv/
node_modules/
__pycache__/
*.pyc

# IDE
.vscode/
.idea/

# AI Hub (ephemeral files)
.ai-hub/log.md
.ai-hub/scratchpad.md

# OS
Thumbs.db
.DS_Store
`);
  }

  // Git init
  try {
    if (!fs.existsSync(path.join(projectPath, '.git'))) {
      execSync('git init', { cwd: projectPath, stdio: 'ignore' });
    }
  } catch (e) {
    // git not available, skip
  }

  // Save to recent projects
  saveProject({ name, path: projectPath, stack, created: date });

  return { success: true, path: projectPath };
}

function saveProject(project) {
  let data = { projects: [] };
  try {
    data = JSON.parse(fs.readFileSync(PROJECTS_FILE, 'utf8'));
  } catch {}

  // Don't duplicate
  const exists = data.projects.some(p => p.path === project.path);
  if (!exists) {
    data.projects.unshift(project);
    // Keep last 20
    data.projects = data.projects.slice(0, 20);
    fs.writeFileSync(PROJECTS_FILE, JSON.stringify(data, null, 2));
  }
}

// --- Claude Config Auto-Generator ---

function generateClaudeConfig(projectPath, { name, description, stack }) {
  const claudeDir = path.join(projectPath, '.claude', 'commands');
  fs.mkdirSync(claudeDir, { recursive: true });

  // Detect project traits from description
  const desc = description.toLowerCase();
  const traits = {
    hasAI: /\b(ai|llm|gpt|claude|openai|machine learning|ml|chatbot|nlp)\b/.test(desc),
    hasAuth: /\b(auth|login|user|account|sign.?up|register)\b/.test(desc),
    hasData: /\b(data|database|store|save|persist|track|analytics|health|medical)\b/.test(desc),
    isSensitive: /\b(health|medical|finance|banking|privacy|hipaa|gdpr|encrypt|secure|trauma|therapy|mental)\b/.test(desc),
    hasAPI: /\b(api|endpoint|server|backend|rest|graphql)\b/.test(desc) || stack.toLowerCase().includes('node') || stack.toLowerCase().includes('python'),
    hasFrontend: /\b(react|vue|angular|frontend|ui|ux|app|web|mobile|dashboard)\b/.test(desc) || stack.toLowerCase().includes('react'),
    isChat: /\b(chat|conversation|messag|talk|respond|question|answer|dialogue)\b/.test(desc),
  };

  // Pick stack-specific conventions
  const stackConventions = getStackConventions(stack);

  // Generate CLAUDE.md
  const claudeMd = buildClaudeMd(name, description, stack, traits, stackConventions);
  fs.writeFileSync(path.join(projectPath, 'CLAUDE.md'), claudeMd);

  // Generate commands based on traits
  generateCommands(claudeDir, name, traits);

  // Deploy all global Claude skills from ~/.claude/skills/
  deployGlobalSkills(claudeDir);
}

function getStackConventions(stack) {
  const s = stack.toLowerCase();
  if (s.includes('react') && s.includes('node')) {
    return {
      frontend: '- Use functional React components with hooks\n- Pages in `client/src/pages/`, reusable components in `client/src/components/`\n- State management via React Context or hooks',
      backend: '- Express routes in `server/routes/`, business logic in `server/services/`\n- Database models in `server/models/`\n- Middleware in `server/middleware/`',
      general: '- All API responses follow `{ success, data, error }` shape\n- Environment variables in `.env` (never commit)\n- Use TypeScript where possible',
      structure: 'client/           → React frontend\nserver/           → Express API\n  routes/         → API endpoints\n  services/       → Business logic\n  models/         → Database schemas\n  middleware/     → Auth, validation, error handling',
    };
  }
  if (s.includes('react')) {
    return {
      frontend: '- Use functional React components with hooks\n- Pages in `src/pages/`, reusable components in `src/components/`\n- State management via React Context or hooks',
      backend: '',
      general: '- Environment variables in `.env` (never commit)\n- Use TypeScript where possible',
      structure: 'src/\n  components/     → Reusable UI components\n  pages/          → Page-level components\n  hooks/          → Custom React hooks\n  context/        → State management\n  styles/         → CSS/styling',
    };
  }
  if (s.includes('node')) {
    return {
      frontend: '',
      backend: '- Express routes in `routes/`, business logic in `services/`\n- Database models in `models/`\n- Middleware in `middleware/`',
      general: '- All API responses follow `{ success, data, error }` shape\n- Environment variables in `.env` (never commit)',
      structure: 'routes/           → API endpoints\nservices/         → Business logic\nmodels/           → Database schemas\nmiddleware/       → Auth, validation, error handling',
    };
  }
  if (s.includes('python')) {
    return {
      frontend: '',
      backend: '- Use FastAPI or Flask for API endpoints\n- Business logic in `services/`\n- Database models in `models/`',
      general: '- Use virtual environment (.venv)\n- Requirements in `requirements.txt`\n- Type hints where possible',
      structure: 'app/\n  routes/          → API endpoints\n  services/        → Business logic\n  models/          → Database schemas\n  utils/           → Helper functions',
    };
  }
  return { frontend: '', backend: '', general: '', structure: '' };
}

function buildClaudeMd(name, description, stack, traits, conventions) {
  let md = `# ${name} — Claude Code Instructions\n\n`;
  md += `## Project Overview\n${description}\n\n`;
  md += `## Tech Stack\n- **Stack**: ${stack}\n`;

  if (traits.hasAI) md += `- **AI Integration**: LLM API for intelligent responses\n`;
  if (traits.hasAuth) md += `- **Auth**: JWT + bcrypt\n`;
  if (traits.hasData) md += `- **Database**: PostgreSQL or MongoDB\n`;
  md += '\n';

  md += `## Conventions\n`;
  if (conventions.frontend) md += `### Frontend\n${conventions.frontend}\n\n`;
  if (conventions.backend) md += `### Backend\n${conventions.backend}\n\n`;
  if (conventions.general) md += `### General\n${conventions.general}\n\n`;

  if (conventions.structure) {
    md += `## File Structure\n\`\`\`\n${conventions.structure}\ndata/             → Research JSON files (auto-generated by Orchestrator)\n.ai-hub/          → Multi-AI collaboration files\n\`\`\`\n\n`;
  }

  if (traits.isSensitive) {
    md += `## Security Rules (Sensitive Data)\n`;
    md += `- Never log sensitive user data in plain text\n`;
    md += `- Encrypt sensitive data at rest\n`;
    md += `- Rate-limit API endpoints\n`;
    md += `- Sanitize all user input\n`;
    md += `- GDPR-compliant: support data deletion on request\n`;
    md += `- API error responses must not leak internal details\n\n`;
  }

  md += `## Custom Commands\nUse \`/project:\` prefix commands for project-specific workflows. See \`.claude/commands/\` for available commands.\n\n`;

  // Obsidian Vault Integration
  md += `## Obsidian Vault Integration\n\n`;
  md += `This project has a linked note in the Obsidian DevVault at \`C:\\Users\\oliver\\Obsidian\\DevVault\\01-Projects\\${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md\`.\n\n`;
  md += `### Before starting work\n`;
  md += `- Read context bundle if available: \`.ai-hub/vault-context.md\`\n`;
  md += `- Check vault for relevant patterns: \`curl -s http://localhost:3211/api/vault/search?q=${encodeURIComponent(stack ? stack.split('+')[0].trim().toLowerCase() : name.toLowerCase())}\`\n`;
  md += `- Check \`04-ADRs/\` for relevant architecture decisions\n\n`;
  md += `### After completing work\n`;
  md += `- Save architecture decisions to vault (use \`/vault-write\` skill)\n`;
  md += `- Save debug solutions if you solved a tricky bug\n`;
  md += `- Update project note with key learnings\n`;

  return md;
}

function generateCommands(commandsDir, name, traits) {
  // Always include: setup, new-feature, handoff
  fs.writeFileSync(path.join(commandsDir, 'setup.md'),
`<!-- target: claude -->
# Initialize Project Structure

Scaffold the full project structure for ${name}:

1. Create all directories from the file structure in CLAUDE.md
2. Initialize package.json / requirements and install dependencies
3. Create \`.env.example\` with required variables
4. Set up the base server/app entry point
5. Set up basic routing and project skeleton

Do NOT commit \`.env\`. Create \`.env.example\` only.
Follow all conventions from CLAUDE.md.

IMPORTANT: After completing work, update \`.ai-hub/tasks.md\` — move completed items to '## Completed' and add any new tasks discovered. Log a summary to \`.ai-hub/log.md\`.
`);

  fs.writeFileSync(path.join(commandsDir, 'new-feature.md'),
`<!-- target: claude -->
# Plan and Build Feature

Plan and implement a new feature for ${name}.

Feature: $ARGUMENTS

Steps:
1. Read \`.ai-hub/context.md\` and \`CLAUDE.md\` for current architecture
2. Plan the feature: identify which files to create/modify
3. Implement backend changes if needed
4. Implement frontend changes if needed
5. Add input validation and error handling

IMPORTANT: After completing work, update \`.ai-hub/tasks.md\` — move completed items to '## Completed' and add any new tasks discovered. Log a summary to \`.ai-hub/log.md\`.

Follow all conventions from CLAUDE.md.
`);

  fs.writeFileSync(path.join(commandsDir, 'handoff.md'),
`<!-- target: claude -->
# AI-to-AI Handoff

Prepare a handoff note for transitioning work to another AI tool.

1. Read current state from \`.ai-hub/context.md\` and \`.ai-hub/tasks.md\`
2. Summarize what was just completed
3. List any open issues or decisions needed
4. Identify the next logical tasks
5. Note any gotchas or important context the next AI needs

Write the handoff to \`.ai-hub/handoff.md\` using the template format.
Target AI: $ARGUMENTS
`);

  // Conditional commands based on traits
  if (traits.hasAI || traits.isChat) {
    fs.writeFileSync(path.join(commandsDir, 'ai-prompt.md'),
`<!-- target: chatgpt -->
# Design AI Prompt

Create or refine an AI system prompt for ${name}.

The prompt should:
1. Define the AI's role, tone, and boundaries
2. Include example interactions
3. Add safety rails for edge cases
4. Be reusable as a template file

Input: $ARGUMENTS (describe the scenario or prompt to design)

Save prompts to the prompts/ directory as reusable template files.
`);
  }

  if (traits.isChat) {
    fs.writeFileSync(path.join(commandsDir, 'conversation-flow.md'),
`<!-- target: chatgpt -->
# Design Conversation Flow

Design a conversation flow for a specific user scenario.

Scenario: $ARGUMENTS

Create:
1. The conversation state machine (stages the user moves through)
2. Question/response templates for each stage
3. Transition logic between stages
4. Memory anchors — what to remember for future sessions
5. Edge case handling

Output as a structured document that can be translated into code.
`);
  }

  if (traits.isSensitive) {
    fs.writeFileSync(path.join(commandsDir, 'security-check.md'),
`<!-- target: claude -->
# Security Audit

Run a security review focused on data protection:

1. Check for unencrypted sensitive data in database models
2. Verify auth middleware on all protected routes
3. Ensure sensitive content is never logged in plain text
4. Check for injection vulnerabilities (SQL/NoSQL/XSS)
5. Verify rate limiting on critical endpoints
6. Check CORS configuration
7. Ensure \`.env\` is in \`.gitignore\`
8. Verify data deletion endpoint exists (GDPR)
9. Review API error responses don't leak internal details

Report findings with severity (critical/warning/info) and fix suggestions.
`);
  }

  if (traits.hasAPI) {
    fs.writeFileSync(path.join(commandsDir, 'test-api.md'),
`<!-- target: claude -->
# Test API Endpoint

Test an API endpoint for ${name}.

Endpoint: $ARGUMENTS

Steps:
1. Identify the route, method, and expected request/response
2. Create test data if needed
3. Send test requests (happy path + edge cases)
4. Verify response shape matches conventions
5. Check error handling for invalid input
6. Report results
`);
  }

  if (traits.hasFrontend) {
    fs.writeFileSync(path.join(commandsDir, 'component.md'),
`<!-- target: cursor -->
# Create Component

Create a new React component for ${name}.

Component: $ARGUMENTS

Steps:
1. Create the component file with proper structure
2. Add TypeScript types/interfaces
3. Implement the UI with styling
4. Add any needed hooks or state
5. Export and integrate where needed

Follow the project's component conventions from CLAUDE.md.
`);
  }

  // Always include research command — universally useful
  fs.writeFileSync(path.join(commandsDir, 'research.md'),
`<!-- target: chatgpt -->
# Research Data

Use Proxima to research a topic and extract structured data.

Topic: $ARGUMENTS

Steps:
1. Research the topic thoroughly
2. Extract key data points
3. Return as clean structured JSON
4. Save to the project's data/ directory

The Orchestrator will handle the research routing and file saving.
`);
}

// --- Deploy Global Claude Skills ---

function deployGlobalSkills(commandsDir) {
  const skillsRoot = path.join(process.env.USERPROFILE || process.env.HOME, '.claude', 'skills');

  if (!fs.existsSync(skillsRoot)) return;

  const skillDirs = fs.readdirSync(skillsRoot, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  for (const skillName of skillDirs) {
    const skillFile = path.join(skillsRoot, skillName, 'SKILL.md');
    if (!fs.existsSync(skillFile)) continue;

    const targetFile = path.join(commandsDir, `${skillName}.md`);

    // Don't overwrite trait-generated commands that already exist
    if (fs.existsSync(targetFile)) continue;

    try {
      fs.copyFileSync(skillFile, targetFile);
    } catch (e) {
      // Skip skills that fail to copy
    }
  }
}

module.exports = { createProject };
