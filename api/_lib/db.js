import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { getInitialData } from './seed.js';
import { hashPassword } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const SUPABASE_URL = (process.env.SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const SUPABASE_BUCKET = (process.env.SUPABASE_BUCKET || 'ielts-uploads').trim();
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const supabase = USE_SUPABASE
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false }
    })
  : null;

const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'ielts-by-hat-data')
  : path.resolve(__dirname, '..', '..', '.local-data');
const UPLOADS_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'ielts-by-hat-uploads')
  : path.resolve(__dirname, '..', '..', '.local-uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

if (!IS_SERVERLESS && !USE_SUPABASE) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DEFAULT_GROUPS = [
  { id: 'grp-foundation', name: 'Band 4.0 – 5.0 (Foundation)', description: 'Core IELTS skills and foundational question types', color: '#0f766e', order: 1 },
  { id: 'grp-intermediate', name: 'Band 5.5 – 6.5 (Intermediate)', description: 'Standard exam difficulty targeting Band 6.0–6.5', color: '#1d4ed8', order: 2 },
  { id: 'grp-advanced', name: 'Band 7.0 – 8.0+ (Advanced)', description: 'Challenging academic passages and high-band tasks', color: '#c8102e', order: 3 },
  { id: 'grp-mock', name: 'Full Mock Exams', description: 'Authentic full-length test simulations', color: '#0f2942', order: 4 }
];

function createDefaultUsers() {
  const now = new Date().toISOString();
  const tPass = hashPassword('teacher123');
  const sPass = hashPassword('student123');
  return [
    {
      id: 'usr-teacher-default',
      name: 'HAT Instructor',
      email: 'teacher@ieltsbyhat.com',
      role: 'teacher',
      studentCode: '',
      passwordSalt: tPass.salt,
      passwordHash: tPass.hash,
      createdAt: now
    },
    {
      id: 'usr-student-default',
      name: 'Alex Nguyen',
      email: 'student@ieltsbyhat.com',
      role: 'student',
      studentCode: 'ST001',
      passwordSalt: sPass.salt,
      passwordHash: sPass.hash,
      createdAt: now
    }
  ];
}

function buildFreshDatabase() {
  const initial = getInitialData(IS_SERVERLESS ? null : UPLOADS_DIR);
  initial.authSecret = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
  initial.teacherInviteCode = process.env.TEACHER_INVITE_CODE || 'HAT2026';
  initial.users = createDefaultUsers();
  return initial;
}

function applyMigrations(parsed) {
  let dirty = false;
  if (!parsed.authSecret) {
    parsed.authSecret = process.env.AUTH_SECRET || crypto.randomBytes(32).toString('hex');
    dirty = true;
  }
  if (!parsed.teacherInviteCode) {
    parsed.teacherInviteCode = process.env.TEACHER_INVITE_CODE || 'HAT2026';
    dirty = true;
  }
  if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
    parsed.users = createDefaultUsers();
    dirty = true;
  }
  if (!Array.isArray(parsed.testGroups)) {
    parsed.testGroups = DEFAULT_GROUPS;
    dirty = true;
  }
  if (!Array.isArray(parsed.tests)) {
    parsed.tests = [];
    dirty = true;
  }
  if (!Array.isArray(parsed.submissions)) {
    parsed.submissions = [];
    dirty = true;
  }
  return { data: parsed, dirty };
}

export function isSupabaseEnabled() {
  return USE_SUPABASE;
}

export function isServerlessEnv() {
  return IS_SERVERLESS;
}

export function getUploadsDir() {
  return UPLOADS_DIR;
}

export async function readDb() {
  if (USE_SUPABASE) {
    const { data: rows, error } = await supabase
      .from('ielts_store')
      .select('key, value');

    if (error) {
      throw new Error(`Supabase read failed: ${error.message}. Did you run supabase/schema.sql?`);
    }

    if (!rows || rows.length === 0) {
      const fresh = buildFreshDatabase();
      await writeDb(fresh);
      return fresh;
    }

    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    const assembled = {
      ...(byKey.settings || {}),
      users: byKey.users || [],
      testGroups: byKey.testGroups || DEFAULT_GROUPS,
      tests: byKey.tests || [],
      submissions: byKey.submissions || []
    };

    const { data: migrated, dirty } = applyMigrations(assembled);
    if (dirty) await writeDb(migrated);
    return migrated;
  }

  // Local JSON file mode
  if (!fs.existsSync(DB_FILE)) {
    const fresh = buildFreshDatabase();
    await writeDb(fresh);
    return fresh;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const { data: migrated, dirty } = applyMigrations(JSON.parse(raw));
    if (dirty) await writeDb(migrated);
    return migrated;
  } catch {
    const fresh = buildFreshDatabase();
    await writeDb(fresh);
    return fresh;
  }
}

export async function writeDb(data) {
  if (USE_SUPABASE) {
    const now = new Date().toISOString();
    const rows = [
      {
        key: 'settings',
        value: {
          authSecret: data.authSecret,
          teacherPasscode: data.teacherPasscode || 'teacher123',
          teacherInviteCode: data.teacherInviteCode || 'HAT2026'
        },
        updated_at: now
      },
      { key: 'users', value: data.users || [], updated_at: now },
      { key: 'testGroups', value: data.testGroups || [], updated_at: now },
      { key: 'tests', value: data.tests || [], updated_at: now },
      { key: 'submissions', value: data.submissions || [], updated_at: now }
    ];

    const { error } = await supabase
      .from('ielts_store')
      .upsert(rows, { onConflict: 'key' });

    if (error) {
      throw new Error(`Supabase write failed: ${error.message}`);
    }
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

/**
 * Create a direct-to-Supabase Storage signed upload URL (bypasses Vercel 4.5MB limit).
 */
export async function createSignedUploadUrl(originalName, contentType = 'application/octet-stream') {
  if (!USE_SUPABASE) return null;
  const ext = path.extname(originalName || '').toLowerCase() || (contentType.includes('webm') ? '.webm' : '');
  const storagePath = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;

  const { data, error } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error) {
    throw new Error(`Supabase Storage signed URL failed: ${error.message}. Make sure bucket "${SUPABASE_BUCKET}" exists.`);
  }

  const { data: pub } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(storagePath);
  return {
    signedUrl: data.signedUrl,
    token: data.token,
    path: storagePath,
    publicUrl: pub.publicUrl
  };
}

/**
 * Server-side buffer upload to Supabase Storage (used for small fallback multipart uploads).
 */
export async function uploadBufferToStorage(buffer, originalName, contentType = 'application/octet-stream') {
  if (!USE_SUPABASE) return null;
  const ext = path.extname(originalName || '').toLowerCase() || (contentType.includes('webm') ? '.webm' : '');
  const storagePath = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;

  const { error } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .upload(storagePath, buffer, { contentType, upsert: false });

  if (error) {
    throw new Error(`Supabase Storage upload failed: ${error.message}`);
  }

  const { data: pub } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(storagePath);
  return {
    url: pub.publicUrl,
    filename: storagePath
  };
}
