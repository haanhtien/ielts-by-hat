import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquarePlus,
  Edit3,
  Trash2,
  Check,
  X,
  Eye,
  Undo2,
  RotateCcw,
  Sparkles,
  Highlighter
} from 'lucide-react';

export const CRITERIA_STYLES = {
  LR: { id: 'LR', label: 'Yellow', short: 'Yellow', bg: '#fef08a', border: '#ca8a04', text: '#713f12' },
  GRA: { id: 'GRA', label: 'Pink', short: 'Pink', bg: '#fecdd3', border: '#e11d48', text: '#881337' },
  CC: { id: 'CC', label: 'Blue', short: 'Blue', bg: '#bfdbfe', border: '#2563eb', text: '#1e3a8a' },
  TR: { id: 'TR', label: 'Purple', short: 'Purple', bg: '#e9d5ff', border: '#9333ea', text: '#581c87' },
  BETTER_PHRASING: { id: 'BETTER_PHRASING', label: 'Teal', short: 'Teal', bg: '#99f6e4', border: '#0d9488', text: '#115e59' },
  PRAISE: { id: 'PRAISE', label: 'Green', short: 'Green', bg: '#bbf7d0', border: '#16a34a', text: '#14532d' }
};

function getCardOrderTuple(card) {
  const start = Number(card?.start) || 0;
  const end = Number(card?.end) || start;
  if (card?.kind === 'suggestion') {
    // Pure insertion renders at `start` before original text [start, ...]
    if (start === end) return [start, 0, 0, end];
    // Deletion / Replace starts at original text [start, end]
    return [start, 2, 0, end];
  }
  if (card?.targetKind === 'ins') {
    // Highlight inside inserted text at `start` (= parent.end), ordered by insStart
    return [start, 1, Number(card.insStart) || 0, Number(card.insEnd) || 0];
  }
  // Highlight on original text [start, end]
  return [start, 2, 1, end];
}

function compareCardReadingOrder(a, b) {
  const ta = getCardOrderTuple(a);
  const tb = getCardOrderTuple(b);
  for (let i = 0; i < ta.length; i++) {
    if (ta[i] !== tb[i]) return ta[i] - tb[i];
  }
  return String(a?.id || '').localeCompare(String(b?.id || ''));
}

