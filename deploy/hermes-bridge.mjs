#!/usr/bin/env node
/**
 * perfelyniX's <-> Hermes Agent HTTP Bridge (Port 3100)
 * Deploy inside InstaBox SSH: ssh -p 2222 ibssh_rzfh43jt57ui7v47hvye5xh62y@ssh.instabox.sh
 * Supports dynamic model switching across Bansos.Gratis, Dahl, MegaSeek, and Gemini.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.HERMES_BRIDGE_PORT || 3100);
const SECRET = process.env.HERMES_BRIDGE_SECRET?.trim() || '';
const HERMES_DIR = path.join(os.homedir(), '.hermes');
const HERMES_ENV_PATH = path.join(HERMES_DIR, '.env');
const SKILLS_DIR = path.join(HERMES_DIR, 'skills');
const APP_DIR = process.env.PERFELYNIX_APP_DIR || process.cwd();

const AVAILABLE_MODELS = [
  'claude-fable-5.2',
  'gpt-6.2-astra',
  'glm-5.4',
  'kimi-k3.1-pro',
  'qwen4-max',
  'deepseek-v4.1-flash-1017',
  'zai-org/GLM-5.3-Flash',
  'deepseek-ai/DeepSeek-V4-Flash-0731',
  'MiniMaxAI/MiniMax-M2.7',
  'deepseek-v4.1-flash',
];

let activeHermesModel = process.env.HERMES_MODEL?.trim() || 'claude-fable-5.2';

function resolveUpstreamForModel(modelId) {
  const bansosModels = new Set([
    'claude-fable-5.2',
    'gpt-6.2-astra',
    'glm-5.4',
    'kimi-k3.1-pro',
    'qwen4-max',
    'deepseek-v4.1-flash-1017',
  ]);
  if (bansosModels.has(modelId)) {
    const key = process.env.BANSOS_API_KEY?.trim() || process.env.BANSOS_API_KEY_2?.trim() || '';
    if (key) {
      return {
        baseUrl: (process.env.BANSOS_BASE_URL || 'https://bansos.gratis/v1').replace(/\/+$/, ''),
        apiKey: key,
      };
    }
  }
  if (modelId === 'deepseek-v4.1-flash' && process.env.MEGASEEK_API_KEY?.trim()) {
    return {
      baseUrl: (process.env.MEGASEEK_BASE_URL || 'https://api.megaseek.dev/v1').replace(/\/+$/, ''),
      apiKey: process.env.MEGASEEK_API_KEY.trim(),
    };
  }
  return {
    baseUrl: (process.env.DAHL_BASE_URL || 'https://inference.dahl.global/v1').replace(/\/+$/, ''),
    apiKey: process.env.DAHL_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim() || '',
  };
}

function persistHermesModelEnv(nextModel) {
  try {
    fs.mkdirSync(HERMES_DIR, { recursive: true });
    const upstream = resolveUpstreamForModel(nextModel);
    const existingLines = fs.existsSync(HERMES_ENV_PATH)
      ? fs.readFileSync(HERMES_ENV_PATH, 'utf8').split(/\r?\n/)
      : [];
    const filtered = existingLines.filter(
      (line) =>
        line.trim() &&
        !line.startsWith('HERMES_MODEL=') &&
        !line.startsWith('OPENAI_BASE_URL=') &&
        !line.startsWith('OPENAI_API_KEY=')
    );
    filtered.push(`HERMES_MODEL=${nextModel}`);
    filtered.push(`OPENAI_BASE_URL=${upstream.baseUrl}`);
    if (upstream.apiKey) {
      filtered.push(`OPENAI_API_KEY=${upstream.apiKey}`);
    }
    fs.writeFileSync(HERMES_ENV_PATH, `${filtered.join('\n')}\n`, { mode: 0o600 });
  } catch {
    // non-fatal
  }
}

function verifyBearer(authHeader) {
  if (!SECRET) return false;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const incoming = Buffer.from(authHeader.slice(7).trim(), 'utf8');
  const expected = Buffer.from(SECRET, 'utf8');
  if (incoming.length !== expected.length) return false;
  return crypto.timingSafeEqual(incoming, expected);
}

function listInstalledSkills() {
  try {
    if (!fs.existsSync(SKILLS_DIR)) return [];
    return fs
      .readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() || d.name.endsWith('.md'))
      .map((d) => d.name);
  } catch {
    return [];
  }
}

async function getDiskFree() {
  try {
    const { stdout } = await execFileAsync('df', ['-h', APP_DIR]);
    const line = stdout.trim().split('\n')[1] || '';
    const cols = line.trim().split(/\s+/);
    return cols[3] ? `${cols[3]} free (${cols[4] || ''})` : undefined;
  } catch {
    return undefined;
  }
}

async function isHermesRunning() {
  try {
    await execFileAsync('pgrep', ['-f', 'hermes']);
    return true;
  } catch {
    return false;
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    const [hermesActive, diskFree] = await Promise.all([isHermesRunning(), getDiskFree()]);
    return sendJson(res, 200, {
      ok: true,
      node: process.env.VPS_NODE_NAME || os.hostname(),
      hermesActive,
      activeModel: activeHermesModel,
      availableModels: AVAILABLE_MODELS,
      skills: listInstalledSkills(),
      diskFree,
      checkedAt: new Date().toISOString(),
    });
  }

  if (!verifyBearer(req.headers.authorization)) {
    return sendJson(res, 401, {
      error: SECRET
        ? 'Unauthorized bridge request.'
        : 'HERMES_BRIDGE_SECRET is not set on this VPS bridge.',
    });
  }

  if (req.method === 'GET' && url.pathname === '/models') {
    return sendJson(res, 200, {
      activeModel: activeHermesModel,
      availableModels: AVAILABLE_MODELS,
    });
  }

  if (req.method === 'POST' && url.pathname === '/models/select') {
    try {
      const body = await readJsonBody(req);
      const requested = typeof body.model === 'string' ? body.model.trim() : '';
      if (!AVAILABLE_MODELS.includes(requested)) {
        return sendJson(res, 400, { error: 'Unsupported Hermes model identifier.' });
      }
      activeHermesModel = requested;
      persistHermesModelEnv(requested);
      return sendJson(res, 200, {
        ok: true,
        activeModel: activeHermesModel,
        availableModels: AVAILABLE_MODELS,
      });
    } catch (err) {
      return sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid request' });
    }
  }

  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    try {
      const body = await readJsonBody(req);
      const targetModel =
        typeof body.model === 'string' && AVAILABLE_MODELS.includes(body.model.trim())
          ? body.model.trim()
          : activeHermesModel;
      const upstream = resolveUpstreamForModel(targetModel);
      if (!upstream.apiKey) {
        return sendJson(res, 503, { error: `Upstream API key missing for ${targetModel}` });
      }
      const upstreamResp = await fetch(`${upstream.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstream.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...body,
          model: targetModel,
        }),
      });
      res.writeHead(upstreamResp.status, {
        'Content-Type': upstreamResp.headers.get('content-type') || 'application/json; charset=utf-8',
      });
      if (!upstreamResp.body) {
        return res.end(await upstreamResp.text());
      }
      const reader = upstreamResp.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      return res.end();
    } catch (err) {
      return sendJson(res, 502, {
        error: err instanceof Error ? err.message : 'Hermes upstream completion failed.',
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/skills/install') {
    try {
      const body = await readJsonBody(req);
      const skill = typeof body.skill === 'string' ? body.skill.trim() : '';
      if (!/^[a-zA-Z0-9_/@.-]{2,80}$/.test(skill)) {
        return sendJson(res, 400, { error: 'Invalid Hermes skill identifier.' });
      }
      const { stdout, stderr } = await execFileAsync('hermes', ['skills', 'install', skill], {
        cwd: APP_DIR,
        timeout: 25000,
      });
      return sendJson(res, 200, {
        ok: true,
        skill,
        output: (stdout || stderr || 'Installed').trim().slice(0, 1500),
        skills: listInstalledSkills(),
      });
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to install Hermes skill.',
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/website/task') {
    try {
      const body = await readJsonBody(req);
      const task = typeof body.task === 'string' ? body.task.trim() : '';
      if (!task) {
        return sendJson(res, 400, { error: 'Task instruction is required.' });
      }
      const { stdout, stderr } = await execFileAsync(
        'hermes',
        ['chat', '--quiet', '--query', `[Website Ops in ${APP_DIR}]: ${task.slice(0, 1600)}`],
        {
          cwd: APP_DIR,
          timeout: 40000,
        }
      );
      return sendJson(res, 200, {
        ok: true,
        output: (stdout || stderr || 'Task completed').trim().slice(0, 4000),
      });
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Failed to execute Hermes task.',
      });
    }
  }

  if (req.method === 'POST' && url.pathname === '/terminal/exec') {
    try {
      const body = await readJsonBody(req);
      const bin = typeof body.bin === 'string' ? body.bin.trim() : '';
      const args = Array.isArray(body.args)
        ? body.args.filter((a) => typeof a === 'string' && !/[;&|`$<>\\]/.test(a))
        : [];
      const ALLOWED_BINS = new Set(['pwd', 'whoami', 'uname', 'uptime', 'df', 'ls', 'node', 'npm', 'git', 'hermes', 'npx']);
      if (!ALLOWED_BINS.has(bin)) {
        return sendJson(res, 400, { error: 'Command binary is not allowlisted.' });
      }
      const { stdout, stderr } = await execFileAsync(bin, args, {
        cwd: APP_DIR,
        timeout: 30000,
      });
      return sendJson(res, 200, {
        ok: true,
        output: (stdout || stderr || 'Command finished with empty output.').trim().slice(0, 6000),
      });
    } catch (err) {
      return sendJson(res, 500, {
        error: err instanceof Error ? err.message : 'Terminal execution failed.',
      });
    }
  }

  return sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Hermes bridge listening on http://0.0.0.0:${PORT} (active model: ${activeHermesModel})`);
});
