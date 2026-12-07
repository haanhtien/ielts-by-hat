import React, { useRef, useState } from 'react';
import { Highlighter, Eraser } from 'lucide-react';

/**
 * Authentic CD-IELTS Highlighter component.
 * Allows selecting text within paragraphs and toggling yellow highlight marks.
 */
export default function HighlightableText({ paragraphs = [], resetKey }) {
  const containerRef = useRef(null);
  const [hlPopup, setHlPopup] = useState(null);
  const [highlightCount, setHighlightCount] = useState(0);

  const handleMouseUp = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      setHlPopup(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!containerRef.current || !containerRef.current.contains(range.commonAncestorContainer)) {
      setHlPopup(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    setHlPopup({
      top: Math.max(60, rect.top - 38),
      left: Math.min(window.innerWidth - 130, rect.left + rect.width / 2 - 50)
    });
  };

  const applyHighlight = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) {
      setHlPopup(null);
      return;
    }
    try {
      const range = sel.getRangeAt(0);
      const mark = document.createElement('mark');
      mark.className = 'ielts-hl';
      mark.title = 'Click to remove highlight';
      const fragment = range.extractContents();
      mark.appendChild(fragment);
      range.insertNode(mark);
      sel.removeAllRanges();
      setHighlightCount((c) => c + 1);
    } catch {
      // ignore cross-block complex selection
    }
    setHlPopup(null);
  };

  const handleClickContainer = (e) => {
    if (e.target && e.target.tagName === 'MARK' && e.target.classList.contains('ielts-hl')) {
      const mark = e.target;
      const parent = mark.parentNode;
      while (mark.firstChild) {
        parent.insertBefore(mark.firstChild, mark);
      }
      parent.removeChild(mark);
      parent.normalize();
      setHighlightCount((c) => Math.max(0, c - 1));
    }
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
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>
          CD-IELTS Tip: Select text to highlight in yellow (click any highlighted phrase to remove).
        </span>
        {highlightCount > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={clearAllHighlights}>
            <Eraser size={13} /> Clear Highlights ({highlightCount})
          </button>
        )}
      </div>

      <div
        key={resetKey}
        ref={containerRef}
        onMouseUp={handleMouseUp}
        onClick={handleClickContainer}
      >
        {paragraphs.map((p, idx) => (
          <p key={idx} className="passage-para">
            {p}
          </p>
        ))}
      </div>

      {hlPopup && (
        <button
          type="button"
          className="hl-floating-btn"
          style={{ top: hlPopup.top, left: hlPopup.left }}
          onMouseDown={(e) => {
            e.preventDefault();
            applyHighlight();
          }}
        >
          <Highlighter size={13} /> Highlight
        </button>
      )}
    </div>
  );
}
