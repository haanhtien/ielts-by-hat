export const QUESTION_TYPES = [
  {
    id: 'tfng',
    label: 'True / False / Not Given',
    shortLabel: 'TFNG',
    hasSharedBox: false,
    defaultOptions: ['TRUE', 'FALSE', 'NOT GIVEN'],
    placeholderAnswer: 'TRUE'
  },
  {
    id: 'ynng',
    label: 'Yes / No / Not Given',
    shortLabel: 'YNNG',
    hasSharedBox: false,
    defaultOptions: ['YES', 'NO', 'NOT GIVEN'],
    placeholderAnswer: 'YES'
  },
  {
    id: 'mcq',
    label: 'Multiple Choice (Single Answer A–D)',
    shortLabel: 'MCQ (Single)',
    hasSharedBox: false,
    defaultOptions: ['A. ', 'B. ', 'C. ', 'D. '],
    placeholderAnswer: 'B'
  },
  {
    id: 'mcq_multi',
    label: 'Multiple Choice (Choose TWO / THREE / FOUR)',
    shortLabel: 'MCQ (Multi)',
    hasSharedBox: false,
    defaultOptions: ['A. ', 'B. ', 'C. ', 'D. ', 'E. '],
    placeholderAnswer: 'B, D (or A, C, E, G)'
  },
  {
    id: 'fill_blank',
    label: 'Sentence Completion / Short-Answer',
    shortLabel: 'Fill Blank',
    hasSharedBox: false,
    defaultOptions: [],
    placeholderAnswer: 'wind tunnel|wind-tunnel'
  },
  {
    id: 'summary_completion',
    label: 'Summary / Note / Table Completion',
    shortLabel: 'Summary / Notes',
    hasSharedBox: true,
    sharedBoxLabel: 'Optional Word Box A–J (leave empty if students type words directly from the passage)',
    defaultOptions: [],
    placeholderAnswer: 'timber'
  },
  {
    id: 'matching_headings',
    label: 'Matching Headings (i–x)',
    shortLabel: 'Matching Headings',
    hasSharedBox: true,
    sharedBoxLabel: 'List of Headings (one per line, e.g. i. Early attempts...)',
    defaultOptions: ['i. ', 'ii. ', 'iii. ', 'iv. ', 'v. ', 'vi. '],
    placeholderAnswer: 'iv'
  },
  {
    id: 'matching_information',
    label: 'Matching Paragraph Information (A–H)',
    shortLabel: 'Matching Info',
    hasSharedBox: true,
    sharedBoxLabel: 'Available Paragraph Letters (one per line, e.g. A, B, C, D, E, F)',
    defaultOptions: ['A', 'B', 'C', 'D', 'E', 'F'],
    placeholderAnswer: 'C'
  },
  {
    id: 'matching_features',
    label: 'Matching Features / Researchers / People',
    shortLabel: 'Matching Features',
    hasSharedBox: true,
    sharedBoxLabel: 'List of Features / Researchers (one per line, e.g. A. Dr Elena Rossi)',
    defaultOptions: ['A. ', 'B. ', 'C. ', 'D. '],
    placeholderAnswer: 'A'
  },
  {
    id: 'matching_sentence_endings',
    label: 'Matching Sentence Endings (A–G)',
    shortLabel: 'Sentence Endings',
    hasSharedBox: true,
    sharedBoxLabel: 'List of Sentence Endings (one per line, e.g. A. ...)',
    defaultOptions: ['A. ', 'B. ', 'C. ', 'D. ', 'E. '],
    placeholderAnswer: 'B'
  },
  {
    id: 'diagram_label',
    label: 'Diagram / Map / Flowchart Labelling',
    shortLabel: 'Diagram Labelling',
    hasSharedBox: true,
    sharedBoxLabel: 'Optional Label Options (leave empty if students type answers directly)',
    defaultOptions: [],
    placeholderAnswer: 'turbine'
  }
];

export function getQuestionTypeMeta(typeId) {
  return QUESTION_TYPES.find((t) => t.id === typeId) || QUESTION_TYPES[4];
}

export function getPartGroups(part) {
  if (!part) return [];
  if (Array.isArray(part.questionGroups) && part.questionGroups.length > 0) {
    return part.questionGroups;
  }
  const qs = part.questions || [];
  if (qs.length === 0) return [];
  return [
    {
      id: `${part.id || 'p'}-default-group`,
      title: part.subtitle || 'Questions',
      type: qs[0]?.type || 'fill_blank',
      instructions: part.instructions || '',
      sharedOptions: [],
      summaryText: '',
      imageUrl: '',
      questions: qs
    }
  ];
}

export function getPartQuestions(part) {
  return getPartGroups(part).flatMap((g) => g.questions || []);
}

export function extractOptionCode(opt) {
  const s = String(opt || '').trim();
  const roman = s.match(/^(x{0,1}(?:ix|iv|v?i{1,3}))(?:\s*[.):\-–]\s*|$)/i);
  if (roman && roman[1]) return roman[1].toLowerCase();
  const letter = s.match(/^([A-P])(?:\s*[.):\-–]\s*|$)/i);
  if (letter && letter[1]) return letter[1].toUpperCase();
  return s;
}

export function isQuestionAnswered(val) {
  if (Array.isArray(val)) return val.length > 0;
  return String(val || '').trim() !== '';
}
