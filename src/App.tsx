import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { CheckCheck, Keyboard, LayoutGrid, Plug, ShieldCheck } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { NotificationBell } from '@/components/ui/notification-bell';
import {
  auth,
  createSharedSnapshotInFirestore,
  deleteArtifactInFirestore,
  deleteProjectInFirestore,
  deleteSessionInFirestore,
  ensureUserProfile,
  loadSharedSnapshotFromFirestore,
  loadUserWorkspace,
  saveArtifactToFirestore,
  saveAutomationToFirestore,
  saveProjectToFirestore,
  saveSessionAndMessageToFirestore,
  saveTeammateToFirestore,
  signInWithGooglePopup,
  signOutFirebase,
  testFirestoreConnection,
  toggleSessionPinInFirestore,
  updateMessageFeedbackInFirestore,
  updateUserPlanInFirestore,
} from './lib/firebase';
import { isAllowedPerfelynixOrigin } from './lib/google-oauth';
import {
  AUTO_CONVERT_HARD_LIMIT,
  classifyTaskOperation,
  CONNECTORS,
  DEFAULT_USER_SETTINGS,
  formatAuthErrorMessage,
  getHomeHeroState,
  GUEST_CHAT_LIMIT,
  isGuestChatLimitReached,
  parseSseBufferEvents,
  resolveComposerSubmission,
  validateHermesModelId,
} from './lib/perplexity-utils';
import { createStarterWorkspaceProject } from './lib/response-protocol';
import { ToastStack } from './components/BenchoBlocks';
import {
  AuthModal,
  CommandSearchModal,
  CreateProjectModal,
  CreateTeammateModal,
  FloatingAuthCard,
  KeyboardShortcutsModal,
  PlansModal,
  SecurityArchitectureModal,
  SettingsModal,
  type SettingsTabId,
  ShareModal,
  VoiceModeModal,
} from './components/Modals';
import {
  IncognitoIcon,
  KimiSidebarRailIcon,
  PerfelynixLogoMark,
  PerfelynixLogoWord,
  PplxIconCompass,
  PplxIconComputer,
  PplxIconComputerMark,
  PplxIconFlask,
  PplxIconGavel,
  PplxIconHeart,
  PplxIconSearch,
  PplxIconTrendingUp,
  PplxIconX,
} from './components/PerplexityIcons';
import { SearchComposer } from './components/SearchComposer';
import { Sidebar } from './components/Sidebar';
import { TeammatesDashboard } from './components/TeammatesDashboard';
import { ThreadView } from './components/ThreadView';
import {
  ArtifactsView,
  AutomationsView,
  type ComposerBridgeProps,
  HubFeedView,
  PluginsView,
} from './components/WorkspaceViews';
import type {
  AppToast,
  ArtifactItem,
  AttachedFile,
  AutomationItem,
  CapabilityId,
  ComputerEffort,
  ConnectorId,
  CustomMcpServerItem,
  ElementInspectorSelection,
  GeneratedMediaItem,
  HermesClusterStatus,
  ModelId,
  NavView,
  PerplexityUser,
  PlanTier,
  PluginConnectionState,
  PluginItem,
  ProjectItem,
  PublicActivityEvent,
  RichBlock,
  RichCodeBlock,
  SearchMode,
  SearchPlan,
  SessionMessage,
  SessionThread,
  StorageQuotaStatus,
  TaskOperationCategory,
  TeammateItem,
  TeammateRunRecord,
  UserSettingsProfile,
  WebImageItem,
  WorkspaceActionItem,
  WorkspaceProject,
} from './types/perplexity';

const INITIAL_PLUGINS: PluginItem[] = CONNECTORS.map((c) => ({
  id: c.id,
  name: c.label,
  category: c.badge,
  description: c.description,
  enabled: c.id === 'web' || c.id === 'academic' || c.id === 'code',
  requiresAtTrigger: true,
}));

