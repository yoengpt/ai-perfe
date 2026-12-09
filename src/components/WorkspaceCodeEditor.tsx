import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Replace,
  Search,
  X,
} from 'lucide-react';
import type { WorkspaceFile } from '../types/perplexity';

interface CodeDiagnostic {
  ok: boolean;
  message: string;
}

export function analyzeCodeDiagnostics(
  code: string,
  language: WorkspaceFile['language'] | undefined
): CodeDiagnostic {
  const lineCount = code ? code.split(/\r?\n/).length : 0;
  if (!code.trim()) {
    return { ok: true, message: `Kosong · ${lineCount} baris` };
  }

  if (language === 'json') {
    try {
      JSON.parse(code);
      return { ok: true, message: `JSON valid · ${lineCount} baris` };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Sintaks JSON tidak valid',
      };
    }
  }

  if (language === 'javascript' || language === 'typescript' || language === 'css') {
    const stack: Array<{ ch: string; line: number }> = [];
    const pairs: Record<string, string> = { '(': ')', '{': '}', '[': ']' };
    const closers: Record<string, string> = { ')': '(', '}': '{', ']': '[' };
    let line = 1;
    let quote: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;

    for (let i = 0; i < code.length; i++) {
      const ch = code[i];
      const next = code[i + 1];

      if (ch === '\n') {
        line++;
        inLineComment = false;
        continue;
      }
      if (inLineComment) continue;
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i++;
        }
        continue;
      }
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }

      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (language !== 'css' && ch === '/' && next === '/') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'" || (language !== 'css' && ch === '`')) {
        quote = ch;
        continue;
      }

      if (pairs[ch]) {
        stack.push({ ch, line });
      } else if (closers[ch]) {
        const top = stack.pop();
        if (!top || top.ch !== closers[ch]) {
          return {
            ok: false,
            message: `Tanda '${ch}' tidak berpasangan di baris ${line}`,
          };
        }
      }
    }

    if (quote) {
      return { ok: false, message: 'String literal belum ditutup' };
    }
    if (inBlockComment) {
      return { ok: false, message: 'Komentar blok /* ... */ belum ditutup' };
    }
    if (stack.length > 0) {
      const unclosed = stack[stack.length - 1];
      return {
        ok: false,
        message: `'${unclosed.ch}' di baris ${unclosed.line} belum ditutup`,
      };
    }
    return {
      ok: true,
      message: `${language.toUpperCase()} valid · ${lineCount} baris`,
    };
  }

  if (language === 'html') {
    const voidTags = new Set([
      'area',
      'base',
      'br',
      'col',
      'embed',
      'hr',
      'img',
      'input',
      'link',
      'meta',
      'param',
      'source',
      'track',
      'wbr',
    ]);
    const tagStack: string[] = [];
    const stripped = code
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<!DOCTYPE[^>]*>/gi, '');
    const regex = /<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?(\/?)>/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(stripped)) !== null) {
      const full = m[0];
      const tag = m[1].toLowerCase();
      const selfClosing = m[2] === '/' || voidTags.has(tag);
      if (full.startsWith('</')) {
        if (tagStack.length > 0 && tagStack[tagStack.length - 1] === tag) {
          tagStack.pop();
        }
      } else if (!selfClosing) {
        tagStack.push(tag);
      }
    }
    if (tagStack.length > 0) {
      return {
        ok: false,
        message: `Tag <${tagStack[tagStack.length - 1]}> belum ditutup`,
      };
    }
    return { ok: true, message: `HTML valid · ${lineCount} baris` };
  }

  return { ok: true, message: `${lineCount} baris · ${code.length} karakter` };
}

interface Token {
  text: string;
  cls: string;
}

const TOKEN_PATTERNS: Record<string, RegExp> = {
  html: /(<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9-]*|\/?>|"[^"]*"|'[^']*')/g,
  css: /(\/\*[\s\S]*?\*\/|@[a-zA-Z-]+|#[0-9a-fA-F]{3,8}|"[^"]*"|'[^']*'|[a-z-]+(?=\s*:)|[0-9]+(?:\.[0-9]+)?(?:px|rem|em|%|vh|vw|ms|s)?)/g,
  json: /("(?:\\.|[^"])*"(?=\s*:)|"(?:\\.|[^"])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?)/g,
  code: /(\/\/.*$|\/\*[\s\S]*?\*\/|`(?:\\.|[^`])*`|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\b(?:const|let|var|function|return|if|else|for|while|switch|case|break|import|export|from|type|interface|async|await|try|catch|new|class|true|false|null|undefined)\b|\b\d+(?:\.\d+)?\b)/gm,
};

