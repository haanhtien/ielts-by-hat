import { getPartGroups, getQuestionTypeMeta } from '../questionTypes.js';
import { isGoogleDriveUrl, resolveDirectDownloadUrl, resolveImageUrl } from './media.js';
import { toRenderableRichHtml } from './richText.js';
import { inferWritingTaskNumber, getCriteriaDefsForTask } from './writingScoring.js';

const CRITERIA_META = {
  GRA: { label: 'Grammar (GRA)', bg: '#fecdd3', border: '#e11d48', text: '#881337' },
  LR: { label: 'Lexical Resource (LR)', bg: '#fef08a', border: '#ca8a04', text: '#713f12' },
  CC: { label: 'Coherence (CC)', bg: '#bfdbfe', border: '#2563eb', text: '#1e3a8a' },
  TR: { label: 'Task Response (TR)', bg: '#e9d5ff', border: '#9333ea', text: '#581c87' },
  BETTER_PHRASING: { label: 'Better Phrasing', bg: '#99f6e4', border: '#0d9488', text: '#115e59' },
  PRAISE: { label: 'Great Expression', bg: '#bbf7d0', border: '#16a34a', text: '#14532d' }
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function nl2br(str) {
  return escapeHtml(str).replace(/\r?\n/g, '<br />');
}

function countWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatDuration(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = (sec || 0) % 60;
  return `${m}m ${s}s`;
}

export function sanitizeFilename(name, fallback = 'IELTS_by_HAT') {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 90);
  return cleaned || fallback;
}

function getExtFromUrl(url, fallbackExt = '') {
  try {
    const pathname = new URL(url, window.location.origin).pathname;
    const match = pathname.match(/(\.[a-z0-9]{2,5})$/i);
    return match ? match[1].toLowerCase() : fallbackExt;
  } catch {
    return fallbackExt;
  }
}

/**
 * Download any remote file (Google Drive / Supabase Storage / local /uploads/) as an actual file download.
 */
export async function downloadRemoteFile(url, preferredFilename) {
  if (!url) return;
  if (isGoogleDriveUrl(url)) {
    const directUrl = resolveDirectDownloadUrl(url);
    const a = document.createElement('a');
    a.href = directUrl;
    a.target = '_blank';
    a.rel = 'noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  const fallbackName = preferredFilename || `download${getExtFromUrl(url, '')}`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
  } catch {
    // Fallback if cross-origin fetch is blocked
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

async function preloadImagesFromHtml(html) {
  const matches = [...String(html || '').matchAll(/<img[^>]+src="([^"]+)"/gi)].map((m) => m[1]);
  if (matches.length === 0) return;
  await Promise.all(
    matches.map(
      (src) =>
        new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          const timer = setTimeout(resolve, 4000);
          img.onload = () => {
            clearTimeout(timer);
            resolve();
          };
          img.onerror = () => {
            clearTimeout(timer);
            resolve();
          };
          img.src = src;
        })
    )
  );
}

async function exportHtmlToPdf(innerHtml, filename) {
  const mod = await import('html2pdf.js');
  const html2pdf = mod.default || mod;

  await preloadImagesFromHtml(innerHtml);

  // Invisible host holds `root` in live DOM so root.clientWidth === 760px,
  // while `root` itself stays normal-flow, opaque, and at left:0 when html2pdf clones it!
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '0';
  host.style.top = '0';
  host.style.width = '760px';
  host.style.opacity = '0';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-9999';
  host.style.overflow = 'hidden';

  const root = document.createElement('div');
  root.style.width = '760px';
  root.style.background = '#ffffff';
  root.style.color = '#0f172a';
  root.style.fontFamily = "'Segoe UI', Roboto, Arial, sans-serif";
  root.style.fontSize = '12.5px';
  root.style.lineHeight = '1.6';
  root.innerHTML = `
    <style>
      .pdf-root { color: #0f172a; font-family: 'Segoe UI', Roboto, Arial, sans-serif; width: 760px; background: #ffffff; }
      .pdf-root * { box-sizing: border-box; }
      .pdf-header {
        display: flex; justify-content: space-between; align-items: flex-start; gap: 14px;
        border-bottom: 2.5px solid #0f2942; padding-bottom: 12px; margin-bottom: 16px;
      }
      .pdf-brand {
        display: inline-block; background: #c8102e; color: #fff; font-weight: 800;
        padding: 3px 9px; border-radius: 5px; font-size: 11px; letter-spacing: 0.06em; margin-bottom: 6px;
      }
      .pdf-title { margin: 0 0 4px 0; font-size: 18px; color: #0f2942; line-height: 1.3; }
      .pdf-meta { font-size: 11.5px; color: #475569; line-height: 1.5; }
      .pdf-score-box {
        background: #0f2942; color: #fff; padding: 10px 16px; border-radius: 9px;
        text-align: center; min-width: 125px; flex-shrink: 0;
      }
      .pdf-score-box.pending { background: #fffbeb; color: #b45309; border: 1px solid #fcd34d; }
      .pdf-section { margin-bottom: 16px; }
      .pdf-section-title {
        font-size: 13.5px; font-weight: 700; color: #0f2942;
        border-left: 4px solid #0f2942; padding: 4px 10px; background: #f1f5f9;
        margin: 0 0 10px 0; border-radius: 0 4px 4px 0; page-break-after: avoid;
      }
      .pdf-card {
        border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 14px;
        background: #ffffff; margin-bottom: 12px;
      }
      .pdf-no-break { page-break-inside: avoid; break-inside: avoid; }
      .pdf-table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
      .pdf-table th {
        background: #0f2942; color: #fff; text-align: left; padding: 7px 8px; font-weight: 600;
      }
      .pdf-table td {
        border-bottom: 1px solid #e2e8f0; padding: 7px 8px; vertical-align: top;
      }
      .pdf-table tr { page-break-inside: avoid; break-inside: avoid; }
      .pdf-badge {
        display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
      }
      .pdf-essay-box {
        border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px;
        background: #ffffff; line-height: 1.85; font-size: 12.5px; white-space: pre-wrap; word-break: break-word;
      }
      .pdf-del { background: #fee2e2; color: #b91c1c; text-decoration: line-through; padding: 1px 2px; border-radius: 3px; }
      .pdf-ins { background: #dcfce7; color: #15803d; font-weight: 700; text-decoration: underline; padding: 1px 3px; border-radius: 3px; }
      .pdf-sup {
        display: inline-block; font-size: 9px; font-weight: 800; color: #fff;
        padding: 0 4px; border-radius: 4px; margin-left: 2px; vertical-align: super; line-height: 1.4;
      }
      .pdf-rich p { margin: 0 0 9px 0; line-height: 1.68; }
      .pdf-rich p:last-child { margin-bottom: 0; }
      .pdf-rich ul, .pdf-rich ol { margin: 0 0 9px 0; padding-left: 20px; }
      .pdf-rich table { width: 100%; border-collapse: collapse; margin: 8px 0; }
      .pdf-rich th, .pdf-rich td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; }
    </style>
    <div class="pdf-root">${innerHtml}</div>
  `;

  host.appendChild(root);
  document.body.appendChild(host);
  try {
    await new Promise((r) => setTimeout(r, 60));
    await html2pdf()
      .set({
        margin: [11, 11, 13, 11],
        filename: filename.endsWith('.pdf') ? filename : `${filename}.pdf`,
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          allowTaint: false,
          logging: false,
          scrollX: 0,
          scrollY: 0,
          windowWidth: 794,
          backgroundColor: '#ffffff'
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'] }
      })
      .from(root)
      .save();
  } finally {
    host.remove();
  }
}

