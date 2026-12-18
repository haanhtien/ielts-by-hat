import React, { useEffect, useRef, useState } from 'react';
import {
  Highlighter,
  StickyNote,
  Trash2,
  Eraser,
  ZoomIn,
  ZoomOut,
  Loader2,
  AlertTriangle,
  X,
  Square
} from 'lucide-react';
import { isGoogleDriveUrl, resolvePdfEmbedUrl, resolvePdfStreamUrl } from '../utils/media.js';

const IELTS_YELLOW = 'rgba(254, 240, 138, 0.78)';

function makeId() {
  return `cdhl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Merge fragmented client rects on the same visual line into crisp IELTS highlight bars.
 */
function normalizePageRects(clientRects, pageRect) {
  if (!pageRect || pageRect.width <= 0 || pageRect.height <= 0) return [];
  const raw = [];
  for (const r of clientRects) {
    if (r.width < 2 || r.height < 2) continue;
    const left = Math.max(0, ((r.left - pageRect.left) / pageRect.width) * 100);
    const top = Math.max(0, ((r.top - pageRect.top) / pageRect.height) * 100);
    const right = Math.min(100, ((r.right - pageRect.left) / pageRect.width) * 100);
    const bottom = Math.min(100, ((r.bottom - pageRect.top) / pageRect.height) * 100);
    if (right - left < 0.15 || bottom - top < 0.15) continue;
    raw.push({ x: left, y: top, w: right - left, h: bottom - top });
  }
  if (raw.length <= 1) return raw;

  raw.sort((a, b) => a.y - b.y || a.x - b.x);
  const merged = [];
  for (const cur of raw) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      Math.abs(cur.y - prev.y) < Math.max(prev.h, cur.h) * 0.45 &&
      cur.x <= prev.x + prev.w + 0.8
    ) {
      const minX = Math.min(prev.x, cur.x);
      const minY = Math.min(prev.y, cur.y);
      const maxX = Math.max(prev.x + prev.w, cur.x + cur.w);
      const maxY = Math.max(prev.y + prev.h, cur.y + cur.h);
      prev.x = minX;
      prev.y = minY;
      prev.w = maxX - minX;
      prev.h = maxY - minY;
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function PdfPageView({
  pdfDoc,
  pdfjsLib,
  pageNumber,
  targetWidth,
  scanBoxMode,
  highlights,
  onOpenMenuForSelection,
  onOpenMenuForHighlight,
  onOpenNote,
  onAddScanBox
}) {
  const pageBoxRef = useRef(null);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);
  const textLayerTaskRef = useRef(null);

  const [dims, setDims] = useState({ width: targetWidth, height: Math.round(targetWidth * 1.414) });
  const [dragBox, setDragBox] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const cssScale = Math.max(0.4, targetWidth / baseViewport.width);
        const viewport = page.getViewport({ scale: cssScale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        setDims({ width: Math.round(viewport.width), height: Math.round(viewport.height) });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        const ctx = canvas.getContext('2d');
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const renderTask = page.render({
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (cancelled) return;

        const textDiv = textLayerRef.current;
        if (textDiv) {
          textDiv.innerHTML = '';
          textDiv.style.setProperty('--scale-factor', String(viewport.scale));
          if (textLayerTaskRef.current) {
            try {
              textLayerTaskRef.current.cancel();
            } catch {
              // ignore
            }
          }
          const textContent = await page.getTextContent();
          if (cancelled) return;

          if (pdfjsLib.TextLayer) {
            const tl = new pdfjsLib.TextLayer({
              textContentSource: textContent,
              container: textDiv,
              viewport
            });
            textLayerTaskRef.current = tl;
            await tl.render();
          }
        }
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`PDF page ${pageNumber} render error:`, err);
        }
      }
    };

    renderPage();
    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
      try {
        textLayerTaskRef.current?.cancel();
      } catch {
        // ignore
      }
    };
  }, [pdfDoc, pdfjsLib, pageNumber, targetWidth]);

  const findHighlightAtPoint = (clientX, clientY) => {
    const pageEl = pageBoxRef.current;
    if (!pageEl || highlights.length === 0) return null;
    const pageRect = pageEl.getBoundingClientRect();
    const xPct = ((clientX - pageRect.left) / pageRect.width) * 100;
    const yPct = ((clientY - pageRect.top) / pageRect.height) * 100;

    for (let i = highlights.length - 1; i >= 0; i--) {
      const hl = highlights[i];
      if (hl.rects.some((r) => xPct >= r.x && xPct <= r.x + r.w && yPct >= r.y && yPct <= r.y + r.h)) {
        return hl;
      }
    }
    return null;
  };

  const getCurrentSelectionOnPage = () => {
    const sel = window.getSelection();
    const pageEl = pageBoxRef.current;
    if (!sel || sel.isCollapsed || !sel.toString().trim() || !pageEl || sel.rangeCount === 0) {
      return null;
    }
    const range = sel.getRangeAt(0);
    if (!pageEl.contains(range.commonAncestorContainer)) return null;
    const pageRect = pageEl.getBoundingClientRect();
    const rects = normalizePageRects(Array.from(range.getClientRects()), pageRect);
    if (rects.length === 0) return null;
    return {
      text: sel.toString().trim(),
      rects,
      rangeRect: range.getBoundingClientRect()
    };
  };

  // Authentic CD-IELTS Right-Click Context Menu
  const handleContextMenu = (e) => {
    e.preventDefault();
    e.stopPropagation();

    const selData = getCurrentSelectionOnPage();
    if (selData) {
      onOpenMenuForSelection({
        x: e.clientX,
        y: e.clientY,
        pageNumber,
        text: selData.text,
        rects: selData.rects
      });
      return;
    }

    const hitHl = findHighlightAtPoint(e.clientX, e.clientY);
    if (hitHl) {
      onOpenMenuForHighlight({
        x: e.clientX,
        y: e.clientY,
        highlight: hitHl
      });
    }
  };

  // Also show the clean compact CD-IELTS menu right above selected text on mouseup (great for trackpads!)
  const handleMouseUpText = () => {
    if (scanBoxMode) return;
    const selData = getCurrentSelectionOnPage();
    if (!selData) return;
    onOpenMenuForSelection({
      x: Math.max(16, selData.rangeRect.left + selData.rangeRect.width / 2 - 80),
      y: Math.max(54, selData.rangeRect.top - 44),
      pageNumber,
      text: selData.text,
      rects: selData.rects
    });
  };

  // Clicking an existing highlight opens the CD-IELTS Clear / Note menu (if not dragging text)
  const handlePageClick = (e) => {
    if (scanBoxMode) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;

    const hitHl = findHighlightAtPoint(e.clientX, e.clientY);
    if (hitHl) {
      onOpenMenuForHighlight({
        x: e.clientX,
        y: e.clientY,
        highlight: hitHl
      });
    }
  };

  // Optional Area Highlight drag (ONLY when student toggles Scanned PDF mode)
  const getRelPct = (e) => {
    const pageRect = pageBoxRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - pageRect.left) / pageRect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - pageRect.top) / pageRect.height) * 100))
    };
  };

  const handleBoxMouseDown = (e) => {
    if (!scanBoxMode || e.button !== 0) return;
    e.preventDefault();
    const pt = getRelPct(e);
    setDragBox({ startX: pt.x, startY: pt.y, curX: pt.x, curY: pt.y });
  };

  const handleBoxMouseMove = (e) => {
    if (!dragBox) return;
    const pt = getRelPct(e);
    setDragBox((prev) => (prev ? { ...prev, curX: pt.x, curY: pt.y } : null));
  };

  const handleBoxMouseUp = () => {
    if (!dragBox) return;
    const x = Math.min(dragBox.startX, dragBox.curX);
    const y = Math.min(dragBox.startY, dragBox.curY);
    const w = Math.abs(dragBox.curX - dragBox.startX);
    const h = Math.abs(dragBox.curY - dragBox.startY);
    setDragBox(null);
    if (w >= 0.8 && h >= 0.4) {
      onAddScanBox({ pageNumber, rects: [{ x, y, w, h }] });
    }
  };

  return (
    <div
      ref={pageBoxRef}
      className={`pdf-hl-page ${scanBoxMode ? 'mode-box' : 'mode-text'}`}
      style={{ width: dims.width, height: dims.height }}
      onContextMenu={handleContextMenu}
      onMouseUp={scanBoxMode ? handleBoxMouseUp : handleMouseUpText}
      onMouseDown={scanBoxMode ? handleBoxMouseDown : undefined}
      onMouseMove={scanBoxMode ? handleBoxMouseMove : undefined}
      onMouseLeave={scanBoxMode ? handleBoxMouseUp : undefined}
      onClick={handlePageClick}
    >
      <canvas ref={canvasRef} className="pdf-hl-canvas" />

      {/* Official CD-IELTS Yellow Highlight Overlay */}
      <div className="pdf-hl-overlay">
        {highlights.map((hl) =>
          hl.rects.map((r, rIdx) => (
            <div
              key={`${hl.id}-${rIdx}`}
              className="pdf-hl-mark"
              style={{
                left: `${r.x}%`,
                top: `${r.y}%`,
                width: `${r.w}%`,
                height: `${r.h}%`,
                background: IELTS_YELLOW
              }}
            />
          ))
        )}

        {dragBox && (
          <div
            className="pdf-hl-mark"
            style={{
              left: `${Math.min(dragBox.startX, dragBox.curX)}%`,
              top: `${Math.min(dragBox.startY, dragBox.curY)}%`,
              width: `${Math.abs(dragBox.curX - dragBox.startX)}%`,
              height: `${Math.abs(dragBox.curY - dragBox.startY)}%`,
              background: IELTS_YELLOW,
              border: '1.5px dashed #ca8a04'
            }}
          />
        )}
      </div>

      {/* Note pins attached to highlights with notes */}
      {highlights
        .filter((hl) => hl.note && hl.rects[0])
        .map((hl) => {
          const anchor = hl.rects[0];
          return (
            <button
              key={`pin-${hl.id}`}
              type="button"
              className="cd-note-pin"
              title={`Note: ${hl.note}`}
              style={{
                left: `${Math.min(96, anchor.x + anchor.w)}%`,
                top: `${Math.max(0, anchor.y - 0.6)}%`
              }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenNote(hl.id);
              }}
            >
              <StickyNote size={11} />
            </button>
          );
        })}

      {/* Selectable Text Layer */}
      <div
        ref={textLayerRef}
        className="textLayer pdf-hl-textlayer"
        style={{ pointerEvents: scanBoxMode ? 'none' : 'auto' }}
      />

      <div className="pdf-hl-page-badge">Page {pageNumber}</div>
    </div>
  );
}

/**
 * Authentic Official CD-IELTS PDF Viewer:
 *  - Select text + Right-click (or use the inline CD-IELTS menu) -> Highlight / Notes
 *  - Right-click or click any yellow highlight -> Clear / View Note / Clear all
 *  - Optional Scanned-PDF area highlight toggle for image-only PDFs
 */
export default function PdfHighlighterViewer({ url, title = 'IELTS Question PDF' }) {
  const scrollWrapRef = useRef(null);
  const [pdfState, setPdfState] = useState({ loading: true, error: '', doc: null, lib: null, numPages: 0 });
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(620);
  const [scanBoxMode, setScanBoxMode] = useState(false);
  const [highlights, setHighlights] = useState([]);

  // Authentic CD-IELTS context menu state
  // { kind: 'selection', x, y, pageNumber, text, rects } | { kind: 'highlight', x, y, highlight }
  const [ctxMenu, setCtxMenu] = useState(null);
  // Active CD-IELTS sticky note popover: { hlId }
  const [activeNoteId, setActiveNoteId] = useState(null);

  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 120) setContainerWidth(Math.max(280, w - 32));
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(updateWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  useEffect(() => {
    setHighlights([]);
    setCtxMenu(null);
    setActiveNoteId(null);
  }, [url]);

  // Dismiss CD-IELTS context menu on outside mousedown or Escape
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

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let loadingTask = null;

    const loadPdf = async () => {
      setPdfState({ loading: true, error: '', doc: null, lib: null, numPages: 0 });
      try {
        const [pdfjsLib, workerMod] = await Promise.all([
          import('pdfjs-dist'),
          import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
          import('pdfjs-dist/web/pdf_viewer.css')
        ]);
        if (cancelled) return;

        pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
        const streamUrl = resolvePdfStreamUrl(url);
        const docParams = { url: streamUrl, withCredentials: false };

        if (isGoogleDriveUrl(url)) {
          const headRes = await fetch(streamUrl, { method: 'HEAD' });
          if (!headRes.ok) {
            throw new Error(`Unable to stream Google Drive PDF (HTTP ${headRes.status})`);
          }
          const len = Number(headRes.headers.get('content-length') || 0);
          if (len > 0) {
            docParams.length = len;
            docParams.rangeChunkSize = 1024 * 1024;
            docParams.disableStream = true;
          }
        }

        loadingTask = pdfjsLib.getDocument(docParams);
        const doc = await loadingTask.promise;
        if (cancelled) {
          doc.destroy().catch(() => {});
          return;
        }
        setPdfState({ loading: false, error: '', doc, lib: pdfjsLib, numPages: doc.numPages });
      } catch (err) {
        if (!cancelled) {
          console.error('[PdfHighlighterViewer] Falling back to iframe:', err);
          setPdfState({ loading: false, error: err?.message || 'Unable to load PDF', doc: null, lib: null, numPages: 0 });
        }
      }
    };

    loadPdf();
    return () => {
      cancelled = true;
      try {
        loadingTask?.destroy();
      } catch {
        // ignore
      }
    };
  }, [url]);

  const clampMenuPos = (x, y) => ({
    left: Math.max(12, Math.min(window.innerWidth - 190, x)),
    top: Math.max(54, Math.min(window.innerHeight - 140, y))
  });

  const handleApplyHighlight = (openNoteAfter = false) => {
    if (!ctxMenu || ctxMenu.kind !== 'selection') return;
    const newHl = {
      id: makeId(),
      pageNumber: ctxMenu.pageNumber,
      text: ctxMenu.text || '',
      rects: ctxMenu.rects,
      note: ''
    };
    setHighlights((prev) => [...prev, newHl]);
    setCtxMenu(null);
    window.getSelection()?.removeAllRanges();
    if (openNoteAfter) {
      setActiveNoteId(newHl.id);
    }
  };

  const handleClearOne = (id) => {
    setHighlights((prev) => prev.filter((h) => h.id !== id));
    if (activeNoteId === id) setActiveNoteId(null);
    setCtxMenu(null);
  };

  const handleClearAll = () => {
    setHighlights([]);
    setActiveNoteId(null);
    setCtxMenu(null);
  };

  const activeNoteObj = highlights.find((h) => h.id === activeNoteId) || null;
  const pageWidth = Math.round(containerWidth * zoom);

  if (pdfState.error) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%' }}>
        <div
          style={{
            background: '#fffbeb',
            borderBottom: '1px solid #fde68a',
            padding: '6px 12px',
            fontSize: 12,
            color: '#92400e',
            display: 'flex',
            alignItems: 'center',
            gap: 6
          }}
        >
          <AlertTriangle size={14} />
          <span>Fallback PDF viewer active (interactive highlighting unavailable for this external link).</span>
        </div>
        <iframe
          title={title}
          src={resolvePdfEmbedUrl(url)}
          style={{ width: '100%', height: '100%', border: 'none', flex: 1 }}
        />
      </div>
    );
  }

  return (
    <div className="pdf-hl-shell">
      {/* Minimal Official CD-IELTS Top Bar */}
      <div className="pdf-hl-toolbar">
        <span style={{ fontSize: 12, color: '#475569', fontWeight: 500 }}>
          CD-IELTS Tip: Select text and <strong>right-click</strong> to <strong>Highlight</strong> or add <strong>Notes</strong>.
        </span>

        <div className="pdf-hl-toolgroup" style={{ marginLeft: 'auto', gap: 6 }}>
          {highlights.length > 0 && (
            <button
              type="button"
              className="pdf-hl-btn"
              title="Clear all highlights and notes"
              onClick={handleClearAll}
            >
              <Eraser size={13} /> Clear all ({highlights.length})
            </button>
          )}
          <button
            type="button"
            className={`pdf-hl-btn ${scanBoxMode ? 'active' : ''}`}
            title="Use this only if the PDF is a scanned image without selectable text"
            onClick={() => {
              setScanBoxMode((v) => !v);
              setCtxMenu(null);
            }}
          >
            <Square size={12} /> {scanBoxMode ? 'Scanned Mode: ON' : 'Scanned PDF'}
          </button>
          <button
            type="button"
            className="pdf-hl-btn"
            title="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.15) * 100) / 100))}
          >
            <ZoomOut size={14} />
          </button>
          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 40, textAlign: 'center', color: '#334155' }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            className="pdf-hl-btn"
            title="Zoom in"
            onClick={() => setZoom((z) => Math.min(2, Math.round((z + 0.15) * 100) / 100))}
          >
            <ZoomIn size={14} />
          </button>
        </div>
      </div>

      {/* Scrollable PDF Pages */}
      <div ref={scrollWrapRef} className="pdf-hl-scroll">
        {pdfState.loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#475569', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Loader2 size={24} className="spin-icon" />
            <span style={{ fontSize: 13.5, fontWeight: 600 }}>Loading PDF Question Paper...</span>
          </div>
        ) : (
          Array.from({ length: pdfState.numPages }, (_, idx) => (
            <PdfPageView
              key={idx + 1}
              pdfDoc={pdfState.doc}
              pdfjsLib={pdfState.lib}
              pageNumber={idx + 1}
              targetWidth={pageWidth}
              scanBoxMode={scanBoxMode}
              highlights={highlights.filter((h) => h.pageNumber === idx + 1)}
              onOpenMenuForSelection={(data) => setCtxMenu({ kind: 'selection', ...data })}
              onOpenMenuForHighlight={(data) => setCtxMenu({ kind: 'highlight', ...data })}
              onOpenNote={(hlId) => {
                setActiveNoteId(hlId);
                setCtxMenu(null);
              }}
              onAddScanBox={({ pageNumber: pNum, rects }) => {
                setHighlights((prev) => [...prev, { id: makeId(), pageNumber: pNum, text: '', rects, note: '' }]);
              }}
            />
          ))
        )}
      </div>

      {/* Authentic Official CD-IELTS Context Menu (Highlight / Notes / Clear / Clear all) */}
      {ctxMenu && (
        <div
          className="cd-context-menu"
          style={clampMenuPos(ctxMenu.x, ctxMenu.y)}
          onMouseDown={(e) => e.preventDefault()}
        >
          {ctxMenu.kind === 'selection' ? (
            <>
              <button
                type="button"
                className="cd-ctx-item"
                onClick={() => handleApplyHighlight(false)}
              >
                <Highlighter size={14} /> Highlight
              </button>
              <button
                type="button"
                className="cd-ctx-item"
                onClick={() => handleApplyHighlight(true)}
              >
                <StickyNote size={14} /> Notes
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="cd-ctx-item"
                onClick={() => {
                  setActiveNoteId(ctxMenu.highlight.id);
                  setCtxMenu(null);
                }}
              >
                <StickyNote size={14} /> {ctxMenu.highlight.note ? 'View / Edit Note' : 'Notes'}
              </button>
              <button
                type="button"
                className="cd-ctx-item"
                onClick={() => handleClearOne(ctxMenu.highlight.id)}
              >
                <Trash2 size={14} /> Clear
              </button>
              <button
                type="button"
                className="cd-ctx-item danger"
                onClick={handleClearAll}
              >
                <Eraser size={14} /> Clear all
              </button>
            </>
          )}
        </div>
      )}

      {/* Authentic CD-IELTS Yellow Sticky Note Panel */}
      {activeNoteObj && (
        <div className="cd-sticky-note">
          <div className="cd-sticky-note-header">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 12.5 }}>
              <StickyNote size={14} /> Note (Page {activeNoteObj.pageNumber})
            </span>
            <button
              type="button"
              className="cd-sticky-close"
              title="Close note"
              onClick={() => setActiveNoteId(null)}
            >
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
              setHighlights((prev) => prev.map((h) => (h.id === activeNoteObj.id ? { ...h, note: val } : h)));
            }}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', borderTop: '1px solid #fde047' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ background: 'transparent', color: '#991b1b', padding: '2px 6px', fontSize: 11.5 }}
              onClick={() => handleClearOne(activeNoteObj.id)}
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
