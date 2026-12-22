import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import {
  readDb,
  writeDb,
  getUploadsDir,
  isSupabaseEnabled,
  isServerlessEnv,
  createSignedUploadUrl,
  uploadBufferToStorage
} from './db.js';
import { hashPassword, verifyPassword, createAuthToken, verifyAuthToken, sanitizeUser } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const uploadsDir = getUploadsDir();
const useMemoryUpload = isSupabaseEnabled() || isServerlessEnv();

app.use(cors());
app.use(express.json({ limit: '15mb' }));

if (!isServerlessEnv()) {
  app.use('/uploads', express.static(uploadsDir));
}

const storage = useMemoryUpload
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, uploadsDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase() || (file.mimetype?.includes('webm') ? '.webm' : '');
        const safeName = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
        cb(null, safeName);
      }
    });

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }
});

function getAuthUser(req, db) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const payload = verifyAuthToken(token, db.authSecret);
    if (payload?.uid) {
      const user = (db.users || []).find((u) => u.id === payload.uid);
      if (user) return user;
    }
  }
  return null;
}

function isTeacherRequest(req, db) {
  const user = getAuthUser(req, db);
  if (user && user.role === 'teacher') return true;
  const code = req.headers['x-teacher-passcode'];
  return Boolean(code && code === db.teacherPasscode);
}

async function resolveFileBufferFromUrl(url) {
  if (!url) return null;
  if (url.startsWith('/uploads/')) {
    const localPath = path.join(uploadsDir, path.basename(url));
    if (fs.existsSync(localPath)) return fs.readFileSync(localPath);
  }
  if (/^https?:\/\//i.test(url)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Unable to download uploaded PDF (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
  throw new Error('Unsupported PDF URL');
}

function getPartAllQuestions(part) {
  if (Array.isArray(part.questionGroups) && part.questionGroups.length > 0) {
    return part.questionGroups.flatMap((g) => (g.questions || []).map((q) => ({ ...q, _groupType: g.type })));
  }
  return part.questions || [];
}

function stripAnswersFromTest(test, { includeTranscript = false } = {}) {
  const clone = JSON.parse(JSON.stringify(test));
  if (Array.isArray(clone.parts)) {
    clone.parts.forEach((p) => {
      if (Array.isArray(p.questions)) {
        p.questions.forEach((q) => {
          delete q.answer;
          delete q.explanation;
        });
      }
      if (Array.isArray(p.questionGroups)) {
        p.questionGroups.forEach((g) => {
          if (Array.isArray(g.questions)) {
            g.questions.forEach((q) => {
              delete q.answer;
              delete q.explanation;
            });
          }
        });
      }
    });
  }
  if (Array.isArray(clone.tasks)) {
    clone.tasks.forEach((t) => delete t.sampleAnswer);
  }
  if (Array.isArray(clone.speakingParts)) {
    clone.speakingParts.forEach((sp) => delete sp.sampleNotes);
  }
  if (Array.isArray(clone.answerSheet)) {
    clone.answerSheet.forEach((item) => {
      delete item.answer;
      delete item.explanation;
    });
  }
  delete clone.answerPdfUrl;
  if (!includeTranscript) {
    delete clone.transcript;
    delete clone.transcriptUrl;
    delete clone.transcriptFileName;
  }
  return clone;
}

function attachSubmissionResources(sub, db) {
  if (!sub) return sub;
  const test = (db.tests || []).find((t) => t.id === sub.testId);
  const existing = sub.resources || {};
  const resources = {
    displayMode: test?.displayMode || existing.displayMode || 'structured',
    questionPdfUrl: test?.directPdfUrl || test?.sourcePdfUrl || existing.questionPdfUrl || '',
    audioUrl: test?.audioUrl || existing.audioUrl || '',
    transcriptUrl: test?.transcriptUrl || existing.transcriptUrl || '',
    transcriptFileName: test?.transcriptFileName || existing.transcriptFileName || '',
    transcriptText: test?.transcript || existing.transcriptText || '',
    writingPrompts:
      test?.skill === 'writing'
        ? (test.tasks || []).map((t) => ({
            id: t.id,
            taskNumber: t.taskNumber,
            title: t.title,
            prompt: t.prompt || '',
            imageUrl: t.imageUrl || '',
            minWords: t.minWords || (t.taskNumber === 2 ? 250 : 150),
            suggestedMinutes: t.suggestedMinutes || (t.taskNumber === 2 ? 40 : 20),
            sampleAnswer: t.sampleAnswer || ''
          }))
        : existing.writingPrompts || []
  };
  return { ...sub, resources };
}

const TFNG_YNNG_EQUIV = {
  true: 'true',
  t: 'true',
  false: 'false',
  f: 'false',
  'not given': 'not given',
  notgiven: 'not given',
  ng: 'not given',
  'n g': 'not given',
  'n/g': 'not given',
  yes: 'yes',
  y: 'yes',
  no: 'no',
  n: 'no'
};

function normalizeAnswer(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()]/g, '')
    .replace(/\s+/g, ' ');
}

function canonicalizeTfngYnng(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()\-–—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return TFNG_YNNG_EQUIV[cleaned] || null;
}