function normalizeWritingAnnotations(essayText, annotations = []) {
  const safeText = String(essayText || '');
  const list = Array.isArray(annotations) ? annotations : [];

  const suggestions = list
    .filter((a) => a && a.kind === 'suggestion')
    .map((s) => ({
      ...s,
      start: Math.max(0, Math.min(safeText.length, Number(s.start) || 0)),
      end: Math.max(0, Math.min(safeText.length, Number(s.end) || 0)),
      suggestedText: String(s.suggestedText ?? '')
    }))
    .filter((s) => s.end > s.start || s.suggestedText.length > 0)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const sugMap = new Map(suggestions.map((s) => [s.id, s]));

  const comments = list
    .filter((a) => {
      if (!a || a.kind === 'suggestion') return false;
      if (a.targetKind === 'ins') {
        const parent = sugMap.get(a.sugId);
        return Boolean(parent && parent.suggestedText.length > 0 && Number(a.insEnd) > Number(a.insStart));
      }
      return true;
    })
    .map((c) => {
      if (c.targetKind === 'ins') {
        const parent = sugMap.get(c.sugId);
        const insStart = Math.max(0, Math.min(parent.suggestedText.length, Number(c.insStart) || 0));
        const insEnd = Math.max(insStart, Math.min(parent.suggestedText.length, Number(c.insEnd) || 0));
        return { ...c, start: parent.end, end: parent.end, insStart, insEnd };
      }
      return {
        ...c,
        start: Math.max(0, Math.min(safeText.length, Number(c.start) || 0)),
        end: Math.max(0, Math.min(safeText.length, Number(c.end) || 0))
      };
    })
    .filter((c) => (c.targetKind === 'ins' ? c.insEnd > c.insStart : c.end > c.start))
    .sort((a, b) => a.start - b.start || (a.insStart || 0) - (b.insStart || 0));

  return { suggestions, comments };
}

function buildRevisedEssayText(essayText, suggestions = []) {
  const safeText = String(essayText || '');
  if (!suggestions.length) return safeText;
  let out = '';
  let cursor = 0;
  for (const s of suggestions) {
    const start = Math.max(cursor, Math.min(safeText.length, s.start));
    const end = Math.max(start, Math.min(safeText.length, s.end));
    out += safeText.slice(cursor, start);
    out += s.suggestedText || '';
    cursor = end;
  }
  out += safeText.slice(cursor);
  return out;
}

