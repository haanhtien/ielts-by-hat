import { getDocumentProxy } from 'unpdf';

const ROMAN_LIST = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

/**
 * Extract line- and paragraph-preserving text from a PDF Buffer using serverless-native unpdf.
 */
export async function extractTextFromPdfBuffer(buffer) {
  const data = new Uint8Array(buffer);
  const pdfDoc = await getDocumentProxy(data);
  const pages = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const items = (content.items || [])
      .filter((it) => typeof it.str === 'string' && it.str.length > 0)
      .map((it) => ({
        str: it.str,
        x: it.transform?.[4] ?? 0,
        y: it.transform?.[5] ?? 0,
        width: it.width ?? 0,
        height: Math.abs(it.height || it.transform?.[3] || 11)
      }));

    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of items) {
      let line = lines.find((l) => Math.abs(l.y - item.y) <= Math.max(3.5, item.height * 0.35));
      if (!line) {
        line = { y: item.y, height: item.height, items: [] };
        lines.push(line);
      }
      line.items.push(item);
    }

    lines.sort((a, b) => b.y - a.y);

    const pageLines = [];
    let prevY = null;
    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let prevEnd = null;
      for (const it of line.items) {
        if (prevEnd !== null) {
          const gap = it.x - prevEnd;
          if (gap > Math.max(2, it.height * 0.22) && !text.endsWith(' ') && !it.str.startsWith(' ')) {
            text += ' ';
          }
        }
        text += it.str;
        prevEnd = it.x + it.width;
      }

      const cleaned = text.replace(/\s+/g, ' ').trim();
      if (!cleaned) continue;

      if (prevY !== null && prevY - line.y > Math.max(18, line.height * 1.65)) {
        pageLines.push('');
      }
      pageLines.push(cleaned);
      prevY = line.y;
    }

    pages.push(pageLines.join('\n'));
  }

  return {
    numPages: pdfDoc.numPages,
    pages,
    text: pages.join('\n\n')
  };
}

function cleanAnswerValue(raw) {
  let s = String(raw || '').trim();
  // Remove common Cambridge answer-key parenthetical notes
  s = s.replace(/\((?:in\s+either\s+order|in\s+any\s+order|both\s+required[^)]*)\)/gi, '').trim();
  s = s.replace(/^[:.\-–—)\]]+\s*/, '').replace(/\s*[;]+$/, '').trim();
  if (/\s*\/\s*/.test(s) && !/^https?:\/\//i.test(s)) {
    s = s
      .split(/\s*\/\s*/)
      .map((part) => part.trim())
      .filter(Boolean)
      .join('|');
  }
  const upper = s.toUpperCase();
  if (upper === 'T') return 'TRUE';
  if (upper === 'F') return 'FALSE';
  if (upper === 'NG') return 'NOT GIVEN';
  return s;
}

/**
 * Extract numbered answer map { [num]: { answer, explanation }, ['19-20']: { answer, explanation } }
 */
export function extractAnswerMap(answerText) {
  const map = {};
  if (!answerText || !answerText.trim()) return map;

  const lines = answerText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    // 1. Paired/grouped answers e.g. "19 & 20 B, D (IN EITHER ORDER)" or "19-20. B, E" or "21-23: A, C, E"
    const pairMatch = line.match(
      /^(?:Questions?\s+|Q\.?\s*)?(\d{1,2})\s*(?:&|and|[-–—,])\s*(\d{1,2})\s*[.):\-–]?\s+(.+)$/i
    );
    if (pairMatch) {
      const n1 = parseInt(pairMatch[1], 10);
      const n2 = parseInt(pairMatch[2], 10);
      const cleaned = cleanAnswerValue(pairMatch[3]);
      if (n1 >= 1 && n2 >= n1 && n2 <= 40 && cleaned) {
        const letters = cleaned
          .split(/[\s,|&]+|\band\b/i)
          .map((x) => x.trim().toUpperCase())
          .filter((x) => /^[A-Z]$/.test(x));
        const normalizedGroup = letters.length >= 2 ? [...new Set(letters)].join(', ') : cleaned;
        map[`${n1}-${n2}`] = { answer: normalizedGroup, explanation: '' };
        if (letters.length >= 2 && n2 - n1 + 1 === letters.length) {
          for (let n = n1; n <= n2; n++) {
            map[n] = { answer: normalizedGroup, explanation: '' };
          }
        } else if (letters.length >= 2) {
          map[n1] = { answer: normalizedGroup, explanation: '' };
          map[n2] = { answer: normalizedGroup, explanation: '' };
        }
        continue;
      }
    }

    // 2. Multi-column numbered answers e.g. "1. TRUE   2. FALSE   3. NOT GIVEN"
    const multiRegex =
      /(?:^|\s)(?:Q\.?\s*)?(\d{1,2})\s*[.):\-–]\s*([^\n]+?)(?=(?:\s+(?:Q\.?\s*)?\d{1,2}\s*[.):\-–]\s)|$)/gi;
    let matchedAny = false;
    let m;
    while ((m = multiRegex.exec(line)) !== null) {
      const num = parseInt(m[1], 10);
      if (num >= 1 && num <= 40) {
        let body = m[2].trim();
        let explanation = '';
        const expMatch = body.match(/^(.*?)(?:\s*(?:—|Giải thích:|Explanation:)\s*)(.+)$/i);
        if (expMatch) {
          body = expMatch[1].trim();
          explanation = expMatch[2].trim();
        }
        const cleaned = cleanAnswerValue(body);
        if (cleaned) {
          map[num] = { answer: cleaned, explanation };
          matchedAny = true;
        }
      }
    }

    // 3. Cambridge-style space-separated line: "14 YES" or "1 iv" or "10 timber"
    if (!matchedAny) {
      const simple = line.match(/^(?:Q\.?\s*)?(\d{1,2})\s+(.+)$/i);
      if (simple) {
        const num = parseInt(simple[1], 10);
        if (num >= 1 && num <= 40) {
          const cleaned = cleanAnswerValue(simple[2]);
          if (cleaned && cleaned.length <= 80) {
            map[num] = { answer: cleaned, explanation: '' };
          }
        }
      }
    }
  }

  return map;
}

