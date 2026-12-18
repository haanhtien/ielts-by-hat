import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Highlighter, StickyNote, Trash2, Eraser, X } from 'lucide-react';
import { toRenderableRichHtml } from '../utils/richText.js';

function makeHlId() {
  return `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Authentic Official CD-IELTS Highlighter & Notes component for Structured Passages / Prompts.
 *  - Select text + Right-click (or click the compact menu) -> Highlight / Notes
 *  - Right-click or click any yellow highlight -> Notes / Clear / Clear all
 */
export default function HighlightableText({ content, paragraphs = [], resetKey }) {
  const containerRef = useRef(null);
  const savedRangeRef = useRef(null);

  // { kind: 'selection', x, y, text } | { kind: 'highlight', x, y, hlId }
  const [ctxMenu, setCtxMenu] = useState(null);
  const [notesById, setNotesById] = useState({});
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [highlightCount, setHighlightCount] = useState(0);

  const htmlObj = useMemo(
    () => ({ __html: toRenderableRichHtml(content !== undefined ? content : paragraphs) }),
    [content, paragraphs]
  );

  useEffect(() => {
    setCtxMenu(null);
    setNotesById({});
    setActiveNoteId(null);
    setHighlightCount(0);
  }, [resetKey]);

  useEffect(() => {
    if (!ctxMenu) return;
    const onDown = (e) => {
      if (e.target?.closest?.('.cd-context-menu')) return;
      setCtxMenu(null);
    };
    const onKey = (e) => {
      if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c')) {
        setCtxMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ctxMenu]);

  const captureSelectionRange = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim() || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!containerRef.current || !containerRef.current.contains(range.commonAncestorContainer)) return null;
    savedRangeRef.current = range.cloneRange();
    return {
      text: sel.toString().trim(),
      rect: range.getBoundingClientRect()
    };
  };

  const handleMouseUp = () => {
    const captured = captureSelectionRange();
    if (!captured) return;
    setCtxMenu({
      kind: 'selection',
      x: Math.max(16, captured.rect.left + captured.rect.width / 2 - 80),
      y: Math.max(54, captured.rect.top - 44),
      text: captured.text
    });
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const captured = captureSelectionRange();
    if (captured) {
      setCtxMenu({
        kind: 'selection',
        x: e.clientX,
        y: e.clientY,
        text: captured.text
      });
      return;
    }

    const mark = e.target?.closest?.('mark.ielts-hl');
    if (mark && mark.dataset?.hlId) {
      setCtxMenu({
        kind: 'highlight',
        x: e.clientX,
        y: e.clientY,
        hlId: mark.dataset.hlId
      });
    }
  };

  const applyHighlight = (openNoteAfter = false) => {
    const range = savedRangeRef.current;
    if (!range || range.collapsed) {
      setCtxMenu(null);
      return;
    }
    const hlId = makeHlId();
    const selectedText = range.toString().trim();
    try {
      const mark = document.createElement('mark');
      mark.className = 'ielts-hl';
      mark.dataset.hlId = hlId;
      mark.title = 'Right-click or click to Clear / Add Note';
      const fragment = range.extractContents();
      mark.appendChild(fragment);
      range.insertNode(mark);
      window.getSelection()?.removeAllRanges();
      savedRangeRef.current = null;
      setHighlightCount((c) => c + 1);
      if (openNoteAfter) {
        setNotesById((prev) => ({ ...prev, [hlId]: { text: selectedText, note: '' } }));
        setActiveNoteId(hlId);
      } else {
        setNotesById((prev) => ({ ...prev, [hlId]: { text: selectedText, note: '' } }));
      }
    } catch {
      // ignore cross-block partial selection
    }
    setCtxMenu(null);
  };

  const clearOneHighlight = (hlId) => {
    if (!containerRef.current) return;
    const mark = containerRef.current.querySelector(`mark.ielts-hl[data-hl-id="${hlId}"]`);
    if (mark) {
      const parent = mark.parentNode;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      parent.normalize();
      setHighlightCount((c) => Math.max(0, c - 1));
    }
    setNotesById((prev) => {
      const next = { ...prev };
      delete next[hlId];
      return next;
    });
    if (activeNoteId === hlId) setActiveNoteId(null);
    setCtxMenu(null);
  };

  const clearAllHighlights = () => {
    if (!containerRef.current) return;
    const marks = containerRef.current.querySelectorAll('mark.ielts-hl');
    marks.forEach((mark) => {
      const parent = mark.parentNode;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      parent.normalize();
    });
    setHighlightCount(0);
    setNotesById({});
    setActiveNoteId(null);
    setCtxMenu(null);
  };

  const handleClickContainer = (e) => {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    const mark = e.target?.closest?.('mark.ielts-hl');
    if (mark && mark.dataset?.hlId) {
      setCtxMenu({
        kind: 'highlight',
        x: e.clientX,
        y: e.clientY,
        hlId: mark.dataset.hlId
      });
    }
  };

  const clampMenuPos = (x, y) => ({
    left: Math.max(12, Math.min(window.innerWidth - 190, x)),
    top: Math.max(54, Math.min(window.innerHeight - 140, y))
  });

  const activeNoteObj = activeNoteId ? notesById[activeNoteId] : null;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, opacity: 0.78 }}>
          CD-IELTS Tip: Select text and <strong>right-click</strong> to <strong>Highlight</strong> or add <strong>Notes</strong>.
        </span>
        {highlightCount > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={clearAllHighlights}>
            <Eraser size={13} /> Clear all ({highlightCount})
          </button>
        )}
      </div>

      <div
        key={resetKey}
        ref={containerRef}
        className="rich-content passage-serif"
        onMouseUp={handleMouseUp}
        onContextMenu={handleContextMenu}
        onClick={handleClickContainer}
        dangerouslySetInnerHTML={htmlObj}
      />

      {/* Authentic Official CD-IELTS Context Menu */}
      {ctxMenu && (
        <div
          className="cd-context-menu"
          style={clampMenuPos(ctxMenu.x, ctxMenu.y)}
          onMouseDown={(e) => e.preventDefault()}
        >
          {ctxMenu.kind === 'selection' ? (
            <>
              <button type="button" className="cd-ctx-item" onClick={() => applyHighlight(false)}>
                <Highlighter size={14} /> Highlight
              </button>
              <button type="button" className="cd-ctx-item" onClick={() => applyHighlight(true)}>
                <StickyNote size={14} /> Notes
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="cd-ctx-item"
                onClick={() => {
                  setActiveNoteId(ctxMenu.hlId);
                  setCtxMenu(null);
                }}
              >
                <StickyNote size={14} /> {notesById[ctxMenu.hlId]?.note ? 'View / Edit Note' : 'Notes'}
              </button>
              <button type="button" className="cd-ctx-item" onClick={() => clearOneHighlight(ctxMenu.hlId)}>
                <Trash2 size={14} /> Clear
              </button>
              <button type="button" className="cd-ctx-item danger" onClick={clearAllHighlights}>
                <Eraser size={14} /> Clear all
              </button>
            </>
          )}
        </div>
      )}

      {/* Authentic CD-IELTS Yellow Sticky Note */}
      {activeNoteId && activeNoteObj && (
        <div className="cd-sticky-note">
          <div className="cd-sticky-note-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 12.5 }}>
              <StickyNote size={14} /> Exam Note
            </span>
            <button type="button" className="cd-sticky-close" onClick={() => setActiveNoteId(null)}>
              <X size={14} />
            </button>
          </div>
          {activeNoteObj.text && (
            <div className="cd-sticky-quote">
              “{activeNoteObj.text.length > 80 ? `${activeNoteObj.text.slice(0, 80)}...` : activeNoteObj.text}”
            </div>
          )}
          <textarea
            className="cd-sticky-textarea"
            rows={4}
            autoFocus
            placeholder="Type your note here..."
            value={activeNoteObj.note || ''}
            onChange={(e) => {
              const val = e.target.value;
              setNotesById((prev) => ({
                ...prev,
                [activeNoteId]: { ...(prev[activeNoteId] || { text: '' }), note: val }
              }));
              const mark = containerRef.current?.querySelector(`mark.ielts-hl[data-hl-id="${activeNoteId}"]`);
              if (mark) {
                mark.classList.toggle('has-note', Boolean(val.trim()));
                mark.title = val.trim() ? `Note: ${val.trim()}` : 'Right-click or click to Clear / Add Note';
              }
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderTop: '1px solid #fde047' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'transparent', color: '#991b1b', padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => clearOneHighlight(activeNoteId)}
            >
              Clear Highlight
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: '#0f2942', color: '#fff', padding: '3px 10px', fontSize: 11.5 }}
              onClick={() => setActiveNoteId(null)}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
