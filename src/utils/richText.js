const ALLOWED_TAGS = new Set([
  'P',
  'BR',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'SUB',
  'SUP',
  'UL',
  'OL',
  'LI',
  'H1',
  'H2',
  'H3',
  'H4',
  'BLOCKQUOTE',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD'
]);

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'TITLE', 'HEAD', 'XML']);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isRichHtml(val) {
  if (typeof val !== 'string') return false;
  return /<(?:p|br|strong|b|em|i|u|ul|ol|li|h[1-4]|table|div|blockquote|sub|sup)\b[^>]*>/i.test(val);
}

/**
 * Convert plain text (with single or double line breaks) into clean <p> blocks
 * so paragraphs always render with proper visual spacing.
 */
export function plainTextToRichHtml(text) {
  const raw = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!raw.trim()) return '';

  // If there are blank-line separated paragraphs, preserve paragraph breaks AND inner line breaks.
  // If there are only single newlines (common when pasting from PDF / Word plain text), treat each non-empty line as its own paragraph!
  const hasDoubleNewline = /\n\s*\n/.test(raw);
  const blocks = hasDoubleNewline
    ? raw.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
    : raw.split('\n').map((b) => b.trim()).filter(Boolean);

  return blocks
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');
}

function sanitizeNode(node, doc) {
  if (node.nodeType === 3) {
    return doc.createTextNode(node.nodeValue || '');
  }
  if (node.nodeType !== 1) return null;

  const tag = node.tagName.toUpperCase();
  if (SKIP_TAGS.has(tag)) return null;

  // Detect Word / Google Docs inline formatting styles on <span>, <font>, <div>, <p>
  const styleAttr = String(node.getAttribute('style') || '').toLowerCase();
  const fwMatch = styleAttr.match(/font-weight\s*:\s*([^;]+)/);
  const fwVal = fwMatch ? fwMatch[1].trim() : '';
  const isBoldStyle = fwVal === 'bold' || fwVal === 'bolder' || (Number(fwVal) >= 600 && !Number.isNaN(Number(fwVal)));
  const isItalicStyle = /font-style\s*:\s*italic/.test(styleAttr);
  const isUnderlineStyle = /text-decoration[^:]*:\s*[^;]*underline/.test(styleAttr);

  const buildChildren = () => {
    const frag = doc.createDocumentFragment();
    node.childNodes.forEach((child) => {
      const clean = sanitizeNode(child, doc);
      if (clean) frag.appendChild(clean);
    });
    return frag;
  };

  const wrapInlineStyles = (inner) => {
    let wrapped = inner;
    if (isUnderlineStyle && tag !== 'U') {
      const u = doc.createElement('u');
      u.appendChild(wrapped);
      wrapped = u;
    }
    if (isItalicStyle && tag !== 'EM' && tag !== 'I') {
      const em = doc.createElement('em');
      em.appendChild(wrapped);
      wrapped = em;
    }
    if (isBoldStyle && tag !== 'STRONG' && tag !== 'B') {
      const strong = doc.createElement('strong');
      strong.appendChild(wrapped);
      wrapped = strong;
    }
    return wrapped;
  };

  if (tag === 'BR') {
    return doc.createElement('br');
  }

  // Convert <div> blocks (from contentEditable / Google Docs / Word) into clean <p> when they contain text/inline nodes
  if (tag === 'DIV' || tag === 'SECTION' || tag === 'ARTICLE') {
    const children = buildChildren();
    const hasBlockChild = [...children.childNodes].some(
      (n) => n.nodeType === 1 && ['P', 'DIV', 'UL', 'OL', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'BLOCKQUOTE'].includes(n.tagName)
    );
    if (hasBlockChild) {
      return children;
    }
    const p = doc.createElement('p');
    p.appendChild(wrapInlineStyles(children));
    return p;
  }

  // Unwrap <span> / <font> / <a> while preserving bold/italic/underline styles
  if (!ALLOWED_TAGS.has(tag)) {
    return wrapInlineStyles(buildChildren());
  }

  // Normalize <b> -> <strong>, <i> -> <em>, <h1>/<h2> -> <h3>
  const targetTag =
    tag === 'B' ? 'strong' : tag === 'I' ? 'em' : tag === 'H1' || tag === 'H2' ? 'h3' : tag.toLowerCase();
  const el = doc.createElement(targetTag);

  if (tag === 'TD' || tag === 'TH') {
    const colspan = node.getAttribute('colspan');
    const rowspan = node.getAttribute('rowspan');
    if (colspan && /^\d+$/.test(colspan)) el.setAttribute('colspan', colspan);
    if (rowspan && /^\d+$/.test(rowspan)) el.setAttribute('rowspan', rowspan);
  }

  el.appendChild(wrapInlineStyles(buildChildren()));
  return el;
}