function splitEmbeddedSections(text) {
  let questionText = text;
  let embeddedAnswerText = '';
  let transcriptText = '';

  const ansRegex =
    /\n\s*(?:ANSWER\s+KEY|ANSWERS|ĐÁP\s+ÁN|DAP\s+AN|MODEL\s+ANSWERS?|SAMPLE\s+ANSWERS?)\s*[:\-–]?\s*\n/i;
  const ansMatch = questionText.match(ansRegex);
  if (ansMatch && ansMatch.index !== undefined) {
    embeddedAnswerText = questionText.slice(ansMatch.index + ansMatch[0].length).trim();
    questionText = questionText.slice(0, ansMatch.index).trim();
  }

  const trRegex =
    /\n\s*(?:TRANSCRIPT|AUDIOSCRIPT|AUDIO\s+SCRIPT|RECORDING\s+SCRIPT|TAPESCRIPT)\s*[:\-–]?\s*\n/i;
  const trMatch = questionText.match(trRegex);
  if (trMatch && trMatch.index !== undefined) {
    transcriptText = questionText.slice(trMatch.index + trMatch[0].length).trim();
    questionText = questionText.slice(0, trMatch.index).trim();
  } else if (embeddedAnswerText) {
    const trInAns = embeddedAnswerText.match(trRegex);
    if (trInAns && trInAns.index !== undefined) {
      transcriptText = embeddedAnswerText.slice(trInAns.index + trInAns[0].length).trim();
      embeddedAnswerText = embeddedAnswerText.slice(0, trInAns.index).trim();
    }
  }

  return { questionText, embeddedAnswerText, transcriptText };
}

function extractLetterRange(text, fallbackEnd = 'G') {
  const m = text.match(/\b([A-H])\s*(?:[-–—]|to)\s*([A-L])\b/);
  const startCode = m ? m[1].charCodeAt(0) : 'A'.charCodeAt(0);
  const endCode = m ? m[2].charCodeAt(0) : fallbackEnd.charCodeAt(0);
  const letters = [];
  for (let c = startCode; c <= Math.min(endCode, 'L'.charCodeAt(0)); c++) {
    letters.push(String.fromCharCode(c));
  }
  return letters.length >= 2 ? letters : ['A', 'B', 'C', 'D', 'E', 'F'];
}

function parseRangeFromHeader(line) {
  const m = line.match(/Questions?\s+(\d{1,2})(?:\s*(?:[-–—]|to|and|&|,)\s*(\d{1,2}))?/i);
  if (!m) return null;
  const start = parseInt(m[1], 10);
  const end = m[2] ? parseInt(m[2], 10) : start;
  return { start, end };
}

function detectGroupType(blockText, answerMap, range) {
  const lower = blockText.toLowerCase();

  // Check mapped answers inside range as strong corroborating evidence
  const rangeAnswers = [];
  if (range) {
    for (let n = range.start; n <= range.end; n++) {
      if (answerMap[n]?.answer) rangeAnswers.push(answerMap[n].answer.trim());
    }
  }

  if (
    /list\s+of\s+headings|correct\s+heading\s+for\s+each\s+(?:paragraph|section)/i.test(blockText) ||
    (rangeAnswers.length > 0 && rangeAnswers.every((a) => ROMAN_LIST.includes(a.toLowerCase())))
  ) {
    return 'matching_headings';
  }

  if (/which\s+(?:paragraph|section)\s+contains\s+the\s+following\s+information/i.test(blockText)) {
    return 'matching_information';
  }

  if (/complete\s+each\s+sentence\s+with\s+the\s+correct\s+ending|list\s+of\s+(?:sentence\s+)?endings/i.test(blockText)) {
    return 'matching_sentence_endings';
  }

  if (
    /choose\s+(?:TWO|THREE|FOUR|FIVE|2|3|4|5)\s+letters|which\s+(?:TWO|THREE|FOUR|FIVE|2|3|4|5)\b/i.test(blockText)
  ) {
    return 'mcq_multi';
  }

  if (
    /TRUE\s*[,/\s]+FALSE\s*[,/\s]+NOT\s+GIVEN/i.test(blockText) ||
    (rangeAnswers.length > 0 && rangeAnswers.every((a) => /^(TRUE|FALSE|NOT GIVEN)$/i.test(a)))
  ) {
    return 'tfng';
  }

  if (
    /YES\s*[,/\s]+NO\s*[,/\s]+NOT\s+GIVEN/i.test(blockText) ||
    (rangeAnswers.length > 0 && rangeAnswers.every((a) => /^(YES|NO|NOT GIVEN)$/i.test(a)))
  ) {
    return 'ynng';
  }

  if (/label\s+the\s+(?:diagram|flowchart|flow-chart|map|plan)/i.test(blockText)) {
    return 'diagram_label';
  }

  if (
    /complete\s+the\s+(?:summary|notes|table|flow-?chart)|using\s+the\s+list\s+of\s+words/i.test(blockText)
  ) {
    return 'summary_completion';
  }

  if (
    /match\s+each\s+(?:statement|description|finding|feature|event|theory|opinion|item)\s+with|list\s+of\s+(?:researchers|people|scientists|theories|dates|places|organisations|organizations|features|categories|names)|classify\s+the\s+following/i.test(
      blockText
    )
  ) {
    return 'matching_features';
  }

  if (
    /choose\s+the\s+correct\s+letter/i.test(blockText) ||
    (/^\s*A\s*[.)]\s+/m.test(blockText) && /^\s*B\s*[.)]\s+/m.test(blockText) && !lower.includes('list of'))
  ) {
    return 'mcq';
  }

  return 'fill_blank';
}

