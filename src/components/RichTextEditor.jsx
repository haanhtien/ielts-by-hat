import React, { useEffect, useRef } from 'react';
import { Bold, Italic, Underline, List, ListOrdered, Heading3, RemoveFormatting } from 'lucide-react';
import { sanitizeRichHtml, plainTextToRichHtml, toRenderableRichHtml } from '../utils/richText.js';

/**
 * Lightweight Rich Text Editor for IELTS Passages, Writing Prompts, Listening Notes & Instructions.
 * - Preserves Bold, Italic, Underline, Headings, Lists, Tables, and Paragraph spacing when pasting
 *   from Microsoft Word, Google Docs, Chrome, or PDFs.
 * - Full Enter key support (creates clean new paragraphs without submitting the enclosing form).
 */
export default function RichTextEditor({
  value = '',
  onChange,
  placeholder = 'Type or paste formatted text here (Ctrl+B bold, Ctrl+I italic, Enter for new paragraph)...',
  minHeight = 140,
  compact = false
}) {
  const editorRef = useRef(null);
  const lastHtmlRef = useRef('');

  // Sync external value changes (e.g. switching tests, opening editor, PDF import) without jumping caret while typing
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalized = toRenderableRichHtml(value);
    if (normalized !== lastHtmlRef.current && el.innerHTML !== normalized) {
      el.innerHTML = normalized;
      lastHtmlRef.current = normalized;
    }
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    // Treat empty editor (<br> or empty <p><br></p>) as ''
    const plain = (el.textContent || '').trim();
    const out = plain ? html : '';
    lastHtmlRef.current = out;
    onChange?.(out);
  };

  const execFormat = (cmd, arg = null) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    try {
      document.execCommand(cmd, false, arg);
    } catch {
      // ignore unsupported command
    }
    emitChange();
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const htmlData = e.clipboardData?.getData('text/html') || '';
    const plainData = e.clipboardData?.getData('text/plain') || '';

    let cleanHtml = '';
    if (htmlData.trim()) {
      cleanHtml = sanitizeRichHtml(htmlData);
    }
    if (!cleanHtml && plainData) {
      cleanHtml = plainTextToRichHtml(plainData);
    }
    if (!cleanHtml) return;

    const el = editorRef.current;
    if (!el) return;
    el.focus();

    try {
      document.execCommand('insertHTML', false, cleanHtml);
    } catch {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        const frag = range.createContextualFragment(cleanHtml);
        range.insertNode(frag);
      }
    }
    emitChange();
  };

  const handleKeyDown = (e) => {
    // Prevent Enter from ever accidentally submitting the enclosing <form>
    if (e.key === 'Enter') {
      e.stopPropagation();
    }
  };

  const handleBlur = () => {
    const el = editorRef.current;
    if (!el) return;
    const plain = (el.textContent || '').trim();
    if (!plain) {
      lastHtmlRef.current = '';
      onChange?.('');
      return;
    }
    const cleaned = sanitizeRichHtml(el.innerHTML);
    if (cleaned !== el.innerHTML) {
      el.innerHTML = cleaned;
    }
    lastHtmlRef.current = cleaned;
    onChange?.(cleaned);
  };

  const toolbarButtons = [
    { icon: Bold, title: 'Bold (Ctrl+B)', action: () => execFormat('bold') },
    { icon: Italic, title: 'Italic (Ctrl+I)', action: () => execFormat('italic') },
    { icon: Underline, title: 'Underline (Ctrl+U)', action: () => execFormat('underline') },
    ...(compact
      ? []
      : [
          { icon: Heading3, title: 'Subheading', action: () => execFormat('formatBlock', 'h3') },
          { icon: List, title: 'Bullet List', action: () => execFormat('insertUnorderedList') },
          { icon: ListOrdered, title: 'Numbered List', action: () => execFormat('insertOrderedList') }
        ]),
    { icon: RemoveFormatting, title: 'Clear Formatting', action: () => execFormat('removeFormat') }
  ];

  return (
    <div className="rte-wrapper">
      <div className="rte-toolbar">
        {toolbarButtons.map((btn, idx) => {
          const Icon = btn.icon;
          return (
            <button
              key={idx}
              type="button"
              className="rte-btn"
              title={btn.title}
              onMouseDown={(e) => {
                e.preventDefault();
                btn.action();
              }}
            >
              <Icon size={14} />
            </button>
          );
        })}
        <span style={{ fontSize: 11.5, color: '#64748b', marginLeft: 'auto' }}>
          Paste from Word/Docs keeps bold, italic &amp; paragraph spacing
        </span>
      </div>
      <div
        ref={editorRef}
        className="rte-editor rich-content"
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        style={{ minHeight }}
        onInput={emitChange}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
      />
    </div>
  );
}
