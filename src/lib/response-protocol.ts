import type {
  ChartVariant,
  DiagramVariant,
  ElementInspectorPatch,
  GalleryLayoutVariant,
  InteractiveFormulaKind,
  RichBlock,
  RichCardVariant,
  RichThreeDBlock,
  ThreeDScenePreset,
  ToolCallDirective,
  ToolCallName,
  WorkspaceActionItem,
  WorkspaceDbTable,
  WorkspaceFile,
  WorkspaceProject,
  WorkspaceTemplateKind,
} from '../types/perplexity';
import { buildSafeYoutubeEmbedUrl, extractDomain } from './perplexity-utils';

export const ALLOWED_RICH_BLOCK_TYPES = new Set([
  'text',
  'heading',
  'image',
  'image_gallery',
  'diagram',
  'chart',
  'table',
  'rich_card',
  'comparison',
  'map',
  'code',
  'document',
  'three_d_scene',
  'interactive_visualization',
  'citation',
  'timeline',
  'steps',
  'video',
  'audio',
  'link_preview',
  'website_collection',
  'faq',
  'callout',
  'stats',
  'tabs',
]);

const ALLOWED_DIAGRAM_VARIANTS = new Set<DiagramVariant>([
  'flowchart',
  'sequence',
  'mindmap',
  'architecture',
  'erd',
  'class',
  'state',
  'gantt',
  'other',
]);

const ALLOWED_CHART_VARIANTS = new Set<ChartVariant>([
  'bar',
  'line',
  'pie',
  'doughnut',
  'area',
  'scatter',
  'radar',
]);

const ALLOWED_CARD_VARIANTS = new Set<RichCardVariant>([
  'information',
  'profile',
  'product',
  'statistics',
  'feature',
  'media',
  'comparison',
  'portfolio',
]);

const ALLOWED_3D_PRESETS = new Set<ThreeDScenePreset>([
  'solar_system',
  'molecular_lattice',
  'architectural_tower',
  'terrain_surface',
  'robotic_cat',
  'turbine_engine',
  'data_cubes',
]);

const ALLOWED_FORMULA_KINDS = new Set<InteractiveFormulaKind>([
  'compound_interest',
  'projectile_motion',
  'wave_interference',
  'supply_demand',
  'growth_curve',
]);

export function sanitizeRichUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen);
}

function sanitizeCssHexOrColor(raw: unknown, fallback = '#1F1E1C'): string {
  if (typeof raw !== 'string') return fallback;
  const val = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(val)) return val;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(val)) {
    return val;
  }
  return fallback;
}

let richBlockSeq = 0;