/**
 * Extract shared options box (Roman numerals i-xii, or Lettered A-J vertical / horizontal word box).
 */
function extractSharedOptions(lines, groupType, range) {
  const shared = [];
  const consumedIndices = new Set();

  if (groupType === 'matching_headings') {
    // Check if the block has uppercase Roman II/III/IV so we know uppercase "I ..." is heading i
    const hasUpperRomans = lines.some((l) => /^(?:II|III|IV|V|VI|VII|VIII|IX|X)(?:\s*[.):\-–]\s*|\s+)/.test(l));
    const listHeadingIdx = lines.findIndex((l) => /^List\s+of\s+Headings\b/i.test(l));

    const isQuestionItemLine = (line) => {
      if (/^(?:Questions?\s+|Q\.?\s*)?\d{1,2}(?:\s*[.):\-–]\s*|\s+)(?:Paragraph|Section|Part)\b/i.test(line)) {
        return true;
      }
      const m = line.match(/^(?:Questions?\s+|Q\.?\s*)?(\d{1,2})(?:\s*[.):\-–]\s*|\s+)(.+)$/i);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num >= 1 && num <= 40 && (!range || (num >= range.start && num <= range.end))) {
          return true;
        }
      }
      if (/^(?:Paragraph|Section)\s+[A-H]\b/i.test(line)) return true;
      return false;
    };

    const romanFullRe = /^(xii|xi|ix|viii|vii|vi|iv|iii|ii|x|v|i)(?:\s*[.):\-–]\s*|\s+)(.+)$/i;
    const romanSoloRe = /^(xii|xi|ix|viii|vii|vi|iv|iii|ii|x|v|i)[.):]?$/i;

    let inHeadingList = false;

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      if (/^List\s+of\s+Headings\b/i.test(line)) {
        inHeadingList = true;
        consumedIndices.add(idx);
        continue;
      }

      // Stop heading list if we hit numbered paragraph matching questions (e.g. "14 Paragraph A")
      if (isQuestionItemLine(line)) {
        inHeadingList = false;
        continue;
      }

      // Case 1: Roman numeral + heading text on the same line (e.g. "iv  Early attempts..." or "v. Modern...")
      const m = line.match(romanFullRe);
      if (m) {
        const rawCode = m[1];
        const code = rawCode.toLowerCase();
        const headingText = m[2].trim();
        // Skip prose starting with English pronoun "I " unless inside List of Headings or has punctuation or uppercase Romans present
        if (rawCode === 'I' && !inHeadingList && !hasUpperRomans && !/^I[.):\-–]/.test(line)) {
          continue;
        }
        // Never treat "Paragraph A" / "Section B" as a heading
        if (/^(?:Paragraph|Section)\s+[A-H]\b/i.test(headingText)) {
          continue;
        }
        inHeadingList = true;
        shared.push(`${code}. ${headingText}`);
        consumedIndices.add(idx);
        continue;
      }

      // Case 2: Standalone Roman numeral on one line, heading text on the next line
      const solo = line.match(romanSoloRe);
      if (solo && idx + 1 < lines.length && !isQuestionItemLine(lines[idx + 1])) {
        const rawCode = solo[1];
        const code = rawCode.toLowerCase();
        if (rawCode === 'I' && !inHeadingList && !hasUpperRomans && !/^I[.):]/.test(line)) {
          continue;
        }
        const nextLine = lines[idx + 1].trim();
        if (nextLine && !romanSoloRe.test(nextLine)) {
          inHeadingList = true;
          shared.push(`${code}. ${nextLine}`);
          consumedIndices.add(idx);
          consumedIndices.add(idx + 1);
          idx += 1;
          continue;
        }
      }

      // Case 3: Multi-line wrapped continuation of the previous heading inside List of Headings
      if (
        inHeadingList &&
        shared.length > 0 &&
        idx > listHeadingIdx &&
        !/^(?:Write|Choose|NB|Reading\s+Passage|Questions?\s+\d)/i.test(line)
      ) {
        shared[shared.length - 1] = `${shared[shared.length - 1]} ${line}`;
        consumedIndices.add(idx);
      }
    }

    return { shared, consumedIndices };
  }

  if (
    groupType === 'matching_features' ||
    groupType === 'matching_sentence_endings' ||
    groupType === 'summary_completion' ||
    groupType === 'diagram_label'
  ) {
    lines.forEach((line, idx) => {
      const multiColMatches = [
        ...line.matchAll(
          /(?:^|\s)([A-L])(?:\s*[.):]\s*|\s+)([a-zA-Z0-9][^A-L\n]*?)(?=(?:\s+[A-L](?:\s*[.):]\s*|\s+)[a-zA-Z])|$)/g
        )
      ];
      if (multiColMatches.length >= 2 && groupType === 'summary_completion') {
        multiColMatches.forEach((m) => {
          const label = m[2].trim();
          if (label) shared.push(`${m[1]}. ${label}`);
        });
        consumedIndices.add(idx);
        return;
      }

      const single = line.match(/^([A-L])(?:\s*[.):\-–]\s*|\s{1,})(.+)$/);
      if (single) {
        const text = single[2].trim();
        if (/^(?:A\s+(?:word|number|letter|list|passage|summary))/i.test(line)) return;
        if (/^[A-L]\s*[.):\-–]/.test(line) || text.length < 130) {
          shared.push(`${single[1]}. ${text}`);
          consumedIndices.add(idx);
        }
      }
    });
    if (shared.length < 2) {
      return { shared: [], consumedIndices: new Set() };
    }
    return { shared, consumedIndices };
  }

  return { shared: [], consumedIndices: new Set() };
}