/**
 * Sanitize pasted or stored rich HTML while preserving bold, italic, underline,
 * headings, lists, tables, line breaks, and clean paragraph spacing.
 */
export function sanitizeRichHtml(dirtyHtml) {
  const raw = String(dirtyHtml || '');
  if (!raw.trim()) return '';
  if (typeof DOMParser === 'undefined') return raw;

  try {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(raw, 'text/html');
    const outDoc = document.implementation.createHTMLDocument('');
    const container = outDoc.createElement('div');

    parsed.body.childNodes.forEach((child) => {
      const clean = sanitizeNode(child, outDoc);
      if (clean) container.appendChild(clean);
    });

    // Wrap loose top-level text/inline runs into <p> blocks so paragraphs space apart consistently
    const normalized = outDoc.createElement('div');
    let inlineBuf = null;
    const flushBuf = () => {
      if (inlineBuf && inlineBuf.textContent.trim()) {
        normalized.appendChild(inlineBuf);
      }
      inlineBuf = null;
    };

    const blockTags = new Set(['P', 'UL', 'OL', 'H3', 'H4', 'BLOCKQUOTE', 'TABLE']);
    [...container.childNodes].forEach((n) => {
      if (n.nodeType === 1 && blockTags.has(n.tagName)) {
        flushBuf();
        // Skip completely empty paragraphs unless they have a table/list
        if (n.tagName === 'P' && !n.textContent.trim() && !n.querySelector('br')) return;
        normalized.appendChild(n);
      } else {
        if (!inlineBuf) inlineBuf = outDoc.createElement('p');
        inlineBuf.appendChild(n);
      }
    });
    flushBuf();

    return normalized.innerHTML.trim();
  } catch {
    return plainTextToRichHtml(raw);
  }
}

/**
 * Convert ANY stored value (Rich HTML string, legacy plain text string, or legacy array of paragraphs)
 * into clean, safe HTML ready for rendering or loading into RichTextEditor.
 */
export function toRenderableRichHtml(val) {
  if (Array.isArray(val)) {
    const joined = val.map((x) => String(x || '').trim()).filter(Boolean);
    if (joined.length === 0) return '';
    if (joined.some((x) => isRichHtml(x))) {
      return joined.map((x) => (isRichHtml(x) ? sanitizeRichHtml(x) : plainTextToRichHtml(x))).join('');
    }
    return joined.map((x) => `<p>${escapeHtml(x).replace(/\n/g, '<br />')}</p>`).join('');
  }
  const str = String(val || '');
  if (!str.trim()) return '';
  if (isRichHtml(str)) return sanitizeRichHtml(str);
  return plainTextToRichHtml(str);
}

/**
 * Strip HTML tags to plain text (for previews / word counts).
 */
export function richHtmlToPlainText(val) {
  if (Array.isArray(val)) return val.join('\n\n');
  const str = String(val || '');
  if (!isRichHtml(str)) return str;
  if (typeof DOMParser === 'undefined') return str.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const doc = new DOMParser().parseFromString(str, 'text/html');
  return (doc.body.textContent || '').trim();
}
