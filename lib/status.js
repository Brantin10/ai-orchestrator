const fs = require('fs');
const http = require('http');
const { execSync } = require('child_process');
const { PATHS } = require('./launcher');

function isFileAccessible(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function checkProximaHealth() {
  return new Promise((resolve) => {
    const req = http.request({
      hostname: 'localhost',
      port: 3210,
      path: '/v1/models',
      method: 'GET',
      timeout: 3000
    }, (res) => {
      res.on('data', () => {});
      res.on('end', () => resolve('online'));
    });
    req.on('error', () => resolve('offline'));
    req.on('timeout', () => { req.destroy(); resolve('offline'); });
    req.end();
  });
}

function isProcessRunning(name) {
  try {
    const result = execSync(`tasklist /FI "IMAGENAME eq ${name}" /NH`, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 3000
    });
    return result.toLowerCase().includes(name.toLowerCase());
  } catch {
    return false;
  }
}

function isCommandAvailable(cmd) {
  try {
    execSync(`where ${cmd}`, { stdio: 'ignore', timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

async function checkAllStatus() {
  const vault = require('./vault');
  return {
    cursor: isFileAccessible(PATHS.cursor) ? 'ready' : 'not found',
    claude: isFileAccessible(PATHS.claude) ? 'ready' : 'not found',
    chatgpt: isProcessRunning('ChatGPT.exe') ? 'online' : 'offline',
    proxima: await checkProximaHealth(),
    aider: isCommandAvailable('aider') ? 'ready' : 'not found',
    obsidian: vault.vaultExists() ? 'ready' : 'not found'
  };
}

module.exports = { checkAllStatus };
