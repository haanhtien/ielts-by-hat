import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  ArrowLeft,
  ShieldAlert,
  Award,
  Clock,
  MessageSquare,
  Volume2,
  Download,
  FileDown,
  FileText,
  Headphones,
  BookOpen
} from 'lucide-react';
import WritingAnnotator from './WritingAnnotator.jsx';
import SubmissionReviewView from './SubmissionReviewView.jsx';
import { fetchTestPaper } from '../api.js';
import { resolveAudioPlaybackUrl, resolveImageUrl, resolvePdfEmbedUrl } from '../utils/media.js';
import { toRenderableRichHtml } from '../utils/richText.js';
import {
  inferWritingTaskNumber,
  getCriteriaDefsForTask,
  computeOverallWritingBand
} from '../utils/writingScoring.js';
import {
  exportSubmissionPdf,
  downloadQuestionPaper,
  downloadListeningAudio,
  downloadListeningTranscript,
  downloadRemoteFile,
  sanitizeFilename
} from '../utils/exportPdf.js';

function formatDuration(sec) {
  const m = Math.floor((sec || 0) / 60);
  const s = (sec || 0) % 60;
  return `${m}m ${s}s`;
}

export default function SubmissionResultView({ submission, onBack }) {
  const [busyAction, setBusyAction] = useState('');
  const [exportErr, setExportErr] = useState('');
  const [showReviewMode, setShowReviewMode] = useState(false);

  if (!submission) return null;
  if (showReviewMode) {
    return <SubmissionReviewView submission={submission} onClose={() => setShowReviewMode(false)} />;
  }
  const {
    autoScore,
    teacherGrade,
    violations = [],
    recordings = [],
    answers = {},
    sampleReferences = [],
    resources = {}
  } = submission;
  const displayBand = teacherGrade?.band ?? autoScore?.band ?? null;
  const gradingStatus =
    teacherGrade?.status ||
    (autoScore || teacherGrade?.gradedAt || displayBand !== null ? 'graded' : 'pending');

  const hasWritingAnnotations =
    teacherGrade?.writingAnnotations &&
    Object.values(teacherGrade.writingAnnotations).some((arr) => Array.isArray(arr) && arr.length > 0);
  const hasTaskFeedbacks =
    teacherGrade?.taskFeedbacks &&
    Object.values(teacherGrade.taskFeedbacks).some((v) => String(v || '').trim().length > 0);
  const hasTaskScores =
    teacherGrade?.taskScores &&
    Object.values(teacherGrade.taskScores).some(
      (ts) => ts && (ts.band !== null && ts.band !== undefined || (ts.criteria && Object.values(ts.criteria).some((v) => v !== null && v !== undefined)))
    );
  const hasGradingOrMarks =
    gradingStatus === 'graded' ||
    Boolean(autoScore) ||
    displayBand !== null ||
    Boolean(teacherGrade?.feedback) ||
    Boolean(hasTaskFeedbacks) ||
    Boolean(hasTaskScores) ||
    Boolean(hasWritingAnnotations);

  const fallbackTranscriptText =
    resources.transcriptText ||
    (submission.skill === 'listening'
      ? sampleReferences.find((r) => r.id === 'transcript')?.sampleAnswer || ''
      : '');
  const hasTranscript = Boolean(resources.transcriptUrl || fallbackTranscriptText);

  const runAction = async (key, fn) => {
    setExportErr('');
    setBusyAction(key);
    try {
      await fn();
    } catch (err) {
      setExportErr(err?.message || 'Download failed. Please try again.');
    } finally {
      setBusyAction('');
    }
  };

  const handleDownloadPaper = () =>
    runAction('paper', async () => {
      if (resources.questionPdfUrl) {
        await downloadRemoteFile(
          resources.questionPdfUrl,
          `${sanitizeFilename(submission.testTitle)}_Question_Paper.pdf`
        );
        return;
      }
      const paper = await fetchTestPaper(submission.testId);
      await downloadQuestionPaper(paper);
    });

  return (
    <div className="container">
      <button type="button" className="btn btn-outline btn-sm" onClick={onBack} style={{ marginBottom: 16 }}>
        <ArrowLeft size={15} /> Back to Dashboard
      </button>

      {/* Summary Banner */}
      <div className="card card-pad" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <span className="badge badge-neutral">{submission.skill.toUpperCase()}</span>
              <span className={`badge ${submission.mode === 'exam' ? 'badge-exam' : 'badge-practice'}`}>
                {submission.mode === 'exam' ? 'Real Exam' : 'Practice'}
              </span>
              {submission.autoSubmitted && (
                <span className="badge badge-warn">
                  Auto-submitted ({submission.autoSubmitReason === 'violations' ? 'Tab-switch violations' : 'Time expired'})
                </span>
              )}
            </div>
            <h2 style={{ margin: '0 0 6px 0', color: 'var(--navy)' }}>{submission.testTitle}</h2>
            <div style={{ fontSize: 13.5, color: 'var(--text-muted)', display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <span>Candidate: <strong>{submission.studentName}</strong></span>
              <span><Clock size={13} style={{ verticalAlign: 'middle' }} /> Time spent: {formatDuration(submission.timeSpentSeconds)}</span>
              <span>Submitted: {new Date(submission.submittedAt).toLocaleString('en-GB')}</span>
            </div>
          </div>

          <div
            style={{
              background:
                gradingStatus === 'pending'
                  ? '#fffbeb'
                  : displayBand !== null
                    ? '#0f2942'
                    : '#0f766e',
              color: gradingStatus === 'pending' ? '#b45309' : '#fff',
              border: gradingStatus === 'pending' ? '1px solid #fcd34d' : 'none',
              padding: '14px 22px',
              borderRadius: 12,
              textAlign: 'center',
              minWidth: 160
            }}
          >
            <div style={{ fontSize: 12, opacity: 0.88, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {gradingStatus === 'pending'
                ? 'Review Status'
                : displayBand !== null
                  ? 'IELTS Band Score'
                  : 'Review Status'}
            </div>
            <div style={{ fontSize: gradingStatus === 'pending' || displayBand === null ? 22 : 30, fontWeight: 800, marginTop: 4 }}>
              {gradingStatus === 'pending'
                ? 'Pending Review'
                : displayBand !== null
                  ? Number(displayBand).toFixed(1)
                  : 'Graded ✓'}
            </div>
            {autoScore && (
              <div style={{ fontSize: 12, opacity: 0.9 }}>
                {autoScore.correct} / {autoScore.total} correct
              </div>
            )}
          </div>
        </div>

        {/* Downloads & PDF Export Action Bar */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid var(--border)',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'center'
          }}
        >
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setShowReviewMode(true)}
          >
            <BookOpen size={14} /> Review Test &amp; My Answers
          </button>

          {submission.skill === 'writing' && (
            <>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={Boolean(busyAction)}
                onClick={() => runAction('sub', () => exportSubmissionPdf(submission, { includeGrading: false }))}
              >
                <FileDown size={14} /> {busyAction === 'sub' ? 'Generating PDF...' : 'Download My Work (PDF)'}
              </button>

              {hasGradingOrMarks && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() => runAction('graded', () => exportSubmissionPdf(submission, { includeGrading: true }))}
                >
                  <FileDown size={14} /> {busyAction === 'graded' ? 'Generating PDF...' : 'Download Graded & Marked (PDF)'}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            className="btn btn-teal btn-sm"
            disabled={Boolean(busyAction)}
            onClick={handleDownloadPaper}
          >
            <FileText size={14} /> {busyAction === 'paper' ? 'Preparing Paper...' : 'Download Question Paper (PDF)'}
          </button>

          {submission.skill === 'listening' && resources.audioUrl && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={Boolean(busyAction)}
              onClick={() =>
                runAction('audio', () => downloadListeningAudio(resources.audioUrl, submission.testTitle))
              }
            >
              <Headphones size={14} /> {busyAction === 'audio' ? 'Downloading...' : 'Download Audio'}
            </button>
          )}

          {submission.skill === 'listening' && hasTranscript && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={Boolean(busyAction)}
              onClick={() =>
                runAction('transcript', () =>
                  downloadListeningTranscript({
                    transcriptUrl: resources.transcriptUrl,
                    transcriptFileName: resources.transcriptFileName,
                    transcriptText: fallbackTranscriptText,
                    testTitle: submission.testTitle
                  })
                )
              }
            >
              <Download size={14} /> {busyAction === 'transcript' ? 'Preparing...' : 'Download Transcript'}
            </button>
          )}
        </div>
        {exportErr && (
          <div style={{ marginTop: 8, fontSize: 12.5, color: '#b91c1c', fontWeight: 600 }}>{exportErr}</div>
        )}

        {/* Integrity report */}
        {submission.mode === 'exam' && (
          <div
            style={{
              marginTop: 16,
              padding: '10px 14px',
              borderRadius: 8,
              background: violations.length > 0 ? '#fef2f2' : '#f0fdfa',
              border: `1px solid ${violations.length > 0 ? '#fecaca' : '#99f6e4'}`,
              fontSize: 13.5
            }}
          >
            {violations.length === 0 ? (
              <span style={{ color: '#0f766e', fontWeight: 600 }}>
                ✓ Real Exam Proctoring: No tab-switching or fullscreen violations detected.
              </span>
            ) : (
              <div style={{ color: '#991b1b' }}>
                <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={16} /> {violations.length} Real Exam violations recorded:
                </strong>
                <ul style={{ margin: '6px 0 0 0', paddingLeft: 18 }}>
                  {violations.map((v, idx) => (
                    <li key={idx}>
                      {v.message} ({new Date(v.timestamp).toLocaleTimeString('en-GB')})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Teacher Feedback & 4-Criteria Breakdown */}
      {(teacherGrade?.feedback || teacherGrade?.criteria) && (
        <div className="card card-pad" style={{ marginBottom: 20, borderColor: '#93c5fd', background: '#eff6ff' }}>
          <h3 style={{ margin: '0 0 10px 0', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <MessageSquare size={18} /> Teacher Evaluation & Feedback
          </h3>
          {teacherGrade?.criteria && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: teacherGrade?.feedback ? 12 : 0 }}>
              {[
                { key: 'tr', label: 'Task Response (TR)' },
                { key: 'cc', label: 'Coherence (CC)' },
                { key: 'lr', label: 'Lexical Resource (LR)' },
                { key: 'gra', label: 'Grammar (GRA)' }
              ].map((c) => {
                const val = teacherGrade.criteria[c.key];
                if (val === null || val === undefined) return null;
                return (
                  <div key={c.key} style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '8px 12px', textAlign: 'center' }}>
                    <div style={{ fontSize: 11.5, color: '#475569', fontWeight: 600 }}>{c.label}</div>
                    <div style={{ fontSize: 20, fontWeight: 800, color: '#0f2942', marginTop: 2 }}>{Number(val).toFixed(1)}</div>
                  </div>
                );
              })}
            </div>
          )}
          {teacherGrade?.feedback && (
            <p style={{ margin: 0, whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>{teacherGrade.feedback}</p>
          )}
        </div>
      )}

      {/* Auto-graded Answer Key Breakdown */}
      {autoScore && (
        <div className="card card-pad" style={{ marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <h3 style={{ margin: 0, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Award size={18} /> Detailed Answer Key & Explanations
            </h3>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setShowReviewMode(true)}
            >
              <BookOpen size={14} /> Review Full Test &amp; Answers Side-by-Side
            </button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 64 }}>Q#</th>
                  <th>Question</th>
                  <th>Your Answer</th>
                  <th>Correct Answer</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {autoScore.details.map((d) => (
                  <tr key={d.questionId}>
                    <td><strong>#{d.number}</strong></td>
                    <td>
                      <div>{d.prompt}</div>
                      {d.explanation && (
                        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                          <em>Explanation: {d.explanation}</em>
                        </div>
                      )}
                    </td>
                    <td>
                      <strong style={{ color: d.isCorrect ? '#0f766e' : '#c8102e' }}>
                        {d.userAnswer || '(Blank)'}
                      </strong>
                    </td>
                    <td><strong>{d.correctAnswer}</strong></td>
                    <td>
                      {d.isCorrect ? (
                        <span className="badge badge-practice"><CheckCircle2 size={13} /> Correct</span>
                      ) : (
                        <span className="badge badge-exam"><XCircle size={13} /> Incorrect</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Writing Essays Review */}
      {submission.skill === 'writing' && (() => {
        const promptList = resources.writingPrompts || [];
        const isDirectPdfWriting = resources.displayMode === 'pdf_direct' && Boolean(resources.questionPdfUrl);
        const orderedIds = [];
        promptList.forEach((p) => {
          if (p?.id && !orderedIds.includes(p.id)) orderedIds.push(p.id);
        });
        Object.keys(answers || {}).forEach((id) => {
          if (!orderedIds.includes(id)) orderedIds.push(id);
        });

        const taskDescriptors = orderedIds.map((id, idx) => {
          const promptObj = promptList.find((p) => p.id === id);
          const sample = sampleReferences.find((s) => s.id === id);
          const title = promptObj?.title || sample?.title || `Writing Task ${idx + 1}`;
          return {
            id,
            title,
            taskNumber: inferWritingTaskNumber(promptObj || sample, id, idx)
          };
        });
        const writingOverallCalc = teacherGrade?.taskScores
          ? computeOverallWritingBand(taskDescriptors, teacherGrade.taskScores)
          : null;

        return (
          <div className="card card-pad" style={{ marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 14px 0', color: 'var(--navy)' }}>
              Submitted Essays &amp; Teacher Suggestions
            </h3>

            {writingOverallCalc && !writingOverallCalc.isSingleTask && (writingOverallCalc.task1Band !== null || writingOverallCalc.task2Band !== null) && (
              <div
                style={{
                  marginBottom: 16,
                  padding: '10px 14px',
                  background: '#f0fdfa',
                  border: '1px solid #99f6e4',
                  borderRadius: 8,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  fontSize: 13
                }}
              >
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  <strong style={{ color: '#0f766e' }}>IELTS Writing Score Breakdown:</strong>
                  <span>Task 1 (1/3): <strong>{writingOverallCalc.task1Band !== null ? `Band ${Number(writingOverallCalc.task1Band).toFixed(1)}` : '—'}</strong></span>
                  <span>Task 2 (2/3): <strong>{writingOverallCalc.task2Band !== null ? `Band ${Number(writingOverallCalc.task2Band).toFixed(1)}` : '—'}</strong></span>
                </div>
                {writingOverallCalc.overall !== null && (
                  <span style={{ color: '#0f2942', fontWeight: 700, fontSize: 12.5 }}>
                    {writingOverallCalc.formula}
                  </span>
                )}
              </div>
            )}

            {isDirectPdfWriting && (
              <details style={{ marginBottom: 16 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--navy)', fontSize: 13.5 }}>
                  View Writing Question PDF
                </summary>
                <iframe
                  title="Writing Question PDF"
                  src={resolvePdfEmbedUrl(resources.questionPdfUrl)}
                  style={{ width: '100%', height: 400, border: '1px solid #cbd5e1', borderRadius: 8, marginTop: 8 }}
                />
              </details>
            )}

            {orderedIds.map((taskId, idx) => {
              const promptObj = promptList.find((p) => p.id === taskId);
              const sample = sampleReferences.find((s) => s.id === taskId);
              const text = (answers || {})[taskId] ?? '';
              const taskAnns = teacherGrade?.writingAnnotations?.[taskId] || [];
              const taskTitle = promptObj?.title || sample?.title || `Writing Task ${idx + 1}`;
              return (
                <div key={taskId} style={{ marginBottom: 22, paddingBottom: 16, borderBottom: '1px solid var(--border)' }}>
                  {(promptObj?.prompt || promptObj?.imageUrl) && (
                    <details open style={{ marginBottom: 12, background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 8, padding: '10px 14px' }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--navy)', fontSize: 13.5 }}>
                        {taskTitle} — Question Prompt
                      </summary>
                      <div style={{ marginTop: 8 }}>
                        {promptObj.prompt && (
                          <div
                            className="rich-content"
                            style={{ fontSize: 13.5, lineHeight: 1.65, color: '#334155' }}
                            dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(promptObj.prompt) }}
                          />
                        )}
                        {promptObj.imageUrl && (
                          <img
                            src={resolveImageUrl(promptObj.imageUrl)}
                            alt={`${taskTitle} diagram`}
                            style={{ maxWidth: '100%', maxHeight: 280, marginTop: 10, borderRadius: 6, border: '1px solid #cbd5e1', display: 'block' }}
                          />
                        )}
                      </div>
                    </details>
                  )}
                  <WritingAnnotator
                    title={taskTitle}
                    essayText={String(text || '')}
                    annotations={taskAnns}
                    editable={false}
                  />
                  {(() => {
                    const tScore = teacherGrade?.taskScores?.[taskId];
                    if (!tScore) return null;
                    const taskNum = tScore.taskNumber || inferWritingTaskNumber(promptObj || sample, taskId, idx);
                    const critDefs = getCriteriaDefsForTask(taskNum);
                    const hasCrit =
                      tScore.criteria &&
                      critDefs.some((c) => tScore.criteria[c.key] !== null && tScore.criteria[c.key] !== undefined);
                    if (!hasCrit && (tScore.band === null || tScore.band === undefined)) return null;
                    return (
                      <div
                        style={{
                          marginTop: -6,
                          marginBottom: 12,
                          padding: '12px 14px',
                          background: '#f0fdfa',
                          border: '1px solid #99f6e4',
                          borderRadius: 8
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: hasCrit ? 10 : 0 }}>
                          <strong style={{ fontSize: 13.5, color: '#0f766e' }}>
                            {taskTitle} — Band Evaluation
                          </strong>
                          {tScore.band !== null && tScore.band !== undefined && (
                            <span className="badge" style={{ background: '#0f2942', color: '#fff', padding: '4px 10px', fontSize: 12.5 }}>
                              Task {taskNum} Band: {Number(tScore.band).toFixed(1)}
                            </span>
                          )}
                        </div>
                        {hasCrit && (
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8 }}>
                            {critDefs.map((c) => {
                              const val = tScore.criteria[c.key];
                              if (val === null || val === undefined) return null;
                              return (
                                <div key={c.key} style={{ background: '#fff', border: '1px solid #99f6e4', borderRadius: 6, padding: '7px 10px', textAlign: 'center' }}>
                                  <div style={{ fontSize: 11, color: '#475569', fontWeight: 600 }}>{c.label}</div>
                                  <div style={{ fontSize: 18, fontWeight: 800, color: '#0f2942', marginTop: 2 }}>{Number(val).toFixed(1)}</div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {teacherGrade?.taskFeedbacks?.[taskId]?.trim() && (
                    <div
                      style={{
                        marginTop: -6,
                        marginBottom: 12,
                        padding: '12px 14px',
                        background: '#eff6ff',
                        border: '1px solid #93c5fd',
                        borderRadius: 8
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        <MessageSquare size={15} /> Teacher Overall Feedback — {taskTitle}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, fontSize: 13.5, color: '#1e293b' }}>
                        {teacherGrade.taskFeedbacks[taskId]}
                      </div>
                    </div>
                  )}
                  {sample?.sampleAnswer && (
                    <details style={{ marginTop: 6 }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--navy)', fontSize: 13.5 }}>
                        View Teacher Model Answer
                      </summary>
                      <div style={{ marginTop: 8, padding: 14, background: '#f0fdfa', borderRadius: 8, whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 13.5 }}>
                        {sample.sampleAnswer}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Speaking Recordings & Take Notes */}
      {submission.skill === 'speaking' && (
        <>
          {(answers?.speakingNotes?.length > 0 || answers?.notes) && (
            <div className="card card-pad" style={{ marginBottom: 20, borderColor: '#fcd34d', background: '#fffdf5' }}>
              <h3 style={{ margin: '0 0 12px 0', color: '#92400e' }}>Submitted Speaking Take Notes</h3>
              {Array.isArray(answers.speakingNotes) ? (
                answers.speakingNotes.map((n, i) => (
                  <div key={i} style={{ marginBottom: 12, padding: 12, background: '#fff', borderRadius: 8, border: '1px solid #fde68a' }}>
                    <strong style={{ color: 'var(--navy)' }}>{n.partTitle}</strong>
                    <div style={{ whiteSpace: 'pre-wrap', marginTop: 6, lineHeight: 1.65, fontSize: 14 }}>{n.text}</div>
                  </div>
                ))
              ) : (
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>{answers.notes}</div>
              )}
            </div>
          )}

          <div className="card card-pad" style={{ marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 14px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Volume2 size={18} /> Submitted Speaking Audio Recordings
            </h3>
            {recordings.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No audio recordings were attached.</p>
            ) : (
              recordings.map((r, i) => (
                <div key={i} style={{ padding: 14, background: '#f8fafc', borderRadius: 10, marginBottom: 12, border: '1px solid var(--border)' }}>
                  <div style={{ fontWeight: 700, marginBottom: 8 }}>
                    {r.partTitle} ({formatDuration(r.durationSeconds)})
                  </div>
                  <audio controls src={r.audioUrl} style={{ width: '100%' }} />
                </div>
              ))
            )}
          </div>
        </>
      )}

      {/* Listening Audio & Transcript Card */}
      {submission.skill === 'listening' && (resources.audioUrl || hasTranscript) && (
        <div className="card card-pad" style={{ marginBottom: 20 }}>
          <h3 style={{ margin: '0 0 12px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Headphones size={18} /> Listening Audio &amp; Transcript
          </h3>
          {resources.audioUrl && (
            <div style={{ marginBottom: hasTranscript ? 14 : 0 }}>
              <audio controls src={resolveAudioPlaybackUrl(resources.audioUrl)} style={{ width: '100%', marginBottom: 8 }} />
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={Boolean(busyAction)}
                onClick={() =>
                  runAction('audio', () => downloadListeningAudio(resources.audioUrl, submission.testTitle))
                }
              >
                <Download size={14} /> Download Audio Track
              </button>
            </div>
          )}
          {hasTranscript && (
            <div style={{ paddingTop: resources.audioUrl ? 12 : 0, borderTop: resources.audioUrl ? '1px solid var(--border)' : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                <strong style={{ color: 'var(--navy)', fontSize: 14 }}>
                  Audio Transcript {resources.transcriptFileName ? `(${resources.transcriptFileName})` : ''}
                </strong>
                <button
                  type="button"
                  className="btn btn-teal btn-sm"
                  disabled={Boolean(busyAction)}
                  onClick={() =>
                    runAction('transcript', () =>
                      downloadListeningTranscript({
                        transcriptUrl: resources.transcriptUrl,
                        transcriptFileName: resources.transcriptFileName,
                        transcriptText: fallbackTranscriptText,
                        testTitle: submission.testTitle
                      })
                    )
                  }
                >
                  <Download size={14} /> Download Transcript
                </button>
              </div>
              {fallbackTranscriptText && (
                <div
                  style={{
                    maxHeight: 260,
                    overflowY: 'auto',
                    padding: 12,
                    background: '#f8fafc',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    whiteSpace: 'pre-wrap',
                    lineHeight: 1.7,
                    fontSize: 13.5,
                    color: '#334155'
                  }}
                >
                  {fallbackTranscriptText}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Transcript / Sample Reference Notes */}
      {sampleReferences.length > 0 && submission.skill !== 'writing' && submission.skill !== 'listening' && (
        <div className="card card-pad">
          <h3 style={{ margin: '0 0 10px 0', color: 'var(--navy)' }}>Transcript & Band 7.5+ Reference Notes</h3>
          {sampleReferences.map((ref) => (
            <div key={ref.id} style={{ marginBottom: 12 }}>
              <strong>{ref.title}</strong>
              <p style={{ margin: '4px 0 0 0', whiteSpace: 'pre-wrap', lineHeight: 1.65, fontSize: 14, color: 'var(--text-muted)' }}>
                {ref.sampleAnswer || ref.sampleNotes}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