/**
 * Parse a single IELTS Question Group (e.g. Questions 1-5) into a structured group object.
 */
function parseQuestionGroup(blockText, answerMap, skill, groupIdx) {
  const rawLines = blockText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const headerLine = rawLines[0] || `Questions Group ${groupIdx + 1}`;
  const range = parseRangeFromHeader(headerLine);
  const groupType = detectGroupType(blockText, answerMap, range);

  const groupId = `${skill[0]}g-${groupIdx + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const title = range
    ? range.start === range.end
      ? `Question ${range.start}`
      : `Questions ${range.start}–${range.end}`
    : `Group ${groupIdx + 1}`;

  // Collect instructions (lines right after header before options/questions start)
  const isNumLine = (line) => {
    const m = line.match(/^(?:Questions?\s+|Q\.?\s*)?(\d{1,2})(?:\s*[.):\-–]\s*|\s+)(.+)$/i);
    if (!m) return null;
    const num = parseInt(m[1], 10);
    if (num < 1 || num > 40) return null;
    if (range && (num < range.start || num > range.end)) return null;
    return { num, rest: m[2].trim() };
  };

  // ==================== SPECIAL CASE 1: SUMMARY / NOTE / TABLE COMPLETION ====================
  if (groupType === 'summary_completion') {
    const { shared: wordBox, consumedIndices } = extractSharedOptions(rawLines.slice(1), 'summary_completion');
    const instrLines = [];
    const summaryLines = [];
    let inSummary = false;

    for (let i = 1; i < rawLines.length; i++) {
      if (consumedIndices.has(i - 1)) continue;
      const line = rawLines[i];
      if (/^List\s+of\s+Words/i.test(line)) continue;
      if (
        !inSummary &&
        (/^(?:Complete|Choose|Write|NB|Use\s+the\s+list|NO\s+MORE\s+THAN|ONE\s+WORD)/i.test(line) ||
          /from\s+the\s+(?:passage|box)/i.test(line))
      ) {
        instrLines.push(line);
        continue;
      }
      inSummary = true;
      summaryLines.push(line);
    }

    let summaryText = summaryLines.join('\n').trim();
    const foundNums = [];

    // Replace inline numbered blanks: "10 ......", "10 _____", "[10]", "(10)", "10 …"
    summaryText = summaryText
      .replace(
        /(?:\[(\d{1,2})\]|\((\d{1,2})\)|\b(\d{1,2})\s*(?:_{2,}|\.{3,}|…+))(?:_{2,}|\.{3,}|…+)*/g,
        (full, g1, g2, g3) => {
          const num = parseInt(g1 || g2 || g3, 10);
          if (num >= 1 && num <= 40 && (!range || (num >= range.start && num <= range.end))) {
            if (!foundNums.includes(num)) foundNums.push(num);
            return `[${num}]`;
          }
          return full;
        }
      )
      .replace(/(\[\d{1,2}\])([a-zA-Z0-9])/g, '$1 $2');

    // Also handle standalone numbered note lines if no inline dots were found
    const questions = [];
    if (foundNums.length > 0) {
      foundNums.sort((a, b) => a - b);
      for (const num of foundNums) {
        // Extract surrounding sentence snippet for prompt clarity
        const idx = summaryText.indexOf(`[${num}]`);
        const snippet =
          idx !== -1
            ? summaryText.slice(Math.max(0, idx - 45), Math.min(summaryText.length, idx + 55)).replace(/\n/g, ' ').trim()
            : `Blank [${num}]`;
        const ansObj = answerMap[num];
        questions.push({
          id: `${skill[0]}q-${num}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          number: num,
          type: 'summary_completion',
          prompt: `...${snippet}...`,
          options: wordBox,
          answer: ansObj?.answer || '',
          explanation: ansObj?.explanation || ''
        });
      }
    } else if (range) {
      // Fallback: synthesize blanks from range
      for (let num = range.start; num <= range.end; num++) {
        const ansObj = answerMap[num];
        questions.push({
          id: `${skill[0]}q-${num}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          number: num,
          type: 'summary_completion',
          prompt: `Điền từ vào vị trí số [${num}]`,
          options: wordBox,
          answer: ansObj?.answer || '',
          explanation: ansObj?.explanation || ''
        });
      }
    }

    return {
      id: groupId,
      title,
      type: 'summary_completion',
      instructions: instrLines.join(' ') || 'Complete the summary below.',
      sharedOptions: wordBox,
      summaryText,
      imageUrl: '',
      questions
    };
  }

  // ==================== SPECIAL CASE 2: MCQ MULTI (CHOOSE TWO / THREE / FOUR / FIVE LETTERS) ====================
  if (groupType === 'mcq_multi') {
    const maxSelect = /FIVE|\b5\b/i.test(blockText)
      ? 5
      : /FOUR|\b4\b/i.test(blockText)
        ? 4
        : /THREE|\b3\b/i.test(blockText)
          ? 3
          : 2;
    const instrLines = [];
    const promptLines = [];
    const options = [];

    for (let i = 1; i < rawLines.length; i++) {
      const line = rawLines[i];
      const optM = line.match(/^([A-L])(?:\s*[.):\-–]\s*|\s+)(.+)$/);
      if (optM && !/^A\s+(?:letter|answer|box)/i.test(line)) {
        options.push(`${optM[1]}. ${optM[2].trim()}`);
      } else if (/^(?:Choose\s+(?:TWO|THREE|FOUR|FIVE)|Write\s+the\s+correct)/i.test(line)) {
        instrLines.push(line);
      } else {
        promptLines.push(line);
      }
    }

    const pairKey = range ? `${range.start}-${range.end}` : '';
    let ansVal = '';
    if (pairKey && answerMap[pairKey]?.answer) {
      ansVal = answerMap[pairKey].answer;
    } else if (range) {
      const collected = [];
      for (let n = range.start; n <= range.end; n++) {
        if (answerMap[n]?.answer) {
          answerMap[n].answer
            .split(/[\s,|&]+|\band\b/i)
            .map((x) => x.trim().toUpperCase())
            .filter(Boolean)
            .forEach((tok) => {
              if (!collected.includes(tok)) collected.push(tok);
            });
        }
      }
      ansVal = collected.join(', ');
    }

    return {
      id: groupId,
      title,
      type: 'mcq_multi',
      instructions: instrLines.join(' ') || `Choose ${maxSelect === 3 ? 'THREE' : 'TWO'} letters.`,
      sharedOptions: [],
      summaryText: '',
      imageUrl: '',
      questions: [
        {
          id: `${skill[0]}q-${pairKey || groupIdx}-${Date.now()}`,
          number: pairKey || (range ? range.start : groupIdx + 1),
          type: 'mcq_multi',
          maxSelect,
          prompt: promptLines.join(' ') || `Choose ${maxSelect} correct options.`,
          options: options.length > 0 ? options : ['A. ', 'B. ', 'C. ', 'D. ', 'E. '],
          answer: ansVal,
          explanation: ''
        }
      ]
    };
  }

  // ==================== GENERAL CASE: MATCHING, TFNG, YNNG, MCQ, FILL_BLANK, DIAGRAM ====================
  const { shared, consumedIndices } = extractSharedOptions(rawLines.slice(1), groupType, range);
  const sharedOptions =
    groupType === 'matching_information'
      ? extractLetterRange(blockText, 'G')
      : groupType === 'matching_headings' && shared.length === 0
        ? ROMAN_LIST.slice(0, 8)
        : shared;

  const instrLines = [];
  const questions = [];
  let currentQ = null;

  const flushQ = () => {
    if (!currentQ) return;
    const ansObj = answerMap[currentQ.number];
    let opts = currentQ.options;
    if (groupType === 'tfng') opts = ['TRUE', 'FALSE', 'NOT GIVEN'];
    else if (groupType === 'ynng') opts = ['YES', 'NO', 'NOT GIVEN'];
    else if (
      groupType === 'matching_headings' ||
      groupType === 'matching_information' ||
      groupType === 'matching_features' ||
      groupType === 'matching_sentence_endings'
    ) {
      opts = sharedOptions;
    }

    questions.push({
      id: `${skill[0]}q-${currentQ.number}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      number: currentQ.number,
      type: groupType,
      prompt: currentQ.prompt.trim(),
      options: opts,
      answer: ansObj?.answer || '',
      explanation: ansObj?.explanation || ''
    });
    currentQ = null;
  };

  for (let i = 1; i < rawLines.length; i++) {
    if (consumedIndices.has(i - 1)) continue;
    const line = rawLines[i];

    // Skip reference box heading labels or leftover Roman numeral lines in matching_headings
    if (/^List\s+of\s+/i.test(line)) continue;
    if (
      groupType === 'matching_headings' &&
      /^(xii|xi|ix|viii|vii|vi|iv|iii|ii|x|v|i)(?:\s*[.):\-–]\s*|\s+)/i.test(line)
    ) {
      continue;
    }

    // MCQ options attached directly to current question
    if (groupType === 'mcq' && currentQ) {
      const optMatch = line.match(/^([A-F])\s*[.):]\s+(.+)$/);
      if (optMatch) {
        currentQ.options.push(`${optMatch[1]}. ${optMatch[2].trim()}`);
        continue;
      }
    }

    const qNum = isNumLine(line);
    if (qNum) {
      flushQ();
      currentQ = {
        number: qNum.num,
        prompt: qNum.rest,
        options: []
      };
      continue;
    }

    // Inline numbered blank line inside fill_blank or diagram_label
    if (groupType === 'fill_blank' || groupType === 'diagram_label') {
      const inlineMatches = [...line.matchAll(/(?:\[(\d{1,2})\]|\((\d{1,2})\)|\b(\d{1,2})\s*(?:_{2,}|\.{3,}|…+))/g)];
      if (inlineMatches.length > 0) {
        flushQ();
        for (const im of inlineMatches) {
          const num = parseInt(im[1] || im[2] || im[3], 10);
          if (num >= 1 && num <= 40 && (!range || (num >= range.start && num <= range.end))) {
            const ansObj = answerMap[num];
            questions.push({
              id: `${skill[0]}q-${num}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              number: num,
              type: groupType,
              prompt: line.replace(/(\[\d{1,2}\]|\(\d{1,2}\)|_{2,}|\.{3,}|…+)/g, '______'),
              options: [],
              answer: ansObj?.answer || '',
              explanation: ansObj?.explanation || ''
            });
          }
        }
        continue;
      }
    }

    if (currentQ) {
      currentQ.prompt += ' ' + line;
    } else {
      instrLines.push(line);
    }
  }
  flushQ();

  // If range was explicitly stated (e.g. Questions 1-5) and some numbers weren't parsed, fill missing cleanly
  if (range && questions.length === 0) {
    for (let num = range.start; num <= range.end; num++) {
      const ansObj = answerMap[num];
      questions.push({
        id: `${skill[0]}q-${num}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        number: num,
        type: groupType,
        prompt: groupType === 'matching_headings' ? `Paragraph ${String.fromCharCode(65 + (num - range.start))}` : `Question ${num}`,
        options:
          groupType === 'tfng'
            ? ['TRUE', 'FALSE', 'NOT GIVEN']
            : groupType === 'ynng'
              ? ['YES', 'NO', 'NOT GIVEN']
              : sharedOptions,
        answer: ansObj?.answer || '',
        explanation: ansObj?.explanation || ''
      });
    }
  }

  return {
    id: groupId,
    title,
    type: groupType,
    instructions: instrLines.slice(0, 4).join(' ').trim() || `Answer ${title}.`,
    sharedOptions,
    summaryText: '',
    imageUrl: '',
    questions
  };
}

function parseReadingPdf(questionText, answerMap, fallbackTitle) {
  const passageSplitRegex = /(?=(?:^|\n)\s*(?:READING\s+PASSAGE|PASSAGE)\s+\d+\b)/i;
  const rawPassages = questionText.split(passageSplitRegex).map((s) => s.trim()).filter(Boolean);
  const chunks = rawPassages.length > 0 ? rawPassages : [questionText];

  const parts = chunks.map((chunk, idx) => {
    const qHeaderMatch = chunk.match(
      /(?:^|\n)\s*(Questions?\s+\d+(?:\s*(?:[-–—]|to|and|&|,)\s*\d+)?\b|QUESTIONS?\b)/i
    );
    let passageBlock = chunk;
    let questionsBlock = '';

    if (qHeaderMatch && qHeaderMatch.index !== undefined) {
      passageBlock = chunk.slice(0, qHeaderMatch.index).trim();
      questionsBlock = chunk.slice(qHeaderMatch.index).trim();
    } else {
      const firstQ = chunk.slice(180).match(/\n\s*1\s*[.)]\s+/);
      if (firstQ && firstQ.index !== undefined) {
        const splitPos = 180 + firstQ.index;
        passageBlock = chunk.slice(0, splitPos).trim();
        questionsBlock = chunk.slice(splitPos).trim();
      }
    }

    const pParagraphs = passageBlock
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\n/g, ' ').trim())
      .filter(Boolean);

    let partTitle = `Passage ${idx + 1}`;
    if (pParagraphs[0] && /^(?:READING\s+)?PASSAGE\s+\d+/i.test(pParagraphs[0])) {
      const m = pParagraphs[0].match(/^(?:READING\s+)?PASSAGE\s+\d+\s*[:\-–]?\s*/i);
      if (m) {
        partTitle = m[0].replace(/READING\s+/i, '').replace(/[:\-–]\s*$/, '').trim();
        const remainder = pParagraphs[0].slice(m[0].length).trim();
        if (remainder) {
          pParagraphs[0] = remainder;
        } else {
          pParagraphs.shift();
        }
      }
    }
    if (pParagraphs[0] && /^You should spend about \d+ minutes/i.test(pParagraphs[0])) {
      pParagraphs.shift();
    }

    const passageTitle =
      pParagraphs.length > 1 && pParagraphs[0].length < 130 && !/^[A-Z]\.\s/.test(pParagraphs[0])
        ? pParagraphs.shift()
        : `${partTitle} Reading Text`;
    const passageSubtitle =
      pParagraphs.length > 1 && pParagraphs[0].length < 150 && !/^[A-Z]\.\s/.test(pParagraphs[0])
        ? pParagraphs.shift()
        : '';

    // Split questionsBlock into distinct Question Groups!
    const groupChunks = questionsBlock
      ? questionsBlock
          .split(/(?=(?:^|\n)\s*Questions?\s+\d+(?:\s*(?:[-–—]|to|and|&|,)\s*\d+)?\b)/i)
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const questionGroups = groupChunks.map((gChunk, gIdx) =>
      parseQuestionGroup(gChunk, answerMap, 'reading', gIdx)
    );

    const flatQuestions = questionGroups.flatMap((g) => g.questions);
    const numericIds = flatQuestions
      .map((q) => (typeof q.number === 'number' ? q.number : parseInt(String(q.number).split('-')[0], 10)))
      .filter((n) => !Number.isNaN(n));

    const subtitle =
      numericIds.length > 0 ? `Questions ${Math.min(...numericIds)}–${Math.max(...numericIds)}` : 'Questions';

    return {
      id: `rp-${idx + 1}-${Date.now()}`,
      title: partTitle,
      subtitle,
      instructions: questionGroups[0]?.instructions || `Read ${partTitle} and answer the questions below.`,
      passageTitle,
      passageSubtitle,
      passageContent:
        pParagraphs.length > 0
          ? pParagraphs
          : ['(Vui lòng kiểm tra hoặc dán thêm nội dung bài đọc từ văn bản PDF bên dưới)'],
      questionGroups,
      questions: flatQuestions
    };
  });

  // If no questions were detected at all, synthesize from answerMap
  const totalQ = parts.reduce((acc, p) => acc + (p.questions?.length || 0), 0);
  if (totalQ === 0 && Object.keys(answerMap).length > 0) {
    const nums = Object.keys(answerMap)
      .filter((k) => /^\d+$/.test(k))
      .map(Number)
      .sort((a, b) => a - b);
    const synthQs = nums.map((num) => {
      const ans = answerMap[num].answer;
      const isTfng = /^(TRUE|FALSE|NOT GIVEN)$/i.test(ans);
      const isYnng = /^(YES|NO|NOT GIVEN)$/i.test(ans);
      const isRoman = ROMAN_LIST.includes(ans.toLowerCase());
      return {
        id: `rq-${num}-${Date.now()}`,
        number: num,
        type: isTfng ? 'tfng' : isYnng ? 'ynng' : isRoman ? 'matching_headings' : 'fill_blank',
        prompt: `Question ${num} (nhập nội dung câu hỏi từ PDF)`,
        options: isTfng
          ? ['TRUE', 'FALSE', 'NOT GIVEN']
          : isYnng
            ? ['YES', 'NO', 'NOT GIVEN']
            : isRoman
              ? ROMAN_LIST.slice(0, 8)
              : [],
        answer: ans,
        explanation: answerMap[num].explanation || ''
      };
    });
    parts[0].questionGroups = [
      {
        id: `rg-1-${Date.now()}`,
        title: `Questions ${nums[0]}–${nums[nums.length - 1]}`,
        type: synthQs[0]?.type || 'fill_blank',
        instructions: 'Answer the questions below.',
        sharedOptions: [],
        summaryText: '',
        imageUrl: '',
        questions: synthQs
      }
    ];
    parts[0].questions = synthQs;
  }

  return {
    title: fallbackTitle,
    skill: 'reading',
    category: 'both',
    durationMinutes: 60,
    description: 'Reading test automatically extracted from PDF by IELTS by HAT.',
    parts
  };
}

