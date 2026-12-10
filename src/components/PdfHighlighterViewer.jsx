import React, { useEffect, useRef, useState } from 'react';
import {
  Highlighter,
  Square,
  Eraser,
  Undo2,
  ZoomIn,
  ZoomOut,
  Loader2,
  AlertTriangle
} from 'lucide-react';
import { isGoogleDriveUrl, resolvePdfEmbedUrl, resolvePdfStreamUrl } from '../utils/media.js';

const HL_COLORS = [
  { id: 'yellow', label: 'Yellow', bg: 'rgba(254, 240, 138, 0.72)', border: '#ca8a04' },
  { id: 'green', label: 'Green', bg: 'rgba(187, 247, 208, 0.72)', border: '#16a34a' },
  { id: 'pink', label: 'Pink', bg: 'rgba(254, 205, 211, 0.72)', border: '#e11d48' },
  { id: 'blue', label: 'Blue', bg: 'rgba(191, 219, 254, 0.72)', border: '#2563eb' }
];

function makeId() {
  return `phl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Merge fragmented client rects on the same visual line so highlights look crisp and continuous.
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
    if (right - left < 0.2 || bottom - top < 0.2) continue;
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
  toolMode,
  activeColor,
  highlights,
  onAddHighlight,
  onRemoveHighlight
}) {
  const pageBoxRef = useRef(null);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const renderTaskRef = useRef(null);
  const textLayerTaskRef = useRef(null);

  const [dims, setDims] = useState({ width: targetWidth, height: Math.round(targetWidth * 1.414) });
  const [dragBox, setDragBox] = useState(null); // { startX, startY, curX, curY } in %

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

        // Render aligned selectable TextLayer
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

  // Text-selection highlight on mouseup
  const handleMouseUpText = () => {
    if (toolMode !== 'text') return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) return;
    const pageEl = pageBoxRef.current;
    if (!pageEl || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!pageEl.contains(range.commonAncestorContainer)) return;

    const pageRect = pageEl.getBoundingClientRect();
    const rects = normalizePageRects(Array.from(range.getClientRects()), pageRect);
    if (rects.length > 0) {
      onAddHighlight({
        id: makeId(),
        pageNumber,
        color: activeColor,
        rects
      });
    }
    sel.removeAllRanges();
  };

  // Click existing highlight to erase (when NOT dragging a text selection)
  const handlePageClick = (e) => {
    if (toolMode === 'box') return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return;
    const pageEl = pageBoxRef.current;
    if (!pageEl || highlights.length === 0) return;

    const pageRect = pageEl.getBoundingClientRect();
    const xPct = ((e.clientX - pageRect.left) / pageRect.width) * 100;
    const yPct = ((e.clientY - pageRect.top) / pageRect.height) * 100;

    // Check top-most highlight first
    for (let i = highlights.length - 1; i >= 0; i--) {
      const hl = highlights[i];
      const hit = hl.rects.some(
        (r) => xPct >= r.x && xPct <= r.x + r.w && yPct >= r.y && yPct <= r.y + r.h
      );
      if (hit) {
        onRemoveHighlight(hl.id);
        return;
      }
    }
  };

  // Box / Area highlight mode (works on scanned PDFs, charts, maps & tables!)
  const getRelPct = (e) => {
    const pageRect = pageBoxRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - pageRect.left) / pageRect.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - pageRect.top) / pageRect.height) * 100))
    };
  };

  const handleBoxMouseDown = (e) => {
    if (toolMode !== 'box' || e.button !== 0) return;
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
      onAddHighlight({
        id: makeId(),
        pageNumber,
        color: activeColor,
        rects: [{ x, y, w, h }]
      });
    } else if (highlights.length > 0) {
      // Tiny click in box mode -> check if clicking an existing highlight to erase it
      for (let i = highlights.length - 1; i >= 0; i--) {
        const hl = highlights[i];
        const hit = hl.rects.some(
          (r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
        );
        if (hit) {
          onRemoveHighlight(hl.id);
          return;
        }
      }
    }
  };

  const colorObj = HL_COLORS.find((c) => c.id === activeColor) || HL_COLORS[0];

  return (
    <div
      ref={pageBoxRef}
      className={`pdf-hl-page ${toolMode === 'box' ? 'mode-box' : 'mode-text'}`}
      style={{ width: dims.width, height: dims.height }}
      onMouseUp={toolMode === 'box' ? handleBoxMouseUp : handleMouseUpText}
      onMouseDown={toolMode === 'box' ? handleBoxMouseDown : undefined}
      onMouseMove={toolMode === 'box' ? handleBoxMouseMove : undefined}
      onMouseLeave={toolMode === 'box' ? handleBoxMouseUp : undefined}
      onClick={handlePageClick}
    >
      <canvas ref={canvasRef} className="pdf-hl-canvas" />

      {/* Highlight Layer (mix-blend-mode: multiply keeps underlying PDF text crisp!) */}
      <div className="pdf-hl-overlay">
        {highlights.map((hl) => {
          const cObj = HL_COLORS.find((c) => c.id === hl.color) || HL_COLORS[0];
          return hl.rects.map((r, rIdx) => (
            <div
              key={`${hl.id}-${rIdx}`}
              className="pdf-hl-mark"
              style={{
                left: `${r.x}%`,
                top: `${r.y}%`,
                width: `${r.w}%`,
                height: `${r.h}%`,
                background: cObj.bg
              }}
            />
          ));
        })}

        {dragBox && (
          <div
            className="pdf-hl-mark"
            style={{
              left: `${Math.min(dragBox.startX, dragBox.curX)}%`,
              top: `${Math.min(dragBox.startY, dragBox.curY)}%`,
              width: `${Math.abs(dragBox.curX - dragBox.startX)}%`,
              height: `${Math.abs(dragBox.curY - dragBox.startY)}%`,
              background: colorObj.bg,
              border: `1.5px dashed ${colorObj.border}`
            }}
          />
        )}
      </div>

      {/* Selectable Text Layer (enabled in text highlight mode) */}
      <div
        ref={textLayerRef}
        className="textLayer pdf-hl-textlayer"
        style={{ pointerEvents: toolMode === 'text' ? 'auto' : 'none' }}
      />

      <div className="pdf-hl-page-badge">Page {pageNumber}</div>
    </div>
  );
}

/**
 * Interactive PDF Viewer with built-in Text & Area Highlighter for Direct PDF IELTS exams.
 * Supports Supabase PDFs, local PDFs, and Google Drive PDFs (via Range streaming proxy),
 * with automatic <iframe> fallback if a PDF source blocks binary fetching.
 */
export default function PdfHighlighterViewer({ url, title = 'IELTS Question PDF' }) {
  const scrollWrapRef = useRef(null);
  const [pdfState, setPdfState] = useState({ loading: true, error: '', doc: null, lib: null, numPages: 0 });
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(620);
  const [toolMode, setToolMode] = useState('text'); // 'text' | 'box'
  const [activeColor, setActiveColor] = useState('yellow');
  const [highlights, setHighlights] = useState([]);

  // Track container width smoothly when user drags the CD-IELTS split-screen resizer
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

  // Reset highlights when switching tests/PDFs
  useEffect(() => {
    setHighlights([]);
  }, [url]);

  // Lazy-load pdfjs-dist & open PDF document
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

        // For Google Drive proxy PDFs, fetch exact total byte length via HEAD so pdf.js streams in 1 MB Range chunks!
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

  const addHighlight = (hl) => {
    setHighlights((prev) => [...prev, hl]);
  };

  const removeHighlight = (id) => {
    setHighlights((prev) => prev.filter((h) => h.id !== id));
  };

  const undoHighlight = () => {
    setHighlights((prev) => prev.slice(0, -1));
  };

  const pageWidth = Math.round(containerWidth * zoom);

  // Graceful fallback to native iframe if PDF cannot be fetched directly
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
      {/* Compact Highlighter & Zoom Toolbar */}
      <div className="pdf-hl-toolbar">
        <div className="pdf-hl-toolgroup">
          <button
            type="button"
            className={`pdf-hl-btn ${toolMode === 'text' ? 'active' : ''}`}
            title="Select text on PDF to highlight (click any highlight to remove)"
            onClick={() => setToolMode('text')}
          >
            <Highlighter size={14} /> Text Highlight
          </button>
          <button
            type="button"
            className={`pdf-hl-btn ${toolMode === 'box' ? 'active' : ''}`}
            title="Drag a highlight box anywhere (works on scanned PDFs, charts & maps)"
            onClick={() => setToolMode('box')}
          >
            <Square size={13} /> Area Highlight
          </button>
        </div>

        {/* Highlight Color Swatches */}
        <div className="pdf-hl-toolgroup" style={{ gap: 5 }}>
          {HL_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              title={`Highlight ${c.label}`}
              aria-label={`Highlight ${c.label}`}
              onClick={() => setActiveColor(c.id)}
              style={{
                width: 18,
                height: 18,
                borderRadius: '50%',
                border: `2px solid ${activeColor === c.id ? c.border : '#cbd5e1'}`,
                background: c.bg.replace('0.72', '1'),
                padding: 0,
                cursor: 'pointer',
                boxShadow: activeColor === c.id ? `0 0 0 1.5px ${c.border}` : 'none'
              }}
            />
          ))}
        </div>

        {/* Undo / Clear Highlights */}
        {highlights.length > 0 && (
          <div className="pdf-hl-toolgroup">
            <button
              type="button"
              className="pdf-hl-btn"
              title="Undo last highlight"
              onClick={undoHighlight}
            >
              <Undo2 size={13} />
            </button>
            <button
              type="button"
              className="pdf-hl-btn"
              title="Clear all highlights"
              onClick={() => setHighlights([])}
            >
              <Eraser size={13} /> Clear ({highlights.length})
            </button>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="pdf-hl-toolgroup" style={{ marginLeft: 'auto' }}>
          <button
            type="button"
            className="pdf-hl-btn"
            title="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.15) * 100) / 100))}
          >
            <ZoomOut size={14} />
          </button>
          <span style={{ fontSize: 12, fontWeight: 700, minWidth: 42, textAlign: 'center', color: '#334155' }}>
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

      {/* Tip strip */}
      <div className="pdf-hl-tip">
        {toolMode === 'text'
          ? 'Drag across text to highlight immediately • Click any highlight to remove • Use Area Highlight for scanned PDFs/charts.'
          : 'Drag a rectangle anywhere on the page to highlight (great for scanned PDFs & diagrams) • Click a highlight to remove.'}
      </div>

      {/* Scrollable PDF Pages Area */}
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
              toolMode={toolMode}
              activeColor={activeColor}
              highlights={highlights.filter((h) => h.pageNumber === idx + 1)}
              onAddHighlight={addHighlight}
              onRemoveHighlight={removeHighlight}
            />
          ))
        )}
      </div>
    </div>
  );
}