export default function App() {
  const [user, setUser] = useState<PerplexityUser | null>(null);
  const [activeView, setActiveView] = useState<NavView>('home');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(264);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [incognito, setIncognito] = useState(false);
  const [appsMenuOpen, setAppsMenuOpen] = useState(false);
  const [usageMenuOpen, setUsageMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [floatingAuthDismissed, setFloatingAuthDismissed] = useState(false);

  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      title: string;
      detail: string;
      time: string;
      read: boolean;
      targetView?: NavView;
    }>
  >([
    {
      id: 'notif-welcome',
      title: "perfelyniX's workspace ready",
      detail: 'Press ⌘K to jump between sessions, projects, and Computer workflows.',
      time: 'Just now',
      read: false,
      targetView: 'home',
    },
    {
      id: 'notif-automations',
      title: 'Scheduled Automations available',
      detail: 'Hold the Send button in Automations to pick Daily, Hourly, or Weekly cadence.',
      time: '2m ago',
      read: false,
      targetView: 'automations',
    },
  ]);

  // Workspace collections
  const [sessions, setSessions] = useState<SessionThread[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [teammates, setTeammates] = useState<TeammateItem[]>([]);
  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>(INITIAL_PLUGINS);
  const [storageStatus, setStorageStatus] = useState<StorageQuotaStatus | null>(null);
  const [quotaAlert, setQuotaAlert] = useState<string | null>(null);
  const [pluginStates, setPluginStates] = useState<Record<string, PluginConnectionState>>({});
  const [customMcpServers, setCustomMcpServers] = useState<CustomMcpServerItem[]>([]);
  const [hermesCluster, setHermesCluster] = useState<HermesClusterStatus | null>(null);
  const [pluginsInitialTab, setPluginsInitialTab] = useState<'plugins' | 'skills'>('plugins');

  // Composer state
  const [homeQuery, setHomeQuery] = useState('');
  const [followUpQuery, setFollowUpQuery] = useState('');
  const [mode, setMode] = useState<SearchMode>('search');
  const [model, setModel] = useState<ModelId>(() => {
    try {
      const saved = localStorage.getItem('pplx_selected_model');
      return (saved as ModelId) || 'best';
    } catch {
      return 'best';
    }
  });
  const [hermesSubModel, setHermesSubModel] = useState<string>(() => {
    try {
      return validateHermesModelId(localStorage.getItem('pplx_hermes_submodel')) || 'deepseek-v4.1-flash';
    } catch {
      return 'deepseek-v4.1-flash';
    }
  });
  const [capability, setCapability] = useState<CapabilityId>('auto');
  const [effort, setEffort] = useState<ComputerEffort>('light');
  const [connector, setConnector] = useState<ConnectorId | null>(null);
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem('pplx_selected_model', model);
    } catch {
      // ignore storage failure
    }
  }, [model]);

  // Streaming state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingQuery, setStreamingQuery] = useState<string | null>(null);
  const [streamingAnswer, setStreamingAnswer] = useState('');
  const [streamingActivityEvents, setStreamingActivityEvents] = useState<PublicActivityEvent[]>([]);
  const [streamingTaskCategory, setStreamingTaskCategory] = useState<TaskOperationCategory | null>(null);
  const [streamingMedia, setStreamingMedia] = useState<GeneratedMediaItem[]>([]);
  const [streamingAttachments, setStreamingAttachments] = useState<AttachedFile[]>([]);
  const [streamingSteps, setStreamingSteps] = useState<string[]>([]);
  const [streamingSources, setStreamingSources] = useState<SessionMessage['sources']>([]);
  const [streamingSearchPlan, setStreamingSearchPlan] = useState<SearchPlan | null>(null);
  const [streamingWorkspaceActions, setStreamingWorkspaceActions] = useState<WorkspaceActionItem[]>([]);
  const [streamingWebImages, setStreamingWebImages] = useState<WebImageItem[]>([]);
  const [streamingRichBlocks, setStreamingRichBlocks] = useState<RichBlock[]>([]);
  const [workspacePaneOpen, setWorkspacePaneOpen] = useState(false);
  const [streamingModelMeta, setStreamingModelMeta] = useState<{
    modelUsed: string;
    providerUsed: string;
  } | null>(null);
  const [streamingError, setStreamingError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const sessionsRef = useRef<SessionThread[]>(sessions);
  const workspaceHydratedRef = useRef(false);

  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  // Toast & Guest quota state
  const [toasts, setToasts] = useState<AppToast[]>([]);
  const [guestChatCount, setGuestChatCount] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('pplx_guest_chat_count') || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });

  // User Settings & Theme
  const [userSettings, setUserSettings] = useState<UserSettingsProfile>(() => {
    try {
      const raw = localStorage.getItem('pplx_user_settings');
      if (raw) {
        return { ...DEFAULT_USER_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettingsProfile>) };
      }
    } catch {
      // ignore invalid storage cache
    }
    return DEFAULT_USER_SETTINGS;
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // Modals
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPrefillEmail, setAuthPrefillEmail] = useState('');
  const [plansModalOpen, setPlansModalOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>('account');
  const [commandModalOpen, setCommandModalOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [createTeammateOpen, setCreateTeammateOpen] = useState(false);
  const [securityArchOpen, setSecurityArchOpen] = useState(false);
  const [shareMessage, setShareMessage] = useState<SessionMessage | null>(null);

  const homeInputRef = useRef<HTMLTextAreaElement>(null);
  const appsMenuRef = useRef<HTMLDivElement>(null);
  const oauthTokenRef = useRef<string | null>(null);

  const getAuthHeaders = useCallback(async (extra: Record<string, string> = {}) => {
    const headers: Record<string, string> = { ...extra };
    if (oauthTokenRef.current) {
      headers.Authorization = `Bearer ${oauthTokenRef.current}`;
      return headers;
    }
    const currentFb = auth.currentUser;
    if (currentFb) {
      try {
        const idToken = await currentFb.getIdToken();
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      } catch {
        // fallback to session/guest cookie when token retrieval fails transiently
      }
    }
    return headers;
  }, []);

  const pushNotification = useCallback(
    (title: string, detail: string, targetView?: NavView) => {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          detail,
          time: 'Just now',
          read: false,
          targetView,
        },
        ...prev.slice(0, 14),
      ]);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (title: string, description?: string, variant: AppToast['variant'] = 'info') => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [{ id, title, description, variant }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const playCompletionChime = useCallback(() => {
    if (userSettings.notificationSoundEnabled === false) return;
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.055, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
      gain.connect(ctx.destination);

      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(523.25, now);
      osc1.connect(gain);
      osc1.start(now);
      osc1.stop(now + 0.14);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(659.25, now + 0.11);
      osc2.connect(gain);
      osc2.start(now + 0.11);
      osc2.stop(now + 0.34);

      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 450);
    } catch {
      // ignore audio autoplay restrictions
    }
  }, [userSettings.notificationSoundEnabled]);

  const syncWorkspaceNow = useCallback(
    async (
      nextSessions: SessionThread[],
      nextProjects: ProjectItem[] = projects,
      nextTeammates: TeammateItem[] = teammates,
      nextAutomations: AutomationItem[] = automations
    ) => {
      const nonIncognitoSessions = nextSessions.filter((s) => !s.incognito);
      const cacheKey = `pplx_ws_${user?.uid || 'guest'}`;
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({
            sessions: nonIncognitoSessions,
            projects: nextProjects,
            teammates: nextTeammates,
            automations: nextAutomations,
            artifacts,
          })
        );
      } catch {
        // ignore storage quota errors
      }

      if (incognito) return;
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        await fetch('/api/workspace/sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessions: nonIncognitoSessions,
            projects: nextProjects,
            teammates: nextTeammates,
            automations: nextAutomations,
          }),
        });
      } catch {
        // non-blocking sync
      }
    },
    [user?.uid, incognito, projects, teammates, automations, artifacts, getAuthHeaders]
  );

  const requireAuthForFeature = useCallback(
    (featureName: string): boolean => {
      if (user) return true;
      pushToast(
        'Login diperlukan',
        `Silakan login terlebih dahulu untuk mengakses fitur ${featureName}.`,
        'warning'
      );
      setAuthModalOpen(true);
      return false;
    },
    [user, pushToast]
  );

  // Listen to OS dark/light preference changes when theme === 'system'
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    setSystemPrefersDark(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Close apps/usage/notifications dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (appsMenuRef.current && !appsMenuRef.current.contains(e.target as Node)) {
        setAppsMenuOpen(false);
        setUsageMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Handle ?oauth_error=<msg> fallback redirect & ?share=<id>
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthErr = params.get('oauth_error');
    if (oauthErr) {
      pushToast('Google Sign-In gagal', oauthErr, 'error');
      params.delete('oauth_error');
      const nextQs = params.toString();
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`
      );
    }

    const shareId = params.get('share');
    if (shareId) {
      fetch(`/api/share/${encodeURIComponent(shareId)}`)
        .then(async (resp) => {
          if (resp.ok) {
            const data = (await resp.json()) as { message?: SessionMessage | null };
            if (data.message) return data.message;
          }
          return loadSharedSnapshotFromFirestore(shareId);
        })
        .then((sharedMsg) => {
          if (sharedMsg) {
            const sharedThread: SessionThread = {
              id: sharedMsg.sessionId || `shared-${shareId}`,
              title: (sharedMsg.query || 'Shared Thread').slice(0, 80),
              mode: 'search',
              model: 'best',
              isPinned: false,
              messages: [sharedMsg],
              createdAt: sharedMsg.createdAt || new Date().toISOString(),
              updatedAt: sharedMsg.createdAt || new Date().toISOString(),
            };
            setSessions([sharedThread]);
            setActiveSessionId(sharedThread.id);
            setActiveView('thread');
          }
        })
        .catch(() => {});
    }
  }, [pushToast]);

  const refreshVaultAndCluster = useCallback(
    async (firestoreArtifacts?: ArtifactItem[]) => {
      try {
        const headers = await getAuthHeaders();
        const [artRes, pluginRes, mcpRes, hermesRes, quotaRes, settingsRes] = await Promise.all([
          fetch('/api/artifacts', { headers }),
          fetch('/api/plugins', { headers }),
          fetch('/api/mcp/servers', { headers }),
          fetch('/api/hermes/status', { headers }),
          fetch('/api/auth/guest-quota', { headers }),
          fetch('/api/user/settings', { headers }),
        ]);

        if (mcpRes.ok) {
          const mcpData = (await mcpRes.json()) as { servers?: CustomMcpServerItem[] };
          if (Array.isArray(mcpData.servers)) {
            setCustomMcpServers(mcpData.servers);
          }
        }

        if (settingsRes.ok) {
          const sData = (await settingsRes.json()) as {
            settings?: UserSettingsProfile | null;
          };
          if (sData.settings) {
            setUserSettings(sData.settings);
            try {
              localStorage.setItem('pplx_user_settings', JSON.stringify(sData.settings));
            } catch {
              // ignore storage quota errors
            }
          }
        }

        if (quotaRes.ok) {
          const qData = (await quotaRes.json()) as { used?: number; authenticated?: boolean };
          if (!qData.authenticated && typeof qData.used === 'number') {
            setGuestChatCount((prev) => Math.max(prev, qData.used!));
          }
        }

        if (artRes.ok) {
          const artData = (await artRes.json()) as {
            artifacts?: ArtifactItem[];
            storage?: StorageQuotaStatus;
          };
          if (artData.storage) {
            setStorageStatus(artData.storage);
          }
          if (Array.isArray(artData.artifacts)) {
            if (firestoreArtifacts) {
              const merged = new Map<string, ArtifactItem>();
              for (const item of firestoreArtifacts) merged.set(item.id, item);
              for (const item of artData.artifacts) merged.set(item.id, item);
              setArtifacts(Array.from(merged.values()));
            } else {
              setArtifacts(artData.artifacts);
            }
          }
        }

        if (pluginRes.ok) {
          const pluginData = (await pluginRes.json()) as {
            plugins?: Array<PluginConnectionState & { enabled?: boolean }>;
          };
          if (Array.isArray(pluginData.plugins)) {
            const stateMap: Record<string, PluginConnectionState> = {};
            const enabledMap = new Map<string, PluginConnectionState & { enabled?: boolean }>();
            for (const entry of pluginData.plugins) {
              stateMap[entry.id] = entry;
              enabledMap.set(entry.id, entry);
            }
            setPluginStates((prev) => {
              const merged: Record<string, PluginConnectionState> = {};
              for (const [id, item] of Object.entries(stateMap)) {
                merged[id] = {
                  ...prev[id],
                  ...item,
                  sampleResults: prev[id]?.sampleResults,
                };
              }
              return merged;
            });
            setPlugins((prev) =>
              prev.map((p) => {
                const remote = enabledMap.get(p.id);
                if (!remote) return p;
                return {
                  ...p,
                  enabled: typeof remote.enabled === 'boolean' ? remote.enabled : p.enabled,
                  connected: remote.connected,
                  latencyMs: remote.latencyMs,
                  endpointLabel: remote.endpointLabel,
                };
              })
            );
          }
        }

        if (hermesRes.ok) {
          const hermesData = (await hermesRes.json()) as { cluster?: HermesClusterStatus };
          if (hermesData.cluster) {
            setHermesCluster(hermesData.cluster);
            if (hermesData.cluster.activeHermesModel) {
              setHermesSubModel(
                validateHermesModelId(hermesData.cluster.activeHermesModel) || 'deepseek-v4.1-flash'
              );
            }
          }
        }
      } catch {
        // non-blocking telemetry/vault refresh
      }
    },
    [getAuthHeaders]
  );

  const handleSwitchHermesModel = useCallback(
    async (nextModelId: string) => {
      const validated = validateHermesModelId(nextModelId) || 'deepseek-v4.1-flash';
      setHermesSubModel(validated);
      try {
        localStorage.setItem('pplx_hermes_submodel', validated);
      } catch {
        // ignore storage error
      }
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/hermes/model', {
          method: 'POST',
          headers,
          body: JSON.stringify({ modelId: validated }),
        });
        if (res.ok) {
          const data = (await res.json()) as { cluster?: HermesClusterStatus };
          if (data.cluster) {
            setHermesCluster(data.cluster);
          }
        }
        pushToast('Model Hermes diubah', `Hermes Agent kini memakai ${validated}.`, 'success');
      } catch {
        // keep optimistic local state
      }
    },
    [getAuthHeaders, pushToast]
  );

  // Hydrate auth, Firestore, & VPS workspace
  useEffect(() => {
    testFirestoreConnection().catch(() => {});

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const plan = await ensureUserProfile(
            fbUser.uid,
            fbUser.email || '',
            fbUser.displayName || fbUser.email || 'User',
            fbUser.photoURL || undefined
          );
          setUser({
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: fbUser.displayName || fbUser.email || 'User',
            photoURL: fbUser.photoURL || undefined,
            plan,
            provider: 'google',
          });
          const ws = await loadUserWorkspace(fbUser.uid);
          if (ws.sessions.length > 0) {
            setSessions(ws.sessions);
            setProjects(ws.projects);
            setTeammates(ws.teammates);
            setAutomations(ws.automations);
            setArtifacts(ws.artifacts);
          } else {
            const cached = localStorage.getItem(`pplx_ws_${fbUser.uid}`);
            if (cached) {
              try {
                const parsed = JSON.parse(cached) as {
                  sessions?: SessionThread[];
                  projects?: ProjectItem[];
                  teammates?: TeammateItem[];
                  automations?: AutomationItem[];
                };
                if (parsed.sessions?.length) setSessions(parsed.sessions);
              } catch {
                // ignore corrupt cache
              }
            }
            setProjects(ws.projects);
            setTeammates(ws.teammates);
            setAutomations(ws.automations);
            setArtifacts(ws.artifacts);
          }
          await refreshVaultAndCluster(ws.artifacts);
        } catch (err) {
          console.error('Failed loading Firestore workspace:', err);
          const cached = localStorage.getItem(`pplx_ws_${fbUser.uid}`);
          if (cached) {
            try {
              const parsed = JSON.parse(cached) as {
                sessions?: SessionThread[];
                projects?: ProjectItem[];
                teammates?: TeammateItem[];
                automations?: AutomationItem[];
                artifacts?: ArtifactItem[];
              };
              if (parsed.sessions?.length) setSessions(parsed.sessions);
              if (parsed.projects?.length) setProjects(parsed.projects);
              if (parsed.teammates?.length) setTeammates(parsed.teammates);
              if (parsed.automations?.length) setAutomations(parsed.automations);
              if (parsed.artifacts?.length) setArtifacts(parsed.artifacts);
            } catch {
              // ignore corrupt cache
            }
          }
          await refreshVaultAndCluster();
        } finally {
          workspaceHydratedRef.current = true;
        }
        return;
      }

      // Check Express email session cookie & VPS workspace (supports guests via cookie + localStorage fallback)
      try {
        const res = await fetch('/api/auth/me');
        const data = (await res.json()) as { user: PerplexityUser | null };
        if (data.user) {
          setUser(data.user);
        } else {
          setUser(null);
        }

        const wsRes = await fetch('/api/workspace');
        let hydratedFromServer = false;
        if (wsRes.ok) {
          const wsData = (await wsRes.json()) as {
            snapshot?: {
              sessions?: SessionThread[];
              projects?: ProjectItem[];
              teammates?: TeammateItem[];
              automations?: AutomationItem[];
            };
            artifacts?: ArtifactItem[];
            storage?: StorageQuotaStatus;
          };
          if (wsData.storage) {
            setStorageStatus(wsData.storage);
          }
          if (Array.isArray(wsData.artifacts) && wsData.artifacts.length > 0) {
            setArtifacts(wsData.artifacts);
          }
          const snap = wsData.snapshot;
          if (
            snap &&
            ((snap.sessions && snap.sessions.length > 0) ||
              (snap.projects && snap.projects.length > 0) ||
              (snap.teammates && snap.teammates.length > 0) ||
              (snap.automations && snap.automations.length > 0))
          ) {
            hydratedFromServer = true;
            setSessions(snap.sessions || []);
            setProjects(snap.projects || []);
            setTeammates(snap.teammates || []);
            setAutomations(snap.automations || []);
          }
        }

        if (!hydratedFromServer) {
          const cached = localStorage.getItem(`pplx_ws_${data.user?.uid || 'guest'}`);
          if (cached) {
            try {
              const parsed = JSON.parse(cached) as {
                sessions?: SessionThread[];
                projects?: ProjectItem[];
                teammates?: TeammateItem[];
                automations?: AutomationItem[];
                artifacts?: ArtifactItem[];
              };
              setSessions(parsed.sessions || []);
              setProjects(parsed.projects || []);
              setTeammates(parsed.teammates || []);
              setAutomations(parsed.automations || []);
              if (parsed.artifacts?.length) {
                setArtifacts((prev) => (prev.length > 0 ? prev : parsed.artifacts!));
              }
            } catch {
              // ignore corrupt local cache
            }
          }
        }
        await refreshVaultAndCluster();
      } catch {
        setUser(null);
        await refreshVaultAndCluster();
      } finally {
        workspaceHydratedRef.current = true;
      }
    });

    return () => unsub();
  }, [refreshVaultAndCluster]);

  // Sync non-incognito workspace to VPS vault (+ localStorage fallback for guests & email accounts)
  useEffect(() => {
    if (!workspaceHydratedRef.current) return;
    const nonIncognitoSessions = sessions.filter((s) => !s.incognito);
    try {
      localStorage.setItem(
        `pplx_ws_${user?.uid || 'guest'}`,
        JSON.stringify({
          sessions: nonIncognitoSessions,
          projects,
          teammates,
          automations,
          artifacts,
        })
      );
    } catch {
      // ignore local storage failures
    }

    if (incognito) return;
    if (
      nonIncognitoSessions.length === 0 &&
      projects.length === 0 &&
      teammates.length === 0 &&
      automations.length === 0
    ) {
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        await fetch('/api/workspace/sync', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            sessions: nonIncognitoSessions,
            projects,
            teammates,
            automations,
          }),
        });
      } catch {
        // non-blocking background sync
      }
    }, 600);

    return () => window.clearTimeout(timer);
  }, [user, incognito, sessions, projects, teammates, automations, artifacts, getAuthHeaders]);

  const handleNewThread = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setStreamingQuery(null);
    setStreamingAnswer('');
    setStreamingActivityEvents([]);
    setStreamingTaskCategory(null);
    setStreamingMedia([]);
    setStreamingAttachments([]);
    setStreamingSteps([]);
    setStreamingSources([]);
    setStreamingSearchPlan(null);
    setStreamingWorkspaceActions([]);
    setStreamingWebImages([]);
    setStreamingRichBlocks([]);
    setWorkspacePaneOpen(false);
    setStreamingModelMeta(null);
    setStreamingError(null);
    setActiveSessionId(null);
    setActiveView('home');
    setHomeQuery('');
    window.requestAnimationFrame(() => homeInputRef.current?.focus());
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandModalOpen((v) => !v);
        return;
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setIncognito((v) => !v);
        return;
      }

      if (mod && !e.shiftKey && (e.key.toLowerCase() === 'i' || e.key.toLowerCase() === 'j')) {
        e.preventDefault();
        handleNewThread();
        return;
      }

      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
        return;
      }

      if (mod && e.key === '.') {
        e.preventDefault();
        setMode((m) => (m === 'search' ? 'computer' : 'search'));
        return;
      }

      if (!isTyping && e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape') {
        setAppsMenuOpen(false);
        setUsageMenuOpen(false);
        setNotificationsOpen(false);
        setAuthModalOpen(false);
        setPlansModalOpen(false);
        setSettingsModalOpen(false);
        setCommandModalOpen(false);
        setShortcutsModalOpen(false);
        setVoiceModalOpen(false);
        setCreateProjectOpen(false);
        setCreateTeammateOpen(false);
        setSecurityArchOpen(false);
        setShareMessage(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewThread]);

  const handleGoogleSignIn = async (): Promise<boolean> => {
    const res = await fetch(
      `/api/auth/google/url?origin=${encodeURIComponent(window.location.origin)}`
    );
    const data = (await res.json()) as {
      url?: string;
      error?: string;
      message?: string;
    };
    if (!res.ok || !data.url) {
      throw new Error(
        data.message || data.error || 'Google OAuth sign-in is not configured on this server.'
      );
    }

    const popup = window.open(
      data.url,
      'google_oauth_popup',
      'width=520,height=640,menubar=no,toolbar=no,status=no'
    );
    if (!popup) {
      throw new Error('Popup blocked. Please allow popups for this site to sign in with Google.');
    }

    const result = await new Promise<{
      user: PerplexityUser;
      sessionToken?: string;
    } | null>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.clearInterval(closePoll);
      };

      const onMessage = (event: MessageEvent) => {
        const allowedOrigin = isAllowedPerfelynixOrigin(event.origin, window.location.origin);
        if (!allowedOrigin) return;

        if (event.data?.type === 'GOOGLE_OAUTH_SUCCESS' && event.data?.user) {
          settled = true;
          cleanup();
          resolve({
            user: event.data.user as PerplexityUser,
            sessionToken:
              typeof event.data.sessionToken === 'string' ? event.data.sessionToken : undefined,
          });
        } else if (event.data?.type === 'GOOGLE_OAUTH_ERROR') {
          settled = true;
          cleanup();
          reject(new Error(String(event.data.error || 'Google sign-in failed.')));
        }
      };

      const closePoll = window.setInterval(() => {
        if (popup.closed && !settled) {
          settled = true;
          cleanup();
          resolve(null);
        }
      }, 400);

      window.addEventListener('message', onMessage);
    });

    if (!result) {
      return false;
    }

    if (result.sessionToken) {
      oauthTokenRef.current = result.sessionToken;
    }
    setUser(result.user);

    const headers = await getAuthHeaders();
    const wsRes = await fetch('/api/workspace', { headers });
    if (wsRes.ok) {
      const wsData = (await wsRes.json()) as {
        snapshot?: {
          sessions?: SessionThread[];
          projects?: ProjectItem[];
          teammates?: TeammateItem[];
          automations?: AutomationItem[];
        };
        artifacts?: ArtifactItem[];
        storage?: StorageQuotaStatus;
      };
      if (wsData.storage) setStorageStatus(wsData.storage);
      if (wsData.artifacts) setArtifacts(wsData.artifacts);
      if (wsData.snapshot) {
        setSessions(wsData.snapshot.sessions || []);
        setProjects(wsData.snapshot.projects || []);
        setTeammates(wsData.snapshot.teammates || []);
        setAutomations(wsData.snapshot.automations || []);
      }
    }
    await refreshVaultAndCluster();
    return true;
  };

  const handleUserAuthenticated = useCallback(
    async (authUser: PerplexityUser) => {
      oauthTokenRef.current = null;
      setUser(authUser);
      try {
        const wsRes = await fetch('/api/workspace');
        if (wsRes.ok) {
          const wsData = (await wsRes.json()) as {
            snapshot?: {
              sessions?: SessionThread[];
              projects?: ProjectItem[];
              teammates?: TeammateItem[];
              automations?: AutomationItem[];
            };
            artifacts?: ArtifactItem[];
            storage?: StorageQuotaStatus;
          };
          if (wsData.storage) setStorageStatus(wsData.storage);
          if (wsData.artifacts) setArtifacts(wsData.artifacts);
          if (wsData.snapshot) {
            setSessions(wsData.snapshot.sessions || []);
            setProjects(wsData.snapshot.projects || []);
            setTeammates(wsData.snapshot.teammates || []);
            setAutomations(wsData.snapshot.automations || []);
          }
        }
      } catch {
        // ignore non-blocking hydration failure
      }
      await refreshVaultAndCluster();
    },
    [refreshVaultAndCluster]
  );

  const handleEmailAuth = async (email: string, password: string, displayName?: string) => {
    oauthTokenRef.current = null;
    const res = await fetch('/api/auth/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, displayName }),
    });
    const data = (await res.json()) as { user?: PerplexityUser; error?: string };
    if (!res.ok || !data.user) {
      throw new Error(data.error || 'Email authentication failed.');
    }
    await handleUserAuthenticated(data.user);
  };

  const handleSignOut = async () => {
    oauthTokenRef.current = null;
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    if (auth.currentUser) {
      await signOutFirebase().catch(() => {});
    }
    setUser(null);
    setSessions([]);
    setProjects([]);
    setTeammates([]);
    setAutomations([]);
    setArtifacts([]);
    setCustomMcpServers([]);
    setStorageStatus(null);
    setQuotaAlert(null);
    setActiveSessionId(null);
    setActiveView('home');
    await refreshVaultAndCluster();
  };

  const handleSaveUserSettings = async (next: UserSettingsProfile) => {
    setUserSettings(next);
    try {
      localStorage.setItem('pplx_user_settings', JSON.stringify(next));
    } catch {
      // ignore local storage failures
    }
    if (!user) return;
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/user/settings', {
      method: 'POST',
      headers,
      body: JSON.stringify(next),
    });
    if (res.ok) {
      const data = (await res.json()) as { settings?: UserSettingsProfile };
      if (data.settings) {
        setUserSettings(data.settings);
        try {
          localStorage.setItem('pplx_user_settings', JSON.stringify(data.settings));
        } catch {
          // ignore
        }
      }
    }
    if (next.displayName.trim() && next.displayName.trim() !== user.displayName) {
      setUser((prev) => (prev ? { ...prev, displayName: next.displayName.trim() } : prev));
    }
    pushToast('Settings saved', 'Account preferences and AI Profile synced to Cloud Vault.', 'info');
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    const headers = await getAuthHeaders();
    await fetch('/api/user/delete-account', { method: 'POST', headers });
    oauthTokenRef.current = null;
    if (auth.currentUser) {
      await signOutFirebase().catch(() => {});
    }
    try {
      localStorage.removeItem(`pplx_ws_${user.uid}`);
      localStorage.removeItem('pplx_user_settings');
    } catch {
      // ignore
    }
    setUser(null);
    setUserSettings(DEFAULT_USER_SETTINGS);
    setSessions([]);
    setProjects([]);
    setTeammates([]);
    setAutomations([]);
    setArtifacts([]);
    setCustomMcpServers([]);
    setStorageStatus(null);
    setQuotaAlert(null);
    setActiveSessionId(null);
    setActiveView('home');
    await refreshVaultAndCluster();
    pushToast('Account deleted', 'Your account and Cloud vault data were removed.', 'info');
  };

  const handleSelectPlan = async (plan: PlanTier) => {
    if (!user) {
      setPlansModalOpen(false);
      setAuthModalOpen(true);
      return;
    }
    if (auth.currentUser && user.provider === 'google') {
      await updateUserPlanInFirestore(user.uid, plan);
    }
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/auth/plan', {
      method: 'POST',
      headers,
      body: JSON.stringify({ plan }),
    });
    if (res.ok) {
      const data = (await res.json()) as { storage?: StorageQuotaStatus };
      if (data.storage) {
        setStorageStatus(data.storage);
      }
    }
    setUser({ ...user, plan });
    setQuotaAlert(null);
    pushNotification('Plan updated', `Active workspace tier is now ${plan.toUpperCase()}.`, 'artifacts');
  };

  const runSearch = async (
    queryText: string,
    existingSessionId: string | null,
    overrides?: {
      mode?: SearchMode;
      connector?: ConnectorId | null;
      speakLang?: string;
      keepAsPlainText?: boolean;
    }
  ) => {
    const trimmed = queryText.trim();
    if (!trimmed && attachments.length === 0) return;

    if (!user && isGuestChatLimitReached(guestChatCount)) {
      pushToast(
        'Batas 2 chat tamu tercapai',
        'Pengguna tanpa login dibatasi 2x chat. Silakan login untuk melanjutkan chat.',
        'warning'
      );
      setAuthModalOpen(true);
      return;
    }

    const effectiveMode = overrides?.mode ?? mode;
    const effectiveConnector = overrides?.connector !== undefined ? overrides.connector : connector;
    if (overrides?.mode) setMode(overrides.mode);
    if (overrides?.connector !== undefined) setConnector(overrides.connector);

    const resolvedSubmission = resolveComposerSubmission({
      inputText: trimmed,
      attachments,
      keepAsPlainText: overrides?.keepAsPlainText,
    });
    const effectiveQuery = resolvedSubmission.effectiveQuery;
    const effectiveAttachments = resolvedSubmission.attachments;
    if (!effectiveQuery && effectiveAttachments.length === 0) return;

    if (resolvedSubmission.autoConvertedLongText) {
      pushToast(
        'Teks panjang otomatis menjadi .txt',
        `Input ${trimmed.length.toLocaleString()} karakter dikonversi ke ${effectiveAttachments[0]?.name || 'file.txt'}.`,
        'info'
      );
    }

    const nowIso = new Date().toISOString();
    const targetSessionId = existingSessionId || `sess-${Date.now()}`;
    const existingSession = sessionsRef.current.find((s) => s.id === targetSessionId);
    const createdFreshSession = !existingSession;

    if (!existingSession) {
      const createdSession: SessionThread = {
        id: targetSessionId,
        title: effectiveQuery.slice(0, 64),
        mode: effectiveMode,
        model,
        capability,
        projectId: activeProjectId || undefined,
        isPinned: false,
        incognito,
        messages: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const withCreated = [createdSession, ...sessionsRef.current];
      sessionsRef.current = withCreated;
      setSessions(withCreated);
    }

    setActiveSessionId(targetSessionId);
    setActiveView('thread');
    setHomeQuery('');
    setFollowUpQuery('');
    setAttachments([]);
    setIsStreaming(true);
    setStreamingQuery(effectiveQuery);
    setStreamingAnswer('');
    setStreamingActivityEvents([]);
    setStreamingTaskCategory(
      classifyTaskOperation({
        query: effectiveQuery,
        mode: effectiveMode,
        connector: effectiveConnector,
        attachments: effectiveAttachments,
        hasActiveWorkspace: Boolean(existingSession?.workspace),
        hasActiveTeammates: teammates.some((t) => t.active),
      })
    );
    setStreamingMedia([]);
    setStreamingAttachments(effectiveAttachments);
    setStreamingSteps(["Connecting to perfelyniX's"]);
    setStreamingSources([]);
    setStreamingSearchPlan(null);
    setStreamingWorkspaceActions([]);
    setStreamingWebImages([]);
    setStreamingRichBlocks([]);
    setStreamingModelMeta(null);
    setStreamingError(null);

    const activeProj = projects.find((p) => p.id === activeProjectId);
    const activeTeammatesList = teammates.filter((t) => t.active);
    const activeTeammatePrompt = activeTeammatesList
      .map((t) => `Teammate (${t.name} - ${t.role}): ${t.instructions}`)
      .join('\n');
    const combinedSystemPrompt = [activeProj?.systemPrompt, activeTeammatePrompt]
      .filter(Boolean)
      .join('\n\n');

    const history = (existingSession?.messages || []).map((m) => ({
      query: m.query,
      answer: m.answer,
    }));

    const controller = new AbortController();
    abortControllerRef.current = controller;

    let accAnswer = '';
    let accActivityEvents: PublicActivityEvent[] = [];
    let accTaskCategory: TaskOperationCategory = classifyTaskOperation({
      query: effectiveQuery,
      mode: effectiveMode,
      connector: effectiveConnector,
      attachments: effectiveAttachments,
      hasActiveWorkspace: Boolean(existingSession?.workspace),
      hasActiveTeammates: teammates.some((t) => t.active),
    });
    let accMedia: GeneratedMediaItem[] = [];
    let accSources: SessionMessage['sources'] = [];
    let accRelated: string[] = [];
    let accDiagram: string | undefined;
    let accSearchPlan: SearchPlan | undefined;
    let accWorkspaceActions: WorkspaceActionItem[] = [];
    let accWebImages: WebImageItem[] = [];
    let accRichBlocks: RichBlock[] = [];
    let accWorkspaceSummary: SessionMessage['workspaceSummary'] | undefined;
    let accModelMeta: { modelUsed: string; providerUsed: string } | undefined;
    let generatedTitle: string | undefined;
    let durationMs = 0;

    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const response = await fetch('/api/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query: effectiveQuery,
          mode: effectiveMode,
          model,
          hermesSubModel,
          capability,
          effort,
          connector: effectiveConnector || 'web',
          history,
          projectSystemPrompt: combinedSystemPrompt,
          activeTeammates: activeTeammatesList.map((t) => ({
            id: t.id,
            name: t.name,
            role: t.role,
            instructions: t.instructions,
          })),
          activeWorkspace: existingSession?.workspace || null,
          attachments: effectiveAttachments,
          userSettings,
        }),
        signal: controller.signal,
      });

      if (response.status === 401) {
        const errData = (await response.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          used?: number;
        };
        if (typeof errData.used === 'number') {
          setGuestChatCount(errData.used);
          try {
            localStorage.setItem('pplx_guest_chat_count', String(errData.used));
          } catch {
            // ignore storage failure
          }
        }
        if (createdFreshSession) {
          const rolledBack = sessionsRef.current.filter((s) => s.id !== targetSessionId);
          sessionsRef.current = rolledBack;
          setSessions(rolledBack);
          setActiveSessionId(null);
          setActiveView('home');
        }
        pushToast(
          'Login diperlukan',
          errData.message || 'Batas 2 chat tamu telah habis. Silakan login untuk melanjutkan.',
          'warning'
        );
        setAuthModalOpen(true);
        return;
      }

      if (!response.ok || !response.body) {
        const errText = await response.text();
        throw new Error(errText || 'Search request failed.');
      }

      type SearchSsePayload = {
        type: string;
        id?: string;
        step?: string;
        text?: string;
        used?: number;
        sources?: SessionMessage['sources'];
        media?: GeneratedMediaItem;
        questions?: string[];
        svg?: string;
        durationMs?: number;
        error?: string;
        plan?: SearchPlan;
        action?: WorkspaceActionItem;
        webImages?: WebImageItem[];
        images?: WebImageItem[];
        blocks?: RichBlock[];
        project?: WorkspaceProject;
        modelUsed?: string;
        providerUsed?: string;
        title?: string;
        event?: PublicActivityEvent;
        category?: TaskOperationCategory;
        phase?: string;
        ts?: number;
      };

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedDoneEvent = false;

      const handleParsedEvent = (payload: SearchSsePayload) => {
        if (payload.type === 'guest_quota' && typeof payload.used === 'number') {
          setGuestChatCount(payload.used);
          try {
            localStorage.setItem('pplx_guest_chat_count', String(payload.used));
          } catch {
            // ignore storage failure
          }
        } else if (payload.type === 'heartbeat') {
          // Live stream keepalive heartbeat
        } else if (payload.type === 'task_category' && payload.category) {
          accTaskCategory = payload.category;
          setStreamingTaskCategory(payload.category);
        } else if (payload.type === 'activity' && payload.event) {
          const incomingEv = payload.event;
          const existingIdx = accActivityEvents.findIndex((ev) => ev.id === incomingEv.id);
          if (existingIdx >= 0) {
            accActivityEvents = accActivityEvents.map((ev, idx) =>
              idx === existingIdx ? incomingEv : ev
            );
          } else {
            accActivityEvents = [...accActivityEvents, incomingEv];
          }
          setStreamingActivityEvents(accActivityEvents);
        } else if (payload.type === 'status' && payload.step) {
          setStreamingSteps((prev) =>
            prev.includes(payload.step!) ? prev : [...prev, payload.step!]
          );
        } else if (payload.type === 'search_plan' && payload.plan) {
          accSearchPlan = payload.plan;
          setStreamingSearchPlan(payload.plan);
        } else if (payload.type === 'workspace_action' && payload.action) {
          const incoming = payload.action;
          const idx = accWorkspaceActions.findIndex((a) => a.id === incoming.id);
          if (idx >= 0) {
            accWorkspaceActions = accWorkspaceActions.map((a, i) => (i === idx ? incoming : a));
          } else {
            accWorkspaceActions = [...accWorkspaceActions, incoming];
          }
          setStreamingWorkspaceActions(accWorkspaceActions);
        } else if (
          payload.type === 'web_images' &&
          Array.isArray(payload.webImages || payload.images)
        ) {
          const incomingImages = (payload.webImages || payload.images)!;
          const seen = new Set(accWebImages.map((i) => i.url));
          const merged = [...accWebImages];
          for (const img of incomingImages) {
            if (img?.url && !seen.has(img.url)) {
              seen.add(img.url);
              merged.push(img);
            }
          }
          accWebImages = merged.slice(0, 12);
          setStreamingWebImages(accWebImages);
        } else if (payload.type === 'meta' && payload.modelUsed) {
          accModelMeta = {
            modelUsed: payload.modelUsed,
            providerUsed: payload.providerUsed || "perfelyniX's",
          };
          setStreamingModelMeta(accModelMeta);
        } else if (payload.type === 'title' && payload.title) {
          generatedTitle = payload.title;
          const updatedTitles = sessionsRef.current.map((s) =>
            s.id === targetSessionId ? { ...s, title: payload.title! } : s
          );
          sessionsRef.current = updatedTitles;
          setSessions(updatedTitles);
        } else if (payload.type === 'thought') {
          // Private chain-of-thought MUST NEVER be stored or displayed in UI
        } else if (payload.type === 'chunk' && payload.text) {
          accAnswer += payload.text;
          setStreamingAnswer(accAnswer);
        } else if (payload.type === 'replace_answer' && typeof payload.text === 'string') {
          accAnswer = payload.text;
          setStreamingAnswer(payload.text);
        } else if (payload.type === 'media_pending' && payload.media) {
          const pendingItem: GeneratedMediaItem = {
            ...payload.media,
            status: 'generating',
          };
          const existingIdx = accMedia.findIndex((m) => m.id === pendingItem.id);
          accMedia =
            existingIdx >= 0
              ? accMedia.map((m, i) => (i === existingIdx ? pendingItem : m))
              : [...accMedia, pendingItem];
          setStreamingMedia(accMedia);
        } else if (payload.type === 'media' && payload.media) {
          const readyItem: GeneratedMediaItem = {
            ...payload.media,
            status: payload.media.status || 'ready',
          };
          const existingIdx = accMedia.findIndex((m) => m.id === readyItem.id);
          accMedia =
            existingIdx >= 0
              ? accMedia.map((m, i) => (i === existingIdx ? readyItem : m))
              : [...accMedia, readyItem];
          setStreamingMedia(accMedia);
        } else if (payload.type === 'media_error' && payload.id) {
          accMedia = accMedia.map((m) =>
            m.id === payload.id
              ? {
                  ...m,
                  status: 'error',
                  errorMessage: payload.error || 'Gagal memuat media dari web scrape.',
                }
              : m
          );
          setStreamingMedia(accMedia);
        } else if (payload.type === 'rich_blocks' && Array.isArray(payload.blocks)) {
          accRichBlocks = payload.blocks;
          setStreamingRichBlocks(payload.blocks);
        } else if (payload.type === 'workspace_project' && payload.project) {
          const incomingProject = payload.project;
          accWorkspaceSummary = {
            projectId: incomingProject.id,
            projectName: incomingProject.name,
            editedCount: incomingProject.editedFilesCount || incomingProject.files.length,
            readCount: incomingProject.readFilesCount || incomingProject.files.length,
          };
          const withWorkspace = sessionsRef.current.map((s) =>
            s.id === targetSessionId ? { ...s, workspace: incomingProject } : s
          );
          sessionsRef.current = withWorkspace;
          setSessions(withWorkspace);
          setWorkspacePaneOpen(true);
        } else if (payload.type === 'sources' && payload.sources) {
          accSources = payload.sources;
          setStreamingSources(payload.sources);
        } else if (payload.type === 'diagram' && payload.svg) {
          accDiagram = payload.svg;
        } else if (payload.type === 'related' && payload.questions) {
          accRelated = payload.questions;
        } else if (payload.type === 'done') {
          receivedDoneEvent = true;
          durationMs = payload.durationMs || 0;
        } else if (payload.type === 'error') {
          throw new Error(payload.error || 'Stream error');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          const tail = decoder.decode();
          const flushed = parseSseBufferEvents<SearchSsePayload>(tail, buffer, true);
          buffer = flushed.remainingBuffer;
          for (const ev of flushed.events) {
            handleParsedEvent(ev);
          }
          break;
        }
        const chunkText = decoder.decode(value, { stream: true });
        const parsed = parseSseBufferEvents<SearchSsePayload>(chunkText, buffer, false);
        buffer = parsed.remainingBuffer;
        for (const ev of parsed.events) {
          handleParsedEvent(ev);
        }
      }

      const settledMedia = accMedia.filter(
        (m) => m.status !== 'generating' || Boolean(m.dataUrl) || Boolean(m.videoUrl)
      );
      const hasDeliverableContent =
        accAnswer.trim().length > 0 ||
        settledMedia.length > 0 ||
        accRichBlocks.length > 0 ||
        Boolean(accWorkspaceSummary) ||
        Boolean(accDiagram);

      if (!receivedDoneEvent && !hasDeliverableContent) {
        throw new Error(
          'Koneksi ke model terputus sebelum AI menyelesaikan respons. Tekan Retry untuk mencoba lagi.'
        );
      }

      const settledActivity = accActivityEvents.map((ev) =>
        ev.status === 'active' ? { ...ev, status: 'done' as const } : ev
      );

      const finalMsg: SessionMessage = {
        id: `msg-${Date.now()}`,
        sessionId: targetSessionId,
        query: effectiveQuery,
        answer: accAnswer,
        activityEvents: settledActivity.length > 0 ? settledActivity : undefined,
        taskCategory: accTaskCategory,
        generatedMedia: settledMedia.length > 0 ? settledMedia : undefined,
        webImages: accWebImages.length > 0 ? accWebImages : undefined,
        richBlocks: accRichBlocks.length > 0 ? accRichBlocks : undefined,
        searchPlan: accSearchPlan,
        workspaceActions: accWorkspaceActions.length > 0 ? accWorkspaceActions : undefined,
        workspaceSummary: accWorkspaceSummary,
        attachments: effectiveAttachments.length > 0 ? effectiveAttachments : undefined,
        mode: effectiveMode,
        model,
        capability,
        modelUsed: accModelMeta?.modelUsed,
        providerUsed: accModelMeta?.providerUsed,
        connector: effectiveConnector || 'web',
        durationMs,
        feedback: 'none',
        sources: accSources,
        relatedQuestions: accRelated,
        diagramSvg: accDiagram,
        createdAt: new Date().toISOString(),
      };

      const completedAt = new Date().toISOString();
      let updatedSessionSnapshot: SessionThread | null = null;
      const nextSessionsSnapshot = sessionsRef.current.map((s) => {
        if (s.id !== targetSessionId) return s;
        updatedSessionSnapshot = {
          ...s,
          title: generatedTitle || s.title,
          updatedAt: completedAt,
          messages: [...s.messages, finalMsg],
        };
        return updatedSessionSnapshot;
      });
      sessionsRef.current = nextSessionsSnapshot;
      setSessions(nextSessionsSnapshot);

      if (auth.currentUser && user?.provider === 'google' && !incognito && updatedSessionSnapshot) {
        saveSessionAndMessageToFirestore(user.uid, updatedSessionSnapshot, finalMsg).catch(
          (err) => console.error('Firestore session save failed:', err)
        );
      }
      if (!incognito) {
        syncWorkspaceNow(nextSessionsSnapshot).catch(() => {});
      }

      if (!receivedDoneEvent) {
        pushToast(
          'Respons AI terputus sebagian',
          'Streaming berhenti sebelum selesai penuh — tekan Rewrite jika ingin melanjutkan.',
          'warning'
        );
      } else {
        playCompletionChime();
      }

      if (overrides?.speakLang && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const spokenText = accAnswer.replace(/\[[^\]]*\]|\*\*|`|#|>|\n+/g, ' ').trim().slice(0, 320);
          if (spokenText) {
            const utter = new SpeechSynthesisUtterance(spokenText);
            utter.lang = overrides.speakLang;
            window.speechSynthesis.speak(utter);
          }
        } catch {
          // ignore speech synthesis availability errors
        }
      }
      setStreamingQuery(null);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        if (accAnswer) {
          const stoppedMsg: SessionMessage = {
            id: `msg-${Date.now()}`,
            sessionId: targetSessionId,
            query: effectiveQuery,
            answer: accAnswer,
            activityEvents: accActivityEvents.length > 0 ? accActivityEvents : undefined,
            taskCategory: accTaskCategory,
            generatedMedia: accMedia.length > 0 ? accMedia : undefined,
            webImages: accWebImages.length > 0 ? accWebImages : undefined,
            richBlocks: accRichBlocks.length > 0 ? accRichBlocks : undefined,
            searchPlan: accSearchPlan,
            workspaceActions: accWorkspaceActions.length > 0 ? accWorkspaceActions : undefined,
            workspaceSummary: accWorkspaceSummary,
            attachments: effectiveAttachments.length > 0 ? effectiveAttachments : undefined,
            mode: effectiveMode,
            model,
            capability,
            modelUsed: accModelMeta?.modelUsed,
            providerUsed: accModelMeta?.providerUsed,
            connector: effectiveConnector || 'web',
            feedback: 'none',
            sources: accSources,
            relatedQuestions: [],
            createdAt: new Date().toISOString(),
          };
          const abortedSnapshot = sessionsRef.current.map((s) =>
            s.id === targetSessionId ? { ...s, messages: [...s.messages, stoppedMsg] } : s
          );
          sessionsRef.current = abortedSnapshot;
          setSessions(abortedSnapshot);
          if (!incognito) {
            syncWorkspaceNow(abortedSnapshot).catch(() => {});
          }
        }
        setStreamingQuery(null);
      } else {
        const errMsg = err instanceof Error ? err.message : 'Unable to complete search.';
        setStreamingError(errMsg);
        if (errMsg.toLowerCase().includes('server sedang down')) {
          pushToast('Semua Model Sedang Sibuk', errMsg, 'error');
        }
      }
    } finally {
      setIsStreaming(false);
      setStreamingAnswer('');
      setStreamingActivityEvents([]);
      setStreamingTaskCategory(null);
      setStreamingMedia([]);
      setStreamingAttachments([]);
      setStreamingSteps([]);
      setStreamingSources([]);
      setStreamingSearchPlan(null);
      setStreamingWorkspaceActions([]);
      setStreamingWebImages([]);
      setStreamingRichBlocks([]);
      setStreamingModelMeta(null);
      abortControllerRef.current = null;
    }
  };

  const activeSession = sessions.find((s) => s.id === activeSessionId) || null;

  const handleUpdateWorkspace = useCallback(
    (updated: WorkspaceProject) => {
      if (!activeSessionId) return;
      const nextSessions = sessionsRef.current.map((s) =>
        s.id === activeSessionId
          ? { ...s, workspace: updated, updatedAt: new Date().toISOString() }
          : s
      );
      sessionsRef.current = nextSessions;
      setSessions(nextSessions);
      if (!incognito) {
        syncWorkspaceNow(nextSessions).catch(() => {});
      }
    },
    [activeSessionId, incognito, syncWorkspaceNow]
  );

  const handleOpenWorkspaceStarter = useCallback(() => {
    if (!activeSession) return;
    if (!activeSession.workspace) {
      const starter = createStarterWorkspaceProject(activeSession.title || 'LYNIX Workspace');
      handleUpdateWorkspace(starter);
    }
    setWorkspacePaneOpen(true);
  }, [activeSession, handleUpdateWorkspace]);

  const handleOpenCodeInWorkspace = useCallback(
    (block: RichCodeBlock) => {
      if (!activeSession) return;
      const base =
        activeSession.workspace ||
        createStarterWorkspaceProject(
          block.title || activeSession.title || 'Workspace Code',
          block.language === 'html' ? block.code : undefined
        );
      const extMap: Record<string, string> = {
        html: 'html',
        css: 'css',
        javascript: 'js',
        typescript: 'ts',
        json: 'json',
        markdown: 'md',
      };
      const ext = extMap[block.language.toLowerCase()] || 'txt';
      const targetPath =
        block.filename ||
        (block.language.toLowerCase() === 'html'
          ? 'index.html'
          : `snippet-${Date.now().toString(36).slice(-4)}.${ext}`);
      const lang: WorkspaceProject['files'][number]['language'] =
        block.language === 'html' ||
        block.language === 'css' ||
        block.language === 'javascript' ||
        block.language === 'typescript' ||
        block.language === 'json' ||
        block.language === 'markdown'
          ? block.language
          : 'text';
      const existsIdx = base.files.findIndex((f) => f.path === targetPath);
      const nextFiles =
        existsIdx >= 0
          ? base.files.map((f, idx) =>
              idx === existsIdx ? { ...f, language: lang, content: block.code } : f
            )
          : [{ path: targetPath, language: lang, content: block.code }, ...base.files];

      handleUpdateWorkspace({
        ...base,
        files: nextFiles,
        editedFilesCount: (base.editedFilesCount || 0) + 1,
        versions: [
          {
            id: `ver-${Date.now()}`,
            label: `Import ${targetPath}`,
            timestamp: new Date().toISOString(),
            files: nextFiles,
          },
          ...(base.versions || []),
        ].slice(0, 15),
      });
      setWorkspacePaneOpen(true);
    },
    [activeSession, handleUpdateWorkspace]
  );

  const handleCreateWorkspaceTab = useCallback(() => {
    if (!activeSession) return;
    const starter = createStarterWorkspaceProject(`${activeSession.title || 'LYNIX'} · Varian`);
    handleUpdateWorkspace(starter);
    setWorkspacePaneOpen(true);
    pushToast('Tab workspace baru dibuat', 'Proyek starter baru siap dikustomisasi.', 'info');
  }, [activeSession, handleUpdateWorkspace, pushToast]);

  const handleDuplicateWorkspaceToNewTask = useCallback(
    (proj: WorkspaceProject) => {
      const nowIso = new Date().toISOString();
      const newId = `sess-ws-${Date.now()}`;
      const cloned: WorkspaceProject = {
        ...proj,
        id: `ws-${Date.now()}`,
        name: `${proj.name} (Salinan)`,
        published: false,
      };
      const newThread: SessionThread = {
        id: newId,
        title: cloned.name,
        mode: 'computer',
        model,
        capability,
        isPinned: false,
        incognito,
        workspace: cloned,
        messages: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const next = [newThread, ...sessionsRef.current];
      sessionsRef.current = next;
      setSessions(next);
      setActiveSessionId(newId);
      setActiveView('thread');
      setWorkspacePaneOpen(true);
      if (!incognito) syncWorkspaceNow(next).catch(() => {});
      pushToast('Tugas baru dibuat', `"${cloned.name}" siap dilanjutkan.`, 'success');
    },
    [model, capability, incognito, syncWorkspaceNow, pushToast]
  );

  const handleEditElementWithAi = useCallback(
    async (
      proj: WorkspaceProject,
      selectedEl: ElementInspectorSelection | null,
      instruction: string
    ): Promise<{ project: WorkspaceProject; summary: string }> => {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/workspace/edit-element', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          project: proj,
          selectedElement: selectedEl,
          instruction,
          model,
        }),
      });
      const data = (await res.json()) as {
        project?: WorkspaceProject;
        summary?: string;
        error?: string;
      };
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Gagal menerapkan perubahan AI pada workspace.');
      }
      handleUpdateWorkspace(data.project);
      return {
        project: data.project,
        summary: data.summary || 'Perubahan visual diterapkan.',
      };
    },
    [getAuthHeaders, model, handleUpdateWorkspace]
  );

  const handleRetryMedia = useCallback(
    async (item: GeneratedMediaItem) => {
      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
        const res = await fetch('/api/media/retry-image', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            prompt: item.prompt,
            model: 'scrape-flux',
          }),
        });
        const data = (await res.json()) as {
          dataUrl?: string;
          model?: string;
          provider?: string;
          error?: string;
        };
        if (!res.ok || !data.dataUrl) {
          throw new Error(data.error || 'Gagal membuat ulang gambar AI.');
        }

        const applyUpdate = (m: GeneratedMediaItem): GeneratedMediaItem =>
          m.id === item.id
            ? {
                ...m,
                status: 'ready',
                dataUrl: data.dataUrl,
                model: data.model || m.model,
                provider: data.provider || m.provider,
                errorMessage: undefined,
              }
            : m;

        setStreamingMedia((prev) => prev.map(applyUpdate));
        const nextSessions = sessionsRef.current.map((s) => ({
          ...s,
          messages: s.messages.map((msg) =>
            msg.generatedMedia
              ? { ...msg, generatedMedia: msg.generatedMedia.map(applyUpdate) }
              : msg
          ),
        }));
        sessionsRef.current = nextSessions;
        setSessions(nextSessions);
        if (!incognito) syncWorkspaceNow(nextSessions).catch(() => {});
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal membuat ulang gambar AI.';
        pushToast('Retry gambar gagal', msg, 'error');
      }
    },
    [getAuthHeaders, incognito, syncWorkspaceNow, pushToast]
  );

  const handleFeedback = async (messageId: string, feedback: 'up' | 'down') => {
    if (!activeSession) return;
    const nextFeedback =
      activeSession.messages.find((m) => m.id === messageId)?.feedback === feedback
        ? 'none'
        : feedback;

    setSessions((prev) =>
      prev.map((s) =>
        s.id !== activeSession.id
          ? s
          : {
              ...s,
              messages: s.messages.map((m) =>
                m.id === messageId ? { ...m, feedback: nextFeedback } : m
              ),
            }
      )
    );

    if (auth.currentUser && user?.provider === 'google' && !activeSession.incognito) {
      updateMessageFeedbackInFirestore(user.uid, activeSession.id, messageId, nextFeedback).catch(
        () => {}
      );
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setActiveView('home');
    }
    if (auth.currentUser && user?.provider === 'google') {
      deleteSessionInFirestore(user.uid, sessionId).catch(() => {});
    }
  };

  const handleTogglePinSession = async (sessionId: string) => {
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;
    const nextPinned = !target.isPinned;
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, isPinned: nextPinned } : s))
    );
    if (auth.currentUser && user?.provider === 'google' && !target.incognito) {
      toggleSessionPinInFirestore(user.uid, sessionId, nextPinned).catch(() => {});
    }
  };

  const handleCreateProject = async (name: string, description: string, systemPrompt: string) => {
    const item: ProjectItem = {
      id: `proj-${Date.now()}`,
      name,
      description,
      systemPrompt,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setProjects((prev) => [item, ...prev]);
    setActiveProjectId(item.id);
    if (auth.currentUser && user?.provider === 'google') {
      await saveProjectToFirestore(user.uid, item);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (activeProjectId === projectId) {
      setActiveProjectId(null);
    }
    if (auth.currentUser && user?.provider === 'google') {
      deleteProjectInFirestore(user.uid, projectId).catch(() => {});
    }
  };

  const handleCreateTeammate = async (
    name: string,
    role: string,
    instructions: string,
    avatarType?: string
  ) => {
    const item: TeammateItem = {
      id: `tm-${Date.now()}`,
      name,
      role,
      instructions,
      avatarType: avatarType || 'droid',
      active: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const nextTeammates = [item, ...teammates];
    setTeammates(nextTeammates);
    if (auth.currentUser && user?.provider === 'google') {
      await saveTeammateToFirestore(user.uid, item).catch(() => {});
    }
    syncWorkspaceNow(sessionsRef.current, projects, nextTeammates, automations).catch(() => {});
  };

  const handleUpdateTeammate = async (updated: TeammateItem) => {
    const nextTeammates = teammates.map((t) => (t.id === updated.id ? updated : t));
    setTeammates(nextTeammates);
    if (auth.currentUser && user?.provider === 'google') {
      await saveTeammateToFirestore(user.uid, updated).catch(() => {});
    }
    syncWorkspaceNow(sessionsRef.current, projects, nextTeammates, automations).catch(() => {});
  };

  const handleDeleteTeammate = async (id: string) => {
    const nextTeammates = teammates.filter((t) => t.id !== id);
    setTeammates(nextTeammates);
    syncWorkspaceNow(sessionsRef.current, projects, nextTeammates, automations).catch(() => {});
    pushToast('Teammate dihapus', 'Profil teammate telah dihapus dari ruang kerja.', 'info');
  };

  const handleToggleTeammate = (id: string) => {
    const nextTeammates = teammates.map((t) => {
      if (t.id !== id) return t;
      const updated = { ...t, active: !t.active, updatedAt: new Date().toISOString() };
      if (auth.currentUser && user?.provider === 'google') {
        saveTeammateToFirestore(user.uid, updated).catch(() => {});
      }
      return updated;
    });
    setTeammates(nextTeammates);
    syncWorkspaceNow(sessionsRef.current, projects, nextTeammates, automations).catch(() => {});
  };

  const handleRunTeammateTask = async (
    teammate: TeammateItem,
    taskPrompt: string,
    options?: { openInThread?: boolean }
  ): Promise<TeammateRunRecord | null> => {
    if (!requireAuthForFeature('Teammates')) return null;
    pushToast('Running Teammate', `${teammate.name} (${teammate.role}) sedang bekerja…`, 'info');
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/teammates/run', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: teammate.name,
          role: teammate.role,
          instructions: teammate.instructions,
          taskPrompt,
          model,
        }),
      });
      const data = (await res.json()) as {
        output?: string;
        answer?: string;
        sources?: SessionMessage['sources'];
        modelUsed?: string;
        providerUsed?: string;
        durationMs?: number;
        error?: string;
      };
      const resolvedAnswer = data.output || data.answer || '';
      if (!res.ok || !resolvedAnswer) {
        throw new Error(data.error || 'Teammate execution failed.');
      }

      const nowIso = new Date().toISOString();
      const record: TeammateRunRecord = {
        id: `run-${Date.now()}`,
        prompt: taskPrompt,
        output: resolvedAnswer,
        sources: data.sources || [],
        modelUsed: data.modelUsed,
        durationMs: data.durationMs,
        createdAt: nowIso,
      };

      const nextTeammates = teammates.map((t) =>
        t.id === teammate.id
          ? {
              ...t,
              lastMessage: resolvedAnswer.replace(/\s+/g, ' ').slice(0, 120),
              lastRunAt: nowIso,
              updatedAt: nowIso,
              runHistory: [record, ...(t.runHistory || [])].slice(0, 20),
            }
          : t
      );
      setTeammates(nextTeammates);
      const updatedTm = nextTeammates.find((t) => t.id === teammate.id);
      if (updatedTm && auth.currentUser && user?.provider === 'google') {
        saveTeammateToFirestore(user.uid, updatedTm).catch(() => {});
      }

      let nextSessions = sessionsRef.current;
      if (options?.openInThread !== false) {
        const sessionId = `sess-tm-${Date.now()}`;
        const msg: SessionMessage = {
          id: `msg-${Date.now()}`,
          sessionId,
          query: `[Teammate · ${teammate.name}] ${taskPrompt}`,
          answer: resolvedAnswer,
          mode: 'computer',
          model,
          capability: 'auto',
          modelUsed: data.modelUsed,
          providerUsed: data.providerUsed,
          connector: 'web',
          durationMs: data.durationMs,
          feedback: 'none',
          sources: data.sources || [],
          relatedQuestions: [],
          createdAt: nowIso,
        };
        const newThread: SessionThread = {
          id: sessionId,
          title: `${teammate.name} · ${teammate.role}`.slice(0, 54),
          mode: 'computer',
          model,
          capability: 'auto',
          isPinned: false,
          incognito: false,
          messages: [msg],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        nextSessions = [newThread, ...sessionsRef.current];
        sessionsRef.current = nextSessions;
        setSessions(nextSessions);
        setActiveSessionId(sessionId);
        setActiveView('thread');
        if (auth.currentUser && user?.provider === 'google') {
          saveSessionAndMessageToFirestore(user.uid, newThread, msg).catch(() => {});
        }
      }

      syncWorkspaceNow(nextSessions, projects, nextTeammates, automations).catch(() => {});
      playCompletionChime();
      pushNotification(
        `Teammate ${teammate.name} selesai`,
        'Hasil brief teammate siap dibaca.',
        options?.openInThread !== false ? 'thread' : 'teammates'
      );
      return record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan Teammate.';
      pushToast('Teammate error', msg, 'error');
      throw err;
    }
  };

  const handleRunTeammate = async (teammate: TeammateItem) => {
    const taskPrompt = `Execute specialist briefing and actionable deliverables as ${teammate.name} (${teammate.role}).`;
    await handleRunTeammateTask(teammate, taskPrompt, { openInThread: true }).catch(() => {});
  };

  const handleCreateAutomation = async (
    title: string,
    prompt: string,
    cadence: 'hourly' | 'daily' | 'weekly'
  ) => {
    const item: AutomationItem = {
      id: `auto-${Date.now()}`,
      title,
      prompt,
      cadence,
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setAutomations((prev) => [item, ...prev]);
    if (auth.currentUser && user?.provider === 'google') {
      await saveAutomationToFirestore(user.uid, item);
    }
  };

  const handleToggleAutomation = (id: string) => {
    setAutomations((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const updated = { ...a, enabled: !a.enabled, updatedAt: new Date().toISOString() };
        if (auth.currentUser && user?.provider === 'google') {
          saveAutomationToFirestore(user.uid, updated).catch(() => {});
        }
        return updated;
      })
    );
  };

  const handleRunAutomation = async (id: string) => {
    const target = automations.find((a) => a.id === id);
    if (!target) return;
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/automations/run', {
      method: 'POST',
      headers,
      body: JSON.stringify({ prompt: target.prompt }),
    });
    const data = (await res.json()) as { output?: string; error?: string };
    if (!res.ok) throw new Error(data.error || 'Automation failed');

    setAutomations((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const updated = {
          ...a,
          lastOutput: data.output || '',
          updatedAt: new Date().toISOString(),
        };
        if (auth.currentUser && user?.provider === 'google') {
          saveAutomationToFirestore(user.uid, updated).catch(() => {});
        }
        return updated;
      })
    );
    pushNotification(`Automation finished: ${target.title}`, 'Briefing output is ready to inspect.', 'automations');
  };

  const saveArtifactToVault = async (input: {
    id?: string;
    title: string;
    kind: 'diagram' | 'document' | 'code';
    content: string;
    sizeBytes?: number;
    sessionId?: string;
  }): Promise<boolean> => {
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/artifacts', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      const data = (await res.json()) as {
        artifact?: ArtifactItem;
        storage?: StorageQuotaStatus;
        error?: string;
        message?: string;
      };
      if (data.storage) {
        setStorageStatus(data.storage);
      }

      if (res.status === 413 || data.error === 'QUOTA_EXCEEDED') {
        const msg =
          data.message ||
          'Penyimpanan Cloud 512 MB penuh. Hapus artifact lama terlebih dahulu atau upgrade plan untuk kapasitas lebih besar.';
        setQuotaAlert(msg);
        pushNotification('Storage Quota Exceeded (512 MB)', msg, 'artifacts');
        setActiveView('artifacts');
        return false;
      }

      if (!res.ok || !data.artifact) {
        throw new Error(data.error || 'Failed to save artifact.');
      }

      const savedArtifact = data.artifact;
      setQuotaAlert(null);
      setArtifacts((prev) => [savedArtifact, ...prev.filter((a) => a.id !== savedArtifact.id)]);

      if (auth.currentUser && user?.provider === 'google' && savedArtifact.content.length < 75000) {
        saveArtifactToFirestore(user.uid, savedArtifact).catch(() => {});
      }

      pushNotification('Artifact saved', `Saved "${savedArtifact.title}" to your Cloud vault.`, 'artifacts');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed saving artifact to Cloud vault.';
      pushNotification('Artifact error', msg, 'artifacts');
      return false;
    }
  };

  const handleSaveDiagramArtifact = async (title: string, svg: string, sessionId: string) => {
    await saveArtifactToVault({
      title,
      kind: 'diagram',
      content: svg,
      sessionId,
    });
  };

  const handleSaveTextArtifact = async (title: string, content: string, sessionId: string) => {
    await saveArtifactToVault({
      title,
      kind: 'document',
      content,
      sessionId,
    });
  };

  const handleDeleteArtifact = async (id: string) => {
    setArtifacts((prev) => prev.filter((a) => a.id !== id));
    if (auth.currentUser && user?.provider === 'google') {
      deleteArtifactInFirestore(user.uid, id).catch(() => {});
    }
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/artifacts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as { storage?: StorageQuotaStatus };
        if (data.storage) {
          setStorageStatus(data.storage);
          if (data.storage.usedBytes < data.storage.quotaBytes) {
            setQuotaAlert(null);
          }
        }
      }
    } catch {
      // non-blocking cleanup
    }
  };

  const handleCreateShareLink = async (msg: SessionMessage): Promise<string | null> => {
    if (!user) return null;
    if (auth.currentUser && user.provider === 'google') {
      const shareId = `s_${Date.now().toString(36)}`;
      await createSharedSnapshotInFirestore(user.uid, shareId, msg);
      return `${window.location.origin}/?share=${shareId}`;
    }
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/share', {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: msg }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { shareId?: string };
    return data.shareId ? `${window.location.origin}/?share=${data.shareId}` : null;
  };

  const togglePlugin = async (id: string) => {
    const current = plugins.find((p) => p.id === id);
    const nextEnabled = !(current?.enabled ?? false);
    setPlugins((prev) =>
      prev.map((p) => (p.id === id ? { ...p, enabled: nextEnabled } : p))
    );
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/config`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      if (res.ok) {
        const data = (await res.json()) as { plugin?: PluginConnectionState };
        if (data.plugin) {
          setPluginStates((prev) => ({
            ...prev,
            [id]: { ...prev[id], ...data.plugin! },
          }));
        }
      }
    } catch {
      // keep optimistic toggle
    }
  };

  const handleTestPlugin = async (id: string) => {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as { state?: PluginConnectionState; error?: string };
    if (data.state) {
      const liveState = data.state;
      setPluginStates((prev) => ({ ...prev, [id]: liveState }));
      setPlugins((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                connected: liveState.connected,
                latencyMs: liveState.latencyMs,
                endpointLabel: liveState.endpointLabel,
              }
            : p
        )
      );
      pushNotification(
        `${liveState.name}: ${liveState.connected ? 'Live' : 'Error'}`,
        liveState.statusText,
        'plugins'
      );
    }
  };

  const handleSavePluginConfig = async (
    id: string,
    cfg: { customEndpoint?: string; apiToken?: string }
  ) => {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/plugins/${encodeURIComponent(id)}/config`, {
      method: 'POST',
      headers,
      body: JSON.stringify(cfg),
    });
    const data = (await res.json()) as { plugin?: PluginConnectionState; error?: string };
    if (!res.ok) {
      throw new Error(data.error || 'Failed to save connector settings.');
    }
    if (data.plugin) {
      const updated = data.plugin;
      setPluginStates((prev) => ({
        ...prev,
        [id]: { ...prev[id], ...updated },
      }));
      setPlugins((prev) =>
        prev.map((p) => (p.id === id ? { ...p, endpointLabel: updated.endpointLabel } : p))
      );
    }
    await handleTestPlugin(id);
  };

  const handleSaveCustomMcp = async (payload: {
    name: string;
    endpointUrl: string;
    transport: 'http' | 'sse';
    apiToken?: string;
  }) => {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch('/api/mcp/servers', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { server?: CustomMcpServerItem; error?: string };
    if (!res.ok || !data.server) {
      throw new Error(data.error || 'Failed saving MCP server.');
    }
    const saved = data.server;
    setCustomMcpServers((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
    pushNotification(
      `MCP: ${saved.name}`,
      saved.statusText || (saved.connected ? 'Handshake succeeded' : 'Saved configuration'),
      'plugins'
    );
  };

  const handleToggleCustomMcp = async (id: string, enabled: boolean) => {
    setCustomMcpServers((prev) => prev.map((s) => (s.id === id ? { ...s, enabled } : s)));
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/mcp/servers', {
        method: 'POST',
        headers,
        body: JSON.stringify({ id, enabled }),
      });
      if (res.ok) {
        const data = (await res.json()) as { server?: CustomMcpServerItem };
        if (data.server) {
          setCustomMcpServers((prev) =>
            prev.map((s) => (s.id === id ? data.server! : s))
          );
        }
      }
    } catch {
      // keep optimistic toggle
    }
  };

  const handleTestCustomMcp = async (id: string) => {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(`/api/mcp/servers/${encodeURIComponent(id)}/test`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as { server?: CustomMcpServerItem; error?: string };
    if (data.server) {
      const tested = data.server;
      setCustomMcpServers((prev) => prev.map((s) => (s.id === id ? tested : s)));
      pushNotification(
        `MCP ${tested.name}: ${tested.connected ? 'Connected' : 'Error'}`,
        tested.statusText || '',
        'plugins'
      );
    }
  };

  const handleDeleteCustomMcp = async (id: string) => {
    setCustomMcpServers((prev) => prev.filter((s) => s.id !== id));
    try {
      const headers = await getAuthHeaders();
      await fetch(`/api/mcp/servers/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers,
      });
    } catch {
      // non-blocking cleanup
    }
  };

  const navigateWithAuthGuard = useCallback(
    (view: NavView, pluginTab?: 'plugins' | 'skills') => {
      if (view === 'automations' || view === 'artifacts' || view === 'plugins') {
        const label =
          view === 'automations'
            ? 'Automations'
            : view === 'artifacts'
            ? 'Artifacts Vault'
            : 'MCP Plugins';
        if (!requireAuthForFeature(label)) return;
      }
      if (view === 'plugins' && pluginTab) {
        setPluginsInitialTab(pluginTab);
      } else if (view === 'plugins') {
        setPluginsInitialTab('plugins');
      }
      setActiveView(view);
    },
    [requireAuthForFeature]
  );

  const isHubView = ['discover', 'finance', 'health', 'academic', 'patents'].includes(activeView);
  const heroState = getHomeHeroState(mode, incognito);
  const resolvedDark =
    userSettings.theme === 'dark' || (userSettings.theme === 'system' && systemPrefersDark);

  const composerBridge: ComposerBridgeProps = {
    mode,
    onModeChange: setMode,
    model,
    onModelChange: setModel,
    capability,
    onCapabilityChange: setCapability,
    effort,
    onEffortChange: setEffort,
    incognito,
    connector,
    onConnectorChange: setConnector,
    attachments,
    onAttachmentsChange: setAttachments,
    projects,
    activeProjectId,
    onSelectProject: setActiveProjectId,
    onOpenCreateProject: () => {
      if (requireAuthForFeature('Projects')) setCreateProjectOpen(true);
    },
    plugins,
    onTogglePlugin: (id) => {
      if (requireAuthForFeature('Plugins & Connectors')) togglePlugin(id);
    },
    onOpenPlans: () => setPlansModalOpen(true),
    onOpenVoiceMode: () => {
      if (requireAuthForFeature('Voice Mode')) setVoiceModalOpen(true);
    },
    isAuthenticated: Boolean(user),
    onRequireAuth: requireAuthForFeature,
    isStreaming,
    onSubmitQuery: (queryText, overrides) => runSearch(queryText, null, overrides),
  };

  const renderTopRightControls = (allowUsage = false) => (
    <div className="flex items-center gap-1.5 relative" ref={appsMenuRef}>
      <AnimatePresence>
        {allowUsage && activeView === 'home' && mode === 'computer' && !incognito && (
          <motion.div
            initial={{ opacity: 0, x: 6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 6 }}
            transition={{ duration: 0.16 }}
            className="relative"
          >
            <button
              type="button"
              onClick={() => {
                setUsageMenuOpen((v) => !v);
                setAppsMenuOpen(false);
              }}
              className="px-2.5 py-1 rounded-lg text-[13px] font-medium text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] transition-colors cursor-pointer"
            >
              Usage
            </button>

            <AnimatePresence>
              {usageMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl p-4 text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[13.5px] font-semibold text-[var(--pplx-ink)]">
                      Computer runs on credits
                    </div>
                    <button
                      type="button"
                      onClick={() => setUsageMenuOpen(false)}
                      aria-label="Close usage info"
                      className="p-0.5 text-[var(--pplx-ink-muted)] hover:text-[var(--pplx-ink)] cursor-pointer"
                    >
                      <PplxIconX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1 leading-relaxed">
                    Computer uses reasoning effort and live grounding to execute deliverables.{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setUsageMenuOpen(false);
                        setPlansModalOpen(true);
                      }}
                      className="text-[var(--pplx-accent)] hover:underline cursor-pointer"
                    >
                      Learn more
                    </button>{' '}
                    about plan limits.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => {
          setIncognito((v) => !v);
          setUsageMenuOpen(false);
          setNotificationsOpen(false);
        }}
        aria-label="Toggle Incognito"
        aria-pressed={incognito}
        title="Incognito mode (⌘⇧I)"
        className={`w-8 h-8 rounded-full flex items-center justify-center transition-[background-color,color,transform] duration-200 cursor-pointer ${
          incognito
            ? 'bg-[#2a2725] text-[#d97757] ring-1 ring-[#d97757]/50 shadow-xs scale-100'
            : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
        }`}
      >
        <IncognitoIcon className="w-4 h-4" />
      </button>

      <div className="relative">
        <NotificationBell
          count={notifications.filter((n) => !n.read).length}
          size={32}
          color="orange"
          onClick={() => {
            setNotificationsOpen((v) => !v);
            setAppsMenuOpen(false);
            setUsageMenuOpen(false);
          }}
          aria-expanded={notificationsOpen}
          className="cursor-pointer bg-transparent hover:bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)]"
        />

        <AnimatePresence>
          {notificationsOpen && (
            <motion.div
              role="dialog"
              aria-label="Workspace notifications"
              initial={{ opacity: 0, y: 6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.97 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="absolute right-0 top-10 z-50 w-[300px] sm:w-[320px] rounded-2xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--pplx-border)]">
                <span className="text-[13px] font-semibold text-[var(--pplx-ink)]">Notifications</span>
                {notifications.some((n) => !n.read) && (
                  <button
                    type="button"
                    onClick={() =>
                      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                    }
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--pplx-accent)] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>Mark all read</span>
                  </button>
                )}
              </div>
              <div className="max-h-[280px] overflow-y-auto divide-y divide-[var(--pplx-border)]">
                {notifications.length === 0 ? (
                  <p className="px-3.5 py-5 text-center text-[12.5px] text-[var(--pplx-ink-muted)]">
                    All caught up.
                  </p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifications((prev) =>
                          prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
                        );
                        if (n.targetView) setActiveView(n.targetView);
                        setNotificationsOpen(false);
                      }}
                      className={`w-full text-left px-3.5 py-2.5 hover:bg-[var(--pplx-surface-soft)] transition-colors cursor-pointer ${
                        !n.read ? 'bg-[var(--pplx-accent-soft)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-medium text-[var(--pplx-ink)] truncate">
                          {n.title}
                        </span>
                        <span className="text-[10.5px] text-[var(--pplx-ink-muted)] shrink-0">
                          {n.time}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-[var(--pplx-ink-secondary)] mt-0.5 line-clamp-2 leading-snug">
                        {n.detail}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        type="button"
        onClick={() => {
          setAppsMenuOpen((v) => !v);
          setUsageMenuOpen(false);
          setNotificationsOpen(false);
        }}
        aria-label="Apps and more"
        aria-expanded={appsMenuOpen}
        className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          appsMenuOpen
            ? 'bg-[var(--pplx-surface-soft)] text-[var(--pplx-ink)]'
            : 'text-[var(--pplx-ink-secondary)] hover:text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)]'
        }`}
      >
        <LayoutGrid className="w-4 h-4" />
      </button>

      <AnimatePresence>
        {appsMenuOpen && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute right-0 top-10 z-50 w-48 rounded-xl border border-[var(--pplx-border)] bg-[var(--pplx-surface)] shadow-xl py-1.5"
          >
            {(
              [
                { view: 'discover', label: 'Discover', icon: <PplxIconCompass className="w-4 h-4" /> },
                { view: 'finance', label: 'Finance', icon: <PplxIconTrendingUp className="w-4 h-4" /> },
                { view: 'health', label: 'Health', icon: <PplxIconHeart className="w-4 h-4" /> },
                { view: 'academic', label: 'Academic', icon: <PplxIconFlask className="w-4 h-4" /> },
                { view: 'patents', label: 'Patents', icon: <PplxIconGavel className="w-4 h-4" /> },
              ] as const
            ).map((item) => (
              <button
                key={item.view}
                type="button"
                role="menuitem"
                onClick={() => {
                  setActiveView(item.view);
                  setAppsMenuOpen(false);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] text-left hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
              >
                <span className="text-[var(--pplx-ink-secondary)]">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
            <div className="my-1 border-t border-[var(--pplx-border)]" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAppsMenuOpen(false);
                setSecurityArchOpen(true);
              }}
              className="w-full flex items-center gap-2 px-3.5 py-2 text-[13px] text-left hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-[var(--pplx-accent)]" />
              <span>AI &amp; Security</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAppsMenuOpen(false);
                navigateWithAuthGuard('plugins', 'plugins');
              }}
              className="w-full flex items-center gap-2 px-3.5 py-2 text-[13px] text-left hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <Plug className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
              <span>MCP Plugins &amp; Tools</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setAppsMenuOpen(false);
                setShortcutsModalOpen(true);
              }}
              className="w-full flex items-center justify-between px-3.5 py-2 text-[13px] text-left hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                <span>Shortcuts</span>
              </span>
              <kbd className="font-pplx-mono text-[11px] text-[var(--pplx-ink-muted)]">?</kbd>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
    <div
      className={`h-dvh overflow-hidden flex bg-[var(--pplx-bg)] text-[var(--pplx-ink)] transition-colors duration-200 ${
        !incognito && resolvedDark
          ? 'dark [--pplx-bg:#141413] [--pplx-surface:#1E1D1B] [--pplx-surface-soft:#2B2A27] [--pplx-surface-hover:#363430] [--pplx-surface-card:#1B1A18] [--pplx-surface-card-hover:#262522] [--pplx-ink:#F4F2ED] [--pplx-ink-secondary:#B5B1A8] [--pplx-ink-muted:#8C887F] [--pplx-border:rgba(244,242,237,0.11)] [--pplx-border-strong:rgba(244,242,237,0.2)] [--pplx-accent:#D97757] [--pplx-accent-soft:rgba(217,119,87,0.18)] [--pplx-btn-dark:#C96442] [--pplx-btn-dark-hover:#D97757]'
          : ''
      }`}
    >
      {/* Left Sidebar */}
      <Sidebar
        activeView={activeView}
        onSelectView={(view) => navigateWithAuthGuard(view)}
        onNewThread={handleNewThread}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        width={sidebarWidth}
        onResizeWidth={setSidebarWidth}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setActiveView('thread');
        }}
        onTogglePinSession={handleTogglePinSession}
        onDeleteSession={handleDeleteSession}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={setActiveProjectId}
        onDeleteProject={handleDeleteProject}
        onOpenCreateProject={() => {
          if (requireAuthForFeature('Projects')) setCreateProjectOpen(true);
        }}
        teammates={teammates}
        onOpenCreateTeammate={() => {
          if (requireAuthForFeature('Teammates')) setCreateTeammateOpen(true);
        }}
        onToggleTeammate={handleToggleTeammate}
        onRunTeammate={handleRunTeammate}
        user={user}
        username={userSettings.username}
        incognito={incognito}
        guestRemainingChats={Math.max(0, GUEST_CHAT_LIMIT - guestChatCount)}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenPlans={() => setPlansModalOpen(true)}
        onOpenSettings={(tab) => {
          setSettingsInitialTab(tab || 'account');
          setSettingsModalOpen(true);
        }}
        onOpenSecurityArch={() => setSecurityArchOpen(true)}
        onSignOut={handleSignOut}
        onOpenSearchSessions={() => setCommandModalOpen(true)}
      />

      {/* Right Main Canvas */}
      <main className="flex-1 flex flex-col min-w-0 h-full min-h-0 overflow-hidden relative bg-[var(--pplx-bg)]">
        {/* Claude-style light top bar when Incognito ("Chat samaran") is active */}
        {incognito ? (
          <header className="h-12 shrink-0 px-4 flex items-center justify-between bg-[#FAF9F5] text-[#1F1E1C] relative z-20">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open navigation"
                className="md:hidden p-1.5 rounded-lg text-[#1F1E1C] hover:bg-black/5 cursor-pointer"
              >
                <KimiSidebarRailIcon className="w-5 h-5" />
              </button>
              <span className="inline-flex items-center gap-2 text-[14px] font-medium text-[#1F1E1C]">
                <IncognitoIcon className="w-4 h-4 text-[#1F1E1C]" />
                <span>Chat samaran</span>
              </span>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={() => setIncognito(false)}
              aria-label="Keluar mode samaran"
              title="Keluar mode samaran (⌘⇧I)"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-[#1F1E1C] hover:bg-black/5 transition-colors cursor-pointer"
            >
              <PplxIconX className="w-4 h-4" />
            </motion.button>
          </header>
        ) : (
          activeView !== 'thread' &&
          activeView !== 'discover' &&
          activeView !== 'finance' && (
            <header className="h-12 shrink-0 px-4 flex items-center justify-between relative z-20">
              <div className="flex items-center gap-3 md:hidden">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Open navigation"
                  className="p-1.5 rounded-lg text-[var(--pplx-ink)] hover:bg-[var(--pplx-surface-soft)] cursor-pointer"
                >
                  <KimiSidebarRailIcon className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNewThread}
                  aria-label="perfelyniX's"
                  className="cursor-pointer"
                >
                  <PerfelynixLogoWord />
                </button>
              </div>

              <div className="hidden md:block" />

              {renderTopRightControls(true)}
            </header>
          )
        )}

        {/* Active View Stage (wrapped in Claude rounded dark stage when incognito === true) */}
        <div
          className={
            incognito
              ? 'dark flex-1 min-h-0 flex flex-col overflow-hidden rounded-2xl mx-2 sm:mx-3 mb-2 sm:mb-3 bg-[#141413] text-[#F4F2ED] border border-black/15 shadow-sm [--pplx-bg:#141413] [--pplx-surface:#2B2A27] [--pplx-surface-soft:#353430] [--pplx-surface-hover:#3E3D38] [--pplx-surface-card:#1E1D1B] [--pplx-surface-card-hover:#292824] [--pplx-ink:#F4F2ED] [--pplx-ink-secondary:#B5B1A8] [--pplx-ink-muted:#8C887F] [--pplx-border:rgba(244,242,237,0.11)] [--pplx-border-strong:rgba(244,242,237,0.22)] [--pplx-accent:#d97757] [--pplx-accent-soft:rgba(217,119,87,0.16)]'
              : 'flex-1 min-h-0 flex flex-col overflow-hidden'
          }
        >
        {activeView === 'home' && (
          <motion.div
            key="view-home"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex flex-col justify-between px-4 sm:px-8 pb-5"
          >
            <div className="flex-1 flex flex-col items-center justify-center max-w-[656px] w-full mx-auto md:-mt-8">
              {incognito ? (
                <motion.div
                  key="incognito-hero-row"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="flex items-center justify-center gap-3 mb-6"
                >
                  <PerfelynixLogoMark
                    className="w-9 h-9 shrink-0 text-[#F4F2ED]"
                    state={isStreaming ? 'working' : 'idle'}
                  />
                  <h1 className="font-pplx-serif text-[26px] sm:text-[32px] font-normal tracking-[-0.01em] text-[#F4F2ED] text-center">
                    {heroState.headline}
                  </h1>
                </motion.div>
              ) : (
                <>
                  {/* Optical CSS-Grid Cross-Morph for Hero Mark */}
                  <div className="grid place-items-center mb-3.5 h-11">
                    <AnimatePresence initial={false}>
                      <motion.div
                        key={heroState.iconKind}
                        initial={{ opacity: 0, scale: 0.92 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 1.04 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="col-start-1 row-start-1 text-[var(--pplx-ink)]"
                      >
                        {heroState.iconKind === 'computer' ? (
                          <PplxIconComputerMark className="w-9 h-9" />
                        ) : (
                          <PerfelynixLogoMark
                            className="w-11 h-11"
                            state={isStreaming ? 'working' : 'idle'}
                          />
                        )}
                      </motion.div>
                    </AnimatePresence>
                  </div>

                  {/* Optical CSS-Grid Cross-Morph for Hero Headline */}
                  <div className="grid place-items-center mb-6 min-h-[36px]">
                    <AnimatePresence initial={false}>
                      <motion.h1
                        key={heroState.headline}
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 1.01 }}
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                        className="col-start-1 row-start-1 text-[24px] sm:text-[26px] font-normal tracking-[-0.008em] text-[var(--pplx-ink)] text-center"
                      >
                        {heroState.headline}
                      </motion.h1>
                    </AnimatePresence>
                  </div>
                </>
              )}

              <SearchComposer
                autoFocus
                inputRef={homeInputRef}
                value={homeQuery}
                onChange={setHomeQuery}
                onSubmit={(opts) => runSearch(homeQuery, null, opts)}
                isStreaming={isStreaming}
                mode={mode}
                onModeChange={setMode}
                model={model}
                onModelChange={setModel}
                hermesSubModel={hermesSubModel}
                onHermesSubModelChange={handleSwitchHermesModel}
                capability={capability}
                onCapabilityChange={setCapability}
                effort={effort}
                onEffortChange={setEffort}
                incognito={incognito}
                connector={connector}
                onConnectorChange={setConnector}
                attachments={attachments}
                onAttachmentsChange={setAttachments}
                projects={projects}
                activeProjectId={activeProjectId}
                onSelectProject={setActiveProjectId}
                onOpenCreateProject={() => {
                  if (requireAuthForFeature('Projects')) setCreateProjectOpen(true);
                }}
                plugins={plugins}
                onTogglePlugin={(id) => {
                  if (requireAuthForFeature('Plugins & Connectors')) togglePlugin(id);
                }}
                onOpenPlans={() => setPlansModalOpen(true)}
                onOpenVoiceMode={() => {
                  if (requireAuthForFeature('Voice Mode')) setVoiceModalOpen(true);
                }}
                isAuthenticated={Boolean(user)}
                onRequireAuth={requireAuthForFeature}
              />

              {/* Feature Cards or Incognito Caption below composer */}
              <div className="w-full grid mt-4">
                <AnimatePresence initial={false}>
                  {heroState.incognitoCaption ? (
                    <motion.p
                      key="incognito-caption"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="col-start-1 row-start-1 text-[13px] text-[#9A968E] text-center max-w-[440px] mx-auto pt-2 leading-relaxed"
                    >
                      {heroState.incognitoCaption}
                    </motion.p>
                  ) : (
                    <motion.div
                      key="feature-cards"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="col-start-1 row-start-1 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMode('search');
                          homeInputRef.current?.focus();
                        }}
                        className="rounded-[12px] bg-[var(--pplx-surface-card)] hover:bg-[var(--pplx-surface-card-hover)] p-4 text-left transition-[background-color,transform] duration-150 hover:-translate-y-[1px] cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--pplx-ink)]">
                          <PplxIconSearch className="w-4 h-4 text-[var(--pplx-ink-secondary)]" />
                          <span>Search anything</span>
                        </div>
                        <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-snug">
                          Get fast and accurate answers from the most trusted sources.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMode('computer');
                          homeInputRef.current?.focus();
                        }}
                        className="rounded-[12px] bg-[var(--pplx-surface-card)] hover:bg-[var(--pplx-surface-card-hover)] p-4 text-left transition-[background-color,transform] duration-150 hover:-translate-y-[1px] cursor-pointer"
                      >
                        <div className="flex items-center gap-2 text-[14px] font-medium text-[var(--pplx-ink)] leading-snug">
                          <PplxIconComputer className="w-4 h-4 text-[var(--pplx-ink-secondary)] shrink-0" />
                          <span>Get work done with Computer</span>
                        </div>
                        <p className="text-[12.5px] text-[var(--pplx-ink-secondary)] mt-1.5 leading-snug">
                          Hand off your projects to get polished, reliable deliverables around the clock.
                        </p>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {!incognito && (
              <footer className="text-center text-[11.5px] text-[var(--pplx-ink-muted)] pt-4">
                <button
                  type="button"
                  onClick={() => setPlansModalOpen(true)}
                  className="underline underline-offset-2 hover:text-[var(--pplx-ink-secondary)] cursor-pointer"
                >
                  Terms of Service
                </button>
                <span className="mx-1.5">·</span>
                <button
                  type="button"
                  onClick={() => setIncognito((v) => !v)}
                  className="underline underline-offset-2 hover:text-[var(--pplx-ink-secondary)] cursor-pointer"
                >
                  Privacy Notice
                </button>
                <span className="mx-1.5">·</span>
                <button
                  type="button"
                  onClick={() => setSecurityArchOpen(true)}
                  className="underline underline-offset-2 hover:text-[var(--pplx-ink-secondary)] cursor-pointer"
                >
                  AI &amp; Security
                </button>
              </footer>
            )}
          </motion.div>
        )}

        {activeView === 'thread' && activeSession && (
          <ThreadView
            session={activeSession}
            streamingQuery={streamingQuery}
            streamingAnswer={streamingAnswer}
            streamingActivityEvents={streamingActivityEvents}
            streamingMedia={streamingMedia}
            streamingAttachments={streamingAttachments}
            streamingSteps={streamingSteps}
            streamingSources={streamingSources}
            streamingSearchPlan={streamingSearchPlan}
            streamingWorkspaceActions={streamingWorkspaceActions}
            streamingWebImages={streamingWebImages}
            streamingRichBlocks={streamingRichBlocks}
            streamingModelMeta={streamingModelMeta}
            streamingError={streamingError}
            isStreaming={isStreaming}
            answerFont={userSettings.answerFont}
            user={user}
            workspacePaneOpen={workspacePaneOpen}
            onToggleWorkspacePane={(nextOpen) =>
              setWorkspacePaneOpen((prev) => (typeof nextOpen === 'boolean' ? nextOpen : !prev))
            }
            onUpdateWorkspace={handleUpdateWorkspace}
            onCreateWorkspaceTab={handleCreateWorkspaceTab}
            onOpenCodeInWorkspace={handleOpenCodeInWorkspace}
            onOpenWorkspaceStarter={handleOpenWorkspaceStarter}
            onDuplicateWorkspaceToNewTask={handleDuplicateWorkspaceToNewTask}
            onAddWorkspaceToProject={(proj) => {
              if (!requireAuthForFeature('Artifacts Vault')) return;
              const htmlFile = proj.files.find((f) => f.path === 'index.html') || proj.files[0];
              if (htmlFile) {
                saveArtifactToVault({
                  title: `Workspace: ${proj.name}`,
                  kind: 'code',
                  content: htmlFile.content,
                  sessionId: activeSession.id,
                });
              }
            }}
            onEditElementWithAi={handleEditElementWithAi}
            onRetryMedia={handleRetryMedia}
            onNotify={(title, detail, variant) => pushToast(title, detail, variant)}
            onBackHome={handleNewThread}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            onOpenAuth={() => setAuthModalOpen(true)}
            onRequireAuth={requireAuthForFeature}
            onOpenShare={(msg) => setShareMessage(msg)}
            onFeedback={handleFeedback}
            onRewrite={(q) => runSearch(q, activeSession.id)}
            onFork={(q) => runSearch(q, null)}
            onSaveDiagramArtifact={(title, svg, sessionId) => {
              if (!requireAuthForFeature('Artifacts Vault')) return;
              handleSaveDiagramArtifact(title, svg, sessionId);
            }}
            onSaveTextArtifact={(title, content, sessionId) => {
              if (!requireAuthForFeature('Artifacts Vault')) return;
              handleSaveTextArtifact(title, content, sessionId);
            }}
            followUpValue={followUpQuery}
            onFollowUpChange={setFollowUpQuery}
            onSubmitFollowUp={(overrideQuery, opts) =>
              runSearch(overrideQuery || followUpQuery, activeSession.id, opts)
            }
            onStopStreaming={() => abortControllerRef.current?.abort()}
            mode={mode}
            onModeChange={setMode}
            model={model}
            onModelChange={setModel}
            hermesSubModel={hermesSubModel}
            onHermesSubModelChange={handleSwitchHermesModel}
            capability={capability}
            onCapabilityChange={setCapability}
            effort={effort}
            onEffortChange={setEffort}
            incognito={incognito}
            connector={connector}
            onConnectorChange={setConnector}
            attachments={attachments}
            onAttachmentsChange={setAttachments}
            projects={projects}
            activeProjectId={activeProjectId}
            onSelectProject={setActiveProjectId}
            plugins={plugins}
            onTogglePlugin={(id) => {
              if (requireAuthForFeature('Plugins & Connectors')) togglePlugin(id);
            }}
            onOpenPlans={() => setPlansModalOpen(true)}
            onOpenVoiceMode={() => {
              if (requireAuthForFeature('Voice Mode')) setVoiceModalOpen(true);
            }}
          />
        )}

        {activeView === 'teammates' && (
          <TeammatesDashboard
            teammates={teammates}
            projects={projects}
            onCreateTeammate={handleCreateTeammate}
            onUpdateTeammate={handleUpdateTeammate}
            onDeleteTeammate={handleDeleteTeammate}
            onToggleTeammate={handleToggleTeammate}
            onRunTeammateTask={handleRunTeammateTask}
            onOpenCreateModal={() => setCreateTeammateOpen(true)}
            onNotify={pushToast}
          />
        )}

        {activeView === 'automations' && (
          <AutomationsView
            automations={automations}
            onCreateAutomation={handleCreateAutomation}
            onToggleAutomation={handleToggleAutomation}
            onRunAutomation={handleRunAutomation}
            composerBridge={composerBridge}
          />
        )}

        {activeView === 'artifacts' && (
          <ArtifactsView
            artifacts={artifacts}
            storageStatus={storageStatus}
            quotaAlert={quotaAlert}
            onDismissQuotaAlert={() => setQuotaAlert(null)}
            onUploadArtifact={(input) => saveArtifactToVault(input)}
            onDeleteArtifact={handleDeleteArtifact}
            onOpenPlans={() => setPlansModalOpen(true)}
            onOpenHomeComputer={() => {
              setMode('computer');
              setActiveView('home');
              window.requestAnimationFrame(() => homeInputRef.current?.focus());
            }}
          />
        )}

        {activeView === 'plugins' && (
          <PluginsView
            plugins={plugins}
            pluginStates={pluginStates}
            customMcpServers={customMcpServers}
            initialTab={pluginsInitialTab}
            onTogglePlugin={togglePlugin}
            onTestPlugin={handleTestPlugin}
            onSavePluginConfig={handleSavePluginConfig}
            onSaveCustomMcp={handleSaveCustomMcp}
            onToggleCustomMcp={handleToggleCustomMcp}
            onTestCustomMcp={handleTestCustomMcp}
            onDeleteCustomMcp={handleDeleteCustomMcp}
            onOpenSecurityArchitecture={() => setSecurityArchOpen(true)}
            onUseConnector={(id) => {
              setConnector(id as ConnectorId);
              setActiveView('home');
              window.requestAnimationFrame(() => homeInputRef.current?.focus());
            }}
            onTriggerSkill={(prefix) => {
              setMode('computer');
              setHomeQuery(prefix);
              setActiveView('home');
              window.requestAnimationFrame(() => homeInputRef.current?.focus());
            }}
          />
        )}

        {isHubView && (
          <HubFeedView
            view={activeView as Extract<NavView, 'discover' | 'finance' | 'health' | 'academic' | 'patents'>}
            onSearchTopic={(q) => runSearch(q, null)}
            onNavigateView={(v) => navigateWithAuthGuard(v)}
            composerBridge={composerBridge}
            onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
            headerActionsSlot={renderTopRightControls(false)}
          />
        )}
        </div>
      </main>

      {/* Bottom-Right Floating Login Card on Home only (never covers active thread dock) */}
      <AnimatePresence>
        {!user && !floatingAuthDismissed && activeView === 'home' && (
          <FloatingAuthCard
            onDismiss={() => setFloatingAuthDismissed(true)}
            onGoogleSignIn={handleGoogleSignIn}
            onOpenEmailAuth={(prefillEmail) => {
              setAuthPrefillEmail(prefillEmail || '');
              setAuthModalOpen(true);
            }}
          />
        )}
      </AnimatePresence>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {/* Interactive Modals */}
      <AuthModal
        open={authModalOpen}
        initialEmail={authPrefillEmail}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthPrefillEmail('');
        }}
        onGoogleSignIn={handleGoogleSignIn}
        onEmailAuth={handleEmailAuth}
        onUserAuthenticated={handleUserAuthenticated}
      />

      <PlansModal
        open={plansModalOpen}
        onClose={() => setPlansModalOpen(false)}
        currentPlan={user?.plan || 'free'}
        onSelectPlan={handleSelectPlan}
      />

      <CommandSearchModal
        open={commandModalOpen}
        onClose={() => setCommandModalOpen(false)}
        sessions={sessions}
        onSelectSession={(id) => {
          setActiveSessionId(id);
          setActiveView('thread');
        }}
        onStartSearch={() => {
          setMode('search');
          handleNewThread();
        }}
        onStartComputer={() => {
          setMode('computer');
          handleNewThread();
        }}
        onOpenCreateProject={() => setCreateProjectOpen(true)}
      />

      <KeyboardShortcutsModal
        open={shortcutsModalOpen}
        onClose={() => setShortcutsModalOpen(false)}
      />

      <VoiceModeModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        onSubmitVoiceQuery={(q, opts) =>
          runSearch(q, activeView === 'thread' ? activeSessionId : null, {
            speakLang: opts?.autoSpeak ? opts.lang || 'en-US' : undefined,
          })
        }
      />

      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      <CreateTeammateModal
        open={createTeammateOpen}
        onClose={() => setCreateTeammateOpen(false)}
        onCreate={handleCreateTeammate}
      />

      <ShareModal
        open={Boolean(shareMessage)}
        onClose={() => setShareMessage(null)}
        message={shareMessage}
        user={user}
        onCreateShareLink={handleCreateShareLink}
      />

      <SecurityArchitectureModal
        open={securityArchOpen}
        onClose={() => setSecurityArchOpen(false)}
        cluster={hermesCluster}
        storage={storageStatus}
        hermesSubModel={hermesSubModel}
        onHermesModelChange={handleSwitchHermesModel}
        onClusterUpdated={setHermesCluster}
        onOpenMcpPluginsTab={() => navigateWithAuthGuard('plugins', 'plugins')}
      />

      <SettingsModal
        open={settingsModalOpen}
        initialTab={settingsInitialTab}
        onClose={() => setSettingsModalOpen(false)}
        user={user}
        settings={userSettings}
        storage={storageStatus}
        onSaveSettings={handleSaveUserSettings}
        onOpenPlans={() => setPlansModalOpen(true)}
        onOpenArtifacts={() => navigateWithAuthGuard('artifacts')}
        onOpenSecurityArch={() => setSecurityArchOpen(true)}
        onSignOut={handleSignOut}
        onDeleteAccount={handleDeleteAccount}
      />
    </div>
    </MotionConfig>
  );
}
