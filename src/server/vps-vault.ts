import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { checkStorageQuota, DEFAULT_USER_SETTINGS, formatMcpServerId, MCP_TOOL_CATALOG } from '../lib/perplexity-utils';

const execFileAsync = promisify(execFile);
import type {
  ArtifactItem,
  AutomationItem,
  ConnectorId,
  CustomMcpServerItem,
  McpToolInfo,
  PlanTier,
  PluginConnectionState,
  ProjectItem,
  SessionThread,
  StorageQuotaStatus,
  TeammateItem,
  UserSettingsProfile,
} from '../types/perplexity';

export interface StoredCustomMcpServer {
  id: string;
  name: string;
  endpointUrl: string;
  transport: 'http' | 'sse';
  enabled: boolean;
  encryptedToken?: string;
  connected?: boolean;
  statusText?: string;
  latencyMs?: number;
  lastTestedAt?: string;
  tools: McpToolInfo[];
}

export interface StoredPluginConfig {
  id: string;
  enabled: boolean;
  customEndpoint?: string;
  encryptedToken?: string;
  connected?: boolean;
  statusText?: string;
  latencyMs?: number;
  lastTestedAt?: string;
}

export interface WorkspaceSnapshot {
  sessions: SessionThread[];
  projects: ProjectItem[];
  teammates: TeammateItem[];
  automations: AutomationItem[];
  updatedAt: string;
}

interface UserMeta {
  uid: string;
  plan: PlanTier;
  guestChatCount?: number;
  updatedAt: string;
}

let testOverrideRootDir: string | null = null;

export function setVpsDataDirForTest(dir: string | null): void {
  testOverrideRootDir = dir;
}

export function getVpsRootDir(): string {
  const configured = testOverrideRootDir || process.env.VPS_DATA_DIR?.trim();
  return path.resolve(configured || path.join(process.cwd(), '.vps-data'));
}

export function getVpsNodeLabel(): string {
  return process.env.VPS_NODE_NAME?.trim() || 'Managed Cloud Vault';
}