function parseListeningPdf(questionText, answerMap, transcriptText, fallbackTitle) {
  const partSplitRegex = /(?=(?:^|\n)\s*(?:PART|SECTION)\s+\d+\b)/i;
  const rawParts = questionText.split(partSplitRegex).map((s) => s.trim()).filter(Boolean);
  const chunks = rawParts.length > 0 ? rawParts : [questionText];

  const parts = chunks.map((chunk, idx) => {
    const lines = chunk.split(/\r?\n/);
    let partTitle = `Part ${idx + 1}`;
    if (lines[0] && /^(?:PART|SECTION)\s+\d+/i.test(lines[0].trim())) {
      partTitle = lines.shift().trim();
    }
    const body = lines.join('\n').trim();

    const groupChunks = body
      .split(/(?=(?:^|\n)\s*Questions?\s+\d+(?:\s*(?:[-–—]|to|and|&|,)\s*\d+)?\b)/i)
      .map((s) => s.trim())
      .filter(Boolean);

    const questionGroups = (groupChunks.length > 0 ? groupChunks : [body]).map((gChunk, gIdx) =>
      parseQuestionGroup(gChunk, answerMap, 'listening', gIdx)
    );
    const flatQuestions = questionGroups.flatMap((g) => g.questions);
    const numericIds = flatQuestions
      .map((q) => (typeof q.number === 'number' ? q.number : parseInt(String(q.number).split('-')[0], 10)))
      .filter((n) => !Number.isNaN(n));
    const subtitle =
      numericIds.length > 0 ? `Questions ${Math.min(...numericIds)}–${Math.max(...numericIds)}` : `Part ${idx + 1}`;

    return {
      id: `lp-${idx + 1}-${Date.now()}`,
      title: partTitle,
      subtitle,
      instructions: questionGroups[0]?.instructions || 'Listen carefully and answer the questions below.',
      contextText: body.length <= 2200 ? body : body.slice(0, 2200),
      questionGroups,
      questions: flatQuestions
    };
  });

  return {
    title: fallbackTitle,
    skill: 'listening',
    category: 'both',
    durationMinutes: 32,
    description: 'Listening test extracted from PDF (remember to attach an MP3/WAV audio file).',
    audioUrl: '',
    transcript: transcriptText || '',
    parts
  };
}