export function validateAndNormalizeRichBlocks(rawInput: unknown): RichBlock[] {
  const arr = Array.isArray(rawInput)
    ? rawInput
    : rawInput && typeof rawInput === 'object' && Array.isArray((rawInput as { blocks?: unknown[] }).blocks)
    ? (rawInput as { blocks: unknown[] }).blocks
    : [];

  const blocks: RichBlock[] = [];
  const seenIds = new Set<string>();
  const maxBlocks = Math.min(arr.length, 48);
  for (let i = 0; i < maxBlocks; i++) {
    const item = arr[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawType = typeof obj.type === 'string' ? obj.type.trim().toLowerCase() : '';
    if (!ALLOWED_RICH_BLOCK_TYPES.has(rawType)) continue;
    richBlockSeq = (richBlockSeq + 1) % 1_000_000;
    const candidateId = clampStr(obj.id, 64);
    const id =
      candidateId && !seenIds.has(candidateId)
        ? candidateId
        : `blk-${i}-${Date.now()}-${richBlockSeq}`;
    seenIds.add(id);

    const placementParagraph =
      typeof obj.placementParagraph === 'number' && Number.isFinite(obj.placementParagraph) && obj.placementParagraph >= 0
        ? Math.floor(obj.placementParagraph)
        : undefined;
    const basePlacement = placementParagraph !== undefined ? { placementParagraph } : {};

    if (rawType === 'text') {
      const content = clampStr(obj.content ?? obj.text, 8000);
      if (content) blocks.push({ id, type: 'text', ...basePlacement, content });
      continue;
    }

    if (rawType === 'heading') {
      const text = clampStr(obj.text ?? obj.title, 240);
      if (!text) continue;
      const lvl = obj.level === 1 || obj.level === 3 ? obj.level : 2;
      const subtitle = clampStr(obj.subtitle, 300) || undefined;
      blocks.push({ id, type: 'heading', ...basePlacement, level: lvl, text, subtitle });
      continue;
    }

    if (rawType === 'image') {
      const prompt = clampStr(obj.prompt ?? obj.caption ?? obj.alt, 600);
      const url = sanitizeRichUrl(obj.url ?? obj.imageUrl);
      if (!prompt && !url) continue;
      blocks.push({
        id,
        type: 'image',
        ...basePlacement,
        status: url ? 'ready' : obj.status === 'error' ? 'error' : 'generating',
        prompt: prompt || 'Generated visual',
        caption: clampStr(obj.caption, 280) || undefined,
        url,
        sourceUrl: sanitizeRichUrl(obj.sourceUrl),
        attribution: clampStr(obj.attribution, 180) || undefined,
        model: clampStr(obj.model, 80) || undefined,
        provider: clampStr(obj.provider, 80) || undefined,
        aspectRatio: clampStr(obj.aspectRatio, 16) || '16:9',
      });
      continue;
    }

    if (rawType === 'image_gallery') {
      const rawItems = Array.isArray(obj.items) ? obj.items : [];
      const items = rawItems
        .slice(0, 12)
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          const e = entry as Record<string, unknown>;
          const url = sanitizeRichUrl(e.url);
          if (!url) return null;
          const sourceUrl = sanitizeRichUrl(e.sourceUrl) || url;
          const domain = clampStr(e.domain, 120) || extractDomain(sourceUrl);
          const width = typeof e.width === 'number' && Number.isFinite(e.width) ? Math.round(e.width) : undefined;
          const height = typeof e.height === 'number' && Number.isFinite(e.height) ? Math.round(e.height) : undefined;
          return {
            url,
            title: clampStr(e.title ?? e.caption, 180) || domain,
            sourceUrl,
            domain,
            caption: clampStr(e.caption, 220) || undefined,
            ...(width ? { width } : {}),
            ...(height ? { height } : {}),
            ...(e.attribution ? { attribution: clampStr(e.attribution, 180) } : {}),
            ...(e.section ? { section: clampStr(e.section, 100) } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const query = clampStr(obj.query, 240) || undefined;
      const rawLayout = String(obj.layout || 'list').toLowerCase() as GalleryLayoutVariant;
      const allowedLayouts = new Set<GalleryLayoutVariant>(['list', 'grid', 'carousel', 'masonry', 'before_after']);
      const layout = allowedLayouts.has(rawLayout) ? rawLayout : 'list';
      const beforeImageUrl = sanitizeRichUrl(obj.beforeImageUrl);
      const afterImageUrl = sanitizeRichUrl(obj.afterImageUrl);
      if (items.length > 0 || query || (layout === 'before_after' && beforeImageUrl && afterImageUrl)) {
        blocks.push({
          id,
          type: 'image_gallery',
          ...basePlacement,
          title: clampStr(obj.title, 180) || undefined,
          query,
          layout,
          ...(beforeImageUrl ? { beforeImageUrl } : {}),
          ...(afterImageUrl ? { afterImageUrl } : {}),
          ...(obj.beforeLabel ? { beforeLabel: clampStr(obj.beforeLabel, 60) } : {}),
          ...(obj.afterLabel ? { afterLabel: clampStr(obj.afterLabel, 60) } : {}),
          items,
        });
      }
      continue;
    }

    if (rawType === 'diagram') {
      const mermaidCode = clampStr(obj.mermaidCode ?? obj.code ?? obj.mermaid, 12000);
      if (!mermaidCode) continue;
      const dType = String(obj.diagramType || 'flowchart').toLowerCase() as DiagramVariant;
      blocks.push({
        id,
        type: 'diagram',
        ...basePlacement,
        title: clampStr(obj.title, 160) || 'Architecture Diagram',
        diagramType: ALLOWED_DIAGRAM_VARIANTS.has(dType) ? dType : 'flowchart',
        mermaidCode,
        summary: clampStr(obj.summary, 400) || undefined,
      });
      continue;
    }

    if (rawType === 'chart') {
      const cType = String(obj.chartType || 'bar').toLowerCase() as ChartVariant;
      const rawSeries = Array.isArray(obj.series) ? obj.series : [];
      const series = rawSeries
        .slice(0, 8)
        .map((s) => {
          if (!s || typeof s !== 'object') return null;
          const sr = s as Record<string, unknown>;
          const rawData = Array.isArray(sr.data) ? sr.data : [];
          const data = rawData
            .slice(0, 60)
            .map((pt): number | [number, number] | null => {
              if (typeof pt === 'number' && Number.isFinite(pt)) return pt;
              if (
                Array.isArray(pt) &&
                pt.length >= 2 &&
                typeof pt[0] === 'number' &&
                typeof pt[1] === 'number' &&
                Number.isFinite(pt[0]) &&
                Number.isFinite(pt[1])
              ) {
                return [pt[0], pt[1]];
              }
              return null;
            })
            .filter((v): v is number | [number, number] => v !== null);
          if (data.length === 0) return null;
          return {
            name: clampStr(sr.name, 80) || 'Series',
            data,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (series.length === 0) continue;
      const labels = Array.isArray(obj.labels)
        ? obj.labels.slice(0, 60).map((l) => clampStr(String(l), 64))
        : undefined;
      blocks.push({
        id,
        type: 'chart',
        ...basePlacement,
        title: clampStr(obj.title, 160) || 'Data Chart',
        subtitle: clampStr(obj.subtitle, 220) || undefined,
        chartType: ALLOWED_CHART_VARIANTS.has(cType) ? cType : 'bar',
        labels,
        series,
        unit: clampStr(obj.unit, 24) || undefined,
        xLabel: clampStr(obj.xLabel, 60) || undefined,
        yLabel: clampStr(obj.yLabel, 60) || undefined,
      });
      continue;
    }

    if (rawType === 'table') {
      const columns = Array.isArray(obj.columns)
        ? obj.columns.slice(0, 16).map((c) => clampStr(String(c), 80))
        : [];
      const rawRows = Array.isArray(obj.rows) ? obj.rows : [];
      const rows = rawRows
        .slice(0, 120)
        .filter((r): r is unknown[] => Array.isArray(r))
        .map((r) =>
          r.slice(0, 16).map((cell) => (typeof cell === 'number' ? cell : clampStr(String(cell ?? ''), 300)))
        );
      if (columns.length > 0 && rows.length > 0) {
        blocks.push({
          id,
          type: 'table',
          ...basePlacement,
          title: clampStr(obj.title, 160) || undefined,
          columns,
          rows,
          caption: clampStr(obj.caption, 280) || undefined,
        });
      }
      continue;
    }

    if (rawType === 'rich_card') {
      const title = clampStr(obj.title, 180);
      if (!title) continue;
      const v = String(obj.variant || 'information').toLowerCase() as RichCardVariant;
      const stats = Array.isArray(obj.stats)
        ? obj.stats.slice(0, 6).map((st) => {
            const s = (st || {}) as Record<string, unknown>;
            return {
              label: clampStr(s.label, 60),
              value: clampStr(s.value, 60),
              delta: clampStr(s.delta, 30) || undefined,
              positive: typeof s.positive === 'boolean' ? s.positive : undefined,
            };
          })
        : undefined;
      const tags = Array.isArray(obj.tags)
        ? obj.tags.slice(0, 8).map((t) => clampStr(String(t), 40)).filter(Boolean)
        : undefined;
      const actions = Array.isArray(obj.actions)
        ? obj.actions
            .slice(0, 3)
            .map((a) => {
              const act = (a || {}) as Record<string, unknown>;
              const label = clampStr(act.label, 48);
              const safeUrl = sanitizeRichUrl(act.url);
              const safeQuery = clampStr(act.query, 180) || undefined;
              if (!label || (!safeUrl && !safeQuery)) return null;
              return {
                label,
                url: safeUrl,
                query: safeQuery,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
        : undefined;

      blocks.push({
        id,
        type: 'rich_card',
        ...basePlacement,
        variant: ALLOWED_CARD_VARIANTS.has(v) ? v : 'information',
        title,
        subtitle: clampStr(obj.subtitle, 200) || undefined,
        badge: clampStr(obj.badge, 48) || undefined,
        description: clampStr(obj.description, 1200) || undefined,
        imageUrl: sanitizeRichUrl(obj.imageUrl),
        stats,
        tags,
        actions,
      });
      continue;
    }

    if (rawType === 'comparison') {
      const rawEntities = Array.isArray(obj.entities) ? obj.entities : [];
      const rawCriteria = Array.isArray(obj.criteria) ? obj.criteria : [];
      const entities = rawEntities
        .slice(0, 6)
        .map((e) => {
          const ent = (e || {}) as Record<string, unknown>;
          const name = clampStr(ent.name, 80);
          if (!name) return null;
          const pros = Array.isArray(ent.pros)
            ? ent.pros.slice(0, 5).map((p) => clampStr(String(p), 120)).filter(Boolean)
            : undefined;
          const cons = Array.isArray(ent.cons)
            ? ent.cons.slice(0, 5).map((c) => clampStr(String(c), 120)).filter(Boolean)
            : undefined;
          return {
            name,
            badge: clampStr(ent.badge, 40) || undefined,
            highlight: Boolean(ent.highlight),
            imageUrl: sanitizeRichUrl(ent.imageUrl),
            imageQuery: clampStr(ent.imageQuery, 140) || undefined,
            ...(pros && pros.length > 0 ? { pros } : {}),
            ...(cons && cons.length > 0 ? { cons } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const criteria = rawCriteria
        .slice(0, 20)
        .map((c) => {
          const cr = (c || {}) as Record<string, unknown>;
          const label = clampStr(cr.label, 80);
          const vals = Array.isArray(cr.values)
            ? cr.values.slice(0, 6).map((v) => clampStr(String(v ?? ''), 160))
            : [];
          if (!label || vals.length === 0) return null;
          return { label, values: vals };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (entities.length >= 2 && criteria.length >= 1) {
        blocks.push({
          id,
          type: 'comparison',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Comparison Matrix',
          entities,
          criteria,
          verdict: clampStr(obj.verdict, 400) || undefined,
        });
      }
      continue;
    }

    if (rawType === 'map') {
      const rawMarkers = Array.isArray(obj.markers) ? obj.markers : [];
      const markers = rawMarkers
        .slice(0, 25)
        .map((m) => {
          const mk = (m || {}) as Record<string, unknown>;
          const lat = Number(mk.lat);
          const lng = Number(mk.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
          return {
            label: clampStr(mk.label, 120) || 'Location',
            lat,
            lng,
            description: clampStr(mk.description, 260) || undefined,
            category: clampStr(mk.category, 48) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const centerRaw = Array.isArray(obj.center) ? obj.center : null;
      const center: [number, number] | undefined =
        centerRaw &&
        centerRaw.length >= 2 &&
        Number.isFinite(Number(centerRaw[0])) &&
        Number.isFinite(Number(centerRaw[1]))
          ? [Number(centerRaw[0]), Number(centerRaw[1])]
          : markers[0]
          ? [markers[0].lat, markers[0].lng]
          : undefined;
      const route = Array.isArray(obj.route)
        ? obj.route
            .slice(0, 100)
            .map((pt): [number, number] | null =>
              Array.isArray(pt) &&
              pt.length >= 2 &&
              Number.isFinite(Number(pt[0])) &&
              Number.isFinite(Number(pt[1]))
                ? [Number(pt[0]), Number(pt[1])]
                : null
            )
            .filter((x): x is [number, number] => x !== null)
        : undefined;
      const queryLocation = clampStr(obj.queryLocation, 160) || undefined;
      if (markers.length > 0 || center || queryLocation) {
        blocks.push({
          id,
          type: 'map',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Interactive Map',
          center,
          zoom:
            typeof obj.zoom === 'number' && obj.zoom >= 2 && obj.zoom <= 18
              ? Math.round(obj.zoom)
              : 12,
          queryLocation,
          markers,
          route,
        });
      }
      continue;
    }

    if (rawType === 'code') {
      const code = clampStr(obj.code, 24000);
      if (!code) continue;
      blocks.push({
        id,
        type: 'code',
        ...basePlacement,
        title: clampStr(obj.title, 140) || undefined,
        filename: clampStr(obj.filename, 120) || undefined,
        language: clampStr(obj.language, 40) || 'typescript',
        code,
      });
      continue;
    }

    if (rawType === 'document') {
      const markdown = clampStr(obj.markdown ?? obj.content, 24000);
      const title = clampStr(obj.title, 180) || 'Document';
      if (!markdown) continue;
      blocks.push({
        id,
        type: 'document',
        ...basePlacement,
        title,
        summary: clampStr(obj.summary, 400) || undefined,
        markdown,
      });
      continue;
    }

    if (rawType === 'three_d_scene') {
      const preset = String(obj.scenePreset || 'architectural_tower').toLowerCase() as ThreeDScenePreset;
      const bg = obj.background === 'night' || obj.background === 'day' ? obj.background : 'studio';
      const allowedShapes = new Set(['box', 'sphere', 'cylinder', 'cone', 'torus']);
      const clampCoord = (v: unknown, min: number, max: number, fallback: number) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
      };
      const objects = Array.isArray(obj.objects)
        ? obj.objects
            .slice(0, 36)
            .map((rawObj, idx) => {
              if (!rawObj || typeof rawObj !== 'object') return null;
              const o = rawObj as Record<string, unknown>;
              const rawShape = String(o.shape || 'box').toLowerCase();
              const shape = (allowedShapes.has(rawShape) ? rawShape : 'box') as NonNullable<RichThreeDBlock['objects']>[number]['shape'];
              const posArr = Array.isArray(o.position) ? o.position : [0, 0, 0];
              const scaleArr = Array.isArray(o.scale) ? o.scale : undefined;
              return {
                name: clampStr(o.name, 60) || `Part ${idx + 1}`,
                shape,
                position: [
                  clampCoord(posArr[0], -12, 12, 0),
                  clampCoord(posArr[1], -12, 12, 0),
                  clampCoord(posArr[2], -12, 12, 0),
                ] as [number, number, number],
                ...(scaleArr
                  ? {
                      scale: [
                        clampCoord(scaleArr[0], 0.05, 8, 1),
                        clampCoord(scaleArr[1], 0.05, 8, 1),
                        clampCoord(scaleArr[2], 0.05, 8, 1),
                      ] as [number, number, number],
                    }
                  : {}),
                ...(o.color ? { color: sanitizeCssHexOrColor(o.color, '#C96442') } : {}),
                ...(o.metalness !== undefined ? { metalness: clampCoord(o.metalness, 0, 1, 0.25) } : {}),
                ...(o.roughness !== undefined ? { roughness: clampCoord(o.roughness, 0, 1, 0.45) } : {}),
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
        : undefined;
      const labels = Array.isArray(obj.labels)
        ? obj.labels
            .slice(0, 12)
            .map((rawLbl) => {
              if (!rawLbl || typeof rawLbl !== 'object') return null;
              const l = rawLbl as Record<string, unknown>;
              const text = clampStr(l.text, 64);
              if (!text) return null;
              const posArr = Array.isArray(l.position) ? l.position : [0, 1, 0];
              return {
                text,
                position: [
                  clampCoord(posArr[0], -12, 12, 0),
                  clampCoord(posArr[1], -12, 12, 1),
                  clampCoord(posArr[2], -12, 12, 0),
                ] as [number, number, number],
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
        : undefined;

      blocks.push({
        id,
        type: 'three_d_scene',
        ...basePlacement,
        title: clampStr(obj.title, 160) || 'Interactive 3D Scene',
        description: clampStr(obj.description, 320) || undefined,
        scenePreset: ALLOWED_3D_PRESETS.has(preset) ? preset : 'architectural_tower',
        background: bg,
        accentColor: sanitizeCssHexOrColor(obj.accentColor, '#C96442'),
        ...(objects && objects.length > 0 ? { objects } : {}),
        ...(labels && labels.length > 0 ? { labels } : {}),
      });
      continue;
    }

    if (rawType === 'interactive_visualization') {
      const fKind = String(obj.formulaKind || 'compound_interest').toLowerCase() as InteractiveFormulaKind;
      const rawParams = Array.isArray(obj.parameters) ? obj.parameters : [];
      const parameters = rawParams
        .slice(0, 5)
        .map((p) => {
          const pr = (p || {}) as Record<string, unknown>;
          const min = Number(pr.min ?? 0);
          const max = Number(pr.max ?? 100);
          const step = Number(pr.step ?? 1) || 1;
          const def = Number(pr.defaultValue ?? min);
          if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
          return {
            key: clampStr(pr.key, 40) || 'param',
            label: clampStr(pr.label, 80) || 'Parameter',
            min,
            max,
            step: step > 0 ? step : 1,
            defaultValue: Math.min(max, Math.max(min, Number.isFinite(def) ? def : min)),
            unit: clampStr(pr.unit, 16) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      blocks.push({
        id,
        type: 'interactive_visualization',
        ...basePlacement,
        title: clampStr(obj.title, 160) || 'Interactive Simulation',
        description: clampStr(obj.description, 320) || undefined,
        formulaKind: ALLOWED_FORMULA_KINDS.has(fKind) ? fKind : 'compound_interest',
        parameters,
      });
      continue;
    }

    if (rawType === 'citation') {
      const rawSources = Array.isArray(obj.sources) ? obj.sources : [];
      const sources = rawSources
        .slice(0, 20)
        .map((s, sIdx) => {
          if (!s || typeof s !== 'object') return null;
          const src = s as Record<string, unknown>;
          const url = sanitizeRichUrl(src.url);
          if (!url) return null;
          const domain = clampStr(src.domain, 120) || extractDomain(url);
          return {
            id: typeof src.id === 'number' && src.id > 0 ? Math.round(src.id) : sIdx + 1,
            title: clampStr(src.title, 180) || domain,
            url,
            domain,
            snippet: clampStr(src.snippet, 300) || undefined,
            faviconUrl:
              sanitizeRichUrl(src.faviconUrl) ||
              `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`,
            publisher: clampStr(src.publisher, 100) || undefined,
            publishedAt: clampStr(src.publishedAt, 60) || undefined,
            sourceType: clampStr(src.sourceType, 24) as 'web' | 'news' | 'docs' | 'academic' | 'community' | 'media' | 'pdf' | undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (sources.length > 0) {
        blocks.push({
          id,
          type: 'citation',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Source References',
          sources,
        });
      }
      continue;
    }

    if (rawType === 'timeline') {
      const rawSteps = Array.isArray(obj.steps) ? obj.steps : [];
      const steps = rawSteps
        .slice(0, 14)
        .map((st, sIdx) => {
          if (!st || typeof st !== 'object') return null;
          const s = st as Record<string, unknown>;
          const title = clampStr(s.title, 160);
          const description = clampStr(s.description, 800);
          if (!title && !description) return null;
          const stageLabel =
            clampStr(s.stageLabel ?? s.stage, 60) ||
            `${String(sIdx + 1).padStart(2, '0')} — STAGE`;
          const imageUrl = sanitizeRichUrl(s.imageUrl);
          const imageSourceUrl = sanitizeRichUrl(s.imageSourceUrl);
          const imageDomain =
            clampStr(s.imageDomain, 100) ||
            (imageSourceUrl ? extractDomain(imageSourceUrl) : imageUrl ? extractDomain(imageUrl) : undefined);
          return {
            stepNumber: typeof s.stepNumber === 'number' ? Math.round(s.stepNumber) : sIdx + 1,
            stageLabel,
            title: title || stageLabel,
            description,
            date: clampStr(s.date, 60) || undefined,
            imageUrl,
            imageQuery: clampStr(s.imageQuery, 180) || undefined,
            imageSourceUrl,
            imageDomain,
            attribution: clampStr(s.attribution, 160) || undefined,
            badge: clampStr(s.badge, 48) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (steps.length > 0) {
        blocks.push({
          id,
          type: 'timeline',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Visual Timeline',
          subtitle: clampStr(obj.subtitle, 240) || undefined,
          steps,
        });
      }
      continue;
    }

    if (rawType === 'steps') {
      const rawItems = Array.isArray(obj.items ?? obj.steps) ? ((obj.items ?? obj.steps) as unknown[]) : [];
      const items = rawItems
        .slice(0, 16)
        .map((it, sIdx) => {
          if (!it || typeof it !== 'object') return null;
          const itemObj = it as Record<string, unknown>;
          const title = clampStr(itemObj.title, 160);
          const description = clampStr(itemObj.description, 1000);
          if (!title && !description) return null;
          return {
            stepNumber: typeof itemObj.stepNumber === 'number' ? Math.round(itemObj.stepNumber) : sIdx + 1,
            title: title || `Step ${sIdx + 1}`,
            description,
            codeSnippet: clampStr(itemObj.codeSnippet, 1600) || undefined,
            imageUrl: sanitizeRichUrl(itemObj.imageUrl),
            imageQuery: clampStr(itemObj.imageQuery, 180) || undefined,
            tip: clampStr(itemObj.tip, 280) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (items.length > 0) {
        blocks.push({
          id,
          type: 'steps',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Step-by-Step Guide',
          subtitle: clampStr(obj.subtitle, 240) || undefined,
          items,
        });
      }
      continue;
    }

    if (rawType === 'video') {
      const url = sanitizeRichUrl(obj.url ?? obj.watchUrl);
      const query = clampStr(obj.query, 200) || undefined;
      if (!url && !query) continue;
      const safeUrl = url || '';
      const rawEmbed = sanitizeRichUrl(obj.embedUrl);
      const derivedYoutube = safeUrl ? buildSafeYoutubeEmbedUrl(safeUrl) : undefined;
      const embedUrl =
        derivedYoutube ||
        (rawEmbed && rawEmbed.startsWith('https://www.youtube-nocookie.com/embed/') ? rawEmbed : undefined);
      blocks.push({
        id,
        type: 'video',
        ...basePlacement,
        title: clampStr(obj.title, 180) || 'Video Reference',
        url: safeUrl,
        embedUrl,
        thumbnailUrl: sanitizeRichUrl(obj.thumbnailUrl),
        channel: clampStr(obj.channel ?? obj.creator, 100) || undefined,
        duration: clampStr(obj.duration, 24) || undefined,
        description: clampStr(obj.description, 500) || undefined,
        query,
        sourceDomain: safeUrl ? extractDomain(safeUrl) : clampStr(obj.sourceDomain, 100) || undefined,
      });
      continue;
    }

    if (rawType === 'audio') {
      const title = clampStr(obj.title, 180);
      const audioUrl = sanitizeRichUrl(obj.audioUrl ?? obj.url);
      const sourceUrl = sanitizeRichUrl(obj.sourceUrl) || audioUrl;
      const transcript = clampStr(obj.transcript, 6000) || undefined;
      if (!title || (!audioUrl && !sourceUrl && !transcript)) continue;
      blocks.push({
        id,
        type: 'audio',
        ...basePlacement,
        title,
        audioUrl,
        sourceUrl,
        artist: clampStr(obj.artist ?? obj.creator, 100) || undefined,
        duration: clampStr(obj.duration, 24) || undefined,
        description: clampStr(obj.description, 400) || undefined,
        transcript,
        coverImageUrl: sanitizeRichUrl(obj.coverImageUrl),
      });
      continue;
    }

    if (rawType === 'link_preview') {
      const url = sanitizeRichUrl(obj.url);
      if (!url) continue;
      const domain = clampStr(obj.domain, 120) || extractDomain(url);
      blocks.push({
        id,
        type: 'link_preview',
        ...basePlacement,
        url,
        title: clampStr(obj.title, 180) || domain,
        description: clampStr(obj.description, 400) || undefined,
        domain,
        faviconUrl:
          sanitizeRichUrl(obj.faviconUrl) ||
          `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`,
        imageUrl: sanitizeRichUrl(obj.imageUrl),
        publisher: clampStr(obj.publisher, 100) || undefined,
        publishedAt: clampStr(obj.publishedAt, 60) || undefined,
      });
      continue;
    }

    if (rawType === 'website_collection') {
      const rawItems = Array.isArray(obj.items) ? obj.items : [];
      const items = rawItems
        .slice(0, 12)
        .map((it) => {
          if (!it || typeof it !== 'object') return null;
          const itemObj = it as Record<string, unknown>;
          const url = sanitizeRichUrl(itemObj.url);
          if (!url) return null;
          const domain = clampStr(itemObj.domain, 120) || extractDomain(url);
          return {
            url,
            title: clampStr(itemObj.title, 160) || domain,
            description: clampStr(itemObj.description, 320) || undefined,
            domain,
            faviconUrl:
              sanitizeRichUrl(itemObj.faviconUrl) ||
              `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`,
            imageUrl: sanitizeRichUrl(itemObj.imageUrl),
            category: clampStr(itemObj.category, 48) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (items.length > 0) {
        blocks.push({
          id,
          type: 'website_collection',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Curated Websites',
          subtitle: clampStr(obj.subtitle, 240) || undefined,
          items,
        });
      }
      continue;
    }

    if (rawType === 'faq') {
      const rawItems = Array.isArray(obj.items) ? obj.items : [];
      const items = rawItems
        .slice(0, 14)
        .map((it) => {
          if (!it || typeof it !== 'object') return null;
          const itemObj = it as Record<string, unknown>;
          const question = clampStr(itemObj.question, 240);
          const answer = clampStr(itemObj.answer, 1600);
          if (!question || !answer) return null;
          return { question, answer };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (items.length > 0) {
        blocks.push({
          id,
          type: 'faq',
          ...basePlacement,
          title: clampStr(obj.title, 160) || 'Frequently Asked Questions',
          items,
        });
      }
      continue;
    }

    if (rawType === 'callout') {
      const rawVariant = String(obj.variant || 'info').toLowerCase();
      const allowedVariants = new Set(['info', 'fact', 'warning', 'conflict', 'tip']);
      const variant = (allowedVariants.has(rawVariant) ? rawVariant : 'info') as
        | 'info'
        | 'fact'
        | 'warning'
        | 'conflict'
        | 'tip';
      const title = clampStr(obj.title, 160);
      const content = clampStr(obj.content, 1600);
      if (!content) continue;
      const sources = Array.isArray(obj.sources)
        ? obj.sources
            .slice(0, 5)
            .map((s) => {
              if (!s || typeof s !== 'object') return null;
              const sr = s as Record<string, unknown>;
              const label = clampStr(sr.label, 80);
              if (!label) return null;
              return { label, url: sanitizeRichUrl(sr.url) };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null)
        : undefined;
      blocks.push({
        id,
        type: 'callout',
        ...basePlacement,
        variant,
        title: title || (variant === 'conflict' ? 'Conflicting Sources Detected' : 'Key Note'),
        content,
        ...(sources && sources.length > 0 ? { sources } : {}),
      });
      continue;
    }

    if (rawType === 'stats') {
      const rawItems = Array.isArray(obj.items) ? obj.items : [];
      const items = rawItems
        .slice(0, 8)
        .map((it) => {
          if (!it || typeof it !== 'object') return null;
          const itemObj = it as Record<string, unknown>;
          const label = clampStr(itemObj.label, 80);
          const value = clampStr(itemObj.value, 80);
          if (!label || !value) return null;
          return {
            label,
            value,
            delta: clampStr(itemObj.delta, 36) || undefined,
            positive: typeof itemObj.positive === 'boolean' ? itemObj.positive : undefined,
            detail: clampStr(itemObj.detail, 140) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (items.length > 0) {
        blocks.push({
          id,
          type: 'stats',
          ...basePlacement,
          title: clampStr(obj.title, 160) || undefined,
          subtitle: clampStr(obj.subtitle, 240) || undefined,
          items,
        });
      }
      continue;
    }

    if (rawType === 'tabs') {
      const rawTabs = Array.isArray(obj.tabs) ? obj.tabs : [];
      const tabs = rawTabs
        .slice(0, 8)
        .map((t, tIdx) => {
          if (!t || typeof t !== 'object') return null;
          const tb = t as Record<string, unknown>;
          const label = clampStr(tb.label, 48);
          const content = clampStr(tb.content, 3000);
          if (!label || (!content && !tb.code)) return null;
          const codeObj =
            tb.code && typeof tb.code === 'object'
              ? {
                  language: clampStr((tb.code as Record<string, unknown>).language, 32) || 'text',
                  snippet: clampStr((tb.code as Record<string, unknown>).snippet, 8000),
                }
              : undefined;
          return {
            id: clampStr(tb.id, 40) || `tab-${tIdx}`,
            label,
            summary: clampStr(tb.summary, 200) || undefined,
            content,
            ...(codeObj && codeObj.snippet ? { code: codeObj } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (tabs.length > 0) {
        blocks.push({
          id,
          type: 'tabs',
          ...basePlacement,
          title: clampStr(obj.title, 160) || undefined,
          tabs,
        });
      }
      continue;
    }
  }

  return blocks;
}

function normalizeWorkspaceFiles(rawFiles: unknown): WorkspaceFile[] {
  if (!Array.isArray(rawFiles)) return [];
  const allowedLangs = new Set(['html', 'css', 'javascript', 'typescript', 'json', 'markdown', 'text']);
  return rawFiles
    .slice(0, 30)
    .map((f): WorkspaceFile | null => {
      if (!f || typeof f !== 'object') return null;
      const obj = f as Record<string, unknown>;
      const rawPath = clampStr(obj.path, 140).replace(/^\/+/, '');
      if (!rawPath || rawPath.includes('..')) return null;
      const rawLang = String(obj.language || '').toLowerCase();
      const inferred = rawPath.endsWith('.html')
        ? 'html'
        : rawPath.endsWith('.css')
        ? 'css'
        : rawPath.endsWith('.js')
        ? 'javascript'
        : rawPath.endsWith('.ts') || rawPath.endsWith('.tsx')
        ? 'typescript'
        : rawPath.endsWith('.json')
        ? 'json'
        : rawPath.endsWith('.md')
        ? 'markdown'
        : 'text';
      const language = (allowedLangs.has(rawLang) ? rawLang : inferred) as WorkspaceFile['language'];
      const content = typeof obj.content === 'string' ? obj.content.slice(0, 80000) : '';
      return { path: rawPath, language, content };
    })
    .filter((x): x is WorkspaceFile => x !== null);
}

function normalizeWorkspaceTables(rawTables: unknown): WorkspaceDbTable[] {
  if (!Array.isArray(rawTables)) return [];
  return rawTables
    .slice(0, 12)
    .map((t): WorkspaceDbTable | null => {
      if (!t || typeof t !== 'object') return null;
      const obj = t as Record<string, unknown>;
      const name = clampStr(obj.name, 64);
      if (!name) return null;
      const cols = Array.isArray(obj.columns)
        ? obj.columns.slice(0, 12).map((c) => {
            if (typeof c === 'string') return { name: clampStr(c, 48), type: 'text' as const };
            const colObj = (c || {}) as Record<string, unknown>;
            const tp = String(colObj.type || 'text').toLowerCase();
            return {
              name: clampStr(colObj.name, 48) || 'col',
              type: (['text', 'number', 'boolean', 'date'].includes(tp) ? tp : 'text') as
                | 'text'
                | 'number'
                | 'boolean'
                | 'date',
            };
          })
        : [];
      const rows = Array.isArray(obj.rows)
        ? obj.rows.slice(0, 100).map((r) => {
            const rowObj = r && typeof r === 'object' ? (r as Record<string, unknown>) : {};
            const cleanRow: Record<string, string | number | boolean> = {};
            for (const c of cols) {
              const v = rowObj[c.name];
              cleanRow[c.name] =
                typeof v === 'number' || typeof v === 'boolean' ? v : clampStr(String(v ?? ''), 240);
            }
            return cleanRow;
          })
        : [];
      return { name, columns: cols, rows };
    })
    .filter((x): x is WorkspaceDbTable => x !== null);
}

function countMarkdownParagraphsOutsideCode(text: string): number {
  const cleaned = text.replace(/\n{3,}/g, '\n\n').trim();
  if (!cleaned) return 0;
  return splitMarkdownIntoParagraphUnits(cleaned).length;
}

export function splitMarkdownIntoParagraphUnits(markdown: string): string[] {
  const trimmed = (markdown || '').trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/);
  const units: string[] = [];
  let buffer: string[] = [];
  let inFence = false;

  const flush = () => {
    const chunk = buffer.join('\n').trim();
    if (chunk) units.push(chunk);
    buffer = [];
  };

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      buffer.push(line);
      continue;
    }
    if (!inFence && line.trim() === '') {
      flush();
      continue;
    }
    buffer.push(line);
  }
  flush();
  return units;
}

function extractTagJsonBlocks(rawText: string, tagName: string): {
  matches: unknown[];
  placements: number[];
  strippedText: string;
} {
  const matches: unknown[] = [];
  const placements: number[] = [];
  let cursor = 0;
  let output = '';
  const marker = `[${tagName}:`;

  while (cursor < rawText.length) {
    const idx = rawText.indexOf(marker, cursor);
    if (idx === -1) {
      output += rawText.slice(cursor);
      break;
    }
    output += rawText.slice(cursor, idx);
    const jsonStart = idx + marker.length;
    let i = jsonStart;
    while (i < rawText.length && /\s/.test(rawText[i])) i++;
    const opener = rawText[i];
    if (opener !== '{' && opener !== '[') {
      output += rawText.slice(idx, jsonStart);
      cursor = jsonStart;
      continue;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;
    let foundEnd = -1;
    for (; i < rawText.length; i++) {
      const ch = rawText[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '{' || ch === '[') depth++;
      else if (ch === '}' || ch === ']') {
        depth--;
        if (depth === 0) {
          foundEnd = i + 1;
          break;
        }
      }
    }

    if (foundEnd === -1) {
      cursor = rawText.length;
      break;
    }

    const jsonStr = rawText.slice(jsonStart, foundEnd).trim();
    let closeBracketIdx = foundEnd;
    while (closeBracketIdx < rawText.length && /\s/.test(rawText[closeBracketIdx])) closeBracketIdx++;
    if (rawText[closeBracketIdx] === ']') {
      closeBracketIdx += 1;
    } else {
      closeBracketIdx = foundEnd;
    }

    try {
      matches.push(JSON.parse(jsonStr));
      placements.push(countMarkdownParagraphsOutsideCode(output));
    } catch {
      // ignore invalid model directive JSON safely
    }
    cursor = closeBracketIdx;
  }

  return { matches, placements, strippedText: output };
}

export function extractStatusAndProcessDirectives(rawText: string): {
  statuses: string[];
  processSteps: WorkspaceActionItem[];
  strippedText: string;
} {
  let working = rawText || '';
  const statuses: string[] = [];

  // 1. Parse [STATUS: "..."] inline narration strings
  working = working.replace(/\[STATUS:\s*"([^"\n]{2,140})"\s*\]/gi, (_full, step: string) => {
    const cleanStep = step.trim();
    if (cleanStep) statuses.push(cleanStep);
    return '';
  });

  // 2. Also parse JSON [STATUS: {"step":"..."}] if model emits object form
  const jsonStatuses = extractTagJsonBlocks(working, 'STATUS');
  working = jsonStatuses.strippedText;
  for (const m of jsonStatuses.matches) {
    if (m && typeof m === 'object') {
      const obj = m as Record<string, unknown>;
      const step = clampStr(obj.step ?? obj.label ?? obj.text, 140);
      if (step) statuses.push(step);
    }
  }

  // 3. Parse [PROCESS_STEP: {"title":"...","detail":"...","code":"..."}]
  const procExtracted = extractTagJsonBlocks(working, 'PROCESS_STEP');
  working = procExtracted.strippedText;
  const processSteps: WorkspaceActionItem[] = [];
  for (let idx = 0; idx < procExtracted.matches.length; idx++) {
    const m = procExtracted.matches[idx];
    if (!m || typeof m !== 'object') continue;
    const obj = m as Record<string, unknown>;
    const title = clampStr(obj.title ?? obj.label, 120) || 'Langkah Proses';
    const detail = clampStr(obj.detail ?? obj.summary, 220) || undefined;
    const code = typeof obj.code === 'string' ? obj.code.trim() : typeof obj.command === 'string' ? obj.command.trim() : undefined;
    const rawKind = String(obj.kind || 'code-exec');
    const kind: WorkspaceActionItem['kind'] =
      rawKind === 'workspace' || rawKind === 'file-read' || rawKind === 'understanding' || rawKind === 'web-search'
        ? rawKind
        : 'code-exec';
    processSteps.push({
      id: `act-proc-${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 18)}`,
      kind,
      title,
      detail,
      command: code ? code.slice(0, 4000) : undefined,
      status: 'done',
      timestamp: new Date().toISOString(),
    });
  }

  return { statuses, processSteps, strippedText: working };
}

export function extractFencedCodeBlocksToProcessSteps(rawText: string): {
  cleanText: string;
  codeActions: WorkspaceActionItem[];
} {
  if (!rawText || !rawText.includes('```')) {
    return { cleanText: rawText || '', codeActions: [] };
  }

  const codeActions: WorkspaceActionItem[] = [];
  let idx = 0;
  const cleaned = rawText.replace(
    /```([a-zA-Z0-9_.+-]*)[ \t]*\r?\n([\s\S]*?)```/g,
    (_full, rawLang: string, body: string) => {
      const codeBody = (body || '').trim();
      if (!codeBody) return '';
      const lang = (rawLang || 'code').trim().toLowerCase() || 'code';
      const lineCount = codeBody.split(/\r?\n/).length;
      codeActions.push({
        id: `act-fenced-${idx++}-${lang}`,
        kind: 'code-exec',
        title: lang === 'bash' || lang === 'sh' || lang === 'shell' ? 'Perintah Terminal' : `Kode (${lang})`,
        detail: `${lineCount} baris`,
        command: codeBody.slice(0, 6000),
        status: 'done',
        timestamp: new Date().toISOString(),
      });
      return '';
    }
  );

  return {
    cleanText: cleaned.replace(/\n{3,}/g, '\n\n').trim(),
    codeActions,
  };
}

export function extractStructuredDirectives(
  rawText: string,
  existingWorkspace?: WorkspaceProject | null
): {
  cleanText: string;
  richBlocks: RichBlock[];
  workspaceProject: WorkspaceProject | null;
  statuses: string[];
  processActions: WorkspaceActionItem[];
} {
  let working = rawText;

  const statusAndProc = extractStatusAndProcessDirectives(working);
  working = statusAndProc.strippedText;

  const blocksExtracted = extractTagJsonBlocks(working, 'LYNIX_BLOCKS');
  working = blocksExtracted.strippedText;
  const richBlocks: RichBlock[] = [];
  const totalParagraphsAfterClean = countMarkdownParagraphsOutsideCode(working);
  for (let mIdx = 0; mIdx < blocksExtracted.matches.length; mIdx++) {
    const m = blocksExtracted.matches[mIdx];
    const placement = blocksExtracted.placements[mIdx];
    const normalized = validateAndNormalizeRichBlocks(m);
    for (const blk of normalized) {
      if (
        blk.placementParagraph === undefined &&
        placement !== undefined &&
        placement < totalParagraphsAfterClean
      ) {
        richBlocks.push({ ...blk, placementParagraph: placement });
      } else {
        richBlocks.push(blk);
      }
    }
  }

  const projectExtracted = extractTagJsonBlocks(working, 'WORKSPACE_PROJECT');
  working = projectExtracted.strippedText;

  const patchExtracted = extractTagJsonBlocks(working, 'WORKSPACE_PATCH');
  working = patchExtracted.strippedText;

  const toolExtracted = extractTagJsonBlocks(working, 'TOOL_CALL');
  working = toolExtracted.strippedText;

  // Strip any leftover raw fenced code blocks out of main chat prose into Process & Code actions
  const fencedExtracted = extractFencedCodeBlocksToProcessSteps(working);
  working = fencedExtracted.cleanText;
  const processActions: WorkspaceActionItem[] = [
    ...statusAndProc.processSteps,
    ...fencedExtracted.codeActions,
  ];

  let nextWorkspace: WorkspaceProject | null = null;

  for (const rawProj of projectExtracted.matches) {
    if (!rawProj || typeof rawProj !== 'object') continue;
    const p = rawProj as Record<string, unknown>;
    const files = normalizeWorkspaceFiles(p.files);
    if (files.length === 0) continue;
    const dbTables = normalizeWorkspaceTables(p.dbTables);
    const title = clampStr(p.name ?? p.title, 120) || existingWorkspace?.name || 'Untitled Project';
    const nowIso = new Date().toISOString();
    const seoObj = p.seo && typeof p.seo === 'object' ? (p.seo as Record<string, unknown>) : {};
    const prevVersions = existingWorkspace?.versions || [];
    const projId = existingWorkspace?.id || `ws-${Date.now()}`;
    nextWorkspace = {
      id: projId,
      name: title,
      summary: clampStr(p.summary, 240) || undefined,
      routePath: clampStr(p.routePath, 80) || '/',
      published: existingWorkspace?.published || false,
      publishedUrl: existingWorkspace?.publishedUrl,
      hideBadge: existingWorkspace?.hideBadge || false,
      features: Array.isArray(p.features)
        ? p.features.slice(0, 6).map((f) => clampStr(String(f), 40)).filter(Boolean)
        : ['Frontend UI', ...(dbTables.length > 0 ? ['Database'] : []), 'Visual Editor'],
      files,
      dbTables: dbTables.length > 0 ? dbTables : existingWorkspace?.dbTables || [],
      seo: {
        advancedSeoEnabled: true,
        title: clampStr(seoObj.title, 100) || title,
        description: clampStr(seoObj.description, 220) || clampStr(p.summary, 220) || title,
        keywords: clampStr(seoObj.keywords, 160) || undefined,
        canonicalDomain: existingWorkspace?.seo?.canonicalDomain,
      },
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: existingWorkspace ? `AI Rebuild (${files.length} files)` : 'Initial AI Build',
          timestamp: nowIso,
          files,
        },
        ...prevVersions,
      ].slice(0, 15),
      editedFilesCount: files.length,
      readFilesCount: existingWorkspace?.files?.length || 0,
      updatedAt: nowIso,
    };
  }

  if (patchExtracted.matches.length > 0 && (nextWorkspace || existingWorkspace)) {
    const base = nextWorkspace || existingWorkspace!;
    const baseFiles = Array.isArray(base.files) ? base.files : [];
    const baseTables = Array.isArray(base.dbTables) ? base.dbTables : [];
    const baseVersions = Array.isArray(base.versions) ? base.versions : [];
    let mergedFiles = [...baseFiles];
    let mergedTables = [...baseTables];
    let editedCount = 0;

    for (const rawPatch of patchExtracted.matches) {
      if (!rawPatch || typeof rawPatch !== 'object') continue;
      const patch = rawPatch as Record<string, unknown>;
      const upserts = normalizeWorkspaceFiles(patch.files ?? patch.upsertFiles);
      for (const f of upserts) {
        const idx = mergedFiles.findIndex((ef) => ef.path === f.path);
        if (idx >= 0) mergedFiles[idx] = f;
        else mergedFiles.push(f);
        editedCount++;
      }
      if (Array.isArray(patch.deletePaths)) {
        const delSet = new Set(patch.deletePaths.map((d) => String(d).replace(/^\/+/, '')));
        mergedFiles = mergedFiles.filter((f) => !delSet.has(f.path));
      }
      const nextTables = normalizeWorkspaceTables(patch.dbTables);
      if (nextTables.length > 0) {
        mergedTables = nextTables;
      }
    }

    const nowIso = new Date().toISOString();
    nextWorkspace = {
      ...base,
      files: mergedFiles,
      dbTables: mergedTables,
      editedFilesCount: Math.max(1, editedCount),
      readFilesCount: baseFiles.length,
      versions: [
        {
          id: `ver-${Date.now()}`,
          label: `AI Update (${Math.max(1, editedCount)} file)`,
          timestamp: nowIso,
          files: mergedFiles,
        },
        ...baseVersions,
      ].slice(0, 15),
      updatedAt: nowIso,
    };
  }

  return {
    cleanText: working.replace(/\n{3,}/g, '\n\n').trim(),
    richBlocks,
    workspaceProject: nextWorkspace,
    statuses: statusAndProc.statuses,
    processActions,
  };
}

const ALLOWED_TOOL_CALLS = new Set<ToolCallName>([
  'remove_background',
  'remove_watermark',
  'edit_image',
  'scan_ai_slop',
  'pinterest_search',
  'github_search',
  'clone_website',
  'web_to_prompt',
  'vps_exec',
  'web_search',
  'read_webpage',
  'search_images',
  'search_videos',
]);

export function extractToolCallDirectives(rawText: string): {
  cleanText: string;
  toolCalls: ToolCallDirective[];
} {
  const { matches, strippedText } = extractTagJsonBlocks(rawText, 'TOOL_CALL');
  const toolCalls: ToolCallDirective[] = [];
  for (const m of matches) {
    if (!m || typeof m !== 'object') continue;
    const obj = m as Record<string, unknown>;
    const tool = String(obj.tool || '').trim() as ToolCallName;
    if (!ALLOWED_TOOL_CALLS.has(tool)) continue;
    const args =
      obj.args && typeof obj.args === 'object' && !Array.isArray(obj.args)
        ? (obj.args as Record<string, unknown>)
        : {};
    toolCalls.push({ tool, args });
  }
  return {
    cleanText: strippedText.replace(/\n{3,}/g, '\n\n').trim(),
    toolCalls: toolCalls.slice(0, 6),
  };
}

const STREAM_DIRECTIVE_MARKERS = [
  '[LYNIX_BLOCKS:',
  '[WORKSPACE_PROJECT:',
  '[WORKSPACE_PATCH:',
  '[TOOL_CALL:',
  '[GENERATE_IMAGE:',
  '[GENERATE_VIDEO_WORKFLOW:',
  '[STATUS:',
  '[PROCESS_STEP:',
];

export function maskIncompleteDirectivesForStream(rawText: string): string {
  if (!rawText) return '';
  let working = rawText;
  working = extractStatusAndProcessDirectives(working).strippedText;
  for (const tagName of [
    'LYNIX_BLOCKS',
    'WORKSPACE_PROJECT',
    'WORKSPACE_PATCH',
    'TOOL_CALL',
    'GENERATE_IMAGE',
    'GENERATE_VIDEO_WORKFLOW',
  ]) {
    working = extractTagJsonBlocks(working, tagName).strippedText;
  }

  // Never leak completed or in-progress multi-line fenced code blocks into live chat prose
  working = working.replace(/```[a-zA-Z0-9_.+-]*[ \t]*\r?\n[\s\S]*?```/g, '');
  const openFenceIdx = working.indexOf('```');
  if (openFenceIdx !== -1) {
    working = working.slice(0, openFenceIdx);
  }

  // Also strip any unclosed directive tag or partial opening tag prefix at the end of stream
  const upper = working.toUpperCase();
  let cutIdx = -1;
  for (const marker of STREAM_DIRECTIVE_MARKERS) {
    const idx = upper.indexOf(marker);
    if (idx !== -1 && (cutIdx === -1 || idx < cutIdx)) {
      cutIdx = idx;
    }
  }
  if (cutIdx !== -1) {
    working = working.slice(0, cutIdx);
  } else {
    // Check partial bracket prefix at end like `[LYNIX_`, `[TOOL_`, `[STAT`, `[PROC`
    const tailBracket = working.lastIndexOf('[');
    if (tailBracket !== -1 && working.length - tailBracket <= 28) {
      const tailUpper = working.slice(tailBracket).toUpperCase();
      if (STREAM_DIRECTIVE_MARKERS.some((m) => m.startsWith(tailUpper))) {
        working = working.slice(0, tailBracket);
      }
    }
  }
  return working.replace(/\n{3,}/g, '\n\n');
}

export type InterleavedAnswerSegment =
  | { kind: 'markdown'; text: string }
  | { kind: 'block'; block: RichBlock };

export function buildInterleavedAnswerSegments(
  markdown: string,
  richBlocks?: RichBlock[]
): {
  segments: InterleavedAnswerSegment[];
  trailingBlocks: RichBlock[];
} {
  const units = splitMarkdownIntoParagraphUnits(markdown);
  const blocks = Array.isArray(richBlocks) ? richBlocks : [];
  const placedByIndex = new Map<number, RichBlock[]>();
  const trailingBlocks: RichBlock[] = [];

  for (const block of blocks) {
    const pos = block.placementParagraph;
    if (typeof pos === 'number' && Number.isFinite(pos) && pos >= 0 && pos < units.length) {
      const bucket = placedByIndex.get(pos) || [];
      bucket.push(block);
      placedByIndex.set(pos, bucket);
    } else {
      trailingBlocks.push(block);
    }
  }

  const segments: InterleavedAnswerSegment[] = [];
  const beforeBlocks = placedByIndex.get(0);
  if (beforeBlocks) {
    for (const blk of beforeBlocks) segments.push({ kind: 'block', block: blk });
  }

  for (let idx = 0; idx < units.length; idx++) {
    segments.push({ kind: 'markdown', text: units[idx] });
    const afterBlocks = placedByIndex.get(idx + 1);
    if (afterBlocks && idx + 1 < units.length) {
      for (const blk of afterBlocks) segments.push({ kind: 'block', block: blk });
    }
  }

  return { segments, trailingBlocks };
}

export function buildProjectFileContextIndex(
  files: WorkspaceFile[],
  maxTotalChars = 24000
): string {
  if (!Array.isArray(files) || files.length === 0) return '(empty project)';
  const scored = files.map((file) => {
    const p = file.path.toLowerCase();
    let priority = 10;
    if (p === 'package.json' || p === 'index.html' || p.endsWith('layout.tsx')) priority = 100;
    else if (p === 'app.js' || p === 'styles.css' || p.includes('app.') || p.includes('main.')) priority = 80;
    else if (p.includes('component') || p.includes('route') || p.includes('api')) priority = 60;
    const imports = Array.from(
      new Set(
        [
          ...(file.content.match(/(?:import\s+.*?from\s+|require\()['"]([^'"]+)['"]/g) || []),
          ...(file.content.match(/(?:href|src)=['"]([^'"]+\.(?:css|js|ts|tsx))['"]/g) || []),
        ]
      )
    ).slice(0, 8);
    return { file, priority, imports };
  });

  scored.sort((a, b) => b.priority - a.priority);
  const manifestLines = scored.map(
    (s) =>
      `- ${s.file.path} (${s.file.language}, ${s.file.content.length} chars${
        s.imports.length > 0 ? `, refs: ${s.imports.length}` : ''
      })`
  );

  let usedChars = manifestLines.join('\n').length;
  const sections: string[] = [`[PROJECT FILE MANIFEST (${files.length} files)]\n${manifestLines.join('\n')}`];
  for (const entry of scored) {
    if (usedChars >= maxTotalChars) break;
    const remaining = maxTotalChars - usedChars;
    if (remaining < 320) break;
    const budget = Math.min(remaining - 80, entry.priority >= 80 ? 8500 : 4500);
    const snippet =
      entry.file.content.length > budget
        ? `${entry.file.content.slice(0, budget)}\n/* ...truncated (${entry.file.content.length - budget} chars omitted) */`
        : entry.file.content;
    const block = `--- ${entry.file.path} (${entry.file.language}) ---\n${snippet}`;
    sections.push(block);
    usedChars += block.length;
  }

  return sections.join('\n\n');
}

function getTemplatePresetContent(
  templateKind: WorkspaceTemplateKind,
  safeTitle: string
): { html: string; css: string; js: string; features: string[] } {
  const escaped = safeTitle.replace(/</g, '&lt;');

  if (templateKind === 'dashboard') {
    return {
      features: ['Frontend UI', 'KPI Grid', 'Interactive Filters', 'Visual Editor'],
      html: `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escaped} — Operations Dashboard</title>
  <meta name="description" content="Dashboard analitik real-time di perfelyniX's Workspace Studio." />
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="shell">
    <aside class="rail">
      <div class="brand">${escaped}</div>
      <nav class="rail-nav">
        <a href="#overview" class="active">Overview</a>
        <a href="#pipeline">Pipeline</a>
        <a href="#team">Team Runs</a>
        <a href="#settings">Settings</a>
      </nav>
    </aside>
    <main class="main">
      <header class="topbar">
        <div>
          <span class="eyebrow">OPERATIONS WORKSPACE</span>
          <h1>Ringkasan Eksekusi & Metrik Tim</h1>
        </div>
        <button id="refreshBtn" class="btn-primary" type="button">Segarkan Data</button>
      </header>
      <section class="kpi-row">
        <article class="metric"><span class="k-label">Tugas Selesai</span><strong class="k-val" data-count="128">128</strong></article>
        <article class="metric"><span class="k-label">Aktif Sekarang</span><strong class="k-val">6 agen</strong></article>
        <article class="metric"><span class="k-label">Waktu Rata-rata</span><strong class="k-val">1.8 dtk</strong></article>
      </section>
      <section class="panel">
        <h2>Aktivitas Terbaru</h2>
        <ul class="log-list">
          <li><span>Riset & sintesis pasar selesai</span><time>Baru saja</time></li>
          <li><span>Pembaruan komponen workspace tersimpan</span><time>5 mnt lalu</time></li>
          <li><span>Audit aksesibilitas & SEO lulus 5/5</span><time>18 mnt lalu</time></li>
        </ul>
      </section>
    </main>
  </div>
  <script src="app.js"></script>
</body>
</html>`,
      css: `:root{--bg:#FAF9F5;--surface:#FFF;--ink:#1F1E1C;--muted:#6B665E;--border:#E6E2D8;--accent:#C96442}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5}
.shell{display:grid;grid-template-columns:220px 1fr;min-height:100vh}
.rail{border-right:1px solid var(--border);background:var(--surface);padding:24px 16px}
.brand{font-weight:700;font-size:15px;margin-bottom:24px}
.rail-nav{display:flex;flex-direction:column;gap:6px}
.rail-nav a{padding:8px 10px;border-radius:8px;color:var(--muted);text-decoration:none;font-size:13px;font-weight:500}
.rail-nav a.active{background:#F3EFE7;color:var(--ink);font-weight:600}
.main{padding:28px 32px;max-width:1040px}
.topbar{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:24px;flex-wrap:wrap}
.eyebrow{font-size:11px;letter-spacing:.1em;font-weight:700;color:var(--accent)}
h1{font-size:24px;margin-top:4px;letter-spacing:-0.02em}
.btn-primary{background:var(--ink);color:#fff;border:none;border-radius:8px;padding:9px 16px;font-size:13px;font-weight:600;cursor:pointer}
.kpi-row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin-bottom:20px}
.metric,.panel{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:18px}
.k-label{font-size:12px;color:var(--muted);display:block;margin-bottom:6px}
.k-val{font-size:22px;font-weight:700}
.panel h2{font-size:14px;margin-bottom:12px}
.log-list{list-style:none;display:grid;gap:10px}
.log-list li{display:flex;justify-content:space-between;font-size:13px;padding-bottom:8px;border-bottom:1px solid var(--border)}
.log-list time{color:var(--muted);font-size:12px}
@media(max-width:720px){.shell{grid-template-columns:1fr}.rail{border-right:none;border-bottom:1px solid var(--border)}.kpi-row{grid-template-columns:1fr}}`,
      js: `document.getElementById('refreshBtn')?.addEventListener('click', function () {
  var el = document.querySelector('[data-count]');
  if (!el) return;
  var n = Number(el.getAttribute('data-count') || '128') + 1;
  el.setAttribute('data-count', String(n));
  el.textContent = String(n);
});`,
    };
  }

  if (templateKind === 'portfolio') {
    return {
      features: ['Editorial Grid', 'Project Showcase', 'Visual Editor'],
      html: `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escaped} — Selected Works</title>
  <meta name="description" content="Portofolio karya pilihan dan studi kasus desain produk." />
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="hdr"><span class="logo">${escaped}</span><a href="#works">Karya</a></header>
  <main class="wrap">
    <section class="intro">
      <h1>Desain sistem & produk digital yang jernih dan presisi.</h1>
      <p>Kumpulan studi kasus arsitektur antarmuka, tooling developer, dan riset interaksi.</p>
    </section>
    <section id="works" class="works">
      <article class="work"><span>01 / DESIGN SYSTEM</span><h2>Monolith UI Kit</h2><p>Skala tipografi editorial dan komponen aksesibel WCAG AA.</p></article>
      <article class="work"><span>02 / WEB TOOLING</span><h2>Studio Code Preview</h2><p>Editor kode ber-baris nomor dengan inspektor elemen langsung.</p></article>
    </section>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
      css: `*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Georgia,'Times New Roman',serif;background:#FAF9F5;color:#1F1E1C;line-height:1.6}
.hdr{max-width:920px;margin:0 auto;padding:24px;display:flex;justify-content:space-between;align-items:center;font-family:system-ui,sans-serif}
.logo{font-weight:700;font-size:15px}
.hdr a{color:#1F1E1C;text-decoration:none;font-size:13px;border-bottom:1px solid #1F1E1C}
.wrap{max-width:920px;margin:0 auto;padding:32px 24px 64px}
.intro h1{font-size:clamp(30px,5vw,48px);line-height:1.12;font-weight:500;max-width:740px;margin-bottom:14px}
.intro p{font-family:system-ui,sans-serif;color:#5F5C55;font-size:16px;max-width:560px;margin-bottom:44px}
.works{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}
.work{border-top:2px solid #1F1E1C;padding-top:16px;font-family:system-ui,sans-serif}
.work span{font-size:11px;letter-spacing:.1em;color:#C96442;font-weight:700}
.work h2{font-size:20px;margin:6px 0}
.work p{font-size:14px;color:#5F5C55}`,
      js: `console.info('Portfolio preview ready');`,
    };
  }

  return {
    features: ['Frontend UI', 'Database', 'Visual Editor'],
    html: `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escaped}</title>
  <meta name="description" content="Dibangun di perfelyniX's Workspace Studio." />
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="site-header">
    <div class="brand">${escaped}</div>
    <nav class="nav-links">
      <a href="#fitur">Fitur</a>
      <a href="#alur">Alur Kerja</a>
      <a href="#kontak">Kontak</a>
    </nav>
  </header>
  <main class="hero">
    <span class="eyebrow">${templateKind.toUpperCase()} STUDIO</span>
    <h1>Bangun, edit, dan uji aplikasi web interaktif Anda.</h1>
    <p>Gunakan Inspektor Visual untuk memilih elemen langsung dari kanvas, atau sunting kode sumber dengan editor syntax-highlighted dan pratinjau responsif.</p>
    <div class="cta-row">
      <button class="btn-primary" type="button">Mulai Sekarang</button>
      <button class="btn-secondary" type="button">Pelajari Lebih Lanjut</button>
    </div>
  </main>
  <script src="app.js"></script>
</body>
</html>`,
    css: `:root {
  --bg: #FAF9F5;
  --ink: #1F1E1C;
  --muted: #5F5C55;
  --accent: #C96442;
  --card: #FFFFFF;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: "Plus Jakarta Sans", system-ui, -apple-system, sans-serif;
  background: var(--bg);
  color: var(--ink);
  line-height: 1.6;
}
.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 20px 32px;
  border-bottom: 1px solid rgba(31, 30, 28, 0.08);
  background: var(--card);
}
.brand { font-weight: 700; font-size: 18px; letter-spacing: -0.02em; }
.nav-links { display: flex; gap: 20px; }
.nav-links a { color: var(--muted); text-decoration: none; font-size: 14px; font-weight: 500; }
.hero {
  max-width: 780px;
  margin: 64px auto;
  padding: 0 24px;
  text-align: center;
}
.eyebrow {
  display: inline-block;
  font-size: 11px;
  letter-spacing: 0.14em;
  font-weight: 700;
  color: var(--accent);
  margin-bottom: 14px;
}
.hero h1 {
  font-size: clamp(28px, 4vw, 44px);
  line-height: 1.15;
  letter-spacing: -0.02em;
  margin-bottom: 16px;
}
.hero p { color: var(--muted); font-size: 16px; max-width: 580px; margin: 0 auto 28px; }
.cta-row { display: flex; justify-content: center; gap: 12px; flex-wrap: wrap; }
.btn-primary {
  background: var(--ink);
  color: #FFFFFF;
  border: none;
  border-radius: 10px;
  padding: 12px 22px;
  font-weight: 600;
  cursor: pointer;
}
.btn-secondary {
  background: var(--card);
  color: var(--ink);
  border: 1px solid rgba(31, 30, 28, 0.14);
  border-radius: 10px;
  padding: 12px 22px;
  font-weight: 600;
  cursor: pointer;
}`,
    js: `document.querySelectorAll('.btn-primary').forEach((btn) => {
  btn.addEventListener('click', () => {
    btn.textContent = 'Siap Digunakan';
  });
});`,
  };
}

export function createStarterWorkspaceProject(
  title: string,
  htmlSnippet?: string,
  templateKind: WorkspaceTemplateKind = 'webapp'
): WorkspaceProject {
  const safeTitle = clampStr(title, 100) || "perfelyniX's Web App";
  const nowIso = new Date().toISOString();
  const preset = getTemplatePresetContent(templateKind, safeTitle);
  const htmlContent = htmlSnippet || preset.html;

  const files: WorkspaceFile[] = [
    { path: 'index.html', language: 'html', content: htmlContent },
    { path: 'styles.css', language: 'css', content: preset.css },
    { path: 'app.js', language: 'javascript', content: preset.js },
  ];

  const dbTables: WorkspaceDbTable[] = [
    {
      name: 'pages',
      columns: [
        { name: 'id', type: 'number' },
        { name: 'slug', type: 'text' },
        { name: 'title', type: 'text' },
        { name: 'published', type: 'boolean' },
      ],
      rows: [{ id: 1, slug: '/', title: safeTitle, published: true }],
    },
  ];
  const seo = {
    advancedSeoEnabled: true,
    title: safeTitle,
    description: 'Dibangun di perfelyniX Workspace Studio.',
  };

  return {
    id: `ws-${Date.now()}`,
    name: safeTitle,
    routePath: '/',
    published: false,
    hideBadge: false,
    features: preset.features,
    files,
    dbTables,
    seo,
    versions: [
      {
        id: `ver-${Date.now()}`,
        label: `Initial Starter (${templateKind})`,
        timestamp: nowIso,
        files,
        dbTables,
        seo,
      },
    ],
    editedFilesCount: 3,
    readFilesCount: 0,
    updatedAt: nowIso,
  };
}

export function buildSafePreviewDocument(
  project: WorkspaceProject,
  options: { inspectorEnabled: boolean }
): string {
  const safeFiles = Array.isArray(project.files) ? project.files : [];
  const htmlFile =
    safeFiles.find((f) => f.path === 'index.html') ||
    safeFiles.find((f) => f.language === 'html');
  const cssFiles = safeFiles.filter((f) => f.language === 'css');
  const jsFiles = safeFiles.filter((f) => f.language === 'javascript');

  const combinedCss = cssFiles.map((f) => f.content).join('\n\n');
  const combinedJs = jsFiles
    .map((f) => f.content.replace(/<\/script>/gi, '<\\/script>'))
    .join('\n\n');

  let baseHtml =
    htmlFile?.content ||
    `<!DOCTYPE html><html><head><title>${project.name || 'Workspace'}</title></head><body><main><h1>${project.name || 'Workspace'}</h1></main></body></html>`;

  // Strip local file link/script refs that would 404 inside srcdoc and inject combined styles/scripts
  baseHtml = baseHtml
    .replace(/<link[^>]+href=["'](?:\.?\/)?styles?\.css["'][^>]*>/gi, '')
    .replace(/<script[^>]+src=["'](?:\.?\/)?app\.js["'][^>]*><\/script>/gi, '');

  const inspectorScript = `
<script>
(function() {
  function emitConsoleBridge(level, message) {
    try {
      window.parent.postMessage({
        source: 'lynix-preview-console',
        level: level,
        message: String(message || '').slice(0, 600),
        timestamp: new Date().toISOString()
      }, '*');
    } catch (e) {}
  }
  var origError = console.error;
  console.error = function() {
    var msg = Array.prototype.slice.call(arguments).map(function(a) {
      return typeof a === 'string' ? a : (a && a.message) ? a.message : JSON.stringify(a);
    }).join(' ');
    emitConsoleBridge('error', msg);
    if (origError) origError.apply(console, arguments);
  };
  window.addEventListener('error', function(ev) {
    emitConsoleBridge('error', (ev.message || 'Runtime error') + (ev.lineno ? ' (line ' + ev.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(ev) {
    emitConsoleBridge('error', 'Unhandled promise rejection: ' + (ev.reason && ev.reason.message ? ev.reason.message : ev.reason));
  });

  var active = ${options.inspectorEnabled ? 'true' : 'false'};
  var hoveredEl = null;
  var selectedEl = null;
  var outline = null;

  function ensureTags() {
    var nodes = document.body ? document.body.querySelectorAll('h1,h2,h3,h4,p,a,button,span,div,section,header,footer,li') : [];
    var idx = 0;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.id === '__lynix_inspector_outline') continue;
      if (!n.getAttribute('data-lynix-id')) {
        n.setAttribute('data-lynix-id', 'el-' + idx);
      }
      idx++;
    }
  }

  function rgbToHex(rgb) {
    if (!rgb) return '#1F1E1C';
    if (rgb.charAt(0) === '#') return rgb;
    var m = rgb.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/i);
    if (!m) return '#1F1E1C';
    var r = Number(m[1]).toString(16).padStart(2, '0');
    var g = Number(m[2]).toString(16).padStart(2, '0');
    var b = Number(m[3]).toString(16).padStart(2, '0');
    return ('#' + r + g + b).toUpperCase();
  }

  function createOutline() {
    if (outline) return outline;
    outline = document.createElement('div');
    outline.id = '__lynix_inspector_outline';
    outline.style.position = 'fixed';
    outline.style.pointerEvents = 'none';
    outline.style.border = '2px solid #3B82F6';
    outline.style.background = 'rgba(59,130,246,0.06)';
    outline.style.borderRadius = '4px';
    outline.style.zIndex = '2147483647';
    outline.style.display = 'none';
    document.body.appendChild(outline);
    return outline;
  }

  function positionOutline(el) {
    var box = createOutline();
    if (!el || !active) {
      box.style.display = 'none';
      return;
    }
    var rect = el.getBoundingClientRect();
    box.style.display = 'block';
    box.style.top = rect.top + 'px';
    box.style.left = rect.left + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
  }

  function sendSelection(el) {
    var cs = window.getComputedStyle(el);
    var rect = el.getBoundingClientRect();
    window.parent.postMessage({
      source: 'lynix-preview-inspector',
      type: 'select',
      rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height, bottom: rect.bottom },
      element: {
        lynixId: el.getAttribute('data-lynix-id') || 'el-0',
        tagName: el.tagName.toLowerCase(),
        textContent: (el.innerText || el.textContent || '').trim().slice(0, 600),
        styles: {
          color: rgbToHex(cs.color),
          backgroundColor: cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'transparent' : rgbToHex(cs.backgroundColor),
          fontSize: cs.fontSize || '16px',
          fontWeight: cs.fontWeight || '400',
          borderRadius: cs.borderRadius || '0px',
          borderWidth: cs.borderWidth || '0px',
          borderColor: rgbToHex(cs.borderColor),
          padding: cs.padding || '0px',
          display: cs.display || 'block'
        }
      }
    }, '*');
  }

  document.addEventListener('DOMContentLoaded', ensureTags);
  if (document.readyState !== 'loading') ensureTags();

  document.addEventListener('mouseover', function(e) {
    if (!active) return;
    var t = e.target;
    if (!t || t === document.body || t === document.documentElement || t.id === '__lynix_inspector_outline') return;
    hoveredEl = t;
    positionOutline(selectedEl || hoveredEl);
  }, true);

  document.addEventListener('click', function(e) {
    if (!active) return;
    var t = e.target;
    if (!t || t === document.body || t === document.documentElement || t.id === '__lynix_inspector_outline') return;
    e.preventDefault();
    e.stopPropagation();
    ensureTags();
    selectedEl = t;
    positionOutline(selectedEl);
    sendSelection(selectedEl);
  }, true);

  window.addEventListener('message', function(ev) {
    if (!ev.data || ev.data.source !== 'lynix-host-inspector') return;
    if (ev.data.type === 'toggle') {
      active = Boolean(ev.data.enabled);
      if (!active) {
        selectedEl = null;
        positionOutline(null);
      }
    } else if (ev.data.type === 'live-patch' && ev.data.patch) {
      var p = ev.data.patch;
      var target = document.querySelector('[data-lynix-id="' + p.lynixId + '"]');
      if (target) {
        if (typeof p.textContent === 'string' && target.children.length === 0) {
          target.textContent = p.textContent;
        }
        if (p.styles) {
          for (var k in p.styles) {
            if (Object.prototype.hasOwnProperty.call(p.styles, k) && p.styles[k]) {
              target.style[k] = p.styles[k];
            }
          }
        }
        positionOutline(target);
      }
    }
  });
})();
</script>`;

  const badgeHtml = project.hideBadge
    ? ''
    : `<div style="position:fixed;bottom:10px;right:12px;z-index:9999;font:600 11px/1 system-ui,sans-serif;background:rgba(31,30,28,0.88);color:#FAF9F5;padding:6px 10px;border-radius:999px;pointer-events:none;">Built with perfelyniX's</div>`;

  const styleInject = `<style>\n${combinedCss}\n</style>`;
  const scriptInject = `<script>\ntry{\n${combinedJs}\n}catch(e){console.error(e);}\n</script>${inspectorScript}`;

  if (/<\/head>/i.test(baseHtml)) {
    baseHtml = baseHtml.replace(/<\/head>/i, `${styleInject}\n</head>`);
  } else {
    baseHtml = `${styleInject}\n${baseHtml}`;
  }

  if (/<\/body>/i.test(baseHtml)) {
    baseHtml = baseHtml.replace(/<\/body>/i, `${badgeHtml}\n${scriptInject}\n</body>`);
  } else {
    baseHtml = `${baseHtml}\n${badgeHtml}\n${scriptInject}`;
  }

  return baseHtml;
}

export function applyElementPatchToFiles(
  files: WorkspaceFile[],
  patch: ElementInspectorPatch
): WorkspaceFile[] {
  const htmlIdx = files.findIndex((f) => f.path === 'index.html' || f.language === 'html');
  if (htmlIdx === -1) return files;

  const targetNum = Number(patch.lynixId.replace(/^el-/, ''));
  if (!Number.isFinite(targetNum) || targetNum < 0) return files;

  const html = files[htmlIdx].content;
  const tagPattern = /<(h1|h2|h3|h4|p|a|button|span|div|section|header|footer|li)(\b[^>]*)>([\s\S]*?)<\/\1>/gi;

  let count = 0;
  const updatedHtml = html.replace(tagPattern, (fullMatch, tag: string, attrs: string, inner: string) => {
    const bodyStartIdx = html.toLowerCase().indexOf('<body');
    const matchIdx = html.indexOf(fullMatch);
    if (bodyStartIdx !== -1 && matchIdx !== -1 && matchIdx < bodyStartIdx) {
      return fullMatch;
    }
    const currentIndex = count++;
    if (currentIndex !== targetNum) return fullMatch;

    let nextAttrs = attrs;
    if (patch.styles && Object.keys(patch.styles).length > 0) {
      const stylePairs: string[] = [];
      const styleMap: Array<[keyof NonNullable<ElementInspectorPatch['styles']>, string]> = [
        ['color', 'color'],
        ['backgroundColor', 'background-color'],
        ['fontSize', 'font-size'],
        ['fontWeight', 'font-weight'],
        ['borderRadius', 'border-radius'],
        ['borderWidth', 'border-width'],
        ['borderColor', 'border-color'],
        ['padding', 'padding'],
        ['display', 'display'],
      ];
      for (const [jsKey, cssKey] of styleMap) {
        const val = patch.styles[jsKey];
        if (val && typeof val === 'string') {
          stylePairs.push(`${cssKey}: ${val.replace(/[;"<>]/g, '')}`);
        }
      }
      if (stylePairs.length > 0) {
        if (/style\s*=\s*["']([^"']*)["']/i.test(nextAttrs)) {
          nextAttrs = nextAttrs.replace(
            /style\s*=\s*["']([^"']*)["']/i,
            (_m, prev: string) => `style="${prev ? prev.replace(/;?\s*$/, '; ') : ''}${stylePairs.join('; ')}"`
          );
        } else {
          nextAttrs = `${nextAttrs} style="${stylePairs.join('; ')}"`;
        }
      }
    }

    const nextInner =
      typeof patch.textContent === 'string' && !/<[a-z]/i.test(inner)
        ? patch.textContent.replace(/</g, '&lt;').replace(/>/g, '&gt;')
        : inner;

    return `<${tag}${nextAttrs}>${nextInner}</${tag}>`;
  });

  if (updatedHtml === html) return files;
  return files.map((f, idx) => (idx === htmlIdx ? { ...f, content: updatedHtml } : f));
}

export interface SeoAuditCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export function computeSeoAudit(project: WorkspaceProject): SeoAuditCheck[] {
  const safeFiles = Array.isArray(project.files) ? project.files : [];
  const html =
    safeFiles.find((f) => f.path === 'index.html' || f.language === 'html')?.content || '';
  const hasTitle = /<title>[^<]{3,}<\/title>/i.test(html) || Boolean(project.seo?.title?.trim());
  const hasMetaDesc =
    /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{10,}["']/i.test(html) ||
    Boolean(project.seo?.description?.trim());
  const hasH1 = /<h1[\s>]/i.test(html);
  const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
  const hasSemantic = /<(main|header|article|section|footer)\b/i.test(html);

  return [
    {
      id: 'seo-title',
      label: 'Judul Halaman (<title>)',
      passed: hasTitle,
      detail: hasTitle ? project.seo?.title || 'Terdeteksi pada dokumen HTML.' : 'Tambahkan tag <title> unik.',
    },
    {
      id: 'seo-desc',
      label: 'Meta Description',
      passed: hasMetaDesc,
      detail: hasMetaDesc
        ? 'Deskripsi meta siap diindeks mesin pencari.'
        : 'Tambahkan deskripsi meta >= 10 karakter.',
    },
    {
      id: 'seo-h1',
      label: 'Heading Utama (<h1>)',
      passed: hasH1,
      detail: hasH1 ? 'Hierarki heading utama terpasang.' : 'Tambahkan satu <h1> pada konten utama.',
    },
    {
      id: 'seo-viewport',
      label: 'Responsif Seluler (Viewport)',
      passed: hasViewport,
      detail: hasViewport ? 'Meta viewport seluler terkonfigurasi.' : 'Tambahkan meta viewport.',
    },
    {
      id: 'seo-semantic',
      label: 'Struktur Semantik HTML5',
      passed: hasSemantic,
      detail: hasSemantic
        ? 'Tag semantik (header/main/section) terdeteksi.'
        : 'Gunakan tag semantik HTML5.',
    },
  ];
}
