import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));





const root = path.resolve(__dirname, '..');
const registryPath = path.join(root, '.development', 'skills', 'registry.json');
const routerPath = path.join(root, '.agents', 'skills', 'preferred-development-router', 'SKILL.md');
const chatgptPath = path.join(root, '.development', 'chatgpt', 'PROJECT-INSTRUCTIONS.md');

test('preferred skills registry contains exactly ten unique preferred skills', () => {
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  assert.equal(registry.skills.length, 10);
  assert.equal(new Set(registry.skills.map((skill) => skill.id)).size, 10);
  assert.ok(registry.skills.every((skill) => skill.priority === 'preferred'));
});

test('every preferred skill has a ChatGPT skill reference and activation guidance', () => {
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  for (const skill of registry.skills) {
    assert.match(skill.chatgpt_skill_uri, /^skills:\/\//, skill.id);
    assert.ok(Array.isArray(skill.activation) && skill.activation.length > 0, skill.id);
  }
});

test('Impeccable reuses the existing local skill instead of a duplicate', () => {
  const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const impeccable = registry.skills.find((skill) => skill.id === 'impeccable');
  assert.equal(impeccable.local_skill_path, '.agents/skills/impeccable/SKILL.md');
  assert.ok(fs.existsSync(path.join(root, impeccable.local_skill_path)));
});

test('router and ChatGPT adapter state the project-scoped enforcement boundary', () => {
  const router = fs.readFileSync(routerPath, 'utf8');
  const adapter = fs.readFileSync(chatgptPath, 'utf8');
  assert.match(router, /cannot intercept arbitrary ChatGPT conversations/i);
  assert.match(adapter, /cannot intercept every unrelated ChatGPT conversation/i);
  assert.match(adapter, /every message in this Project/i);
});
