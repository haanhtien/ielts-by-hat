const API_BASE = '/api';
const TOKEN_KEY = 'ielts_hat_token';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function authHeaders(isJson = true) {
  const headers = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  const token = getStoredToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

export async function registerAccount(payload) {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Registration failed.');
  return data;
}

export async function loginAccount(payload) {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Sign in failed.');
  return data;
}

export async function fetchCurrentUser() {
  const res = await fetch(`${API_BASE}/auth/me`, {
    headers: authHeaders(false)
  });
  if (!res.ok) return null;
  return res.json();
}

export async function changeMyPassword(currentPassword, newPassword) {
  const res = await fetch(`${API_BASE}/auth/password`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ currentPassword, newPassword })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update password.');
  return data;
}

export async function updateTeacherInviteCode(inviteCode) {
  const res = await fetch(`${API_BASE}/auth/teacher-invite-code`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ inviteCode })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update invite code.');
  return data;
}

export async function fetchUsers() {
  const res = await fetch(`${API_BASE}/users`, { headers: authHeaders(false) });
  if (!res.ok) throw new Error('Failed to load users.');
  return res.json();
}

export async function resetUserPassword(userId, newPassword) {
  const res = await fetch(`${API_BASE}/users/${userId}/reset-password`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ newPassword })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to reset password.');
  return data;
}