function renderMarkedEssayHtml(essayText, annotations = []) {
  const safeText = String(essayText || '');
  const { suggestions, comments } = normalizeWritingAnnotations(safeText, annotations);
  const origComments = comments.filter((c) => c.targetKind !== 'ins');

  if (suggestions.length === 0 && comments.length === 0) {
    return {
      markedHtml: escapeHtml(safeText),
      revisedText: '',
      notesListHtml: ''
    };
  }

  const commentIndexMap = new Map(comments.map((c, idx) => [c.id || idx, idx + 1]));
  const pointSet = new Set([0, safeText.length]);
  suggestions.forEach((s) => {
    pointSet.add(s.start);
    pointSet.add(s.end);
  });
  origComments.forEach((c) => {
    pointSet.add(c.start);
    pointSet.add(c.end);
  });
  const pts = [...pointSet].sort((a, b) => a - b);

  let markedHtml = '';
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const insertsHere = suggestions.filter((s) => s.end === p && s.suggestedText.length > 0);
    for (const sug of insertsHere) {
      const insLen = sug.suggestedText.length;
      const insComms = comments.filter((c) => c.targetKind === 'ins' && c.sugId === sug.id);
      const coveringOrig = origComments.find(
        (c) =>
          (c.start < p && c.end > p) ||
          (sug.end > sug.start && c.start <= sug.start && c.end >= sug.end) ||
          (Array.isArray(c.includeSugIds) && c.includeSugIds.includes(sug.id))
      );

      if (insComms.length === 0) {
        if (coveringOrig) {
          const st = CRITERIA_META[coveringOrig.category || coveringOrig.criterion] || CRITERIA_META.LR;
          markedHtml += `<span class="pdf-ins" style="background:${st.bg};border-bottom:2px solid ${st.border};">${escapeHtml(sug.suggestedText)}</span>`;
        } else {
          markedHtml += `<span class="pdf-ins">${escapeHtml(sug.suggestedText)}</span>`;
        }
      } else {
        const subPtsSet = new Set([0, insLen]);
        insComms.forEach((c) => {
          subPtsSet.add(c.insStart);
          subPtsSet.add(c.insEnd);
        });
        const subPts = [...subPtsSet].sort((a, b) => a - b);
        for (let k = 0; k < subPts.length - 1; k++) {
          const a = subPts[k];
          const b = subPts[k + 1];
          if (b <= a) continue;
          const piece = sug.suggestedText.slice(a, b);
          const cov = insComms.find((c) => c.insStart <= a && c.insEnd >= b) || coveringOrig;
          const ending = insComms.find((c) => c.insEnd === b);
          if (cov) {
            const st = CRITERIA_META[cov.category || cov.criterion] || CRITERIA_META.LR;
            markedHtml += `<span class="pdf-ins" style="background:${st.bg};border-bottom:2px solid ${st.border};">${escapeHtml(piece)}</span>`;
          } else {
            markedHtml += `<span class="pdf-ins">${escapeHtml(piece)}</span>`;
          }
          if (ending) {
            const st = CRITERIA_META[ending.category || ending.criterion] || CRITERIA_META.LR;
            const num = commentIndexMap.get(ending.id) || '';
            markedHtml += `<span class="pdf-sup" style="background:${st.border};">${num}</span>`;
          }
        }
      }
    }
    if (i < pts.length - 1) {
      const nextP = pts[i + 1];
      if (nextP > p) {
        const chunk = safeText.slice(p, nextP);
        const coveringSug = suggestions.find((s) => s.start <= p && s.end >= nextP && s.end > s.start);
        const coveringComment = origComments.find((c) => c.start <= p && c.end >= nextP);
        const endingComment = origComments.find((c) => c.end === nextP);

        let inner = escapeHtml(chunk);
        if (coveringSug) {
          inner = `<span class="pdf-del">${inner}</span>`;
        }
        if (coveringComment) {
          const st = CRITERIA_META[coveringComment.category || coveringComment.criterion] || CRITERIA_META.LR;
          inner = `<span style="background:${st.bg};border-bottom:2px solid ${st.border};padding:1px 1px;border-radius:2px;">${inner}</span>`;
        }
        if (endingComment) {
          const st = CRITERIA_META[endingComment.category || endingComment.criterion] || CRITERIA_META.LR;
          const num = commentIndexMap.get(endingComment.id) || '';
          inner += `<span class="pdf-sup" style="background:${st.border};">${num}</span>`;
        }
        markedHtml += inner;
      }
    }
  }

  const orderedNotes = [...suggestions, ...comments].sort((a, b) => {
    const tup = (card) => {
      const s = Number(card?.start) || 0;
      const e = Number(card?.end) || s;
      if (card?.kind === 'suggestion') return s === e ? [s, 0, 0, e] : [s, 2, 0, e];
      if (card?.targetKind === 'ins') return [s, 1, Number(card.insStart) || 0, Number(card.insEnd) || 0];
      return [s, 2, 1, e];
    };
    const ta = tup(a);
    const tb = tup(b);
    for (let k = 0; k < ta.length; k++) {
      if (ta[k] !== tb[k]) return ta[k] - tb[k];
    }
    return 0;
  });

  const notesItems = orderedNotes.map((item, idx) => {
    if (item.kind === 'suggestion') {
      const orig = safeText.slice(item.start, item.end);
      const actionLabel =
        orig && item.suggestedText ? 'Replace' : item.suggestedText ? 'Insert' : 'Delete';
      return `
        <div class="pdf-no-break" style="border-left:3.5px solid #64748b;background:#f8fafc;padding:7px 10px;border-radius:0 6px 6px 0;margin-bottom:7px;">
          <div style="font-size:11px;font-weight:700;color:#334155;margin-bottom:2px;">
            #${idx + 1} ${actionLabel}:
            ${orig ? `<span class="pdf-del">${escapeHtml(orig)}</span>` : ''}
            ${orig && item.suggestedText ? ' &rarr; ' : ''}
            ${item.suggestedText ? `<span class="pdf-ins">${escapeHtml(item.suggestedText)}</span>` : ''}
          </div>
          ${item.comment ? `<div style="font-size:11.5px;color:#334155;margin-top:3px;">${nl2br(item.comment)}</div>` : ''}
        </div>
      `;
    }
    const st = CRITERIA_META[item.category || item.criterion] || CRITERIA_META.LR;
    const excerpt =
      item.targetKind === 'ins'
        ? item.originalText || ''
        : item.originalText || safeText.slice(item.start, item.end);
    const hlNum = commentIndexMap.get(item.id) || '';
    return `
      <div class="pdf-no-break" style="border-left:3.5px solid ${st.border};background:#f8fafc;padding:7px 10px;border-radius:0 6px 6px 0;margin-bottom:7px;">
        <div style="font-size:11px;font-weight:700;color:${st.text};margin-bottom:3px;">
          #${idx + 1} Highlight${hlNum ? ` [${hlNum}]` : ''} — “${escapeHtml(excerpt)}”
        </div>
        ${item.comment ? `<div style="font-size:11.5px;color:#334155;">${nl2br(item.comment)}</div>` : ''}
      </div>
    `;
  });

  return {
    markedHtml,
    revisedText: suggestions.length > 0 ? buildRevisedEssayText(safeText, suggestions) : '',
    notesListHtml: notesItems.join('')
  };
}