function stripOrderNotes(raw) {
  return String(raw || '')
    .replace(/\((?:in\s+either\s+order|in\s+any\s+order|any\s+order|either\s+order|both\s+required[^)]*)\)/gi, '')
    .replace(/\b(?:in\s+either\s+order|in\s+any\s+order)\b/gi, '')
    .trim();
}

function isNotGivenShorthand(raw) {
  return /^n[\s./\-–—]*g$/i.test(String(raw || '').trim());
}

function extractLeadingCode(str) {
  const s = String(str || '').trim();
  const roman = s.match(/^(x{0,1}(?:ix|iv|v?i{0,3}))(?:\s*[.):\-–]\s*|$)/i);
  if (roman && roman[1]) return roman[1].toLowerCase();
  const letter = s.match(/^([a-z])(?:\s*[.):\-–]\s*|$)/i);
  if (letter && letter[1]) return letter[1].toLowerCase();
  return normalizeAnswer(s);
}

function parseMultiLetters(val, { allowContiguous = true, allowPipe = false, requireMultiple = false } = {}) {
  if (Array.isArray(val)) {
    const out = [...new Set(val.map((v) => extractLeadingCode(v)).filter((c) => /^[a-z]$/.test(c)))].sort();
    return requireMultiple && out.length < 2 ? [] : out;
  }
  const s = stripOrderNotes(val);
  if (!s || isNotGivenShorthand(s)) return [];

  if (allowContiguous && /^[a-z]{2,5}$/i.test(s)) {
    const out = [...new Set(s.toLowerCase().split(''))].sort();
    return requireMultiple && out.length < 2 ? [] : out;
  }

  const sepRegex = allowPipe ? /[\s,|/&]+|\band\b/i : /[\s,&/]+|\band\b/i;
  const rawParts = s
    .split(sepRegex)
    .map((x) => x.trim())
    .filter(Boolean);
  if (rawParts.length === 0) return [];

  const codes = rawParts.map((x) => extractLeadingCode(x));
  if (!codes.every((c) => /^[a-z]$/.test(c))) return [];

  const uniqueSorted = [...new Set(codes)].sort();
  if (requireMultiple && uniqueSorted.length < 2) return [];
  return uniqueSorted;
}

