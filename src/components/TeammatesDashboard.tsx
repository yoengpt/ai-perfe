import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AtSign,
  Check,
  ExternalLink,
  Loader2,
  Monitor,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { BotAvatar, botAvatarPresets, botAvatarTypes, type BotAvatarType } from 'bot-avatars';
import type { ProjectItem, TeammateItem, TeammateRunRecord } from '../types/perplexity';

interface TeammatesDashboardProps {
  teammates: TeammateItem[];
  projects: ProjectItem[];
  onCreateTeammate: (
    name: string,
    role: string,
    instructions: string,
    avatarType?: string
  ) => Promise<void>;
  onUpdateTeammate: (updated: TeammateItem) => Promise<void>;
  onDeleteTeammate: (id: string) => Promise<void>;
  onToggleTeammate: (id: string) => void;
  onRunTeammateTask: (
    teammate: TeammateItem,
    taskPrompt: string,
    options?: { openInThread?: boolean }
  ) => Promise<TeammateRunRecord | null>;
  onOpenCreateModal: () => void;
  onNotify?: (
    title: string,
    detail?: string,
    variant?: 'info' | 'success' | 'warning' | 'error'
  ) => void;
}

function resolveTeammateAvatarType(tm: Pick<TeammateItem, 'id' | 'name' | 'avatarType'>): BotAvatarType {
  if (tm.avatarType && (botAvatarTypes as readonly string[]).includes(tm.avatarType)) {
    return tm.avatarType as BotAvatarType;
  }
  const keyStr = tm.name || tm.id;
  let h = 0;
  for (let i = 0; i < keyStr.length; i++) {
    h = (h * 31 + keyStr.charCodeAt(i)) >>> 0;
  }
  return botAvatarTypes[h % botAvatarTypes.length] || 'droid';
}

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h % 997;
}

