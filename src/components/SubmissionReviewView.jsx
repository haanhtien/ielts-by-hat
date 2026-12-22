import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  BookOpen,
  Headphones,
  FileText,
  Volume2,
  MessageSquare,
  X,
  Loader2,
  AlertCircle
} from 'lucide-react';
import PdfHighlighterViewer from './PdfHighlighterViewer.jsx';
import HighlightableText from './HighlightableText.jsx';
import WritingAnnotator from './WritingAnnotator.jsx';
import { fetchTestPaper } from '../api.js';
import { getPartGroups, getPartQuestions, extractOptionCode } from '../questionTypes.js';
import { resolveAudioPlaybackUrl, resolveImageUrl } from '../utils/media.js';
import { toRenderableRichHtml } from '../utils/richText.js';
import { inferWritingTaskNumber, getCriteriaDefsForTask } from '../utils/writingScoring.js';

function formatDuration(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = (sec || 0) % 60;
  return `${m}m ${s}s`;
}

function normalizeCodeToken(str) {
  return String(str || '')
    .trim()
    .toUpperCase()
    .replace(/[.\s]+$/g, '');
}

function doesOptionMatchValue(opt, rawValue) {
  const val = String(rawValue || '').trim();
  if (!val) return false;
  const optText = String(opt || '').trim();
  const optCode = normalizeCodeToken(extractOptionCode(optText));
  const valNorm = normalizeCodeToken(val);
  if (optText.toUpperCase() === valNorm || optCode === valNorm) return true;
  // Support multi-select comma/slash/space separated codes like "A, C"
  const parts = val
    .split(/[,/|]+/)
    .map((p) => normalizeCodeToken(extractOptionCode(p)))
    .filter(Boolean);
  if (parts.length > 1 && parts.includes(optCode)) return true;
  // T/F/NG & Y/N/NG shorthand match
  const shortMap = { T: 'TRUE', F: 'FALSE', NG: 'NOT GIVEN', Y: 'YES', N: 'NO' };
  if (shortMap[valNorm] && shortMap[valNorm] === optText.toUpperCase()) return true;
  return false;
}

