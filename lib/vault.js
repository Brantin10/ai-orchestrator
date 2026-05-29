// lib/vault.js — Obsidian DevVault integration
const fs = require('fs');
const path = require('path');
const matter = require('gray-matter');

const VAULT_PATH = path.join('C:', 'Users', 'oliver', 'Obsidian', 'DevVault');

// ─── Index Cache ──────────────────────────────────────────
// In-memory cache of parsed notes. Rebuilds when vault changes.
// Handles 1000+ notes without per-search file I/O overhead.

let _indexCache = null;   // { entries: [{path, frontmatter, content, mtime}], builtAt }
let _indexBuildMs = 0;
const INDEX_TTL = 30000;  // Rebuild if older than 30s

function getIndex() {
  const now = Date.now();
  if (_indexCache && (now - _indexCache.builtAt) < INDEX_TTL) return _indexCache.entries;
  return rebuildIndex();
}

function rebuildIndex() {
  if (!vaultExists()) return [];
  const start = Date.now();
  const files = getAllMdFiles(VAULT_PATH);
  const entries = [];
  for (const f of files) {
    try {
      const stat = fs.statSync(f);
      const raw = fs.readFileSync(f, 'utf-8');
      const parsed = matter(raw);
      const rel = path.relative(VAULT_PATH, f).replace(/\\/g, '/');
      entries.push({
        path: rel,
        frontmatter: parsed.data,
        title: parsed.data.title || path.basename(f, '.md'),
        type: parsed.data.type || '',
        tags: parsed.data.tags || [],
        usefulness: parsed.data.usefulness || '',
        content: raw.toLowerCase(), // for search
        rawContent: parsed.content.trim(),
        mtime: stat.mtimeMs
      });
    } catch { /* skip */ }
  }
  _indexBuildMs = Date.now() - start;
  _indexCache = { entries, builtAt: Date.now() };
  return entries;
}

function invalidateIndex() { _indexCache = null; }
function getIndexStats() { return { notes: _indexCache?.entries?.length || 0, buildMs: _indexBuildMs, age: _indexCache ? Date.now() - _indexCache.builtAt : -1 }; }

// ─── Access Tracking ─────────────────────────────────────
// Tracks which notes are actually read/used. Persists to vault.
const ACCESS_LOG_PATH = '00-Inbox/.vault-access-log.json';
let _accessLog = null; // { notePath: { reads: N, lastRead: ISO, firstRead: ISO } }

function loadAccessLog() {
  if (_accessLog) return _accessLog;
  try {
    const full = resolvePath(ACCESS_LOG_PATH);
    if (fs.existsSync(full)) {
      _accessLog = JSON.parse(fs.readFileSync(full, 'utf-8'));
    } else {
      _accessLog = {};
    }
  } catch { _accessLog = {}; }
  return _accessLog;
}

function trackAccess(notePath) {
  const log = loadAccessLog();
  const now = new Date().toISOString();
  if (!log[notePath]) {
    log[notePath] = { reads: 0, firstRead: now, lastRead: now };
  }
  log[notePath].reads++;
  log[notePath].lastRead = now;
  // Debounced save — write at most every 10 seconds
  if (!trackAccess._timer) {
    trackAccess._timer = setTimeout(() => {
      try {
        const full = resolvePath(ACCESS_LOG_PATH);
        fs.writeFileSync(full, JSON.stringify(log, null, 2), 'utf-8');
      } catch { /* silent */ }
      trackAccess._timer = null;
    }, 10000);
  }
}

function getAccessStats() {
  const log = loadAccessLog();
  const entries = Object.entries(log)
    .map(([p, v]) => ({ path: p, ...v }))
    .sort((a, b) => b.reads - a.reads);
  const totalReads = entries.reduce((s, e) => s + e.reads, 0);
  const neverRead = [];
  const index = getIndex();
  for (const entry of index) {
    if (!log[entry.path] && entry.type !== 'moc' && entry.type !== 'inbox') {
      neverRead.push({ path: entry.path, title: entry.title, type: entry.type });
    }
  }
  return { totalReads, topNotes: entries.slice(0, 15), neverRead, trackedNotes: entries.length };
}

