const { spawn } = require('child_process');
const path = require('path');

const PATHS = {
  cursor: 'C:\\Users\\oliver\\AppData\\Local\\Programs\\cursor\\Cursor.exe',
  claude: 'C:\\Users\\oliver\\AppData\\Local\\Packages\\Claude_pzs8sxrjxfjjc\\LocalCache\\Roaming\\Claude\\claude-code\\2.1.51\\claude.exe',
  proxima: path.join('C:', 'Users', 'oliver', 'Desktop', 'Proxima'),
  node: 'node'
};

function launchTool(tool, projectPath) {
  try {
    switch (tool) {
      case 'cursor':
        spawn(PATHS.cursor, [projectPath], { detached: true, stdio: 'ignore' }).unref();
        return { success: true, message: `Cursor opened: ${projectPath}` };

      case 'claude':
        // Open a new terminal with Claude Code in the project directory
        spawn('cmd.exe', ['/c', 'start', 'cmd', '/k', `cd /d "${projectPath}" && "${PATHS.claude}"`], {
          detached: true,
          stdio: 'ignore',
          shell: true
        }).unref();
        return { success: true, message: `Claude Code started in: ${projectPath}` };

      case 'chatgpt':
        // Launch ChatGPT Desktop (Windows Store app)
        spawn('cmd.exe', ['/c', 'start', 'shell:AppsFolder\\OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!App'], {
          detached: true,
          stdio: 'ignore',
          shell: true
        }).unref();
        return { success: true, message: 'ChatGPT Desktop launching...' };

      case 'proxima':
        spawn('cmd.exe', ['/c', 'start', 'cmd', '/k', `cd /d "${PATHS.proxima}" && npm start`], {
          detached: true,
          stdio: 'ignore',
          shell: true
        }).unref();
        return { success: true, message: 'Proxima starting...' };

      case 'aider':
        spawn('cmd.exe', ['/c', 'start', 'cmd', '/k', `cd /d "${projectPath}" && aider`], {
          detached: true,
          stdio: 'ignore',
          shell: true
        }).unref();
        return { success: true, message: `Aider started in: ${projectPath}` };

      default:
        return { success: false, message: `Unknown tool: ${tool}` };
    }
  } catch (err) {
    return { success: false, message: err.message };
  }
}

module.exports = { launchTool, PATHS };
