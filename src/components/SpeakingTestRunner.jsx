import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Clock,
  ShieldCheck,
  BookOpen,
  Send,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Timer,
  NotebookPen,
  PlayCircle
} from 'lucide-react';
import ExamLockdownGuard, { MAX_VIOLATIONS } from './ExamLockdownGuard.jsx';
import { submitTestAttempt, uploadFile } from '../api.js';
import { resolvePdfEmbedUrl } from '../utils/media.js';

function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export default function SpeakingTestRunner({
  test,
  mode,
  timingOption,
  studentName,
  studentCode,
  onComplete,
  onExit
}) {
  const isExam = mode === 'exam';
  const hasCountdown = isExam || timingOption === 'exam_timer';
  const isDirectPdf = test.displayMode === 'pdf_direct' && Boolean(test.directPdfUrl);
  const totalExamSeconds = (test.durationMinutes || 14) * 60;

  const parts =
    Array.isArray(test.speakingParts) && test.speakingParts.length > 0
      ? test.speakingParts
      : [
          { id: 'sp1', partNumber: 1, title: 'Part 1: Introduction & Interview', prepSeconds: 0, speakSeconds: 240, instructions: 'Read the PDF prompt on the left and record Part 1.', questions: [] },
          { id: 'sp2', partNumber: 2, title: 'Part 2: Cue Card (Long Turn)', prepSeconds: 60, speakSeconds: 120, instructions: 'Read the Cue Card on the left, prepare, and record Part 2.', questions: [] },
          { id: 'sp3', partNumber: 3, title: 'Part 3: Two-way Discussion', prepSeconds: 0, speakSeconds: 240, instructions: 'Read the PDF prompt on the left and record Part 3.', questions: [] }
        ];

  // Phase 1: 'take_note' (UNTIMED — does NOT count down exam timer!)
  // Phase 2: 'recording' (starts timer when ready to speak & record)
  const [phase, setPhase] = useState('take_note');
  const [activePartIdx, setActivePartIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(totalExamSeconds);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [violations, setViolations] = useState([]);

  // Untimed Take Notes per Part (submitted to teacher!)
  const [notesByPart, setNotesByPart] = useState({});

  // Prep timer (for Part 2 Cue Card during Recording phase)
  const [prepCountdown, setPrepCountdown] = useState(null);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [requestingMic, setRequestingMic] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [micError, setMicError] = useState('');
  const [micBars, setMicBars] = useState([6, 10, 8, 12, 7, 9, 6, 10]);
  const [recordingsByPart, setRecordingsByPart] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const animRef = useRef(null);
  const recTimerRef = useRef(null);
  const recSecondsRef = useRef(0);
  const recordingPartIdRef = useRef(null);
  const submittedLock = useRef(false);
  const recordingsRef = useRef(recordingsByPart);
  const notesRef = useRef(notesByPart);
  const violationsRef = useRef(violations);
  const elapsedRef = useRef(elapsedSeconds);
  recordingsRef.current = recordingsByPart;
  notesRef.current = notesByPart;
  violationsRef.current = violations;
  elapsedRef.current = elapsedSeconds;

  const currentPart = parts[activePartIdx] || {};

  // Overall timer ONLY ticks in 'recording' phase — Take Note phase is completely UNTIMED!
  useEffect(() => {
    if (phase !== 'recording') return;
    const id = setInterval(() => {
      setElapsedSeconds((e) => e + 1);
      if (hasCountdown) {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            clearInterval(id);
            handleFinalSubmit(true, 'timeout');
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [phase, hasCountdown]);

  useEffect(() => {
    if (prepCountdown === null || prepCountdown <= 0) return;
    const t = setTimeout(() => setPrepCountdown((p) => (p > 0 ? p - 1 : 0)), 1000);
    return () => clearTimeout(t);
  }, [prepCountdown]);

  useEffect(() => {
    return () => {
      stopVisualizer();
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      if (recTimerRef.current) clearInterval(recTimerRef.current);
    };
  }, []);

  const stopVisualizer = () => {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicBars([6, 10, 8, 12, 7, 9, 6, 10]);
  };

  const startVisualizer = (stream) => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      source.connect(analyser);
      audioCtxRef.current = ctx;

      const data = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(data);
        const bars = Array.from({ length: 8 }, (_, i) => {
          const v = data[i * 2] || 0;
          return Math.max(5, Math.min(30, Math.round((v / 255) * 30)));
        });
        setMicBars(bars);
        animRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // ignore
    }
  };

  const startRecording = async () => {
    setMicError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMicError('Your browser does not support microphone recording (MediaDevices API). Please use Chrome or Edge on localhost/HTTPS.');
      return;
    }

    setRequestingMic(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setRequestingMic(false);
      streamRef.current = stream;
      startVisualizer(stream);

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recordingPartIdRef.current = currentPart.id;
      recSecondsRef.current = 0;
      setRecSeconds(0);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
        const localUrl = URL.createObjectURL(blob);
        const partId = recordingPartIdRef.current;
        const durationSeconds = recSecondsRef.current;

        setRecordingsByPart((prev) => ({
          ...prev,
          [partId]: { blob, localUrl, durationSeconds }
        }));

        stopVisualizer();
        stream.getTracks().forEach((tr) => tr.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setPrepCountdown(null);

      recTimerRef.current = setInterval(() => {
        recSecondsRef.current += 1;
        setRecSeconds(recSecondsRef.current);
        if (isExam && currentPart.speakSeconds && recSecondsRef.current >= currentPart.speakSeconds) {
          stopRecording();
        }
      }, 1000);
    } catch (err) {
      setRequestingMic(false);
      setMicError(`Unable to access microphone (${err.message}). Please allow microphone permission in your browser and try again.`);
    }
  };

  const stopRecording = () => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleFinalSubmit = async (autoSubmitted = false, autoSubmitReason = null, overrideViolations = null) => {
    if (submittedLock.current) return;
    submittedLock.current = true;
    const finalViolations = overrideViolations || [...violationsRef.current];
    setSubmitting(true);

    if (isRecording) {
      stopRecording();
      await new Promise((r) => setTimeout(r, 350));
    }

    try {
      const uploadedRecordings = [];
      for (const part of parts) {
        const rec = recordingsRef.current[part.id];
        if (rec && rec.blob) {
          const uploaded = await uploadFile(rec.blob, `speaking-${part.id}-${Date.now()}.webm`);
          uploadedRecordings.push({
            partId: part.id,
            partTitle: part.title,
            audioUrl: uploaded.url,
            durationSeconds: rec.durationSeconds
          });
        }
      }

      // Build structured notes list for teacher review
      const speakingNotes = parts
        .map((p) => ({
          partId: p.id,
          partTitle: p.title,
          text: String(notesRef.current[p.id] || '').trim()
        }))
        .filter((n) => n.text.length > 0);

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
        answers: {
          speakingNotes
        },
        recordings: uploadedRecordings
      });

      if (document.fullscreenElement) {
        await document.exitFullscreen?.().catch(() => {});
      }

      onComplete(submission);
    } catch (err) {
      submittedLock.current = false;
      setSubmitting(false);
      alert(err.message || 'Failed to submit Speaking attempt. Please try again.');
    }
  };

  const currentRecording = recordingsByPart[currentPart.id];
  const recordedCount = Object.keys(recordingsByPart).length;
  const notedCount = parts.filter((p) => String(notesByPart[p.id] || '').trim().length > 0).length;

  const rightWorkspace = (
    <div style={{ padding: isDirectPdf ? '18px 22px' : 0 }}>
      {/* Phase Switcher Banner: Take Note (Untimed) vs Recording (Timed) */}
      <div
        className="card card-pad"
        style={{
          marginBottom: 16,
          background: phase === 'take_note' ? '#fffbeb' : '#f0fdfa',
          borderColor: phase === 'take_note' ? '#f59e0b' : '#5eead4',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--navy)' }}>
            {phase === 'take_note' ? (
              <>
                <NotebookPen size={18} color="#b45309" /> Step 1: Take Notes & Brainstorm (UNTIMED)
              </>
            ) : (
              <>
                <Mic size={18} color="#0f766e" /> Step 2: Speaking Recording Room ({hasCountdown ? 'Timer Running' : 'Unlimited'})
              </>
            )}
          </div>
          <div style={{ fontSize: 13, color: '#475569', marginTop: 3 }}>
            {phase === 'take_note'
              ? 'The timer is paused while you take notes. Outline your ideas and vocabulary below, then submit them with your recordings for teacher review.'
              : 'Your notes remain visible below while speaking and will be submitted along with your audio recordings.'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          {phase === 'take_note' ? (
            <button
              type="button"
              className="btn btn-crimson"
              onClick={() => setPhase('recording')}
            >
              <PlayCircle size={16} /> Start Recording ({hasCountdown ? 'Timed' : 'Practice'})
            </button>
          ) : (
            !isExam && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={isRecording}
                onClick={() => setPhase('take_note')}
              >
                <NotebookPen size={14} /> Back to Take Notes (Pause Timer)
              </button>
            )
          )}
        </div>
      </div>

      {/* Part Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
        {parts.map((p, idx) => {
          const hasRec = Boolean(recordingsByPart[p.id]);
          const hasNote = Boolean(String(notesByPart[p.id] || '').trim());
          return (
            <button
              key={p.id}
              type="button"
              disabled={isRecording}
              className={`btn btn-sm ${activePartIdx === idx ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => {
                setActivePartIdx(idx);
                setPrepCountdown(null);
              }}
            >
              {hasRec && <CheckCircle2 size={14} color={activePartIdx === idx ? '#4ade80' : '#0f766e'} />}
              {p.title}
              {hasNote && <span style={{ fontSize: 11, opacity: 0.85 }}>(notes)</span>}
            </button>
          );
        })}
      </div>

      {/* Structured Questions / Cue Card (when NOT Direct PDF) */}
      {!isDirectPdf && (
        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: '0 0 6px 0', color: 'var(--navy)' }}>{currentPart.title}</h2>
              <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 14 }}>{currentPart.instructions}</p>
            </div>
            {currentPart.speakSeconds > 0 && (
              <span className="badge badge-neutral">
                Standard speaking duration: {formatClock(currentPart.speakSeconds)}
              </span>
            )}
          </div>

          {currentPart.cueCardTopic && (
            <div className="cue-card">
              <h3>CUE CARD — {currentPart.cueCardTopic}</h3>
              <p style={{ margin: '0 0 8px 0', fontSize: 14, fontWeight: 600 }}>You should say:</p>
              <ul style={{ margin: '0 0 12px 0', paddingLeft: 20, lineHeight: 1.7 }}>
                {(currentPart.cueCardBullets || []).map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
              {phase === 'recording' && currentPart.prepSeconds > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={isRecording}
                    onClick={() => setPrepCountdown(currentPart.prepSeconds)}
                  >
                    <Timer size={14} /> Start Prep Timer ({currentPart.prepSeconds}s)
                  </button>
                  {prepCountdown !== null && (
                    <span className="badge badge-warn" style={{ fontSize: 14, padding: '5px 12px' }}>
                      {prepCountdown > 0 ? `Prep time left: ${formatClock(prepCountdown)}` : 'Prep time is up! Click Start Recording.'}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {(currentPart.questions || []).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h4 style={{ margin: '0 0 8px 0', color: 'var(--navy)' }}>Examiner Questions:</h4>
              <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.85, fontSize: 15 }}>
                {currentPart.questions.map((q, i) => (
                  <li key={i} style={{ marginBottom: 4 }}>{q}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {/* UNTIMED TAKE NOTE BOX (Available in ALL Parts & Submitted to Teacher!) */}
      <div className="card card-pad" style={{ marginBottom: 16, borderColor: '#fcd34d', background: '#fffdf5' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
          <strong style={{ color: '#92400e', display: 'flex', alignItems: 'center', gap: 6, fontSize: 14.5 }}>
            <NotebookPen size={16} /> Take Note — {currentPart.title}
          </strong>
          <span className="badge badge-warn">Untimed • Submitted to Teacher</span>
        </div>
        <textarea
          className="form-control"
          rows={phase === 'take_note' ? 7 : 4}
          placeholder={`Write your outline, keywords, and ideas for ${currentPart.title} here...`}
          value={notesByPart[currentPart.id] || ''}
          onChange={(e) =>
            setNotesByPart((prev) => ({
              ...prev,
              [currentPart.id]: e.target.value
            }))
          }
        />
      </div>

      {/* RECORDING STUDIO (Active in Recording Phase) */}
      {phase === 'recording' ? (
        <div className="card card-pad">
          <h3 style={{ margin: '0 0 12px 0', color: 'var(--navy)' }}>Recording Studio — {currentPart.title}</h3>

          {micError && (
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#991b1b',
                padding: '10px 14px',
                borderRadius: 8,
                marginBottom: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13.5
              }}
            >
              <AlertCircle size={17} /> {micError}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            {!isRecording ? (
              <button
                type="button"
                className="btn btn-crimson"
                style={{ padding: '12px 22px', fontSize: 15 }}
                disabled={isExam && Boolean(currentRecording)}
                onClick={startRecording}
              >
                <Mic size={18} />
                {currentRecording
                  ? isExam
                    ? 'Recorded (Real Exam allows 1 take only)'
                    : 'Re-record this Part'
                  : 'Start Recording'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '12px 22px', fontSize: 15, background: '#111827' }}
                onClick={stopRecording}
              >
                <Square size={16} /> Stop Recording ({formatClock(recSeconds)})
              </button>
            )}

            {isRecording && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#dc2626', fontWeight: 700, fontSize: 13.5 }}>
                  <span className="rec-dot" /> Recording...
                </span>
                <div className="mic-meter" aria-label="Microphone audio level">
                  {micBars.map((h, i) => (
                    <div key={i} className="mic-bar" style={{ height: `${h}px` }} />
                  ))}
                </div>
              </div>
            )}
          </div>

          {currentRecording && (
            <div style={{ marginTop: 16, padding: 14, background: '#f0fdfa', border: '1px solid #99f6e4', borderRadius: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ color: '#0f766e', fontSize: 13.5 }}>
                  ✓ Recorded {currentPart.title} ({formatClock(currentRecording.durationSeconds)})
                </strong>
                {!isExam && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setRecordingsByPart((prev) => {
                        const next = { ...prev };
                        delete next[currentPart.id];
                        return next;
                      });
                    }}
                  >
                    <RotateCcw size={13} /> Delete Recording
                  </button>
                )}
              </div>
              <audio controls src={currentRecording.localUrl} style={{ width: '100%' }} />
            </div>
          )}

          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              Notes written: <strong>{notedCount}/{parts.length}</strong> parts • Recorded: <strong>{recordedCount}/{parts.length}</strong> parts.
            </span>
            <button
              type="button"
              className="btn btn-teal"
              disabled={submitting || isRecording}
              onClick={() => handleFinalSubmit(false, null)}
            >
              <Send size={15} /> {submitting ? 'Submitting...' : 'Submit Notes & Recordings to Teacher'}
            </button>
          </div>
        </div>
      ) : (
        <div className="card card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
            Notes completed for <strong>{notedCount}/{parts.length}</strong> parts. Proceed to Recording or submit your notes directly.
          </span>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={submitting}
              onClick={() => handleFinalSubmit(false, null)}
            >
              <Send size={15} /> Submit Notes Only
            </button>
            <button
              type="button"
              className="btn btn-crimson"
              onClick={() => setPhase('recording')}
            >
              <Mic size={15} /> Proceed to Recording
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="cd-shell">
      <ExamLockdownGuard
        active={isExam && !submitting}
        paused={requestingMic}
        onViolationsChange={setViolations}
        onForceAutoSubmit={(reason, vList) => handleFinalSubmit(true, reason, vList)}
      />

      <header className="cd-topbar">
        <div className="cd-candidate">
          <span className="cd-ielts-logo">IELTS by HAT</span>
          <span>Speaking • {studentName}</span>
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

        <div className={`cd-timer ${phase === 'recording' && hasCountdown && secondsLeft <= 120 ? 'urgent' : ''}`}>
          <Clock size={17} />
          {phase === 'take_note' ? (
            <span>Take Note — Untimed</span>
          ) : hasCountdown ? (
            <span>{formatClock(secondsLeft)} remaining</span>
          ) : (
            <span>{formatClock(elapsedSeconds)} (Unlimited)</span>
          )}
        </div>

        <div className="cd-top-controls">
          {!isExam && (
            <button type="button" className="cd-tool-btn" onClick={onExit} disabled={isRecording}>
              Exit
            </button>
          )}
          <button
            type="button"
            className="btn btn-crimson btn-sm"
            disabled={submitting || isRecording}
            onClick={() => handleFinalSubmit(false, null)}
          >
            <Send size={14} /> {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </header>

      {isDirectPdf ? (
        <div className="cd-workspace">
          <div className="cd-pane" style={{ width: '48%', padding: 0, display: 'flex', flexDirection: 'column' }}>
            <iframe
              title="IELTS Speaking PDF"
              src={resolvePdfEmbedUrl(test.directPdfUrl)}
              style={{ width: '100%', height: '100%', border: 'none', flex: 1 }}
            />
          </div>
          <div className="cd-pane" style={{ flex: 1, background: '#f4f6f9', padding: 0 }}>
            {rightWorkspace}
          </div>
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', background: '#f4f6f9' }}>
          <div className="speaking-studio">{rightWorkspace}</div>
        </div>
      )}
    </div>
  );
}