function parseWritingPdf(questionText, answerText, fallbackTitle) {
  const splitTask = (txt) => {
    const t2Match = txt.match(/(?:^|\n)\s*(?:WRITING\s+)?TASK\s*2\b[:\-–]?/i);
    if (t2Match && t2Match.index !== undefined) {
      const t1 = txt.slice(0, t2Match.index).replace(/^\s*(?:WRITING\s+)?TASK\s*1\b[:\-–]?/i, '').trim();
      const t2 = txt.slice(t2Match.index + t2Match[0].length).trim();
      return [t1, t2];
    }
    const t1Only = txt.replace(/^\s*(?:WRITING\s+)?TASK\s*1\b[:\-–]?/i, '').trim();
    return [t1Only, ''];
  };

  const [p1, p2] = splitTask(questionText);
  const [a1, a2] = answerText ? splitTask(answerText) : ['', ''];

  return {
    title: fallbackTitle,
    skill: 'writing',
    category: 'both',
    durationMinutes: 60,
    description: 'Writing test extracted from PDF by IELTS by HAT.',
    tasks: [
      {
        id: `wt1-${Date.now()}`,
        taskNumber: 1,
        title: 'Writing Task 1',
        suggestedMinutes: 20,
        minWords: 150,
        prompt: p1 || '(Vui lòng kiểm tra nội dung đề Task 1)',
        imageUrl: '',
        sampleAnswer: a1 || ''
      },
      {
        id: `wt2-${Date.now() + 1}`,
        taskNumber: 2,
        title: 'Writing Task 2',
        suggestedMinutes: 40,
        minWords: 250,
        prompt: p2 || '(Không tìm thấy Task 2 trong PDF — bạn có thể nhập thêm tại đây)',
        imageUrl: '',
        sampleAnswer: a2 || ''
      }
    ]
  };
}

