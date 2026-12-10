import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Settings,
  Volume2,
  Play,
  Pause,
  RotateCcw,
  Flag,
  ChevronLeft,
  ChevronRight,
  Send,
  ShieldCheck,
  BookOpen,
  HelpCircle,
  X,
  ZoomIn
} from 'lucide-react';
import ExamLockdownGuard, { MAX_VIOLATIONS } from './ExamLockdownGuard.jsx';
import HighlightableText from './HighlightableText.jsx';
import PdfHighlighterViewer from './PdfHighlighterViewer.jsx';
import { submitTestAttempt } from '../api.js';
import { resolveAudioPlaybackUrl, resolvePdfEmbedUrl, resolveImageUrl } from '../utils/media.js';
import { toRenderableRichHtml } from '../utils/richText.js';
import {
  getPartGroups,
  getPartQuestions,
  getQuestionTypeMeta,
  extractOptionCode,
  isQuestionAnswered
} from '../questionTypes.js';

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function countWords(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export default function IeltsTestRunner({
  test,
  mode, // 'exam' | 'practice'
  timingOption, // 'exam_timer' | 'unlimited'
  studentName,
  studentCode,
  onComplete,
  onExit
}) {
  const isExam = mode === 'exam';
  const hasCountdown = isExam || timingOption === 'exam_timer';
  const initialTotalSeconds = (test.durationMinutes || (test.skill === 'listening' ? 32 : 60)) * 60;

  const [secondsLeft, setSecondsLeft] = useState(initialTotalSeconds);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activePartIndex, setActivePartIndex] = useState(0);
  const [activeQuestionId, setActiveQuestionId] = useState(null);
  const [answers, setAnswers] = useState({});
  const [flagged, setFlagged] = useState({});
  const [violations, setViolations] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [zoomedImage, setZoomedImage] = useState(null);

  // Official CD-IELTS display accessibility settings
  const [theme, setTheme] = useState('standard'); // 'standard' | 'dark' | 'yellow'
  const [fontSize, setFontSize] = useState('standard'); // 'standard' | 'large' | 'xlarge'

  // Resizable split screen percentage
  const [splitPercent, setSplitPercent] = useState(50);
  const draggingRef = useRef(false);

  // Listening audio controls
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioCurrent, setAudioCurrent] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [examAudioStarted, setExamAudioStarted] = useState(false);
  const [examAudioEnded, setExamAudioEnded] = useState(false);

  const submittedLock = useRef(false);
  const answersRef = useRef(answers);
  const violationsRef = useRef(violations);
  const elapsedRef = useRef(elapsedSeconds);
  answersRef.current = answers;
  violationsRef.current = violations;
  elapsedRef.current = elapsedSeconds;

  const isWriting = test.skill === 'writing';
  const isListening = test.skill === 'listening';
  const isReading = test.skill === 'reading';
  const isDirectPdf = test.displayMode === 'pdf_direct';

  const parts = useMemo(() => {
    if (isWriting) return test.tasks || [];
    if (isDirectPdf) {
      return [
        {
          id: 'pdf-sheet-part',
          title: 'PDF Answer Sheet',
          subtitle: `${(test.answerSheet || []).length} questions`,
          instructions: 'Read the question PDF on the left and enter your answers on the right.'
        }
      ];
    }
    return test.parts || [];
  }, [test, isWriting, isDirectPdf]);

  const allQuestions = useMemo(() => {
    if (isWriting) return [];
    if (isDirectPdf) {
      return (test.answerSheet || []).map((item) => ({
        id: item.id,
        number: item.number,
        prompt: `Question ${item.number}`,
        type: 'pdf_direct',
        partIndex: 0
      }));
    }
    const list = [];
    parts.forEach((p, pIdx) => {
      getPartQuestions(p).forEach((q) => {
        list.push({ ...q, partIndex: pIdx });
      });
    });
    return list;
  }, [parts, isWriting, isDirectPdf, test.answerSheet]);

  useEffect(() => {
    if (allQuestions.length > 0 && !activeQuestionId) {
      setActiveQuestionId(allQuestions[0].id);
    }
  }, [allQuestions, activeQuestionId]);

  // Timer loop
  useEffect(() => {
    const id = setInterval(() => {
      setElapsedSeconds((e) => e + 1);
      if (hasCountdown) {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearInterval(id);
            handleSubmit(true, 'timeout');
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [hasCountdown]);

  // Listening volume & auto-start in Exam mode
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = volume;
      audioRef.current.playbackRate = isExam ? 1 : playbackRate;
    }
  }, [volume, playbackRate, isExam]);

  useEffect(() => {
    if (isListening && isExam && audioRef.current && !examAudioStarted) {
      audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          setExamAudioStarted(true);
        })
        .catch(() => {
          // User click may be required by browser autoplay policy
        });
    }
  }, [isListening, isExam, examAudioStarted]);

  // Split pane dragging
  useEffect(() => {
    const onMove = (e) => {
      if (!draggingRef.current) return;
      const pct = (e.clientX / window.innerWidth) * 100;
      setSplitPercent(Math.max(28, Math.min(72, pct)));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  const handleAnswerChange = (id, value) => {
    setAnswers((prev) => ({ ...prev, [id]: value }));
  };

  const toggleFlag = (id) => {
    setFlagged((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSubmit = async (autoSubmitted = false, autoSubmitReason = null, overrideViolations = null) => {
    if (submittedLock.current) return;
    submittedLock.current = true;
    const finalViolations = overrideViolations || [...violationsRef.current];
    setSubmitting(true);
    try {
      const submission = await submitTestAttempt({
        testId: test.id,
        mode,
        timingOption: isExam ? 'exam_timer' : timingOption,
        studentName,
        studentCode,
        timeSpentSeconds: elapsedRef.current,
        autoSubmitted,
        autoSubmitReason,
        violations: finalViolations,
        answers: answersRef.current,
        recordings: []
      });
      if (document.fullscreenElement) {
        await document.exitFullscreen?.().catch(() => {});
      }
      onComplete(submission);
    } catch (err) {
      submittedLock.current = false;
      setSubmitting(false);
      alert(err.message || 'Failed to submit test. Please try again.');
    }
  };

  const jumpToQuestion = (q) => {
    setActivePartIndex(q.partIndex);
    setActiveQuestionId(q.id);
    setTimeout(() => {
      const el = document.getElementById(`cd-q-${q.id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  };

  const goRelativeQuestion = (delta) => {
    if (allQuestions.length === 0) return;
    const idx = allQuestions.findIndex((q) => q.id === activeQuestionId);
    const nextIdx = Math.max(0, Math.min(allQuestions.length - 1, (idx === -1 ? 0 : idx) + delta));
    jumpToQuestion(allQuestions[nextIdx]);
  };

  const currentPart = parts[activePartIndex] || {};
  const isUrgent = hasCountdown && secondsLeft <= 300;
  const answeredCount = isWriting
    ? parts.filter((t) => countWords(answers[t.id]) > 0).length
    : allQuestions.filter((q) => isQuestionAnswered(answers[q.id])).length;

  return (
    <div className={`cd-shell theme-${theme} font-${fontSize}`}>
      {/* Real Exam Anti-Tab-Switching Guard */}
      <ExamLockdownGuard
        active={isExam && !submitting}
        onViolationsChange={setViolations}
        onForceAutoSubmit={(reason, vList) => handleSubmit(true, reason, vList)}
      />

      {/* Official CD-IELTS Top Bar */}
      <header className="cd-topbar">
        <div className="cd-candidate">
          <span className="cd-ielts-logo">IELTS by HAT</span>
          <span>
            {studentName}
            {studentCode ? ` (${studentCode})` : ''}
          </span>
          {isExam ? (
            <span className="badge badge-exam" style={{ background: '#991b1b', color: '#fff', borderColor: '#f87171' }}>
              <ShieldCheck size={12} /> REAL EXAM • Violations: {violations.length}/{MAX_VIOLATIONS}
            </span>
          ) : (
            <span className="badge badge-practice" style={{ background: '#115e59', color: '#ccfbf1', borderColor: '#2dd4bf' }}>
              <BookOpen size={12} /> PRACTICE
            </span>
          )}
        </div>

        {/* Center Countdown / Unlimited Clock */}
        <div className={`cd-timer ${isUrgent ? 'urgent' : ''}`}>
          <Clock size={17} />
          {hasCountdown ? (
            <span>{formatClock(secondsLeft)} remaining</span>
          ) : (
            <span>{formatClock(elapsedSeconds)} (Unlimited)</span>
          )}
        </div>

        {/* Right Controls */}
        <div className="cd-top-controls">
          {isListening && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginRight: 6 }}>
              <Volume2 size={16} />
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                style={{ width: 72, accentColor: '#fff' }}
                title="Volume"
              />
            </div>
          )}

          <button type="button" className="cd-tool-btn" onClick={() => setShowSettings(true)}>
            <Settings size={14} /> Settings
          </button>
          <button type="button" className="cd-tool-btn" onClick={() => setShowHelp(true)}>
            <HelpCircle size={14} /> Help
          </button>
          {!isExam && (
            <button type="button" className="cd-tool-btn" onClick={onExit}>
              Exit
            </button>
          )}
          <button
            type="button"
            className="btn btn-crimson btn-sm"
            disabled={submitting}
            onClick={() => setShowConfirmModal(true)}
          >
            <Send size={14} /> Submit Test
          </button>
        </div>
      </header>

      {/* Listening Audio Strip */}
      {isListening && (
        <div className="cd-audio-bar">
          <audio
            ref={audioRef}
            src={resolveAudioPlaybackUrl(test.audioUrl)}
            onTimeUpdate={(e) => setAudioCurrent(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
            onEnded={() => {
              setIsPlaying(false);
              setExamAudioEnded(true);
            }}
          />

          {isExam ? (
            <>
              {!examAudioStarted ? (
                <button
                  type="button"
                  className="btn btn-crimson btn-sm"
                  onClick={() => {
                    audioRef.current?.play();
                    setIsPlaying(true);
                    setExamAudioStarted(true);
                  }}
                >
                  <Play size={14} /> Start Real Exam Audio (Plays once only)
                </button>
              ) : (
                <span className="badge badge-exam">
                  {examAudioEnded ? 'Audio finished — Please review your answers' : '● Playing Real Exam Audio (Pause & Seek locked)'}
                </span>
              )}
              <div style={{ flex: 1, height: 8, background: '#cbd5e1', borderRadius: 99, overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${audioDuration ? (audioCurrent / audioDuration) * 100 : 0}%`,
                    height: '100%',
                    background: '#c8102e',
                    transition: 'width 0.25s linear'
                  }}
                />
              </div>
              <span style={{ fontSize: 12.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: '#334155' }}>
                {formatClock(audioCurrent)} / {formatClock(audioDuration)}
              </span>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  if (!audioRef.current) return;
                  if (isPlaying) {
                    audioRef.current.pause();
                    setIsPlaying(false);
                  } else {
                    audioRef.current.play();
                    setIsPlaying(true);
                  }
                }}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />} {isPlaying ? 'Pause' : 'Play Audio'}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  if (audioRef.current) {
                    audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 5);
                  }
                }}
              >
                <RotateCcw size={13} /> -5s
              </button>
              <input
                type="range"
                min={0}
                max={audioDuration || 100}
                step="0.5"
                value={audioCurrent}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (audioRef.current) audioRef.current.currentTime = val;
                  setAudioCurrent(val);
                }}
                style={{ flex: 1, minWidth: 160, accentColor: '#0f2942' }}
              />
              <span style={{ fontSize: 12.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: '#334155' }}>
                {formatClock(audioCurrent)} / {formatClock(audioDuration)}
              </span>
              <select
                className="form-control"
                style={{ width: 'auto', padding: '5px 8px', fontSize: 12.5 }}
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
              >
                <option value={0.85}>0.85x</option>
                <option value={1}>1.0x</option>
                <option value={1.15}>1.15x</option>
                <option value={1.25}>1.25x</option>
              </select>
            </>
          )}
        </div>
      )}

      {/* Official CD-IELTS Part Banner */}
      <div className="cd-part-banner">
        <div>
          <h2>
            {isWriting
              ? `${currentPart.title || `Task ${activePartIndex + 1}`}`
              : `${currentPart.title || `Part ${activePartIndex + 1}`} — ${currentPart.subtitle || ''}`}
          </h2>
          <p>
            {isWriting
              ? `Suggested time: ${currentPart.suggestedMinutes || 20} mins • Minimum ${currentPart.minWords || 150} words`
              : currentPart.instructions}
          </p>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>
          {test.title}
        </div>
      </div>

      {/* Main Split / Focus Workspace */}
      <div className="cd-workspace">
        {/* DIRECT PDF MODE FOR LISTENING & READING */}
        {isDirectPdf && (isReading || isListening) && (
          <>
            <div className="cd-pane" style={{ width: `${Math.max(splitPercent, 45)}%`, padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <PdfHighlighterViewer url={test.directPdfUrl} title="IELTS Question PDF" />
            </div>
            <div
              className="cd-resizer"
              title="Drag to resize PDF and Answer Sheet panes"
              onMouseDown={() => {
                draggingRef.current = true;
              }}
            />
            <div className="cd-pane" style={{ flex: 1 }}>
              <div
                style={{
                  background: 'rgba(15, 41, 66, 0.06)',
                  borderLeft: '4px solid #0f2942',
                  padding: '10px 14px',
                  borderRadius: '0 6px 6px 0',
                  marginBottom: 14
                }}
              >
                <strong>Answer Sheet ({allQuestions.length} questions)</strong>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.88em', opacity: 0.85 }}>
                  Read the question PDF on the left and enter your answers into the matching numbered boxes below.
                </p>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                {allQuestions.map((q) => {
                  const isActive = q.id === activeQuestionId;
                  const isFlagged = Boolean(flagged[q.id]);
                  return (
                    <div
                      key={q.id}
                      id={`cd-q-${q.id}`}
                      className={`cd-question-card ${isActive ? 'active-q' : ''}`}
                      style={{ marginBottom: 0, padding: '10px 12px' }}
                      onClick={() => setActiveQuestionId(q.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="cd-q-num" style={{ marginRight: 0 }}>{q.number}</span>
                        <input
                          type="text"
                          className="cd-input"
                          style={{ padding: '6px 10px' }}
                          placeholder={`Answer for Q${q.number}...`}
                          value={answers[q.id] || ''}
                          onFocus={() => setActiveQuestionId(q.id)}
                          onChange={(e) => handleAnswerChange(q.id, e.target.value)}
                        />
                        <button
                          type="button"
                          title="Flag for review"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFlag(q.id);
                          }}
                          style={{ border: 'none', background: 'transparent', color: isFlagged ? '#d97706' : '#94a3b8', padding: 3 }}
                        >
                          <Flag size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* STRUCTURED READING SPLIT VIEW */}
        {!isDirectPdf && isReading && (
          <>
            <div className="cd-pane" style={{ width: `${splitPercent}%` }}>
              <h1 className="passage-title">{currentPart.passageTitle}</h1>
              {currentPart.passageSubtitle && (
                <p className="passage-subtitle">{currentPart.passageSubtitle}</p>
              )}
              {currentPart.imageUrl && (
                <div style={{ marginBottom: 16, cursor: 'zoom-in' }} onClick={() => setZoomedImage(resolveImageUrl(currentPart.imageUrl))}>
                  <img src={resolveImageUrl(currentPart.imageUrl)} alt="Passage visual" style={{ width: '100%', borderRadius: 8, border: '1px solid #cbd5e1' }} />
                </div>
              )}
              <HighlightableText
                resetKey={currentPart.id}
                content={currentPart.passageContent}
              />
            </div>
            <div
              className="cd-resizer"
              title="Drag to resize panes"
              onMouseDown={() => {
                draggingRef.current = true;
              }}
            />
            <div className="cd-pane" style={{ flex: 1 }}>
              <QuestionGroupsPane
                groups={getPartGroups(currentPart)}
                answers={answers}
                flagged={flagged}
                activeQuestionId={activeQuestionId}
                onFocusQuestion={setActiveQuestionId}
                onChangeAnswer={handleAnswerChange}
                onToggleFlag={toggleFlag}
                onZoomImage={setZoomedImage}
              />
            </div>
          </>
        )}

        {/* STRUCTURED LISTENING SPLIT VIEW */}
        {!isDirectPdf && isListening && (
          <>
            {currentPart.contextText || currentPart.imageUrl ? (
              <>
                <div className="cd-pane" style={{ width: `${Math.min(splitPercent, 48)}%` }}>
                  <h3 style={{ marginTop: 0, marginBottom: 10 }}>Listening Context / Notes</h3>
                  {currentPart.imageUrl && (
                    <div style={{ marginBottom: 14, cursor: 'zoom-in' }} onClick={() => setZoomedImage(resolveImageUrl(currentPart.imageUrl))}>
                      <img src={resolveImageUrl(currentPart.imageUrl)} alt="Listening visual" style={{ width: '100%', borderRadius: 8, border: '1px solid #cbd5e1' }} />
                    </div>
                  )}
                  {currentPart.contextText && (
                    <div
                      className="rich-content"
                      style={{
                        background: 'rgba(15, 41, 66, 0.04)',
                        border: '1px solid #cbd5e1',
                        borderRadius: 8,
                        padding: 18,
                        fontSize: '1.02em'
                      }}
                      dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(currentPart.contextText) }}
                    />
                  )}
                </div>
                <div
                  className="cd-resizer"
                  onMouseDown={() => {
                    draggingRef.current = true;
                  }}
                />
                <div className="cd-pane" style={{ flex: 1 }}>
                  <QuestionGroupsPane
                    groups={getPartGroups(currentPart)}
                    answers={answers}
                    flagged={flagged}
                    activeQuestionId={activeQuestionId}
                    onFocusQuestion={setActiveQuestionId}
                    onChangeAnswer={handleAnswerChange}
                    onToggleFlag={toggleFlag}
                    onZoomImage={setZoomedImage}
                  />
                </div>
              </>
            ) : (
              <div className="cd-pane" style={{ flex: 1, maxWidth: 900, margin: '0 auto' }}>
                <QuestionGroupsPane
                  groups={getPartGroups(currentPart)}
                  answers={answers}
                  flagged={flagged}
                  activeQuestionId={activeQuestionId}
                  onFocusQuestion={setActiveQuestionId}
                  onChangeAnswer={handleAnswerChange}
                  onToggleFlag={toggleFlag}
                  onZoomImage={setZoomedImage}
                />
              </div>
            )}
          </>
        )}

        {/* WRITING SPLIT VIEW (Supports BOTH Direct PDF and Structured Prompt+Image!) */}
        {isWriting && (
          <>
            <div
              className="cd-pane"
              style={
                isDirectPdf
                  ? { width: `${splitPercent}%`, padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }
                  : { width: `${splitPercent}%` }
              }
            >
              {isDirectPdf ? (
                <PdfHighlighterViewer url={test.directPdfUrl} title="IELTS Writing PDF" />
              ) : (
                <>
                  <HighlightableText
                    resetKey={currentPart.id}
                    content={currentPart.prompt}
                  />
                  {currentPart.imageUrl && (
                    <div style={{ marginTop: 18 }}>
                      <div
                        style={{
                          position: 'relative',
                          border: '1px solid #cbd5e1',
                          borderRadius: 8,
                          overflow: 'hidden',
                          background: '#fff',
                          cursor: 'zoom-in'
                        }}
                        onClick={() => setZoomedImage(resolveImageUrl(currentPart.imageUrl))}
                      >
                        <img
                          src={resolveImageUrl(currentPart.imageUrl)}
                          alt="Writing Task Diagram"
                          style={{ width: '100%', display: 'block' }}
                        />
                        <span
                          style={{
                            position: 'absolute',
                            right: 10,
                            bottom: 10,
                            background: 'rgba(15, 23, 42, 0.78)',
                            color: '#fff',
                            padding: '4px 8px',
                            borderRadius: 6,
                            fontSize: 12,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4
                          }}
                        >
                          <ZoomIn size={13} /> Zoom Chart
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div
              className="cd-resizer"
              onMouseDown={() => {
                draggingRef.current = true;
              }}
            />
            <div className="cd-pane" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>
                  Essay Editor ({isExam ? 'Spellcheck disabled as in official CD-IELTS' : 'Practice Mode'})
                </span>
                <span
                  className={`badge ${
                    countWords(answers[currentPart.id]) >= (currentPart.minWords || 150)
                      ? 'badge-practice'
                      : 'badge-warn'
                  }`}
                >
                  Word Count: {countWords(answers[currentPart.id])} / {currentPart.minWords || 150} words
                </span>
              </div>
              <textarea
                className="cd-writing-area"
                spellCheck={!isExam}
                autoCorrect={isExam ? 'off' : 'on'}
                autoCapitalize={isExam ? 'off' : 'on'}
                placeholder="Write your essay here..."
                value={answers[currentPart.id] || ''}
                onChange={(e) => handleAnswerChange(currentPart.id, e.target.value)}
              />
            </div>
          </>
        )}
      </div>

      {/* Official CD-IELTS Bottom Navigation Bar */}
      <footer className="cd-bottombar">
        <div className="cd-part-tabs">
          {parts.map((p, idx) => {
            const pQs = isWriting ? [] : isDirectPdf ? allQuestions : getPartQuestions(p);
            const pCount = isWriting
              ? `${countWords(answers[p.id])} words`
              : `${pQs.filter((q) => isQuestionAnswered(answers[q.id])).length}/${pQs.length}`;
            return (
              <button
                key={p.id || idx}
                type="button"
                className={`cd-part-tab ${activePartIndex === idx ? 'active' : ''}`}
                onClick={() => {
                  setActivePartIndex(idx);
                  if (!isWriting && pQs[0]) {
                    setActiveQuestionId(pQs[0].id);
                  }
                }}
              >
                {p.title || (isWriting ? `Task ${idx + 1}` : `Part ${idx + 1}`)} ({pCount})
              </button>
            );
          })}
        </div>

        {!isWriting && (
          <div className="cd-q-palette">
            {allQuestions.map((q) => {
              const isAns = isQuestionAnswered(answers[q.id]);
              const isCur = q.id === activeQuestionId;
              const isFlag = Boolean(flagged[q.id]);
              return (
                <button
                  key={q.id}
                  type="button"
                  className={`cd-q-pill ${isAns ? 'answered' : ''} ${isCur ? 'current' : ''} ${isFlag ? 'flagged' : ''}`}
                  style={String(q.number).length > 2 ? { width: 'auto', padding: '0 7px' } : undefined}
                  title={`Question ${q.number}${isFlag ? ' (Flagged for review)' : ''}`}
                  onClick={() => jumpToQuestion(q)}
                >
                  {q.number}
                </button>
              );
            })}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {!isWriting && activeQuestionId && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => toggleFlag(activeQuestionId)}
              style={{
                borderColor: flagged[activeQuestionId] ? '#d97706' : undefined,
                color: flagged[activeQuestionId] ? '#b45309' : undefined
              }}
            >
              <Flag size={13} /> {flagged[activeQuestionId] ? 'Unflag' : 'Review'}
            </button>
          )}
          {!isWriting && (
            <>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => goRelativeQuestion(-1)}>
                <ChevronLeft size={15} />
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => goRelativeQuestion(1)}>
                <ChevronRight size={15} />
              </button>
            </>
          )}
        </div>
      </footer>

      {/* Display Settings Modal (Official CD-IELTS Contrast & Font Size) */}
      {showSettings && (
        <div className="modal-backdrop" onClick={() => setShowSettings(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ color: '#111827' }}>
            <div className="modal-header">
              <h2>CD-IELTS Display Settings</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowSettings(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Text Size</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[
                    { id: 'standard', label: 'Standard' },
                    { id: 'large', label: 'Large' },
                    { id: 'xlarge', label: 'Extra Large' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${fontSize === opt.id ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setFontSize(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="form-group" style={{ marginTop: 18 }}>
                <label>Colour Contrast</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {[
                    { id: 'standard', label: 'Black on White' },
                    { id: 'dark', label: 'White on Black' },
                    { id: 'yellow', label: 'Yellow on Black' }
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`btn btn-sm ${theme === opt.id ? 'btn-primary' : 'btn-outline'}`}
                      onClick={() => setTheme(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {showHelp && (
        <div className="modal-backdrop" onClick={() => setShowHelp(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ color: '#111827' }}>
            <div className="modal-header">
              <h2>Computer-Delivered IELTS Guide</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowHelp(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ lineHeight: 1.65, fontSize: 14 }}>
              <ul>
                <li><strong>Split-screen divider:</strong> Drag the vertical center handle to adjust passage and question widths.</li>
                <li><strong>Text Highlighting:</strong> Select any text in Reading passages or Writing prompts to highlight it in yellow.</li>
                <li><strong>Bottom navigation bar:</strong> Dark boxes indicate answered questions, white boxes are unanswered, and amber markers show flagged questions.</li>
                <li><strong>Real Exam Mode:</strong> Stay in fullscreen and do not switch tabs/windows (maximum {MAX_VIOLATIONS} warnings before automatic submission).</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Zoomed Image Lightbox for Writing Task 1 */}
      {zoomedImage && (
        <div className="modal-backdrop" onClick={() => setZoomedImage(null)}>
          <div style={{ maxWidth: '92vw', maxHeight: '92vh', background: '#fff', padding: 14, borderRadius: 12 }}>
            <img src={zoomedImage} alt="Zoomed diagram" style={{ maxWidth: '100%', maxHeight: '84vh', display: 'block' }} />
          </div>
        </div>
      )}

      {/* Confirm Submit Modal */}
      {showConfirmModal && (
        <div className="modal-backdrop">
          <div className="modal-box" style={{ color: '#111827' }}>
            <div className="modal-header">
              <h2>Confirm Submission</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowConfirmModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ marginTop: 0, lineHeight: 1.6 }}>
                {isWriting
                  ? `You have written responses for ${answeredCount}/${parts.length} Writing task${parts.length === 1 ? '' : 's'}.`
                  : `You have answered ${answeredCount}/${allQuestions.length} questions.`}
              </p>
              {!isWriting && answeredCount < allQuestions.length && (
                <div className="badge badge-warn" style={{ padding: '8px 12px', borderRadius: 8, width: '100%' }}>
                  {allQuestions.length - answeredCount} questions are still unanswered. Are you sure you want to submit now?
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setShowConfirmModal(false)}>
                Review Answers
              </button>
              <button
                type="button"
                className="btn btn-crimson"
                disabled={submitting}
                onClick={() => handleSubmit(false, null)}
              >
                {submitting ? 'Submitting...' : 'Confirm & Submit'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function QuestionGroupsPane({
  groups,
  answers,
  flagged,
  activeQuestionId,
  onFocusQuestion,
  onChangeAnswer,
  onToggleFlag,
  onZoomImage
}) {
  return (
    <div>
      {groups.map((group, gIdx) => {
        const meta = getQuestionTypeMeta(group.type);
        const sharedOptions = (group.sharedOptions || []).filter((o) => String(o).trim() !== '');
        const hasInlineSummary =
          group.type === 'summary_completion' &&
          group.summaryText &&
          /\[\d{1,2}\]/.test(group.summaryText);

        return (
          <div key={group.id || gIdx} style={{ marginBottom: 24 }}>
            {/* Group Header */}
            <div
              style={{
                background: 'rgba(15, 41, 66, 0.06)',
                borderLeft: '4px solid #0f2942',
                padding: '10px 14px',
                borderRadius: '0 6px 6px 0',
                marginBottom: 12
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '1.02em' }}>{group.title}</strong>
                <span className="badge badge-neutral">{meta.shortLabel}</span>
              </div>
              {group.instructions && (
                <div
                  className="rich-content"
                  style={{ margin: '6px 0 0 0', fontSize: '0.92em', opacity: 0.9, lineHeight: 1.55 }}
                  dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(group.instructions) }}
                />
              )}
            </div>

            {/* Optional Diagram / Flowchart Image */}
            {group.imageUrl && (
              <div
                style={{
                  marginBottom: 14,
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  overflow: 'hidden',
                  background: '#fff',
                  cursor: 'zoom-in',
                  position: 'relative'
                }}
                onClick={() => onZoomImage?.(resolveImageUrl(group.imageUrl))}
              >
                <img src={resolveImageUrl(group.imageUrl)} alt="Diagram" style={{ width: '100%', maxHeight: 340, objectFit: 'contain', display: 'block' }} />
              </div>
            )}

            {/* Shared Reference Box (List of Headings / Researchers / Sentence Endings / Word Box) */}
            {sharedOptions.length > 0 && group.type !== 'matching_information' && (
              <div
                style={{
                  border: '1.5px solid #94a3b8',
                  borderRadius: 8,
                  padding: '12px 16px',
                  marginBottom: 14,
                  background: 'rgba(241, 245, 249, 0.65)'
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.9em', marginBottom: 8, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {group.type === 'matching_headings'
                    ? 'List of Headings'
                    : group.type === 'matching_sentence_endings'
                      ? 'List of Sentence Endings'
                      : group.type === 'summary_completion'
                        ? 'Word Box (Choose a letter)'
                        : 'List of Options / Features'}
                </div>
                <div
                  style={{
                    display: group.type === 'summary_completion' ? 'grid' : 'flex',
                    gridTemplateColumns: group.type === 'summary_completion' ? 'repeat(auto-fill, minmax(150px, 1fr))' : undefined,
                    flexDirection: group.type === 'summary_completion' ? undefined : 'column',
                    gap: 6,
                    fontSize: '0.94em',
                    lineHeight: 1.5
                  }}
                >
                  {sharedOptions.map((opt, idx) => (
                    <div key={idx}>{opt}</div>
                  ))}
                </div>
              </div>
            )}

            {/* Optional Group Topic / Form Heading */}
            {group.contentHeading && !hasInlineSummary && (
              <div
                style={{
                  background: '#0f2942',
                  color: '#ffffff',
                  padding: '9px 14px',
                  borderRadius: 8,
                  fontWeight: 800,
                  fontSize: '1.04em',
                  textAlign: 'center',
                  letterSpacing: '0.02em',
                  marginBottom: 12
                }}
              >
                {group.contentHeading}
              </div>
            )}

            {/* Interactive Inline Summary Completion (Authentic CD-IELTS Cloze) */}
            {hasInlineSummary ? (
              <SummaryInlineBox
                group={group}
                sharedOptions={sharedOptions}
                answers={answers}
                flagged={flagged}
                activeQuestionId={activeQuestionId}
                onFocusQuestion={onFocusQuestion}
                onChangeAnswer={onChangeAnswer}
                onToggleFlag={onToggleFlag}
              />
            ) : (
              (group.questions || []).map((q) => (
                <React.Fragment key={q.id}>
                  {q.sectionHeading && (
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '1em',
                        color: 'var(--navy)',
                        padding: '6px 10px',
                        marginTop: 12,
                        marginBottom: 8,
                        borderBottom: '2px solid #cbd5e1',
                        background: 'rgba(15, 41, 66, 0.04)',
                        borderRadius: '4px 4px 0 0'
                      }}
                    >
                      {q.sectionHeading}
                    </div>
                  )}
                  <QuestionCard
                    q={q}
                    group={group}
                    sharedOptions={sharedOptions}
                    val={answers[q.id]}
                    isActive={q.id === activeQuestionId}
                    isFlagged={Boolean(flagged[q.id])}
                    onFocus={() => onFocusQuestion(q.id)}
                    onChange={(v) => onChangeAnswer(q.id, v)}
                    onToggleFlag={() => onToggleFlag(q.id)}
                  />
                </React.Fragment>
              ))
            )}
          </div>
        );
      })}
    </div>
  );
}

function SummaryInlineBox({
  group,
  sharedOptions,
  answers,
  flagged,
  activeQuestionId,
  onFocusQuestion,
  onChangeAnswer,
  onToggleFlag
}) {
  const qByNum = {};
  (group.questions || []).forEach((q) => {
    qByNum[String(q.number)] = q;
  });

  const segments = String(group.summaryText || '').split(/(\[\d{1,2}\])/g);

  return (
    <div className="cd-question-card" style={{ lineHeight: 2.15, fontSize: '1em' }}>
      {group.contentHeading && (
        <div
          style={{
            fontWeight: 800,
            fontSize: '1.08em',
            textAlign: 'center',
            paddingBottom: 8,
            marginBottom: 12,
            borderBottom: '2px solid #cbd5e1'
          }}
        >
          {group.contentHeading}
        </div>
      )}
      {segments.map((seg, idx) => {
        const m = seg.match(/^\[(\d{1,2})\]$/);
        if (!m) {
          return (
            <span key={idx} style={{ whiteSpace: 'pre-wrap' }}>
              {seg}
            </span>
          );
        }
        const numStr = m[1];
        const q = qByNum[numStr];
        if (!q) return <strong key={idx}>{seg}</strong>;

        const val = answers[q.id] || '';
        const isActive = q.id === activeQuestionId;

        return (
          <span
            key={idx}
            id={`cd-q-${q.id}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              margin: '0 4px',
              verticalAlign: 'middle'
            }}
          >
            <span className="cd-q-num" style={{ marginRight: 0, height: 22, minWidth: 24, fontSize: 12 }}>
              {q.number}
            </span>
            {sharedOptions.length > 0 ? (
              <select
                className="cd-input"
                style={{
                  width: 'auto',
                  minWidth: 110,
                  padding: '3px 8px',
                  borderColor: isActive ? '#2563eb' : undefined
                }}
                value={val}
                onFocus={() => onFocusQuestion(q.id)}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
              >
                <option value="">-- Select --</option>
                {sharedOptions.map((opt, oIdx) => {
                  const code = extractOptionCode(opt);
                  return (
                    <option key={oIdx} value={code}>
                      {opt}
                    </option>
                  );
                })}
              </select>
            ) : (
              <input
                type="text"
                className="cd-input"
                style={{
                  width: 145,
                  padding: '3px 8px',
                  borderColor: isActive ? '#2563eb' : undefined
                }}
                placeholder={`Q${q.number}...`}
                value={val}
                onFocus={() => onFocusQuestion(q.id)}
                onChange={(e) => onChangeAnswer(q.id, e.target.value)}
              />
            )}
            <button
              type="button"
              title="Flag for review"
              onClick={() => onToggleFlag(q.id)}
              style={{
                border: 'none',
                background: 'transparent',
                padding: 2,
                color: flagged[q.id] ? '#d97706' : '#94a3b8'
              }}
            >
              <Flag size={12} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

function QuestionCard({
  q,
  group,
  sharedOptions,
  val,
  isActive,
  isFlagged,
  onFocus,
  onChange,
  onToggleFlag
}) {
  const qType = q.type || group.type || 'fill_blank';
  const effectiveOptions =
    q.options && q.options.length > 0
      ? q.options
      : sharedOptions.length > 0
        ? sharedOptions
        : qType === 'tfng'
          ? ['TRUE', 'FALSE', 'NOT GIVEN']
          : qType === 'ynng'
            ? ['YES', 'NO', 'NOT GIVEN']
            : [];

  const isMatchingSelect =
    qType === 'matching_headings' ||
    qType === 'matching_information' ||
    qType === 'matching_features' ||
    qType === 'matching_sentence_endings';

  return (
    <div id={`cd-q-${q.id}`} className={`cd-question-card ${isActive ? 'active-q' : ''}`} onClick={onFocus}>
      <div className="cd-q-header">
        <div style={{ display: 'flex', alignItems: 'flex-start', lineHeight: 1.5 }}>
          <span className="cd-q-num">{q.number}</span>
          <span style={{ whiteSpace: 'pre-wrap' }}>{q.prompt}</span>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          title="Flag for review"
          style={{
            padding: '4px 8px',
            borderColor: isFlagged ? '#d97706' : undefined,
            color: isFlagged ? '#d97706' : '#64748b'
          }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFlag();
          }}
        >
          <Flag size={13} />
        </button>
      </div>

      {/* Fill blank / Summary fallback / Diagram without word box */}
      {(qType === 'fill_blank' ||
        ((qType === 'summary_completion' || qType === 'diagram_label') && effectiveOptions.length === 0)) && (
        <div style={{ paddingLeft: 36 }}>
          <input
            type="text"
            className="cd-input"
            placeholder="Type your answer..."
            value={val || ''}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      )}

      {/* Diagram / Summary WITH Word Box OR Matching Types -> Dropdown + Quick Pill Buttons */}
      {(isMatchingSelect ||
        ((qType === 'summary_completion' || qType === 'diagram_label') && effectiveOptions.length > 0)) && (
        <div style={{ paddingLeft: 36 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <select
              className="cd-input"
              style={{ maxWidth: 280 }}
              value={val || ''}
              onChange={(e) => onChange(e.target.value)}
            >
              <option value="">-- Select answer --</option>
              {effectiveOptions.map((opt, idx) => {
                const code = extractOptionCode(opt);
                return (
                  <option key={idx} value={code}>
                    {opt}
                  </option>
                );
              })}
            </select>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {effectiveOptions.map((opt, idx) => {
                const code = extractOptionCode(opt);
                const selected = String(val || '').toLowerCase() === code.toLowerCase();
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`cd-q-pill ${selected ? 'answered' : ''}`}
                    style={{ minWidth: 30, width: 'auto', padding: '0 7px' }}
                    title={opt}
                    onClick={() => onChange(code)}
                  >
                    {code}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* TFNG / YNNG / Single MCQ */}
      {(qType === 'tfng' || qType === 'ynng' || qType === 'mcq' || qType === 'matching') && (
        <div style={{ paddingLeft: 36 }}>
          {effectiveOptions.map((opt, oIdx) => {
            const optVal = qType === 'mcq' ? extractOptionCode(opt) : opt;
            const selected = val === optVal || val === opt;
            return (
              <label key={oIdx} className={`cd-option-label ${selected ? 'selected' : ''}`}>
                <input
                  type="radio"
                  name={`q-${q.id}`}
                  checked={selected}
                  onChange={() => onChange(optVal)}
                />
                <span>{opt}</span>
              </label>
            );
          })}
        </div>
      )}

      {/* Multi-Select MCQ (Choose TWO / THREE letters) */}
      {qType === 'mcq_multi' && (
        <div style={{ paddingLeft: 36 }}>
          {(() => {
            const maxSelect = Number(q.maxSelect) || 2;
            const currentArr = Array.isArray(val) ? val : [];
            const toggleLetter = (code) => {
              if (currentArr.includes(code)) {
                onChange(currentArr.filter((c) => c !== code));
              } else if (currentArr.length < maxSelect) {
                onChange([...currentArr, code].sort());
              }
            };
            return (
              <>
                <div style={{ fontSize: 12.5, marginBottom: 6, color: '#1d4ed8', fontWeight: 600 }}>
                  Select {maxSelect} answers (Selected: {currentArr.length}/{maxSelect})
                </div>
                {effectiveOptions.map((opt, oIdx) => {
                  const code = extractOptionCode(opt);
                  const checked = currentArr.includes(code);
                  const disabled = !checked && currentArr.length >= maxSelect;
                  return (
                    <label
                      key={oIdx}
                      className={`cd-option-label ${checked ? 'selected' : ''}`}
                      style={{ opacity: disabled ? 0.55 : 1 }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleLetter(code)}
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