function getSecretKey(): Buffer {
  const raw =
    process.env.SESSION_SECRET ||
    crypto.createHash('sha256').update(process.cwd() + '_pplx_vault').digest('hex');
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptPluginToken(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getSecretKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptPluginToken(ciphertext: string | undefined): string | undefined {
  if (!ciphertext) return undefined;
  try {
    const [ivB64, tagB64, encB64] = ciphertext.split('.');
    if (!ivB64 || !tagB64 || !encB64) return undefined;
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const enc = Buffer.from(encB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getSecretKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return undefined;
  }
}

export function resolveSafeUserDir(uid: string): string {
  const cleaned = uid.trim();
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(cleaned)) {
    throw new Error('Invalid user vault identifier.');
  }
  const usersRoot = path.resolve(getVpsRootDir(), 'users');
  const rootWithSep = usersRoot.endsWith(path.sep) ? usersRoot : `${usersRoot}${path.sep}`;
  const target = path.resolve(usersRoot, cleaned);
  if (!target.startsWith(rootWithSep)) {
    throw new Error('Vault path traversal rejected.');
  }
  fs.mkdirSync(target, { recursive: true });
  return target;
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function getUserVaultPlan(uid: string, fallbackPlan: PlanTier = 'free'): PlanTier {
  try {
    const dir = resolveSafeUserDir(uid);
    const meta = readJsonFile<UserMeta | null>(path.join(dir, 'meta.json'), null);
    if (meta && ['free', 'pro', 'max'].includes(meta.plan)) {
      return meta.plan;
    }
  } catch {
    // fallback
  }
  return fallbackPlan;
}

export function setUserVaultPlan(uid: string, plan: PlanTier): PlanTier {
  const dir = resolveSafeUserDir(uid);
  const existing = readJsonFile<UserMeta | null>(path.join(dir, 'meta.json'), null);
  writeJsonFile(path.join(dir, 'meta.json'), {
    uid,
    plan,
    ...(typeof existing?.guestChatCount === 'number' ? { guestChatCount: existing.guestChatCount } : {}),
    updatedAt: new Date().toISOString(),
  } satisfies UserMeta);
  return plan;
}

export function getGuestChatCount(uid: string): number {
  try {
    const dir = resolveSafeUserDir(uid);
    const meta = readJsonFile<UserMeta | null>(path.join(dir, 'meta.json'), null);
    return Math.max(0, Number(meta?.guestChatCount || 0));
  } catch {
    return 0;
  }
}

export function incrementGuestChatCount(uid: string): number {
  const dir = resolveSafeUserDir(uid);
  const existing = readJsonFile<UserMeta | null>(path.join(dir, 'meta.json'), null);
  const nextCount = Math.max(0, Number(existing?.guestChatCount || 0)) + 1;
  writeJsonFile(path.join(dir, 'meta.json'), {
    uid,
    plan: existing?.plan || 'free',
    guestChatCount: nextCount,
    updatedAt: new Date().toISOString(),
  } satisfies UserMeta);
  return nextCount;
}

export function listUserArtifacts(uid: string): ArtifactItem[] {
  const dir = resolveSafeUserDir(uid);
  const raw = readJsonFile<ArtifactItem[]>(path.join(dir, 'artifacts.json'), []);
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => ({
    ...item,
    sizeBytes:
      typeof item.sizeBytes === 'number'
        ? item.sizeBytes
        : Buffer.byteLength(item.content || '', 'utf8'),
  }));
}

export function computeArtifactsUsedBytes(artifacts: ArtifactItem[]): number {
  return artifacts.reduce((sum, item) => {
    const size =
      typeof item.sizeBytes === 'number'
        ? item.sizeBytes
        : Buffer.byteLength(item.content || '', 'utf8');
    return sum + Math.max(0, size);
  }, 0);
}

export function getUserStorageStatus(uid: string, plan: PlanTier): StorageQuotaStatus {
  const artifacts = listUserArtifacts(uid);
  const usedBytes = computeArtifactsUsedBytes(artifacts);
  const quota = checkStorageQuota(usedBytes, 0, plan);
  return {
    plan,
    usedBytes: quota.usedBytes,
    quotaBytes: quota.quotaBytes,
    remainingBytes: quota.remainingBytes,
    percentUsed: quota.percentUsed,
    artifactsCount: artifacts.length,
    vpsNode: getVpsNodeLabel(),
  };
}

export function saveUserArtifactWithQuota(
  uid: string,
  plan: PlanTier,
  input: {
    id?: string;
    title: string;
    kind: ArtifactItem['kind'];
    content: string;
    sizeBytes?: number;
    sessionId?: string;
  }
):
  | { ok: true; artifact: ArtifactItem; storage: StorageQuotaStatus }
  | { ok: false; code: 'QUOTA_EXCEEDED'; message: string; storage: StorageQuotaStatus } {
  const dir = resolveSafeUserDir(uid);
  const existing = listUserArtifacts(uid);
  const targetId = (input.id || `art-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`).slice(0, 120);

  const otherArtifacts = existing.filter((a) => a.id !== targetId);
  const otherUsedBytes = computeArtifactsUsedBytes(otherArtifacts);
  const contentBytes = Buffer.byteLength(input.content || '', 'utf8');
  const declaredBytes =
    typeof input.sizeBytes === 'number' && Number.isFinite(input.sizeBytes)
      ? Math.max(contentBytes, Math.round(input.sizeBytes))
      : contentBytes;

  const check = checkStorageQuota(otherUsedBytes, declaredBytes, plan);
  if (!check.allowed) {
    return {
      ok: false,
      code: 'QUOTA_EXCEEDED',
      message:
        'Penyimpanan Cloud 512 MB penuh. Hapus artifact lama terlebih dahulu atau upgrade plan untuk kapasitas lebih besar.',
      storage: getUserStorageStatus(uid, plan),
    };
  }

  const now = new Date().toISOString();
  const artifact: ArtifactItem = {
    id: targetId,
    title: input.title.trim().slice(0, 180) || 'Untitled Artifact',
    kind: input.kind,
    content: input.content,
    sizeBytes: declaredBytes,
    ...(input.sessionId ? { sessionId: input.sessionId.slice(0, 120) } : {}),
    createdAt: existing.find((a) => a.id === targetId)?.createdAt || now,
    updatedAt: now,
  };

  const next = [artifact, ...otherArtifacts];
  writeJsonFile(path.join(dir, 'artifacts.json'), next);
  return {
    ok: true,
    artifact,
    storage: getUserStorageStatus(uid, plan),
  };
}

export function deleteUserArtifact(
  uid: string,
  plan: PlanTier,
  artifactId: string
): { deleted: boolean; storage: StorageQuotaStatus } {
  const dir = resolveSafeUserDir(uid);
  const existing = listUserArtifacts(uid);
  const next = existing.filter((a) => a.id !== artifactId);
  const deleted = next.length !== existing.length;
  if (deleted) {
    writeJsonFile(path.join(dir, 'artifacts.json'), next);
  }
  return {
    deleted,
    storage: getUserStorageStatus(uid, plan),
  };
}

export function loadUserPluginConfigs(uid: string): Record<string, StoredPluginConfig> {
  const dir = resolveSafeUserDir(uid);
  return readJsonFile<Record<string, StoredPluginConfig>>(path.join(dir, 'plugins.json'), {});
}

export function saveUserPluginConfig(
  uid: string,
  pluginId: string,
  patch: Partial<StoredPluginConfig> & { plainToken?: string }
): StoredPluginConfig {
  const dir = resolveSafeUserDir(uid);
  const all = loadUserPluginConfigs(uid);
  const current: StoredPluginConfig = all[pluginId] || {
    id: pluginId,
    enabled: pluginId === 'web' || pluginId === 'academic' || pluginId === 'code',
  };

  const nextEncrypted =
    patch.plainToken !== undefined
      ? patch.plainToken.trim()
        ? encryptPluginToken(patch.plainToken.trim())
        : undefined
      : current.encryptedToken;

  const updated: StoredPluginConfig = {
    ...current,
    ...patch,
    id: pluginId,
    encryptedToken: nextEncrypted,
  };
  delete (updated as Partial<StoredPluginConfig> & { plainToken?: string }).plainToken;

  all[pluginId] = updated;
  writeJsonFile(path.join(dir, 'plugins.json'), all);
  return updated;
}

export function sanitizePluginConfigForClient(
  id: string,
  name: string,
  endpointLabel: string,
  stored?: StoredPluginConfig
): PluginConnectionState {
  const catalog = MCP_TOOL_CATALOG[id as ConnectorId];
  return {
    id,
    name,
    connected: stored?.connected ?? false,
    statusText: stored?.statusText || 'Ready to connect',
    endpointLabel,
    customEndpoint: stored?.customEndpoint,
    hasSecretToken: Boolean(stored?.encryptedToken),
    latencyMs: stored?.latencyMs,
    lastTestedAt: stored?.lastTestedAt,
    tools: catalog ? catalog.tools.map((toolName) => ({ name: toolName })) : undefined,
  };
}

export function loadCustomMcpServers(uid: string): StoredCustomMcpServer[] {
  const dir = resolveSafeUserDir(uid);
  const list = readJsonFile<StoredCustomMcpServer[]>(path.join(dir, 'mcp_servers.json'), []);
  return Array.isArray(list) ? list : [];
}

export function saveCustomMcpServer(
  uid: string,
  input: {
    id?: string;
    name: string;
    endpointUrl: string;
    transport?: 'http' | 'sse';
    enabled?: boolean;
    plainToken?: string;
    connected?: boolean;
    statusText?: string;
    latencyMs?: number;
    lastTestedAt?: string;
    tools?: McpToolInfo[];
  }
): StoredCustomMcpServer {
  const dir = resolveSafeUserDir(uid);
  const existing = loadCustomMcpServers(uid);
  const cleanName = input.name.trim().slice(0, 64) || 'Custom MCP Server';
  const targetId =
    input.id?.trim().slice(0, 64) ||
    `${formatMcpServerId(cleanName)}-${crypto.randomBytes(2).toString('hex')}`;
  const current = existing.find((s) => s.id === targetId);

  const nextEncrypted =
    input.plainToken !== undefined
      ? input.plainToken.trim()
        ? encryptPluginToken(input.plainToken.trim())
        : undefined
      : current?.encryptedToken;

  const saved: StoredCustomMcpServer = {
    id: targetId,
    name: cleanName,
    endpointUrl: input.endpointUrl.trim(),
    transport: input.transport === 'sse' ? 'sse' : 'http',
    enabled: typeof input.enabled === 'boolean' ? input.enabled : current?.enabled ?? true,
    encryptedToken: nextEncrypted,
    connected: input.connected ?? current?.connected ?? false,
    statusText: input.statusText ?? current?.statusText ?? 'Pending handshake',
    latencyMs: input.latencyMs ?? current?.latencyMs,
    lastTestedAt: input.lastTestedAt ?? current?.lastTestedAt,
    tools: Array.isArray(input.tools) ? input.tools.slice(0, 24) : current?.tools || [],
  };

  const next = [saved, ...existing.filter((s) => s.id !== targetId)].slice(0, 32);
  writeJsonFile(path.join(dir, 'mcp_servers.json'), next);
  return saved;
}

export function toggleCustomMcpServer(
  uid: string,
  id: string,
  enabled: boolean
): StoredCustomMcpServer | null {
  const dir = resolveSafeUserDir(uid);
  const existing = loadCustomMcpServers(uid);
  const idx = existing.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const updated: StoredCustomMcpServer = { ...existing[idx], enabled };
  existing[idx] = updated;
  writeJsonFile(path.join(dir, 'mcp_servers.json'), existing);
  return updated;
}

export function updateCustomMcpServerStatus(
  uid: string,
  id: string,
  patch: Partial<Pick<StoredCustomMcpServer, 'connected' | 'statusText' | 'latencyMs' | 'lastTestedAt' | 'tools'>>
): StoredCustomMcpServer | null {
  const dir = resolveSafeUserDir(uid);
  const existing = loadCustomMcpServers(uid);
  const idx = existing.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  const updated: StoredCustomMcpServer = {
    ...existing[idx],
    ...patch,
    tools: Array.isArray(patch.tools) ? patch.tools.slice(0, 24) : existing[idx].tools || [],
  };
  existing[idx] = updated;
  writeJsonFile(path.join(dir, 'mcp_servers.json'), existing);
  return updated;
}

export function deleteCustomMcpServer(uid: string, id: string): boolean {
  const dir = resolveSafeUserDir(uid);
  const existing = loadCustomMcpServers(uid);
  const next = existing.filter((s) => s.id !== id);
  if (next.length === existing.length) return false;
  writeJsonFile(path.join(dir, 'mcp_servers.json'), next);
  return true;
}

export function sanitizeCustomMcpServerForClient(
  stored: StoredCustomMcpServer
): CustomMcpServerItem {
  return {
    id: stored.id,
    name: stored.name,
    endpointUrl: stored.endpointUrl,
    transport: stored.transport,
    enabled: stored.enabled,
    hasSecretToken: Boolean(stored.encryptedToken),
    connected: stored.connected,
    statusText: stored.statusText,
    latencyMs: stored.latencyMs,
    lastTestedAt: stored.lastTestedAt,
    tools: stored.tools || [],
  };
}

export function loadUserWorkspaceSnapshot(uid: string): WorkspaceSnapshot {
  const dir = resolveSafeUserDir(uid);
  return readJsonFile<WorkspaceSnapshot>(path.join(dir, 'workspace.json'), {
    sessions: [],
    projects: [],
    teammates: [],
    automations: [],
    updatedAt: new Date(0).toISOString(),
  });
}

export function saveUserWorkspaceSnapshot(
  uid: string,
  snapshot: Partial<Omit<WorkspaceSnapshot, 'updatedAt'>>
): WorkspaceSnapshot {
  const dir = resolveSafeUserDir(uid);
  const current = loadUserWorkspaceSnapshot(uid);
  const sanitizeSessions = (raw: SessionThread[]): SessionThread[] =>
    raw
      .filter((s) => !s.incognito)
      .slice(0, 100)
      .map((s) => ({
        ...s,
        messages: Array.isArray(s.messages)
          ? s.messages.map((m) => ({
              ...m,
              attachments: m.attachments?.map(({ base64Data: _b64, ...rest }) => rest),
            }))
          : [],
      }));

  const next: WorkspaceSnapshot = {
    sessions: Array.isArray(snapshot.sessions)
      ? sanitizeSessions(snapshot.sessions)
      : current.sessions,
    projects: Array.isArray(snapshot.projects) ? snapshot.projects.slice(0, 80) : current.projects,
    teammates: Array.isArray(snapshot.teammates) ? snapshot.teammates.slice(0, 80) : current.teammates,
    automations: Array.isArray(snapshot.automations)
      ? snapshot.automations.slice(0, 80)
      : current.automations,
    updatedAt: new Date().toISOString(),
  };
  writeJsonFile(path.join(dir, 'workspace.json'), next);
  return next;
}

export function loadUserSettings(uid: string): UserSettingsProfile {
  try {
    const dir = resolveSafeUserDir(uid);
    const saved = readJsonFile<Partial<UserSettingsProfile>>(path.join(dir, 'settings.json'), {});
    return {
      ...DEFAULT_USER_SETTINGS,
      ...saved,
    };
  } catch {
    return { ...DEFAULT_USER_SETTINGS };
  }
}

export function saveUserSettings(
  uid: string,
  patch: Partial<UserSettingsProfile>
): UserSettingsProfile {
  const dir = resolveSafeUserDir(uid);
  const current = loadUserSettings(uid);
  const next: UserSettingsProfile = {
    displayName:
      typeof patch.displayName === 'string'
        ? patch.displayName.trim().slice(0, 80)
        : current.displayName,
    username:
      typeof patch.username === 'string'
        ? patch.username
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_.-]/g, '')
            .slice(0, 40)
        : current.username,
    theme:
      patch.theme && ['system', 'light', 'dark'].includes(patch.theme)
        ? patch.theme
        : current.theme,
    language:
      typeof patch.language === 'string' && patch.language.trim()
        ? patch.language.trim().slice(0, 40)
        : current.language,
    answerFont:
      patch.answerFont && ['sans', 'serif'].includes(patch.answerFont)
        ? patch.answerFont
        : current.answerFont,
    autosuggest:
      typeof patch.autosuggest === 'boolean' ? patch.autosuggest : current.autosuggest,
    showShortcutHints:
      typeof patch.showShortcutHints === 'boolean'
        ? patch.showShortcutHints
        : current.showShortcutHints,
    notificationSoundEnabled:
      typeof patch.notificationSoundEnabled === 'boolean'
        ? patch.notificationSoundEnabled
        : (current.notificationSoundEnabled ?? true),
    defaultMediaEngine:
      patch.defaultMediaEngine &&
      ['scrape-flux', 'g-biglove-xl', 'upsampler-ltx-2.5'].includes(patch.defaultMediaEngine)
        ? patch.defaultMediaEngine
        : (patch.defaultMediaEngine as string | undefined) === 'qwen-image-2.1'
        ? 'scrape-flux'
        : current.defaultMediaEngine,
    dataRetention:
      typeof patch.dataRetention === 'boolean' ? patch.dataRetention : current.dataRetention,
    aiTrainingOptOut:
      typeof patch.aiTrainingOptOut === 'boolean'
        ? patch.aiTrainingOptOut
        : current.aiTrainingOptOut,
    aiBio: typeof patch.aiBio === 'string' ? patch.aiBio.slice(0, 1000) : current.aiBio,
    aiFormatting:
      patch.aiFormatting && ['auto', 'bullets', 'paragraphs'].includes(patch.aiFormatting)
        ? patch.aiFormatting
        : current.aiFormatting,
    aiTone:
      patch.aiTone && ['balanced', 'concise', 'technical', 'casual'].includes(patch.aiTone)
        ? patch.aiTone
        : current.aiTone,
    aiInterests:
      typeof patch.aiInterests === 'string' ? patch.aiInterests.slice(0, 400) : current.aiInterests,
    aiLocation:
      typeof patch.aiLocation === 'string' ? patch.aiLocation.slice(0, 120) : current.aiLocation,
    aiCustomInstructions:
      typeof patch.aiCustomInstructions === 'string'
        ? patch.aiCustomInstructions.slice(0, 1200)
        : current.aiCustomInstructions,
  };
  writeJsonFile(path.join(dir, 'settings.json'), next);
  return next;
}