function parseSpeakingPdf(questionText, answerText, fallbackTitle) {
  const extractPart = (txt, num) => {
    const re = new RegExp(`(?:^|\\n)\\s*(?:SPEAKING\\s+)?PART\\s*${num}\\b[^\\n]*`, 'i');
    const m = txt.match(re);
    if (!m || m.index === undefined) return '';
    const start = m.index + m[0].length;
    const nextRe = new RegExp(`(?:^|\\n)\\s*(?:SPEAKING\\s+)?PART\\s*${num + 1}\\b`, 'i');
    const rest = txt.slice(start);
    const nextM = rest.match(nextRe);
    return (nextM && nextM.index !== undefined ? rest.slice(0, nextM.index) : rest).trim();
  };

  const p1Raw = extractPart(questionText, 1) || questionText;
  const p2Raw = extractPart(questionText, 2);
  const p3Raw = extractPart(questionText, 3);

  const extractQuestionsList = (raw) =>
    raw
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-•*\d.)]+\s*/, '').trim())
      .filter((l) => l.length > 8 && (l.endsWith('?') || l.length < 180));

  let cueTopic = '';
  let cueBullets = [];
  if (p2Raw) {
    const p2Lines = p2Raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    cueTopic = p2Lines.find((l) => /^Describe\b/i.test(l)) || p2Lines[0] || '';
    const sayIdx = p2Lines.findIndex((l) => /You should say/i.test(l));
    if (sayIdx !== -1) {
      cueBullets = p2Lines
        .slice(sayIdx + 1)
        .map((l) => l.replace(/^[-•*▪●]+\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 6);
    } else {
      cueBullets = p2Lines.slice(1, 5).map((l) => l.replace(/^[-•*▪●]+\s*/, '').trim());
    }
  }

  return {
    title: fallbackTitle,
    skill: 'speaking',
    category: 'both',
    durationMinutes: 14,
    description: 'Speaking test extracted from PDF by IELTS by HAT.',
    speakingParts: [
      {
        id: `sp1-${Date.now()}`,
        partNumber: 1,
        title: 'Part 1: Introduction & Interview',
        prepSeconds: 0,
        speakSeconds: 240,
        instructions: 'Trả lời tự nhiên các câu hỏi phỏng vấn ngắn bên dưới.',
        questions: extractQuestionsList(p1Raw),
        sampleNotes: answerText ? extractPart(answerText, 1) || answerText : ''
      },
      {
        id: `sp2-${Date.now() + 1}`,
        partNumber: 2,
        title: 'Part 2: Individual Long Turn (Cue Card)',
        prepSeconds: 60,
        speakSeconds: 120,
        instructions: '1 phút chuẩn bị và 2 phút nói liên tục theo thẻ gợi ý.',
        cueCardTopic: cueTopic,
        cueCardBullets: cueBullets.length > 0 ? cueBullets : [''],
        questions: [],
        sampleNotes: answerText ? extractPart(answerText, 2) : ''
      },
      {
        id: `sp3-${Date.now() + 2}`,
        partNumber: 3,
        title: 'Part 3: Two-way Discussion',
        prepSeconds: 0,
        speakSeconds: 240,
        instructions: 'Thảo luận mở rộng các câu hỏi chuyên sâu liên quan đến chủ đề.',
        questions: extractQuestionsList(p3Raw),
        sampleNotes: answerText ? extractPart(answerText, 3) : ''
      }
    ]
  };
}