function classifyToken(token: string, mode: 'html' | 'css' | 'json' | 'code'): string {
  if (mode === 'html') {
    if (token.startsWith('<!--')) return 'text-[#7C766E]';
    if (token.startsWith('<') || token.endsWith('>')) return 'text-[#E38D6D]';
    if (token.startsWith('"') || token.startsWith("'")) return 'text-[#9EC68F]';
    return 'text-[#F4F2ED]';
  }
  if (mode === 'css') {
    if (token.startsWith('/*')) return 'text-[#7C766E]';
    if (token.startsWith('@')) return 'text-[#D6A6EC]';
    if (token.startsWith('#') || token.startsWith('"') || token.startsWith("'")) return 'text-[#9EC68F]';
    if (/^[0-9]/.test(token)) return 'text-[#E5B87B]';
    return 'text-[#8EC2EE]';
  }
  if (mode === 'json') {
    if (token.startsWith('"')) {
      return 'text-[#8EC2EE]';
    }
    if (/^(true|false|null)$/.test(token)) return 'text-[#D6A6EC]';
    return 'text-[#E5B87B]';
  }
  if (token.startsWith('//') || token.startsWith('/*')) return 'text-[#7C766E]';
  if (token.startsWith('"') || token.startsWith("'") || token.startsWith('`')) return 'text-[#9EC68F]';
  if (/^\d/.test(token)) return 'text-[#E5B87B]';
  if (/^(true|false|null|undefined)$/.test(token)) return 'text-[#E38D6D]';
  return 'text-[#D6A6EC]';
}

function tokenizeSyntax(code: string, language: WorkspaceFile['language'] | undefined): Token[] {
  const mode: 'html' | 'css' | 'json' | 'code' =
    language === 'html'
      ? 'html'
      : language === 'css'
      ? 'css'
      : language === 'json'
      ? 'json'
      : 'code';

  if (language === 'markdown' || language === 'text' || code.length > 60000) {
    return [{ text: code, cls: 'text-[#F4F2ED]' }];
  }

  const re = new RegExp(TOKEN_PATTERNS[mode].source, TOKEN_PATTERNS[mode].flags);
  const tokens: Token[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(code)) !== null) {
    if (match.index > lastIdx) {
      tokens.push({ text: code.slice(lastIdx, match.index), cls: 'text-[#F4F2ED]' });
    }
    const val = match[0];
    if (mode === 'json' && val.startsWith('"')) {
      const after = code.slice(re.lastIndex).trimStart();
      tokens.push({
        text: val,
        cls: after.startsWith(':') ? 'text-[#8EC2EE]' : 'text-[#9EC68F]',
      });
    } else {
      tokens.push({ text: val, cls: classifyToken(val, mode) });
    }
    lastIdx = re.lastIndex;
    if (val.length === 0) re.lastIndex++;
  }

  if (lastIdx < code.length) {
    tokens.push({ text: code.slice(lastIdx), cls: 'text-[#F4F2ED]' });
  }
  return tokens;
}

interface WorkspaceCodeEditorProps {
  file: WorkspaceFile | undefined;
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
}

