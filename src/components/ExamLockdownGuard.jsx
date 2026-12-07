import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Maximize2, AlertTriangle } from 'lucide-react';

export const MAX_VIOLATIONS = 3;

export default function ExamLockdownGuard({ active, paused = false, onViolationsChange, onForceAutoSubmit }) {
  const [violations, setViolations] = useState([]);
  const [warningModal, setWarningModal] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const lastViolationTs = useRef(0);
  const submittedRef = useRef(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const requestFs = async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browser may require explicit user gesture
    }
  };

  useEffect(() => {
    if (!active) return;
    let cleanedUp = false;
    requestFs();

    const recordViolation = (type, message) => {
      if (cleanedUp || submittedRef.current || pausedRef.current) return;
      const now = Date.now();
      if (now - lastViolationTs.current < 1200) return; // debounce paired blur + visibilitychange
      lastViolationTs.current = now;

      const entry = {
        type,
        message,
        timestamp: new Date().toISOString()
      };

      setViolations((prev) => {
        const next = [...prev, entry];
        onViolationsChange?.(next);

        if (next.length >= MAX_VIOLATIONS) {
          submittedRef.current = true;
          setWarningModal({
            fatal: true,
            message: `You have exceeded the exam violation limit (${MAX_VIOLATIONS}/${MAX_VIOLATIONS}: ${message}). Your test is being automatically submitted and reported to your teacher.`
          });
          setTimeout(() => {
            onForceAutoSubmit?.('violations', next);
          }, 1500);
        } else {
          setWarningModal({
            fatal: false,
            count: next.length,
            message
          });
        }
        return next;
      });
    };

    const handleVisibility = () => {
      if (document.hidden) {
        recordViolation('tab_switch', 'Switched to another browser tab or minimized the window');
      }
    };

    const handleBlur = () => {
      // Wait briefly to see if focus left browser window entirely
      setTimeout(() => {
        if (cleanedUp || submittedRef.current || pausedRef.current) return;
        // Clicking inside an embedded PDF iframe keeps focus within the exam page
        if (document.activeElement?.tagName === 'IFRAME') return;
        if (!document.hasFocus()) {
          recordViolation('window_blur', 'Left the exam window for another application or website');
        }
      }, 150);
    };

    const handleFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && !cleanedUp && !submittedRef.current && !pausedRef.current) {
        recordViolation('exit_fullscreen', 'Exited fullscreen mode during Real Exam');
      }
    };

    const handleContextMenu = (e) => {
      e.preventDefault();
    };

    const handleKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const isEditable = tag === 'textarea' || tag === 'input';

      // Block DevTools / View Source / New Tab / Print / Save
      if (
        e.key === 'F12' ||
        (e.ctrlKey && e.shiftKey && ['I', 'J', 'C'].includes(e.key.toUpperCase())) ||
        (e.ctrlKey && ['U', 'S', 'P'].includes(e.key.toUpperCase()))
      ) {
        e.preventDefault();
        return;
      }

      // Block copy/paste outside input/textarea
      if (!isEditable && (e.ctrlKey || e.metaKey) && ['C', 'V', 'X'].includes(e.key.toUpperCase())) {
        e.preventDefault();
      }
    };

    const handleBeforeUnload = (e) => {
      if (!submittedRef.current) {
        e.preventDefault();
        e.returnValue = 'You are in Real Exam mode. Leaving this page will end your test.';
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('blur', handleBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      cleanedUp = true;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }, [active]);

  if (!active) return null;

  return (
    <>
      {!isFullscreen && !warningModal && (
        <div
          style={{
            background: '#991b1b',
            color: '#fff',
            padding: '7px 16px',
            fontSize: '12.5px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px'
          }}
        >
          <AlertTriangle size={15} />
          <span>Real Exam mode requires Fullscreen (Violations: {violations.length}/{MAX_VIOLATIONS}).</span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ background: '#fff', color: '#991b1b', padding: '3px 10px' }}
            onClick={requestFs}
          >
            <Maximize2 size={13} /> Enter Fullscreen
          </button>
        </div>
      )}

      {warningModal && (
        <div className="lockdown-overlay">
          <div className="lockdown-card">
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: '50%',
                background: '#fee2e2',
                color: '#c8102e',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14
              }}
            >
              <ShieldAlert size={32} />
            </div>
            <h2 style={{ margin: '0 0 8px 0', color: '#991b1b' }}>
              {warningModal.fatal ? 'Auto-Submitting Due to Exam Violations!' : 'Real Exam Security Warning!'}
            </h2>
            <p style={{ margin: '0 0 14px 0', color: '#374151', lineHeight: 1.55 }}>
              <strong>Recorded reason:</strong> {warningModal.message}
            </p>
            {!warningModal.fatal && (
              <>
                <div
                  style={{
                    background: '#fef2f2',
                    border: '1px solid #fecaca',
                    borderRadius: 8,
                    padding: '10px 14px',
                    fontSize: 13.5,
                    color: '#991b1b',
                    marginBottom: 18
                  }}
                >
                  Violations recorded: <strong>{warningModal.count} / {MAX_VIOLATIONS}</strong>. Reaching {MAX_VIOLATIONS} violations will immediately lock and auto-submit your exam.
                </div>
                <button
                  type="button"
                  className="btn btn-crimson"
                  style={{ width: '100%', padding: '12px' }}
                  onClick={async () => {
                    await requestFs();
                    setWarningModal(null);
                  }}
                >
                  <Maximize2 size={16} /> Return to Fullscreen & Resume Exam
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
