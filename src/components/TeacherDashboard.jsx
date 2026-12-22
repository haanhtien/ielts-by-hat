import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Edit3,
  Trash2,
  Inbox,
  FileText,
  FileUp,
  FolderKanban,
  KeyRound,
  ShieldAlert,
  CheckCircle2,
  X,
  Save,
  Volume2,
  ArrowUp,
  ArrowDown,
  NotebookPen,
  Users,
  FileDown,
  ExternalLink,
  Eye,
  EyeOff,
  ZoomIn,
  Search,
  ArrowUpDown
} from 'lucide-react';
import { exportSubmissionPdf } from '../utils/exportPdf.js';
import { resolveImageUrl, resolvePdfEmbedUrl } from '../utils/media.js';
import { toRenderableRichHtml } from '../utils/richText.js';
import {
  TEST_SORT_OPTIONS,
  filterAndSortTests,
  formatTestShortDate
} from '../utils/testSort.js';
import {
  inferWritingTaskNumber,
  getCriteriaDefsForTask,
  computeTaskBandFromCriteria,
  computeOverallWritingBand,
  sanitizeTaskScoresForSave
} from '../utils/writingScoring.js';
import {
  fetchTests,
  fetchSubmissions,
  fetchGroups,
  fetchUsers,
  createGroup,
  updateGroupApi,
  reorderGroupsApi,
  deleteGroupApi,
  updateTest,
  deleteTest,
  gradeSubmission,
  deleteSubmission,
  changeMyPassword,
  updateTeacherInviteCode,
  resetUserPassword,
  deleteUserAccount
} from '../api.js';
import TestEditorModal from './TestEditorModal.jsx';
import WritingAnnotator from './WritingAnnotator.jsx';

const SKILL_LABELS = {
  listening: 'Listening',
  reading: 'Reading',
  writing: 'Writing',
  speaking: 'Speaking'
};

const GROUP_COLORS = [
  { value: '#0f766e', label: 'Teal (Foundation)' },
  { value: '#1d4ed8', label: 'Blue (Intermediate)' },
  { value: '#c8102e', label: 'Crimson (Advanced)' },
  { value: '#0f2942', label: 'Navy (Full Mock)' },
  { value: '#b45309', label: 'Amber (Focused Drill)' },
  { value: '#6d28d9', label: 'Purple (Special Topic)' }
];

function getSubmissionStatus(sub) {
  if (sub?.teacherGrade?.status === 'graded' || sub?.teacherGrade?.status === 'pending') {
    return sub.teacherGrade.status;
  }
  if (sub?.autoScore || sub?.teacherGrade?.gradedAt || (sub?.teacherGrade?.band !== null && sub?.teacherGrade?.band !== undefined)) {
    return 'graded';
  }
  return 'pending';
}

function matchesStudentEntry(sub, entry) {
  if (!sub || !entry) return false;
  if (entry.userId && sub.userId && sub.userId === entry.userId) return true;
  const entryEmail = String(entry.email || '').trim().toLowerCase();
  const subEmail = String(sub.studentEmail || '').trim().toLowerCase();
  if (entryEmail && subEmail && entryEmail === subEmail) return true;
  if (!sub.userId && !subEmail) {
    const entryName = String(entry.name || '').trim().toLowerCase();
    const subName = String(sub.studentName || '').trim().toLowerCase();
    if (entryName && subName && entryName === subName) return true;
  }
  return false;
}

