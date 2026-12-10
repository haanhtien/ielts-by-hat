import React, { useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Upload,
  X,
  Save,
  FileUp,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Image as ImageIcon,
  ClipboardPaste
} from 'lucide-react';
import { createTest, updateTest, uploadFile, parsePdfToTest, parseAnswerKeyPdf } from '../api.js';
import { QUESTION_TYPES, getQuestionTypeMeta, getPartGroups } from '../questionTypes.js';
import { isGoogleDriveUrl, resolveAudioPlaybackUrl, resolveImageUrl } from '../utils/media.js';
import RichTextEditor from './RichTextEditor.jsx';
import { isRichHtml, sanitizeRichHtml } from '../utils/richText.js';

function createBlankAnswerSheet(count = 13) {
  return Array.from({ length: count }, (_, i) => ({
    id: `ans-${i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
    number: i + 1,
    answer: '',
    explanation: ''
  }));
}

function createBlankGroup(type = 'tfng', startNum = 1) {
  const meta = getQuestionTypeMeta(type);
  const id = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const isMulti = type === 'mcq_multi';
  return {
    id,
    title: isMulti ? `Questions ${startNum}–${startNum + 1}` : `Questions ${startNum}`,
    type,
    instructions:
      type === 'tfng'
        ? 'Do the following statements agree with the information given in the passage? Write TRUE, FALSE or NOT GIVEN.'
        : type === 'ynng'
          ? 'Do the following statements agree with the claims of the writer? Write YES, NO or NOT GIVEN.'
          : type === 'matching_headings'
            ? 'Choose the correct heading for each paragraph from the list of headings below.'
            : type === 'matching_information'
              ? 'Which paragraph contains the following information? NB You may use any letter more than once.'
              : type === 'matching_features'
                ? 'Match each statement with the correct person/feature below.'
                : type === 'matching_sentence_endings'
                  ? 'Complete each sentence with the correct ending, A–E, below.'
                  : type === 'summary_completion'
                    ? 'Complete the summary below. Choose ONE WORD ONLY from the passage for each answer.'
                    : type === 'mcq_multi'
                      ? 'Choose TWO letters, A–E.'
                      : type === 'diagram_label'
                        ? 'Label the diagram below. Choose NO MORE THAN TWO WORDS from the passage for each answer.'
                        : type === 'mcq'
                          ? 'Choose the correct letter, A, B, C or D.'
                          : 'Complete the sentences below. Write ONE WORD AND/OR A NUMBER for each answer.',
    sharedOptions: meta.hasSharedBox ? [...meta.defaultOptions] : [],
    contentHeading: '',
    summaryText:
      type === 'summary_completion'
        ? `Enter summary text using [${startNum}], [${startNum + 1}] to create inline fill-in-the-blank boxes...`
        : '',
    imageUrl: '',
    questions: [
      {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        number: isMulti ? `${startNum}-${startNum + 1}` : startNum,
        type,
        maxSelect: isMulti ? 2 : undefined,
        prompt: type === 'matching_headings' ? 'Paragraph A' : '',
        options: meta.hasSharedBox ? [] : [...meta.defaultOptions],
        answer: meta.placeholderAnswer === 'TRUE' || meta.placeholderAnswer === 'YES' ? meta.placeholderAnswer : '',
        explanation: ''
      }
    ]
  };
}

function createWritingTask(taskNumber = 1) {
  const isTask1 = Number(taskNumber) === 1;
  return {
    id: `wt${isTask1 ? 1 : 2}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    taskNumber: isTask1 ? 1 : 2,
    title: isTask1 ? 'Writing Task 1' : 'Writing Task 2',
    suggestedMinutes: isTask1 ? 20 : 40,
    minWords: isTask1 ? 150 : 250,
    prompt: '',
    imageUrl: '',
    sampleAnswer: ''
  };
}

function getWritingScope(tasks = []) {
  const nums = new Set(
    (tasks || []).map((t, idx) => {
      if (t.taskNumber === 1 || t.taskNumber === 2) return t.taskNumber;
      if (/task\s*2/i.test(t.title || '')) return 2;
      if (/task\s*1/i.test(t.title || '')) return 1;
      return idx === 0 ? 1 : 2;
    })
  );
  if (nums.has(1) && nums.has(2)) return 'both';
  if (nums.has(1)) return 'task1';
  if (nums.has(2)) return 'task2';
  return 'both';
}

function createBlankBySkill(skill, displayMode = 'structured') {
  const base = {
    title: '',
    skill,
    displayMode,
    groupId: '',
    category: 'both',
    durationMinutes: skill === 'listening' ? 32 : skill === 'speaking' ? 14 : 60,
    description: '',
    directPdfUrl: '',
    audioUrl: '',
    transcript: '',
    transcriptUrl: '',
    transcriptFileName: '',
    answerSheet: skill === 'listening' || skill === 'reading' ? createBlankAnswerSheet(13) : []
  };

  if (skill === 'listening') {
    return {
      ...base,
      parts: [
        {
          id: `lp-${Date.now()}`,
          title: 'Part 1',
          subtitle: 'Questions 1–5',
          instructions: 'Write ONE WORD AND/OR A NUMBER for each answer.',
          contextText: '',
          imageUrl: '',
          questionGroups: [createBlankGroup('fill_blank', 1)]
        }
      ]
    };
  }
  if (skill === 'reading') {
    return {
      ...base,
      parts: [
        {
          id: `rp-${Date.now()}`,
          title: 'Passage 1',
          subtitle: 'Questions 1–5',
          instructions: 'Read the passage and answer the questions below.',
          passageTitle: '',
          passageSubtitle: '',
          passageContent: [''],
          imageUrl: '',
          questionGroups: [createBlankGroup('tfng', 1)]
        }
      ]
    };
  }
  if (skill === 'writing') {
    return {
      ...base,
      tasks: [createWritingTask(1), createWritingTask(2)]
    };
  }
  return {
    ...base,
    speakingParts: [
      {
        id: `sp1-${Date.now()}`,
        partNumber: 1,
        title: 'Part 1: Introduction & Interview',
        prepSeconds: 0,
        speakSeconds: 240,
        instructions: 'Answer the interview questions naturally.',
        questions: [''],
        sampleNotes: ''
      },
      {
        id: `sp2-${Date.now() + 1}`,
        partNumber: 2,
        title: 'Part 2: Individual Long Turn (Cue Card)',
        prepSeconds: 60,
        speakSeconds: 120,
        instructions: 'You have 1 minute to prepare and up to 2 minutes to speak continuously.',
        cueCardTopic: '',
        cueCardBullets: ['', '', '', ''],
        questions: [],
        sampleNotes: ''
      },
      {
        id: `sp3-${Date.now() + 2}`,
        partNumber: 3,
        title: 'Part 3: Two-way Discussion',
        prepSeconds: 0,
        speakSeconds: 240,
        instructions: 'Discuss broader ideas connected to the Part 2 topic.',
        questions: [''],
        sampleNotes: ''
      }
    ]
  };
}

function normalizeInitialTest(test) {
  const clone = JSON.parse(JSON.stringify(test));
  clone.displayMode = clone.displayMode || 'structured';
  clone.groupId = clone.groupId || '';
  if (!Array.isArray(clone.answerSheet) && (clone.skill === 'reading' || clone.skill === 'listening')) {
    clone.answerSheet = createBlankAnswerSheet(13);
  }
  if (clone.skill === 'reading' || clone.skill === 'listening') {
    clone.parts = (clone.parts || []).map((p) => {
      const groups = getPartGroups(p);
      return {
        ...p,
        questionGroups: groups.length > 0 ? groups : [createBlankGroup(clone.skill === 'reading' ? 'tfng' : 'fill_blank', 1)]
      };
    });
  }
  return clone;
}

export default function TestEditorModal({
  initialTest,
  defaultSkill = 'reading',
  defaultDisplayMode = 'structured',
  openPdfImport = false,
  groups = [],
  onClose,
  onSaved
}) {
  const isEditing = Boolean(initialTest?.id);
  const [form, setForm] = useState(() =>
    initialTest ? normalizeInitialTest(initialTest) : createBlankBySkill(defaultSkill, defaultDisplayMode)
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const [showPdfPanel, setShowPdfPanel] = useState(openPdfImport);
  const [questionPdfFile, setQuestionPdfFile] = useState(null);
  const [answerPdfFile, setAnswerPdfFile] = useState(null);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfResult, setPdfResult] = useState(null);

  const [bulkAnswerText, setBulkAnswerText] = useState('');
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [parsingDirectAns, setParsingDirectAns] = useState(false);
  const [audioPreviewErr, setAudioPreviewErr] = useState('');
  const [imagePreviewErrs, setImagePreviewErrs] = useState({});

  // Preserve drafted Task 1 / Task 2 content when switching Writing scope
  const writingTaskCacheRef = useRef({});

  const isDirectPdf = form.displayMode === 'pdf_direct';
  const writingScope = form.skill === 'writing' ? getWritingScope(form.tasks) : 'both';

  const handleWritingScopeChange = (nextScope) => {
    setForm((prev) => {
      const currentTasks = prev.tasks || [];
      currentTasks.forEach((t, idx) => {
        const num = t.taskNumber === 2 || /task\s*2/i.test(t.title || '') ? 2 : t.taskNumber === 1 || /task\s*1/i.test(t.title || '') ? 1 : idx + 1;
        writingTaskCacheRef.current[num] = { ...t, taskNumber: num };
      });

      const getOrCreate = (num) => writingTaskCacheRef.current[num] || createWritingTask(num);
      const nextTasks =
        nextScope === 'task1'
          ? [getOrCreate(1)]
          : nextScope === 'task2'
            ? [getOrCreate(2)]
            : [getOrCreate(1), getOrCreate(2)];

      const suggestedDuration = nextScope === 'task1' ? 20 : nextScope === 'task2' ? 40 : 60;
      const shouldAutoAdjustDuration = [20, 40, 60].includes(Number(prev.durationMinutes));

      return {
        ...prev,
        tasks: nextTasks,
        durationMinutes: shouldAutoAdjustDuration ? suggestedDuration : prev.durationMinutes
      };
    });
  };

  const writingScopeSelector = (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        padding: '10px 14px',
        background: '#f1f5f9',
        border: '1px solid #cbd5e1',
        borderRadius: 8,
        marginBottom: 14
      }}
    >
      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy)' }}>
        Writing Tasks Included:
      </span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[
          { id: 'both', label: 'Task 1 & Task 2 (60m)' },
          { id: 'task1', label: 'Task 1 Only (20m)' },
          { id: 'task2', label: 'Task 2 Only (40m)' }
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`btn btn-sm ${writingScope === opt.id ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => handleWritingScopeChange(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );

  const handleSkillChange = (nextSkill) => {
    if (isEditing) return;
    setForm((prev) => ({
      ...createBlankBySkill(nextSkill, prev.displayMode),
      groupId: prev.groupId,
      category: prev.category
    }));
  };

  const handleDisplayModeChange = (nextMode) => {
    setForm((prev) => {
      const next = { ...prev, displayMode: nextMode };
      if (nextMode === 'pdf_direct' && (prev.skill === 'reading' || prev.skill === 'listening')) {
        if (!Array.isArray(next.answerSheet) || next.answerSheet.length === 0) {
          next.answerSheet = createBlankAnswerSheet(13);
        }
      }
      return next;
    });
  };

  const handleUploadDirectPdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file);
      const suggestedTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
      setForm((prev) => ({
        ...prev,
        directPdfUrl: uploaded.url,
        title: prev.title.trim() ? prev.title : suggestedTitle
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleDirectAnswerPdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingDirectAns(true);
    setError('');
    try {
      const res = await parseAnswerKeyPdf({ answerPdf: file });
      if (res.items && res.items.length > 0) {
        const sheet = res.items.map((it) => ({
          id: `ans-${it.number}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
          number: it.number,
          answer: it.answer,
          explanation: it.explanation || ''
        }));
        setForm((prev) => ({ ...prev, answerSheet: sheet }));
      } else {
        setError('No numbered answer lines (e.g. 1. TRUE) were found in this PDF.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setParsingDirectAns(false);
    }
  };

  const applyBulkAnswerPaste = () => {
    const lines = bulkAnswerText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const parsed = [];
    for (const line of lines) {
      const pair = line.match(
        /^(?:Questions?\s+|Q\.?\s*)?(\d{1,2})\s*(?:&|and|[-–—,])\s*(\d{1,2})\s*[.):\-–]?\s+(.+)$/i
      );
      if (pair) {
        const n1 = parseInt(pair[1], 10);
        const n2 = parseInt(pair[2], 10);
        const cleanVal = pair[3]
          .replace(/\((?:in\s+either\s+order|in\s+any\s+order|both\s+required[^)]*)\)/gi, '')
          .trim();
        if (n1 >= 1 && n2 >= n1 && n2 <= 60 && cleanVal) {
          for (let num = n1; num <= n2; num++) {
            parsed.push({
              id: `ans-${num}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
              number: num,
              answer: cleanVal,
              explanation: ''
            });
          }
          continue;
        }
      }
      const m = line.match(/^(?:Q\.?\s*)?(\d{1,2})\s*[.):\-–]?\s+(.+)$/i);
      if (m) {
        parsed.push({
          id: `ans-${m[1]}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
          number: parseInt(m[1], 10),
          answer: m[2].trim(),
          explanation: ''
        });
      }
    }
    if (parsed.length === 0) {
      setError('No numbered answers detected. Paste one per line (e.g. 1. TRUE or 21 & 22. B, E).');
      return;
    }
    parsed.sort((a, b) => a.number - b.number);
    setForm((prev) => ({ ...prev, answerSheet: parsed }));
    setShowBulkPaste(false);
    setBulkAnswerText('');
  };

  const setAnswerSheetLength = (targetLen) => {
    const n = Math.max(1, Math.min(60, Number(targetLen) || 1));
    setForm((prev) => {
      const cur = prev.answerSheet || [];
      if (n <= cur.length) return { ...prev, answerSheet: cur.slice(0, n) };
      const extra = Array.from({ length: n - cur.length }, (_, i) => ({
        id: `ans-${cur.length + i + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
        number: cur.length + i + 1,
        answer: '',
        explanation: ''
      }));
      return { ...prev, answerSheet: [...cur, ...extra] };
    });
  };

  const handleParsePdfs = async () => {
    if (!questionPdfFile) {
      setError('Please choose a Question PDF file first.');
      return;
    }
    setError('');
    setParsingPdf(true);
    try {
      const data = await parsePdfToTest({
        skill: form.skill,
        questionPdf: questionPdfFile,
        answerPdf: answerPdfFile
      });
      setPdfResult(data);
      const normalized = normalizeInitialTest(data.parsedTest);
      setForm((prev) => ({
        ...normalized,
        displayMode: 'structured',
        groupId: prev.groupId,
        category: prev.category || normalized.category || 'both',
        id: prev.id
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setParsingPdf(false);
    }
  };

  const renumberParts = (parts) => {
    let n = 1;
    return parts.map((p) => {
      const groups = (p.questionGroups || []).map((g) => {
        const gStart = n;
        const questions = (g.questions || []).map((q) => {
          const qType = q.type || g.type;
          if (qType === 'mcq_multi') {
            const span = Math.max(2, Number(q.maxSelect) || 2);
            const numLabel = `${n}-${n + span - 1}`;
            n += span;
            return { ...q, type: qType, number: numLabel };
          }
          const assigned = n++;
          return { ...q, type: qType, number: assigned };
        });
        const gEnd = n - 1;
        return {
          ...g,
          title: g.title && g.title.trim() ? g.title : gStart === gEnd ? `Question ${gStart}` : `Questions ${gStart}–${gEnd}`,
          questions
        };
      });
      const flat = groups.flatMap((g) => g.questions);
      return { ...p, questionGroups: groups, questions: flat };
    });
  };

  const getNextQuestionNum = (parts) => {
    let count = 0;
    (parts || []).forEach((p) => {
      (p.questionGroups || []).forEach((g) => {
        (g.questions || []).forEach((q) => {
          count += q.type === 'mcq_multi' ? Math.max(2, Number(q.maxSelect) || 2) : 1;
        });
      });
    });
    return count + 1;
  };

  const handleUploadAudio = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file);
      setForm((prev) => ({ ...prev, audioUrl: uploaded.url }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadTranscriptFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file, file.name);
      let extractedTxt = '';
      if (/\.txt$/i.test(file.name) || file.type === 'text/plain') {
        try {
          extractedTxt = await file.text();
        } catch {
          extractedTxt = '';
        }
      }
      setForm((prev) => ({
        ...prev,
        transcriptUrl: uploaded.url,
        transcriptFileName: file.name,
        transcript: prev.transcript?.trim() ? prev.transcript : extractedTxt
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleUploadPartImage = async (pIdx, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file);
      updatePart(pIdx, { imageUrl: uploaded.url });
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadGroupImage = async (pIdx, gIdx, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file);
      updateGroup(pIdx, gIdx, { imageUrl: uploaded.url });
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleUploadTaskImage = async (taskIdx, e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const uploaded = await uploadFile(file);
      setForm((prev) => {
        const tasks = [...prev.tasks];
        tasks[taskIdx] = { ...tasks[taskIdx], imageUrl: uploaded.url };
        return { ...prev, tasks };
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) {
      setError('Please enter a test title.');
      return;
    }
    if (isDirectPdf && !form.directPdfUrl) {
      setError('Please upload a Question PDF file for Direct PDF mode.');
      return;
    }

    const payload = JSON.parse(JSON.stringify(form));
    if (!isDirectPdf && (payload.skill === 'listening' || payload.skill === 'reading')) {
      payload.parts = renumberParts(payload.parts || []);
      if (payload.skill === 'reading') {
        payload.parts = payload.parts.map((p) => {
          if (typeof p.passageContent === 'string' && isRichHtml(p.passageContent)) {
            return { ...p, passageContent: sanitizeRichHtml(p.passageContent) };
          }
          return {
            ...p,
            passageContent: Array.isArray(p.passageContent)
              ? p.passageContent.filter((x) => String(x || '').trim() !== '')
              : String(p.passageContent || '')
                  .split(/\n\s*\n/)
                  .map((x) => x.trim())
                  .filter(Boolean)
          };
        });
      }
    }
    if (payload.skill === 'speaking' && Array.isArray(payload.speakingParts)) {
      payload.speakingParts = payload.speakingParts.map((sp) => ({
        ...sp,
        questions: (sp.questions || []).map((q) => String(q || '').trim()).filter(Boolean),
        cueCardBullets: (sp.cueCardBullets || []).map((b) => String(b || '').trim()).filter(Boolean)
      }));
    }

    setSaving(true);
    try {
      const saved = isEditing ? await updateTest(initialTest.id, payload) : await createTest(payload);
      onSaved(saved);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const updatePart = (pIdx, patch) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      parts[pIdx] = { ...parts[pIdx], ...patch };
      return { ...prev, parts };
    });
  };

  const addPart = () => {
    setForm((prev) => {
      const nextIndex = (prev.parts || []).length + 1;
      const nextNum = getNextQuestionNum(prev.parts);
      const newPart =
        prev.skill === 'reading'
          ? {
              id: `rp-${Date.now()}`,
              title: `Passage ${nextIndex}`,
              subtitle: '',
              instructions: 'Read the passage and answer the questions.',
              passageTitle: '',
              passageSubtitle: '',
              passageContent: [''],
              imageUrl: '',
              questionGroups: [createBlankGroup('tfng', nextNum)]
            }
          : {
              id: `lp-${Date.now()}`,
              title: `Part ${nextIndex}`,
              subtitle: '',
              instructions: 'Listen and complete the questions below.',
              contextText: '',
              imageUrl: '',
              questionGroups: [createBlankGroup('fill_blank', nextNum)]
            };
      return { ...prev, parts: [...(prev.parts || []), newPart] };
    });
  };

  const removePart = (pIdx) => {
    setForm((prev) => ({ ...prev, parts: renumberParts(prev.parts.filter((_, i) => i !== pIdx)) }));
  };

  const addGroup = (pIdx, groupType = 'tfng') => {
    setForm((prev) => {
      const nextNum = getNextQuestionNum(prev.parts);
      const parts = [...prev.parts];
      const nextGroups = [...(parts[pIdx].questionGroups || []), createBlankGroup(groupType, nextNum)];
      parts[pIdx] = { ...parts[pIdx], questionGroups: nextGroups };
      return { ...prev, parts: renumberParts(parts) };
    });
  };

  const updateGroup = (pIdx, gIdx, patch) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      const groups = [...(parts[pIdx].questionGroups || [])];
      const oldGroup = groups[gIdx];
      let nextGroup = { ...oldGroup, ...patch };

      if (patch.type && patch.type !== oldGroup.type) {
        const meta = getQuestionTypeMeta(patch.type);
        if (meta.hasSharedBox && (!nextGroup.sharedOptions || nextGroup.sharedOptions.length === 0)) {
          nextGroup.sharedOptions = [...meta.defaultOptions];
        }
        nextGroup.questions = (nextGroup.questions || []).map((q) => ({
          ...q,
          type: patch.type,
          maxSelect: patch.type === 'mcq_multi' ? q.maxSelect || 2 : undefined,
          options: meta.hasSharedBox
            ? []
            : patch.type === 'tfng'
              ? ['TRUE', 'FALSE', 'NOT GIVEN']
              : patch.type === 'ynng'
                ? ['YES', 'NO', 'NOT GIVEN']
                : patch.type === 'mcq' || patch.type === 'mcq_multi'
                  ? q.options?.length >= 2
                    ? q.options
                    : [...meta.defaultOptions]
                  : []
        }));
      }

      groups[gIdx] = nextGroup;
      parts[pIdx] = { ...parts[pIdx], questionGroups: groups };
      return { ...prev, parts: patch.type ? renumberParts(parts) : parts };
    });
  };

  const removeGroup = (pIdx, gIdx) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      parts[pIdx] = { ...parts[pIdx], questionGroups: parts[pIdx].questionGroups.filter((_, i) => i !== gIdx) };
      return { ...prev, parts: renumberParts(parts) };
    });
  };

  const addQuestionToGroup = (pIdx, gIdx) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      const groups = [...parts[pIdx].questionGroups];
      const g = groups[gIdx];
      const meta = getQuestionTypeMeta(g.type);
      const q = {
        id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        number: 1,
        type: g.type,
        maxSelect: g.type === 'mcq_multi' ? 2 : undefined,
        prompt: g.type === 'matching_headings' ? `Paragraph ${String.fromCharCode(65 + (g.questions || []).length)}` : '',
        options: meta.hasSharedBox ? [] : [...meta.defaultOptions],
        answer: '',
        explanation: ''
      };
      groups[gIdx] = { ...g, questions: [...(g.questions || []), q] };
      parts[pIdx] = { ...parts[pIdx], questionGroups: groups };
      return { ...prev, parts: renumberParts(parts) };
    });
  };

  const updateQuestionInGroup = (pIdx, gIdx, qIdx, patch) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      const groups = [...parts[pIdx].questionGroups];
      const questions = [...groups[gIdx].questions];
      questions[qIdx] = { ...questions[qIdx], ...patch };
      groups[gIdx] = { ...groups[gIdx], questions };
      parts[pIdx] = { ...parts[pIdx], questionGroups: groups };
      return { ...prev, parts: patch.maxSelect ? renumberParts(parts) : parts };
    });
  };

  const removeQuestionFromGroup = (pIdx, gIdx, qIdx) => {
    setForm((prev) => {
      const parts = [...prev.parts];
      const groups = [...parts[pIdx].questionGroups];
      groups[gIdx] = { ...groups[gIdx], questions: groups[gIdx].questions.filter((_, i) => i !== qIdx) };
      parts[pIdx] = { ...parts[pIdx], questionGroups: groups };
      return { ...prev, parts: renumberParts(parts) };
    });
  };

  return (
    <div className="modal-backdrop">
      <form className="modal-box modal-xl" onSubmit={handleSave}>
        <div className="modal-header">
          <h2>{isEditing ? 'Edit Test & Answer Key' : 'IELTS by HAT — Create / Upload Test'}</h2>
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {error && (
            <div className="badge badge-exam" style={{ width: '100%', padding: '10px 14px', borderRadius: 8, marginBottom: 14 }}>
              {error}
            </div>
          )}

          {/* MODE SELECTOR */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
            <button
              type="button"
              onClick={() => handleDisplayModeChange('pdf_direct')}
              style={{
                border: `2px solid ${isDirectPdf ? '#0f766e' : '#dce3ec'}`,
                background: isDirectPdf ? '#f0fdfa' : '#fff',
                borderRadius: 10,
                padding: '12px 14px',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--navy)' }}>
                <FileText size={17} color="#0f766e" /> Direct PDF Mode (Fastest for PDFs)
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                Upload your original PDF for any of the 4 skills. Students view the PDF on the left and enter answers, write essays, or record Speaking on the right.
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleDisplayModeChange('structured')}
              style={{
                border: `2px solid ${!isDirectPdf ? '#0f2942' : '#dce3ec'}`,
                background: !isDirectPdf ? '#eff6ff' : '#fff',
                borderRadius: 10,
                padding: '12px 14px',
                textAlign: 'left'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--navy)' }}>
                <Sparkles size={17} color="#1d4ed8" /> Interactive CD-IELTS Mode (11 Question Types)
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                Build interactive tests with passage highlighting, diagram images, or auto-extract structured questions from a PDF.
              </div>
            </button>
          </div>

          {/* COMMON METADATA */}
          <div className="form-group">
            <label>Test Title *</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Cambridge IELTS 19 — Reading Test 2"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Skill</label>
              <select className="form-control" disabled={isEditing} value={form.skill} onChange={(e) => handleSkillChange(e.target.value)}>
                <option value="listening">Listening</option>
                <option value="reading">Reading</option>
                <option value="writing">Writing</option>
                <option value="speaking">Speaking</option>
              </select>
            </div>
            <div className="form-group">
              <label>Level / Group</label>
              <select className="form-control" value={form.groupId || ''} onChange={(e) => setForm({ ...form, groupId: e.target.value })}>
                <option value="">-- Ungrouped --</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Mode Availability</label>
              <select className="form-control" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="both">Both Real Exam & Practice</option>
                <option value="exam">Real Exam Only</option>
                <option value="practice">Practice Only</option>
              </select>
            </div>
            <div className="form-group">
              <label>Official Duration (minutes)</label>
              <input
                type="number"
                min={1}
                max={180}
                className="form-control"
                value={form.durationMinutes}
                onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })}
              />
            </div>
          </div>

          <div className="form-group">
            <label>Short Description</label>
            <textarea
              className="form-control"
              rows={2}
              placeholder="Topics covered, question summary, or instructions..."
              value={form.description || ''}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          {/* LISTENING AUDIO */}
          {form.skill === 'listening' && (
            <div className="card card-pad" style={{ background: '#f8fafc', marginBottom: 18 }}>
              <h4 style={{ margin: '0 0 12px 0', color: 'var(--navy)' }}>Listening Audio Track</h4>
              <div className="form-row">
                <div className="form-group">
                  <label>Paste Google Drive Link or Direct Audio URL (Recommended — 0 MB storage)</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
                    value={form.audioUrl || ''}
                    onChange={(e) => {
                      setAudioPreviewErr('');
                      setForm({ ...form, audioUrl: e.target.value });
                    }}
                  />
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    On Google Drive: <strong>Share → Anyone with the link (Viewer)</strong> → Copy link &amp; paste here.
                  </div>
                </div>
                <div className="form-group">
                  <label>Or Upload Audio File directly (MP3, WAV, M4A, max 50 MB)</label>
                  <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', width: 'fit-content' }}>
                    <Upload size={14} /> {uploading ? 'Uploading...' : 'Choose Audio File'}
                    <input type="file" accept="audio/*" hidden onChange={handleUploadAudio} />
                  </label>
                </div>
              </div>
              {form.audioUrl && isGoogleDriveUrl(form.audioUrl) && (
                <div className="badge badge-practice" style={{ marginBottom: 8, padding: '6px 10px', borderRadius: 6 }}>
                  ✓ Google Drive Audio connected — streams directly with 0 MB server storage
                </div>
              )}
              {form.audioUrl && (
                <audio
                  key={resolveAudioPlaybackUrl(form.audioUrl)}
                  controls
                  src={resolveAudioPlaybackUrl(form.audioUrl)}
                  style={{ width: '100%', marginBottom: 8 }}
                  onCanPlay={() => setAudioPreviewErr('')}
                  onError={() =>
                    setAudioPreviewErr(
                      isGoogleDriveUrl(form.audioUrl)
                        ? 'Unable to load Google Drive audio. Make sure the file is shared as "Anyone with the link (Viewer)".'
                        : 'Unable to load this audio URL. Please check the file or link.'
                    )
                  }
                />
              )}
              {audioPreviewErr && (
                <div className="badge badge-exam" style={{ width: '100%', padding: '8px 10px', borderRadius: 6, marginBottom: 10 }}>
                  {audioPreviewErr}
                </div>
              )}

              <div className="form-group">
                <label>Audio Transcript File (Upload PDF/DOCX/TXT or paste Google Drive link)</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                  <label className="btn btn-outline btn-sm" style={{ display: 'inline-flex', width: 'fit-content' }}>
                    <FileUp size={14} /> {uploading ? 'Uploading...' : form.transcriptUrl ? 'Replace Transcript File' : 'Upload Transcript File'}
                    <input
                      type="file"
                      accept=".pdf,.txt,.doc,.docx,application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      hidden
                      onChange={handleUploadTranscriptFile}
                    />
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    style={{ flex: 1, minWidth: 240, padding: '6px 10px', fontSize: 13 }}
                    placeholder="Or paste Google Drive link for Transcript PDF/DOCX..."
                    value={form.transcriptUrl || ''}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        transcriptUrl: e.target.value,
                        transcriptFileName: e.target.value ? prev.transcriptFileName || 'Transcript' : ''
                      }))
                    }
                  />
                  {form.transcriptUrl && (
                    <>
                      <a
                        href={form.transcriptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        <ExternalLink size={13} /> Open
                      </a>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() => setForm((prev) => ({ ...prev, transcriptUrl: '', transcriptFileName: '' }))}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Or Paste Audio Transcript Text (optional — viewable &amp; downloadable as PDF)</label>
                <textarea className="form-control" rows={3} value={form.transcript || ''} onChange={(e) => setForm({ ...form, transcript: e.target.value })} />
              </div>
            </div>
          )}

          {/* MODE A: DIRECT PDF UPLOAD */}
          {isDirectPdf && (
            <div className="card card-pad" style={{ background: '#f0fdfa', borderColor: '#5eead4', marginBottom: 18 }}>
              <h3 style={{ margin: '0 0 10px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <FileText size={18} color="#0f766e" /> Direct PDF Configuration ({form.skill.toUpperCase()})
              </h3>

              <div className="form-group">
                <label>Question PDF File * (Upload PDF or paste Google Drive PDF link)</label>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label className="btn btn-teal btn-sm">
                    <Upload size={14} /> {uploading ? 'Uploading...' : form.directPdfUrl ? 'Replace Question PDF' : 'Upload Question PDF'}
                    <input type="file" accept="application/pdf,.pdf" hidden onChange={handleUploadDirectPdf} />
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    style={{ flex: 1, minWidth: 240, padding: '6px 10px', fontSize: 13 }}
                    placeholder="Or paste Google Drive PDF link (0 MB server storage)..."
                    value={form.directPdfUrl || ''}
                    onChange={(e) => setForm((prev) => ({ ...prev, directPdfUrl: e.target.value }))}
                  />
                  {form.directPdfUrl && (
                    <a href={form.directPdfUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
                      <ExternalLink size={13} /> Preview PDF
                    </a>
                  )}
                </div>
              </div>

              {(form.skill === 'reading' || form.skill === 'listening') && (
                <div style={{ marginTop: 14, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                    <div>
                      <strong style={{ color: 'var(--navy)', fontSize: 14.5 }}>
                        Auto-Grading Answer Sheet ({(form.answerSheet || []).length} questions)
                      </strong>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        Alternatives: <code>24|twenty-four</code>. Multi-answer (any order): enter <code>B, E</code> in each box of the pair (e.g. Q21 &amp; Q22) or in one box. <code>T/F/NG</code> &amp; <code>Y/N/NG</code> are auto-accepted.
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <label className="btn btn-primary btn-sm">
                        <FileUp size={13} /> {parsingDirectAns ? 'Reading...' : 'Import from Answer PDF'}
                        <input type="file" accept="application/pdf,.pdf" hidden onChange={handleDirectAnswerPdf} />
                      </label>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowBulkPaste((v) => !v)}>
                        <ClipboardPaste size={13} /> Bulk Paste Answers
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>Questions:</span>
                    {[10, 13, 14, 20, 40].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        className={`btn btn-sm ${(form.answerSheet || []).length === cnt ? 'btn-primary' : 'btn-outline'}`}
                        onClick={() => setAnswerSheetLength(cnt)}
                      >
                        {cnt}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={60}
                      className="form-control"
                      style={{ width: 78, padding: '5px 8px' }}
                      value={(form.answerSheet || []).length}
                      onChange={(e) => setAnswerSheetLength(e.target.value)}
                    />
                  </div>

                  {showBulkPaste && (
                    <div style={{ marginBottom: 12, padding: 10, background: '#f8fafc', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                      <label style={{ fontSize: 12.5, fontWeight: 600, display: 'block', marginBottom: 4 }}>
                        Paste numbered answers (one per line, e.g. <code>1. TRUE</code>, <code>2. warehouses</code>):
                      </label>
                      <textarea
                        className="form-control"
                        rows={5}
                        value={bulkAnswerText}
                        onChange={(e) => setBulkAnswerText(e.target.value)}
                        placeholder={'1. TRUE\n2. FALSE\n3. NOT GIVEN\n4. warehouses'}
                      />
                      <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                        <button type="button" className="btn btn-teal btn-sm" onClick={applyBulkAnswerPaste}>Apply Answers</button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowBulkPaste(false)}>Close</button>
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8, maxHeight: 340, overflowY: 'auto', padding: 4 }}>
                    {(form.answerSheet || []).map((item, idx) => (
                      <div
                        key={item.id || idx}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f8fafc', padding: '6px 8px', borderRadius: 6, border: '1px solid #e2e8f0' }}
                      >
                        <span className="cd-q-num" style={{ marginRight: 0, minWidth: 28, height: 24, fontSize: 12 }}>
                          {item.number}
                        </span>
                        <input
                          type="text"
                          className="form-control"
                          style={{ padding: '5px 8px', fontSize: 13 }}
                          placeholder="Correct answer..."
                          value={item.answer || ''}
                          onChange={(e) => {
                            const sheet = [...form.answerSheet];
                            sheet[idx] = { ...sheet[idx], answer: e.target.value };
                            setForm({ ...form, answerSheet: sheet });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {form.skill === 'writing' && (
                <div style={{ marginTop: 12 }}>
                  <p style={{ fontSize: 13, color: '#334155', margin: '0 0 10px 0' }}>
                    Students will read the Writing PDF on the left and type their essay response(s) on the right with live word counts.
                  </p>
                  {writingScopeSelector}
                  {(form.tasks || []).map((task, idx) => (
                    <div key={task.id || idx} style={{ background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #cbd5e1', marginBottom: 10 }}>
                      <div className="form-row">
                        <div className="form-group">
                          <label>{task.title} — Minimum Words</label>
                          <input
                            type="number"
                            className="form-control"
                            value={task.minWords}
                            onChange={(e) => {
                              const tasks = [...form.tasks];
                              tasks[idx] = { ...tasks[idx], minWords: Number(e.target.value) };
                              setForm({ ...form, tasks });
                            }}
                          />
                        </div>
                        <div className="form-group">
                          <label>Suggested Time (mins)</label>
                          <input
                            type="number"
                            className="form-control"
                            value={task.suggestedMinutes}
                            onChange={(e) => {
                              const tasks = [...form.tasks];
                              tasks[idx] = { ...tasks[idx], suggestedMinutes: Number(e.target.value) };
                              setForm({ ...form, tasks });
                            }}
                          />
                        </div>
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Model Answer for {task.title} (optional)</label>
                        <textarea
                          className="form-control"
                          rows={2}
                          value={task.sampleAnswer || ''}
                          onChange={(e) => {
                            const tasks = [...form.tasks];
                            tasks[idx] = { ...tasks[idx], sampleAnswer: e.target.value };
                            setForm({ ...form, tasks });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {form.skill === 'speaking' && (
                <div style={{ marginTop: 10, background: '#fff', padding: 12, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, color: '#334155' }}>
                  <strong>Speaking PDF Mode:</strong> Students read the Speaking PDF on the left, prepare untimed <strong>Take Notes</strong> submitted to you, and record Parts 1, 2 & 3 audio on the right.
                </div>
              )}
            </div>
          )}

          {/* MODE B: STRUCTURED INTERACTIVE EDITOR */}
          {!isDirectPdf && (
            <>
              {!isEditing && (
                <div
                  className="card card-pad"
                  style={{ marginBottom: 20, background: 'linear-gradient(135deg, #f0fdfa 0%, #eff6ff 100%)', borderColor: '#5eead4' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <FileUp size={18} color="#0f766e" />
                      <strong style={{ color: 'var(--navy)', fontSize: 14.5 }}>
                        Auto-Extract Questions & Answer Key from PDF (11 IELTS Types)
                      </strong>
                    </div>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowPdfPanel((v) => !v)}>
                      {showPdfPanel ? 'Collapse' : 'Open PDF Importer'}
                    </button>
                  </div>

                  {showPdfPanel && (
                    <div style={{ marginTop: 12 }}>
                      <div className="form-row">
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label>Question PDF *</label>
                          <label className="btn btn-outline btn-sm" style={{ width: '100%', justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <Upload size={14} />
                            {questionPdfFile ? questionPdfFile.name : 'Choose Question PDF...'}
                            <input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => setQuestionPdfFile(e.target.files?.[0] || null)} />
                          </label>
                        </div>
                        <div className="form-group" style={{ marginBottom: 0 }}>
                          <label>Answer Key PDF (optional)</label>
                          <label className="btn btn-outline btn-sm" style={{ width: '100%', justifyContent: 'flex-start', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            <Upload size={14} />
                            {answerPdfFile ? answerPdfFile.name : 'Choose Answer PDF...'}
                            <input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => setAnswerPdfFile(e.target.files?.[0] || null)} />
                          </label>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-teal btn-sm" disabled={!questionPdfFile || parsingPdf} onClick={handleParsePdfs}>
                          <Sparkles size={14} /> {parsingPdf ? 'Parsing PDF...' : 'Extract & Populate Test'}
                        </button>
                        {pdfResult?.questionPdfUrl && (
                          <a href={pdfResult.questionPdfUrl} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm" style={{ textDecoration: 'none' }}>
                            <ExternalLink size={13} /> Open Source PDF
                          </a>
                        )}
                      </div>

                      {pdfResult && (
                        <div style={{ marginTop: 10, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: 10 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#0f766e', fontWeight: 700, fontSize: 13 }}>
                            <CheckCircle2 size={15} />
                            <span>
                              Read {pdfResult.summary.questionPages} question page(s)
                              {pdfResult.summary.answerPages > 0 ? ` + ${pdfResult.summary.answerPages} answer page(s)` : ''}
                              {(form.skill === 'reading' || form.skill === 'listening') &&
                                ` • Extracted ${pdfResult.summary.questionsFound} questions & matched ${pdfResult.summary.answersMatched} answers`}
                            </span>
                          </div>
                          {pdfResult.summary.detectedTypes?.length > 0 && (
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                              {pdfResult.summary.detectedTypes.map((tId) => (
                                <span key={tId} className="badge badge-both">{getQuestionTypeMeta(tId).shortLabel}</span>
                              ))}
                            </div>
                          )}
                          {pdfResult.summary.warnings?.length > 0 && (
                            <div style={{ marginTop: 6, color: '#b45309', fontSize: 12.5 }}>
                              {pdfResult.summary.warnings.map((w, i) => (
                                <div key={i} style={{ display: 'flex', gap: 5, marginTop: 2 }}>
                                  <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                                  <span>{w}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {(form.skill === 'listening' || form.skill === 'reading') && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h3 style={{ margin: 0, color: 'var(--navy)' }}>
                      {form.skill === 'reading' ? 'Reading Passages & Question Groups' : 'Listening Parts & Question Groups'}
                    </h3>
                    <button type="button" className="btn btn-outline btn-sm" onClick={addPart}>
                      <Plus size={14} /> Add {form.skill === 'reading' ? 'Passage' : 'Part'}
                    </button>
                  </div>

                  {(form.parts || []).map((part, pIdx) => (
                    <div key={part.id || pIdx} className="card card-pad" style={{ marginBottom: 18, borderColor: '#94a3b8' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                        <strong style={{ fontSize: 15, color: 'var(--navy)' }}>{part.title || `Part ${pIdx + 1}`}</strong>
                        {(form.parts || []).length > 1 && (
                          <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => removePart(pIdx)}>
                            <Trash2 size={13} /> Delete Section
                          </button>
                        )}
                      </div>

                      <div className="form-row">
                        <div className="form-group">
                          <label>Section Title (e.g. Passage 1 / Part 1)</label>
                          <input className="form-control" value={part.title || ''} onChange={(e) => updatePart(pIdx, { title: e.target.value })} />
                        </div>
                        <div className="form-group">
                          <label>Question Range (e.g. Questions 1–13)</label>
                          <input className="form-control" value={part.subtitle || ''} onChange={(e) => updatePart(pIdx, { subtitle: e.target.value })} />
                        </div>
                      </div>

                      <div className="form-group">
                        <label>Section Image (optional — Upload image or paste Google Drive link)</label>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <label className="btn btn-outline btn-sm">
                            <ImageIcon size={14} /> {uploading ? 'Uploading...' : 'Upload Image'}
                            <input type="file" accept="image/*" hidden onChange={(e) => handleUploadPartImage(pIdx, e)} />
                          </label>
                          <input
                            type="text"
                            className="form-control"
                            style={{ flex: 1, minWidth: 230, padding: '6px 10px', fontSize: 13 }}
                            placeholder="Or paste Google Drive image link (0 MB storage)..."
                            value={part.imageUrl || ''}
                            onChange={(e) => {
                              setImagePreviewErrs((prev) => ({ ...prev, [`part-${pIdx}`]: '' }));
                              updatePart(pIdx, { imageUrl: e.target.value });
                            }}
                          />
                          {part.imageUrl && (
                            <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => updatePart(pIdx, { imageUrl: '' })}>
                              Remove
                            </button>
                          )}
                        </div>
                        {part.imageUrl && (
                          <img
                            src={resolveImageUrl(part.imageUrl)}
                            alt="Section"
                            style={{ maxHeight: 160, marginTop: 8, borderRadius: 6, border: '1px solid #cbd5e1', display: 'block' }}
                            onLoad={() => setImagePreviewErrs((prev) => ({ ...prev, [`part-${pIdx}`]: '' }))}
                            onError={() =>
                              setImagePreviewErrs((prev) => ({
                                ...prev,
                                [`part-${pIdx}`]: isGoogleDriveUrl(part.imageUrl)
                                  ? 'Unable to load Google Drive image. Set sharing to "Anyone with the link (Viewer)".'
                                  : 'Unable to load this image URL.'
                              }))
                            }
                          />
                        )}
                        {imagePreviewErrs[`part-${pIdx}`] && (
                          <div className="badge badge-exam" style={{ marginTop: 6, padding: '6px 10px', borderRadius: 6 }}>
                            {imagePreviewErrs[`part-${pIdx}`]}
                          </div>
                        )}
                      </div>

                      {form.skill === 'listening' && (
                        <div className="form-group">
                          <label>Context / Form Notes (optional left pane — supports Bold, Italic, Lists &amp; Tables)</label>
                          <RichTextEditor
                            value={part.contextText || ''}
                            minHeight={110}
                            placeholder="Paste or type Listening notes/table here..."
                            onChange={(html) => updatePart(pIdx, { contextText: html })}
                          />
                        </div>
                      )}

                      {form.skill === 'reading' && (
                        <>
                          <div className="form-row">
                            <div className="form-group">
                              <label>Passage Title</label>
                              <input className="form-control" value={part.passageTitle || ''} onChange={(e) => updatePart(pIdx, { passageTitle: e.target.value })} />
                            </div>
                            <div className="form-group">
                              <label>Passage Subtitle</label>
                              <input className="form-control" value={part.passageSubtitle || ''} onChange={(e) => updatePart(pIdx, { passageSubtitle: e.target.value })} />
                            </div>
                          </div>
                          <div className="form-group">
                            <label>Passage Content (paste from Word/Docs to keep bold, italic &amp; paragraph gaps; Enter for new paragraph)</label>
                            <RichTextEditor
                              value={part.passageContent}
                              minHeight={210}
                              placeholder="Paste or type the Reading passage here..."
                              onChange={(html) => updatePart(pIdx, { passageContent: html })}
                            />
                          </div>
                        </>
                      )}

                      <div style={{ marginTop: 14, paddingTop: 14, borderTop: '2px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                          <strong style={{ fontSize: 14, color: 'var(--navy)' }}>
                            Question Groups in {part.title} ({(part.questionGroups || []).length})
                          </strong>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => addGroup(pIdx, 'matching_headings')}>
                            <Plus size={13} /> Add Question Group
                          </button>
                        </div>

                        {(part.questionGroups || []).map((group, gIdx) => {
                          const typeMeta = getQuestionTypeMeta(group.type);
                          return (
                            <div
                              key={group.id || gIdx}
                              style={{ border: '1.5px solid #cbd5e1', borderRadius: 10, padding: 14, marginBottom: 14, background: '#f8fafc' }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                                <span className="badge badge-both">Group {gIdx + 1}: {typeMeta.shortLabel}</span>
                                {(part.questionGroups || []).length > 1 && (
                                  <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => removeGroup(pIdx, gIdx)}>
                                    <Trash2 size={12} /> Remove Group
                                  </button>
                                )}
                              </div>

                              <div className="form-row">
                                <div className="form-group">
                                  <label>IELTS Question Type (11 Official Types)</label>
                                  <select className="form-control" value={group.type} onChange={(e) => updateGroup(pIdx, gIdx, { type: e.target.value })}>
                                    {QUESTION_TYPES.map((qt) => (
                                      <option key={qt.id} value={qt.id}>{qt.label}</option>
                                    ))}
                                  </select>
                                </div>
                                <div className="form-group">
                                  <label>Group Heading (e.g. Questions 1–5)</label>
                                  <input className="form-control" value={group.title || ''} onChange={(e) => updateGroup(pIdx, gIdx, { title: e.target.value })} />
                                </div>
                              </div>

                              <div className="form-group">
                                <label>Group Instructions</label>
                                <RichTextEditor
                                  compact
                                  minHeight={56}
                                  placeholder="e.g. Write ONE WORD ONLY for each answer..."
                                  value={group.instructions || ''}
                                  onChange={(html) => updateGroup(pIdx, gIdx, { instructions: html })}
                                />
                              </div>

                              <div className="form-group">
                                <label>Topic / Box Heading (optional — e.g. WEST BAY HOTEL, The Impact of Urban Trees)</label>
                                <input
                                  className="form-control"
                                  placeholder="Optional bold heading displayed above this set of notes/questions..."
                                  value={group.contentHeading || ''}
                                  onChange={(e) => updateGroup(pIdx, gIdx, { contentHeading: e.target.value })}
                                />
                              </div>

                              <div className="form-group">
                                <label>Group Image (optional — Upload image or paste Google Drive link)</label>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                  <label className="btn btn-outline btn-sm">
                                    <ImageIcon size={14} /> {uploading ? 'Uploading...' : 'Upload Image'}
                                    <input type="file" accept="image/*" hidden onChange={(e) => handleUploadGroupImage(pIdx, gIdx, e)} />
                                  </label>
                                  <input
                                    type="text"
                                    className="form-control"
                                    style={{ flex: 1, minWidth: 230, padding: '6px 10px', fontSize: 13 }}
                                    placeholder="Or paste Google Drive image link (0 MB storage)..."
                                    value={group.imageUrl || ''}
                                    onChange={(e) => {
                                      setImagePreviewErrs((prev) => ({ ...prev, [`grp-${pIdx}-${gIdx}`]: '' }));
                                      updateGroup(pIdx, gIdx, { imageUrl: e.target.value });
                                    }}
                                  />
                                  {group.imageUrl && (
                                    <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => updateGroup(pIdx, gIdx, { imageUrl: '' })}>
                                      Remove
                                    </button>
                                  )}
                                </div>
                                {group.imageUrl && (
                                  <img
                                    src={resolveImageUrl(group.imageUrl)}
                                    alt="Group visual"
                                    style={{ maxHeight: 180, marginTop: 8, borderRadius: 6, border: '1px solid #cbd5e1', display: 'block' }}
                                    onLoad={() => setImagePreviewErrs((prev) => ({ ...prev, [`grp-${pIdx}-${gIdx}`]: '' }))}
                                    onError={() =>
                                      setImagePreviewErrs((prev) => ({
                                        ...prev,
                                        [`grp-${pIdx}-${gIdx}`]: isGoogleDriveUrl(group.imageUrl)
                                          ? 'Unable to load Google Drive image. Set sharing to "Anyone with the link (Viewer)".'
                                          : 'Unable to load this image URL.'
                                      }))
                                    }
                                  />
                                )}
                                {imagePreviewErrs[`grp-${pIdx}-${gIdx}`] && (
                                  <div className="badge badge-exam" style={{ marginTop: 6, padding: '6px 10px', borderRadius: 6 }}>
                                    {imagePreviewErrs[`grp-${pIdx}-${gIdx}`]}
                                  </div>
                                )}
                              </div>

                              {typeMeta.hasSharedBox && (
                                <div className="form-group">
                                  <label>{typeMeta.sharedBoxLabel}</label>
                                  <textarea
                                    className="form-control"
                                    rows={4}
                                    value={(group.sharedOptions || []).join('\n')}
                                    onChange={(e) => updateGroup(pIdx, gIdx, { sharedOptions: e.target.value.split('\n') })}
                                  />
                                </div>
                              )}

                              {group.type === 'summary_completion' && (
                                <div className="form-group">
                                  <label>Summary / Notes Paragraph (use <code>[10]</code>, <code>[11]</code> for interactive inline blanks)</label>
                                  <textarea className="form-control" rows={4} value={group.summaryText || ''} onChange={(e) => updateGroup(pIdx, gIdx, { summaryText: e.target.value })} />
                                </div>
                              )}

                              <div style={{ marginTop: 10 }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                  <strong style={{ fontSize: 13 }}>Questions & Answer Keys ({(group.questions || []).length})</strong>
                                  <button type="button" className="btn btn-outline btn-sm" onClick={() => addQuestionToGroup(pIdx, gIdx)}>
                                    <Plus size={13} /> Add Question
                                  </button>
                                </div>

                                {(group.questions || []).map((q, qIdx) => (
                                  <div key={q.id || qIdx} style={{ background: '#fff', border: '1px solid #dce3ec', borderRadius: 8, padding: 11, marginBottom: 8 }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                      <span className="badge badge-neutral">Q#{q.number}</span>
                                      <button type="button" className="btn btn-danger-outline btn-sm" style={{ padding: '2px 8px' }} onClick={() => removeQuestionFromGroup(pIdx, gIdx, qIdx)}>
                                        <Trash2 size={12} /> Remove
                                      </button>
                                    </div>

                                    <div className="form-group" style={{ marginBottom: 8 }}>
                                      <label style={{ fontSize: 12 }}>Subheading above Q#{q.number} (optional — e.g. Environmental benefits)</label>
                                      <input
                                        className="form-control"
                                        style={{ padding: '5px 9px', fontSize: 13 }}
                                        placeholder="Leave blank if no subheading before this question"
                                        value={q.sectionHeading || ''}
                                        onChange={(e) => updateQuestionInGroup(pIdx, gIdx, qIdx, { sectionHeading: e.target.value })}
                                      />
                                    </div>

                                    <div className="form-row">
                                      <div className="form-group">
                                        <label>{group.type === 'matching_headings' ? 'Paragraph to Match (e.g. Paragraph A)' : 'Question Prompt'}</label>
                                        <textarea
                                          className="form-control"
                                          rows={2}
                                          value={q.prompt || ''}
                                          onChange={(e) => updateQuestionInGroup(pIdx, gIdx, qIdx, { prompt: e.target.value })}
                                        />
                                      </div>
                                      <div className="form-group">
                                        <label>Correct Answer *</label>
                                        <input
                                          className="form-control"
                                          value={q.answer || ''}
                                          onChange={(e) => updateQuestionInGroup(pIdx, gIdx, qIdx, { answer: e.target.value })}
                                          placeholder={typeMeta.placeholderAnswer}
                                        />
                                      </div>
                                    </div>

                                    {group.type === 'mcq_multi' && (
                                      <div className="form-group">
                                        <label>Number of Choices Required</label>
                                        <select
                                          className="form-control"
                                          style={{ maxWidth: 220 }}
                                          value={q.maxSelect || 2}
                                          onChange={(e) => {
                                            const nextMax = Number(e.target.value);
                                            const curOpts = q.options || [];
                                            const minOpts = nextMax >= 4 ? nextMax * 2 : nextMax + 3;
                                            let nextOpts = curOpts;
                                            if (curOpts.length < minOpts) {
                                              const extra = [];
                                              for (let k = curOpts.length; k < minOpts; k++) {
                                                extra.push(`${String.fromCharCode(65 + k)}. `);
                                              }
                                              nextOpts = [...curOpts, ...extra];
                                            }
                                            updateQuestionInGroup(pIdx, gIdx, qIdx, {
                                              maxSelect: nextMax,
                                              options: nextOpts
                                            });
                                          }}
                                        >
                                          <option value={2}>Choose TWO (2 answers)</option>
                                          <option value={3}>Choose THREE (3 answers)</option>
                                          <option value={4}>Choose FOUR (4 answers)</option>
                                          <option value={5}>Choose FIVE (5 answers)</option>
                                        </select>
                                      </div>
                                    )}

                                    {(group.type === 'mcq' || group.type === 'mcq_multi') && (
                                      <div className="form-group">
                                        <label>Options (one per line, e.g. A. ...)</label>
                                        <textarea
                                          className="form-control"
                                          rows={4}
                                          value={(q.options || []).join('\n')}
                                          onChange={(e) => updateQuestionInGroup(pIdx, gIdx, qIdx, { options: e.target.value.split('\n') })}
                                        />
                                      </div>
                                    )}

                                    <div className="form-group" style={{ marginBottom: 0 }}>
                                      <label>Answer Explanation (optional)</label>
                                      <input className="form-control" value={q.explanation || ''} onChange={(e) => updateQuestionInGroup(pIdx, gIdx, qIdx, { explanation: e.target.value })} />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {form.skill === 'writing' && (
                <div>
                  <h3 style={{ margin: '0 0 12px 0', color: 'var(--navy)' }}>Writing Task Prompts</h3>
                  {writingScopeSelector}
                  {(form.tasks || []).map((task, idx) => (
                    <div key={task.id || idx} className="card card-pad" style={{ marginBottom: 14, background: '#f8fafc' }}>
                      <h4 style={{ margin: '0 0 10px 0', color: 'var(--navy)' }}>{task.title}</h4>
                      <div className="form-row">
                        <div className="form-group">
                          <label>Suggested Time (mins)</label>
                          <input
                            type="number"
                            className="form-control"
                            value={task.suggestedMinutes}
                            onChange={(e) => {
                              const tasks = [...form.tasks];
                              tasks[idx] = { ...tasks[idx], suggestedMinutes: Number(e.target.value) };
                              setForm({ ...form, tasks });
                            }}
                          />
                        </div>
                        <div className="form-group">
                          <label>Minimum Words</label>
                          <input
                            type="number"
                            className="form-control"
                            value={task.minWords}
                            onChange={(e) => {
                              const tasks = [...form.tasks];
                              tasks[idx] = { ...tasks[idx], minWords: Number(e.target.value) };
                              setForm({ ...form, tasks });
                            }}
                          />
                        </div>
                      </div>
                      <div className="form-group">
                        <label>Prompt Instructions (supports Bold, Italic, Lists &amp; Enter for new lines)</label>
                        <RichTextEditor
                          value={task.prompt || ''}
                          minHeight={140}
                          placeholder="Paste or type the Writing Task prompt here..."
                          onChange={(html) => {
                            const tasks = [...form.tasks];
                            tasks[idx] = { ...tasks[idx], prompt: html };
                            setForm({ ...form, tasks });
                          }}
                        />
                      </div>
                      <div className="form-group">
                        <label>Chart / Diagram Image (optional — Paste Google Drive link or Upload Image)</label>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <label className="btn btn-outline btn-sm">
                            <Upload size={14} /> {uploading ? 'Uploading...' : 'Upload Image (PNG/JPG)'}
                            <input type="file" accept="image/*" hidden onChange={(e) => handleUploadTaskImage(idx, e)} />
                          </label>
                          <input
                            type="text"
                            className="form-control"
                            style={{ flex: 1, minWidth: 250, padding: '6px 10px', fontSize: 13 }}
                            placeholder="Or paste Google Drive image link (https://drive.google.com/file/d/.../view)"
                            value={task.imageUrl || ''}
                            onChange={(e) => {
                              setImagePreviewErrs((prev) => ({ ...prev, [`task-${idx}`]: '' }));
                              const tasks = [...form.tasks];
                              tasks[idx] = { ...tasks[idx], imageUrl: e.target.value };
                              setForm({ ...form, tasks });
                            }}
                          />
                          {task.imageUrl && (
                            <button
                              type="button"
                              className="btn btn-danger-outline btn-sm"
                              onClick={() => {
                                setImagePreviewErrs((prev) => ({ ...prev, [`task-${idx}`]: '' }));
                                const tasks = [...form.tasks];
                                tasks[idx] = { ...tasks[idx], imageUrl: '' };
                                setForm({ ...form, tasks });
                              }}
                            >
                              Remove
                            </button>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                          On Google Drive: <strong>Share → Anyone with the link (Viewer)</strong> → Copy link &amp; paste here (0 MB server storage).
                        </div>
                        {task.imageUrl && isGoogleDriveUrl(task.imageUrl) && !imagePreviewErrs[`task-${idx}`] && (
                          <div className="badge badge-practice" style={{ marginTop: 6, padding: '5px 10px', borderRadius: 6 }}>
                            ✓ Google Drive image connected (0 MB server storage)
                          </div>
                        )}
                        {task.imageUrl && (
                          <img
                            key={resolveImageUrl(task.imageUrl)}
                            src={resolveImageUrl(task.imageUrl)}
                            alt="Task preview"
                            style={{ maxHeight: 220, marginTop: 10, borderRadius: 6, border: '1px solid #cbd5e1', display: 'block' }}
                            onLoad={() => setImagePreviewErrs((prev) => ({ ...prev, [`task-${idx}`]: '' }))}
                            onError={() =>
                              setImagePreviewErrs((prev) => ({
                                ...prev,
                                [`task-${idx}`]: isGoogleDriveUrl(task.imageUrl)
                                  ? 'Unable to load Google Drive image. Make sure sharing is set to "Anyone with the link (Viewer)".'
                                  : 'Unable to load this image URL. Please check the link or re-upload.'
                              }))
                            }
                          />
                        )}
                        {imagePreviewErrs[`task-${idx}`] && (
                          <div className="badge badge-exam" style={{ marginTop: 6, padding: '6px 10px', borderRadius: 6 }}>
                            {imagePreviewErrs[`task-${idx}`]}
                          </div>
                        )}
                      </div>
                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Model Answer (optional)</label>
                        <textarea
                          className="form-control"
                          rows={3}
                          value={task.sampleAnswer || ''}
                          onChange={(e) => {
                            const tasks = [...form.tasks];
                            tasks[idx] = { ...tasks[idx], sampleAnswer: e.target.value };
                            setForm({ ...form, tasks });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {form.skill === 'speaking' && (
                <div>
                  <h3 style={{ margin: '0 0 12px 0', color: 'var(--navy)' }}>Speaking Parts 1, 2 & 3</h3>
                  {(form.speakingParts || []).map((sp, idx) => (
                    <div key={sp.id || idx} className="card card-pad" style={{ marginBottom: 14, background: '#f8fafc' }}>
                      <h4 style={{ margin: '0 0 10px 0', color: 'var(--navy)' }}>{sp.title}</h4>
                      <div className="form-row">
                        <div className="form-group">
                          <label>Prep Timer (seconds)</label>
                          <input
                            type="number"
                            className="form-control"
                            value={sp.prepSeconds || 0}
                            onChange={(e) => {
                              const speakingParts = [...form.speakingParts];
                              speakingParts[idx] = { ...speakingParts[idx], prepSeconds: Number(e.target.value) };
                              setForm({ ...form, speakingParts });
                            }}
                          />
                        </div>
                        <div className="form-group">
                          <label>Max Speaking Duration (seconds)</label>
                          <input
                            type="number"
                            className="form-control"
                            value={sp.speakSeconds || 120}
                            onChange={(e) => {
                              const speakingParts = [...form.speakingParts];
                              speakingParts[idx] = { ...speakingParts[idx], speakSeconds: Number(e.target.value) };
                              setForm({ ...form, speakingParts });
                            }}
                          />
                        </div>
                      </div>

                      {sp.partNumber === 2 ? (
                        <>
                          <div className="form-group">
                            <label>Cue Card Topic</label>
                            <input
                              className="form-control"
                              value={sp.cueCardTopic || ''}
                              onChange={(e) => {
                                const speakingParts = [...form.speakingParts];
                                speakingParts[idx] = { ...speakingParts[idx], cueCardTopic: e.target.value };
                                setForm({ ...form, speakingParts });
                              }}
                            />
                          </div>
                          <div className="form-group">
                            <label>Cue Card Bullet Points (one per line)</label>
                            <textarea
                              className="form-control"
                              rows={4}
                              value={(sp.cueCardBullets || []).join('\n')}
                              onChange={(e) => {
                                const speakingParts = [...form.speakingParts];
                                speakingParts[idx] = { ...speakingParts[idx], cueCardBullets: e.target.value.split('\n') };
                                setForm({ ...form, speakingParts });
                              }}
                            />
                          </div>
                        </>
                      ) : (
                        <div className="form-group">
                          <label>Questions List (one per line)</label>
                          <textarea
                            className="form-control"
                            rows={4}
                            value={(sp.questions || []).join('\n')}
                            onChange={(e) => {
                              const speakingParts = [...form.speakingParts];
                              speakingParts[idx] = { ...speakingParts[idx], questions: e.target.value.split('\n') };
                              setForm({ ...form, speakingParts });
                            }}
                          />
                        </div>
                      )}

                      <div className="form-group" style={{ marginBottom: 0 }}>
                        <label>Band 7.5+ Sample Notes (optional)</label>
                        <textarea
                          className="form-control"
                          rows={2}
                          value={sp.sampleNotes || ''}
                          onChange={(e) => {
                            const speakingParts = [...form.speakingParts];
                            speakingParts[idx] = { ...speakingParts[idx], sampleNotes: e.target.value };
                            setForm({ ...form, speakingParts });
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            {error && (
              <span style={{ color: '#b91c1c', fontSize: 13, fontWeight: 600 }}>{error}</span>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || uploading}>
              <Save size={15} /> {saving ? 'Saving...' : isEditing ? 'Update Test' : 'Publish Test'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