export function deleteUserVaultAccount(uid: string): void {
  const dir = resolveSafeUserDir(uid);
  fs.rmSync(dir, { recursive: true, force: true });
}

/* ============================================================================
 * Sandboxed Per-User VPS Workspace Execution
 * ============================================================================ */

export function resolveSafeSandboxDir(uid: string): string {
  const userDir = resolveSafeUserDir(uid);
  const sandboxDir = path.resolve(userDir, 'sandbox');
  const expectedPrefix = userDir.endsWith(path.sep) ? userDir : `${userDir}${path.sep}`;
  if (!sandboxDir.startsWith(expectedPrefix)) {
    throw new Error('Sandbox root path rejected.');
  }
  fs.mkdirSync(sandboxDir, { recursive: true });
  return sandboxDir;
}

function resolveSandboxFile(sandboxDir: string, relPath: string): string {
  const cleaned = relPath.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
    throw new Error('Path file sandbox tidak valid.');
  }
  const target = path.resolve(sandboxDir, cleaned);
  const prefix = sandboxDir.endsWith(path.sep) ? sandboxDir : `${sandboxDir}${path.sep}`;
  if (!target.startsWith(prefix)) {
    throw new Error('Path traversal di sandbox VPS ditolak.');
  }
  return target;
}

const SANDBOX_ALLOWED_BINS = new Set([
  'ls',
  'pwd',
  'cat',
  'head',
  'tail',
  'wc',
  'mkdir',
  'touch',
  'node',
  'npm',
  'python3',
  'date',
  'uname',
  'echo',
]);

