import React, { useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  FolderOpen,
  Globe,
  History,
  Layout,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  MonitorPlay,
  MoreHorizontal,
  MousePointerClick,
  Paintbrush,
  PanelRightClose,
  Plus,
  RefreshCw,
  SearchCheck,
  Send,
  Settings,
  Share2,
  Smartphone,
  Sparkles,
  Tablet,
  Terminal,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {
  buildDocxBlob,
  buildPdfBlob,
  buildWorkspaceMarkdownFromProject,
  sanitizeDownloadFilename,
  triggerBlobDownload,
} from '../lib/document-export';
import {
  applyElementPatchToFiles,
  buildSafePreviewDocument,
  computeSeoAudit,
  createStarterWorkspaceProject,
} from '../lib/response-protocol';
import type {
  ElementInspectorPatch,
  ElementInspectorSelection,
  WorkspaceDbTable,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceTemplateKind,
} from '../types/perplexity';
import { WorkspaceCodeEditor } from './WorkspaceCodeEditor';

export type WorkspacePaneTab = 'preview' | 'code' | 'settings' | 'domain' | 'database' | 'seo';

interface ManusWorkspacePaneProps {
  project: WorkspaceProject;
  onUpdateProject: (updated: WorkspaceProject) => void;
  onClosePane: () => void;
  onCreateNewTab?: () => void;
  onDuplicateToNewTask?: (project: WorkspaceProject) => void;
  onAddToProject?: (project: WorkspaceProject) => void;
  onEditElementWithAi: (
    project: WorkspaceProject,
    selectedElement: ElementInspectorSelection | null,
    instruction: string
  ) => Promise<{ project: WorkspaceProject; summary: string }>;
  onNotify?: (title: string, detail?: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function ManusWorkspacePane({
  project,
  onUpdateProject,
  onClosePane,
  onCreateNewTab,
  onDuplicateToNewTask,
  onAddToProject,
  onEditElementWithAi,
  onNotify,
}: ManusWorkspacePaneProps) {
  const [activeTab, setActiveTab] = useState<WorkspacePaneTab>('preview');
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<
    Array<{ id: string; level: 'error' | 'warn'; message: string; timestamp: string }>
  >([]);

  // Preview Inspector state
  const [inspectorEnabled, setInspectorEnabled] = useState(false);
  const [selectedElement, setSelectedElement] = useState<ElementInspectorSelection | null>(null);
  const [inspectorSubTab, setInspectorSubTab] = useState<'style' | 'layout'>('style');
  const [aiEditPrompt, setAiEditPrompt] = useState('');
  const [isApplyingAiEdit, setIsApplyingAiEdit] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const safeFiles = useMemo(
    () => (Array.isArray(project.files) ? project.files : []),
    [project.files]
  );
  const safeDbTables = useMemo(
    () => (Array.isArray(project.dbTables) ? project.dbTables : []),
    [project.dbTables]
  );
  const safeVersions = useMemo(
    () => (Array.isArray(project.versions) ? project.versions : []),
    [project.versions]
  );
  const safeFeatures = useMemo(
    () => (Array.isArray(project.features) ? project.features : []),
    [project.features]
  );
  const safeSeo = useMemo(
    () => ({
      advancedSeoEnabled: project.seo?.advancedSeoEnabled ?? false,
      title: project.seo?.title ?? project.name ?? '',
      description: project.seo?.description ?? project.summary ?? '',
      keywords: project.seo?.keywords,
      canonicalDomain: project.seo?.canonicalDomain ?? '',
    }),
    [project.seo, project.name, project.summary]
  );

  // Code Editor state
  const [activeFilePath, setActiveFilePath] = useState<string>(
    safeFiles[0]?.path || 'index.html'
  );
  const [codeDraft, setCodeDraft] = useState<string>(safeFiles[0]?.content || '');
  const [newFileName, setNewFileName] = useState('');
  const [addingFile, setAddingFile] = useState(false);

  // Database state
  const [activeTableName, setActiveTableName] = useState<string>(
    safeDbTables[0]?.name || ''
  );
  const [newColName, setNewColName] = useState('');
  const [addingCol, setAddingCol] = useState(false);
  const [newTableName, setNewTableName] = useState('');
  const [addingTable, setAddingTable] = useState(false);

  // Settings / Domain drafts
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(project.name || '');
  const [domainInput, setDomainInput] = useState(safeSeo.canonicalDomain || '');
  const [exportingZip, setExportingZip] = useState(false);

  useEffect(() => {
    setTitleDraft(project.name || '');
    setDomainInput(safeSeo.canonicalDomain || '');
    const currentFile =
      safeFiles.find((f) => f.path === activeFilePath) || safeFiles[0];
    if (currentFile) {
      setActiveFilePath(currentFile.path);
      setCodeDraft(currentFile.content);
    }
    if (
      safeDbTables.length > 0 &&
      !safeDbTables.some((t) => t.name === activeTableName)
    ) {
      setActiveTableName(safeDbTables[0].name);
    }
  }, [project.id, project.updatedAt, safeFiles, safeDbTables, safeSeo.canonicalDomain]);

  // Reset console logs whenever preview iframe reloads cleanly
  useEffect(() => {
    setConsoleLogs([]);
  }, [previewKey, project.id]);

  // Listen to sandboxed preview iframe inspector + runtime console messages
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      if (!ev.data || typeof ev.data !== 'object') return;
      if (ev.data.source === 'lynix-preview-inspector') {
        if (ev.data.type === 'select' && ev.data.element) {
          setSelectedElement(ev.data.element as ElementInspectorSelection);
        }
        return;
      }
      if (ev.data.source === 'lynix-preview-console' && typeof ev.data.message === 'string') {
        const msg = ev.data.message.trim();
        if (!msg) return;
        const level: 'error' | 'warn' = ev.data.level === 'warn' ? 'warn' : 'error';
        const ts = typeof ev.data.timestamp === 'string' ? ev.data.timestamp : new Date().toISOString();
        setConsoleLogs((prev) => {
          if (prev.length > 0 && prev[prev.length - 1].message === msg) return prev;
          return [...prev, { id: `clog-${Date.now()}-${prev.length}`, level, message: msg, timestamp: ts }].slice(-50);
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const previewSrcDoc = useMemo(
    () => buildSafePreviewDocument(project, { inspectorEnabled }),
    [project, inspectorEnabled]
  );

  const seoAuditChecks = useMemo(() => computeSeoAudit(project), [project]);

  const activeFile = safeFiles.find((f) => f.path === activeFilePath) || safeFiles[0];
  const activeTable = safeDbTables.find((t) => t.name === activeTableName) || safeDbTables[0];

  const handleSelectFile = (path: string) => {
    setActiveFilePath(path);
    const found = safeFiles.find((f) => f.path === path);
    setCodeDraft(found?.content || '');
  };

  const handleSaveCodeDraft = () => {
    if (!activeFile) return;
    const nextFiles = safeFiles.map((f) =>
      f.path === activeFile.path ? { ...f, content: codeDraft } : f
    );
    const nowIso = new Date().toISOString();
    onUpdateProject({
      ...project,
      files: nextFiles,
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: `Edit ${activeFile.path}`,
          timestamp: nowIso,
          files: nextFiles,
          dbTables: safeDbTables,
          seo: safeSeo,
        },
        ...safeVersions,
      ].slice(0, 15),
      updatedAt: nowIso,
    });
    setPreviewKey((k) => k + 1);
    onNotify?.('Kode Disimpan', `${activeFile.path} diperbarui ke pratinjau.`, 'success');
  };

  const handleAddFile = () => {
    const clean = newFileName.trim().replace(/^\/+/, '');
    if (!clean || clean.includes('..') || safeFiles.some((f) => f.path === clean)) return;
    const lang: WorkspaceFile['language'] = clean.endsWith('.css')
      ? 'css'
      : clean.endsWith('.js')
      ? 'javascript'
      : clean.endsWith('.ts') || clean.endsWith('.tsx')
      ? 'typescript'
      : clean.endsWith('.json')
      ? 'json'
      : clean.endsWith('.md')
      ? 'markdown'
      : 'html';
    const nextFile: WorkspaceFile = { path: clean, language: lang, content: '' };
    const nextFiles = [...safeFiles, nextFile];
    onUpdateProject({
      ...project,
      files: nextFiles,
      updatedAt: new Date().toISOString(),
    });
    setActiveFilePath(clean);
    setCodeDraft('');
    setNewFileName('');
    setAddingFile(false);
  };

  const handleDeleteFile = (pathToDelete: string) => {
    if (safeFiles.length <= 1) return;
    const nextFiles = safeFiles.filter((f) => f.path !== pathToDelete);
    const nowIso = new Date().toISOString();
    onUpdateProject({
      ...project,
      files: nextFiles,
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: `Hapus ${pathToDelete}`,
          timestamp: nowIso,
          files: nextFiles,
          dbTables: safeDbTables,
          seo: safeSeo,
        },
        ...safeVersions,
      ].slice(0, 15),
      updatedAt: nowIso,
    });
    if (activeFile?.path === pathToDelete && nextFiles[0]) {
      setActiveFilePath(nextFiles[0].path);
      setCodeDraft(nextFiles[0].content);
    }
    setPreviewKey((k) => k + 1);
  };

  const handleSwitchStarterTemplate = (templateKind: WorkspaceTemplateKind) => {
    const templateProj = createStarterWorkspaceProject(project.name, undefined, templateKind);
    const nowIso = new Date().toISOString();
    onUpdateProject({
      ...project,
      features: templateProj.features,
      files: templateProj.files,
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: `Template ${templateKind}`,
          timestamp: nowIso,
          files: templateProj.files,
          dbTables: safeDbTables,
          seo: safeSeo,
        },
        ...safeVersions,
      ].slice(0, 15),
      updatedAt: nowIso,
    });
    setTemplateMenuOpen(false);
    setSelectedElement(null);
    setPreviewKey((k) => k + 1);
    onNotify?.('Template Diterapkan', `Starter "${templateKind}" dimuat ke pratinjau.`, 'success');
  };

  const handleLiveElementPatch = (partial: Omit<ElementInspectorPatch, 'lynixId'>) => {
    if (!selectedElement) return;
    const patch: ElementInspectorPatch = {
      lynixId: selectedElement.lynixId,
      ...partial,
    };

    // Update optimistic selected element state
    setSelectedElement((prev) =>
      prev
        ? {
            ...prev,
            textContent: partial.textContent ?? prev.textContent,
            styles: {
              ...prev.styles,
              ...(partial.styles || {}),
            },
          }
        : null
    );

    // Live patch preview DOM immediately without reloading iframe
    iframeRef.current?.contentWindow?.postMessage(
      {
        source: 'lynix-host-inspector',
        type: 'live-patch',
        patch,
      },
      '*'
    );
  };

  const handlePersistElementPatch = () => {
    if (!selectedElement) return;
    const nextFiles = applyElementPatchToFiles(safeFiles, {
      lynixId: selectedElement.lynixId,
      textContent: selectedElement.textContent,
      styles: selectedElement.styles,
    });
    const nowIso = new Date().toISOString();
    onUpdateProject({
      ...project,
      files: nextFiles,
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: `Visual Edit <${selectedElement.tagName}>`,
          timestamp: nowIso,
          files: nextFiles,
          dbTables: safeDbTables,
          seo: safeSeo,
        },
        ...safeVersions,
      ].slice(0, 15),
      updatedAt: nowIso,
    });
    onNotify?.('Elemen Diperbarui', `Perubahan <${selectedElement.tagName}> disimpan ke kode.`, 'success');
  };

  const handleSubmitAiElementChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiEditPrompt.trim() || isApplyingAiEdit) return;
    setIsApplyingAiEdit(true);
    try {
      const res = await onEditElementWithAi(project, selectedElement, aiEditPrompt.trim());
      onUpdateProject(res.project);
      setAiEditPrompt('');
      setPreviewKey((k) => k + 1);
      onNotify?.('AI Workspace Edit', res.summary, 'success');
    } catch (err) {
      onNotify?.(
        'Edit Gagal',
        err instanceof Error ? err.message : 'Tidak bisa menerapkan perubahan AI.',
        'error'
      );
    } finally {
      setIsApplyingAiEdit(false);
    }
  };

  const handleExportPdf = () => {
    const md = buildWorkspaceMarkdownFromProject(project);
    const blob = buildPdfBlob(project.name, md);
    const fname = sanitizeDownloadFilename(project.name, 'pdf');
    triggerBlobDownload(fname, blob);
    onNotify?.('PDF Siap', `${fname} berhasil diunduh.`, 'success');
    setMoreMenuOpen(false);
  };

  const handleExportWord = async () => {
    const md = buildWorkspaceMarkdownFromProject(project);
    const blob = await buildDocxBlob(project.name, md);
    const fname = sanitizeDownloadFilename(project.name, 'docx');
    triggerBlobDownload(fname, blob);
    onNotify?.('Word (.docx) Siap', `${fname} berhasil diunduh.`, 'success');
    setMoreMenuOpen(false);
  };

  const handleExportZip = async () => {
    setExportingZip(true);
    try {
      const zip = new JSZip();
      for (const file of safeFiles) {
        zip.file(file.path, file.content);
      }
      if (safeDbTables.length > 0) {
        zip.file('database-schema.json', JSON.stringify(safeDbTables, null, 2));
      }
      zip.file(
        'README.md',
        `# ${project.name}\n\n${project.summary || 'Exported from perfelyniX Workspace Studio'}\n`
      );
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'lynix-project'}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.('ZIP Siap', 'Seluruh file proyek berhasil diunduh sebagai ZIP.', 'success');
    } finally {
      setExportingZip(false);
      setMoreMenuOpen(false);
    }
  };

  const handleTogglePublish = () => {
    const nextPublished = !project.published;
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) || 'app';
    const nextUrl = nextPublished ? `${window.location.origin}/?preview=${slug}` : undefined;
    onUpdateProject({
      ...project,
      published: nextPublished,
      publishedUrl: nextUrl,
      updatedAt: new Date().toISOString(),
    });
    if (nextPublished && nextUrl) {
      navigator.clipboard?.writeText(nextUrl).catch(() => {});
      onNotify?.('Situs Dipublikasikan', `Tautan pratinjau disalin: ${nextUrl}`, 'success');
    } else {
      onNotify?.('Publikasi Dibatalkan', 'Situs kembali menjadi pratinjau privat.', 'info');
    }
  };

  const updateActiveTable = (updater: (tbl: WorkspaceDbTable) => WorkspaceDbTable) => {
    if (!activeTable) return;
    const nextTables = safeDbTables.map((t) => (t.name === activeTable.name ? updater(t) : t));
    onUpdateProject({
      ...project,
      dbTables: nextTables,
      updatedAt: new Date().toISOString(),
    });
  };

  const tabMeta: Record<WorkspacePaneTab, { label: string; icon: React.ReactNode }> = {
    preview: { label: 'Pratinjau', icon: <MonitorPlay className="w-3.5 h-3.5" /> },
    code: { label: 'Kode', icon: <Code2 className="w-3.5 h-3.5" /> },
    settings: { label: 'Pengaturan', icon: <Settings className="w-3.5 h-3.5" /> },
    domain: { label: 'Domain', icon: <Globe className="w-3.5 h-3.5" /> },
    database: { label: 'Database', icon: <Database className="w-3.5 h-3.5" /> },
    seo: { label: 'SEO', icon: <SearchCheck className="w-3.5 h-3.5" /> },
  };

  return (
    <section
      aria-label="Manus Workspace Studio"
      data-slot="manus-workspace-pane"
      className={
        fullscreen
          ? 'fixed inset-0 z-50 w-full max-w-full overflow-hidden flex flex-col bg-[var(--pplx-surface)]'
          : 'flex flex-col w-full min-w-0 max-w-full h-full min-h-0 overflow-hidden bg-[var(--pplx-surface)] border-l border-[var(--pplx-border)]'
      }
    >
      {/* Top Project Tab Strip */}
      <div className="h-10 shrink-0 px-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--pplx-surface)] border border-[var(--pplx-border)] text-[12px] font-medium text-[var(--pplx-ink)] min-w-0 max-w-[190px] sm:max-w-[230px]">
            <Globe className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
            <span className="truncate">{project.name}</span>
            <button
              type="button"
              onClick={onClosePane}
              aria-label="Tutup tab workspace"
              className="ml-1 p-0.5 rounded hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          {onCreateNewTab && (
            <button
              type="button"
              onClick={onCreateNewTab}
              aria-label="Tab baru"
              title="Tab baru"
              className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            aria-label={fullscreen ? 'Keluar layar penuh' : 'Layar penuh workspace'}
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClosePane}
            aria-label="Tutup panel kanan"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Workspace Toolbar */}
      <div className="min-h-11 py-1 shrink-0 px-2 sm:px-2.5 border-b border-[var(--pplx-border)] bg-[var(--pplx-bg)]/70 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 relative">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {/* View Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setViewMenuOpen((v) => !v)}
              aria-expanded={viewMenuOpen}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[12px] font-medium text-[var(--pplx-ink)] cursor-pointer"
            >
              {tabMeta[activeTab].icon}
              <span>{tabMeta[activeTab].label}</span>
              <ChevronDown className="w-3 h-3 text-[var(--pplx-ink-muted)]" />
            </button>

            {viewMenuOpen && (
              <div className="absolute left-0 top-9 z-40 w-44 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1">
                {(['preview', 'code', 'settings', 'domain', 'database', 'seo'] as WorkspacePaneTab[]).map(
                  (tabKey) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => {
                        setActiveTab(tabKey);
                        setViewMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 text-[12.5px] text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        {tabMeta[tabKey].icon}
                        <span>{tabMeta[tabKey].label}</span>
                      </span>
                      {activeTab === tabKey && <Check className="w-3.5 h-3.5 text-[var(--pplx-accent)]" />}
                    </button>
                  )
                )}
              </div>
            )}
          </div>

          {activeTab === 'preview' && (
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-1 flex-1 min-w-0 max-w-[220px] rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] px-1.5 py-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setInspectorEnabled((v) => !v);
                    if (inspectorEnabled) setSelectedElement(null);
                  }}
                  aria-label="Inspektor Visual"
                  title="Klik elemen untuk edit teks, warna, & AI"
                  className={`p-1 rounded transition-colors cursor-pointer ${
                    inspectorEnabled
                      ? 'bg-blue-600 text-white'
                      : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
                  }`}
                >
                  <MousePointerClick className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11.5px] font-pplx-mono text-[var(--pplx-ink-muted)] truncate flex-1 px-1">
                  {project.routePath || '/'}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewKey((k) => k + 1)}
                  aria-label="Muat ulang pratinjau"
                  className="p-1 rounded text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              </div>

              {/* Responsive Viewport Switcher */}
              <div
                role="group"
                aria-label="Ukuran layar pratinjau"
                className="hidden sm:inline-flex items-center rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] p-0.5"
              >
                {(
                  [
                    { id: 'desktop', label: 'Desktop penuh', Icon: Monitor },
                    { id: 'tablet', label: 'Tablet (768px)', Icon: Tablet },
                    { id: 'mobile', label: 'Seluler (390px)', Icon: Smartphone },
                  ] as const
                ).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPreviewViewport(id)}
                    aria-label={label}
                    aria-pressed={previewViewport === id}
                    title={label}
                    className={`p-1 rounded-md transition-colors cursor-pointer ${
                      previewViewport === id
                        ? 'bg-[var(--pplx-btn-dark)] text-white'
                        : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>

              {/* Starter Template Preset Switcher */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setTemplateMenuOpen((v) => !v);
                    setViewMenuOpen(false);
                    setMoreMenuOpen(false);
                    setHistoryOpen(false);
                  }}
                  aria-expanded={templateMenuOpen}
                  aria-label="Pilih template awal workspace"
                  title="Ganti Starter Template"
                  className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] hover:bg-[var(--pplx-surface-soft)] text-[11.5px] font-medium text-[var(--pplx-ink-secondary)] cursor-pointer"
                >
                  <Layout className="w-3 h-3" />
                  <span>Template</span>
                </button>
                {templateMenuOpen && (
                  <div className="absolute left-0 top-9 z-40 w-44 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1">
                    {(
                      [
                        { id: 'webapp', label: 'Web App Landing' },
                        { id: 'saas', label: 'SaaS Product' },
                        { id: 'dashboard', label: 'Operations Dashboard' },
                        { id: 'portfolio', label: 'Editorial Portfolio' },
                      ] as Array<{ id: WorkspaceTemplateKind; label: string }>
                    ).map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleSwitchStarterTemplate(tpl.id)}
                        className="w-full text-left px-3 py-1.5 text-[12px] text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Preview Runtime Console Toggle */}
              <button
                type="button"
                onClick={() => setConsoleOpen((v) => !v)}
                aria-label="Konsol runtime pratinjau"
                aria-expanded={consoleOpen}
                title="Konsol error pratinjau"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11.5px] font-pplx-mono cursor-pointer ${
                  consoleLogs.length > 0
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : consoleOpen
                    ? 'border-[var(--pplx-border-strong)] bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                {consoleLogs.length > 0 && <span>{consoleLogs.length}</span>}
              </button>
            </div>
          )}
        </div>

        {/* Right Controls: More, History, Publikasikan */}
        <div className="flex items-center gap-1 shrink-0 relative">
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            aria-label="Opsi workspace lainnya"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>

          {moreMenuOpen && (
            <div className="absolute right-20 top-9 z-40 w-56 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1">
              <button
                type="button"
                onClick={() => {
                  const shareUrl = project.publishedUrl || window.location.href;
                  navigator.clipboard?.writeText(shareUrl).catch(() => {});
                  onNotify?.('Tautan Disalin', shareUrl, 'info');
                  setMoreMenuOpen(false);
                }}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] whitespace-nowrap hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Bagikan</span>
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] whitespace-nowrap hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#C96442] shrink-0" />
                <span>Unduh sebagai PDF</span>
              </button>
              <button
                type="button"
                onClick={handleExportWord}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] whitespace-nowrap hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Unduh sebagai Word (.docx)</span>
              </button>
              <button
                type="button"
                onClick={handleExportZip}
                disabled={exportingZip}
                className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{exportingZip ? 'Mengemas ZIP…' : 'Unduh sebagai ZIP'}</span>
              </button>
              {onDuplicateToNewTask && (
                <button
                  type="button"
                  onClick={() => {
                    onDuplicateToNewTask(project);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Edit di tugas baru</span>
                </button>
              )}
              {onAddToProject && (
                <button
                  type="button"
                  onClick={() => {
                    onAddToProject(project);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Simpan ke Artifacts</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            aria-label="Riwayat versi"
            title="Riwayat Versi"
            className="p-1.5 rounded-lg text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
          >
            <History className="w-4 h-4" />
          </button>

          {historyOpen && (
            <div className="absolute right-0 top-9 z-40 w-64 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl p-2 space-y-1">
              <div className="px-2 py-1 text-[11px] font-pplx-mono uppercase tracking-wider text-[var(--pplx-ink-muted)]">
                Riwayat Versi ({safeVersions.length})
              </div>
              {safeVersions.length === 0 ? (
                <div className="px-2.5 py-2 text-[11.5px] text-[var(--pplx-ink-muted)]">
                  Belum ada riwayat tersimpan.
                </div>
              ) : (
                safeVersions.map((ver) => (
                  <button
                    key={ver.id}
                    type="button"
                    onClick={() => {
                      onUpdateProject({
                        ...project,
                        files: Array.isArray(ver.files) ? ver.files : safeFiles,
                        dbTables: Array.isArray(ver.dbTables) ? ver.dbTables : safeDbTables,
                        seo: ver.seo ? ver.seo : project.seo,
                        updatedAt: new Date().toISOString(),
                      });
                      setHistoryOpen(false);
                      setPreviewKey((k) => k + 1);
                      onNotify?.('Versi Dipulihkan', ver.label, 'info');
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                  >
                    <div className="text-[12px] font-medium text-[var(--pplx-ink)] truncate">
                      {ver.label}
                    </div>
                    <div className="text-[10.5px] text-[var(--pplx-ink-muted)] font-pplx-mono">
                      {new Date(ver.timestamp).toLocaleTimeString()} · {Array.isArray(ver.files) ? ver.files.length : 0} file
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleTogglePublish}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium transition-colors cursor-pointer ${
              project.published
                ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                : 'bg-[var(--pplx-btn-dark)] hover:bg-[var(--pplx-btn-dark-hover)] text-white'
            }`}
          >
            <ExternalLink className="w-3 h-3" />
            <span>{project.published ? 'Dipublikasikan' : 'Publikasikan'}</span>
          </button>
        </div>
      </div>

      {/* Body Area */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        {/* PREVIEW TAB */}
        {activeTab === 'preview' && (
          <div className="flex-1 min-h-0 flex flex-col relative bg-[var(--pplx-bg)]">
            <div
              className={`flex-1 min-h-0 w-full flex justify-center overflow-auto ${
                previewViewport === 'desktop' ? '' : 'py-3 px-2 bg-[#ECEAE4] dark:bg-[#191816]'
              }`}
            >
              <iframe
                key={previewKey}
                ref={iframeRef}
                title={`Pratinjau ${project.name}`}
                sandbox="allow-scripts"
                srcDoc={previewSrcDoc}
                style={{
                  width:
                    previewViewport === 'mobile'
                      ? '390px'
                      : previewViewport === 'tablet'
                      ? '768px'
                      : '100%',
                  maxWidth: '100%',
                }}
                className={`h-full border-0 bg-white ${
                  previewViewport === 'desktop'
                    ? 'w-full'
                    : 'rounded-xl border border-[var(--pplx-border-strong)] shadow-sm shrink-0'
                }`}
              />
            </div>

            {consoleOpen && (
              <div
                aria-label="Konsol runtime pratinjau"
                className="shrink-0 max-h-40 border-t border-[var(--pplx-border)] bg-[#161513] text-[#F4F2ED] flex flex-col"
              >
                <div className="px-3 py-1.5 border-b border-white/10 flex items-center justify-between text-[11px] font-pplx-mono">
                  <span className="inline-flex items-center gap-1.5 text-[#C8C3B9]">
                    <Terminal className="w-3 h-3" />
                    <span>Konsol Runtime ({consoleLogs.length})</span>
                  </span>
                  <div className="flex items-center gap-2">
                    {consoleLogs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setConsoleLogs([])}
                        className="text-[#9B968D] hover:text-white cursor-pointer"
                      >
                        Bersihkan
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConsoleOpen(false)}
                      aria-label="Tutup konsol"
                      className="text-[#9B968D] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1 font-pplx-mono text-[11.5px]">
                  {consoleLogs.length === 0 ? (
                    <div className="text-[#8E8A82]">Tidak ada error runtime pada pratinjau.</div>
                  ) : (
                    consoleLogs.map((entry) => (
                      <div key={entry.id} className="flex items-start gap-2 text-red-300">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
                        <span className="break-words">{entry.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Element Inspector Popover (matching Screenshot 8) */}
            {inspectorEnabled && selectedElement && (
              <div
                data-slot="element-inspector-popover"
                className="absolute right-3 top-3 z-30 w-[300px] max-w-[calc(100%-24px)] max-h-[calc(100%-70px)] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-2xl p-3 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-pplx-mono px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                    &lt;{selectedElement.tagName}&gt;
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedElement(null)}
                    aria-label="Tutup inspektor"
                    className="p-1 rounded hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Describe a change AI quick-edit */}
                <form onSubmit={handleSubmitAiElementChange} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={aiEditPrompt}
                    onChange={(e) => setAiEditPrompt(e.target.value)}
                    placeholder="Jelaskan perubahan (AI)…"
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[12px] text-[var(--pplx-ink)] focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={isApplyingAiEdit || !aiEditPrompt.trim()}
                    aria-label="Terapkan edit AI"
                    className="p-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white disabled:opacity-45 cursor-pointer"
                  >
                    {isApplyingAiEdit ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                  </button>
                </form>

                {/* Text content */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-medium text-[var(--pplx-ink-secondary)]">
                    Konten teks
                  </label>
                  <textarea
                    rows={2}
                    value={selectedElement.textContent}
                    onChange={(e) => handleLiveElementPatch({ textContent: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[12px] text-[var(--pplx-ink)] resize-none focus:outline-none focus:border-blue-500"
                  />
                </div>

                {/* Style / Layout Switcher */}
                <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--pplx-surface-soft)]">
                  <button
                    type="button"
                    onClick={() => setInspectorSubTab('style')}
                    className={`py-1 rounded-md text-[11.5px] font-medium cursor-pointer ${
                      inspectorSubTab === 'style'
                        ? 'bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-2xs'
                        : 'text-[var(--pplx-ink-secondary)]'
                    }`}
                  >
                    Gaya
                  </button>
                  <button
                    type="button"
                    onClick={() => setInspectorSubTab('layout')}
                    className={`py-1 rounded-md text-[11.5px] font-medium cursor-pointer ${
                      inspectorSubTab === 'layout'
                        ? 'bg-[var(--pplx-surface)] text-[var(--pplx-ink)] shadow-2xs'
                        : 'text-[var(--pplx-ink-secondary)]'
                    }`}
                  >
                    Tata letak
                  </button>
                </div>

                {inspectorSubTab === 'style' ? (
                  <div className="space-y-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Warna teks</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={
                            /^#[0-9a-fA-F]{6}$/.test(selectedElement.styles.color)
                              ? selectedElement.styles.color
                              : '#1F1E1C'
                          }
                          onChange={(e) =>
                            handleLiveElementPatch({ styles: { color: e.target.value } })
                          }
                          className="w-6 h-6 rounded border-0 cursor-pointer"
                        />
                        <span className="font-pplx-mono text-[11px] w-16 text-right">
                          {selectedElement.styles.color}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Latar belakang</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          value={
                            /^#[0-9a-fA-F]{6}$/.test(selectedElement.styles.backgroundColor)
                              ? selectedElement.styles.backgroundColor
                              : '#FFFFFF'
                          }
                          onChange={(e) =>
                            handleLiveElementPatch({ styles: { backgroundColor: e.target.value } })
                          }
                          className="w-6 h-6 rounded border-0 cursor-pointer"
                        />
                        <span className="font-pplx-mono text-[11px] w-16 text-right truncate">
                          {selectedElement.styles.backgroundColor}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Ukuran font</span>
                      <select
                        value={selectedElement.styles.fontSize}
                        onChange={(e) =>
                          handleLiveElementPatch({ styles: { fontSize: e.target.value } })
                        }
                        className="px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11.5px]"
                      >
                        {['12px', '14px', '16px', '18px', '22px', '28px', '36px', '44px'].map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Radius sudut</span>
                      <select
                        value={selectedElement.styles.borderRadius}
                        onChange={(e) =>
                          handleLiveElementPatch({ styles: { borderRadius: e.target.value } })
                        }
                        className="px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11.5px]"
                      >
                        {['0px', '6px', '10px', '16px', '9999px'].map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Display</span>
                      <select
                        value={selectedElement.styles.display}
                        onChange={(e) =>
                          handleLiveElementPatch({ styles: { display: e.target.value } })
                        }
                        className="px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11.5px]"
                      >
                        {['block', 'inline-block', 'flex', 'inline-flex', 'grid', 'none'].map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--pplx-ink-secondary)]">Padding</span>
                      <select
                        value={selectedElement.styles.padding}
                        onChange={(e) =>
                          handleLiveElementPatch({ styles: { padding: e.target.value } })
                        }
                        className="px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-bg)] text-[11.5px]"
                      >
                        {['0px', '8px', '12px 20px', '20px', '32px'].map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handlePersistElementPatch}
                  className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-medium cursor-pointer"
                >
                  Simpan Perubahan ke Kode
                </button>
              </div>
            )}

            {/* Floating Bottom Dark Toolbar */}
            <div
              className={`absolute ${
                project.hideBadge ? 'bottom-3' : 'bottom-12'
              } left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 whitespace-nowrap px-2.5 py-1.5 rounded-xl bg-[#1F1E1C] text-[#FAF9F5] shadow-lg border border-white/10`}
            >
              <button
                type="button"
                onClick={() => setInspectorEnabled((v) => !v)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer ${
                  inspectorEnabled ? 'bg-blue-600 text-white' : 'hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>{inspectorEnabled ? 'Inspektor Aktif · Klik Elemen' : 'Edit Visual & AI'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorEnabled(true);
                  setInspectorSubTab('style');
                }}
                aria-label="Edit Gaya"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <Paintbrush className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectorEnabled(true);
                  setInspectorSubTab('layout');
                }}
                aria-label="Edit Teks & Tata Letak"
                className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <Type className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* CODE TAB */}
        {activeTab === 'code' && (
          <div className="flex-1 min-h-0 flex flex-col sm:flex-row overflow-hidden">
            {/* Left / Top File Tree */}
            <div className="w-full max-h-32 sm:max-h-none sm:w-48 md:w-52 min-h-0 shrink-0 border-b sm:border-b-0 sm:border-r border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex flex-col overflow-y-auto overscroll-contain p-2 space-y-1">
              <div className="flex items-center justify-between px-2 py-1 text-[11px] font-pplx-mono uppercase tracking-wider text-[var(--pplx-ink-muted)]">
                <span>Files ({safeFiles.length})</span>
                <button
                  type="button"
                  onClick={() => setAddingFile((v) => !v)}
                  aria-label="Tambah file baru"
                  className="p-0.5 rounded hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {addingFile && (
                <div className="flex items-center gap-1 px-1 pb-1">
                  <input
                    type="text"
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="styles.css"
                    className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11.5px]"
                  />
                  <button
                    type="button"
                    onClick={handleAddFile}
                    className="px-2 py-1 rounded bg-[var(--pplx-accent)] text-white text-[11px] cursor-pointer"
                  >
                    Ok
                  </button>
                </div>
              )}
              {safeFiles.map((file) => (
                <div
                  key={file.path}
                  className={`group flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] ${
                    activeFile?.path === file.path
                      ? 'bg-[var(--pplx-surface-soft)] font-medium text-[var(--pplx-ink)]'
                      : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]/50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectFile(file.path)}
                    className="flex-1 min-w-0 flex items-center gap-2 py-0.5 text-left cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-[var(--pplx-accent)] shrink-0" />
                    <span className="truncate">{file.path}</span>
                  </button>
                  {safeFiles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDeleteFile(file.path)}
                      aria-label={`Hapus file ${file.path}`}
                      title={`Hapus ${file.path}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:text-red-600 text-[var(--pplx-ink-muted)] transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Right Syntax-Highlighted Editor */}
            <WorkspaceCodeEditor
              file={activeFile}
              value={codeDraft}
              onChange={setCodeDraft}
              onSave={handleSaveCodeDraft}
            />
          </div>
        )}

        {/* SETTINGS / DOMAIN / SEO TAB (matching Screenshots 3 & 5) */}
        {(activeTab === 'settings' || activeTab === 'domain' || activeTab === 'seo') && (
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* Left Vertical Settings Icon Rail */}
            <div className="w-12 shrink-0 border-r border-[var(--pplx-border)] bg-[var(--pplx-bg)] flex flex-col items-center py-3 gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                aria-label="Pengaturan Umum"
                title="Umum"
                className={`p-2 rounded-lg cursor-pointer ${
                  activeTab === 'settings'
                    ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('seo')}
                aria-label="Pengaturan SEO"
                title="SEO"
                className={`p-2 rounded-lg cursor-pointer ${
                  activeTab === 'seo'
                    ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
                }`}
              >
                <SearchCheck className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('domain')}
                aria-label="Pengaturan Domain"
                title="Domain"
                className={`p-2 rounded-lg cursor-pointer ${
                  activeTab === 'domain'
                    ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
                    : 'text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)]'
                }`}
              >
                <Globe className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('database')}
                aria-label="Database"
                title="Database"
                className="p-2 rounded-lg text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
              >
                <Database className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-5 bg-[var(--pplx-surface)]">
              {activeTab === 'settings' && (
                <>
                  <h2 className="text-[16px] font-semibold text-[var(--pplx-ink)]">Umum</h2>
                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      {editingTitle ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            className="flex-1 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[13.5px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateProject({
                                ...project,
                                name: titleDraft.trim() || project.name,
                                updatedAt: new Date().toISOString(),
                              });
                              setEditingTitle(false);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[12px] cursor-pointer"
                          >
                            Simpan
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[14.5px]">{project.name}</span>
                          <button
                            type="button"
                            onClick={() => setEditingTitle(true)}
                            className="text-[11.5px] text-[var(--pplx-accent)] hover:underline cursor-pointer"
                          >
                            Ubah nama
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                      <span className="text-[var(--pplx-ink-muted)]">Fitur:</span>
                      {safeFeatures.map((ft) => (
                        <span
                          key={ft}
                          className="px-2 py-0.5 rounded-md border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[var(--pplx-ink-secondary)]"
                        >
                          {ft}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                      Publikasi &amp; Akses
                    </h3>
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                          {project.published ? 'Dipublikasikan secara publik' : 'Belum dipublikasikan'}
                        </div>
                        <div className="text-[12px] text-[var(--pplx-ink-secondary)] mt-0.5">
                          {project.publishedUrl ||
                            'Situs web Anda hanya terlihat di pratinjau lokal hingga dipublikasikan.'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleTogglePublish}
                        className="px-3 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[12px] font-medium shrink-0 cursor-pointer"
                      >
                        {project.published ? 'Nonaktifkan' : 'Publikasikan'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">Lanjutan</h3>
                    <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--pplx-ink)]">
                          Sembunyikan lencana perfelyniX&apos;s
                        </div>
                        <div className="text-[12px] text-[var(--pplx-ink-secondary)]">
                          Hapus lencana &ldquo;Built with perfelyniX&apos;s&rdquo; dari situs pratinjau.
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={project.hideBadge}
                        onClick={() =>
                          onUpdateProject({
                            ...project,
                            hideBadge: !project.hideBadge,
                            updatedAt: new Date().toISOString(),
                          })
                        }
                        className={`w-10 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                          project.hideBadge ? 'bg-blue-600' : 'bg-[var(--pplx-border-strong)]'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                            project.hideBadge ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'seo' && (
                <>
                  <h2 className="text-[16px] font-semibold text-[var(--pplx-ink)]">
                    Optimasi Mesin Pencari (SEO)
                  </h2>
                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium">Dukungan SEO Lanjutan</div>
                      <div className="text-[12px] text-[var(--pplx-ink-secondary)]">
                        Optimalkan metadata judul, deskripsi, dan audit struktur semantik.
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={safeSeo.advancedSeoEnabled}
                      onClick={() =>
                        onUpdateProject({
                          ...project,
                          seo: {
                            ...safeSeo,
                            advancedSeoEnabled: !safeSeo.advancedSeoEnabled,
                          },
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className={`w-10 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                        safeSeo.advancedSeoEnabled
                          ? 'bg-blue-600'
                          : 'bg-[var(--pplx-border-strong)]'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                          safeSeo.advancedSeoEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-3">
                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium">Judul Meta</span>
                      <input
                        type="text"
                        value={safeSeo.title}
                        onChange={(e) =>
                          onUpdateProject({
                            ...project,
                            seo: { ...safeSeo, title: e.target.value },
                          })
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)]"
                      />
                    </label>
                    <label className="block space-y-1 text-[12px]">
                      <span className="font-medium">Deskripsi Meta</span>
                      <textarea
                        rows={2}
                        value={safeSeo.description}
                        onChange={(e) =>
                          onUpdateProject({
                            ...project,
                            seo: { ...safeSeo, description: e.target.value },
                          })
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] resize-none"
                      />
                    </label>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[13px] font-semibold">Audit SEO Real-time</div>
                    <div className="space-y-2">
                      {seoAuditChecks.map((chk) => (
                        <div
                          key={chk.id}
                          className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] px-3.5 py-2.5 flex items-start justify-between gap-2"
                        >
                          <div>
                            <div className="text-[12.5px] font-medium">{chk.label}</div>
                            <div className="text-[11.5px] text-[var(--pplx-ink-secondary)]">
                              {chk.detail}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${
                              chk.passed
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {chk.passed ? 'Lolos' : 'Perlu Perhatian'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'domain' && (
                <>
                  <h2 className="text-[16px] font-semibold text-[var(--pplx-ink)]">Domain Kustom</h2>
                  <div className="rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-4 space-y-3">
                    <div className="text-[12.5px] text-[var(--pplx-ink-secondary)]">
                      Hubungkan domain kustom ke situs workspace Anda dan arahkan CNAME ke edge routing perfelyniX&apos;s.
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={domainInput}
                        onChange={(e) => setDomainInput(e.target.value)}
                        placeholder="app.domainanda.com"
                        className="flex-1 px-3 py-1.5 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[13px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateProject({
                            ...project,
                            seo: { ...safeSeo, canonicalDomain: domainInput.trim() },
                            updatedAt: new Date().toISOString(),
                          });
                          onNotify?.('Domain Disimpan', domainInput.trim() || 'Dihapus', 'success');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[12px] font-medium cursor-pointer"
                      >
                        Hubungkan
                      </button>
                    </div>
                    <div className="rounded-lg bg-[var(--pplx-surface)] border border-[var(--pplx-border)] p-3 font-pplx-mono text-[11.5px] space-y-1">
                      <div>Tipe: CNAME · Host: @ / www</div>
                      <div>Target: edge.perfelynix.ai</div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* DATABASE TAB (matching Screenshot 4) */}
        {activeTab === 'database' && (
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <div className="w-44 sm:w-52 min-h-0 shrink-0 border-r border-[var(--pplx-border)] bg-[var(--pplx-bg)] p-2.5 space-y-1 overflow-y-auto overscroll-contain">
              <div className="flex items-center justify-between px-2 py-1 text-[11px] font-pplx-mono uppercase tracking-wider text-[var(--pplx-ink-muted)]">
                <span>Tabel ({safeDbTables.length})</span>
                <button
                  type="button"
                  onClick={() => setAddingTable((v) => !v)}
                  aria-label="Buat tabel baru"
                  className="p-0.5 rounded hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              {addingTable && (
                <div className="flex items-center gap-1 pb-1">
                  <input
                    type="text"
                    value={newTableName}
                    onChange={(e) => setNewTableName(e.target.value)}
                    placeholder="users"
                    className="flex-1 min-w-0 px-2 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11.5px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newTableName.trim().replace(/\W+/g, '_');
                      if (!clean) return;
                      const tbl: WorkspaceDbTable = {
                        name: clean,
                        columns: [
                          { name: 'id', type: 'number' },
                          { name: 'name', type: 'text' },
                        ],
                        rows: [{ id: 1, name: 'Item 1' }],
                      };
                      onUpdateProject({
                        ...project,
                        dbTables: [...safeDbTables, tbl],
                        updatedAt: new Date().toISOString(),
                      });
                      setActiveTableName(clean);
                      setNewTableName('');
                      setAddingTable(false);
                    }}
                    className="px-2 py-1 rounded bg-[var(--pplx-accent)] text-white text-[11px] cursor-pointer"
                  >
                    Ok
                  </button>
                </div>
              )}
              {safeDbTables.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  onClick={() => setActiveTableName(t.name)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[12px] cursor-pointer ${
                    activeTable?.name === t.name
                      ? 'bg-[var(--pplx-surface-soft)] font-medium text-[var(--pplx-ink)]'
                      : 'text-[var(--pplx-ink-secondary)] hover:bg-[var(--pplx-surface-soft)]/50'
                  }`}
                >
                  <span className="truncate">{t.name}</span>
                  <span className="font-pplx-mono text-[10.5px] text-[var(--pplx-ink-muted)]">
                    {t.rows.length}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex-1 min-w-0 flex flex-col overflow-hidden bg-[var(--pplx-surface)]">
              {!activeTable ? (
                <div className="p-6 text-[13px] text-[var(--pplx-ink-secondary)]">
                  Belum ada tabel database. Klik tombol + di kiri untuk membuat tabel baru.
                </div>
              ) : (
                <>
                  <div className="px-3.5 py-2.5 border-b border-[var(--pplx-border)] flex flex-wrap items-center justify-between gap-2 bg-[var(--pplx-bg)]/50">
                    <div className="text-[13px] font-semibold">
                      {activeTable.name}{' '}
                      <span className="font-normal text-[12px] text-[var(--pplx-ink-muted)]">
                        ({activeTable.rows.length} rekaman)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveTable((tbl) => {
                            const nextRow: Record<string, string | number | boolean> = {};
                            for (const col of tbl.columns) {
                              nextRow[col.name] =
                                col.name === 'id'
                                  ? tbl.rows.length + 1
                                  : col.type === 'number'
                                  ? 0
                                  : col.type === 'boolean'
                                  ? false
                                  : '';
                            }
                            return { ...tbl, rows: [...tbl.rows, nextRow] };
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--pplx-btn-dark)] text-white text-[11.5px] font-medium cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Tambah</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingCol((v) => !v)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[11.5px] font-medium cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Kolom</span>
                      </button>
                    </div>
                  </div>

                  {addingCol && (
                    <div className="px-3.5 py-2 border-b border-[var(--pplx-border)] flex items-center gap-2 bg-[var(--pplx-bg)]">
                      <input
                        type="text"
                        value={newColName}
                        onChange={(e) => setNewColName(e.target.value)}
                        placeholder="nama_kolom"
                        className="px-2.5 py-1 rounded border border-[var(--pplx-border)] bg-[var(--pplx-surface)] text-[12px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const col = newColName.trim().replace(/\W+/g, '_');
                          if (!col) return;
                          updateActiveTable((tbl) => ({
                            ...tbl,
                            columns: [...tbl.columns, { name: col, type: 'text' }],
                            rows: tbl.rows.map((r) => ({ ...r, [col]: '' })),
                          }));
                          setNewColName('');
                          setAddingCol(false);
                        }}
                        className="px-2.5 py-1 rounded bg-[var(--pplx-accent)] text-white text-[12px] cursor-pointer"
                      >
                        Tambah Kolom
                      </button>
                    </div>
                  )}

                  <div className="flex-1 min-h-0 overflow-auto overscroll-contain">
                    <table className="w-full text-[12.5px] border-collapse">
                      <thead>
                        <tr className="bg-[var(--pplx-surface-soft)]">
                          {activeTable.columns.map((c) => (
                            <th
                              key={c.name}
                              className="text-left px-3 py-2 border-b border-[var(--pplx-border)] font-semibold"
                            >
                              <span>{c.name}</span>
                              <span className="ml-1.5 text-[10px] font-pplx-mono text-[var(--pplx-ink-muted)]">
                                {c.type}
                              </span>
                            </th>
                          ))}
                          <th className="w-10 border-b border-[var(--pplx-border)]" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--pplx-border)]">
                        {activeTable.rows.map((row, rIdx) => (
                          <tr key={rIdx} className="hover:bg-[var(--pplx-surface-soft)]/35">
                            {activeTable.columns.map((col) => (
                              <td key={col.name} className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={String(row[col.name] ?? '')}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    updateActiveTable((tbl) => ({
                                      ...tbl,
                                      rows: tbl.rows.map((r, i) =>
                                        i === rIdx
                                          ? {
                                              ...r,
                                              [col.name]:
                                                col.type === 'number' && !Number.isNaN(Number(val)) && val !== ''
                                                  ? Number(val)
                                                  : col.type === 'boolean'
                                                  ? val === 'true'
                                                  : val,
                                            }
                                          : r
                                      ),
                                    }));
                                  }}
                                  className="w-full px-1.5 py-1 rounded bg-transparent hover:bg-[var(--pplx-bg)] focus:bg-[var(--pplx-bg)] focus:outline-none text-[12.5px]"
                                />
                              </td>
                            ))}
                            <td className="px-2 py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  updateActiveTable((tbl) => ({
                                    ...tbl,
                                    rows: tbl.rows.filter((_, i) => i !== rIdx),
                                  }))
                                }
                                aria-label="Hapus baris"
                                className="p-1 rounded text-[var(--pplx-ink-muted)] hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