export async function parseIeltsPdfs({ skill = 'reading', questionBuffer, questionFilename, answerBuffer }) {
  const qExtracted = await extractTextFromPdfBuffer(questionBuffer);
  const aExtracted = answerBuffer ? await extractTextFromPdfBuffer(answerBuffer) : { numPages: 0, text: '' };

  const { questionText, embeddedAnswerText, transcriptText } = splitEmbeddedSections(qExtracted.text);
  const combinedAnswerText = [aExtracted.text, embeddedAnswerText].filter(Boolean).join('\n\n').trim();
  const answerMap = extractAnswerMap(combinedAnswerText);

  const cleanFileTitle = String(questionFilename || 'IELTS Test from PDF')
    .replace(/\.pdf$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();

  let parsedTest;
  if (skill === 'listening') {
    parsedTest = parseListeningPdf(questionText, answerMap, transcriptText, cleanFileTitle);
  } else if (skill === 'writing') {
    parsedTest = parseWritingPdf(questionText, combinedAnswerText, cleanFileTitle);
  } else if (skill === 'speaking') {
    parsedTest = parseSpeakingPdf(questionText, combinedAnswerText, cleanFileTitle);
  } else {
    parsedTest = parseReadingPdf(questionText, answerMap, cleanFileTitle);
  }

  const warnings = [];
  if (qExtracted.text.trim().length < 30) {
    warnings.push(
      'The question PDF contains very little selectable text (it may be a scanned image PDF). Consider using Direct PDF mode or uploading screenshots.'
    );
  }

  let questionsFound = 0;
  let answersMatched = 0;
  const detectedTypes = new Set();

  if (skill === 'reading' || skill === 'listening') {
    (parsedTest.parts || []).forEach((p) => {
      const groups = p.questionGroups || [];
      groups.forEach((g) => {
        if (g.type) detectedTypes.add(g.type);
        (g.questions || []).forEach((q) => {
          questionsFound += 1;
          if (q.type) detectedTypes.add(q.type);
          if (q.answer && String(q.answer).trim()) answersMatched += 1;
        });
      });
    });
    if (questionsFound === 0) {
      warnings.push('No numbered questions were detected automatically. Review the extracted text or switch to Direct PDF mode.');
    } else if (answersMatched < questionsFound) {
      warnings.push(`Automatically matched ${answersMatched}/${questionsFound} answers. Please review and fill in any remaining blanks.`);
    }
  }

  return {
    parsedTest,
    summary: {
      questionPages: qExtracted.numPages,
      answerPages: aExtracted.numPages,
      questionsFound,
      answersMatched,
      detectedTypes: [...detectedTypes],
      answerKeysDetected: Object.keys(answerMap).length,
      warnings
    },
    rawQuestionText: qExtracted.text,
    rawAnswerText: combinedAnswerText
  };
}

/**
 * Lightweight Answer Key PDF parser for Direct PDF Test Mode.
 */
export async function parseAnswerKeyPdfBuffer(buffer) {
  const extracted = await extractTextFromPdfBuffer(buffer);
  const answerMap = extractAnswerMap(extracted.text);
  const items = Object.keys(answerMap)
    .filter((k) => /^\d+$/.test(k))
    .map(Number)
    .sort((a, b) => a - b)
    .map((num) => ({
      number: num,
      answer: answerMap[num].answer,
      explanation: answerMap[num].explanation || ''
    }));
  return {
    numPages: extracted.numPages,
    rawText: extracted.text,
    items
  };
}
