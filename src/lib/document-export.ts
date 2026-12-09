import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import type { WorkspaceProject } from '../types/perplexity';

export interface ParsedDocSegment {
  kind: 'h1' | 'h2' | 'h3' | 'bullet' | 'paragraph';
  text: string;
}

export function sanitizeDownloadFilename(title: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase() || 'txt';
  const base = (title || 'Lynix_Document')
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, '_')
    .slice(0, 64)
    .replace(/^_+|_+$/g, '');
  return `${base || 'Lynix_Document'}.${cleanExt}`;
}

export function estimateDocumentWordStats(markdown: string): {
  words: number;
  chars: number;
  approxBytesLabel: string;
} {
  const clean = (markdown || '').trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  const chars = clean.length;
  const bytes = Math.max(1024, new Blob([clean]).size * 2 + 6400);
  const approxBytesLabel =
    bytes >= 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return { words, chars, approxBytesLabel };
}

export function extractDocumentLinesFromMarkdown(markdown: string): ParsedDocSegment[] {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  const out: ParsedDocSegment[] = [];
  let paraBuf: string[] = [];

  const flushPara = () => {
    if (paraBuf.length === 0) return;
    const joined = paraBuf.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) out.push({ kind: 'paragraph', text: stripInlineMarkdown(joined) });
    paraBuf = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      continue;
    }
    if (line.startsWith('```')) {
      continue;
    }
    if (line.startsWith('### ')) {
      flushPara();
      out.push({ kind: 'h3', text: stripInlineMarkdown(line.slice(4)) });
      continue;
    }
    if (line.startsWith('## ')) {
      flushPara();
      out.push({ kind: 'h2', text: stripInlineMarkdown(line.slice(3)) });
      continue;
    }
    if (line.startsWith('# ')) {
      flushPara();
      out.push({ kind: 'h1', text: stripInlineMarkdown(line.slice(2)) });
      continue;
    }
    if (/^(?:[-*]|\d+\.)\s+/.test(line)) {
      flushPara();
      const bulletText = line.replace(/^(?:[-*]|\d+\.)\s+/, '');
      out.push({ kind: 'bullet', text: stripInlineMarkdown(bulletText) });
      continue;
    }
    if (line.startsWith('|') && line.endsWith('|')) {
      if (/^\|[\s:-]+\|$/.test(line.replace(/\|/g, '|').replace(/[^|:\-\s]/g, ''))) {
        continue;
      }
      flushPara();
      const cells = line
        .slice(1, -1)
        .split('|')
        .map((c) => stripInlineMarkdown(c.trim()))
        .filter(Boolean);
      if (cells.length > 0) {
        out.push({ kind: 'paragraph', text: cells.join('  ·  ') });
      }
      continue;
    }
    paraBuf.push(line);
  }
  flushPara();
  return out;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildDocxDocumentXml(title: string, markdown: string): string {
  const segments = extractDocumentLinesFromMarkdown(markdown);
  const paragraphsXml: string[] = [];

  const cleanTitle = (title || '').trim();
  const firstSegmentIsSameH1 =
    segments[0]?.kind === 'h1' && segments[0].text.toLowerCase() === cleanTitle.toLowerCase();

  if (cleanTitle && !firstSegmentIsSameH1) {
    paragraphsXml.push(
      `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="36"/><w:color w:val="1F1E1C"/></w:rPr><w:t xml:space="preserve">${escapeXml(
        cleanTitle
      )}</w:t></w:r></w:p>`
    );
  }

  for (const seg of segments) {
    if (seg.kind === 'h1') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="1F1E1C"/></w:rPr><w:t xml:space="preserve">${escapeXml(
          seg.text
        )}</w:t></w:r></w:p>`
      );
    } else if (seg.kind === 'h2') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:spacing w:before="200" w:after="90"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="C96442"/></w:rPr><w:t xml:space="preserve">${escapeXml(
          seg.text
        )}</w:t></w:r></w:p>`
      );
    } else if (seg.kind === 'h3') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:spacing w:before="160" w:after="70"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="23"/><w:color w:val="1F1E1C"/></w:rPr><w:t xml:space="preserve">${escapeXml(
          seg.text
        )}</w:t></w:r></w:p>`
      );
    } else if (seg.kind === 'bullet') {
      paragraphsXml.push(
        `<w:p><w:pPr><w:ind w:left="360"/><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/></w:rPr><w:t xml:space="preserve">• ${escapeXml(
          seg.text
        )}</w:t></w:r></w:p>`
      );
    } else {
      paragraphsXml.push(
        `<w:p><w:pPr><w:spacing w:after="110" w:line="276" w:lineRule="auto"/></w:pPr><w:r><w:rPr><w:sz w:val="22"/><w:color w:val="2D2B28"/></w:rPr><w:t xml:space="preserve">${escapeXml(
          seg.text
        )}</w:t></w:r></w:p>`
      );
    }
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;
}

export async function buildDocxBlob(title: string, markdown: string): Promise<Blob> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );

  zip.file('word/document.xml', buildDocxDocumentXml(title, markdown));

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export function buildPdfBlob(title: string, markdown: string): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxWidth = pageWidth - margin * 2;
  let y = 56;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - margin) {
      doc.addPage();
      y = 54;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(31, 30, 28);
  const titleLines = doc.splitTextToSize(title || "perfelyniX's Document", maxWidth) as string[];
  for (const tl of titleLines) {
    ensureSpace(24);
    doc.text(tl, margin, y);
    y += 22;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(140, 136, 127);
  doc.text(`perfelyniX's Workspace Document · ${new Date().toLocaleDateString('id-ID')}`, margin, y);
  y += 14;
  doc.setDrawColor(218, 214, 204);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  const segments = extractDocumentLinesFromMarkdown(markdown);
  for (const seg of segments) {
    if (seg.kind === 'h1' || seg.kind === 'h2' || seg.kind === 'h3') {
      const size = seg.kind === 'h1' ? 14 : seg.kind === 'h2' ? 12.5 : 11.5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.setTextColor(seg.kind === 'h2' ? 185 : 31, seg.kind === 'h2' ? 84 : 30, seg.kind === 'h2' ? 50 : 28);
      const wrapped = doc.splitTextToSize(seg.text, maxWidth) as string[];
      ensureSpace(wrapped.length * (size + 5) + 8);
      y += 6;
      for (const ln of wrapped) {
        doc.text(ln, margin, y);
        y += size + 5;
      }
      y += 4;
    } else if (seg.kind === 'bullet') {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(45, 43, 40);
      const wrapped = doc.splitTextToSize(`• ${seg.text}`, maxWidth - 14) as string[];
      ensureSpace(wrapped.length * 15 + 4);
      for (const ln of wrapped) {
        doc.text(ln, margin + 10, y);
        y += 15;
      }
      y += 3;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10.5);
      doc.setTextColor(45, 43, 40);
      const wrapped = doc.splitTextToSize(seg.text, maxWidth) as string[];
      ensureSpace(wrapped.length * 15 + 6);
      for (const ln of wrapped) {
        doc.text(ln, margin, y);
        y += 15;
      }
      y += 6;
    }
  }

  return doc.output('blob');
}

export function buildWorkspaceMarkdownFromProject(project: WorkspaceProject): string {
  const safeFiles = Array.isArray(project.files) ? project.files : [];
  const mdFiles = safeFiles.filter((f) => f.language === 'markdown' || f.path.endsWith('.md'));
  if (mdFiles.length > 0) {
    return mdFiles.map((f) => f.content).join('\n\n---\n\n');
  }
  const sections: string[] = [
    `# ${project.name || "perfelyniX's Document"}`,
    project.summary ? `${project.summary}` : '',
    `## File Proyek (${safeFiles.length})`,
    ...safeFiles.map((f) => `### ${f.path} (${f.language})\n\n${f.content.slice(0, 6000)}`),
  ];
  return sections.filter(Boolean).join('\n\n');
}

export function triggerBlobDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