export async function execUserVpsSandboxTool(params: {
  uid: string;
  action?: 'exec' | 'write' | 'read' | 'list';
  command?: string;
  filePath?: string;
  content?: string;
}): Promise<{
  ok: boolean;
  action: string;
  commandLabel: string;
  output: string;
  files: string[];
}> {
  const sandboxDir = resolveSafeSandboxDir(params.uid);
  const action = params.action || 'exec';

  const listSandboxFiles = (): string[] => {
    try {
      return fs
        .readdirSync(sandboxDir, { withFileTypes: true })
        .slice(0, 60)
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    } catch {
      return [];
    }
  };

  if (action === 'list') {
    const files = listSandboxFiles();
    return {
      ok: true,
      action: 'list',
      commandLabel: 'ls -la /sandbox',
      output: files.length ? files.join('\n') : '(sandbox kosong)',
      files,
    };
  }

  if (action === 'write') {
    if (!params.filePath) throw new Error('filePath wajib diisi untuk action=write.');
    const target = resolveSandboxFile(sandboxDir, params.filePath);
    const body = String(params.content ?? '').slice(0, 256 * 1024);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body, 'utf8');
    const files = listSandboxFiles();
    return {
      ok: true,
      action: 'write',
      commandLabel: `write ${params.filePath} (${Buffer.byteLength(body, 'utf8')} bytes)`,
      output: `Berhasil menulis ${params.filePath} di VPS sandbox.`,
      files,
    };
  }

  if (action === 'read') {
    if (!params.filePath) throw new Error('filePath wajib diisi untuk action=read.');
    const target = resolveSandboxFile(sandboxDir, params.filePath);
    if (!fs.existsSync(target)) {
      throw new Error(`File ${params.filePath} tidak ditemukan di sandbox.`);
    }
    const content = fs.readFileSync(target, 'utf8').slice(0, 12000);
    return {
      ok: true,
      action: 'read',
      commandLabel: `cat ${params.filePath}`,
      output: content,
      files: listSandboxFiles(),
    };
  }

  // action === 'exec'
  const rawCmd = (params.command || 'ls -la').trim();
  if (!rawCmd || /[;&|`$<>\\]/.test(rawCmd)) {
    throw new Error('Perintah mengandung karakter shell terlarang.');
  }
  const tokens = rawCmd.split(/\s+/).filter(Boolean);
  const bin = tokens[0];
  const args = tokens.slice(1);
  if (!bin || !SANDBOX_ALLOWED_BINS.has(bin)) {
    throw new Error(
      `Perintah "${bin || ''}" tidak diizinkan di sandbox. Gunakan: ${Array.from(SANDBOX_ALLOWED_BINS).join(', ')}.`
    );
  }
  for (const arg of args) {
    if (arg.includes('..') || arg.startsWith('/etc') || arg.startsWith('/root') || arg.startsWith('/proc')) {
      throw new Error('Argumen path di luar sandbox VPS ditolak.');
    }
    if (bin === 'node' && (arg === '-e' || arg === '--eval' || arg === '-p' || arg === '--print')) {
      throw new Error('Gunakan write lalu jalankan `node namafile.js` di sandbox.');
    }
  }

  const { stdout, stderr } = await execFileAsync(bin, args, {
    cwd: sandboxDir,
    timeout: 12000,
    maxBuffer: 256 * 1024,
  });
  const combined = (stdout || stderr || 'OK').trim().slice(0, 6000);
  return {
    ok: true,
    action: 'exec',
    commandLabel: rawCmd,
    output: combined,
    files: listSandboxFiles(),
  };
}