// ─── Performance Warnings ────────────────────────────────
const WARN_THRESHOLDS = { yellow: 200, orange: 500, red: 1000 };

function getWarnings() {
  const index = getIndex();
  const count = index.length;
  const warnings = [];
  if (count >= WARN_THRESHOLDS.red) {
    warnings.push({ level: 'red', message: `Vault has ${count} notes — searches may be slow. Archive unused notes.` });
  } else if (count >= WARN_THRESHOLDS.orange) {
    warnings.push({ level: 'orange', message: `Vault has ${count} notes — approaching performance limit. Consider archiving.` });
  } else if (count >= WARN_THRESHOLDS.yellow) {
    warnings.push({ level: 'yellow', message: `Vault has ${count} notes — still fast, but keep an eye on it.` });
  }
  if (_indexBuildMs > 500) {
    warnings.push({ level: 'orange', message: `Index rebuild took ${_indexBuildMs}ms — vault is getting heavy.` });
  }
  // Check unrated ratio
  const unrated = index.filter(e => !e.usefulness && e.type !== 'moc' && e.type !== 'inbox');
  if (unrated.length > 30) {
    warnings.push({ level: 'yellow', message: `${unrated.length} notes have no usefulness rating. Run /vault-curate to review.` });
  }
  return warnings;
}

// ─── Helpers ──────────────────────────────────────────────

function vaultExists() {
  try { return fs.existsSync(VAULT_PATH); } catch { return false; }
}

function resolvePath(relativePath) {
  return path.join(VAULT_PATH, relativePath);
}

