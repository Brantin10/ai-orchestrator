# Orchestrator

> Electron desktop control tower for managing multi-AI development workflows across projects.

Orchestrator is a frameless desktop app that acts as a central hub when working with multiple AI coding tools simultaneously. It scaffolds projects with a shared `.ai-hub/` context layer, lets you dispatch phases to Claude Code or Cursor, run AI-assisted research via a local gateway, and sync notes to an Obsidian vault — all from one persistent dashboard.

> Demo: _add a screenshot or clip here_

## Highlights

- **Multi-tool launcher** — one-click launch of Claude Code, Cursor, ChatGPT Desktop, Aider, or Proxima into any project directory; launch status is polled live so you can see what's online
- **`.ai-hub/` project layer** — every scaffolded project gets a structured context directory (`brief.md`, `plan.md`, `tasks.md`, `log.md`, `handoff.md`) that all AI tools read from a shared source of truth
- **Phase manager** — parses phases from a `plan.md`, tracks `pending / in_progress / completed` state in `phases.json`, and dispatches the active phase as a prompt directly into Claude Code or Cursor
- **AI research pipeline** — sends natural-language queries to ChatGPT or Perplexity via the Proxima gateway, extracts structured JSON, and saves results to the project's `research/` directory; findings sync back to the Obsidian vault
- **REST API on port 3211** — Express server exposes all project/phase/vault operations over HTTP so external scripts or agents can integrate without going through Electron IPC
- **Obsidian vault bridge** — reads and writes project notes, patterns, and research summaries to a local Obsidian DevVault using `gray-matter` for frontmatter parsing

## How it works

```
Project dashboard (renderer/app.js)
        │
        │  Electron contextBridge (preload.js)
        ▼
main.js IPC handlers
        │
        ├── lib/project.js      scaffold .ai-hub/ + CLAUDE.md + git init
        ├── lib/launcher.js     spawn Claude Code / Cursor / ChatGPT
        ├── lib/status.js       poll tool availability + Proxima health
        ├── lib/vault.js        read/write/search Obsidian notes
        └── lib/api-server.js   REST API (port 3211) for external integrations
                │
                └── Proxima AI gateway (port 3210)
                        ├── ChatGPT
                        └── Perplexity
```

When you create a project, Orchestrator scaffolds the directory, generates a context-aware `CLAUDE.md`, and registers a linked note in the vault. From there you write a brief, generate a plan with AI, then dispatch phases one at a time to whichever coding tool you want — Claude Code gets the prompt piped into a terminal, Cursor gets it written to `current-phase.md` and opened in the editor. AI usage is tracked per project in `.ai-hub/usage.json`.

## Tech stack

- **Runtime**: Electron 35 + Node.js
- **UI**: Vanilla HTML/CSS/JS (`renderer/`)
- **API server**: Express 5 + CORS
- **Vault parsing**: gray-matter (YAML frontmatter)
- **AI gateway**: Proxima (local, port 3210) — routes to ChatGPT and Perplexity

## Getting started

```bash
git clone https://github.com/Brantin10/Orchestrator.git
cd Orchestrator
npm install
npm start
```

Requires:
- Node.js 18+
- Proxima running on `localhost:3210` for AI features (optional — the dashboard works without it)
- Claude Code and/or Cursor installed locally for the launch buttons to be functional

## Project status

Early prototype / baseline build. The core project dashboard, `.ai-hub/` scaffolding, phase manager, tool launcher, and REST API are all working. The UI renderer and vault integration are functional but rough around the edges. This is an honest v0 — built to validate the workflow before polishing the surface.