export function TeammatesDashboard({
  teammates,
  projects,
  onCreateTeammate,
  onUpdateTeammate,
  onDeleteTeammate,
  onToggleTeammate,
  onRunTeammateTask,
  onOpenCreateModal,
  onNotify,
}: TeammatesDashboardProps) {
  const [selectedId, setSelectedId] = useState<string | null>(teammates[0]?.id || null);
  const [directorySearch, setDirectorySearch] = useState('');
  const [quickCommand, setQuickCommand] = useState('');
  const [taskPrompt, setTaskPrompt] = useState('');
  const [isRunningTask, setIsRunningTask] = useState(false);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const taskTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Editable form state synced to selected teammate
  const selectedTeammate = useMemo(
    () => teammates.find((t) => t.id === selectedId) || teammates[0] || null,
    [teammates, selectedId]
  );

  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editAvatarType, setEditAvatarType] = useState<BotAvatarType>('droid');
  const [savingEdit, setSavingEdit] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Quick inline creation state when zero teammates exist
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [newAvatarType, setNewAvatarType] = useState<BotAvatarType>('droid');
  const [creatingInline, setCreatingInline] = useState(false);

  useEffect(() => {
    if (!selectedTeammate) return;
    if (selectedTeammate.id !== selectedId) {
      setSelectedId(selectedTeammate.id);
    }
    setEditName(selectedTeammate.name);
    setEditRole(selectedTeammate.role);
    setEditInstructions(selectedTeammate.instructions);
    setEditAvatarType(resolveTeammateAvatarType(selectedTeammate));
    setConfirmDeleteId(null);
    setTaskError(null);
  }, [selectedTeammate?.id, selectedTeammate?.name, selectedTeammate?.role, selectedTeammate?.instructions, selectedTeammate?.avatarType]);

  const filteredTeammates = useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    if (!q) return teammates;
    return teammates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.role.toLowerCase().includes(q) ||
        t.instructions.toLowerCase().includes(q)
    );
  }, [teammates, directorySearch]);

  const activeCount = teammates.filter((t) => t.active).length;
  const totalRunsCount = teammates.reduce((acc, t) => acc + (t.runHistory?.length || 0), 0);

  const handleSaveCustomization = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeammate || !editName.trim() || !editRole.trim()) return;
    setSavingEdit(true);
    try {
      await onUpdateTeammate({
        ...selectedTeammate,
        name: editName.trim(),
        role: editRole.trim(),
        instructions: editInstructions.trim(),
        avatarType: editAvatarType,
        updatedAt: new Date().toISOString(),
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 1800);
      onNotify?.('Teammate disimpan', `${editName.trim()} telah diperbarui.`, 'success');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleExecuteTask = async (
    target: TeammateItem,
    promptText: string,
    openInThread = false
  ) => {
    const cleanPrompt = promptText.trim();
    if (!cleanPrompt || isRunningTask) return;
    setTaskError(null);
    setIsRunningTask(true);
    try {
      const record = await onRunTeammateTask(target, cleanPrompt, { openInThread });
      if (record) {
        setTaskPrompt('');
        setQuickCommand('');
      }
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : 'Gagal menjalankan tugas teammate.');
    } finally {
      setIsRunningTask(false);
    }
  };

  const handleQuickDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickCommand.trim();
    if (!raw || teammates.length === 0) return;

    let target = selectedTeammate || teammates[0];
    let body = raw;
    const mentionMatch = raw.match(/^@([^\s]+)\s+([\s\S]+)$/);
    if (mentionMatch) {
      const handle = mentionMatch[1].toLowerCase();
      const matched = teammates.find(
        (t) =>
          t.name.toLowerCase() === handle ||
          t.name.toLowerCase().replace(/\s+/g, '') === handle
      );
      if (matched) {
        target = matched;
        setSelectedId(matched.id);
        body = mentionMatch[2].trim();
      }
    }
    if (!target || !body) return;
    await handleExecuteTask(target, body, false);
  };

  const hasUnsavedChanges = Boolean(
    selectedTeammate &&
      (editName.trim() !== selectedTeammate.name ||
        editRole.trim() !== selectedTeammate.role ||
        editInstructions.trim() !== selectedTeammate.instructions ||
        editAvatarType !== resolveTeammateAvatarType(selectedTeammate))
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[var(--pplx-bg)]">
      {/* Page Header */}
      <header className="shrink-0 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-5 sm:px-8 py-4">
        <div className="max-w-[1220px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <Users className="w-4.5 h-4.5 text-[var(--pplx-accent)] shrink-0" />
              <h1 className="text-[19px] sm:text-[21px] font-semibold tracking-[-0.015em] text-[var(--pplx-ink)]">
                Teammates Workspace
              </h1>
            </div>
            <p className="text-[13px] text-[var(--pplx-ink-secondary)] mt-0.5">
              Atur nama, spesialisasi, instruksi tetap, dan jalankan tugas langsung untuk setiap AI teammate.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden sm:flex items-center gap-4 text-[12.5px] text-[var(--pplx-ink-secondary)]">
              <span>
                <strong className="font-semibold text-[var(--pplx-ink)]">{activeCount}</strong>/{teammates.length} aktif
              </span>
              <span className="text-[var(--pplx-border-strong)]">|</span>
              <span>
                <strong className="font-semibold text-[var(--pplx-ink)]">{totalRunsCount}</strong> tugas dijalankan
              </span>
              <span className="text-[var(--pplx-border-strong)]">|</span>
              <span>
                <strong className="font-semibold text-[var(--pplx-ink)]">{projects.length}</strong> proyek
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenCreateModal}
              data-testid="create-teammate-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Teammate Baru</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-5">
        <div className="max-w-[1220px] mx-auto space-y-5">
          {teammates.length === 0 ? (
            <div className="max-w-[640px] mx-auto rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-6 sm:p-7 space-y-5">
              <div className="flex items-center gap-3.5">
                <BotAvatar type={newAvatarType} size={48} state="default" shading="crisp" />
                <div>
                  <h2 className="text-[17px] font-semibold text-[var(--pplx-ink)]">
                    Buat AI Teammate Pertama Anda
                  </h2>
                  <p className="text-[13px] text-[var(--pplx-ink-secondary)] mt-0.5">
                    Beri nama, peran spesialis, dan instruksi persisten yang otomatis aktif di ruang kerja Anda.
                  </p>
                </div>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newName.trim() || !newRole.trim()) return;
                  setCreatingInline(true);
                  try {
                    await onCreateTeammate(
                      newName.trim(),
                      newRole.trim(),
                      newInstructions.trim(),
                      newAvatarType
                    );
                    setNewName('');
                    setNewRole('');
                    setNewInstructions('');
                  } finally {
                    setCreatingInline(false);
                  }
                }}
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="tm-new-name"
                      className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                    >
                      Nama Teammate
                    </label>
                    <input
                      id="tm-new-name"
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Contoh: Nadia (Researcher)"
                      className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tm-new-role"
                      className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                    >
                      Peran / Spesialisasi
                    </label>
                    <input
                      id="tm-new-role"
                      type="text"
                      required
                      value={newRole}
                      onChange={(e) => setNewRole(e.target.value)}
                      placeholder="Contoh: Analis Produk & Pasar"
                      className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1.5">
                    Pilih Karakter Avatar
                  </span>
                  <div className="grid grid-cols-6 sm:grid-cols-9 gap-2" role="group" aria-label="Pilih karakter avatar teammate baru">
                    {botAvatarTypes.map((typeOption) => {
                      const active = newAvatarType === typeOption;
                      const presetLabel = botAvatarPresets[typeOption]?.label || typeOption;
                      return (
                        <button
                          key={typeOption}
                          type="button"
                          onClick={() => setNewAvatarType(typeOption)}
                          aria-label={`Avatar ${presetLabel}`}
                          aria-pressed={active}
                          title={presetLabel}
                          className={`flex flex-col items-center justify-center p-1.5 rounded-xl border transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--pplx-ink)] bg-[var(--pplx-surface-soft)]'
                              : 'border-[var(--pplx-border)] hover:border-[var(--pplx-border-strong)]'
                          }`}
                        >
                          <BotAvatar type={typeOption} size={28} shading="crisp" paused />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="tm-new-instructions"
                    className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                  >
                    Instruksi Khusus Teammate
                  </label>
                  <textarea
                    id="tm-new-instructions"
                    rows={3}
                    value={newInstructions}
                    onChange={(e) => setNewInstructions(e.target.value)}
                    placeholder="Contoh: Selalu jawab ringkas dalam bahasa Indonesia, sertakan risiko utama dan langkah tindak lanjut."
                    className="w-full rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] p-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingInline}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {creatingInline ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>Tambah Teammate</span>
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <>
              {/* DreamOffice-style Virtual Office Desk Floorplan */}
              <section
                aria-label="Virtual Office Desk Floorplan"
                className="rounded-xl border border-[var(--pplx-border)] bg-[#F7F5EE] dark:bg-[#191815] p-4 sm:p-5 space-y-4 bg-[radial-gradient(rgba(31,30,28,0.08)_1px,transparent_1px)] dark:bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:18px_18px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--pplx-border)]">
                  <div>
                    <div className="flex items-center gap-2">
                      <Monitor className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
                      <span className="text-[11px] font-pplx-mono font-semibold tracking-[0.08em] uppercase text-[var(--pplx-ink)]">
                        Virtual Office · Open Studio
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">
                      Klik meja kerja untuk mengedit instruksi, menyalakan/jeda agen, atau memberi tugas baru.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11.5px] font-pplx-mono tabular-nums text-[var(--pplx-ink-secondary)]">
                      {activeCount}/{teammates.length} desks active
                    </span>
                    <button
                      type="button"
                      onClick={onOpenCreateModal}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[12px] font-medium text-[var(--pplx-ink)] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Meja</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                  {teammates.map((tm, index) => {
                    const avatarType = resolveTeammateAvatarType(tm);
                    const isSelected = selectedTeammate?.id === tm.id;
                    const runningNow = isRunningTask && isSelected;
                    const deskCode = `DESK ${String(index + 1).padStart(2, '0')}`;
                    const deskPreview =
                      runningNow
                        ? 'Sedang memproses instruksi…'
                        : tm.lastMessage || tm.instructions || 'Siap menerima instruksi kerja.';

                    return (
                      <div
                        key={tm.id}
                        role="button"
                        tabIndex={0}
                        data-testid={`office-desk-${tm.id}`}
                        onClick={() => setSelectedId(tm.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(tm.id);
                          }
                        }}
                        className={`group rounded-xl border p-3 text-left transition-colors cursor-pointer flex flex-col gap-2.5 ${
                          isSelected
                            ? 'border-[var(--pplx-ink)] bg-[var(--pplx-surface)]'
                            : 'border-[var(--pplx-border)] bg-[var(--pplx-surface)]/92 hover:border-[var(--pplx-border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-pplx-mono text-[10.5px] tracking-[0.06em] uppercase text-[var(--pplx-ink-muted)]">
                            {deskCode}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleTeammate(tm.id);
                            }}
                            title={tm.active ? 'Nonaktifkan meja ini' : 'Aktifkan meja ini'}
                            className={`px-2 py-0.5 rounded text-[10px] font-pplx-mono border transition-colors cursor-pointer ${
                              tm.active
                                ? 'border-emerald-700/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[var(--pplx-ink-muted)]'
                            }`}
                          >
                            {tm.active ? 'ON' : 'OFF'}
                          </button>
                        </div>

                        {/* Workstation Surface & Seated Bot */}
                        <div
                          className={`rounded-lg border px-3 py-2.5 flex items-center gap-3 transition-colors ${
                            runningNow
                              ? 'border-[var(--pplx-accent)]/60 bg-[var(--pplx-accent-soft)]/25'
                              : 'border-[var(--pplx-border)] bg-[var(--pplx-bg)]/90'
                          }`}
                        >
                          <div className="shrink-0 flex flex-col items-center">
                            <div className="rounded-md border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] p-1">
                              <BotAvatar
                                type={avatarType}
                                size={40}
                                seed={hashSeed(tm.name || tm.id)}
                                state={runningNow ? 'working' : tm.active ? 'default' : 'sleeping'}
                                shading="crisp"
                              />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[10.5px] font-pplx-mono uppercase tracking-[0.04em] ${
                                  runningNow
                                    ? 'text-[#C96442] font-semibold'
                                    : tm.active
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-[var(--pplx-ink-muted)]'
                                }`}
                              >
                                {runningNow ? 'Working' : tm.active ? 'Standby' : 'Paused'}
                              </span>
                            </div>
                            <p className="text-[11.5px] text-[var(--pplx-ink-secondary)] line-clamp-2 leading-snug">
                              {deskPreview}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-end justify-between gap-2 pt-0.5">
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)] truncate">
                              {tm.name}
                            </div>
                            <div className="text-[11.5px] text-[var(--pplx-ink-secondary)] truncate">
                              {tm.role}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="text-[11px] font-pplx-mono tabular-nums text-[var(--pplx-ink-muted)]">
                              {tm.runHistory?.length || 0} runs
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Empty Workstation Slot */}
                  <button
                    type="button"
                    onClick={onOpenCreateModal}
                    className="rounded-xl border border-dashed border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)]/45 hover:bg-[var(--pplx-surface)] p-4 flex flex-col items-center justify-center gap-2 min-h-[146px] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-lg border border-dashed border-[var(--pplx-border-strong)] flex items-center justify-center">
                      <Plus className="w-4 h-4" />
                    </div>
                    <span className="text-[12.5px] font-medium">Tambah Meja Baru</span>
                    <span className="text-[11px] text-[var(--pplx-ink-muted)]">
                      Instruksi &amp; avatar khusus
                    </span>
                  </button>
                </div>
              </section>

              {/* Main Split Workspace: Left Directory + Quick @Command | Right Specialist Editor & Runner */}
              <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-5 items-start">
                {/* Left Directory Panel */}
                <aside className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] flex flex-col overflow-hidden">
                  <div className="p-3 border-b border-[var(--pplx-border)]">
                    <div className="relative flex items-center">
                      <Search className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] absolute left-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={directorySearch}
                        onChange={(e) => setDirectorySearch(e.target.value)}
                        placeholder="Cari teammate atau peran..."
                        className="w-full h-8 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] pl-8 pr-2.5 text-[12.5px] text-[var(--pplx-ink)] placeholder:text-[var(--pplx-ink-muted)] focus:outline-none focus:border-[var(--pplx-border-strong)]"
                      />
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--pplx-border)] max-h-[420px] overflow-y-auto">
                    {filteredTeammates.length === 0 ? (
                      <div className="p-4 text-[12.5px] text-[var(--pplx-ink-muted)] text-center">
                        Tidak ada teammate yang cocok.
                      </div>
                    ) : (
                      filteredTeammates.map((tm) => {
                        const avatarType = resolveTeammateAvatarType(tm);
                        const isSelected = selectedTeammate?.id === tm.id;
                        return (
                          <div
                            key={tm.id}
                            className={`flex items-start justify-between gap-2 px-3 py-2.5 transition-colors ${
                              isSelected ? 'bg-[var(--pplx-surface-soft)]' : 'hover:bg-[var(--pplx-surface-soft)]/50'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setSelectedId(tm.id)}
                              className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <BotAvatar
                                type={avatarType}
                                size={28}
                                seed={hashSeed(tm.name || tm.id)}
                                state={isRunningTask && isSelected ? 'working' : tm.active ? 'default' : 'sleeping'}
                                shading="crisp"
                                paused={!tm.active}
                                className="shrink-0 mt-0.5"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[13px] font-medium text-[var(--pplx-ink)] truncate">
                                    {tm.name}
                                  </span>
                                </div>
                                <div className="text-[11.5px] text-[var(--pplx-ink-secondary)] truncate">
                                  {tm.role}
                                </div>
                                {(tm.lastMessage || tm.instructions) && (
                                  <div className="text-[11px] text-[var(--pplx-ink-muted)] truncate mt-0.5">
                                    {tm.lastMessage || tm.instructions}
                                  </div>
                                )}
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => onToggleTeammate(tm.id)}
                              title={tm.active ? 'Nonaktifkan sementara' : 'Aktifkan teammate'}
                              className={`shrink-0 px-2 py-0.5 rounded text-[10.5px] font-pplx-mono border cursor-pointer transition-colors ${
                                tm.active
                                  ? 'border-emerald-700/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : 'border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[var(--pplx-ink-muted)]'
                              }`}
                            >
                              {tm.active ? 'ON' : 'OFF'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Quick @teammate command bar modeled on DreamOffice bottom dock */}
                  <form
                    onSubmit={handleQuickDispatch}
                    className="p-2.5 border-t border-[var(--pplx-border)] bg-[var(--pplx-bg)]/80"
                  >
                    <div className="flex items-center gap-1.5 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-surface)] px-2.5 py-1.5">
                      <AtSign className="w-3.5 h-3.5 text-[var(--pplx-ink-muted)] shrink-0" />
                      <input
                        type="text"
                        value={quickCommand}
                        onChange={(e) => setQuickCommand(e.target.value)}
                        placeholder={
                          selectedTeammate
                            ? `Perintah cepat @${selectedTeammate.name}...`
                            : 'Ketik @nama perintah...'
                        }
                        className="flex-1 min-w-0 bg-transparent text-[12.5px] text-[var(--pplx-ink)] placeholder:text-[var(--pplx-ink-muted)] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={!quickCommand.trim() || isRunningTask}
                        aria-label="Kirim perintah cepat"
                        className="p-1 rounded bg-[var(--pplx-btn-dark)] text-white disabled:opacity-40 cursor-pointer"
                      >
                        <Send className="w-3 h-3" />
                      </button>
                    </div>
                  </form>
                </aside>

                {/* Right Specialist Workspace & Customization */}
                {selectedTeammate && (
                  <div className="space-y-5 min-w-0">
                    {/* Customization & Identity Card */}
                    <section className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-5 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--pplx-border)]">
                        <div className="flex items-center gap-3 min-w-0">
                          <BotAvatar
                            type={editAvatarType}
                            size={48}
                            seed={hashSeed(editName || selectedTeammate.id)}
                            state={
                              isRunningTask
                                ? 'working'
                                : selectedTeammate.active
                                ? 'default'
                                : 'sleeping'
                            }
                            shading="crisp"
                            className="shrink-0"
                          />
                          <div className="min-w-0">
                            <h2 className="text-[17px] font-semibold text-[var(--pplx-ink)] truncate">
                              {editName || selectedTeammate.name}
                            </h2>
                            <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] truncate">
                              {editRole || selectedTeammate.role}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleTeammate(selectedTeammate.id)}
                            className={`px-3 py-1.5 rounded-lg border text-[12px] font-medium cursor-pointer transition-colors ${
                              selectedTeammate.active
                                ? 'border-emerald-700/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[var(--pplx-ink-secondary)]'
                            }`}
                          >
                            {selectedTeammate.active ? 'Aktif di Chat' : 'Dijeda'}
                          </button>

                          {confirmDeleteId === selectedTeammate.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await onDeleteTeammate(selectedTeammate.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[12px] font-medium cursor-pointer"
                              >
                                Hapus Permanen
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 rounded-lg border border-[var(--pplx-border)] text-[12px] cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(selectedTeammate.id)}
                              aria-label="Hapus teammate"
                              className="p-2 rounded-lg border border-[var(--pplx-border)] text-[var(--pplx-ink-secondary)] hover:text-red-600 hover:border-red-300 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      <form onSubmit={handleSaveCustomization} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                          <div>
                            <label
                              htmlFor="tm-edit-name"
                              className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                            >
                              Nama Teammate
                            </label>
                            <input
                              id="tm-edit-name"
                              type="text"
                              required
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                            />
                          </div>
                          <div>
                            <label
                              htmlFor="tm-edit-role"
                              className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                            >
                              Peran / Spesialisasi
                            </label>
                            <input
                              id="tm-edit-role"
                              type="text"
                              required
                              value={editRole}
                              onChange={(e) => setEditRole(e.target.value)}
                              className="w-full h-9 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] px-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                            />
                          </div>
                        </div>

                        <div>
                          <span className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1.5">
                            Bentuk Karakter Bot ({botAvatarPresets[editAvatarType]?.label || editAvatarType})
                          </span>
                          <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5" role="group" aria-label="Pilih bentuk karakter bot">
                            {botAvatarTypes.map((typeOption) => {
                              const active = editAvatarType === typeOption;
                              const presetLabel = botAvatarPresets[typeOption]?.label || typeOption;
                              return (
                                <button
                                  key={typeOption}
                                  type="button"
                                  onClick={() => setEditAvatarType(typeOption)}
                                  aria-label={`Avatar ${presetLabel}`}
                                  aria-pressed={active}
                                  title={presetLabel}
                                  className={`flex items-center justify-center p-1.5 rounded-lg border transition-colors cursor-pointer ${
                                    active
                                      ? 'border-[var(--pplx-ink)] bg-[var(--pplx-surface-soft)]'
                                      : 'border-[var(--pplx-border)] hover:border-[var(--pplx-border-strong)]'
                                  }`}
                                >
                                  <BotAvatar type={typeOption} size={26} shading="crisp" paused />
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="tm-edit-instructions"
                            className="block text-[12px] font-medium text-[var(--pplx-ink-secondary)] mb-1"
                          >
                            Instruksi Khusus (System Prompt Teammate)
                          </label>
                          <textarea
                            id="tm-edit-instructions"
                            rows={4}
                            value={editInstructions}
                            onChange={(e) => setEditInstructions(e.target.value)}
                            placeholder="Tuliskan gaya bahasa, format keluaran, aturan verifikasi, atau tanggung jawab tetap untuk teammate ini."
                            className="w-full rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] p-3 text-[13.5px] text-[var(--pplx-ink)] leading-relaxed focus:outline-none focus:border-[var(--pplx-ink)]"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[12px] text-[var(--pplx-ink-muted)]">
                            {savedNotice
                              ? 'Perubahan tersimpan.'
                              : hasUnsavedChanges
                              ? 'Ada perubahan yang belum disimpan.'
                              : 'Instruksi aktif otomatis saat teammate ON.'}
                          </span>
                          <button
                            type="submit"
                            disabled={savingEdit || !hasUnsavedChanges}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            {savingEdit ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : savedNotice ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : null}
                            <span>{savedNotice ? 'Tersimpan' : 'Simpan Perubahan'}</span>
                          </button>
                        </div>
                      </form>
                    </section>

                    {/* Direct Task Execution Runner */}
                    <section className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-5 space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-[14.5px] font-semibold text-[var(--pplx-ink)]">
                            Tugaskan {selectedTeammate.name}
                          </h3>
                          <p className="text-[12px] text-[var(--pplx-ink-secondary)]">
                            Jalankan instruksi langsung tanpa meninggalkan dashboard, atau buka hasilnya sebagai thread baru.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <textarea
                          ref={taskTextareaRef}
                          rows={3}
                          value={taskPrompt}
                          onChange={(e) => setTaskPrompt(e.target.value)}
                          placeholder={`Berikan tugas spesifik untuk ${selectedTeammate.name}…`}
                          className="w-full rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] p-3 text-[13.5px] text-[var(--pplx-ink)] focus:outline-none focus:border-[var(--pplx-ink)]"
                        />

                        {taskError && (
                          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-700">
                            {taskError}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            disabled={isRunningTask || !taskPrompt.trim()}
                            onClick={() => handleExecuteTask(selectedTeammate, taskPrompt, true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--pplx-border-strong)] bg-[var(--pplx-bg)] hover:bg-[var(--pplx-surface-soft)] text-[12.5px] font-medium text-[var(--pplx-ink)] transition-colors cursor-pointer disabled:opacity-45"
                          >
                            <Sparkles className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />
                            <span>Jalankan &amp; Buka di Thread</span>
                          </button>

                          <button
                            type="button"
                            disabled={isRunningTask || !taskPrompt.trim()}
                            onClick={() => handleExecuteTask(selectedTeammate, taskPrompt, false)}
                            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white text-[13px] font-medium transition-colors cursor-pointer disabled:opacity-45"
                          >
                            {isRunningTask ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Memproses tugas…</span>
                              </>
                            ) : (
                              <>
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Jalankan Sekarang</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </section>

                    {/* Teammate Execution History */}
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-[14px] font-semibold text-[var(--pplx-ink)]">
                          Riwayat Eksekusi ({selectedTeammate.runHistory?.length || 0})
                        </h3>
                      </div>

                      {!selectedTeammate.runHistory || selectedTeammate.runHistory.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[var(--pplx-border)] p-5 text-[13px] text-[var(--pplx-ink-muted)] text-center">
                          Belum ada tugas yang dijalankan untuk {selectedTeammate.name}. Kirim tugas di atas untuk melihat hasil kerja nyata di sini.
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {selectedTeammate.runHistory.map((run) => (
                            <div
                              key={run.id}
                              className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-4 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--pplx-border)]">
                                <span className="text-[13px] font-medium text-[var(--pplx-ink)]">
                                  {run.prompt}
                                </span>
                                <span className="text-[11px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                                  {new Date(run.createdAt).toLocaleString()}
                                  {run.durationMs ? ` · ${(run.durationMs / 1000).toFixed(1)}s` : ''}
                                  {run.modelUsed ? ` · ${run.modelUsed}` : ''}
                                </span>
                              </div>
                              <div className="text-[13.5px] leading-relaxed text-[var(--pplx-ink)] prose prose-sm max-w-none">
                                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                                  {run.output}
                                </ReactMarkdown>
                              </div>
                              {run.sources && run.sources.length > 0 && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  {run.sources.slice(0, 5).map((src) => (
                                    <a
                                      key={`${run.id}-${src.id}-${src.url}`}
                                      href={src.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11px] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]"
                                    >
                                      <span className="truncate max-w-[160px]">{src.domain}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