export function WorkspaceCodeEditor({
  file,
  value,
  onChange,
  onSave,
}: WorkspaceCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const preRef = useRef<HTMLPreElement>(null);

  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  const isDirty = file ? value !== file.content : false;
  const lineCount = useMemo(() => Math.max(1, value.split(/\r?\n/).length), [value]);
  const diagnostic = useMemo(
    () => analyzeCodeDiagnostics(value, file?.language),
    [value, file?.language]
  );
  const highlightedTokens = useMemo(
    () => tokenizeSyntax(value, file?.language),
    [value, file?.language]
  );

  const matchIndices = useMemo(() => {
    if (!findQuery) return [];
    const q = findQuery.toLowerCase();
    const hay = value.toLowerCase();
    const hits: number[] = [];
    let pos = 0;
    while (pos < hay.length) {
      const idx = hay.indexOf(q, pos);
      if (idx === -1) break;
      hits.push(idx);
      pos = idx + Math.max(1, q.length);
      if (hits.length >= 500) break;
    }
    return hits;
  }, [value, findQuery]);

  useEffect(() => {
    if (activeMatchIdx >= matchIndices.length) {
      setActiveMatchIdx(0);
    }
  }, [matchIndices.length, activeMatchIdx]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
  };

  const jumpToMatch = (nextIdx: number) => {
    if (matchIndices.length === 0 || !textareaRef.current) return;
    const bounded = ((nextIdx % matchIndices.length) + matchIndices.length) % matchIndices.length;
    setActiveMatchIdx(bounded);
    const start = matchIndices[bounded];
    const end = start + findQuery.length;
    textareaRef.current.focus();
    textareaRef.current.setSelectionRange(start, end);
  };

  const handleReplaceCurrent = () => {
    if (matchIndices.length === 0 || !findQuery) return;
    const idx = matchIndices[activeMatchIdx] ?? matchIndices[0];
    const next = value.slice(0, idx) + replaceQuery + value.slice(idx + findQuery.length);
    onChange(next);
  };

  const handleReplaceAll = () => {
    if (!findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const next = value.replace(new RegExp(escaped, 'gi'), () => replaceQuery);
    onChange(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setFindOpen(true);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = value.slice(0, start) + '  ' + value.slice(end);
      onChange(next);
      window.requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#161513] text-[#F4F2ED]">
      {/* Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/10 text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-pplx-mono text-[#D97757] truncate">{file?.path || 'untitled'}</span>
          {isDirty && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-pplx-mono text-[10px]">
              Belum disimpan
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFindOpen((v) => !v)}
            aria-label="Cari dan ganti di kode"
            title="Cari & Ganti (Ctrl/Cmd+F)"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] transition-colors cursor-pointer ${
              findOpen
                ? 'bg-white/15 text-white'
                : 'text-[#B5B0A6] hover:bg-white/10 hover:text-white'
            }`}
          >
            <Search className="w-3 h-3" />
            <span>Cari</span>
          </button>
          <button
            type="button"
            onClick={onSave}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#C96442] hover:bg-[#B85736] text-white text-[11.5px] font-medium transition-colors cursor-pointer"
          >
            <Check className="w-3 h-3" />
            <span>Simpan &amp; Terapkan</span>
          </button>
        </div>
      </div>

      {/* Find & Replace Bar */}
      {findOpen && (
        <div className="px-3 py-2 border-b border-white/10 bg-[#1E1D1A] flex flex-col gap-1.5 text-[11.5px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#8E8A82] shrink-0" />
            <input
              type="text"
              value={findQuery}
              onChange={(e) => setFindQuery(e.target.value)}
              placeholder="Cari teks…"
              aria-label="Cari teks di kode"
              className="flex-1 min-w-0 px-2 py-1 rounded bg-[#141311] border border-white/15 text-[#F4F2ED] placeholder:text-[#78746C] focus:outline-none focus:border-[#C96442]"
            />
            <span className="font-pplx-mono text-[10.5px] text-[#9B968D] shrink-0 min-w-[36px] text-right tabular-nums">
              {matchIndices.length > 0 ? `${activeMatchIdx + 1}/${matchIndices.length}` : '0'}
            </span>
            <button
              type="button"
              onClick={() => jumpToMatch(activeMatchIdx - 1)}
              disabled={matchIndices.length === 0}
              aria-label="Kecocokan sebelumnya"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-35 cursor-pointer shrink-0"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => jumpToMatch(activeMatchIdx + 1)}
              disabled={matchIndices.length === 0}
              aria-label="Kecocokan berikutnya"
              className="p-1 rounded hover:bg-white/10 disabled:opacity-35 cursor-pointer shrink-0"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              aria-label="Tutup panel cari dan ganti"
              className="p-1 rounded hover:bg-white/10 text-[#9B968D] cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <Replace className="w-3.5 h-3.5 text-[#8E8A82] shrink-0" />
            <input
              type="text"
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Ganti dengan…"
              aria-label="Ganti dengan teks"
              className="flex-1 min-w-0 px-2 py-1 rounded bg-[#141311] border border-white/15 text-[#F4F2ED] placeholder:text-[#78746C] focus:outline-none focus:border-[#C96442]"
            />
            <button
              type="button"
              onClick={handleReplaceCurrent}
              disabled={matchIndices.length === 0}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 disabled:opacity-35 text-[11px] cursor-pointer shrink-0"
            >
              Ganti
            </button>
            <button
              type="button"
              onClick={handleReplaceAll}
              disabled={matchIndices.length === 0}
              className="px-2 py-1 rounded bg-white/10 hover:bg-white/15 disabled:opacity-35 text-[11px] cursor-pointer shrink-0"
            >
              Semua
            </button>
          </div>
        </div>
      )}

      {/* Synchronized Line Numbers + Syntax Overlay + Textarea */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-11 shrink-0 py-3.5 pr-2.5 pl-1 text-right font-pplx-mono text-[11.5px] leading-6 text-[#6D6961] bg-[#121110] border-r border-white/10 select-none overflow-hidden tabular-nums"
        >
          {Array.from({ length: lineCount }, (_, idx) => (
            <div key={idx}>{idx + 1}</div>
          ))}
        </div>

        <div className="flex-1 min-w-0 relative overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 p-3.5 font-pplx-mono text-[12.5px] leading-6 whitespace-pre overflow-hidden pointer-events-none select-none"
          >
            {highlightedTokens.map((tok, i) => (
              <span key={i} className={tok.cls}>
                {tok.text}
              </span>
            ))}
            {value.endsWith('\n') ? ' ' : ''}
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            wrap="off"
            aria-label={`Editor kode ${file?.path || ''}`}
            className="relative z-10 w-full h-full p-3.5 bg-transparent font-pplx-mono text-[12.5px] leading-6 text-transparent caret-[#F4F2ED] selection:bg-blue-500/35 resize-none focus:outline-none overflow-auto whitespace-pre"
          />
        </div>
      </div>

      {/* Diagnostic Footer */}
      <div className="h-7 shrink-0 px-3 border-t border-white/10 bg-[#121110] flex items-center justify-between gap-2 text-[11px] font-pplx-mono">
        <div
          className={`inline-flex items-center gap-1.5 truncate ${
            diagnostic.ok ? 'text-emerald-400' : 'text-amber-300'
          }`}
        >
          {diagnostic.ok ? (
            <CheckCircle2 className="w-3 h-3 shrink-0" />
          ) : (
            <AlertCircle className="w-3 h-3 shrink-0" />
          )}
          <span className="truncate">{diagnostic.message}</span>
        </div>
        <span className="text-[#8E8A82] shrink-0">Ctrl/Cmd+S simpan · Ctrl/Cmd+F cari</span>
      </div>
    </div>
  );
}