export async function deleteUserAccount(userId) {
  const res = await fetch(`${API_BASE}/users/${userId}`, {
    method: 'DELETE',
    headers: authHeaders(false)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to delete account.');
  return data;
}

export async function fetchTests({ skill = 'all', category = 'all' } = {}) {
  const params = new URLSearchParams();
  if (skill && skill !== 'all') params.set('skill', skill);
  if (category && category !== 'all') params.set('category', category);
  const res = await fetch(`${API_BASE}/tests?${params.toString()}`, {
    headers: authHeaders(false)
  });
  if (!res.ok) throw new Error('Failed to load tests.');
  return res.json();
}

export async function fetchTestPaper(testId) {
  const res = await fetch(`${API_BASE}/tests/${testId}?paper=1`, {
    headers: authHeaders(false)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to load test paper.');
  return data;
}

export async function createTest(payload) {
  const res = await fetch(`${API_BASE}/tests`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create test.');
  return data;
}

export async function updateTest(id, payload) {
  const res = await fetch(`${API_BASE}/tests/${id}`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update test.');
  return data;
}

export async function deleteTest(id) {
  const res = await fetch(`${API_BASE}/tests/${id}`, {
    method: 'DELETE',
    headers: authHeaders(false)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to delete test.');
  return data;
}

function inferContentType(file, filename) {
  if (file?.type && file.type !== 'application/octet-stream') {
    if (file.type === 'audio/mp3') return 'audio/mpeg';
    return file.type;
  }
  const ext = String(filename || file?.name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  const map = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    webm: 'audio/webm',
    pdf: 'application/pdf',
    txt: 'text/plain',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    svg: 'image/svg+xml'
  };
  return map[ext] || 'application/octet-stream';
}

export async function uploadFile(file, filename) {
  const finalName = filename || file.name || 'upload.bin';
  const contentType = inferContentType(file, finalName);
  const fileSize = Number(file?.size || 0);

  // For files <= 3.8 MB (images, charts, Speaking recordings, small PDFs), upload via server API first:
  // avoids browser-to-Supabase PUT CORS/FormData issues and stays cleanly under Vercel's 4.5 MB limit.
  if (fileSize > 0 && fileSize <= 3.8 * 1024 * 1024) {
    const formData = new FormData();
    formData.append('file', file, finalName);
    const res = await fetch(`${API_BASE}/upload`, {
      method: 'POST',
      headers: authHeaders(false),
      body: formData
    });
    const rawText = await res.text();
    let data = {};
    try {
      data = JSON.parse(rawText);
    } catch {
      if (res.status === 413) {
        throw new Error('File is too large for direct upload. Please paste a Google Drive share link instead!');
      }
      throw new Error(`File upload failed (HTTP ${res.status}).`);
    }
    if (!res.ok) throw new Error(data.error || 'File upload failed.');
    return data;
  }

  // For larger files (> 3.8 MB), use direct-to-Supabase signed upload URL (bypasses Vercel 4.5 MB limit)
  const signRes = await fetch(`${API_BASE}/upload/signed-url`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ filename: finalName, contentType })
  });

  if (signRes.ok) {
    const signData = await signRes.json();
    if (signData.mode === 'supabase' && signData.signedUrl) {
      const fd = new FormData();
      fd.append('cacheControl', '3600');
      const typedFile =
        file instanceof Blob && file.type !== contentType
          ? new File([file], finalName, { type: contentType })
          : file;
      fd.append('', typedFile);

      const putRes = await fetch(signData.signedUrl, {
        method: 'PUT',
        headers: { 'x-upsert': 'false' },
        body: fd
      });

      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        if (putRes.status === 413 || /maximum allowed size|payload too large|entity too large/i.test(errText)) {
          throw new Error(
            'File exceeds the 50 MB upload limit. Upload large audio/PDF files to Google Drive (Anyone with the link) and paste the link instead!'
          );
        }
        throw new Error(`Storage upload failed (HTTP ${putRes.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`);
      }

      return {
        url: signData.publicUrl,
        filename: signData.path,
        originalName: finalName,
        mimetype: contentType,
        size: file.size
      };
    }
  } else {
    const errText = await signRes.text().catch(() => '');
    let errMsg = `Failed to initialize upload (HTTP ${signRes.status}).`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.error) errMsg = parsed.error;
    } catch {
      // keep default
    }
    throw new Error(errMsg);
  }

  // Local mode fallback (non-Supabase local dev)
  const formData = new FormData();
  formData.append('file', file, finalName);
  const res = await fetch(`${API_BASE}/upload`, {
    method: 'POST',
    headers: authHeaders(false),
    body: formData
  });
  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    if (res.status === 413) {
      throw new Error('File is too large for server upload. Please use a Google Drive share link instead!');
    }
    throw new Error(`File upload failed (HTTP ${res.status}).`);
  }
  if (!res.ok) throw new Error(data.error || 'File upload failed.');
  return data;
}

export async function parsePdfToTest({ skill, questionPdf, answerPdf }) {
  // Upload PDFs first (goes directly to Supabase Storage on Vercel, bypassing 4.5MB body limit)
  const qUp = await uploadFile(questionPdf, questionPdf.name || 'question.pdf');
  const aUp = answerPdf ? await uploadFile(answerPdf, answerPdf.name || 'answers.pdf') : null;

  const res = await fetch(`${API_BASE}/tests/parse-pdf`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({
      skill,
      questionPdfUrl: qUp.url,
      questionFilename: questionPdf.name || 'IELTS Test.pdf',
      answerPdfUrl: aUp?.url || null
    })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to parse PDF.');
  return data;
}

export async function parseAnswerKeyPdf({ answerPdf }) {
  const aUp = await uploadFile(answerPdf, answerPdf.name || 'answers.pdf');
  const res = await fetch(`${API_BASE}/tests/parse-answer-pdf`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify({ answerPdfUrl: aUp.url })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to parse answer key PDF.');
  return data;
}

export async function fetchGroups() {
  const res = await fetch(`${API_BASE}/groups`, { headers: authHeaders(false) });
  if (!res.ok) throw new Error('Failed to load test groups.');
  return res.json();
}

export async function createGroup(payload) {
  const res = await fetch(`${API_BASE}/groups`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to create group.');
  return data;
}

export async function updateGroupApi(id, payload) {
  const res = await fetch(`${API_BASE}/groups/${id}`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to update group.');
  return data;
}

export async function reorderGroupsApi(orderedIds) {
  const res = await fetch(`${API_BASE}/groups/reorder`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify({ orderedIds })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to reorder groups.');
  return data;
}

export async function deleteGroupApi(id) {
  const res = await fetch(`${API_BASE}/groups/${id}`, {
    method: 'DELETE',
    headers: authHeaders(false)
  });
  if (!res.ok) throw new Error('Failed to delete group.');
  return res.json();
}

export async function submitTestAttempt(payload) {
  const res = await fetch(`${API_BASE}/submissions`, {
    method: 'POST',
    headers: authHeaders(true),
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Submission failed.');
  return data;
}

export async function fetchSubmissions({ skill = 'all', mode = 'all' } = {}) {
  const params = new URLSearchParams();
  if (skill && skill !== 'all') params.set('skill', skill);
  if (mode && mode !== 'all') params.set('mode', mode);
  const res = await fetch(`${API_BASE}/submissions?${params.toString()}`, {
    headers: authHeaders(false)
  });
  if (!res.ok) throw new Error('Failed to load submissions.');
  return res.json();
}

export async function gradeSubmission(id, gradePayload) {
  const res = await fetch(`${API_BASE}/submissions/${id}/grade`, {
    method: 'PUT',
    headers: authHeaders(true),
    body: JSON.stringify(gradePayload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to save grade.');
  return data;
}

export async function deleteSubmission(id) {
  const res = await fetch(`${API_BASE}/submissions/${id}`, {
    method: 'DELETE',
    headers: authHeaders(false)
  });
  if (!res.ok) throw new Error('Failed to delete submission.');
  return res.json();
}