/**
 * Export Student Submission OR Graded/Marked Report as a downloadable PDF.
 */
export async function exportSubmissionPdf(submission, { includeGrading = true } = {}) {
  if (!submission) return;
  const { autoScore, teacherGrade, violations = [], recordings = [], answers = {}, sampleReferences = [] } = submission;
  const displayBand = teacherGrade?.band ?? autoScore?.band ?? null;
  const gradingStatus =
    teacherGrade?.status ||
    (autoScore || teacherGrade?.gradedAt || displayBand !== null ? 'graded' : 'pending');

  const docLabel = includeGrading ? 'GRADED & MARKED REPORT' : 'STUDENT SUBMISSION';
  const modeLabel = submission.mode === 'exam' ? 'Real Exam' : 'Practice Mode';

  let scoreBoxHtml = '';
  if (includeGrading) {
    scoreBoxHtml = `
      <div class="pdf-score-box ${gradingStatus === 'pending' ? 'pending' : ''}">
        <div style="font-size:9.5px;text-transform:uppercase;letter-spacing:0.05em;opacity:0.9;">
          ${gradingStatus === 'pending' ? 'Review Status' : displayBand !== null ? 'IELTS Band Score' : 'Review Status'}
        </div>
        <div style="font-size:${gradingStatus === 'pending' || displayBand === null ? '15px' : '24px'};font-weight:800;margin-top:2px;">
          ${gradingStatus === 'pending' ? 'Pending Review' : displayBand !== null ? Number(displayBand).toFixed(1) : 'Graded'}
        </div>
        ${autoScore ? `<div style="font-size:10.5px;opacity:0.9;">${autoScore.correct} / ${autoScore.total} correct</div>` : ''}
      </div>
    `;
  }

  let bodyHtml = `
    <div class="pdf-header">
      <div>
        <div class="pdf-brand">IELTS by HAT • ${docLabel}</div>
        <h1 class="pdf-title">${escapeHtml(submission.testTitle)}</h1>
        <div class="pdf-meta">
          <strong>Candidate:</strong> ${escapeHtml(submission.studentName)}
          ${submission.studentCode ? ` (${escapeHtml(submission.studentCode)})` : ''}
          &nbsp;|&nbsp; <strong>Skill:</strong> ${escapeHtml(String(submission.skill || '').toUpperCase())}
          &nbsp;|&nbsp; <strong>Mode:</strong> ${modeLabel}<br/>
          <strong>Time Spent:</strong> ${formatDuration(submission.timeSpentSeconds)}
          &nbsp;|&nbsp; <strong>Submitted:</strong> ${escapeHtml(new Date(submission.submittedAt).toLocaleString('en-GB'))}
        </div>
      </div>
      ${scoreBoxHtml}
    </div>
  `;

  // Proctoring summary for Real Exam
  if (includeGrading && submission.mode === 'exam') {
    bodyHtml +=
      violations.length === 0
        ? `<div class="pdf-card pdf-no-break" style="background:#f0fdfa;border-color:#99f6e4;color:#0f766e;font-weight:600;font-size:11.5px;">
            Real Exam Proctoring: No tab-switching or fullscreen violations detected.
           </div>`
        : `<div class="pdf-card pdf-no-break" style="background:#fef2f2;border-color:#fecaca;color:#991b1b;font-size:11.5px;">
            <strong>Real Exam Violations Recorded (${violations.length}):</strong>
            <ul style="margin:5px 0 0 0;padding-left:18px;">
              ${violations.map((v) => `<li>${escapeHtml(v.message)} (${escapeHtml(new Date(v.timestamp).toLocaleTimeString('en-GB'))})</li>`).join('')}
            </ul>
           </div>`;
  }

  // Teacher Evaluation & 4-Criteria Breakdown
  if (includeGrading && (teacherGrade?.feedback || teacherGrade?.criteria)) {
    const critLabels = [
      { key: 'tr', label: 'Task Response (TR)' },
      { key: 'cc', label: 'Coherence (CC)' },
      { key: 'lr', label: 'Lexical Resource (LR)' },
      { key: 'gra', label: 'Grammar (GRA)' }
    ];
    const critCells = teacherGrade?.criteria
      ? critLabels
          .filter((c) => teacherGrade.criteria[c.key] !== null && teacherGrade.criteria[c.key] !== undefined)
          .map(
            (c) => `
              <div style="flex:1;min-width:120px;background:#fff;border:1px solid #bfdbfe;border-radius:6px;padding:7px 10px;text-align:center;">
                <div style="font-size:10px;color:#475569;font-weight:600;">${c.label}</div>
                <div style="font-size:16px;font-weight:800;color:#0f2942;margin-top:2px;">${Number(teacherGrade.criteria[c.key]).toFixed(1)}</div>
              </div>
            `
          )
          .join('')
      : '';

    bodyHtml += `
      <div class="pdf-section pdf-no-break">
        <div class="pdf-section-title">Teacher Evaluation &amp; Feedback</div>
        <div class="pdf-card" style="background:#eff6ff;border-color:#93c5fd;">
          ${critCells ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:${teacherGrade?.feedback ? '10px' : '0'};">${critCells}</div>` : ''}
          ${teacherGrade?.feedback ? `<div style="white-space:pre-wrap;line-height:1.65;">${nl2br(teacherGrade.feedback)}</div>` : ''}
        </div>
      </div>
    `;
  }

  // READING / LISTENING
  if (submission.skill === 'reading' || submission.skill === 'listening') {
    const details = autoScore?.details || [];
    if (details.length > 0) {
      if (includeGrading) {
        bodyHtml += `
          <div class="pdf-section">
            <div class="pdf-section-title">Detailed Answer Key &amp; Results (${autoScore.correct}/${autoScore.total} Correct)</div>
            <table class="pdf-table">
              <thead>
                <tr>
                  <th style="width:48px;">Q#</th>
                  <th>Question</th>
                  <th style="width:130px;">Your Answer</th>
                  <th style="width:130px;">Correct Answer</th>
                  <th style="width:74px;">Result</th>
                </tr>
              </thead>
              <tbody>
                ${details
                  .map(
                    (d) => `
                    <tr>
                      <td><strong>#${escapeHtml(d.number)}</strong></td>
                      <td>
                        <div>${escapeHtml(d.prompt || '')}</div>
                        ${d.explanation ? `<div style="font-size:10.5px;color:#475569;margin-top:3px;"><em>Explanation: ${escapeHtml(d.explanation)}</em></div>` : ''}
                      </td>
                      <td style="font-weight:700;color:${d.isCorrect ? '#0f766e' : '#c8102e'};">${escapeHtml(d.userAnswer || '(Blank)')}</td>
                      <td><strong>${escapeHtml(d.correctAnswer || '')}</strong></td>
                      <td>
                        <span class="pdf-badge" style="background:${d.isCorrect ? '#ccfbf1' : '#fee2e2'};color:${d.isCorrect ? '#0f766e' : '#c8102e'};">
                          ${d.isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      } else {
        bodyHtml += `
          <div class="pdf-section">
            <div class="pdf-section-title">Submitted Answers (${details.length} Questions)</div>
            <table class="pdf-table">
              <thead>
                <tr>
                  <th style="width:54px;">Q#</th>
                  <th>Question</th>
                  <th style="width:180px;">Your Submitted Answer</th>
                </tr>
              </thead>
              <tbody>
                ${details
                  .map(
                    (d) => `
                    <tr>
                      <td><strong>#${escapeHtml(d.number)}</strong></td>
                      <td>${escapeHtml(d.prompt || '')}</td>
                      <td><strong>${escapeHtml(d.userAnswer || '(Blank)')}</strong></td>
                    </tr>
                  `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
      }
    }
  }

  // WRITING
  if (submission.skill === 'writing') {
    const promptList = submission.resources?.writingPrompts || [];
    const orderedIds = [];
    promptList.forEach((p) => {
      if (p?.id && !orderedIds.includes(p.id)) orderedIds.push(p.id);
    });
    (sampleReferences || []).forEach((s) => {
      if (s?.id && !orderedIds.includes(s.id)) orderedIds.push(s.id);
    });
    Object.keys(answers || {}).forEach((k) => {
      if (!orderedIds.includes(k)) orderedIds.push(k);
    });
    const entries = orderedIds.map((taskId) => [taskId, (answers || {})[taskId] ?? '']);
    entries.forEach(([taskId, text], idx) => {
      const promptObj = promptList.find((p) => p.id === taskId);
      const sample = sampleReferences.find((s) => s.id === taskId);
      const taskTitle = promptObj?.title || sample?.title || `Writing Task ${idx + 1}`;
      const essayStr = String(text || '');
      const wc = countWords(essayStr);
      const taskAnns = includeGrading ? teacherGrade?.writingAnnotations?.[taskId] || [] : [];
      const taskFb = includeGrading ? String(teacherGrade?.taskFeedbacks?.[taskId] || '').trim() : '';
      const taskScoreObj = includeGrading ? teacherGrade?.taskScores?.[taskId] || null : null;
      const taskScoreHtml = (() => {
        if (!taskScoreObj) return '';
        const tNum = taskScoreObj.taskNumber || inferWritingTaskNumber(promptObj || sample, taskId, idx);
        const defs = getCriteriaDefsForTask(tNum);
        const cells = taskScoreObj.criteria
          ? defs
              .filter((c) => taskScoreObj.criteria[c.key] !== null && taskScoreObj.criteria[c.key] !== undefined)
              .map(
                (c) => `
                  <div style="flex:1;min-width:110px;background:#fff;border:1px solid #99f6e4;border-radius:6px;padding:6px 8px;text-align:center;">
                    <div style="font-size:10px;color:#475569;font-weight:600;">${escapeHtml(c.label)}</div>
                    <div style="font-size:15px;font-weight:800;color:#0f2942;margin-top:2px;">${Number(taskScoreObj.criteria[c.key]).toFixed(1)}</div>
                  </div>
                `
              )
              .join('')
          : '';
        const hasBand = taskScoreObj.band !== null && taskScoreObj.band !== undefined;
        if (!cells && !hasBand) return '';
        return `
          <div class="pdf-card pdf-no-break" style="margin-top:10px;background:#f0fdfa;border-color:#99f6e4;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:${cells ? '8px' : '0'};">
              <strong style="font-size:11.5px;color:#0f766e;">${escapeHtml(taskTitle)} — Band Score</strong>
              ${hasBand ? `<span style="background:#0f2942;color:#fff;padding:3px 9px;border-radius:6px;font-size:11.5px;font-weight:800;">Task ${tNum} Band: ${Number(taskScoreObj.band).toFixed(1)}</span>` : ''}
            </div>
            ${cells ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">${cells}</div>` : ''}
          </div>
        `;
      })();
      const taskFeedbackHtml = taskFb
        ? `<div class="pdf-card pdf-no-break" style="margin-top:10px;background:#eff6ff;border-color:#93c5fd;">
             <div style="font-size:11.5px;font-weight:700;color:#1e3a8a;margin-bottom:4px;">Teacher Overall Feedback — ${escapeHtml(taskTitle)}:</div>
             <div style="font-size:11.5px;color:#1e293b;white-space:pre-wrap;line-height:1.65;">${nl2br(taskFb)}</div>
           </div>`
        : '';
      const promptBlockHtml =
        promptObj?.prompt || promptObj?.imageUrl
          ? `<div class="pdf-card pdf-no-break" style="background:#f8fafc;border-left:3.5px solid #0f2942;margin-bottom:10px;">
               <div style="font-size:11px;font-weight:700;color:#0f2942;margin-bottom:4px;">Question Prompt:</div>
               ${promptObj.prompt ? `<div class="pdf-rich" style="font-size:11.5px;color:#334155;">${toRenderableRichHtml(promptObj.prompt)}</div>` : ''}
               ${promptObj.imageUrl ? `<div style="margin-top:8px;"><img crossorigin="anonymous" src="${escapeHtml(resolveImageUrl(promptObj.imageUrl))}" style="max-width:100%;max-height:260px;border:1px solid #cbd5e1;border-radius:6px;" /></div>` : ''}
             </div>`
          : '';

      if (includeGrading && taskAnns.length > 0) {
        const { markedHtml, revisedText, notesListHtml } = renderMarkedEssayHtml(essayStr, taskAnns);
        bodyHtml += `
          <div class="pdf-section">
            <div class="pdf-section-title">${escapeHtml(taskTitle)} — Marked Essay (${wc} words)</div>
            ${promptBlockHtml}
            <div style="font-size:10.5px;color:#475569;margin-bottom:6px;">
              Legend: <span class="pdf-del">Deleted text</span> &nbsp; <span class="pdf-ins">Teacher suggestion</span> &nbsp; Highlighted spans correspond to numbered comments below.
            </div>
            <div class="pdf-essay-box">${markedHtml || '<em>(No essay submitted)</em>'}</div>
            ${
              notesListHtml
                ? `<div style="margin-top:10px;"><strong style="display:block;font-size:12px;color:#0f2942;margin-bottom:6px;">Teacher Comments &amp; Suggested Edits:</strong>${notesListHtml}</div>`
                : ''
            }
            ${
              revisedText
                ? `<div style="margin-top:12px;">
                     <strong style="display:block;font-size:12px;color:#0f766e;margin-bottom:5px;">Clean Revised Essay (All Suggestions Applied — ${countWords(revisedText)} words):</strong>
                     <div class="pdf-essay-box" style="background:#f0fdfa;border-color:#99f6e4;">${escapeHtml(revisedText)}</div>
                   </div>`
                : ''
            }
            ${taskScoreHtml}
            ${taskFeedbackHtml}
            ${
              sample?.sampleAnswer
                ? `<div style="margin-top:12px;">
                     <strong style="display:block;font-size:12px;color:#0f2942;margin-bottom:5px;">Teacher Model Answer:</strong>
                     <div class="pdf-essay-box" style="background:#f8fafc;">${escapeHtml(sample.sampleAnswer)}</div>
                   </div>`
                : ''
            }
          </div>
        `;
      } else {
        bodyHtml += `
          <div class="pdf-section">
            <div class="pdf-section-title">${escapeHtml(taskTitle)} (${wc} words)</div>
            ${promptBlockHtml}
            <div class="pdf-essay-box">${essayStr ? escapeHtml(essayStr) : '<em>(No essay submitted)</em>'}</div>
            ${taskScoreHtml}
            ${taskFeedbackHtml}
            ${
              includeGrading && sample?.sampleAnswer
                ? `<div style="margin-top:10px;">
                     <strong style="display:block;font-size:12px;color:#0f2942;margin-bottom:5px;">Teacher Model Answer:</strong>
                     <div class="pdf-essay-box" style="background:#f8fafc;">${escapeHtml(sample.sampleAnswer)}</div>
                   </div>`
                : ''
            }
          </div>
        `;
      }
    });
  }

  // SPEAKING
  if (submission.skill === 'speaking') {
    const notes = Array.isArray(answers?.speakingNotes) ? answers.speakingNotes : [];
    if (notes.length > 0) {
      bodyHtml += `
        <div class="pdf-section">
          <div class="pdf-section-title">Submitted Speaking Take Notes</div>
          ${notes
            .map(
              (n) => `
              <div class="pdf-card pdf-no-break" style="background:#fffdf5;border-color:#fcd34d;">
                <strong style="color:#92400e;">${escapeHtml(n.partTitle)}</strong>
                <div style="margin-top:5px;white-space:pre-wrap;">${nl2br(n.text)}</div>
              </div>
            `
            )
            .join('')}
        </div>
      `;
    }
    bodyHtml += `
      <div class="pdf-section pdf-no-break">
        <div class="pdf-section-title">Submitted Audio Recordings</div>
        <div class="pdf-card">
          ${
            recordings.length === 0
              ? '<em>No audio recordings attached.</em>'
              : `<ul style="margin:0;padding-left:18px;">
                   ${recordings.map((r) => `<li><strong>${escapeHtml(r.partTitle)}</strong> — Duration: ${formatDuration(r.durationSeconds)}</li>`).join('')}
                 </ul>`
          }
        </div>
      </div>
    `;
  }

  const suffix = includeGrading ? 'Graded_Report' : 'Submission';
  const fileName = `${sanitizeFilename(submission.testTitle)}_${sanitizeFilename(submission.studentName)}_${suffix}.pdf`;
  await exportHtmlToPdf(bodyHtml, fileName);
}

/**
 * Download Question Paper PDF:
 *  - If the test has an original uploaded PDF (directPdfUrl or sourcePdfUrl), download it directly.
 *  - Otherwise, generate a clean answer-free printable Question Paper PDF from structured test data.
 */
export async function downloadQuestionPaper(test) {
  if (!test) return;
  const existingPdf = test.directPdfUrl || test.sourcePdfUrl;
  if (existingPdf) {
    await downloadRemoteFile(existingPdf, `${sanitizeFilename(test.title)}_Question_Paper.pdf`);
    return;
  }

  let bodyHtml = `
    <div class="pdf-header">
      <div>
        <div class="pdf-brand">IELTS by HAT • QUESTION PAPER</div>
        <h1 class="pdf-title">${escapeHtml(test.title)}</h1>
        <div class="pdf-meta">
          <strong>Skill:</strong> ${escapeHtml(String(test.skill || '').toUpperCase())}
          &nbsp;|&nbsp; <strong>Duration:</strong> ${escapeHtml(test.durationMinutes || 60)} minutes
          ${test.description ? `<br/>${escapeHtml(test.description)}` : ''}
        </div>
      </div>
    </div>
  `;

  if (test.skill === 'reading' || test.skill === 'listening') {
    (test.parts || []).forEach((part, pIdx) => {
      bodyHtml += `<div class="pdf-section">`;
      bodyHtml += `<div class="pdf-section-title">${escapeHtml(part.title || `Section ${pIdx + 1}`)} ${part.subtitle ? `— ${escapeHtml(part.subtitle)}` : ''}</div>`;

      if (part.passageTitle) {
        bodyHtml += `<h2 style="margin:6px 0 4px 0;font-size:15px;color:#0f2942;">${escapeHtml(part.passageTitle)}</h2>`;
      }
      if (part.passageSubtitle) {
        bodyHtml += `<div style="font-style:italic;color:#475569;margin-bottom:8px;">${escapeHtml(part.passageSubtitle)}</div>`;
      }
      if (part.imageUrl) {
        bodyHtml += `<div style="margin:10px 0;"><img crossorigin="anonymous" src="${escapeHtml(resolveImageUrl(part.imageUrl))}" style="max-width:100%;max-height:360px;border:1px solid #cbd5e1;border-radius:6px;" /></div>`;
      }
      if (part.contextText) {
        bodyHtml += `<div class="pdf-card pdf-rich" style="background:#f8fafc;">${toRenderableRichHtml(part.contextText)}</div>`;
      }
      if (part.passageContent) {
        bodyHtml += `<div class="pdf-card pdf-rich">${toRenderableRichHtml(part.passageContent)}</div>`;
      }

      const groups = getPartGroups(part);
      groups.forEach((group) => {
        const meta = getQuestionTypeMeta(group.type);
        const shared = (group.sharedOptions || []).filter((o) => String(o).trim() !== '');
        bodyHtml += `<div class="pdf-card" style="background:#f8fafc;">`;
        bodyHtml += `<div style="font-weight:700;color:#0f2942;margin-bottom:4px;">${escapeHtml(group.title || meta.shortLabel)}</div>`;
        if (group.instructions) {
          bodyHtml += `<div class="pdf-rich" style="font-size:11.5px;color:#334155;margin-bottom:8px;">${toRenderableRichHtml(group.instructions)}</div>`;
        }
        if (group.contentHeading) {
          bodyHtml += `<div style="font-weight:800;font-size:13px;color:#0f2942;text-align:center;padding:6px 10px;background:#e2e8f0;border-radius:6px;margin-bottom:8px;">${escapeHtml(group.contentHeading)}</div>`;
        }
        if (group.imageUrl) {
          bodyHtml += `<div style="margin:8px 0;"><img crossorigin="anonymous" src="${escapeHtml(resolveImageUrl(group.imageUrl))}" style="max-width:100%;max-height:320px;border:1px solid #cbd5e1;border-radius:6px;" /></div>`;
        }
        if (shared.length > 0 && group.type !== 'matching_information') {
          bodyHtml += `<div style="background:#fff;border:1px solid #94a3b8;border-radius:6px;padding:8px 12px;margin-bottom:8px;">
            ${shared.map((o) => `<div style="margin-bottom:2px;">${escapeHtml(o)}</div>`).join('')}
          </div>`;
        }
        if (group.type === 'summary_completion' && group.summaryText) {
          const renderedSummary = escapeHtml(group.summaryText).replace(
            /\[(\d{1,2})\]/g,
            ' <strong>[$1] ____________</strong> '
          );
          bodyHtml += `<div style="background:#fff;border:1px solid #cbd5e1;border-radius:6px;padding:10px 12px;margin-bottom:8px;line-height:1.8;white-space:pre-wrap;">${renderedSummary}</div>`;
        }
        (group.questions || []).forEach((q) => {
          if (q.sectionHeading) {
            bodyHtml += `<div style="font-weight:700;font-size:12px;color:#0f2942;margin-top:8px;margin-bottom:4px;border-bottom:1px solid #cbd5e1;padding-bottom:2px;">${escapeHtml(q.sectionHeading)}</div>`;
          }
          bodyHtml += `<div class="pdf-no-break" style="margin-bottom:6px;padding:4px 0;">
            <strong>${escapeHtml(q.number)}.</strong> ${escapeHtml(q.prompt || '')}
            ${
              Array.isArray(q.options) && q.options.length > 0 && (group.type === 'mcq' || group.type === 'mcq_multi')
                ? `<div style="padding-left:18px;margin-top:3px;">${q.options.map((o) => `<div>${escapeHtml(o)}</div>`).join('')}</div>`
                : ''
            }
          </div>`;
        });
        bodyHtml += `</div>`;
      });

      bodyHtml += `</div>`;
    });
  } else if (test.skill === 'writing') {
    (test.tasks || []).forEach((task, idx) => {
      bodyHtml += `
        <div class="pdf-section pdf-no-break">
          <div class="pdf-section-title">${escapeHtml(task.title || `Writing Task ${idx + 1}`)} (${escapeHtml(task.suggestedMinutes || 20)} mins • Min ${escapeHtml(task.minWords || 150)} words)</div>
          <div class="pdf-card pdf-rich">
            <div>${toRenderableRichHtml(task.prompt || '')}</div>
            ${task.imageUrl ? `<div style="margin-top:12px;"><img crossorigin="anonymous" src="${escapeHtml(resolveImageUrl(task.imageUrl))}" style="max-width:100%;max-height:380px;border:1px solid #cbd5e1;border-radius:6px;" /></div>` : ''}
          </div>
        </div>
      `;
    });
  } else if (test.skill === 'speaking') {
    (test.speakingParts || []).forEach((sp, idx) => {
      bodyHtml += `
        <div class="pdf-section pdf-no-break">
          <div class="pdf-section-title">${escapeHtml(sp.title || `Part ${idx + 1}`)}</div>
          <div class="pdf-card">
            ${sp.instructions ? `<div style="font-style:italic;color:#475569;margin-bottom:8px;">${escapeHtml(sp.instructions)}</div>` : ''}
            ${
              sp.cueCardTopic
                ? `<div style="border:1.5px solid #0f2942;border-radius:8px;padding:10px 14px;background:#f8fafc;">
                     <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(sp.cueCardTopic)}</div>
                     <ul style="margin:0;padding-left:18px;">
                       ${(sp.cueCardBullets || []).filter(Boolean).map((b) => `<li>${escapeHtml(b)}</li>`).join('')}
                     </ul>
                   </div>`
                : `<ol style="margin:0;padding-left:20px;">
                     ${(sp.questions || []).filter(Boolean).map((q) => `<li style="margin-bottom:4px;">${escapeHtml(q)}</li>`).join('')}
                   </ol>`
            }
          </div>
        </div>
      `;
    });
  }

  await exportHtmlToPdf(bodyHtml, `${sanitizeFilename(test.title)}_Question_Paper.pdf`);
}

/**
 * Download Listening Audio file with a clean filename.
 */
export async function downloadListeningAudio(audioUrl, testTitle) {
  if (!audioUrl) return;
  const ext = getExtFromUrl(audioUrl, '.mp3');
  await downloadRemoteFile(audioUrl, `${sanitizeFilename(testTitle)}_Audio${ext}`);
}

/**
 * Download Listening Transcript:
 *  - If teacher uploaded a transcript file (PDF / DOCX / TXT), download the original file directly.
 *  - Otherwise export the transcript text as a clean PDF.
 */
export async function downloadListeningTranscript({ transcriptUrl, transcriptFileName, transcriptText, testTitle }) {
  if (transcriptUrl) {
    const ext = getExtFromUrl(transcriptUrl, '');
    const name = transcriptFileName || `${sanitizeFilename(testTitle)}_Transcript${ext || '.pdf'}`;
    await downloadRemoteFile(transcriptUrl, name);
    return;
  }
  if (!transcriptText) return;
  const html = `
    <div class="pdf-header">
      <div>
        <div class="pdf-brand">IELTS by HAT • LISTENING TRANSCRIPT</div>
        <h1 class="pdf-title">${escapeHtml(testTitle || 'Listening Test')}</h1>
      </div>
    </div>
    <div class="pdf-card" style="white-space:pre-wrap;line-height:1.8;font-size:12.5px;">${nl2br(transcriptText)}</div>
  `;
  await exportHtmlToPdf(html, `${sanitizeFilename(testTitle)}_Transcript.pdf`);
}
