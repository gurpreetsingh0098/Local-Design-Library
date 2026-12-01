import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Folio Manager validates source without rebuilding committed UI assets on the user machine', async () => {
  const manager = await readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8');
  const packageJson = JSON.parse(await readFile(path.join(projectRoot, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const updateStart = manager.indexOf('Result UpdateFromGitHub()');
  const updateEnd = manager.indexOf('\nvoid Notify(', updateStart);
  assert.ok(updateStart >= 0 && updateEnd > updateStart, 'update routine should be present');
  const updateRoutine = manager.slice(updateStart, updateEnd);

  assert.match(updateRoutine, /RunNpm\(L"run check:update"/);
  assert.doesNotMatch(updateRoutine, /RunNpm\(L"run check"/);
  assert.doesNotMatch(updateRoutine, /static\/ui|RunGit.*L"status".*static/);
  assert.equal(packageJson.scripts['check:update'], 'npm run typecheck && npm test');
  const windowsRuntime = await readFile(path.join(projectRoot, 'tests/windows-runtime.test.ts'), 'utf8');
  assert.doesNotMatch(windowsRuntime, /Explorer|explorer|open-location/);
});

test('Folio Manager update subprocesses are anchored to the configured checkout, not the shell current directory', async () => {
  const manager = await readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8');
  assert.match(manager, /RunCommand\(executable, commandLine, g_settings\.projectRoot, timeoutMs, environment\)/);
  assert.match(manager, /RunCommand\(shell, commandLine, g_settings\.projectRoot, timeoutMs\)/);
  assert.match(manager, /Log\(L"Started Folio launcher PID "[\s\S]*?g_settings\.projectRoot\)/);
});

test('Folio Manager reports the actual project-folder validation failure and path', async () => {
  const manager = await readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8');
  assert.match(manager, /std::wstring ProjectFolderProblem\(/);
  assert.match(manager, /Start\.bat is missing\./);
  assert.match(manager, /server\.ts is missing\./);
  assert.match(manager, /package\.json is missing\./);
  assert.match(manager, /FileExists\(Join\(path, L"server\.ts"\)\)/);
  assert.doesNotMatch(manager, /server\.js/);
  assert.match(manager, /The \.git directory or worktree file is missing\./);
  assert.match(manager, /Path: /);
});

test('Folio Manager recognizes the current TypeScript checkout layout', async () => {
  const [manager, server] = await Promise.all([
    readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8'),
    readFile(path.join(projectRoot, 'server.ts'), 'utf8'),
  ]);
  assert.ok(server.length > 0, 'server.ts must exist at the repository root');
  assert.match(manager, /FileExists\(Join\(path, L"server\.ts"\)\)/);
  assert.doesNotMatch(manager, /server\.js/);
});

test('Folio Manager confirms project-folder settings are saved and readable before claiming success', async () => {
  const manager = await readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8');
  const start = manager.indexOf('void ChangeProjectFolder()');
  const end = manager.indexOf('\nvoid RunStartAction()', start);
  assert.ok(start >= 0 && end > start);
  const changeFolder = manager.slice(start, end);
  assert.match(changeFolder, /if \(!SaveSettings\(\)\)/);
  assert.match(changeFolder, /ReadTextUtf8\(g_settingsPath, savedSettings\)/);
  assert.match(changeFolder, /Project folder saved and verified:/);
  assert.match(changeFolder, /g_settings\.projectRoot = previousRoot/);
});

test('Windows CI runs the exact update-validation command before allowing a Folio release', async () => {
  const workflow = await readFile(path.join(projectRoot, '.github/workflows/runtime-smoke.yml'), 'utf8');
  const windowsJob = workflow.slice(workflow.indexOf('  windows:'));
  const install = windowsJob.indexOf('run: npm ci');
  const validate = windowsJob.indexOf('run: npm run check:update');
  const buildUi = windowsJob.indexOf('name: Verify the committed React UI bundle');
  const explorerIntegration = /FOLIO_RUN_EXPLORER_INTEGRATION|windows-explorer|Explorer/i.test(windowsJob);

  assert.ok(install >= 0 && validate > install, 'Windows CI installs dependencies before running the updater validation');
  assert.ok(validate > buildUi, 'Windows updater validation runs after the generated UI build');
  assert.equal(explorerIntegration, false, 'Windows CI no longer runs an Explorer integration step');
});

test('Folio Manager points users to full logs instead of putting truncated compiler output in the tray toast', async () => {
  const manager = await readFile(path.join(projectRoot, 'tools/FolioManager/FolioManager.cpp'), 'utf8');
  const updateStart = manager.indexOf('Result UpdateFromGitHub()');
  const updateEnd = manager.indexOf('\nvoid Notify(', updateStart);
  const updateRoutine = manager.slice(updateStart, updateEnd);

  assert.match(updateRoutine, /Update validation failed \(exit code /);
  assert.match(updateRoutine, /Dependency installation failed \(exit code /);
  assert.match(updateRoutine, /View Logs for the full npm output/);
  assert.match(manager, /g_logPath = Join\(Join\(g_installDir, L"logs"\), L"manager\.log"\)/);
});