export default function TeacherDashboard({ user, teacherInviteCode, onInviteCodeChange }) {
  const [activeTab, setActiveTab] = useState('tests'); // 'tests' | 'groups' | 'submissions' | 'settings'
  const [skillFilter, setSkillFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [testSearchQuery, setTestSearchQuery] = useState('');
  const [testSortBy, setTestSortBy] = useState('name_asc');
  const [subStatusFilter, setSubStatusFilter] = useState('all');
  const [studentFilter, setStudentFilter] = useState('all');

  const [tests, setTests] = useState([]);
  const [groups, setGroups] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(false);

  const [editorState, setEditorState] = useState(null);
  const [gradingSub, setGradingSub] = useState(null);
  const [gradeStatus, setGradeStatus] = useState('graded');
  const [gradeBand, setGradeBand] = useState('');
  const [gradeCriteria, setGradeCriteria] = useState({ tr: '', cc: '', lr: '', gra: '' });
  const [gradeTaskScores, setGradeTaskScores] = useState({});
  const [gradeAnnotations, setGradeAnnotations] = useState({});
  const [gradeFeedback, setGradeFeedback] = useState('');
  const [gradeTaskFeedbacks, setGradeTaskFeedbacks] = useState({});
  const [savingGrade, setSavingGrade] = useState(false);
  const [showWritingPrompt, setShowWritingPrompt] = useState(true);
  const [zoomedPromptImg, setZoomedPromptImg] = useState(null);

  // Group management state
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDesc, setNewGroupDesc] = useState('');
  const [newGroupColor, setNewGroupColor] = useState('#0f766e');
  const [editingGroupId, setEditingGroupId] = useState(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupDesc, setEditGroupDesc] = useState('');

  // Account & Invite settings state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passMsg, setPassMsg] = useState('');

  // Teacher reset student password modal state
  const [resetTarget, setResetTarget] = useState(null);
  const [resetNewPass, setResetNewPass] = useState('');
  const [resetMsg, setResetMsg] = useState('');
  const [resetting, setResetting] = useState(false);
  const [inviteInput, setInviteInput] = useState(teacherInviteCode || 'HAT2026');
  const [inviteMsg, setInviteMsg] = useState('');

  useEffect(() => {
    if (teacherInviteCode) setInviteInput(teacherInviteCode);
  }, [teacherInviteCode]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [tData, gData, sData, uData] = await Promise.all([
        fetchTests(),
        fetchGroups(),
        fetchSubmissions(),
        fetchUsers()
      ]);
      setTests(tData);
      setGroups(gData);
      setSubmissions(sData);
      setAccounts(uData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredTests = filterAndSortTests(
    tests.filter((t) => {
      if (skillFilter !== 'all' && t.skill !== skillFilter) return false;
      if (groupFilter === 'ungrouped') return !t.groupId;
      if (groupFilter !== 'all' && t.groupId !== groupFilter) return false;
      return true;
    }),
    { searchQuery: testSearchQuery, sortBy: testSortBy, groups }
  );

  const studentDirectory = useMemo(() => {
    const entries = [];

    // Include all student accounts + any teacher account that has submissions
    for (const acc of accounts) {
      const subCount = submissions.filter((s) =>
        matchesStudentEntry(s, { userId: acc.id, email: acc.email, name: acc.name })
      ).length;
      if (acc.role === 'student' || subCount > 0) {
        entries.push({
          key: acc.id,
          userId: acc.id,
          name: acc.name || 'Unnamed',
          email: acc.email || '',
          studentCode: acc.studentCode || '',
          role: acc.role || 'student',
          submissionCount: subCount
        });
      }
    }

    // Include any submissions from removed/legacy accounts not in current accounts list
    for (const sub of submissions) {
      const matched = entries.find((e) => matchesStudentEntry(sub, e));
      if (!matched) {
        const fallbackKey = `ext:${sub.userId || (sub.studentEmail || '').trim().toLowerCase() || (sub.studentName || 'unknown').trim().toLowerCase()}`;
        const existingExt = entries.find((e) => e.key === fallbackKey);
        if (existingExt) {
          existingExt.submissionCount += 1;
        } else {
          entries.push({
            key: fallbackKey,
            userId: sub.userId || '',
            name: sub.studentName || 'Unknown Student',
            email: sub.studentEmail || '',
            studentCode: sub.studentCode || '',
            role: 'student',
            submissionCount: 1
          });
        }
      }
    }

    entries.sort((a, b) =>
      String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' })
    );
    return entries;
  }, [accounts, submissions]);

  const selectedStudentEntry = useMemo(
    () => (studentFilter === 'all' ? null : studentDirectory.find((e) => e.key === studentFilter) || null),
    [studentFilter, studentDirectory]
  );

  const studentScopedSubs = useMemo(() => {
    if (!selectedStudentEntry) return submissions;
    return submissions.filter((s) => matchesStudentEntry(s, selectedStudentEntry));
  }, [submissions, selectedStudentEntry]);

  const filteredSubs = studentScopedSubs.filter((s) => {
    if (skillFilter !== 'all' && s.skill !== skillFilter) return false;
    const st = getSubmissionStatus(s);
    if (subStatusFilter !== 'all' && st !== subStatusFilter) return false;
    return true;
  });

  const pendingCount = submissions.filter((s) => getSubmissionStatus(s) === 'pending').length;
  const scopedPendingCount = studentScopedSubs.filter((s) => getSubmissionStatus(s) === 'pending').length;

  const findStudentKeyForSub = (sub) => {
    const match = studentDirectory.find((e) => matchesStudentEntry(sub, e));
    return match ? match.key : 'all';
  };

  const getWritingTaskDescriptors = (sub) => {
    if (!sub || sub.skill !== 'writing') return [];
    const matchedTest = tests.find((t) => t.id === sub.testId);
    const promptList =
      sub.resources?.writingPrompts?.length > 0
        ? sub.resources.writingPrompts
        : matchedTest?.tasks || [];
    const ids = [];
    promptList.forEach((p) => {
      if (p?.id && !ids.includes(p.id)) ids.push(p.id);
    });
    Object.keys(sub.answers || {}).forEach((id) => {
      if (!ids.includes(id)) ids.push(id);
    });
    return ids.map((id, idx) => {
      const promptObj = promptList.find((p) => p.id === id);
      const refObj = (sub.sampleReferences || []).find((s) => s.id === id);
      const title = promptObj?.title || refObj?.title || `Writing Task ${idx + 1}`;
      return {
        id,
        title,
        taskNumber: inferWritingTaskNumber(promptObj || refObj, id, idx),
        promptObj,
        refObj
      };
    });
  };

  const openGradeModal = (sub) => {
    setGradingSub(sub);
    setGradeStatus('graded');
    setGradeBand(sub.teacherGrade?.band ?? sub.autoScore?.band ?? '');
    setGradeCriteria({
      tr: sub.teacherGrade?.criteria?.tr ?? '',
      cc: sub.teacherGrade?.criteria?.cc ?? '',
      lr: sub.teacherGrade?.criteria?.lr ?? '',
      gra: sub.teacherGrade?.criteria?.gra ?? ''
    });

    // Load per-task Writing scores (backward-compatible with older single-criteria submissions)
    const initialTaskScores = {};
    if (sub.skill === 'writing') {
      const descs = getWritingTaskDescriptors(sub);
      const savedMap = sub.teacherGrade?.taskScores || {};
      descs.forEach((d, idx) => {
        const saved = savedMap[d.id];
        if (saved) {
          initialTaskScores[d.id] = {
            band: saved.band ?? '',
            criteria: {
              tr: saved.criteria?.tr ?? '',
              cc: saved.criteria?.cc ?? '',
              lr: saved.criteria?.lr ?? '',
              gra: saved.criteria?.gra ?? ''
            }
          };
        } else if (idx === 0 && Object.keys(savedMap).length === 0 && sub.teacherGrade?.criteria && descs.length === 1) {
          // Single-task legacy submission: migrate its shared criteria cleanly to that task
          initialTaskScores[d.id] = {
            band: sub.teacherGrade?.band ?? '',
            criteria: {
              tr: sub.teacherGrade.criteria.tr ?? '',
              cc: sub.teacherGrade.criteria.cc ?? '',
              lr: sub.teacherGrade.criteria.lr ?? '',
              gra: sub.teacherGrade.criteria.gra ?? ''
            }
          };
        } else {
          initialTaskScores[d.id] = {
            band: '',
            criteria: { tr: '', cc: '', lr: '', gra: '' }
          };
        }
      });
    }
    setGradeTaskScores(initialTaskScores);

    setGradeAnnotations(JSON.parse(JSON.stringify(sub.teacherGrade?.writingAnnotations || {})));
    const existingTaskFbs = JSON.parse(JSON.stringify(sub.teacherGrade?.taskFeedbacks || {}));
    // Backward-compatible: if an older Writing submission only had shared feedback, show it on the first task
    if (
      sub.skill === 'writing' &&
      Object.keys(existingTaskFbs).length === 0 &&
      sub.teacherGrade?.feedback
    ) {
      const firstId =
        sub.resources?.writingPrompts?.[0]?.id ||
        sub.sampleReferences?.[0]?.id ||
        Object.keys(sub.answers || {})[0];
      if (firstId) existingTaskFbs[firstId] = sub.teacherGrade.feedback;
    }
    setGradeTaskFeedbacks(existingTaskFbs);
    setGradeFeedback(sub.skill === 'writing' ? '' : sub.teacherGrade?.feedback || '');
  };

  const handleWritingTaskCriterionChange = (taskId, critKey, value) => {
    const descs = getWritingTaskDescriptors(gradingSub);
    const currentTask = gradeTaskScores[taskId] || { band: '', criteria: { tr: '', cc: '', lr: '', gra: '' } };
    const nextCriteria = { ...(currentTask.criteria || {}), [critKey]: value };
    const autoTaskBand = computeTaskBandFromCriteria(nextCriteria);
    const nextTaskScores = {
      ...gradeTaskScores,
      [taskId]: {
        ...currentTask,
        criteria: nextCriteria,
        band: autoTaskBand !== null ? String(autoTaskBand) : currentTask.band
      }
    };
    setGradeTaskScores(nextTaskScores);

    const calc = computeOverallWritingBand(descs, nextTaskScores);
    if (calc.overall !== null) {
      setGradeBand(String(calc.overall));
    }
  };

  const handleWritingTaskBandChange = (taskId, value) => {
    const descs = getWritingTaskDescriptors(gradingSub);
    const currentTask = gradeTaskScores[taskId] || { band: '', criteria: { tr: '', cc: '', lr: '', gra: '' } };
    const nextTaskScores = {
      ...gradeTaskScores,
      [taskId]: {
        ...currentTask,
        band: value
      }
    };
    setGradeTaskScores(nextTaskScores);

    const calc = computeOverallWritingBand(descs, nextTaskScores);
    if (calc.overall !== null) {
      setGradeBand(String(calc.overall));
    }
  };

  const handleQuickStatusToggle = async (sub, nextStatus) => {
    try {
      const updated = await gradeSubmission(sub.id, { status: nextStatus });
      setSubmissions((prev) => prev.map((s) => (s.id === sub.id ? updated : s)));
    } catch (err) {
      alert(err.message);
    }
  };

  const handleCriterionChange = (key, value) => {
    const next = { ...gradeCriteria, [key]: value };
    setGradeCriteria(next);
    const nums = [next.tr, next.cc, next.lr, next.gra]
      .filter((v) => v !== '' && !Number.isNaN(Number(v)))
      .map(Number);
    if (nums.length === 4) {
      const avg = nums.reduce((a, b) => a + b, 0) / 4;
      setGradeBand(String(Math.round(avg * 2) / 2));
    }
  };

  const handleSaveGrade = async (e) => {
    e.preventDefault();
    setSavingGrade(true);
    try {
      const isWriting = gradingSub.skill === 'writing';
      const descs = isWriting ? getWritingTaskDescriptors(gradingSub) : [];
      const sanitizedTaskScores = isWriting ? sanitizeTaskScoresForSave(gradeTaskScores, descs) : null;
      const hasCriteria = !isWriting && Object.values(gradeCriteria).some((v) => v !== '');
      await gradeSubmission(gradingSub.id, {
        status: gradeStatus,
        band: gradeBand === '' ? null : Number(gradeBand),
        criteria: hasCriteria
          ? {
              tr: gradeCriteria.tr !== '' ? Number(gradeCriteria.tr) : null,
              cc: gradeCriteria.cc !== '' ? Number(gradeCriteria.cc) : null,
              lr: gradeCriteria.lr !== '' ? Number(gradeCriteria.lr) : null,
              gra: gradeCriteria.gra !== '' ? Number(gradeCriteria.gra) : null
            }
          : null,
        taskScores: isWriting ? sanitizedTaskScores : null,
        writingAnnotations: isWriting ? gradeAnnotations : null,
        taskFeedbacks: isWriting ? gradeTaskFeedbacks : null,
        feedback: isWriting ? '' : gradeFeedback
      });
      setGradingSub(null);
      await loadData();
    } catch (err) {
      alert(err.message);
    } finally {
      setSavingGrade(false);
    }
  };

  const handleQuickAssignGroup = async (test, nextGroupId) => {
    try {
      await updateTest(test.id, { groupId: nextGroupId });
      setTests((prev) => prev.map((t) => (t.id === test.id ? { ...t, groupId: nextGroupId } : t)));
    } catch (err) {
      alert(err.message);
    }
  };

  const handleMoveGroup = async (idx, delta) => {
    const target = idx + delta;
    if (target < 0 || target >= groups.length) return;
    const next = [...groups];
    const [moved] = next.splice(idx, 1);
    next.splice(target, 0, moved);
    setGroups(next);
    try {
      await reorderGroupsApi(next.map((g) => g.id));
    } catch (err) {
      alert(err.message);
      loadData();
    }
  };

  return (
    <div className="container">
      <div className="hero-banner" style={{ padding: '20px 26px' }}>
        <div>
          <h1 style={{ fontSize: 21 }}>IELTS by HAT — Teacher Portal</h1>
          <p>
            Upload Direct PDF tests across all 4 skills • Organize levels • Mark Writing with inline suggestions & review Speaking recordings.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-teal"
            onClick={() =>
              setEditorState({
                initialTest: null,
                defaultSkill: skillFilter === 'all' ? 'reading' : skillFilter,
                defaultDisplayMode: 'pdf_direct',
                openPdfImport: false
              })
            }
          >
            <FileUp size={16} /> Upload Direct PDF Test
          </button>
          <button
            type="button"
            className="btn btn-crimson"
            onClick={() =>
              setEditorState({
                initialTest: null,
                defaultSkill: skillFilter === 'all' ? 'reading' : skillFilter,
                defaultDisplayMode: 'structured',
                openPdfImport: false
              })
            }
          >
            <Plus size={16} /> Create Interactive Test
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="sub-tabs">
        <button type="button" className={`sub-tab ${activeTab === 'tests' ? 'active' : ''}`} onClick={() => setActiveTab('tests')}>
          <FileText size={16} /> Test Bank & Keys ({tests.length})
        </button>
        <button type="button" className={`sub-tab ${activeTab === 'groups' ? 'active' : ''}`} onClick={() => setActiveTab('groups')}>
          <FolderKanban size={16} /> Groups & Levels ({groups.length})
        </button>
        <button type="button" className={`sub-tab ${activeTab === 'submissions' ? 'active' : ''}`} onClick={() => setActiveTab('submissions')}>
          <Inbox size={16} /> Submissions ({submissions.length})
          {pendingCount > 0 && <span className="badge badge-exam">{pendingCount} pending</span>}
        </button>
        <button type="button" className={`sub-tab ${activeTab === 'settings' ? 'active' : ''}`} onClick={() => setActiveTab('settings')}>
          <KeyRound size={16} /> Accounts & Settings ({accounts.length})
        </button>
      </div>

      {/* Skill & Group / Status Filter Bar */}
      {(activeTab === 'tests' || activeTab === 'submissions') && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {['all', 'listening', 'reading', 'writing', 'speaking'].map((sk) => (
              <button
                key={sk}
                type="button"
                className={`btn btn-sm ${skillFilter === sk ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setSkillFilter(sk)}
              >
                {sk === 'all' ? 'All 4 Skills' : SKILL_LABELS[sk]}
              </button>
            ))}
          </div>

          {activeTab === 'tests' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', flex: '1 1 360px', justifyContent: 'flex-end' }}>
              <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: 320 }}>
                <Search
                  size={14}
                  style={{
                    position: 'absolute',
                    left: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: '#64748b',
                    pointerEvents: 'none'
                  }}
                />
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search tests..."
                  value={testSearchQuery}
                  onChange={(e) => setTestSearchQuery(e.target.value)}
                  style={{ paddingLeft: 30, paddingRight: testSearchQuery ? 28 : 10, height: 35, fontSize: 13 }}
                />
                {testSearchQuery && (
                  <button
                    type="button"
                    title="Clear search"
                    onClick={() => setTestSearchQuery('')}
                    style={{
                      position: 'absolute',
                      right: 6,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      color: '#64748b',
                      cursor: 'pointer',
                      padding: 2,
                      display: 'inline-flex',
                      alignItems: 'center'
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <select
                className="form-control"
                style={{ width: 'auto', minWidth: 185, height: 35, padding: '5px 10px', fontSize: 13 }}
                value={groupFilter}
                onChange={(e) => setGroupFilter(e.target.value)}
              >
                <option value="all">All Groups / Levels</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>{g.name}</option>
                ))}
                <option value="ungrouped">Ungrouped</option>
              </select>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <ArrowUpDown size={14} color="#475569" />
                <select
                  className="form-control"
                  aria-label="Sort tests"
                  style={{ width: 'auto', minWidth: 195, height: 35, padding: '5px 10px', fontSize: 13 }}
                  value={testSortBy}
                  onChange={(e) => setTestSortBy(e.target.value)}
                >
                  {TEST_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {activeTab === 'submissions' && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Users size={14} color="#475569" />
                <select
                  className="form-control"
                  aria-label="Filter submissions by student"
                  style={{ width: 'auto', minWidth: 230, height: 35, padding: '5px 10px', fontSize: 13 }}
                  value={studentFilter}
                  onChange={(e) => setStudentFilter(e.target.value)}
                >
                  <option value="all">All Students ({submissions.length} submissions)</option>
                  {studentDirectory.map((st) => (
                    <option key={st.key} value={st.key}>
                      {st.name}
                      {st.studentCode ? ` (${st.studentCode})` : ''}
                      {st.role === 'teacher' ? ' [Teacher]' : ''} — {st.submissionCount}
                    </option>
                  ))}
                </select>
                {studentFilter !== 'all' && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    title="Show all students"
                    onClick={() => setStudentFilter('all')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6 }}>
                {[
                  { id: 'all', label: `All (${studentScopedSubs.length})` },
                  { id: 'pending', label: `Pending (${scopedPendingCount})` },
                  { id: 'graded', label: `Graded (${studentScopedSubs.length - scopedPendingCount})` }
                ].map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`btn btn-sm ${subStatusFilter === st.id ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setSubStatusFilter(st.id)}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 1: TEST BANK */}
      {activeTab === 'tests' && (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Test Title</th>
                <th>Level / Group</th>
                <th>Availability</th>
                <th>Structure</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTests.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                    {loading ? 'Loading tests...' : 'No tests found in this filter.'}
                  </td>
                </tr>
              ) : (
                filteredTests.map((t) => {
                  const isPdfDirect = t.displayMode === 'pdf_direct';
                  const itemCount =
                    t.skill === 'writing'
                      ? (t.tasks || []).length === 1
                        ? `Task ${t.tasks[0]?.taskNumber || (/task\s*2/i.test(t.tasks[0]?.title || '') ? 2 : 1)} Only`
                        : 'Task 1 & Task 2'
                      : t.skill === 'speaking'
                        ? `${(t.speakingParts || []).length || 3} Parts`
                        : isPdfDirect
                          ? `${(t.answerSheet || []).length} Qs (PDF)`
                          : `${(t.parts || []).reduce((acc, p) => acc + (p.questions || []).length, 0)} questions`;
                  return (
                    <tr key={t.id}>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <span className="badge badge-neutral">{t.skill.toUpperCase()}</span>
                          {isPdfDirect && <span className="badge badge-practice">Direct PDF</span>}
                        </div>
                      </td>
                      <td>
                        <strong style={{ color: 'var(--navy)' }}>{t.title}</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          {t.durationMinutes} mins
                          {formatTestShortDate(t) ? ` • Added ${formatTestShortDate(t)}` : ''}
                          {' • '}{t.description ? t.description.slice(0, 75) : 'IELTS Assessment'}
                        </div>
                      </td>
                      <td>
                        <select
                          className="form-control"
                          style={{ padding: '5px 8px', fontSize: 12.5, minWidth: 180 }}
                          value={t.groupId || ''}
                          onChange={(e) => handleQuickAssignGroup(t, e.target.value)}
                        >
                          <option value="">-- Ungrouped --</option>
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>{g.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {t.category === 'exam' && <span className="badge badge-exam">Real Exam Only</span>}
                        {t.category === 'practice' && <span className="badge badge-practice">Practice Only</span>}
                        {t.category === 'both' && <span className="badge badge-both">Exam & Practice</span>}
                      </td>
                      <td>{itemCount}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ marginRight: 6 }}
                          onClick={() => setEditorState({ initialTest: t, defaultSkill: t.skill, defaultDisplayMode: t.displayMode || 'structured' })}
                        >
                          <Edit3 size={13} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={async () => {
                            if (!confirm(`Delete test "${t.title}"?`)) return;
                            await deleteTest(t.id);
                            loadData();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: GROUPS / LEVELS MANAGER */}
      {activeTab === 'groups' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 380px) 1fr', gap: 18, alignItems: 'start' }}>
          <div className="card card-pad">
            <h3 style={{ margin: '0 0 12px 0', color: 'var(--navy)' }}>Create New Group / Level</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newGroupName.trim()) return;
                await createGroup({ name: newGroupName, description: newGroupDesc, color: newGroupColor });
                setNewGroupName('');
                setNewGroupDesc('');
                loadData();
              }}
            >
              <div className="form-group">
                <label>Group / Level Name *</label>
                <input
                  className="form-control"
                  placeholder="e.g. Band 6.5+ Intensive, Week 1–4..."
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label>Description (optional)</label>
                <textarea
                  className="form-control"
                  rows={2}
                  placeholder="Target band or course module notes..."
                  value={newGroupDesc}
                  onChange={(e) => setNewGroupDesc(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label>Accent Colour</label>
                <select className="form-control" value={newGroupColor} onChange={(e) => setNewGroupColor(e.target.value)}>
                  {GROUP_COLORS.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                <Plus size={15} /> Create Group
              </button>
            </form>
          </div>

          <div className="card card-pad">
            <h3 style={{ margin: '0 0 6px 0', color: 'var(--navy)' }}>Test Groups (Display Order)</h3>
            <p style={{ margin: '0 0 14px 0', fontSize: 13, color: 'var(--text-muted)' }}>
              Use the up/down buttons to arrange levels from easiest to most advanced. Students will see tests grouped in this exact order.
            </p>

            {groups.length === 0 ? (
              <p style={{ color: 'var(--text-muted)' }}>No groups created yet.</p>
            ) : (
              groups.map((g, idx) => {
                const count = tests.filter((t) => t.groupId === g.id).length;
                const isEditingG = editingGroupId === g.id;
                return (
                  <div
                    key={g.id}
                    style={{
                      border: '1px solid var(--border)',
                      borderLeft: `5px solid ${g.color || '#0f2942'}`,
                      borderRadius: 8,
                      padding: '12px 14px',
                      marginBottom: 10,
                      background: '#fff'
                    }}
                  >
                    {isEditingG ? (
                      <div>
                        <input className="form-control" style={{ marginBottom: 8 }} value={editGroupName} onChange={(e) => setEditGroupName(e.target.value)} />
                        <input className="form-control" style={{ marginBottom: 8 }} placeholder="Description..." value={editGroupDesc} onChange={(e) => setEditGroupDesc(e.target.value)} />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={async () => {
                              await updateGroupApi(g.id, { name: editGroupName, description: editGroupDesc });
                              setEditingGroupId(null);
                              loadData();
                            }}
                          >
                            Save
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingGroupId(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <strong style={{ color: 'var(--navy)' }}>{g.name}</strong>
                            <span className="badge badge-neutral">{count} tests</span>
                          </div>
                          {g.description && <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 3 }}>{g.description}</div>}
                        </div>
                        <div style={{ display: 'flex', gap: 5 }}>
                          <button type="button" className="btn btn-outline btn-sm" disabled={idx === 0} title="Move up" onClick={() => handleMoveGroup(idx, -1)}>
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={idx === groups.length - 1} title="Move down" onClick={() => handleMoveGroup(idx, 1)}>
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setEditingGroupId(g.id);
                              setEditGroupName(g.name);
                              setEditGroupDesc(g.description || '');
                            }}
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            onClick={async () => {
                              if (!confirm(`Delete group "${g.name}"? (Tests inside will remain ungrouped)`)) return;
                              await deleteGroupApi(g.id);
                              loadData();
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SUBMISSIONS */}
      {activeTab === 'submissions' && (
        <>
          {selectedStudentEntry && (() => {
            const numericBands = studentScopedSubs
              .map((s) => s.teacherGrade?.band ?? s.autoScore?.band)
              .filter((b) => b !== null && b !== undefined && !Number.isNaN(Number(b)))
              .map(Number);
            const avgBand =
              numericBands.length > 0
                ? (numericBands.reduce((a, b) => a + b, 0) / numericBands.length).toFixed(1)
                : null;
            return (
              <div
                className="card"
                style={{
                  marginBottom: 14,
                  padding: '12px 16px',
                  background: '#f0fdfa',
                  borderColor: '#99f6e4',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap'
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15, color: 'var(--navy)' }}>
                      Viewing submissions for: {selectedStudentEntry.name}
                    </strong>
                    {selectedStudentEntry.studentCode && (
                      <span className="badge badge-neutral">{selectedStudentEntry.studentCode}</span>
                    )}
                    {selectedStudentEntry.email && (
                      <span style={{ fontSize: 12.5, color: '#475569' }}>{selectedStudentEntry.email}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, color: '#0f766e', marginTop: 4, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    <span><strong>{studentScopedSubs.length}</strong> total submissions</span>
                    <span><strong>{scopedPendingCount}</strong> pending review</span>
                    <span><strong>{studentScopedSubs.length - scopedPendingCount}</strong> graded</span>
                    {avgBand !== null && <span>Average Band: <strong>{avgBand}</strong></span>}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setStudentFilter('all')}
                >
                  Show All Students
                </button>
              </div>
            );
          })()}

          <div className="card" style={{ overflowX: 'auto' }}>
            <table className="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Test</th>
                <th>Mode</th>
                <th>Proctoring</th>
                <th>Status</th>
                <th>Band Score</th>
                <th style={{ textAlign: 'right' }}>Grading</th>
              </tr>
            </thead>
            <tbody>
              {filteredSubs.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>
                    No submissions match the selected filters.
                  </td>
                </tr>
              ) : (
                filteredSubs.map((sub) => {
                  const band = sub.teacherGrade?.band ?? sub.autoScore?.band;
                  const status = getSubmissionStatus(sub);
                  const hasNotes = Array.isArray(sub.answers?.speakingNotes) && sub.answers.speakingNotes.length > 0;
                  return (
                    <tr key={sub.id}>
                      <td>
                        <button
                          type="button"
                          title="Click to view all submissions by this student"
                          onClick={() => {
                            const key = findStudentKeyForSub(sub);
                            if (key !== 'all') setStudentFilter(key);
                          }}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            textAlign: 'left',
                            color: 'var(--navy)',
                            fontWeight: 700,
                            fontSize: 14,
                            textDecoration: 'underline',
                            textDecorationColor: '#cbd5e1',
                            textUnderlineOffset: 3
                          }}
                        >
                          {sub.studentName}
                        </button>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {new Date(sub.submittedAt).toLocaleString('en-GB')}
                        </div>
                      </td>
                      <td>
                        <span className="badge badge-neutral" style={{ marginRight: 6 }}>{sub.skill.toUpperCase()}</span>
                        <span>{sub.testTitle}</span>
                        {hasNotes && (
                          <span className="badge badge-warn" style={{ marginLeft: 6 }}>
                            <NotebookPen size={11} /> Notes
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${sub.mode === 'exam' ? 'badge-exam' : 'badge-practice'}`}>
                          {sub.mode === 'exam' ? 'Real Exam' : 'Practice'}
                        </span>
                      </td>
                      <td>
                        {sub.mode === 'exam' ? (
                          sub.violations?.length > 0 ? (
                            <span className="badge badge-exam">
                              <ShieldAlert size={12} /> {sub.violations.length} violations
                            </span>
                          ) : (
                            <span className="badge badge-practice">
                              <CheckCircle2 size={12} /> Clean
                            </span>
                          )
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>—</span>
                        )}
                      </td>
                      <td>
                        <select
                          className="form-control"
                          style={{
                            width: 'auto',
                            padding: '5px 8px',
                            fontSize: 12.5,
                            fontWeight: 700,
                            background: status === 'graded' ? '#f0fdfa' : '#fffbeb',
                            color: status === 'graded' ? '#0f766e' : '#b45309',
                            borderColor: status === 'graded' ? '#5eead4' : '#fcd34d'
                          }}
                          value={status}
                          onChange={(e) => handleQuickStatusToggle(sub, e.target.value)}
                        >
                          <option value="pending">Pending Review</option>
                          <option value="graded">Graded</option>
                        </select>
                      </td>
                      <td>
                        {band !== null && band !== undefined ? (
                          <strong>Band {Number(band).toFixed(1)}</strong>
                        ) : status === 'graded' ? (
                          <span style={{ fontSize: 12.5, color: '#0f766e', fontWeight: 600 }}>No Band Assigned</span>
                        ) : (
                          <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>—</span>
                        )}
                        {sub.autoScore && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            ({sub.autoScore.correct}/{sub.autoScore.total} correct)
                          </div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          style={{ marginRight: 6 }}
                          onClick={() => openGradeModal(sub)}
                        >
                          Review & Mark
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline btn-sm"
                          onClick={async () => {
                            if (!confirm('Delete this submission?')) return;
                            await deleteSubmission(sub.id);
                            loadData();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* TAB 4: ACCOUNTS & SETTINGS */}
      {activeTab === 'settings' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
          <div className="card card-pad">
            <h3 style={{ marginTop: 0, color: 'var(--navy)' }}>Teacher Invite Code</h3>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0 }}>
              New instructors must enter this code when registering a Teacher account. Students do not need an invite code.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setInviteMsg('');
                try {
                  const res = await updateTeacherInviteCode(inviteInput);
                  onInviteCodeChange?.(res.teacherInviteCode);
                  setInviteMsg('Teacher Invite Code updated successfully!');
                } catch (err) {
                  setInviteMsg(err.message);
                }
              }}
            >
              <div className="form-group">
                <label>Active Invite Code</label>
                <input className="form-control" value={inviteInput} onChange={(e) => setInviteInput(e.target.value)} required />
              </div>
              {inviteMsg && <p style={{ fontSize: 13, color: 'var(--teal)', fontWeight: 600 }}>{inviteMsg}</p>}
              <button type="submit" className="btn btn-primary btn-sm">Update Invite Code</button>
            </form>
          </div>

          <div className="card card-pad">
            <h3 style={{ marginTop: 0, color: 'var(--navy)' }}>Change My Password</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setPassMsg('');
                try {
                  await changeMyPassword(currentPassword, newPassword);
                  setCurrentPassword('');
                  setNewPassword('');
                  setPassMsg('Password changed successfully!');
                } catch (err) {
                  setPassMsg(err.message);
                }
              }}
            >
              <div className="form-group">
                <label>Current Password</label>
                <input type="password" className="form-control" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
              </div>
              <div className="form-group">
                <label>New Password (at least 6 characters)</label>
                <input type="password" className="form-control" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              </div>
              {passMsg && <p style={{ fontSize: 13, color: 'var(--teal)', fontWeight: 600 }}>{passMsg}</p>}
              <button type="submit" className="btn btn-primary btn-sm">Save New Password</button>
            </form>
          </div>

          <div className="card card-pad" style={{ gridColumn: '1 / -1' }}>
            <h3 style={{ margin: '0 0 6px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={18} /> Registered Accounts ({accounts.length})
            </h3>
            <p style={{ margin: '0 0 12px 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
              Passwords are stored using one-way <code>scrypt</code> encryption and cannot be viewed. If a student forgets their password, click <strong>Reset Password</strong> to set a new temporary password for them.
            </p>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Student ID</th>
                    <th>Joined</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((acc) => {
                    const accSubCount = submissions.filter((s) =>
                      matchesStudentEntry(s, { userId: acc.id, email: acc.email, name: acc.name })
                    ).length;
                    return (
                    <tr key={acc.id}>
                      <td><strong>{acc.name}</strong>{acc.id === user.id ? ' (You)' : ''}</td>
                      <td>{acc.email}</td>
                      <td>
                        <span className={`badge ${acc.role === 'teacher' ? 'badge-exam' : 'badge-practice'}`}>
                          {acc.role === 'teacher' ? 'Teacher' : 'Student'}
                        </span>
                      </td>
                      <td>{acc.studentCode || '—'}</td>
                      <td>{new Date(acc.createdAt).toLocaleDateString('en-GB')}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {(acc.role === 'student' || accSubCount > 0) && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            style={{ marginRight: 6 }}
                            onClick={() => {
                              setStudentFilter(acc.id);
                              setSkillFilter('all');
                              setSubStatusFilter('all');
                              setActiveTab('submissions');
                            }}
                          >
                            <Inbox size={13} /> Submissions ({accSubCount})
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          style={{ marginRight: acc.id !== user.id ? 6 : 0 }}
                          onClick={() => {
                            setResetTarget(acc);
                            setResetNewPass('');
                            setResetMsg('');
                          }}
                        >
                          <KeyRound size={13} /> Reset Password
                        </button>
                        {acc.id !== user.id && (
                          <button
                            type="button"
                            className="btn btn-danger-outline btn-sm"
                            onClick={async () => {
                              if (!confirm(`Delete account "${acc.name}" (${acc.email})?`)) return;
                              await deleteUserAccount(acc.id);
                              loadData();
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* RESET USER PASSWORD MODAL */}
      {resetTarget && (
        <div className="modal-backdrop" onClick={() => setResetTarget(null)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={18} /> Reset Account Password
              </h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setResetTarget(null)}>
                <X size={16} />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setResetMsg('');
                setResetting(true);
                try {
                  await resetUserPassword(resetTarget.id, resetNewPass);
                  setResetMsg(`Password reset for ${resetTarget.name}! Share the new password with them.`);
                  setResetNewPass('');
                } catch (err) {
                  setResetMsg(`Error: ${err.message}`);
                } finally {
                  setResetting(false);
                }
              }}
            >
              <div className="modal-body">
                <p style={{ marginTop: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
                  Setting a new password for <strong>{resetTarget.name}</strong> ({resetTarget.email}).
                </p>
                <div className="form-group">
                  <label>New Temporary Password (at least 6 characters)</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. ielts2026"
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    required
                    minLength={6}
                  />
                </div>
                {resetMsg && (
                  <div
                    className={`badge ${resetMsg.startsWith('Error:') ? 'badge-exam' : 'badge-practice'}`}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 6 }}
                  >
                    {resetMsg}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setResetTarget(null)}>
                  Close
                </button>
                <button type="submit" className="btn btn-primary" disabled={resetting}>
                  {resetting ? 'Resetting...' : 'Set New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TEST EDITOR MODAL */}
      {editorState && (
        <TestEditorModal
          initialTest={editorState.initialTest}
          defaultSkill={editorState.defaultSkill}
          defaultDisplayMode={editorState.defaultDisplayMode}
          openPdfImport={Boolean(editorState.openPdfImport)}
          groups={groups}
          onClose={() => setEditorState(null)}
          onSaved={() => {
            setEditorState(null);
            loadData();
          }}
        />
      )}

      {/* GRADING MODAL */}
      {gradingSub && (
        <div className="modal-backdrop">
          <div
            className="modal-box modal-xl"
            style={gradingSub.skill === 'writing' ? { maxWidth: 1320, width: '96vw' } : undefined}
          >
            <div className="modal-header">
              <h2>Marking: {gradingSub.studentName} — {gradingSub.testTitle}</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setGradingSub(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              {gradingSub.violations?.length > 0 && (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: 12, borderRadius: 8, marginBottom: 16 }}>
                  <strong style={{ color: '#991b1b', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <ShieldAlert size={16} /> Real Exam Violation Log ({gradingSub.violations.length})
                  </strong>
                  <ul style={{ margin: '6px 0 0 0', paddingLeft: 18, fontSize: 13, color: '#991b1b' }}>
                    {gradingSub.violations.map((v, idx) => (
                      <li key={idx}>{v.message} — {new Date(v.timestamp).toLocaleTimeString('en-GB')}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Speaking Take Notes + Audio */}
              {gradingSub.skill === 'speaking' && (
                <>
                  {(gradingSub.answers?.speakingNotes?.length > 0 || gradingSub.answers?.notes) && (
                    <div style={{ marginBottom: 18, padding: 14, background: '#fffdf5', border: '1px solid #fcd34d', borderRadius: 10 }}>
                      <h4 style={{ margin: '0 0 10px 0', color: '#92400e', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <NotebookPen size={16} /> Student Take Notes (Untimed)
                      </h4>
                      {Array.isArray(gradingSub.answers.speakingNotes) ? (
                        gradingSub.answers.speakingNotes.map((n, i) => (
                          <div key={i} style={{ marginBottom: 10, padding: 10, background: '#fff', borderRadius: 8, border: '1px solid #fde68a' }}>
                            <strong style={{ color: 'var(--navy)', fontSize: 13.5 }}>{n.partTitle}</strong>
                            <div style={{ whiteSpace: 'pre-wrap', marginTop: 4, fontSize: 13.5, lineHeight: 1.6 }}>{n.text}</div>
                          </div>
                        ))
                      ) : (
                        <div style={{ whiteSpace: 'pre-wrap', fontSize: 13.5 }}>{gradingSub.answers.notes}</div>
                      )}
                    </div>
                  )}

                  <div style={{ marginBottom: 18 }}>
                    <h4 style={{ margin: '0 0 10px 0', color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Volume2 size={16} /> Student Speaking Recordings
                    </h4>
                    {(gradingSub.recordings || []).length === 0 ? (
                      <p style={{ color: 'var(--text-muted)' }}>Student submitted notes only (no audio recordings attached).</p>
                    ) : (
                      gradingSub.recordings.map((r, i) => (
                        <div key={i} style={{ padding: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, marginBottom: 10 }}>
                          <div style={{ fontWeight: 700, marginBottom: 6 }}>
                            {r.partTitle} ({r.durationSeconds}s)
                          </div>
                          <audio controls src={r.audioUrl} style={{ width: '100%' }} />
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* Writing Prompt + Interactive Annotator */}
              {gradingSub.skill === 'writing' && (() => {
                const matchedTest = tests.find((t) => t.id === gradingSub.testId);
                const promptList =
                  gradingSub.resources?.writingPrompts?.length > 0
                    ? gradingSub.resources.writingPrompts
                    : matchedTest?.tasks || [];
                const pdfUrl =
                  gradingSub.resources?.questionPdfUrl ||
                  matchedTest?.directPdfUrl ||
                  matchedTest?.sourcePdfUrl ||
                  '';
                const isDirectPdfWriting =
                  (gradingSub.resources?.displayMode || matchedTest?.displayMode) === 'pdf_direct' && Boolean(pdfUrl);

                const taskIds = [];
                promptList.forEach((p) => {
                  if (p?.id && !taskIds.includes(p.id)) taskIds.push(p.id);
                });
                Object.keys(gradingSub.answers || {}).forEach((id) => {
                  if (!taskIds.includes(id)) taskIds.push(id);
                });

                const hasAnyPrompt =
                  isDirectPdfWriting || promptList.some((p) => Boolean(p?.prompt || p?.imageUrl));

                return (
                  <div style={{ marginBottom: 18 }}>
                    {hasAnyPrompt && (
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          marginBottom: 12,
                          padding: '8px 12px',
                          background: '#f1f5f9',
                          border: '1px solid #cbd5e1',
                          borderRadius: 8
                        }}
                      >
                        <strong style={{ fontSize: 13.5, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <FileText size={15} /> Writing Question Prompt Reference
                        </strong>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          {pdfUrl && (
                            <a
                              href={pdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-outline btn-sm"
                              style={{ textDecoration: 'none' }}
                            >
                              <ExternalLink size={13} /> Open PDF
                            </a>
                          )}
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setShowWritingPrompt((v) => !v)}
                          >
                            {showWritingPrompt ? <EyeOff size={13} /> : <Eye size={13} />}
                            {showWritingPrompt ? 'Hide Prompt' : 'Show Prompt'}
                          </button>
                        </div>
                      </div>
                    )}

                    {showWritingPrompt && isDirectPdfWriting && (
                      <div style={{ marginBottom: 16 }}>
                        <iframe
                          title="Writing Question PDF"
                          src={resolvePdfEmbedUrl(pdfUrl)}
                          style={{
                            width: '100%',
                            height: 400,
                            border: '1px solid #cbd5e1',
                            borderRadius: 8,
                            background: '#fff'
                          }}
                        />
                      </div>
                    )}

                    {taskIds.length === 0 ? (
                      <p style={{ color: 'var(--text-muted)' }}>No essay responses submitted.</p>
                    ) : (
                      taskIds.map((tId, i) => {
                        const promptObj = promptList.find((p) => p.id === tId);
                        const refObj = (gradingSub.sampleReferences || []).find((s) => s.id === tId);
                        const refTitle = promptObj?.title || refObj?.title || `Writing Task ${i + 1}`;
                        const text = (gradingSub.answers || {})[tId] ?? '';
                        const hasTaskPrompt = Boolean(promptObj?.prompt || promptObj?.imageUrl);

                        return (
                          <div key={tId} style={{ marginBottom: 20 }}>
                            {showWritingPrompt && hasTaskPrompt && (
                              <div
                                style={{
                                  background: '#f8fafc',
                                  border: '1px solid #cbd5e1',
                                  borderLeft: '4px solid var(--navy)',
                                  borderRadius: '0 8px 8px 0',
                                  padding: '12px 14px',
                                  marginBottom: 10
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    flexWrap: 'wrap',
                                    gap: 8,
                                    marginBottom: 8
                                  }}
                                >
                                  <strong style={{ color: 'var(--navy)', fontSize: 13.5 }}>
                                    {refTitle} — Prompt
                                  </strong>
                                  {(promptObj?.minWords || promptObj?.suggestedMinutes) && (
                                    <span className="badge badge-neutral">
                                      Min {promptObj.minWords || 150} words • {promptObj.suggestedMinutes || 20} mins
                                    </span>
                                  )}
                                </div>
                                <div
                                  style={{
                                    display: promptObj?.imageUrl ? 'grid' : 'block',
                                    gridTemplateColumns: promptObj?.imageUrl ? 'minmax(0, 1.35fr) minmax(220px, 1fr)' : undefined,
                                    gap: 14,
                                    alignItems: 'start'
                                  }}
                                >
                                  {promptObj?.prompt && (
                                    <div
                                      className="rich-content"
                                      style={{
                                        fontSize: 13.5,
                                        lineHeight: 1.65,
                                        color: '#1e293b',
                                        maxHeight: 260,
                                        overflowY: 'auto'
                                      }}
                                      dangerouslySetInnerHTML={{ __html: toRenderableRichHtml(promptObj.prompt) }}
                                    />
                                  )}
                                  {promptObj?.imageUrl && (
                                    <div
                                      style={{
                                        position: 'relative',
                                        border: '1px solid #cbd5e1',
                                        borderRadius: 8,
                                        overflow: 'hidden',
                                        background: '#fff',
                                        cursor: 'zoom-in'
                                      }}
                                      onClick={() => setZoomedPromptImg(resolveImageUrl(promptObj.imageUrl))}
                                    >
                                      <img
                                        src={resolveImageUrl(promptObj.imageUrl)}
                                        alt={`${refTitle} chart`}
                                        style={{ width: '100%', maxHeight: 240, objectFit: 'contain', display: 'block' }}
                                      />
                                      <span
                                        style={{
                                          position: 'absolute',
                                          right: 8,
                                          bottom: 8,
                                          background: 'rgba(15, 23, 42, 0.78)',
                                          color: '#fff',
                                          padding: '3px 7px',
                                          borderRadius: 5,
                                          fontSize: 11.5,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 4
                                        }}
                                      >
                                        <ZoomIn size={12} /> Zoom Chart
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                            <WritingAnnotator
                              title={refTitle}
                              essayText={String(text || '')}
                              annotations={gradeAnnotations[tId] || []}
                              editable={true}
                              onChange={(nextAnns) =>
                                setGradeAnnotations((prev) => ({
                                  ...prev,
                                  [tId]: nextAnns
                                }))
                              }
                            />

                            <div
                              style={{
                                marginTop: -8,
                                marginBottom: 12,
                                padding: '12px 14px',
                                background: '#f0fdfa',
                                border: '1px solid #99f6e4',
                                borderRadius: 8
                              }}
                            >
                              {(() => {
                                const taskNum = inferWritingTaskNumber(promptObj || refObj, tId, i);
                                const critDefs = getCriteriaDefsForTask(taskNum);
                                const tScore = gradeTaskScores[tId] || { band: '', criteria: { tr: '', cc: '', lr: '', gra: '' } };
                                const weightLabel = taskIds.length >= 2 ? (taskNum === 2 ? 'Weight: 2/3' : 'Weight: 1/3') : 'Single Task (100%)';
                                return (
                                  <>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                                      <strong style={{ fontSize: 13, color: '#0f766e' }}>
                                        Score — {refTitle}
                                      </strong>
                                      <span className="badge badge-practice" style={{ fontSize: 11.5 }}>
                                        {weightLabel}
                                      </span>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8, alignItems: 'end' }}>
                                      {critDefs.map((c) => (
                                        <div key={c.key} className="form-group" style={{ marginBottom: 0 }}>
                                          <label style={{ fontSize: 11.5 }}>{c.label}</label>
                                          <input
                                            type="number"
                                            min={0}
                                            max={9}
                                            step={0.5}
                                            className="form-control"
                                            style={{ background: '#fff' }}
                                            placeholder="0.0 – 9.0"
                                            value={tScore.criteria?.[c.key] ?? ''}
                                            onChange={(e) => handleWritingTaskCriterionChange(tId, c.key, e.target.value)}
                                          />
                                        </div>
                                      ))}
                                      <div className="form-group" style={{ marginBottom: 0 }}>
                                        <label style={{ fontSize: 11.5, color: 'var(--navy)', fontWeight: 800 }}>
                                          Task {taskNum} Band
                                        </label>
                                        <input
                                          type="number"
                                          min={0}
                                          max={9}
                                          step={0.5}
                                          className="form-control"
                                          style={{ background: '#fff', fontWeight: 800, borderColor: '#0f766e', color: 'var(--navy)' }}
                                          placeholder="Auto / Manual"
                                          value={tScore.band ?? ''}
                                          onChange={(e) => handleWritingTaskBandChange(tId, e.target.value)}
                                        />
                                      </div>
                                    </div>
                                  </>
                                );
                              })()}
                            </div>

                            <div
                              style={{
                                marginBottom: 12,
                                padding: '10px 14px',
                                background: '#eff6ff',
                                border: '1px solid #bfdbfe',
                                borderRadius: 8
                              }}
                            >
                              <label
                                style={{
                                  display: 'block',
                                  fontSize: 13,
                                  fontWeight: 700,
                                  color: '#1e3a8a',
                                  marginBottom: 6
                                }}
                              >
                                Overall Feedback — {refTitle}
                              </label>
                              <textarea
                                className="form-control"
                                rows={3}
                                style={{ background: '#fff' }}
                                placeholder={`Write overall feedback for ${refTitle} (strengths, key grammar/lexical issues, and next steps)...`}
                                value={gradeTaskFeedbacks[tId] || ''}
                                onChange={(e) =>
                                  setGradeTaskFeedbacks((prev) => ({
                                    ...prev,
                                    [tId]: e.target.value
                                  }))
                                }
                              />
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })()}

              {/* Listening / Reading Auto Score */}
              {gradingSub.autoScore && (
                <div style={{ marginBottom: 18 }}>
                  <h4 style={{ margin: '0 0 8px 0', color: 'var(--navy)' }}>
                    Auto-Graded Score: {gradingSub.autoScore.correct}/{gradingSub.autoScore.total} (Band {gradingSub.autoScore.band.toFixed(1)})
                  </h4>
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Q#</th>
                          <th>Student Answer</th>
                          <th>Correct Answer</th>
                          <th>Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {gradingSub.autoScore.details.map((d) => (
                          <tr key={d.questionId}>
                            <td>#{d.number}</td>
                            <td>{d.userAnswer || '(Blank)'}</td>
                            <td>{d.correctAnswer}</td>
                            <td>{d.isCorrect ? '✓ Correct' : '✗ Incorrect'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Teacher Scoring Form */}
              <form onSubmit={handleSaveGrade} style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                {gradingSub.skill === 'writing' && (() => {
                  const descs = getWritingTaskDescriptors(gradingSub);
                  const calc = computeOverallWritingBand(descs, gradeTaskScores);
                  return (
                    <div
                      style={{
                        marginBottom: 14,
                        padding: '12px 14px',
                        background: '#f8fafc',
                        border: '1.5px solid #cbd5e1',
                        borderRadius: 10
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)' }}>
                            Official IELTS Writing Overall Calculation
                          </div>
                          <div style={{ fontSize: 12.5, color: '#475569', marginTop: 3 }}>
                            {calc.formula}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          {!calc.isSingleTask && (
                            <>
                              <span className="badge badge-neutral" style={{ padding: '5px 10px' }}>
                                Task 1 (1/3): {calc.task1Band !== null ? `Band ${Number(calc.task1Band).toFixed(1)}` : '—'}
                              </span>
                              <span className="badge badge-neutral" style={{ padding: '5px 10px' }}>
                                Task 2 (2/3): {calc.task2Band !== null ? `Band ${Number(calc.task2Band).toFixed(1)}` : '—'}
                              </span>
                            </>
                          )}
                          {calc.overall !== null && (
                            <span
                              className="badge"
                              style={{ background: '#0f2942', color: '#fff', padding: '5px 12px', fontSize: 13 }}
                            >
                              Auto Overall: Band {calc.overall.toFixed(1)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="form-row">
                  <div className="form-group">
                    <label>Review Status</label>
                    <select className="form-control" value={gradeStatus} onChange={(e) => setGradeStatus(e.target.value)}>
                      <option value="graded">Graded (Band score optional)</option>
                      <option value="pending">Pending Review (save as draft)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Overall Band Score (optional, 0.0 – 9.0)</label>
                    <input
                      type="number"
                      min={0}
                      max={9}
                      step={0.5}
                      className="form-control"
                      placeholder="Leave blank if not assigning a Band"
                      value={gradeBand}
                      onChange={(e) => setGradeBand(e.target.value)}
                    />
                  </div>
                </div>
                {gradingSub.skill !== 'writing' && (
                  <div className="form-group">
                    <label>Overall Teacher Feedback</label>
                    <textarea
                      className="form-control"
                      rows={4}
                      placeholder="Comment on strengths, key grammar/lexical issues, and next steps for improvement..."
                      value={gradeFeedback}
                      onChange={(e) => setGradeFeedback(e.target.value)}
                    />
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  {gradingSub.skill === 'writing' ? (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        const descs = getWritingTaskDescriptors(gradingSub);
                        const sanitizedTaskScores = sanitizeTaskScoresForSave(gradeTaskScores, descs);
                        const previewSub = {
                          ...gradingSub,
                          teacherGrade: {
                            ...(gradingSub.teacherGrade || {}),
                            status: gradeStatus,
                            band: gradeBand !== '' ? Number(gradeBand) : null,
                            criteria: null,
                            taskScores: sanitizedTaskScores,
                            feedback: '',
                            taskFeedbacks: gradeTaskFeedbacks,
                            writingAnnotations: gradeAnnotations
                          }
                        };
                        exportSubmissionPdf(previewSub, { includeGrading: true });
                      }}
                    >
                      <FileDown size={15} /> Export Graded PDF
                    </button>
                  ) : (
                    <span />
                  )}
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" className="btn btn-outline" onClick={() => setGradingSub(null)}>
                      Close
                    </button>
                    <button type="submit" className="btn btn-primary" disabled={savingGrade}>
                      <Save size={15} /> {savingGrade ? 'Saving...' : 'Save Evaluation'}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      {/* ZOOMED WRITING PROMPT IMAGE LIGHTBOX */}
      {zoomedPromptImg && (
        <div className="modal-backdrop" style={{ zIndex: 1300 }} onClick={() => setZoomedPromptImg(null)}>
          <div style={{ maxWidth: '92vw', maxHeight: '92vh', background: '#fff', padding: 14, borderRadius: 12 }}>
            <img src={zoomedPromptImg} alt="Zoomed chart" style={{ maxWidth: '100%', maxHeight: '84vh', display: 'block' }} />
          </div>
        </div>
      )}
    </div>
  );
}