export default function SubmissionReviewView({ submission, onClose }) {
  const [paper, setPaper] = useState(null);
  const [loadingPaper, setLoadingPaper] = useState(true);
  const [paperError, setPaperError] = useState('');

  const [partIdx, setPartIdx] = useState(0);
  const [taskIdx, setTaskIdx] = useState(0);
  const [answerFilter, setAnswerFilter] = useState('all'); // 'all' | 'correct' | 'wrong'
  const [showTranscript, setShowTranscript] = useState(false);
  const [zoomedImg, setZoomedImg] = useState(null);

  useEffect(() => {
    let active = true;
    setLoadingPaper(true);
    setPaperError('');
    setPartIdx(0);
    setTaskIdx(0);
    setAnswerFilter('all');

    fetchTestPaper(submission.testId)
      .then((data) => {
        if (active) setPaper(data);
      })
      .catch((err) => {
        if (active) setPaperError(err?.message || 'Could not load original test paper.');
      })
      .finally(() => {
        if (active) setLoadingPaper(false);
      });

    return () => {
      active = false;
    };
  }, [submission?.testId]);

  const {
    autoScore,
    teacherGrade,
    answers = {},
    recordings = [],
    sampleReferences = [],
    resources = {}
  } = submission || {};

  const displayMode = paper?.displayMode || resources.displayMode || 'structured';
  const pdfUrl = paper?.directPdfUrl || paper?.sourcePdfUrl || resources.questionPdfUrl || '';
  const isDirectPdf = displayMode === 'pdf_direct' && Boolean(pdfUrl);
  const audioUrl = paper?.audioUrl || resources.audioUrl || '';
  const transcriptText =
    paper?.transcript ||
    resources.transcriptText ||
    (submission.skill === 'listening'
      ? sampleReferences.find((r) => r.id === 'transcript')?.sampleAnswer || ''
      : '');

  const details = useMemo(() => autoScore?.details || [], [autoScore]);

  const detailMap = useMemo(() => {
    const byId = new Map();
    const byNum = new Map();
    details.forEach((d) => {
      if (d?.questionId) byId.set(d.questionId, d);
      if (d?.number !== undefined && d?.number !== null) byNum.set(Number(d.number), d);
    });
    return { byId, byNum };
  }, [details]);

  const getDetail = (q) => detailMap.byId.get(q.id) || detailMap.byNum.get(Number(q.number)) || null;

  const wrongCount = useMemo(() => details.filter((d) => !d.isCorrect).length, [details]);
  const correctCount = useMemo(() => details.filter((d) => d.isCorrect).length, [details]);

  const parts = useMemo(() => (Array.isArray(paper?.parts) ? paper.parts : []), [paper]);
  const currentPart = parts[partIdx] || parts[0] || null;

  const scrollToQuestion = (qId, qNum, targetPartIdx = null, needsDelay = false) => {
    const doScroll = () => {
      const el =
        document.getElementById(`review-q-${qId}`) ||
        document.querySelector(`[data-review-qnum="${qNum}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    if (targetPartIdx !== null && targetPartIdx !== partIdx) {
      setPartIdx(targetPartIdx);
      setTimeout(doScroll, 90);
    } else if (needsDelay) {
      setTimeout(doScroll, 60);
    } else {
      doScroll();
    }
  };

  // Build ordered Writing tasks list
  const writingTasks = useMemo(() => {
    if (submission.skill !== 'writing') return [];
    const srcTasks =
      (Array.isArray(paper?.tasks) && paper.tasks.length > 0 ? paper.tasks : resources.writingPrompts) || [];
    const list = [...srcTasks];
    Object.keys(answers || {}).forEach((id, idx) => {
      if (!list.some((t) => t.id === id)) {
        const sample = sampleReferences.find((s) => s.id === id);
        list.push({
          id,
          title: sample?.title || `Writing Task ${idx + 1}`,
          prompt: '',
          imageUrl: '',
          sampleAnswer: sample?.sampleAnswer || ''
        });
      }
    });
    return list;
  }, [submission.skill, paper, resources.writingPrompts, answers, sampleReferences]);

  // Build Speaking parts list
  const speakingParts = useMemo(() => {
    if (submission.skill !== 'speaking') return [];
    if (Array.isArray(paper?.speakingParts) && paper.speakingParts.length > 0) {
      return paper.speakingParts;
    }
    return [
      { id: 'sp1', partNumber: 1, title: 'Part 1: Introduction & Interview', questions: [] },
      { id: 'sp2', partNumber: 2, title: 'Part 2: Cue Card (Long Turn)', questions: [] },
      { id: 'sp3', partNumber: 3, title: 'Part 3: Two-way Discussion', questions: [] }
    ];
  }, [submission.skill, paper]);

  const displayBand = teacherGrade?.band ?? autoScore?.band ?? null;

  // Render an individual structured question card in review mode
  const renderStructuredQuestion = (q, group, sharedOptions) => {
    const detail = getDetail(q);
    const isCorrect = Boolean(detail?.isCorrect);
    const userVal = detail ? detail.userAnswer : String(answers[q.id] || '').trim();
    const correctVal = detail?.correctAnswer || '';

    if (answerFilter === 'correct' && !isCorrect) return null;
    if (answerFilter === 'wrong' && isCorrect) return null;

    const qType = q.type || group.type || 'fill_blank';
    const options =
      Array.isArray(q.options) && q.options.length > 0
        ? q.options
        : qType === 'tfng'
          ? ['TRUE', 'FALSE', 'NOT GIVEN']
          : qType === 'ynng'
            ? ['YES', 'NO', 'NOT GIVEN']
            : [];

    const borderColor = detail ? (isCorrect ? '#10b981' : '#ef4444') : '#cbd5e1';
    const bgTint = detail ? (isCorrect ? '#f0fdf4' : '#fef2f2') : '#ffffff';

    return (
      <div
        key={q.id}
        id={`review-q-${q.id}`}
        data-review-qnum={q.number}
        style={{
          border: `1.5px solid ${borderColor}`,
          background: bgTint,
          borderRadius: 10,
          padding: '12px 14px',
          marginBottom: 12
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 10,
            marginBottom: 8
          }}
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flex: 1 }}>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: 26,
                height: 24,
                padding: '0 6px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 800,
                background: detail ? (isCorrect ? '#059669' : '#dc2626') : '#0f2942',
                color: '#fff',
                flexShrink: 0
              }}
            >
              {q.number}
            </span>
            <div
              className="rich-content"
              style={{ fontSize: 14, lineHeight: 1.55, color: '#0f172a' }}
              dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(q.prompt || `Question ${q.number}`) }}
            />
          </div>

          {detail && (
            <span
              className={`badge ${isCorrect ? 'badge-practice' : 'badge-exam'}`}
              style={{ flexShrink: 0, fontSize: 11.5 }}
            >
              {isCorrect ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
              {isCorrect ? 'Correct' : 'Incorrect'}
            </span>
          )}
        </div>

        {/* Options highlight for MCQ / TFNG / YNNG */}
        {options.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 10, paddingLeft: 34 }}>
            {options.map((opt, oIdx) => {
              const chosen = doesOptionMatchValue(opt, userVal);
              const isRightOpt = doesOptionMatchValue(opt, correctVal);
              let optBg = '#fff';
              let optBorder = '#e2e8f0';
              let optColor = '#334155';
              if (chosen && isCorrect) {
                optBg = '#dcfce7';
                optBorder = '#16a34a';
                optColor = '#14532d';
              } else if (chosen && !isCorrect) {
                optBg = '#fee2e2';
                optBorder = '#dc2626';
                optColor = '#7f1d1d';
              } else if (!chosen && isRightOpt) {
                optBg = '#ecfdf5';
                optBorder = '#10b981';
                optColor = '#065f46';
              }
              return (
                <div
                  key={oIdx}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 6,
                    border: `1.5px solid ${optBorder}`,
                    background: optBg,
                    color: optColor,
                    fontSize: 13.5,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontWeight: chosen || isRightOpt ? 600 : 400
                  }}
                >
                  <span>{opt}</span>
                  <span style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                    {chosen && isCorrect && '✓ Your answer'}
                    {chosen && !isCorrect && '✗ Your choice'}
                    {!chosen && isRightOpt && '✓ Correct answer'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Answer comparison bar */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
            gap: 8,
            paddingLeft: 34
          }}
        >
          <div
            style={{
              background: '#fff',
              border: `1px solid ${detail ? (isCorrect ? '#86efac' : '#fca5a5') : '#cbd5e1'}`,
              borderRadius: 6,
              padding: '6px 10px',
              fontSize: 13
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
              Your Answer
            </div>
            <div style={{ fontWeight: 700, color: detail ? (isCorrect ? '#047857' : '#b91c1c') : '#0f172a', marginTop: 2 }}>
              {userVal || <span style={{ fontStyle: 'italic', color: '#94a3b8' }}>(Blank)</span>}
            </div>
          </div>

          {correctVal && (
            <div
              style={{
                background: '#fff',
                border: '1px solid #86efac',
                borderRadius: 6,
                padding: '6px 10px',
                fontSize: 13
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>
                Correct Answer
              </div>
              <div style={{ fontWeight: 700, color: '#065f46', marginTop: 2 }}>{correctVal}</div>
            </div>
          )}
        </div>

        {detail?.explanation && (
          <div
            style={{
              marginTop: 8,
              marginLeft: 34,
              padding: '7px 10px',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              borderRadius: 6,
              fontSize: 12.5,
              color: '#78350f',
              lineHeight: 1.5
            }}
          >
            <strong>Explanation:</strong> {detail.explanation}
          </div>
        )}
      </div>
    );
  };

  // Render inline summary completion in review mode
  const renderSummaryReview = (group) => {
    const qByNum = {};
    (group.questions || []).forEach((q) => {
      qByNum[String(q.number)] = q;
    });
    const segments = String(group.summaryText || '').split(/(\[\d{1,2}\])/g);

    return (
      <div
        style={{
          background: '#fff',
          border: '1px solid #cbd5e1',
          borderRadius: 10,
          padding: 16,
          lineHeight: 2.25,
          fontSize: 14.5,
          color: '#0f172a'
        }}
      >
        {group.contentHeading && (
          <div
            style={{
              fontWeight: 800,
              fontSize: 16,
              textAlign: 'center',
              paddingBottom: 8,
              marginBottom: 12,
              borderBottom: '2px solid #cbd5e1',
              color: 'var(--navy)'
            }}
          >
            {group.contentHeading}
          </div>
        )}
        <div>
          {segments.map((seg, idx) => {
            const m = seg.match(/^\[(\d{1,2})\]$/);
            if (!m) {
              return (
                <span key={idx} style={{ whiteSpace: 'pre-wrap' }}>
                  {seg}
                </span>
              );
            }
            const q = qByNum[m[1]];
            if (!q) return <strong key={idx}>{seg}</strong>;
            const detail = getDetail(q);
            const isCorrect = Boolean(detail?.isCorrect);
            const userVal = detail ? detail.userAnswer : String(answers[q.id] || '').trim();
            const correctVal = detail?.correctAnswer || '';

            return (
              <span
                key={idx}
                id={`review-q-${q.id}`}
                data-review-qnum={q.number}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '1px 8px',
                  margin: '0 3px',
                  borderRadius: 6,
                  border: `1.5px solid ${isCorrect ? '#16a34a' : '#dc2626'}`,
                  background: isCorrect ? '#dcfce7' : '#fee2e2',
                  fontSize: 13,
                  lineHeight: 1.5,
                  verticalAlign: 'baseline'
                }}
              >
                <strong style={{ color: isCorrect ? '#15803d' : '#b91c1c' }}>#{q.number}</strong>
                {isCorrect ? (
                  <span style={{ fontWeight: 700, color: '#14532d' }}>✓ {userVal}</span>
                ) : (
                  <>
                    <span style={{ textDecoration: userVal ? 'line-through' : 'none', color: '#991b1b', fontWeight: 600 }}>
                      {userVal || '(Blank)'}
                    </span>
                    {correctVal && (
                      <span style={{ color: '#047857', fontWeight: 800 }}>→ {correctVal}</span>
                    )}
                  </>
                )}
              </span>
            );
          })}
        </div>

        {/* Explanations list for summary questions if any */}
        {(group.questions || []).some((q) => getDetail(q)?.explanation) && (
          <div style={{ marginTop: 14, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
            {(group.questions || []).map((q) => {
              const d = getDetail(q);
              if (!d?.explanation) return null;
              return (
                <div key={q.id} style={{ fontSize: 12.5, color: '#78350f', marginBottom: 4 }}>
                  <strong>Q{q.number} Explanation:</strong> {d.explanation}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Filtered answer details for Direct PDF (or fallback) right panel
  const filteredDetails = useMemo(() => {
    return details.filter((d) => {
      if (answerFilter === 'correct') return d.isCorrect;
      if (answerFilter === 'wrong') return !d.isCorrect;
      return true;
    });
  }, [details, answerFilter]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: '#f1f5f9',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden'
      }}
    >
      {/* TOP REVIEW HEADER BAR */}
      <div
        style={{
          background: '#0f2942',
          color: '#fff',
          padding: '10px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          boxShadow: '0 2px 8px rgba(15, 23, 42, 0.2)',
          flexShrink: 0
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <button
            type="button"
            className="btn btn-sm"
            style={{
              background: 'rgba(255,255,255,0.14)',
              color: '#fff',
              border: '1px solid rgba(255,255,255,0.28)',
              flexShrink: 0
            }}
            onClick={onClose}
          >
            <ArrowLeft size={14} /> Back to Summary
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Review: {submission.testTitle}
            </div>
            <div style={{ fontSize: 11.5, color: '#cbd5e1', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span>{submission.skill.toUpperCase()}</span>
              <span>• {submission.mode === 'exam' ? 'Real Exam' : 'Practice'}</span>
              {displayBand !== null && <span>• Band {Number(displayBand).toFixed(1)}</span>}
              {autoScore && (
                <span style={{ color: '#5eead4', fontWeight: 700 }}>
                  • {autoScore.correct}/{autoScore.total} Correct
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Filter & Listening Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {autoScore && (
            <div style={{ display: 'inline-flex', background: 'rgba(255,255,255,0.12)', borderRadius: 8, padding: 3, gap: 3 }}>
              {[
                { id: 'all', label: `All (${details.length})` },
                { id: 'correct', label: `Correct (${correctCount})` },
                { id: 'wrong', label: `Wrong (${wrongCount})` }
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAnswerFilter(f.id)}
                  style={{
                    border: 'none',
                    borderRadius: 6,
                    padding: '4px 10px',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background:
                      answerFilter === f.id
                        ? f.id === 'correct'
                          ? '#10b981'
                          : f.id === 'wrong'
                            ? '#ef4444'
                            : '#ffffff'
                        : 'transparent',
                    color:
                      answerFilter === f.id
                        ? f.id === 'all'
                          ? '#0f2942'
                          : '#ffffff'
                        : '#e2e8f0'
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {submission.skill === 'listening' && transcriptText && (
            <button
              type="button"
              className="btn btn-sm"
              style={{
                background: showTranscript ? '#0f766e' : 'rgba(255,255,255,0.14)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.28)'
              }}
              onClick={() => setShowTranscript((v) => !v)}
            >
              <FileText size={14} /> {showTranscript ? 'Hide Transcript' : 'Transcript'}
            </button>
          )}
        </div>
      </div>

      {/* LISTENING AUDIO BAR (always accessible while reviewing Listening) */}
      {submission.skill === 'listening' && audioUrl && (
        <div
          style={{
            background: '#ffffff',
            borderBottom: '1px solid #cbd5e1',
            padding: '8px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            flexShrink: 0
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy)', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <Headphones size={15} color="#0f766e" /> Audio Replay:
          </span>
          <audio controls src={resolveAudioPlaybackUrl(audioUrl)} style={{ width: '100%', height: 34 }} />
        </div>
      )}

      {/* MAIN CONTENT BODY */}
      {loadingPaper ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: '#475569' }}>
          <Loader2 size={20} className="spin-icon" /> Loading question paper &amp; your answers...
        </div>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
          {paperError && !isDirectPdf && submission.skill !== 'writing' && (
            <div
              style={{
                background: '#fffbeb',
                borderBottom: '1px solid #fde68a',
                color: '#92400e',
                padding: '8px 18px',
                fontSize: 13,
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}
            >
              <AlertCircle size={15} /> {paperError} Showing saved answer review below.
            </div>
          )}

          {/* ==================== CASE 1: LISTENING / READING — DIRECT PDF ==================== */}
          {(submission.skill === 'listening' || submission.skill === 'reading') && isDirectPdf && (
            <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
              {/* Left Pane: PDF Viewer (plus optional Transcript drawer) */}
              <div style={{ flex: '1.25 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', borderRight: '2px solid #cbd5e1', background: '#e2e8f0' }}>
                {showTranscript && transcriptText ? (
                  <div style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#fff' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <h3 style={{ margin: 0, color: 'var(--navy)' }}>Listening Audio Transcript</h3>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowTranscript(false)}>
                        Back to PDF Paper
                      </button>
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 14.5, color: '#1e293b' }}>
                      {transcriptText}
                    </div>
                  </div>
                ) : (
                  <PdfHighlighterViewer url={pdfUrl} title={submission.testTitle} />
                )}
              </div>

              {/* Right Pane: Graded Answer Sheet */}
              <div style={{ flex: '0.85 1 0', minWidth: 320, overflowY: 'auto', padding: 16, background: '#f8fafc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0, fontSize: 15.5, color: 'var(--navy)' }}>
                    Your Answer Sheet ({filteredDetails.length} / {details.length})
                  </h3>
                </div>

                {filteredDetails.length === 0 ? (
                  <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    {answerFilter === 'wrong'
                      ? 'Great job! No incorrect answers!'
                      : 'No questions match this filter.'}
                  </div>
                ) : (
                  filteredDetails.map((d) => (
                    <div
                      key={d.questionId || d.number}
                      id={`review-q-${d.questionId || d.number}`}
                      data-review-qnum={d.number}
                      style={{
                        border: `1.5px solid ${d.isCorrect ? '#10b981' : '#ef4444'}`,
                        background: d.isCorrect ? '#f0fdf4' : '#fef2f2',
                        borderRadius: 10,
                        padding: '10px 12px',
                        marginBottom: 10
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontWeight: 800, color: 'var(--navy)', fontSize: 14 }}>
                          Question {d.number}
                        </span>
                        <span className={`badge ${d.isCorrect ? 'badge-practice' : 'badge-exam'}`} style={{ fontSize: 11.5 }}>
                          {d.isCorrect ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                          {d.isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <div style={{ background: '#fff', border: `1px solid ${d.isCorrect ? '#86efac' : '#fca5a5'}`, borderRadius: 6, padding: '6px 9px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Your Answer</div>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: d.isCorrect ? '#047857' : '#b91c1c', marginTop: 2 }}>
                            {d.userAnswer || <span style={{ fontStyle: 'italic', color: '#94a3b8' }}>(Blank)</span>}
                          </div>
                        </div>
                        <div style={{ background: '#fff', border: '1px solid #86efac', borderRadius: 6, padding: '6px 9px' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#047857', textTransform: 'uppercase' }}>Correct Answer</div>
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: '#065f46', marginTop: 2 }}>
                            {d.correctAnswer}
                          </div>
                        </div>
                      </div>

                      {d.explanation && (
                        <div style={{ marginTop: 7, fontSize: 12.5, color: '#78350f', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, padding: '6px 9px' }}>
                          <strong>Explanation:</strong> {d.explanation}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ==================== CASE 2: LISTENING / READING — STRUCTURED ==================== */}
          {(submission.skill === 'listening' || submission.skill === 'reading') && !isDirectPdf && (
            <>
              {/* Part Tabs */}
              {parts.length > 1 && (
                <div
                  style={{
                    background: '#fff',
                    borderBottom: '1px solid #cbd5e1',
                    padding: '8px 18px',
                    display: 'flex',
                    gap: 8,
                    flexWrap: 'wrap',
                    flexShrink: 0
                  }}
                >
                  {parts.map((p, idx) => {
                    const pQs = getPartQuestions(p);
                    const pCorrect = pQs.filter((q) => getDetail(q)?.isCorrect).length;
                    return (
                      <button
                        key={p.id || idx}
                        type="button"
                        className={`btn btn-sm ${partIdx === idx ? 'btn-primary' : 'btn-outline'}`}
                        onClick={() => setPartIdx(idx)}
                      >
                        {p.title || `Part ${p.partNumber || idx + 1}`}
                        {pQs.length > 0 && ` (${pCorrect}/${pQs.length})`}
                      </button>
                    );
                  })}
                </div>
              )}

              <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
                {/* Left Pane: Reading Passage OR Listening Context/Transcript */}
                {(submission.skill === 'reading' ||
                  currentPart?.passageContent ||
                  currentPart?.imageUrl ||
                  (submission.skill === 'listening' && transcriptText)) && (
                  <div
                    style={{
                      flex: '1.05 1 0',
                      minWidth: 0,
                      overflowY: 'auto',
                      padding: 22,
                      background: '#ffffff',
                      borderRight: '2px solid #cbd5e1'
                    }}
                  >
                    {showTranscript && transcriptText ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                          <h3 style={{ margin: 0, color: 'var(--navy)' }}>Listening Audio Transcript</h3>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowTranscript(false)}>
                            Close Transcript
                          </button>
                        </div>
                        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 14.5, color: '#1e293b' }}>
                          {transcriptText}
                        </div>
                      </>
                    ) : currentPart ? (
                      <>
                        {currentPart.passageTitle && (
                          <h2 className="passage-title" style={{ marginTop: 0 }}>{currentPart.passageTitle}</h2>
                        )}
                        {currentPart.passageSubtitle && (
                          <p className="passage-subtitle">{currentPart.passageSubtitle}</p>
                        )}
                        {currentPart.imageUrl && (
                          <div
                            style={{ marginBottom: 14, cursor: 'zoom-in' }}
                            onClick={() => setZoomedImg(resolveImageUrl(currentPart.imageUrl))}
                          >
                            <img
                              src={resolveImageUrl(currentPart.imageUrl)}
                              alt="Visual"
                              style={{ width: '100%', borderRadius: 8, border: '1px solid #cbd5e1' }}
                            />
                          </div>
                        )}
                        {currentPart.passageContent ? (
                          <HighlightableText resetKey={currentPart.id} content={currentPart.passageContent} />
                        ) : submission.skill === 'listening' && transcriptText ? (
                          <>
                            <h3 style={{ margin: '0 0 10px 0', color: 'var(--navy)', fontSize: 15.5 }}>
                              Listening Audio Transcript
                            </h3>
                            <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 14, color: '#334155' }}>
                              {transcriptText}
                            </div>
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                )}

                {/* Right Pane: Questions + Student Answers + Correct Answers */}
                <div style={{ flex: '1 1 0', minWidth: 320, overflowY: 'auto', padding: 20, background: '#f8fafc' }}>
                  {currentPart ? (
                    getPartGroups(currentPart).map((group, gIdx) => {
                      const sharedOptions = Array.isArray(group.sharedOptions) ? group.sharedOptions.filter(Boolean) : [];
                      const hasInlineSummary =
                        group.type === 'summary_completion' && Boolean(String(group.summaryText || '').trim());

                      const groupQuestions = group.questions || [];
                      const visibleGroupQs = groupQuestions.filter((q) => {
                        const d = getDetail(q);
                        if (answerFilter === 'correct') return Boolean(d?.isCorrect);
                        if (answerFilter === 'wrong') return !d?.isCorrect;
                        return true;
                      });

                      if (!hasInlineSummary && visibleGroupQs.length === 0) return null;

                      return (
                        <div key={group.id || gIdx} style={{ marginBottom: 24 }}>
                          <div
                            style={{
                              background: '#e2e8f0',
                              borderLeft: '4px solid #0f2942',
                              borderRadius: '0 8px 8px 0',
                              padding: '10px 14px',
                              marginBottom: 12
                            }}
                          >
                            <div style={{ fontWeight: 800, color: 'var(--navy)', fontSize: 14.5 }}>
                              {group.heading || `Questions`}
                            </div>
                            {group.instructions && (
                              <div
                                className="rich-content"
                                style={{ marginTop: 4, fontSize: 13, color: '#334155', lineHeight: 1.5 }}
                                dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(group.instructions) }}
                              />
                            )}
                          </div>

                          {group.imageUrl && (
                            <div
                              style={{ marginBottom: 12, cursor: 'zoom-in', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, overflow: 'hidden' }}
                              onClick={() => setZoomedImg(resolveImageUrl(group.imageUrl))}
                            >
                              <img
                                src={resolveImageUrl(group.imageUrl)}
                                alt="Question diagram"
                                style={{ width: '100%', maxHeight: 300, objectFit: 'contain', display: 'block' }}
                              />
                            </div>
                          )}

                          {sharedOptions.length > 0 && group.type !== 'matching_information' && (
                            <div
                              style={{
                                border: '1px solid #94a3b8',
                                borderRadius: 8,
                                padding: '10px 14px',
                                marginBottom: 12,
                                background: '#ffffff',
                                fontSize: 13.5,
                                lineHeight: 1.55
                              }}
                            >
                              <div style={{ fontWeight: 700, fontSize: 12, textTransform: 'uppercase', color: '#475569', marginBottom: 6 }}>
                                {group.type === 'matching_headings'
                                  ? 'List of Headings'
                                  : group.type === 'matching_sentence_endings'
                                    ? 'List of Sentence Endings'
                                    : group.type === 'summary_completion'
                                      ? 'Word Box'
                                      : 'List of Options'}
                              </div>
                              {sharedOptions.map((opt, idx) => (
                                <div key={idx}>{opt}</div>
                              ))}
                            </div>
                          )}

                          {group.contentHeading && !hasInlineSummary && (
                            <div
                              style={{
                                background: '#0f2942',
                                color: '#fff',
                                padding: '8px 12px',
                                borderRadius: 8,
                                fontWeight: 800,
                                textAlign: 'center',
                                marginBottom: 10
                              }}
                            >
                              {group.contentHeading}
                            </div>
                          )}

                          {hasInlineSummary
                            ? renderSummaryReview(group)
                            : groupQuestions.map((q) => (
                                <React.Fragment key={q.id}>
                                  {q.sectionHeading && (
                                    <div
                                      style={{
                                        fontWeight: 700,
                                        color: 'var(--navy)',
                                        padding: '5px 8px',
                                        marginTop: 10,
                                        marginBottom: 8,
                                        borderBottom: '2px solid #cbd5e1',
                                        background: 'rgba(15, 41, 66, 0.04)'
                                      }}
                                    >
                                      {q.sectionHeading}
                                    </div>
                                  )}
                                  {renderStructuredQuestion(q, group, sharedOptions)}
                                </React.Fragment>
                              ))}
                        </div>
                      );
                    })
                  ) : (
                    /* Fallback when paper wasn't found */
                    filteredDetails.map((d) => (
                      <div
                        key={d.questionId || d.number}
                        style={{
                          border: `1.5px solid ${d.isCorrect ? '#10b981' : '#ef4444'}`,
                          background: d.isCorrect ? '#f0fdf4' : '#fef2f2',
                          borderRadius: 10,
                          padding: '10px 12px',
                          marginBottom: 10
                        }}
                      >
                        <strong>#{d.number}</strong> — {d.prompt}
                        <div style={{ marginTop: 6, fontSize: 13 }}>
                          Your Answer: <strong>{d.userAnswer || '(Blank)'}</strong> • Correct: <strong>{d.correctAnswer}</strong>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {/* ==================== CASE 3: WRITING REVIEW ==================== */}
          {submission.skill === 'writing' && (
            <>
              {writingTasks.length > 1 && (
                <div style={{ background: '#fff', borderBottom: '1px solid #cbd5e1', padding: '8px 18px', display: 'flex', gap: 8, flexShrink: 0 }}>
                  {writingTasks.map((t, idx) => (
                    <button
                      key={t.id || idx}
                      type="button"
                      className={`btn btn-sm ${taskIdx === idx ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setTaskIdx(idx)}
                    >
                      {t.title || `Task ${idx + 1}`}
                    </button>
                  ))}
                </div>
              )}

              {(() => {
                const activeTask = writingTasks[taskIdx] || writingTasks[0];
                if (!activeTask) {
                  return <div style={{ padding: 24, color: 'var(--text-muted)' }}>No writing tasks found.</div>;
                }
                const essay = String((answers || {})[activeTask.id] || '');
                const taskAnns = teacherGrade?.writingAnnotations?.[activeTask.id] || [];
                const sample =
                  activeTask.sampleAnswer ||
                  sampleReferences.find((s) => s.id === activeTask.id)?.sampleAnswer ||
                  '';

                return (
                  <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
                    {/* Left: Writing Prompt or Direct PDF */}
                    <div style={{ flex: '0.95 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', borderRight: '2px solid #cbd5e1', background: '#fff' }}>
                      {isDirectPdf ? (
                        <PdfHighlighterViewer url={pdfUrl} title={submission.testTitle} />
                      ) : (
                        <div style={{ flex: 1, overflowY: 'auto', padding: 22 }}>
                          <h3 style={{ margin: '0 0 10px 0', color: 'var(--navy)' }}>{activeTask.title}</h3>
                          {activeTask.prompt ? (
                            <div
                              className="rich-content"
                              style={{ fontSize: 14.5, lineHeight: 1.7, color: '#1e293b' }}
                              dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(activeTask.prompt) }}
                            />
                          ) : (
                            <p style={{ color: 'var(--text-muted)' }}>No prompt text attached.</p>
                          )}
                          {activeTask.imageUrl && (
                            <div
                              style={{ marginTop: 14, cursor: 'zoom-in' }}
                              onClick={() => setZoomedImg(resolveImageUrl(activeTask.imageUrl))}
                            >
                              <img
                                src={resolveImageUrl(activeTask.imageUrl)}
                                alt="Writing chart"
                                style={{ maxWidth: '100%', borderRadius: 8, border: '1px solid #cbd5e1', display: 'block' }}
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right: Student Essay + Teacher Annotations & Feedback */}
                    <div style={{ flex: '1.15 1 0', minWidth: 340, overflowY: 'auto', padding: 20, background: '#f8fafc' }}>
                      <WritingAnnotator
                        title={activeTask.title || 'Submitted Essay'}
                        essayText={essay}
                        annotations={taskAnns}
                        editable={false}
                      />

                      {(() => {
                        const tScore = teacherGrade?.taskScores?.[activeTask.id];
                        if (!tScore) return null;
                        const taskNum = tScore.taskNumber || inferWritingTaskNumber(activeTask, activeTask.id, taskIdx);
                        const critDefs = getCriteriaDefsForTask(taskNum);
                        const hasCrit =
                          tScore.criteria &&
                          critDefs.some((c) => tScore.criteria[c.key] !== null && tScore.criteria[c.key] !== undefined);
                        if (!hasCrit && (tScore.band === null || tScore.band === undefined)) return null;
                        return (
                          <div
                            style={{
                              marginBottom: 14,
                              padding: '12px 14px',
                              background: '#f0fdfa',
                              border: '1px solid #99f6e4',
                              borderRadius: 8
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: hasCrit ? 8 : 0 }}>
                              <strong style={{ fontSize: 13.5, color: '#0f766e' }}>
                                {activeTask.title} — Band Score
                              </strong>
                              {tScore.band !== null && tScore.band !== undefined && (
                                <span className="badge" style={{ background: '#0f2942', color: '#fff', padding: '4px 10px' }}>
                                  Band {Number(tScore.band).toFixed(1)}
                                </span>
                              )}
                            </div>
                            {hasCrit && (
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                                {critDefs.map((c) => {
                                  const val = tScore.criteria[c.key];
                                  if (val === null || val === undefined) return null;
                                  return (
                                    <div key={c.key} style={{ background: '#fff', border: '1px solid #99f6e4', borderRadius: 6, padding: '6px 8px', textAlign: 'center' }}>
                                      <div style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>{c.label}</div>
                                      <div style={{ fontSize: 17, fontWeight: 800, color: '#0f2942', marginTop: 2 }}>{Number(val).toFixed(1)}</div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {teacherGrade?.taskFeedbacks?.[activeTask.id]?.trim() && (
                        <div
                          style={{
                            marginBottom: 14,
                            padding: '12px 14px',
                            background: '#eff6ff',
                            border: '1px solid #93c5fd',
                            borderRadius: 8
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                            <MessageSquare size={15} /> Teacher Feedback — {activeTask.title}
                          </div>
                          <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, fontSize: 13.5, color: '#1e293b' }}>
                            {teacherGrade.taskFeedbacks[activeTask.id]}
                          </div>
                        </div>
                      )}

                      {sample && (
                        <details style={{ marginTop: 10, background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: 8, padding: '10px 14px' }}>
                          <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#0f766e', fontSize: 13.5 }}>
                            View Teacher Model Answer
                          </summary>
                          <div style={{ marginTop: 8, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 13.5, color: '#1e293b' }}>
                            {sample}
                          </div>
                        </details>
                      )}
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {/* ==================== CASE 4: SPEAKING REVIEW ==================== */}
          {submission.skill === 'speaking' && (
            <>
              {speakingParts.length > 1 && (
                <div style={{ background: '#fff', borderBottom: '1px solid #cbd5e1', padding: '8px 18px', display: 'flex', gap: 8, flexShrink: 0 }}>
                  {speakingParts.map((sp, idx) => (
                    <button
                      key={sp.id || idx}
                      type="button"
                      className={`btn btn-sm ${partIdx === idx ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setPartIdx(idx)}
                    >
                      {sp.title || `Part ${sp.partNumber || idx + 1}`}
                    </button>
                  ))}
                </div>
              )}

              {(() => {
                const sp = speakingParts[partIdx] || speakingParts[0];
                const partRecs = recordings.filter(
                  (r) =>
                    r.partId === sp?.id ||
                    (sp?.partNumber && String(r.partTitle || '').toLowerCase().includes(`part ${sp.partNumber}`))
                );
                const partNote = Array.isArray(answers?.speakingNotes)
                  ? answers.speakingNotes.find(
                      (n) =>
                        n.partId === sp?.id ||
                        (sp?.partNumber && String(n.partTitle || '').toLowerCase().includes(`part ${sp.partNumber}`))
                    )
                  : null;

                return (
                  <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
                    {/* Left: Speaking Prompt / PDF */}
                    <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', flexDirection: 'column', borderRight: '2px solid #cbd5e1', background: '#fff' }}>
                      {isDirectPdf ? (
                        <PdfHighlighterViewer url={pdfUrl} title={submission.testTitle} />
                      ) : (
                        <div style={{ flex: 1, overflowY: 'auto', padding: 22 }}>
                          <h3 style={{ margin: '0 0 10px 0', color: 'var(--navy)' }}>{sp?.title}</h3>
                          {sp?.instructions && (
                            <p style={{ color: 'var(--text-muted)', fontSize: 13.5 }}>{sp.instructions}</p>
                          )}
                          {sp?.cueCardTopic && (
                            <div className="cue-card" style={{ marginTop: 12 }}>
                              <h3>CUE CARD — {sp.cueCardTopic}</h3>
                              <p style={{ margin: '0 0 8px 0', fontSize: 14, fontWeight: 600 }}>You should say:</p>
                              <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.7 }}>
                                {(sp.cueCardBullets || []).map((b, i) => (
                                  <li key={i}>{b}</li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {(sp?.questions || []).length > 0 && (
                            <div style={{ marginTop: 14 }}>
                              <h4 style={{ margin: '0 0 8px 0', color: 'var(--navy)' }}>Examiner Questions:</h4>
                              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.85, fontSize: 14.5 }}>
                                {sp.questions.map((q, i) => (
                                  <li key={i}>{q}</li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Right: Recordings & Notes */}
                    <div style={{ flex: '1 1 0', minWidth: 320, overflowY: 'auto', padding: 20, background: '#f8fafc' }}>
                      <div className="card card-pad" style={{ marginBottom: 16 }}>
                        <h4 style={{ margin: '0 0 10px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Volume2 size={16} /> Your Audio Recording
                        </h4>
                        {partRecs.length === 0 ? (
                          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13.5 }}>
                            No recording submitted for this part.
                          </p>
                        ) : (
                          partRecs.map((r, i) => (
                            <div key={i} style={{ marginBottom: 10 }}>
                              <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>
                                {r.partTitle} ({formatDuration(r.durationSeconds)})
                              </div>
                              <audio controls src={r.audioUrl} style={{ width: '100%' }} />
                            </div>
                          ))
                        )}
                      </div>

                      {partNote?.text && (
                        <div className="card card-pad" style={{ marginBottom: 16, background: '#fffdf5', borderColor: '#fcd34d' }}>
                          <h4 style={{ margin: '0 0 8px 0', color: '#92400e' }}>Your Take Notes</h4>
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.65 }}>{partNote.text}</div>
                        </div>
                      )}

                      {teacherGrade?.feedback && (
                        <div className="card card-pad" style={{ background: '#eff6ff', borderColor: '#93c5fd' }}>
                          <h4 style={{ margin: '0 0 8px 0', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 6 }}>
                            <MessageSquare size={15} /> Teacher Feedback
                          </h4>
                          <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5, lineHeight: 1.65 }}>
                            {teacherGrade.feedback}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </>
          )}

          {/* BOTTOM QUICK-JUMP QUESTION STRIP (for Listening / Reading) */}
          {(submission.skill === 'listening' || submission.skill === 'reading') && details.length > 0 && (
            <div
              style={{
                background: '#ffffff',
                borderTop: '1px solid #cbd5e1',
                padding: '8px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                overflowX: 'auto',
                flexShrink: 0
              }}
            >
              <span style={{ fontSize: 11.5, fontWeight: 700, color: '#64748b', marginRight: 4, whiteSpace: 'nowrap' }}>
                Jump to Q#:
              </span>
              {details.map((d) => {
                // Find which part owns this question in structured mode
                let targetPart = null;
                if (!isDirectPdf && parts.length > 1) {
                  const foundIdx = parts.findIndex((p) =>
                    getPartQuestions(p).some((q) => q.id === d.questionId || Number(q.number) === Number(d.number))
                  );
                  if (foundIdx >= 0) targetPart = foundIdx;
                }
                return (
                  <button
                    key={d.questionId || d.number}
                    type="button"
                    title={`Q${d.number}: ${d.isCorrect ? 'Correct' : `Incorrect (Your: ${d.userAnswer || 'Blank'} | Key: ${d.correctAnswer})`}`}
                    onClick={() => {
                      const resetFilter =
                        answerFilter !== 'all' &&
                        ((answerFilter === 'correct' && !d.isCorrect) || (answerFilter === 'wrong' && d.isCorrect));
                      if (resetFilter) setAnswerFilter('all');
                      scrollToQuestion(d.questionId || d.number, d.number, targetPart, resetFilter);
                    }}
                    style={{
                      minWidth: 28,
                      height: 26,
                      padding: '0 6px',
                      borderRadius: 6,
                      border: `1.5px solid ${d.isCorrect ? '#10b981' : '#ef4444'}`,
                      background: d.isCorrect ? '#dcfce7' : '#fee2e2',
                      color: d.isCorrect ? '#065f46' : '#991b1b',
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                  >
                    {d.number}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Image Zoom Lightbox */}
      {zoomedImg && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 120 }}
          onClick={() => setZoomedImg(null)}
        >
          <div style={{ position: 'relative', maxWidth: '92vw', maxHeight: '90vh' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ position: 'absolute', top: -14, right: -14, background: '#0f2942', color: '#fff', borderRadius: '50%', width: 32, height: 32, padding: 0 }}
              onClick={() => setZoomedImg(null)}
            >
              <X size={16} />
            </button>
            <img
              src={zoomedImg}
              alt="Zoomed visual"
              style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: 8, background: '#fff', display: 'block' }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
