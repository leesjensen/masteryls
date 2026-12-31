#!/usr/bin/env node
// Keeps local copies of GitHub repositories up to date.
// First run clones each repo; after that it fetches and resets to the remote branch
// on each repo's interval. Usage: node mirror.js [config.json]
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const configPath = path.resolve(process.argv[2] || 'config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const targetDir = path.resolve(path.dirname(configPath), config.targetDir || 'repos');
const defaultMinutes = config.intervalMinutes ?? 5;

mkdirSync(targetDir, { recursive: true });

function repoDir(repo) {
  // https://github.com/owner/name(.git) -> owner/name
  const name = repo.name || new URL(repo.url).pathname.replace(/^\/|\.git$/g, '');
  return path.join(targetDir, name);
}

function log(repo, message) {
  console.log(`${new Date().toISOString()} [${repo.url}] ${message}`);
}

async function git(args, cwd) {
  const { stdout } = await run('git', args, { cwd, maxBuffer: 10 * 1024 * 1024 });
  return stdout.trim();
}

async function syncRepo(repo) {
  const dir = repoDir(repo);
  const branch = repo.branch || 'main';
  if (!existsSync(path.join(dir, '.git'))) {
    mkdirSync(path.dirname(dir), { recursive: true });
    await git(['clone', '--branch', branch, '--single-branch', repo.url, dir]);
    log(repo, `cloned into ${dir}`);
    return;
  }
  const before = await git(['rev-parse', 'HEAD'], dir);
  await git(['fetch', '--prune', 'origin', branch], dir);
  // A mirror should match the remote exactly, so reset rather than merge.
  await git(['reset', '--hard', `origin/${branch}`], dir);
  const after = await git(['rev-parse', 'HEAD'], dir);
  log(repo, before === after ? 'up to date' : `updated ${before.slice(0, 7)} -> ${after.slice(0, 7)}`);
}

function schedule(repo) {
  const minutes = repo.intervalMinutes ?? defaultMinutes;
  let running = false;
  const tick = async () => {
    if (running) return; // skip if the previous sync is still going
    running = true;
    try {
      await syncRepo(repo);
    } catch (err) {
      // Keep the last good copy on failure (e.g. GitHub is down) and try again next time.
      log(repo, `sync failed: ${err.stderr?.trim() || err.message}`);
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, minutes * 60 * 1000);
  log(repo, `syncing every ${minutes} min`);
}

for (const repo of config.repos || []) schedule(repo);