function makeId(prefix = 'ann') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Resolve a DOM (node, offset) inside the essay editor to either:
 *   { space: 'orig', pos }  (character index in essayText)
 *   { space: 'ins', sugId, offset } (character index inside a green suggestion's suggestedText)
 */
function resolveDomPoint(rootEl, node, offset) {
  if (!rootEl || !node) return null;

  // If selection landed directly on the root container
  if (node === rootEl) {
    const child = rootEl.childNodes[Math.min(offset, rootEl.childNodes.length - 1)];
    if (!child) return { space: 'orig', pos: 0 };
    if (offset >= rootEl.childNodes.length) {
      if (child.dataset?.kind === 'ins') {
        const insEnd = child.dataset.insEnd !== undefined ? Number(child.dataset.insEnd) : (child.textContent || '').length;
        return { space: 'ins', sugId: child.dataset.sugId, offset: insEnd };
      }
      if (child.dataset?.origEnd !== undefined) {
        return { space: 'orig', pos: Number(child.dataset.origEnd) };
      }
    }
    return resolveDomPoint(rootEl, child, 0);
  }

  let el = node.nodeType === 1 ? node : node.parentElement;
  while (el && el !== rootEl) {
    if (el.dataset?.kind === 'ins') {
      const insStart = Number(el.dataset.insStart || 0);
      const len = (el.textContent || '').length;
      const charOffset = node.nodeType === 3 ? offset : offset === 0 ? 0 : len;
      return { space: 'ins', sugId: el.dataset.sugId, offset: insStart + Math.max(0, Math.min(len, charOffset)) };
    }
    if (el.dataset?.kind === 'orig') {
      const origStart = Number(el.dataset.origStart);
      const origEnd = Number(el.dataset.origEnd);
      const len = origEnd - origStart;
      const charOffset = node.nodeType === 3 ? offset : offset === 0 ? 0 : len;
      return { space: 'orig', pos: origStart + Math.max(0, Math.min(len, charOffset)) };
    }
    el = el.parentElement;
  }
  return null;
}

/**
 * Map a resolved point to an original-text position for range comparisons / comments.
 */
function toOrigPos(pt, suggestions) {
  if (!pt) return null;
  if (pt.space === 'orig') return pt.pos;
  const s = suggestions.find((x) => x.id === pt.sugId);
  return s ? s.end : null;
}

/**
 * Normalize & merge overlapping or directly touching suggestions cleanly.
 */
function normalizeSuggestions(list, essayText) {
  const valid = list
    .filter((s) => s && s.kind === 'suggestion')
    .map((s) => ({
      ...s,
      start: Math.max(0, Math.min(essayText.length, Number(s.start) || 0)),
      end: Math.max(0, Math.min(essayText.length, Number(s.end) || 0)),
      suggestedText: String(s.suggestedText ?? '')
    }))
    .filter((s) => s.end > s.start || s.suggestedText.length > 0)
    .map((s) => ({
      ...s,
      originalText: essayText.slice(s.start, s.end)
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  for (const cur of valid) {
    const prev = merged[merged.length - 1];
    if (!prev) {
      merged.push(cur);
      continue;
    }
    // Overlap OR adjacent pure deletions OR adjacent deletion + insertion right at end
    if (cur.start < prev.end || (cur.start === prev.end && (prev.suggestedText === '' || cur.start === cur.end))) {
      prev.end = Math.max(prev.end, cur.end);
      prev.originalText = essayText.slice(prev.start, prev.end);
      prev.suggestedText = `${prev.suggestedText}${cur.suggestedText}`;
      if (!prev.comment && cur.comment) prev.comment = cur.comment;
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

/**
 * Build atomic visual render items supporting BOTH layers simultaneously:
 *   Layer 1: Suggestions (red strikethrough original + green inline insertions)
 *   Layer 2: Comments (colored highlight backgrounds that can overlap ANY suggestion!)
 */
function buildAtomicRuns(essayText, suggestions, comments) {
  const origComments = comments.filter((c) => c.targetKind !== 'ins');
  const pointSet = new Set([0, essayText.length]);
  suggestions.forEach((s) => {
    pointSet.add(Math.max(0, Math.min(essayText.length, s.start)));
    pointSet.add(Math.max(0, Math.min(essayText.length, s.end)));
  });
  origComments.forEach((c) => {
    pointSet.add(Math.max(0, Math.min(essayText.length, c.start)));
    pointSet.add(Math.max(0, Math.min(essayText.length, c.end)));
  });

  const pts = [...pointSet].sort((a, b) => a - b);
  const runs = [];

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];

    // 1. Insertions anchored at exact point p (pure inserts start===end===p, or replacement inserts where end===p)
    const insertsHere = suggestions.filter((s) => s.end === p && s.suggestedText.length > 0);
    for (const sug of insertsHere) {
      const insLen = sug.suggestedText.length;
      const coveringOrigComment = origComments.find(
        (c) =>
          (c.start < p && c.end > p) ||
          (sug.end > sug.start && c.start <= sug.start && c.end >= sug.end) ||
          (Array.isArray(c.includeSugIds) && c.includeSugIds.includes(sug.id))
      );
      const insSpecificComments = comments
        .filter((c) => c.targetKind === 'ins' && c.sugId === sug.id)
        .map((c) => ({
          ...c,
          insStart: Math.max(0, Math.min(insLen, Number(c.insStart) || 0)),
          insEnd: Math.max(0, Math.min(insLen, Number(c.insEnd) || 0))
        }))
        .filter((c) => c.insEnd > c.insStart);

      if (insSpecificComments.length === 0) {
        runs.push({
          type: 'ins',
          key: `ins-${sug.id}-0-${insLen}`,
          sug,
          insStart: 0,
          insEnd: insLen,
          text: sug.suggestedText,
          comment: coveringOrigComment || null
        });
      } else {
        const subPtsSet = new Set([0, insLen]);
        insSpecificComments.forEach((c) => {
          subPtsSet.add(c.insStart);
          subPtsSet.add(c.insEnd);
        });
        const subPts = [...subPtsSet].sort((a, b) => a - b);
        for (let k = 0; k < subPts.length - 1; k++) {
          const a = subPts[k];
          const b = subPts[k + 1];
          if (b <= a) continue;
          const exactInsComm = insSpecificComments.find((c) => c.insStart <= a && c.insEnd >= b);
          runs.push({
            type: 'ins',
            key: `ins-${sug.id}-${a}-${b}`,
            sug,
            insStart: a,
            insEnd: b,
            text: sug.suggestedText.slice(a, b),
            comment: exactInsComm || coveringOrigComment || null
          });
        }
      }
    }

    // 2. Original text interval [p, nextP]
    if (i < pts.length - 1) {
      const nextP = pts[i + 1];
      if (nextP > p) {
        const coveringSug = suggestions.find((s) => s.start <= p && s.end >= nextP && s.end > s.start);
        const coveringComment = origComments.find((c) => c.start <= p && c.end >= nextP);
        const endingComment = origComments.find((c) => c.end === nextP);
        runs.push({
          type: 'orig',
          key: `orig-${p}-${nextP}`,
          start: p,
          end: nextP,
          text: essayText.slice(p, nextP),
          sug: coveringSug || null,
          comment: coveringComment || null,
          endingComment: endingComment || null
        });
      }
    }
  }

  return runs;
}

export default function WritingAnnotator({
  title = 'Writing Task',
  essayText = '',
  annotations = [],
  editable = false,
  onChange
}) {
  const essayRef = useRef(null);
  const pendingCaretRef = useRef(null);

  const [viewMode, setViewMode] = useState('markup'); // 'markup' | 'revised'
  const [activeId, setActiveId] = useState(null);
  const [filterKind, setFilterKind] = useState('all'); // 'all' | 'suggestion' | 'comment'
  const [undoStack, setUndoStack] = useState([]);

  // Floating Google Docs "Thêm nhận xét" button when text is highlighted
  const [selPopup, setSelPopup] = useState(null); // { top, left, start, end, originalText }
  // Comment composer (ONLY for Highlight + Comment!)
  const [commentDraft, setCommentDraft] = useState(null); // { start, end, originalText, category, comment }

  // Inline card editing
  const [editingId, setEditingId] = useState(null);
  const [editSuggested, setEditSuggested] = useState('');
  const [editComment, setEditComment] = useState('');
  const [editCategory, setEditCategory] = useState('GRA');
  const [quickDrafts, setQuickDrafts] = useState({});

  // Split unified annotations array into independent Suggestions + Comments layers
  const suggestions = useMemo(
    () => normalizeSuggestions(annotations || [], essayText),
    [annotations, essayText]
  );

  const comments = useMemo(() => {
    const sugMap = new Map(suggestions.map((s) => [s.id, s]));
    return (annotations || [])
      .filter((a) => {
        if (!a || a.kind === 'suggestion') return false;
        if (a.targetKind === 'ins') {
          const parent = sugMap.get(a.sugId);
          return Boolean(parent && parent.suggestedText.length > 0 && Number(a.insEnd) > Number(a.insStart));
        }
        return a.end > a.start && a.start >= 0 && a.end <= essayText.length;
      })
      .map((a) => {
        if (a.targetKind === 'ins') {
          const parent = sugMap.get(a.sugId);
          const insStart = Math.max(0, Math.min(parent.suggestedText.length, Number(a.insStart) || 0));
          const insEnd = Math.max(insStart, Math.min(parent.suggestedText.length, Number(a.insEnd) || 0));
          return {
            ...a,
            start: parent.end,
            end: parent.end,
            insStart,
            insEnd,
            originalText: parent.suggestedText.slice(insStart, insEnd) || a.originalText || ''
          };
        }
        return a;
      })
      .filter((a) => (a.targetKind === 'ins' ? a.insEnd > a.insStart : true))
      .sort((a, b) => a.start - b.start || (a.insStart || 0) - (b.insStart || 0));
  }, [annotations, essayText.length, suggestions]);

  const allCardsOrdered = useMemo(() => {
    return [...suggestions, ...comments].sort(compareCardReadingOrder);
  }, [suggestions, comments]);

  const runs = useMemo(
    () => buildAtomicRuns(essayText, suggestions, comments),
    [essayText, suggestions, comments]
  );

  // Latest state refs for native beforeinput listener
  const stateRef = useRef({ suggestions, comments, essayText, editable, viewMode });
  stateRef.current = { suggestions, comments, essayText, editable, viewMode };

  const commitChange = (nextSuggestions, nextComments, caretTarget = null, pushUndo = true) => {
    if (pushUndo) {
      setUndoStack((prev) => [...prev.slice(-24), [...stateRef.current.suggestions, ...stateRef.current.comments]]);
    }
    const cleanSugs = normalizeSuggestions(nextSuggestions, essayText);
    pendingCaretRef.current = caretTarget;
    onChange?.([...cleanSugs, ...nextComments]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    onChange?.(prev);
  };

  // Restore exact browser caret after React renders updated suggestions
  useLayoutEffect(() => {
    const target = pendingCaretRef.current;
    if (!target || !essayRef.current) return;
    pendingCaretRef.current = null;

    const sel = window.getSelection();
    if (!sel) return;

    const placeInEl = (el, charOffset) => {
      let textNode = el.firstChild;
      if (!textNode || textNode.nodeType !== 3) return false;
      const clamped = Math.max(0, Math.min(textNode.length, charOffset));
      const range = document.createRange();
      range.setStart(textNode, clamped);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      return true;
    };

    if (target.space === 'ins') {
      const insEls = [...essayRef.current.querySelectorAll(`[data-kind="ins"][data-sug-id="${target.sugId}"]`)];
      for (const el of insEls) {
        const s = Number(el.dataset.insStart || 0);
        const e = el.dataset.insEnd !== undefined ? Number(el.dataset.insEnd) : s + (el.textContent || '').length;
        if (target.offset >= s && target.offset <= e) {
          if (placeInEl(el, target.offset - s)) return;
        }
      }
      if (insEls[0] && placeInEl(insEls[0], target.offset)) return;
    }

    if (target.space === 'orig') {
      const origEls = [...essayRef.current.querySelectorAll('[data-kind="orig"]')];
      for (const el of origEls) {
        const s = Number(el.dataset.origStart);
        const e = Number(el.dataset.origEnd);
        if (target.pos >= s && target.pos <= e) {
          if (placeInEl(el, target.pos - s)) return;
        }
      }
    }
  });

  // ==================== GOOGLE DOCS SUGGESTING OPERATIONS ====================
  const applyInsertText = (textToInsert) => {
    if (!textToInsert) return;
    const root = essayRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;

    const { suggestions: curSugs, comments: curComms, essayText: fullText } = stateRef.current;
    const startPt = resolveDomPoint(root, range.startContainer, range.startOffset);
    const endPt = resolveDomPoint(root, range.endContainer, range.endOffset);
    if (!startPt || !endPt) return;

    setSelPopup(null);

    // Case 1: Collapsed caret inside an existing green suggestion -> type directly into it!
    if (range.collapsed && startPt.space === 'ins') {
      const nextSugs = curSugs.map((s) =>
        s.id === startPt.sugId
          ? {
              ...s,
              suggestedText:
                s.suggestedText.slice(0, startPt.offset) + textToInsert + s.suggestedText.slice(startPt.offset)
            }
          : s
      );
      commitChange(nextSugs, curComms, {
        space: 'ins',
        sugId: startPt.sugId,
        offset: startPt.offset + textToInsert.length
      });
      return;
    }

    // Case 2: Non-collapsed selection inside the same green insertion -> replace slice of insertion
    if (!range.collapsed && startPt.space === 'ins' && endPt.space === 'ins' && startPt.sugId === endPt.sugId) {
      const from = Math.min(startPt.offset, endPt.offset);
      const to = Math.max(startPt.offset, endPt.offset);
      const nextSugs = curSugs.map((s) =>
        s.id === startPt.sugId
          ? {
              ...s,
              suggestedText: s.suggestedText.slice(0, from) + textToInsert + s.suggestedText.slice(to)
            }
          : s
      );
      commitChange(nextSugs, curComms, {
        space: 'ins',
        sugId: startPt.sugId,
        offset: from + textToInsert.length
      });
      return;
    }

    // Case 3: Collapsed caret in original text -> insert green text at exact pos (or append to suggestion ending at pos!)
    if (range.collapsed && startPt.space === 'orig') {
      const pos = startPt.pos;
      const touching = curSugs.find((s) => s.end === pos);
      if (touching) {
        const newText = touching.suggestedText + textToInsert;
        const nextSugs = curSugs.map((s) => (s.id === touching.id ? { ...s, suggestedText: newText } : s));
        setActiveId(touching.id);
        commitChange(nextSugs, curComms, { space: 'ins', sugId: touching.id, offset: newText.length });
        return;
      }

      const newSug = {
        id: makeId('sug'),
        kind: 'suggestion',
        start: pos,
        end: pos,
        originalText: '',
        suggestedText: textToInsert,
        category: 'GRA',
        comment: ''
      };
      setActiveId(newSug.id);
      commitChange([...curSugs, newSug], curComms, {
        space: 'ins',
        sugId: newSug.id,
        offset: textToInsert.length
      });
      return;
    }

    // Case 4: Non-collapsed selection spanning original text -> Replace selected text with typed suggestion!
    const p1 = toOrigPos(startPt, curSugs);
    const p2 = toOrigPos(endPt, curSugs);
    if (p1 === null || p2 === null) return;
    const from = Math.min(p1, p2);
    const to = Math.max(p1, p2);
    const newSug = {
      id: makeId('sug'),
      kind: 'suggestion',
      start: from,
      end: to,
      originalText: fullText.slice(from, to),
      suggestedText: textToInsert,
      category: 'GRA',
      comment: ''
    };
    const filtered = curSugs.filter((s) => s.end <= from || s.start >= to);
    setActiveId(newSug.id);
    commitChange([...filtered, newSug], curComms, {
      space: 'ins',
      sugId: newSug.id,
      offset: textToInsert.length
    });
  };

  const applyDelete = (direction = 'backward') => {
    const root = essayRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.rangeCount === 0) return;

    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) return;

    const { suggestions: curSugs, comments: curComms, essayText: fullText } = stateRef.current;
    const startPt = resolveDomPoint(root, range.startContainer, range.startOffset);
    const endPt = resolveDomPoint(root, range.endContainer, range.endOffset);
    if (!startPt || !endPt) return;

    setSelPopup(null);

    // Non-collapsed selection inside the same green insertion -> delete characters from insertion
    if (!range.collapsed && startPt.space === 'ins' && endPt.space === 'ins' && startPt.sugId === endPt.sugId) {
      const from = Math.min(startPt.offset, endPt.offset);
      const to = Math.max(startPt.offset, endPt.offset);
      const targetSug = curSugs.find((s) => s.id === startPt.sugId);
      if (!targetSug) return;
      const updatedTxt = targetSug.suggestedText.slice(0, from) + targetSug.suggestedText.slice(to);
      if (updatedTxt === '' && targetSug.start === targetSug.end) {
        commitChange(
          curSugs.filter((s) => s.id !== targetSug.id),
          curComms,
          { space: 'orig', pos: targetSug.start }
        );
      } else {
        commitChange(
          curSugs.map((s) => (s.id === targetSug.id ? { ...s, suggestedText: updatedTxt } : s)),
          curComms,
          { space: 'ins', sugId: targetSug.id, offset: from }
        );
      }
      return;
    }

    // Non-collapsed selection across original text -> mark entire selection as strikethrough deletion!
    if (!range.collapsed) {
      const p1 = toOrigPos(startPt, curSugs);
      const p2 = toOrigPos(endPt, curSugs);
      if (p1 === null || p2 === null || p1 === p2) return;
      const from = Math.min(p1, p2);
      const to = Math.max(p1, p2);
      const newSug = {
        id: makeId('sug'),
        kind: 'suggestion',
        start: from,
        end: to,
        originalText: fullText.slice(from, to),
        suggestedText: '',
        category: 'GRA',
        comment: ''
      };
      const filtered = curSugs.filter((s) => s.end <= from || s.start >= to);
      setActiveId(newSug.id);
      commitChange([...filtered, newSug], curComms, { space: 'orig', pos: from });
      return;
    }

    // Collapsed Backspace / Delete inside green insertion
    if (startPt.space === 'ins') {
      const targetSug = curSugs.find((s) => s.id === startPt.sugId);
      if (!targetSug) return;

      if (direction === 'backward') {
        if (startPt.offset > 0) {
          const updatedTxt =
            targetSug.suggestedText.slice(0, startPt.offset - 1) + targetSug.suggestedText.slice(startPt.offset);
          if (updatedTxt === '' && targetSug.start === targetSug.end) {
            commitChange(
              curSugs.filter((s) => s.id !== targetSug.id),
              curComms,
              { space: 'orig', pos: targetSug.start }
            );
          } else {
            commitChange(
              curSugs.map((s) => (s.id === targetSug.id ? { ...s, suggestedText: updatedTxt } : s)),
              curComms,
              { space: 'ins', sugId: targetSug.id, offset: startPt.offset - 1 }
            );
          }
          return;
        }
        // offset === 0 inside insertion: mark previous original char as deleted (extend start backward!)
        if (targetSug.start > 0) {
          const nextStart = targetSug.start - 1;
          commitChange(
            curSugs.map((s) =>
              s.id === targetSug.id
                ? { ...s, start: nextStart, originalText: fullText.slice(nextStart, s.end) }
                : s
            ),
            curComms,
            { space: 'orig', pos: nextStart }
          );
        }
        return;
      }

      // Forward Delete inside insertion
      if (startPt.offset < targetSug.suggestedText.length) {
        const updatedTxt =
          targetSug.suggestedText.slice(0, startPt.offset) + targetSug.suggestedText.slice(startPt.offset + 1);
        if (updatedTxt === '' && targetSug.start === targetSug.end) {
          commitChange(
            curSugs.filter((s) => s.id !== targetSug.id),
            curComms,
            { space: 'orig', pos: targetSug.start }
          );
        } else {
          commitChange(
            curSugs.map((s) => (s.id === targetSug.id ? { ...s, suggestedText: updatedTxt } : s)),
            curComms,
            { space: 'ins', sugId: targetSug.id, offset: startPt.offset }
          );
        }
      }
      return;
    }

    // Collapsed Backspace / Delete in original text -> NO selection needed! Strike through char directly!
    const pos = startPt.pos;
    if (direction === 'backward') {
      if (pos <= 0) return;
      // If previous char is already struck through, jump cursor left of that struck block
      const existingBefore = curSugs.find((s) => s.start < pos && s.end >= pos);
      if (existingBefore) {
        pendingCaretRef.current = { space: 'orig', pos: existingBefore.start };
        // Trigger caret move cleanly
        setActiveId(existingBefore.id);
        commitChange(curSugs, curComms, { space: 'orig', pos: existingBefore.start }, false);
        return;
      }

      // Extend suggestion starting at pos OR create new 1-char deletion
      const startsAtPos = curSugs.find((s) => s.start === pos);
      if (startsAtPos) {
        const nextStart = pos - 1;
        setActiveId(startsAtPos.id);
        commitChange(
          curSugs.map((s) =>
            s.id === startsAtPos.id
              ? { ...s, start: nextStart, originalText: fullText.slice(nextStart, s.end) }
              : s
          ),
          curComms,
          { space: 'orig', pos: nextStart }
        );
        return;
      }

      const newDel = {
        id: makeId('sug'),
        kind: 'suggestion',
        start: pos - 1,
        end: pos,
        originalText: fullText.slice(pos - 1, pos),
        suggestedText: '',
        category: 'GRA',
        comment: ''
      };
      setActiveId(newDel.id);
      commitChange([...curSugs, newDel], curComms, { space: 'orig', pos: pos - 1 });
    } else {
      // Forward Delete at pos
      if (pos >= fullText.length) return;
      const existingAt = curSugs.find((s) => s.start <= pos && s.end > pos);
      if (existingAt) {
        setActiveId(existingAt.id);
        commitChange(curSugs, curComms, { space: 'orig', pos: existingAt.end }, false);
        return;
      }
      const endsAtPos = curSugs.find((s) => s.end === pos && s.suggestedText === '');
      if (endsAtPos) {
        const nextEnd = pos + 1;
        setActiveId(endsAtPos.id);
        commitChange(
          curSugs.map((s) =>
            s.id === endsAtPos.id
              ? { ...s, end: nextEnd, originalText: fullText.slice(s.start, nextEnd) }
              : s
          ),
          curComms,
          { space: 'orig', pos: nextEnd }
        );
        return;
      }
      const newDel = {
        id: makeId('sug'),
        kind: 'suggestion',
        start: pos,
        end: pos + 1,
        originalText: fullText.slice(pos, pos + 1),
        suggestedText: '',
        category: 'GRA',
        comment: ''
      };
      setActiveId(newDel.id);
      commitChange([...curSugs, newDel], curComms, { space: 'orig', pos: pos + 1 });
    }
  };

  // Attach native beforeinput listener so typing / pasting in Suggesting Mode is 100% intercepted cleanly
  useEffect(() => {
    const el = essayRef.current;
    if (!el || !editable || viewMode !== 'markup') return;

    const onBeforeInput = (e) => {
      if (e.isComposing) return;
      const t = e.inputType;
      if (t === 'insertText' && typeof e.data === 'string') {
        e.preventDefault();
        applyInsertText(e.data);
      } else if (t === 'insertParagraph' || t === 'insertLineBreak') {
        e.preventDefault();
        applyInsertText('\n');
      } else if (t === 'deleteContentBackward') {
        e.preventDefault();
        applyDelete('backward');
      } else if (t === 'deleteContentForward') {
        e.preventDefault();
        applyDelete('forward');
      } else if (t === 'insertFromPaste') {
        e.preventDefault();
        const clip = e.dataTransfer?.getData('text/plain') || '';
        if (clip) applyInsertText(clip);
      } else if (t.startsWith('delete') || t.startsWith('insert') || t.startsWith('format')) {
        e.preventDefault();
      }
    };

    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  }, [editable, viewMode]);

  const handleKeyDown = (e) => {
    if (!editable || viewMode !== 'markup' || e.nativeEvent?.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      handleUndo();
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      applyDelete('backward');
      return;
    }
    if (e.key === 'Delete') {
      e.preventDefault();
      applyDelete('forward');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      applyInsertText('\n');
    }
  };

  const handlePaste = (e) => {
    if (!editable || viewMode !== 'markup') return;
    e.preventDefault();
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (txt) applyInsertText(txt);
  };

  // Detect highlighted selection (supports original text, green inserted text, AND restoring deleted text!)
  const checkSelectionForComment = () => {
    if (!editable || viewMode !== 'markup') {
      setSelPopup(null);
      return;
    }
    const root = essayRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.isCollapsed || !sel.toString().trim()) {
      setSelPopup(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) {
      setSelPopup(null);
      return;
    }

    const startPt = resolveDomPoint(root, range.startContainer, range.startOffset);
    const endPt = resolveDomPoint(root, range.endContainer, range.endOffset);
    if (!startPt || !endPt) {
      setSelPopup(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const popupPos = {
      top: Math.max(58, rect.top - 42),
      left: Math.min(window.innerWidth - 260, Math.max(16, rect.left + rect.width / 2 - 110))
    };

    // Case A: Selection strictly inside ONE green inserted suggestion!
    if (startPt.space === 'ins' && endPt.space === 'ins' && startPt.sugId === endPt.sugId) {
      const sug = suggestions.find((s) => s.id === startPt.sugId);
      if (!sug) {
        setSelPopup(null);
        return;
      }
      let insStart = Math.min(startPt.offset, endPt.offset);
      let insEnd = Math.max(startPt.offset, endPt.offset);
      while (insStart < insEnd && /\s/.test(sug.suggestedText[insStart])) insStart++;
      while (insEnd > insStart && /\s/.test(sug.suggestedText[insEnd - 1])) insEnd--;
      if (insEnd <= insStart) {
        setSelPopup(null);
        return;
      }
      setSelPopup({
        ...popupPos,
        targetKind: 'ins',
        sugId: sug.id,
        insStart,
        insEnd,
        start: sug.end,
        end: sug.end,
        originalText: sug.suggestedText.slice(insStart, insEnd),
        hasDeletedOverlap: false
      });
      return;
    }

    const p1 = toOrigPos(startPt, suggestions);
    const p2 = toOrigPos(endPt, suggestions);
    if (p1 === null || p2 === null) {
      setSelPopup(null);
      return;
    }

    // Case B: Selection starts/ends on boundary right next to a green insertion (p1 === p2) -> highlight the insertion slice!
    if (p1 === p2) {
      const insPt = startPt.space === 'ins' ? startPt : endPt.space === 'ins' ? endPt : null;
      if (insPt) {
        const sug = suggestions.find((s) => s.id === insPt.sugId);
        if (sug && sug.suggestedText.trim()) {
          const isStartIns = startPt.space === 'ins';
          let insStart = isStartIns ? insPt.offset : 0;
          let insEnd = isStartIns ? sug.suggestedText.length : insPt.offset;
          if (insStart > insEnd) [insStart, insEnd] = [insEnd, insStart];
          while (insStart < insEnd && /\s/.test(sug.suggestedText[insStart])) insStart++;
          while (insEnd > insStart && /\s/.test(sug.suggestedText[insEnd - 1])) insEnd--;
          if (insEnd > insStart) {
            setSelPopup({
              ...popupPos,
              targetKind: 'ins',
              sugId: sug.id,
              insStart,
              insEnd,
              start: sug.end,
              end: sug.end,
              originalText: sug.suggestedText.slice(insStart, insEnd),
              hasDeletedOverlap: false
            });
            return;
          }
        }
      }
      setSelPopup(null);
      return;
    }

    // Case C: Original text (and possibly spanning green insertions too!)
    let start = Math.min(p1, p2);
    let end = Math.max(p1, p2);
    while (start < end && /\s/.test(essayText[start])) start++;
    while (end > start && /\s/.test(essayText[end - 1])) end--;
    if (end <= start) {
      setSelPopup(null);
      return;
    }

    const touchedSugIds = [];
    if (startPt.space === 'ins' && !touchedSugIds.includes(startPt.sugId)) touchedSugIds.push(startPt.sugId);
    if (endPt.space === 'ins' && !touchedSugIds.includes(endPt.sugId)) touchedSugIds.push(endPt.sugId);
    suggestions.forEach((s) => {
      if (s.suggestedText && s.end >= start && s.end <= end && !touchedSugIds.includes(s.id)) {
        touchedSugIds.push(s.id);
      }
    });

    const hasDeletedOverlap = suggestions.some((s) => s.end > s.start && s.start < end && s.end > start);

    setSelPopup({
      ...popupPos,
      targetKind: 'orig',
      start,
      end,
      includeSugIds: touchedSugIds,
      originalText: sel.toString().trim() || essayText.slice(start, end),
      hasDeletedOverlap
    });
  };

  const openCommentComposerFromPopup = () => {
    if (!selPopup) return;
    setCommentDraft({
      targetKind: selPopup.targetKind || 'orig',
      sugId: selPopup.sugId || null,
      insStart: selPopup.insStart ?? null,
      insEnd: selPopup.insEnd ?? null,
      includeSugIds: selPopup.includeSugIds || [],
      start: selPopup.start,
      end: selPopup.end,
      originalText: selPopup.originalText,
      category: 'LR',
      comment: ''
    });
    setSelPopup(null);
    window.getSelection()?.removeAllRanges();
  };

  const commitCommentDraft = () => {
    if (!commentDraft) return;
    const newComm = {
      id: makeId('cmt'),
      kind: 'comment',
      targetKind: commentDraft.targetKind || 'orig',
      sugId: commentDraft.sugId || undefined,
      insStart: commentDraft.targetKind === 'ins' ? commentDraft.insStart : undefined,
      insEnd: commentDraft.targetKind === 'ins' ? commentDraft.insEnd : undefined,
      includeSugIds:
        commentDraft.targetKind !== 'ins' && commentDraft.includeSugIds?.length
          ? commentDraft.includeSugIds
          : undefined,
      start: commentDraft.start,
      end: commentDraft.end,
      originalText: commentDraft.originalText,
      category: commentDraft.category || 'LR',
      suggestedText: '',
      comment: String(commentDraft.comment || '').trim()
    };
    const nextComms = [...comments, newComm].sort((a, b) => a.start - b.start);
    setActiveId(newComm.id);
    setCommentDraft(null);
    commitChange(suggestions, nextComms, null);
  };

  // Keep original deleted text while preserving any suggested insertion (turns Replace "abc -> xyz" into Insert "xyz"!)
  const restoreOriginalForSuggestion = (card) => {
    if (!card || card.kind !== 'suggestion' || card.end <= card.start) return;
    if (card.suggestedText) {
      const nextSugs = suggestions.map((s) =>
        s.id === card.id ? { ...s, start: s.end, end: s.end, originalText: '' } : s
      );
      commitChange(nextSugs, comments, { space: 'orig', pos: card.end });
    } else {
      commitChange(
        suggestions.filter((s) => s.id !== card.id),
        comments,
        { space: 'orig', pos: card.start }
      );
    }
  };

  // Restore any deleted original text intersecting [from, to], keeping any green suggested insertions intact!
  const restoreDeletedRange = (from, to) => {
    const nextSugs = [];
    for (const s of suggestions) {
      if (s.end <= s.start || s.end <= from || s.start >= to) {
        nextSugs.push(s);
        continue;
      }
      if (from <= s.start && to >= s.end) {
        // Entire deleted span restored -> keep green insertion as pure Insert at s.end!
        if (s.suggestedText) {
          nextSugs.push({ ...s, start: s.end, end: s.end, originalText: '' });
        }
      } else if (from <= s.start && to < s.end) {
        // Restore left portion of deleted span
        nextSugs.push({ ...s, start: to, originalText: essayText.slice(to, s.end) });
      } else if (from > s.start && to >= s.end) {
        // Restore right portion of deleted span; keep any green insertion anchored at original s.end
        nextSugs.push({
          ...s,
          id: s.suggestedText ? makeId('sug') : s.id,
          end: from,
          originalText: essayText.slice(s.start, from),
          suggestedText: ''
        });
        if (s.suggestedText) {
          nextSugs.push({ ...s, start: s.end, end: s.end, originalText: '' });
        }
      } else {
        // Restore middle slice -> split into left deletion + right replacement/deletion
        nextSugs.push({
          ...s,
          id: makeId('sug'),
          end: from,
          originalText: essayText.slice(s.start, from),
          suggestedText: '',
          comment: ''
        });
        nextSugs.push({
          ...s,
          start: to,
          originalText: essayText.slice(to, s.end)
        });
      }
    }
    setSelPopup(null);
    window.getSelection()?.removeAllRanges();
    commitChange(nextSugs, comments, { space: 'orig', pos: from });
  };

  const deleteCard = (card) => {
    if (card.kind === 'suggestion') {
      commitChange(
        suggestions.filter((s) => s.id !== card.id),
        comments
      );
    } else {
      commitChange(
        suggestions,
        comments.filter((c) => c.id !== card.id)
      );
    }
    if (activeId === card.id) setActiveId(null);
    if (editingId === card.id) setEditingId(null);
  };

  const startEditCard = (card) => {
    setEditingId(card.id);
    setEditSuggested(card.suggestedText || '');
    setEditComment(card.comment || '');
    setEditCategory(card.category || 'GRA');
  };

  const saveEditCard = (card) => {
    if (card.kind === 'suggestion') {
      const nextSugs = suggestions.map((s) =>
        s.id === card.id
          ? { ...s, suggestedText: editSuggested, comment: editComment.trim() }
          : s
      );
      commitChange(nextSugs, comments);
    } else {
      const nextComms = comments.map((c) =>
        c.id === card.id ? { ...c, category: editCategory, comment: editComment.trim() } : c
      );
      commitChange(suggestions, nextComms);
    }
    setEditingId(null);
  };

  const saveQuickComment = (card, overrideText) => {
    const text = String(overrideText !== undefined ? overrideText : quickDrafts[card.id] || '').trim();
    if (!text) return;
    if (card.kind === 'suggestion') {
      const nextSugs = suggestions.map((s) => (s.id === card.id ? { ...s, comment: text } : s));
      commitChange(nextSugs, comments);
    } else {
      const nextComms = comments.map((c) => (c.id === card.id ? { ...c, comment: text } : c));
      commitChange(suggestions, nextComms);
    }
    setQuickDrafts((prev) => {
      const next = { ...prev };
      delete next[card.id];
      return next;
    });
  };

  const updateCardCategory = (card, nextCat) => {
    if (card.kind === 'suggestion') {
      const nextSugs = suggestions.map((s) => (s.id === card.id ? { ...s, category: nextCat } : s));
      commitChange(nextSugs, comments);
    } else {
      const nextComms = comments.map((c) => (c.id === card.id ? { ...c, category: nextCat } : c));
      commitChange(suggestions, nextComms);
    }
  };

  const focusItem = (id) => {
    setActiveId(id);
    document.getElementById(`wa-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const wordCount = essayText.trim() ? essayText.trim().split(/\s+/).length : 0;
  const visibleCards = allCardsOrdered.filter((c) =>
    filterKind === 'all' ? true : filterKind === 'suggestion' ? c.kind === 'suggestion' : c.kind !== 'suggestion'
  );

  // Build clean revised essay applying all suggestions
  const revisedSegments = useMemo(() => {
    const out = [];
    let cursor = 0;
    for (const s of suggestions) {
      if (s.start > cursor) {
        out.push({ revised: false, text: essayText.slice(cursor, s.start) });
      }
      if (s.suggestedText) {
        out.push({ revised: true, text: s.suggestedText, from: s.originalText });
      }
      cursor = Math.max(cursor, s.end);
    }
    if (cursor < essayText.length) {
      out.push({ revised: false, text: essayText.slice(cursor) });
    }
    return out;
  }, [essayText, suggestions]);

  if (!essayText || !essayText.trim()) {
    return (
      <div className="card card-pad" style={{ background: '#f8fafc', marginBottom: 14 }}>
        <strong>{title}</strong>
        <p style={{ margin: '6px 0 0 0', color: 'var(--text-muted)' }}>(No essay submitted for this task)</p>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 22 }}>
      {/* Top Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 15.5, color: 'var(--navy)' }}>{title}</strong>
          <span className="badge badge-neutral">{wordCount} words</span>
          {editable && (
            <span className="badge badge-practice">
              <Sparkles size={12} /> Suggesting Mode ON
            </span>
          )}
          {suggestions.length > 0 && (
            <span className="badge badge-both">{suggestions.length} suggestions</span>
          )}
          {comments.length > 0 && (
            <span className="badge badge-warn">{comments.length} highlight comments</span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {editable && undoStack.length > 0 && (
            <button type="button" className="btn btn-outline btn-sm" onClick={handleUndo} title="Undo (Ctrl+Z)">
              <Undo2 size={13} /> Undo
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm ${viewMode === 'markup' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setViewMode('markup')}
          >
            <Edit3 size={13} /> {editable ? 'Suggest & Comment' : 'Markup & Comments'}
          </button>
          {suggestions.length > 0 && (
            <button
              type="button"
              className={`btn btn-sm ${viewMode === 'revised' ? 'btn-teal' : 'btn-outline'}`}
              onClick={() => {
                setSelPopup(null);
                setViewMode('revised');
              }}
            >
              <Eye size={13} /> Preview Revised Essay
            </button>
          )}
        </div>
      </div>

      {/* Clear 1-line Google Docs usage guide for Teacher */}
      {editable && viewMode === 'markup' && (
        <div
          style={{
            background: '#f0fdf4',
            border: '1px solid #86efac',
            borderRadius: 8,
            padding: '8px 12px',
            marginBottom: 10,
            fontSize: 12.5,
            color: '#14532d',
            lineHeight: 1.5
          }}
        >
          <strong>Google Docs Suggesting Mode:</strong> Click anywhere in the essay and <strong>type directly to insert green text</strong> or press <strong>Backspace / Delete to strike through text</strong> (no highlighting required). To add a <strong>Highlight & Comment</strong> (even overlapping existing edits), select the passage and click <strong>Highlight & Comment</strong>.
        </div>
      )}

      {/* Comment Composer (ONLY opened when teacher highlights & clicks "+ Nhận xét & Highlight") */}
      {editable && commentDraft && (
        <div className="wa-composer">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
            <div style={{ fontSize: 13 }}>
              <Highlighter size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} color="#b45309" />
              Highlight & Comment on:{' '}
              <mark style={{ background: '#fef08a', padding: '2px 6px', borderRadius: 4, fontWeight: 600 }}>
                “{commentDraft.originalText.length > 100 ? `${commentDraft.originalText.slice(0, 100)}...` : commentDraft.originalText}”
              </mark>
            </div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setCommentDraft(null)}>
              <X size={13} /> Close
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Highlight Color:</span>
            {Object.values(CRITERIA_STYLES).map((c) => {
              const selected = commentDraft.category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => setCommentDraft({ ...commentDraft, category: c.id })}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    border: `2.5px solid ${selected ? c.border : '#cbd5e1'}`,
                    background: c.bg,
                    padding: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: selected ? `0 0 0 2px #fff, 0 0 0 4px ${c.border}` : 'none',
                    cursor: 'pointer'
                  }}
                >
                  {selected && <Check size={12} color={c.text} />}
                </button>
              );
            })}
          </div>

          <div className="form-group" style={{ marginBottom: 10 }}>
            <textarea
              className="form-control"
              rows={2}
              autoFocus
              value={commentDraft.comment}
              onChange={(e) => setCommentDraft({ ...commentDraft, comment: e.target.value })}
              placeholder="Write feedback for this highlighted passage (or leave blank for highlight only)..."
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setCommentDraft(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={commitCommentDraft}>
              <Check size={14} /> Save Comment
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Live Essay Editor (Left) + Suggestion & Comment Cards (Right) */}
      <div className="wa-shell">
        {viewMode === 'revised' ? (
          <div className="wa-essay-box" style={{ background: '#f0fdf4', borderColor: '#86efac' }}>
            {revisedSegments.map((seg, i) =>
              seg.revised ? (
                <span
                  key={i}
                  style={{ background: '#dcfce7', color: '#14532d', fontWeight: 600, padding: '1px 3px', borderRadius: 3 }}
                  title={seg.from ? `Revised from: "${seg.from}"` : 'Inserted by teacher'}
                >
                  {seg.text}
                </span>
              ) : (
                <span key={i}>{seg.text}</span>
              )
            )}
          </div>
        ) : (
          <div
            ref={essayRef}
            className={`wa-essay-box ${editable ? 'suggesting-active' : ''}`}
            contentEditable={editable}
            suppressContentEditableWarning={true}
            spellCheck={false}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onMouseUp={checkSelectionForComment}
            onKeyUp={checkSelectionForComment}
            onBlur={() => {
              // Keep popup briefly clickable before clearing
              setTimeout(() => setSelPopup(null), 220);
            }}
          >
            {runs.map((run) => {
              if (run.type === 'ins') {
                const isAct = activeId === run.sug.id || (run.comment && activeId === run.comment.id);
                const commStyle = run.comment ? CRITERIA_STYLES[run.comment.category] || CRITERIA_STYLES.LR : null;
                return (
                  <span
                    key={run.key}
                    data-kind="ins"
                    data-sug-id={run.sug.id}
                    data-ins-start={run.insStart}
                    data-ins-end={run.insEnd}
                    className={`wa-ins ${commStyle ? 'wa-hl-comment' : ''} ${isAct ? 'wa-active-ring' : ''}`}
                    style={
                      commStyle
                        ? {
                            background: commStyle.bg,
                            borderBottom: `2px solid ${commStyle.border}`
                          }
                        : undefined
                    }
                    title={run.comment?.comment || run.sug.comment || undefined}
                    onClick={() => {
                      if (run.comment) focusItem(run.comment.id);
                      else focusItem(run.sug.id);
                    }}
                  >
                    {run.text}
                  </span>
                );
              }

              // Original text run: may have Highlight (comment), Deletion (sug), BOTH, or plain!
              const commStyle = run.comment ? CRITERIA_STYLES[run.comment.category] || CRITERIA_STYLES.LR : null;
              const isDel = Boolean(run.sug);
              const isAct =
                (run.sug && activeId === run.sug.id) || (run.comment && activeId === run.comment.id);

              const inlineStyle = commStyle
                ? {
                    background: isDel ? undefined : commStyle.bg,
                    borderBottom: `2px solid ${commStyle.border}`
                  }
                : undefined;

              return (
                <span
                  key={run.key}
                  data-kind="orig"
                  data-orig-start={run.start}
                  data-orig-end={run.end}
                  className={`${isDel ? 'wa-del' : ''} ${commStyle ? 'wa-hl-comment' : ''} ${isAct ? 'wa-active-ring' : ''}`}
                  style={inlineStyle}
                  title={run.comment?.comment || run.sug?.comment || undefined}
                  onClick={() => {
                    if (run.comment) focusItem(run.comment.id);
                    else if (run.sug) focusItem(run.sug.id);
                  }}
                >
                  {run.text}
                </span>
              );
            })}
          </div>
        )}

        {/* RIGHT MARGIN: SUGGESTION & COMMENT CARDS */}
        <div>
          <div style={{ display: 'flex', gap: 5, marginBottom: 8, flexWrap: 'wrap' }}>
            {[
              { id: 'all', label: `All (${allCardsOrdered.length})` },
              { id: 'suggestion', label: `Suggestions (${suggestions.length})` },
              { id: 'comment', label: `Comments (${comments.length})` }
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`btn btn-sm ${filterKind === f.id ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '4px 9px', fontSize: 11.5 }}
                onClick={() => setFilterKind(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="wa-sidebar">
            {visibleCards.length === 0 ? (
              <div
                style={{
                  border: '1px dashed #cbd5e1',
                  borderRadius: 10,
                  padding: 16,
                  textAlign: 'center',
                  fontSize: 13,
                  color: 'var(--text-muted)',
                  background: '#f8fafc',
                  lineHeight: 1.55
                }}
              >
                {editable
                  ? 'Click inside the essay to type insertions or press Backspace/Delete for suggestions, or highlight text to add a comment.'
                  : 'No inline suggestions or comments have been added to this essay yet.'}
              </div>
            ) : (
              visibleCards.map((card, i) => {
                const isSug = card.kind === 'suggestion';
                const styleObj = CRITERIA_STYLES[card.category] || CRITERIA_STYLES.LR;
                const isAct = activeId === card.id;
                const isEditingCard = editingId === card.id;

                const actionLabel = isSug
                  ? card.originalText && card.suggestedText
                    ? 'Replace'
                    : card.suggestedText
                      ? 'Insert'
                      : 'Delete'
                  : 'Highlight';

                return (
                  <div
                    key={card.id}
                    id={`wa-card-${card.id}`}
                    className={`wa-card ${isAct ? 'active' : ''}`}
                    style={{ borderLeft: `4px solid ${isSug ? '#64748b' : styleObj.border}` }}
                    onClick={() => setActiveId(card.id)}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                        <span
                          className="wa-badge-num"
                          style={{ marginLeft: 0, verticalAlign: 'middle', background: isSug ? '#334155' : styleObj.border }}
                        >
                          #{i + 1}
                        </span>
                        <span
                          style={{
                            background: isSug ? '#f1f5f9' : styleObj.bg,
                            color: isSug ? '#334155' : styleObj.text,
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 999
                          }}
                        >
                          {actionLabel}
                        </span>
                        {!isSug && editable && !isEditingCard && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 2 }}
                          >
                            {Object.values(CRITERIA_STYLES).map((c) => {
                              const selected = (card.category || 'LR') === c.id;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  title={`Highlight ${c.label}`}
                                  aria-label={`Highlight ${c.label}`}
                                  onClick={() => updateCardCategory(card, c.id)}
                                  style={{
                                    width: 14,
                                    height: 14,
                                    borderRadius: '50%',
                                    border: `1.5px solid ${selected ? c.border : '#cbd5e1'}`,
                                    background: c.bg,
                                    padding: 0,
                                    cursor: 'pointer',
                                    boxShadow: selected ? `0 0 0 1.5px ${c.border}` : 'none'
                                  }}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {editable && !isEditingCard && (
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ padding: '2px 6px' }}
                            title={isSug ? 'Edit suggestion / add note' : 'Edit comment'}
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditCard(card);
                            }}
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            style={{ padding: '2px 6px' }}
                            title={isSug ? 'Reject / remove suggestion' : 'Delete comment'}
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteCard(card);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Preview of Diff or Highlighted Phrase */}
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, marginBottom: card.comment || isEditingCard ? 6 : 0 }}>
                      {isSug ? (
                        <div>
                          {card.originalText && <span className="wa-del">{card.originalText}</span>}
                          {card.originalText && card.suggestedText && (
                            <span style={{ margin: '0 4px', color: '#64748b' }}>→</span>
                          )}
                          {card.suggestedText && <span className="wa-ins">{card.suggestedText}</span>}
                          {editable && card.originalText && card.suggestedText && !isEditingCard && (
                            <div style={{ marginTop: 6 }}>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                style={{ padding: '2px 8px', fontSize: 11, color: '#0f2942' }}
                                title="Remove strikethrough on original text while keeping your added text"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  restoreOriginalForSuggestion(card);
                                }}
                              >
                                <RotateCcw size={11} /> Keep original &amp; insert only
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div style={{ color: '#334155', fontStyle: 'italic' }}>
                          “{card.originalText.length > 90 ? `${card.originalText.slice(0, 90)}...` : card.originalText}”
                        </div>
                      )}
                    </div>

                    {/* Edit or Display Comment + Always-Ready Quick Comment Box for Every Edit/Highlight */}
                    {isEditingCard ? (
                      <div onClick={(e) => e.stopPropagation()} style={{ marginTop: 6 }}>
                        {!isSug && (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                            <span style={{ fontSize: 11.5, fontWeight: 600, color: '#475569' }}>Color:</span>
                            {Object.values(CRITERIA_STYLES).map((c) => {
                              const selected = editCategory === c.id;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  title={c.label}
                                  onClick={() => setEditCategory(c.id)}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: '50%',
                                    border: `2px solid ${selected ? c.border : '#cbd5e1'}`,
                                    background: c.bg,
                                    padding: 0,
                                    cursor: 'pointer',
                                    boxShadow: selected ? `0 0 0 1.5px ${c.border}` : 'none'
                                  }}
                                />
                              );
                            })}
                          </div>
                        )}
                        {isSug && (
                          <input
                            className="form-control"
                            style={{ padding: '5px 8px', fontSize: 12.5, marginBottom: 6 }}
                            value={editSuggested}
                            onChange={(e) => setEditSuggested(e.target.value)}
                            placeholder="Replacement / inserted text (leave empty to delete)..."
                          />
                        )}
                        <textarea
                          className="form-control"
                          rows={2}
                          autoFocus
                          style={{ padding: '5px 8px', fontSize: 12.5, marginBottom: 6 }}
                          value={editComment}
                          onChange={(e) => setEditComment(e.target.value)}
                          placeholder="Write your explanation or feedback..."
                        />
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingId(null)}>
                            Cancel
                          </button>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => saveEditCard(card)}>
                            Save
                          </button>
                        </div>
                      </div>
                    ) : card.comment ? (
                      <div
                        style={{
                          color: '#111827',
                          whiteSpace: 'pre-wrap',
                          lineHeight: 1.5,
                          background: '#f8fafc',
                          padding: '6px 8px',
                          borderRadius: 6,
                          border: '1px solid #e2e8f0',
                          cursor: editable ? 'pointer' : 'default'
                        }}
                        title={editable ? 'Click to edit comment' : undefined}
                        onClick={(e) => {
                          if (!editable) return;
                          e.stopPropagation();
                          startEditCard(card);
                        }}
                      >
                        {card.comment}
                      </div>
                    ) : (
                      editable && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          style={{ display: 'flex', gap: 5, marginTop: 6, alignItems: 'center' }}
                        >
                          <input
                            type="text"
                            className="form-control"
                            style={{ padding: '4px 8px', fontSize: 12, flex: 1, background: '#f8fafc' }}
                            placeholder={
                              isSug
                                ? `Add comment for this ${actionLabel.toLowerCase()}...`
                                : 'Add comment for this highlight...'
                            }
                            value={quickDrafts[card.id] || ''}
                            onChange={(e) =>
                              setQuickDrafts((prev) => ({ ...prev, [card.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                saveQuickComment(card);
                              }
                            }}
                            onBlur={() => {
                              if ((quickDrafts[card.id] || '').trim()) {
                                saveQuickComment(card);
                              }
                            }}
                          />
                          {(quickDrafts[card.id] || '').trim() && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ padding: '4px 8px', fontSize: 11.5 }}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => saveQuickComment(card)}
                            >
                              <Check size={12} />
                            </button>
                          )}
                        </div>
                      )
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Floating Selection Toolbar: Highlight & Comment (+ Restore Deleted Text when selecting strikethrough!) */}
      {editable && selPopup && (
        <div
          style={{
            position: 'fixed',
            top: selPopup.top,
            left: selPopup.left,
            zIndex: 1200,
            display: 'flex',
            gap: 6,
            alignItems: 'center'
          }}
        >
          <button
            type="button"
            className="wa-float-comment-btn"
            style={{ position: 'static' }}
            onMouseDown={(e) => {
              e.preventDefault();
              openCommentComposerFromPopup();
            }}
          >
            <MessageSquarePlus size={15} /> Highlight &amp; Comment
          </button>
          {selPopup.hasDeletedOverlap && (
            <button
              type="button"
              className="wa-float-comment-btn"
              style={{ position: 'static', background: '#0f766e' }}
              title="Un-delete selected red strikethrough text (keeps any green insertions)"
              onMouseDown={(e) => {
                e.preventDefault();
                restoreDeletedRange(selPopup.start, selPopup.end);
              }}
            >
              <RotateCcw size={14} /> Restore Text
            </button>
          )}
        </div>
      )}
    </div>
  );
}