function toKebab(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

function getAllMdFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      results.push(...getAllMdFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

// ─── Core Operations ──────────────────────────────────────

function readNote(relativePath) {
  if (!vaultExists()) return null;
  const filePath = resolvePath(relativePath);
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf-8');
  const parsed = matter(raw);
  trackAccess(relativePath);
  return {
    path: relativePath,
    frontmatter: parsed.data,
    content: parsed.content.trim()
  };
}

function writeNote(relativePath, frontmatter, content) {
  if (!vaultExists()) return false;
  const filePath = resolvePath(relativePath);
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const output = matter.stringify(content || '', frontmatter);
  fs.writeFileSync(filePath, output, 'utf-8');
  invalidateIndex();
  return true;
}

function appendToNote(relativePath, content) {
  if (!vaultExists()) return false;
  const filePath = resolvePath(relativePath);
  if (!fs.existsSync(filePath)) return false;
  fs.appendFileSync(filePath, '\n' + content, 'utf-8');
  invalidateIndex();
  return true;
}

function listNotes(folder, filterFn) {
  if (!vaultExists()) return [];
  const index = getIndex();
  const prefix = folder ? folder.replace(/\\/g, '/') : '';
  const notes = [];
  for (const entry of index) {
    if (prefix && !entry.path.startsWith(prefix)) continue;
    const note = { path: entry.path, frontmatter: entry.frontmatter, title: entry.title };
    if (!filterFn || filterFn(note)) notes.push(note);
  }
  return notes;
}

function searchNotes(query) {
  if (!vaultExists() || !query) return [];
  const q = query.toLowerCase();
  const index = getIndex();
  const results = [];
  for (const entry of index) {
    if (entry.content.includes(q)) {
      const idx = entry.content.indexOf(q);
      const start = Math.max(0, idx - 60);
      const end = Math.min(entry.content.length, idx + query.length + 60);
      const snippet = entry.content.slice(start, end).replace(/\n/g, ' ').trim();
      results.push({
        path: entry.path,
        title: entry.title,
        type: entry.type,
        tags: entry.tags,
        usefulness: entry.usefulness,
        snippet
      });
    }
  }
  return results;
}

function getNotesByType(type) {
  return listNotes('', n => n.frontmatter.type === type);
}

function getNotesByTag(tag) {
  return listNotes('', n => {
    const tags = n.frontmatter.tags || [];
    return tags.some(t => t === tag || t.startsWith(tag + '/'));
  });
}

// ─── Project Integration ──────────────────────────────────

function createProjectNote({ name, description, stack, path: projectPath, date }) {
  if (!vaultExists()) return null;
  const slug = toKebab(name);
  const relativePath = `01-Projects/${slug}.md`;
  const frontmatter = {
    title: name,
    type: 'project',
    status: 'active',
    stack: stack || '',
    'orchestrator-path': projectPath || '',
    created: date || new Date().toISOString().split('T')[0],
    tags: ['project', 'project/active']
  };
  // Add stack tags
  if (stack) {
    const parts = stack.toLowerCase().split(/[+,&]/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) frontmatter.tags.push(`stack/${p}`);
  }
  const content = `# ${name}

## Overview
${description || ''}

## Stack & Tools
${stack || ''}

## Architecture Decisions
<!-- Link ADRs as you make decisions -->

## Context Bundle
<!-- [[01-Projects/bundles/bundle-${slug}]] -->

## Key Learnings


## Related Skills
`;
  writeNote(relativePath, frontmatter, content);
  return relativePath;
}

function linkResearchToVault(projectName, { topic, findings, date }) {
  if (!vaultExists()) return null;
  const projectSlug = toKebab(projectName);
  const topicSlug = toKebab(topic);
  const relativePath = `06-Research/${projectSlug}/${topicSlug}.md`;
  const frontmatter = {
    title: topic,
    type: 'research',
    source: 'orchestrator',
    project: projectName,
    date: date || new Date().toISOString().split('T')[0],
    tags: ['research']
  };
  let content = `# ${topic}\n\n## Key Findings\n\n`;
  if (typeof findings === 'string') {
    content += findings;
  } else if (typeof findings === 'object') {
    content += JSON.stringify(findings, null, 2);
  }
  content += `\n\n## Source\nOrchestrator research pipeline\n\n## Relevance to Project\n[[01-Projects/${projectSlug}]]\n`;
  writeNote(relativePath, frontmatter, content);
  return relativePath;
}

function getProjectNotes(projectName) {
  const slug = toKebab(projectName);
  // Get the project note itself + any notes that reference it
  const projectNote = readNote(`01-Projects/${slug}.md`);
  const research = listNotes(`06-Research/${slug}`);
  const bundles = listNotes(`01-Projects/bundles`, n => {
    return n.path.includes(`bundle-${slug}`);
  });
  return { projectNote, research, bundles };
}

// ─── Context Bundle System ────────────────────────────────

function generateContextBundle(projectName) {
  if (!vaultExists()) return null;
  const slug = toKebab(projectName);
  const projectNote = readNote(`01-Projects/${slug}.md`);
  if (!projectNote) return null;

  const stack = projectNote.frontmatter.stack || '';
  let stackKeywords = stack.toLowerCase().split(/[+,&]/).map(s => s.trim()).filter(Boolean);

  // Fallback: extract from stack/* tags when stack field is missing
  if (!stackKeywords.length) {
    const tags = projectNote.frontmatter.tags || [];
    stackKeywords = tags
      .filter(t => t.startsWith('stack/'))
      .map(t => t.replace('stack/', ''));
  }

  // Skip notes from external sources (e.g. ScriptVault) in dev bundles
  const isDevNote = (n) => !n.path.startsWith('09-ScriptVault/') && n.frontmatter.source !== 'scriptvault';

  // Find matching ADRs
  const allADRs = getNotesByType('adr').filter(isDevNote);
  const matchingADRs = allADRs.filter(adr => {
    const adrTags = adr.frontmatter.tags || [];
    const adrProject = (adr.frontmatter.project || '').toLowerCase();
    return adrProject === projectName.toLowerCase() ||
      stackKeywords.some(kw => adrTags.some(t => t.includes(kw)));
  });

  // Find matching skeletons
  const allSkeletons = getNotesByTag('skill/skeleton').filter(isDevNote);
  const matchingSkeletons = allSkeletons.filter(sk => {
    const skStack = (sk.frontmatter.stack || '').toLowerCase();
    return stackKeywords.some(kw => skStack.includes(kw));
  });

  // Find project research
  const research = listNotes(`06-Research/${slug}`);

  // Find matching debug playbooks
  const allDebug = getNotesByType('debug-playbook').filter(isDevNote);
  const matchingDebug = allDebug.filter(db => {
    const dbStack = (db.frontmatter.stack || '').toLowerCase();
    return stackKeywords.some(kw => dbStack.includes(kw));
  });

  // Assemble bundle
  let bundleContent = `# Context Bundle: ${projectName}\n\n`;
  bundleContent += `## Project Overview\n\n${projectNote.content}\n\n`;

  if (matchingADRs.length) {
    bundleContent += `## Relevant Architecture Decisions\n\n`;
    for (const adr of matchingADRs) {
      const full = readNote(adr.path);
      if (full) bundleContent += `### ${adr.title}\n${full.content}\n\n`;
    }
  }

  if (matchingSkeletons.length) {
    bundleContent += `## Applicable Skeletons\n\n`;
    for (const sk of matchingSkeletons) {
      const full = readNote(sk.path);
      if (full) bundleContent += `### ${sk.title}\n${full.content}\n\n`;
    }
  }

  if (research.length) {
    bundleContent += `## Research\n\n`;
    for (const r of research) {
      const full = readNote(r.path);
      if (full) bundleContent += `### ${r.title}\n${full.content}\n\n`;
    }
  }

  if (matchingDebug.length) {
    bundleContent += `## Debug Playbooks\n\n`;
    for (const db of matchingDebug) {
      const full = readNote(db.path);
      if (full) bundleContent += `### ${db.title}\n${full.content}\n\n`;
    }
  }

  const bundleFm = {
    title: `Bundle: ${projectName}`,
    type: 'context-bundle',
    project: projectName,
    date: new Date().toISOString().split('T')[0],
    tags: ['bundle']
  };

  // Save to vault
  const bundlePath = `01-Projects/bundles/bundle-${slug}.md`;
  writeNote(bundlePath, bundleFm, bundleContent);

  return { path: bundlePath, content: bundleContent, frontmatter: bundleFm };
}

function writeContextToProject(projectPath, bundleContent) {
  // Write vault context to project's .ai-hub directory
  const contextPath = path.join(projectPath, '.ai-hub', 'vault-context.md');
  const dir = path.dirname(contextPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(contextPath, bundleContent, 'utf-8');
  return contextPath;
}

// ─── Exports ──────────────────────────────────────────────

function getVaultHealth() {
  const index = getIndex();
  const byType = {};
  const byUsefulness = { high: 0, medium: 0, low: 0, unrated: 0 };
  const stale = []; // Notes not modified in 90+ days
  const now = Date.now();
  const STALE_MS = 90 * 24 * 60 * 60 * 1000;

  for (const entry of index) {
    // Count by type
    const t = entry.type || 'unknown';
    byType[t] = (byType[t] || 0) + 1;
    // Count by usefulness
    const u = entry.usefulness || 'unrated';
    byUsefulness[u] = (byUsefulness[u] || 0) + 1;
    // Stale check
    if (entry.mtime && (now - entry.mtime) > STALE_MS) {
      stale.push({ path: entry.path, title: entry.title, type: entry.type, daysSinceModified: Math.floor((now - entry.mtime) / 86400000) });
    }
  }
  return {
    total: index.length,
    byType,
    byUsefulness,
    stale,
    indexStats: getIndexStats()
  };
}

module.exports = {
  VAULT_PATH,
  vaultExists,
  readNote,
  writeNote,
  appendToNote,
  listNotes,
  searchNotes,
  getNotesByType,
  getNotesByTag,
  createProjectNote,
  linkResearchToVault,
  getProjectNotes,
  generateContextBundle,
  writeContextToProject,
  getVaultHealth,
  getIndexStats,
  invalidateIndex,
  getAccessStats,
  getWarnings
};
