'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

function buildExplorerSelectArgument(filePath) {
  const target = String(filePath ?? '');
  if (!path.win32.isAbsolute(target)) {
    throw new TypeError('Explorer needs an absolute Windows file path.');
  }
  if (target.includes('"') || target.includes('\0')) {
    throw new TypeError('The file path contains a character Windows cannot use in an Explorer argument.');
  }

  // Explorer expects the /select switch and a separately quoted object path:
  // explorer.exe /select,"D:\\Folder With Spaces\\image.png"
  return `/select,"${target}"`;
}

function revealFileInExplorer(filePath) {
  const argument = buildExplorerSelectArgument(filePath);
  return new Promise<void>((resolve, reject) => {
    const explorer = spawn('explorer.exe', [argument], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
      // Keep the quotes around the object path intact. Explorer parses its own
      // /select syntax and must not receive quotes around the entire switch.
      windowsVerbatimArguments: true,
    });
    explorer.once('error', reject);
    explorer.once('spawn', () => {
      explorer.unref();
      resolve();
    });
  });
}

module.exports = { buildExplorerSelectArgument, revealFileInExplorer };