function expandOptionalParentheses(raw) {
  const s = String(raw || '').trim();
  if (!s.includes('(') || !s.includes(')')) return [s];

  const groups = [];
  const regex = /\(([^()]+)\)/g;
  let match;
  let lastIdx = 0;
  while ((match = regex.exec(s)) !== null && groups.length < 6) {
    groups.push({
      prefix: s.slice(lastIdx, match.index),
      optional: match[1]
    });
    lastIdx = match.index + match[0].length;
  }
  if (groups.length === 0) return [s];
  const suffix = s.slice(lastIdx);

  let variants = [''];
  for (const g of groups) {
    const next = [];
    for (const base of variants) {
      next.push(`${base}${g.prefix}${g.optional}`);
      next.push(`${base}${g.prefix}`);
    }
    variants = next;
  }
  return [...new Set(variants.map((v) => `${v}${suffix}`.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}

function matchesSingleAnswer(rawUser, expectedRaw, qType, codeMatchTypes) {
  const userNorm = normalizeAnswer(rawUser);
  if (!userNorm) return false;

  const rawAlternatives = String(expectedRaw || '')
    .split('|')
    .flatMap((a) => expandOptionalParentheses(a))
    .map((a) => a.trim())
    .filter(Boolean);

  const acceptedNorms = rawAlternatives.map((a) => normalizeAnswer(a)).filter(Boolean);
  if (acceptedNorms.includes(userNorm)) return true;

  // Official IELTS accepts T / F / NG and Y / N / NG abbreviations
  const allowTfngShortcuts =
    qType === 'tfng' ||
    qType === 'ynng' ||
    qType === 'pdf_direct' ||
    acceptedNorms.some((a) => a === 'not given' || a === 'ng' || a === 'n/g');

  if (allowTfngShortcuts) {
    const userCanon = canonicalizeTfngYnng(rawUser);
    if (userCanon) {
      const expectedCanons = rawAlternatives.map((a) => canonicalizeTfngYnng(a)).filter(Boolean);
      if (expectedCanons.includes(userCanon)) return true;
    }
  }

  if (
    qType === 'pdf_direct' ||
    codeMatchTypes.has(qType) ||
    qType === 'summary_completion' ||
    qType === 'diagram_label'
  ) {
    const userCode = extractLeadingCode(rawUser);
    const acceptedCodes = rawAlternatives.map((a) => extractLeadingCode(a)).filter(Boolean);
    if (userCode && acceptedCodes.includes(userCode)) return true;
  }

  return false;
}

function scoreMultiAnswerBox(expected, rawUser, fallbackMax = 2) {
  const given = parseMultiLetters(rawUser, { allowContiguous: true, allowPipe: true });
  const maxPts = Math.max(1, expected.length || Number(fallbackMax) || 2);
  const matched = given.filter((g) => expected.includes(g)).length;
  const excess = Math.max(0, given.length - maxPts);
  const earned = Math.max(0, Math.min(maxPts, matched) - excess);
  const isFullyCorrect = expected.length > 0 && matched === expected.length && given.length === expected.length;
  return { earned, maxPts, isFullyCorrect };
}

function gradeQuestionSequence(items, userAnswers, codeMatchTypes) {
  const details = [];
  let correctCount = 0;
  let totalPoints = 0;

  let i = 0;
  while (i < items.length) {
    const item = items[i];
    const qType = item.type || 'fill_blank';
    const expectedRaw = String(item.answer || '').trim();

    // 1. Check for shared consecutive multi-answer boxes (e.g. Q21="B, E" & Q22="B, E" in either order)
    if (qType !== 'mcq_multi') {
      const sharedSet = parseMultiLetters(expectedRaw, {
        allowContiguous: false,
        allowPipe: true,
        requireMultiple: true
      });
      const k = sharedSet.length;
      if (k >= 2 && i + k <= items.length) {
        const keySig = sharedSet.join(',');
        let allMatch = true;
        for (let j = 1; j < k; j++) {
          if (items[i + j].type === 'mcq_multi') {
            allMatch = false;
            break;
          }
          const nextSet = parseMultiLetters(items[i + j].answer, {
            allowContiguous: false,
            allowPipe: true,
            requireMultiple: true
          });
          if (nextSet.join(',') !== keySig) {
            allMatch = false;
            break;
          }
        }

        if (allMatch) {
          const remaining = new Set(sharedSet);
          const displayExpected = `${sharedSet.map((c) => c.toUpperCase()).join(', ')} (any order)`;
          for (let j = 0; j < k; j++) {
            const cur = items[i + j];
            const rawUser = userAnswers[cur.id] ?? '';
            const given = parseMultiLetters(rawUser, { allowContiguous: true, allowPipe: true });
            totalPoints += 1;

            let isCorrect = false;
            if (given.length === 1 && remaining.has(given[0])) {
              remaining.delete(given[0]);
              isCorrect = true;
            } else if (given.length === k && given.every((g) => sharedSet.includes(g))) {
              const unused = given.find((g) => remaining.has(g));
              if (unused) {
                remaining.delete(unused);
                isCorrect = true;
              }
            }

            if (isCorrect) correctCount += 1;
            details.push({
              questionId: cur.id,
              number: cur.number,
              prompt: cur.prompt,
              type: cur.type,
              userAnswer: Array.isArray(rawUser) ? rawUser.join(', ') : String(rawUser || ''),
              correctAnswer: displayExpected,
              isCorrect,
              explanation: cur.explanation || ''
            });
          }
          i += k;
          continue;
        }
      }
    }

    const rawUser = userAnswers[item.id] ?? '';

    // 2. Explicit mcq_multi OR single combined multi-letter box (e.g. "B, E", "B & E", "B and E", "B E")
    const multiExpected =
      qType === 'mcq_multi'
        ? parseMultiLetters(expectedRaw, { allowContiguous: true, allowPipe: true })
        : !expectedRaw.includes('|')
          ? parseMultiLetters(expectedRaw, { allowContiguous: false, allowPipe: false, requireMultiple: true })
          : [];

    if (qType === 'mcq_multi' || multiExpected.length >= 2) {
      const { earned, maxPts, isFullyCorrect } = scoreMultiAnswerBox(multiExpected, rawUser, item.maxSelect);
      correctCount += earned;
      totalPoints += maxPts;
      details.push({
        questionId: item.id,
        number: item.number,
        prompt: item.prompt,
        type: qType,
        userAnswer: Array.isArray(rawUser) ? rawUser.join(', ') : String(rawUser || ''),
        correctAnswer: multiExpected.map((c) => c.toUpperCase()).join(', ') || expectedRaw,
        isCorrect: isFullyCorrect,
        partialScore: `${earned}/${maxPts}`,
        explanation: item.explanation || ''
      });
      i += 1;
      continue;
    }

    // 3. Standard single-answer question (with T/F/NG, Y/N/NG & code-matching support)
    totalPoints += 1;
    const isCorrect = matchesSingleAnswer(rawUser, expectedRaw, qType, codeMatchTypes);
    if (isCorrect) correctCount += 1;
    details.push({
      questionId: item.id,
      number: item.number,
      prompt: item.prompt,
      type: qType,
      userAnswer: Array.isArray(rawUser) ? rawUser.join(', ') : String(rawUser || ''),
      correctAnswer: expectedRaw,
      isCorrect,
      explanation: item.explanation || ''
    });
    i += 1;
  }

  return { correctCount, totalPoints, details };
}

function convertToIeltsBand(correct, total) {
  if (!total || total <= 0) return 0;
  const pct = (correct / total) * 40;
  if (pct >= 39) return 9.0;
  if (pct >= 37) return 8.5;
  if (pct >= 35) return 8.0;
  if (pct >= 32) return 7.5;
  if (pct >= 30) return 7.0;
  if (pct >= 26) return 6.5;
  if (pct >= 23) return 6.0;
  if (pct >= 18) return 5.5;
  if (pct >= 16) return 5.0;
  if (pct >= 13) return 4.5;
  if (pct >= 10) return 4.0;
  if (pct >= 6) return 3.5;
  if (pct >= 4) return 3.0;
  return pct > 0 ? 2.5 : 0;
}

function gradeObjectiveTest(test, userAnswers = {}) {
  const codeMatchTypes = new Set([
    'mcq',
    'matching',
    'matching_headings',
    'matching_information',
    'matching_features',
    'matching_sentence_endings'
  ]);

  if (test.displayMode === 'pdf_direct' && Array.isArray(test.answerSheet)) {
    const items = test.answerSheet.map((item) => ({
      id: item.id,
      number: item.number,
      prompt: `Question ${item.number} (PDF Test)`,
      type: 'pdf_direct',
      answer: item.answer,
      explanation: item.explanation || ''
    }));
    const { correctCount, totalPoints, details } = gradeQuestionSequence(items, userAnswers, codeMatchTypes);
    return {
      correct: correctCount,
      total: totalPoints,
      band: convertToIeltsBand(correctCount, totalPoints),
      details
    };
  }

  const allItems = [];
  (test.parts || []).forEach((part) => {
    getPartAllQuestions(part).forEach((q) => {
      allItems.push({
        id: q.id,
        number: q.number,
        prompt: q.prompt,
        type: q.type || q._groupType || 'fill_blank',
        maxSelect: q.maxSelect,
        answer: q.answer,
        explanation: q.explanation || ''
      });
    });
  });

  const { correctCount, totalPoints, details } = gradeQuestionSequence(allItems, userAnswers, codeMatchTypes);
  return {
    correct: correctCount,
    total: totalPoints,
    band: convertToIeltsBand(correctCount, totalPoints),
    details
  };
}

// ==================== HEALTH ====================
app.get('/api/health', async (req, res) => {
  const base = {
    ok: true,
    storageMode: isSupabaseEnabled() ? 'supabase' : 'local',
    serverless: isServerlessEnv(),
    timestamp: new Date().toISOString()
  };
  if (req.query.checkDb === '1') {
    try {
      const db = await readDb();
      return res.json({ ...base, dbConnected: true, testsCount: (db.tests || []).length, usersCount: (db.users || []).length });
    } catch (err) {
      return res.status(500).json({ ...base, ok: false, dbConnected: false, error: err.message });
    }
  }
  res.json(base);
});

// ==================== USER AUTHENTICATION ====================
app.post('/api/auth/register', async (req, res, next) => {
  try {
    const db = await readDb();
    const { name, email, password, role = 'student', inviteCode = '' } = req.body || {};

    const cleanName = String(name || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanRole = role === 'teacher' ? 'teacher' : 'student';

    if (cleanName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if ((db.users || []).some((u) => u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    if (cleanRole === 'teacher') {
      if (String(inviteCode || '').trim() !== db.teacherInviteCode) {
        return res.status(403).json({ error: 'Invalid Teacher Invite Code. Please request the code from an administrator.' });
      }
    }

    const studentCount = (db.users || []).filter((u) => u.role === 'student').length;
    const studentCode = cleanRole === 'student' ? `ST${String(studentCount + 1).padStart(3, '0')}` : '';
    const { salt, hash } = hashPassword(password);

    const newUser = {
      id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      name: cleanName,
      email: cleanEmail,
      role: cleanRole,
      studentCode,
      passwordSalt: salt,
      passwordHash: hash,
      createdAt: new Date().toISOString()
    };

    db.users = [...(db.users || []), newUser];
    await writeDb(db);

    const token = createAuthToken(newUser, db.authSecret);
    res.status(201).json({ token, user: sanitizeUser(newUser) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', async (req, res, next) => {
  try {
    const db = await readDb();
    const { email, password } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const user = (db.users || []).find((u) => u.email.toLowerCase() === cleanEmail);

    if (!user || !verifyPassword(password || '', user.passwordSalt, user.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }

    const token = createAuthToken(user, db.authSecret);
    res.json({ token, user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/me', async (req, res, next) => {
  try {
    const db = await readDb();
    const user = getAuthUser(req, db);
    if (!user) return res.status(401).json({ error: 'Unauthorized.' });
    res.json({
      user: sanitizeUser(user),
      teacherInviteCode: user.role === 'teacher' ? db.teacherInviteCode : undefined
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/auth/password', async (req, res, next) => {
  try {
    const db = await readDb();
    const user = getAuthUser(req, db);
    if (!user) return res.status(401).json({ error: 'Please sign in first.' });

    const { currentPassword, newPassword } = req.body || {};
    if (!verifyPassword(currentPassword || '', user.passwordSalt, user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const { salt, hash } = hashPassword(newPassword);
    user.passwordSalt = salt;
    user.passwordHash = hash;
    await writeDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

app.put('/api/auth/teacher-invite-code', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const { inviteCode } = req.body || {};
    if (!inviteCode || String(inviteCode).trim().length < 4) {
      return res.status(400).json({ error: 'Invite code must be at least 4 characters long.' });
    }
    db.teacherInviteCode = String(inviteCode).trim();
    await writeDb(db);
    res.json({ ok: true, teacherInviteCode: db.teacherInviteCode });
  } catch (err) {
    next(err);
  }
});

app.get('/api/users', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    res.json((db.users || []).map(sanitizeUser));
  } catch (err) {
    next(err);
  }
});

app.put('/api/users/:id/reset-password', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const target = (db.users || []).find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Account not found.' });

    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const { salt, hash } = hashPassword(newPassword);
    target.passwordSalt = salt;
    target.passwordHash = hash;
    await writeDb(db);
    res.json({ ok: true, user: sanitizeUser(target) });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/users/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const current = getAuthUser(req, db);
    if (current && current.id === req.params.id) {
      return res.status(400).json({ error: 'You cannot delete your own active account.' });
    }
    const before = (db.users || []).length;
    db.users = (db.users || []).filter((u) => u.id !== req.params.id);
    if (db.users.length === before) return res.status(404).json({ error: 'Account not found.' });
    await writeDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==================== GOOGLE DRIVE STREAMING PROXY (RANGE-CHUNKED FOR VERCEL) ====================
const GDRIVE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks (safely under Vercel 4.5 MB response limit)

async function fetchGoogleDriveRange(fileId, rangeHeader) {
  const baseUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
  };
  if (rangeHeader) headers.Range = rangeHeader;

  let upstream = await fetch(baseUrl, { headers, redirect: 'follow' });
  const ctype = (upstream.headers.get('content-type') || '').toLowerCase();

  // Handle Google Drive large-file confirmation HTML if ever returned
  if (upstream.ok && ctype.includes('text/html')) {
    const html = await upstream.text();
    const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
    if (uuidMatch?.[1]) {
      const confirmUrl = `${baseUrl}&uuid=${encodeURIComponent(uuidMatch[1])}`;
      upstream = await fetch(confirmUrl, { headers, redirect: 'follow' });
    } else {
      return { errorStatus: 403, errorMessage: 'Google Drive file is private. Set sharing to "Anyone with the link (Viewer)".' };
    }
  }

  return { upstream };
}

app.head('/api/media/gdrive/:fileId', async (req, res) => {
  try {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,80}$/.test(fileId)) {
      return res.status(400).end();
    }
    const { upstream, errorStatus } = await fetchGoogleDriveRange(fileId, 'bytes=0-0');
    if (errorStatus) return res.status(errorStatus).end();
    if (!upstream.ok && upstream.status !== 206) return res.status(upstream.status === 404 ? 404 : 502).end();

    const contentType = upstream.headers.get('content-type') || '';
    if (contentType.toLowerCase().includes('text/html')) return res.status(403).end();

    const contentRange = upstream.headers.get('content-range') || '';
    const totalMatch = contentRange.match(/\/(\d+)$/);
    const totalLength = totalMatch ? totalMatch[1] : upstream.headers.get('content-length');

    const fallbackType = req.query.type === 'pdf' ? 'application/pdf' : 'audio/mpeg';
    res.setHeader('Content-Type', !contentType || contentType.includes('octet-stream') ? fallbackType : contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    if (totalLength) res.setHeader('Content-Length', totalLength);
    return res.status(200).end();
  } catch {
    return res.status(502).end();
  }
});

app.get('/api/media/gdrive/:fileId', async (req, res) => {
  try {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,80}$/.test(fileId)) {
      return res.status(400).json({ error: 'Invalid Google Drive file ID.' });
    }

    const isRawImage = req.query.raw === '1' && !req.headers.range;

    // Raw mode (for <img> charts/diagrams): fetch full image & return 200 OK
    if (isRawImage) {
      const { upstream, errorStatus, errorMessage } = await fetchGoogleDriveRange(fileId, null);
      if (errorStatus) return res.status(errorStatus).json({ error: errorMessage });
      if (!upstream.ok) {
        return res.status(upstream.status === 404 ? 404 : 502).json({
          error:
            upstream.status === 404
              ? 'Google Drive image not found or not shared publicly.'
              : `Unable to load Google Drive image (HTTP ${upstream.status}).`
        });
      }
      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (contentType.toLowerCase().includes('text/html')) {
        return res.status(403).json({
          error: 'Google Drive image is private. Set sharing to "Anyone with the link (Viewer)".'
        });
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', contentType.includes('octet-stream') ? 'image/png' : contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Length', buffer.length);
      return res.status(200).send(buffer);
    }

    // Streaming mode (for <audio>): clamp every response to <= 2 MB using HTTP Range so even 100 MB MP3s stream smoothly on Vercel
    let start = 0;
    let end = GDRIVE_CHUNK_BYTES - 1;
    const reqRange = req.headers.range;
    if (reqRange) {
      const m = String(reqRange).match(/bytes=(\d+)-(\d*)/i);
      if (m) {
        start = parseInt(m[1], 10) || 0;
        const requestedEnd = m[2] ? parseInt(m[2], 10) : start + GDRIVE_CHUNK_BYTES - 1;
        end = Math.min(requestedEnd, start + GDRIVE_CHUNK_BYTES - 1);
      }
    }

    const { upstream, errorStatus, errorMessage } = await fetchGoogleDriveRange(
      fileId,
      `bytes=${start}-${end}`
    );

    if (errorStatus) {
      return res.status(errorStatus).json({ error: errorMessage });
    }

    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status === 404 ? 404 : 502).json({
        error:
          upstream.status === 404
            ? 'Google Drive file not found or not shared publicly.'
            : `Unable to stream Google Drive file (HTTP ${upstream.status}).`
      });
    }

    const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
    if (contentType.toLowerCase().includes('text/html')) {
      return res.status(403).json({
        error: 'Google Drive file is private. Set sharing to "Anyone with the link (Viewer)".'
      });
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    const contentRange = upstream.headers.get('content-range');
    const fallbackType = req.query.type === 'pdf' ? 'application/pdf' : 'audio/mpeg';

    res.setHeader('Content-Type', contentType.includes('octet-stream') ? fallbackType : contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Content-Length', buffer.length);

    if (upstream.status === 206 && contentRange) {
      res.setHeader('Content-Range', contentRange);
      return res.status(206).send(buffer);
    }

    return res.status(200).send(buffer);
  } catch (err) {
    console.error('[Google Drive Stream Proxy Error]', err);
    return res.status(502).json({ error: `Google Drive audio stream failed: ${err.message}` });
  }
});

// ==================== FILE UPLOADS (SIGNED SUPABASE DIRECT + LOCAL FALLBACK) ====================
app.post('/api/upload/signed-url', async (req, res, next) => {
  try {
    if (!isSupabaseEnabled()) {
      return res.json({ mode: 'local' });
    }
    const { filename = 'upload.bin', contentType = 'application/octet-stream' } = req.body || {};
    const signed = await createSignedUploadUrl(filename, contentType);
    return res.json({
      mode: 'supabase',
      ...signed
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/upload', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }
    if (isSupabaseEnabled()) {
      const uploaded = await uploadBufferToStorage(req.file.buffer, req.file.originalname, req.file.mimetype);
      return res.json({
        url: uploaded.url,
        filename: uploaded.filename,
        originalName: req.file.originalname,
        mimetype: req.file.mimetype,
        size: req.file.size
      });
    }
    return res.json({
      url: `/uploads/${req.file.filename}`,
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size
    });
  } catch (err) {
    next(err);
  }
});

// Parse Question PDF + optional Answer PDF (supports BOTH JSON URLs for Vercel >4.5MB AND multipart!)
app.post(
  '/api/tests/parse-pdf',
  (req, res, next) => {
    if (req.is('multipart/form-data')) {
      return upload.fields([
        { name: 'questionPdf', maxCount: 1 },
        { name: 'answerPdf', maxCount: 1 }
      ])(req, res, next);
    }
    return next();
  },
  async (req, res, next) => {
    try {
      const db = await readDb();
      if (!isTeacherRequest(req, db)) {
        return res.status(403).json({ error: 'Teacher privileges required.' });
      }

      const skill = ['listening', 'reading', 'writing', 'speaking'].includes(req.body?.skill)
        ? req.body.skill
        : 'reading';

      let questionBuffer = null;
      let answerBuffer = null;
      let questionPdfUrl = req.body?.questionPdfUrl || null;
      let answerPdfUrl = req.body?.answerPdfUrl || null;
      let questionFilename = req.body?.questionFilename || 'IELTS Test.pdf';

      const qFile = req.files?.questionPdf?.[0];
      const aFile = req.files?.answerPdf?.[0];

      if (qFile) {
        questionFilename = qFile.originalname;
        questionBuffer = qFile.buffer ? qFile.buffer : fs.readFileSync(qFile.path);
        if (isSupabaseEnabled()) {
          const up = await uploadBufferToStorage(questionBuffer, qFile.originalname, qFile.mimetype);
          questionPdfUrl = up.url;
        } else {
          questionPdfUrl = `/uploads/${qFile.filename}`;
        }
      } else if (questionPdfUrl) {
        questionBuffer = await resolveFileBufferFromUrl(questionPdfUrl);
      } else {
        return res.status(400).json({ error: 'Please select a question PDF file.' });
      }

      if (aFile) {
        answerBuffer = aFile.buffer ? aFile.buffer : fs.readFileSync(aFile.path);
        if (isSupabaseEnabled()) {
          const up = await uploadBufferToStorage(answerBuffer, aFile.originalname, aFile.mimetype);
          answerPdfUrl = up.url;
        } else {
          answerPdfUrl = `/uploads/${aFile.filename}`;
        }
      } else if (answerPdfUrl) {
        answerBuffer = await resolveFileBufferFromUrl(answerPdfUrl);
      }

      const { parseIeltsPdfs } = await import('./pdfParser.js');
      const result = await parseIeltsPdfs({
        skill,
        questionBuffer,
        questionFilename,
        answerBuffer
      });

      result.parsedTest.sourcePdfUrl = questionPdfUrl;
      if (answerPdfUrl) result.parsedTest.answerPdfUrl = answerPdfUrl;

      return res.json({
        ...result,
        questionPdfUrl,
        answerPdfUrl
      });
    } catch (err) {
      return res.status(422).json({
        error: `Failed to parse PDF (${err.message}). Please verify the PDF format.`
      });
    }
  }
);

app.post(
  '/api/tests/parse-answer-pdf',
  (req, res, next) => {
    if (req.is('multipart/form-data')) {
      return upload.single('answerPdf')(req, res, next);
    }
    return next();
  },
  async (req, res, next) => {
    try {
      const db = await readDb();
      if (!isTeacherRequest(req, db)) {
        return res.status(403).json({ error: 'Teacher privileges required.' });
      }
      let buffer = null;
      let answerPdfUrl = req.body?.answerPdfUrl || null;

      if (req.file) {
        buffer = req.file.buffer ? req.file.buffer : fs.readFileSync(req.file.path);
        if (isSupabaseEnabled()) {
          const up = await uploadBufferToStorage(buffer, req.file.originalname, req.file.mimetype);
          answerPdfUrl = up.url;
        } else {
          answerPdfUrl = `/uploads/${req.file.filename}`;
        }
      } else if (answerPdfUrl) {
        buffer = await resolveFileBufferFromUrl(answerPdfUrl);
      } else {
        return res.status(400).json({ error: 'Please select an answer key PDF file.' });
      }

      const { parseAnswerKeyPdfBuffer } = await import('./pdfParser.js');
      const parsed = await parseAnswerKeyPdfBuffer(buffer);
      return res.json({ ...parsed, answerPdfUrl });
    } catch (err) {
      return res.status(422).json({ error: `Failed to parse answer key PDF (${err.message}).` });
    }
  }
);

// ==================== TEST GROUPS ====================
app.get('/api/groups', async (_req, res, next) => {
  try {
    const db = await readDb();
    const sorted = [...(db.testGroups || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
    res.json(sorted);
  } catch (err) {
    next(err);
  }
});

app.post('/api/groups', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const { name, description = '', color = '#0f2942' } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Please enter a group name.' });
    }
    const maxOrder = (db.testGroups || []).reduce((m, g) => Math.max(m, g.order || 0), 0);
    const newGroup = {
      id: `grp-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name: String(name).trim(),
      description: String(description || '').trim(),
      color: String(color || '#0f2942'),
      order: maxOrder + 1
    };
    db.testGroups = [...(db.testGroups || []), newGroup];
    await writeDb(db);
    res.status(201).json(newGroup);
  } catch (err) {
    next(err);
  }
});

app.put('/api/groups/reorder', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const { orderedIds } = req.body || {};
    if (!Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'Missing orderedIds array.' });
    }
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx + 1]));
    db.testGroups = (db.testGroups || []).map((g) => ({
      ...g,
      order: orderMap.has(g.id) ? orderMap.get(g.id) : g.order || 999
    }));
    db.testGroups.sort((a, b) => a.order - b.order);
    await writeDb(db);
    res.json(db.testGroups);
  } catch (err) {
    next(err);
  }
});

app.put('/api/groups/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const idx = (db.testGroups || []).findIndex((g) => g.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Group not found.' });
    db.testGroups[idx] = { ...db.testGroups[idx], ...req.body, id: db.testGroups[idx].id };
    await writeDb(db);
    res.json(db.testGroups[idx]);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/groups/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    db.testGroups = (db.testGroups || []).filter((g) => g.id !== req.params.id);
    db.tests = (db.tests || []).map((t) => (t.groupId === req.params.id ? { ...t, groupId: '' } : t));
    await writeDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==================== TESTS CRUD ====================
app.get('/api/tests', async (req, res, next) => {
  try {
    const db = await readDb();
    const teacher = isTeacherRequest(req, db);
    const { skill, category } = req.query;

    let list = db.tests;
    if (skill && skill !== 'all') {
      list = list.filter((t) => t.skill === skill);
    }
    if (category && category !== 'all') {
      list = list.filter((t) => t.category === category || t.category === 'both');
    }

    const includeTranscript = category === 'practice';
    res.json(teacher ? list : list.map((t) => stripAnswersFromTest(t, { includeTranscript })));
  } catch (err) {
    next(err);
  }
});

app.get('/api/tests/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    const test = db.tests.find((t) => t.id === req.params.id);
    if (!test) return res.status(404).json({ error: 'Test not found.' });
    const forcePaper = req.query.paper === '1';
    res.json(isTeacherRequest(req, db) && !forcePaper ? test : stripAnswersFromTest(test));
  } catch (err) {
    next(err);
  }
});

app.post('/api/tests', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const body = req.body || {};
    if (!body.title || !body.skill) {
      return res.status(400).json({ error: 'Test title and skill are required.' });
    }
    const newTest = {
      ...body,
      id: `test-${body.skill}-${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    db.tests.unshift(newTest);
    await writeDb(db);
    res.status(201).json(newTest);
  } catch (err) {
    next(err);
  }
});

app.put('/api/tests/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const idx = db.tests.findIndex((t) => t.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Test not found.' });

    db.tests[idx] = { ...db.tests[idx], ...req.body, id: db.tests[idx].id, updatedAt: new Date().toISOString() };
    await writeDb(db);
    res.json(db.tests[idx]);
  } catch (err) {
    next(err);
  }
});

app.delete('/api/tests/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const before = db.tests.length;
    db.tests = db.tests.filter((t) => t.id !== req.params.id);
    if (db.tests.length === before) return res.status(404).json({ error: 'Test not found.' });
    await writeDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ==================== SUBMISSIONS & GRADING ====================
app.post('/api/submissions', async (req, res, next) => {
  try {
    const db = await readDb();
    const authUser = getAuthUser(req, db);
    const {
      testId,
      mode = 'practice',
      timingOption = 'exam_timer',
      studentName = '',
      studentCode = '',
      timeSpentSeconds = 0,
      autoSubmitted = false,
      autoSubmitReason = null,
      violations = [],
      answers = {},
      recordings = []
    } = req.body || {};

    const test = db.tests.find((t) => t.id === testId);
    if (!test) return res.status(404).json({ error: 'Test not found for submission.' });

    let autoScore = null;
    if (test.skill === 'listening' || test.skill === 'reading') {
      autoScore = gradeObjectiveTest(test, answers);
    }

    const finalName = authUser?.name || String(studentName).trim() || 'Anonymous Student';
    const finalCode = authUser?.studentCode || String(studentCode).trim();

    const submission = {
      id: `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      testId: test.id,
      testTitle: test.title,
      skill: test.skill,
      mode,
      timingOption,
      userId: authUser?.id || null,
      studentEmail: authUser?.email || '',
      studentName: finalName,
      studentCode: finalCode,
      submittedAt: new Date().toISOString(),
      timeSpentSeconds,
      autoSubmitted,
      autoSubmitReason,
      violations: Array.isArray(violations) ? violations : [],
      answers,
      recordings: Array.isArray(recordings) ? recordings : [],
      autoScore,
      sampleReferences:
        test.skill === 'writing'
          ? (test.tasks || []).map((t) => ({ id: t.id, title: t.title, sampleAnswer: t.sampleAnswer || '' }))
          : test.skill === 'speaking'
            ? (test.speakingParts || []).map((p) => ({ id: p.id, title: p.title, sampleNotes: p.sampleNotes || '' }))
            : test.skill === 'listening' && test.transcript
              ? [{ id: 'transcript', title: 'Listening Transcript', sampleAnswer: test.transcript }]
              : [],
      teacherGrade: {
        status: autoScore ? 'graded' : 'pending',
        band: autoScore ? autoScore.band : null,
        criteria: null,
        feedback: '',
        gradedAt: null
      }
    };

    db.submissions.unshift(submission);
    await writeDb(db);
    res.status(201).json(attachSubmissionResources(submission, db));
  } catch (err) {
    next(err);
  }
});

app.get('/api/submissions', async (req, res, next) => {
  try {
    const db = await readDb();
    const teacher = isTeacherRequest(req, db);
    const authUser = getAuthUser(req, db);
    const { skill, mode } = req.query;

    let list = db.submissions;
    if (!teacher) {
      if (!authUser) return res.json([]);
      list = list.filter(
        (s) =>
          s.userId === authUser.id ||
          (s.studentEmail && s.studentEmail.toLowerCase() === authUser.email.toLowerCase()) ||
          s.studentName.toLowerCase() === authUser.name.toLowerCase()
      );
    }
    if (skill && skill !== 'all') {
      list = list.filter((s) => s.skill === skill);
    }
    if (mode && mode !== 'all') {
      list = list.filter((s) => s.mode === mode);
    }
    res.json(list.map((s) => attachSubmissionResources(s, db)));
  } catch (err) {
    next(err);
  }
});

app.get('/api/submissions/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    const sub = db.submissions.find((s) => s.id === req.params.id);
    if (!sub) return res.status(404).json({ error: 'Submission not found.' });
    res.json(attachSubmissionResources(sub, db));
  } catch (err) {
    next(err);
  }
});

app.put('/api/submissions/:id/grade', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    const idx = db.submissions.findIndex((s) => s.id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Submission not found.' });

    const prev = db.submissions[idx].teacherGrade || {};
    const { status, band, criteria, taskScores, feedback, taskFeedbacks, writingAnnotations } = req.body || {};

    const nextStatus = status === 'graded' || status === 'pending' ? status : prev.status || 'graded';
    const nextBand =
      band === undefined ? prev.band ?? null : band !== '' && band !== null ? Number(band) : null;

    db.submissions[idx].teacherGrade = {
      ...prev,
      status: nextStatus,
      band: nextBand,
      criteria: criteria !== undefined ? criteria : prev.criteria ?? null,
      taskScores: taskScores !== undefined ? taskScores : prev.taskScores ?? null,
      feedback: feedback !== undefined ? String(feedback || '') : prev.feedback ?? '',
      taskFeedbacks: taskFeedbacks !== undefined ? taskFeedbacks : prev.taskFeedbacks ?? null,
      writingAnnotations: writingAnnotations !== undefined ? writingAnnotations : prev.writingAnnotations ?? null,
      gradedAt: nextStatus === 'graded' ? new Date().toISOString() : prev.gradedAt ?? null
    };
    await writeDb(db);
    res.json(attachSubmissionResources(db.submissions[idx], db));
  } catch (err) {
    next(err);
  }
});

app.delete('/api/submissions/:id', async (req, res, next) => {
  try {
    const db = await readDb();
    if (!isTeacherRequest(req, db)) {
      return res.status(403).json({ error: 'Teacher privileges required.' });
    }
    db.submissions = db.submissions.filter((s) => s.id !== req.params.id);
    await writeDb(db);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Serve built frontend locally (on Vercel, static files are served directly from dist/)
if (!isServerlessEnv()) {
  const clientDist = path.resolve(__dirname, '..', '..', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }
}

// Global JSON error handler
app.use((err, _req, res, _next) => {
  console.error('[IELTS by HAT API Error]', err);
  res.status(500).json({ error: err?.message || 'Internal server error.' });
});

export default app;
