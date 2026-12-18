import React, { useEffect, useMemo, useState } from 'react';
import {
  Headphones,
  BookOpen,
  PenTool,
  Mic,
  ShieldAlert,
  Sparkles,
  Clock,
  Infinity as InfinityIcon,
  Play,
  History,
  X,
  Maximize2,
  FileText,
  FolderKanban,
  Download,
  FileDown,
  KeyRound,
  Search,
  ArrowUpDown,
  CheckCircle2
} from 'lucide-react';
import { fetchTests, fetchSubmissions, fetchGroups, changeMyPassword } from '../api.js';
import {
  TEST_SORT_OPTIONS,
  filterAndSortTests,
  formatTestShortDate
} from '../utils/testSort.js';
import {
  downloadQuestionPaper,
  downloadListeningAudio,
  downloadListeningTranscript,
  exportSubmissionPdf
} from '../utils/exportPdf.js';

const SKILLS = [
  { id: 'listening', label: 'Listening', desc: 'CD-IELTS Audio & Notes', icon: Headphones },
  { id: 'reading', label: 'Reading', desc: 'Split-screen & Highlight', icon: BookOpen },
  { id: 'writing', label: 'Writing', desc: 'Tasks 1 & 2, Word Count', icon: PenTool },
  { id: 'speaking', label: 'Speaking', desc: 'Take Notes & Record Audio', icon: Mic }
];

function getSubmissionSummary(sub) {
  const band = sub?.teacherGrade?.band ?? sub?.autoScore?.band;
  const hasBand = band !== null && band !== undefined && band !== '';
  const status =
    sub?.teacherGrade?.status ||
    (sub?.autoScore || sub?.teacherGrade?.gradedAt || hasBand ? 'graded' : 'pending');
  const rawScore =
    sub?.autoScore && Number(sub.autoScore.total) > 0
      ? `${sub.autoScore.correct}/${sub.autoScore.total}`
      : '';
  return {
    status,
    band: hasBand ? Number(band) : null,
    rawScore
  };
}

export default function StudentDashboard({ user, onStartTest, onViewSubmission }) {
  const [activeSkill, setActiveSkill] = useState('listening'); // or 'history'
  const [activeCategory, setActiveCategory] = useState('exam'); // 'exam' | 'practice'
  const [activeGroupId, setActiveGroupId] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('name_asc');
  const [tests, setTests] = useState([]);
  const [groups, setGroups] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedTest, setSelectedTest] = useState(null);
  const [historyTestModal, setHistoryTestModal] = useState(null);
  const [practiceTiming, setPracticeTiming] = useState('exam_timer'); // 'exam_timer' | 'unlimited'
  const [downloadingKey, setDownloadingKey] = useState('');

  // Student change password modal state
  const [showPassModal, setShowPassModal] = useState(false);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [passErr, setPassErr] = useState('');
  const [passSuccess, setPassSuccess] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPassErr('');
    setPassSuccess('');
    if (newPass.length < 6) {
      setPassErr('New password must be at least 6 characters long.');
      return;
    }
    if (newPass !== confirmPass) {
      setPassErr('New password and confirmation do not match.');
      return;
    }
    setSavingPass(true);
    try {
      await changeMyPassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      setPassSuccess('Password updated successfully!');
    } catch (err) {
      setPassErr(err.message || 'Failed to update password.');
    } finally {
      setSavingPass(false);
    }
  };

  const handleDownloadAction = async (key, fn) => {
    setDownloadingKey(key);
    try {
      await fn();
    } catch (err) {
      alert(err?.message || 'Download failed. Please try again.');
    } finally {
      setDownloadingKey('');
    }
  };

  useEffect(() => {
    fetchGroups().then(setGroups).catch(() => {});
    fetchSubmissions().then(setHistory).catch(() => {});
  }, []);

  const submissionsByTestId = useMemo(() => {
    const map = new Map();
    const sorted = [...history].sort(
      (a, b) => Date.parse(b?.submittedAt || 0) - Date.parse(a?.submittedAt || 0)
    );
    for (const sub of sorted) {
      if (!sub?.testId) continue;
      if (!map.has(sub.testId)) map.set(sub.testId, []);
      map.get(sub.testId).push(sub);
    }
    return map;
  }, [history]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        if (activeSkill === 'history') {
          const subs = await fetchSubmissions();
          if (mounted) setHistory(subs);
        } else {
          const data = await fetchTests({ skill: activeSkill, category: activeCategory });
          if (mounted) setTests(data);
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (mounted) setLoading(false);
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [activeSkill, activeCategory]);

  const handleLaunchConfirmed = async () => {
    const testToRun = selectedTest;
    const modeToRun = activeCategory;
    const timingToRun = modeToRun === 'exam' ? 'exam_timer' : practiceTiming;

    if (modeToRun === 'exam' && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Guard prompts fullscreen if blocked
      }
    }

    setSelectedTest(null);
    onStartTest({ test: testToRun, mode: modeToRun, timingOption: timingToRun });
  };

  return (
    <div className="container">
      {/* Hero Banner */}
      <div className="hero-banner">
        <div>
          <h1>Welcome back, {user.name}</h1>
          <p>
            Choose a skill below to take a locked Real Exam simulation or Practice at your own pace on IELTS by HAT.
          </p>
        </div>

        <div className="student-profile-box">
          <div style={{ fontSize: 13 }}>
            <div><strong>Candidate:</strong> {user.name}</div>
            <div style={{ opacity: 0.85 }}>
              {user.email}{user.studentCode ? ` • ID: ${user.studentCode}` : ''}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              style={{
                marginTop: 8,
                background: 'rgba(255,255,255,0.16)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.32)',
                padding: '4px 10px',
                fontSize: 12
              }}
              onClick={() => {
                setCurPass('');
                setNewPass('');
                setConfirmPass('');
                setPassErr('');
                setPassSuccess('');
                setShowPassModal(true);
              }}
            >
              <KeyRound size={13} /> Change Password
            </button>
          </div>
        </div>
      </div>

      {/* 4 Skills Selector */}
      <div className="skill-grid">
        {SKILLS.map((sk) => {
          const Icon = sk.icon;
          const active = activeSkill === sk.id;
          return (
            <button
              key={sk.id}
              type="button"
              className={`skill-tab-card ${active ? 'active' : ''}`}
              onClick={() => setActiveSkill(sk.id)}
            >
              <div className="skill-icon-wrap">
                <Icon size={22} />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15.5, color: 'var(--navy)' }}>{sk.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>{sk.desc}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Section Title & History Toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, color: 'var(--navy)' }}>
          {activeSkill === 'history'
            ? 'My Submission History & Teacher Feedback'
            : `Select Mode for ${activeSkill.toUpperCase()}`}
        </h2>
        <button
          type="button"
          className={`btn btn-sm ${activeSkill === 'history' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSkill(activeSkill === 'history' ? 'listening' : 'history')}
        >
          <History size={15} /> {activeSkill === 'history' ? 'Back to Tests' : 'My History & Feedback'}
        </button>
      </div>

      {activeSkill === 'history' ? (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Test Title</th>
                <th>Mode</th>
                <th>Submitted</th>
                <th>Status / Band</th>
                <th style={{ textAlign: 'right' }}>Review</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>
                    You have not submitted any tests yet. Select a test to get started!
                  </td>
                </tr>
              ) : (
                history.map((sub) => {
                  const band = sub.teacherGrade?.band ?? sub.autoScore?.band;
                  const status =
                    sub.teacherGrade?.status ||
                    (sub.autoScore || sub.teacherGrade?.gradedAt || (band !== null && band !== undefined)
                      ? 'graded'
                      : 'pending');
                  return (
                    <tr key={sub.id}>
                      <td><span className="badge badge-neutral">{sub.skill.toUpperCase()}</span></td>
                      <td><strong>{sub.testTitle}</strong></td>
                      <td>
                        <span className={`badge ${sub.mode === 'exam' ? 'badge-exam' : 'badge-practice'}`}>
                          {sub.mode === 'exam' ? 'Real Exam' : 'Practice'}
                        </span>
                      </td>
                      <td>{new Date(sub.submittedAt).toLocaleString('en-GB')}</td>
                      <td>
                        {status === 'pending' ? (
                          <span className="badge badge-warn">Pending Review</span>
                        ) : band !== null && band !== undefined ? (
                          <strong style={{ color: 'var(--navy)' }}>Band {Number(band).toFixed(1)}</strong>
                        ) : (
                          <span className="badge badge-practice">Graded ✓</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {sub.skill === 'writing' && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            style={{ marginRight: 6 }}
                            disabled={downloadingKey === `sub-${sub.id}`}
                            title="Download Writing PDF Report"
                            onClick={() =>
                              handleDownloadAction(`sub-${sub.id}`, () =>
                                exportSubmissionPdf(sub, { includeGrading: status === 'graded' })
                              )
                            }
                          >
                            <FileDown size={13} /> {downloadingKey === `sub-${sub.id}` ? '...' : 'PDF'}
                          </button>
                        )}
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => onViewSubmission(sub)}>
                          View Results & Feedback
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {/* 2 Modes: Real Exam vs Practice */}
          <div className="mode-switcher">
            <button
              type="button"
              className={`mode-card exam ${activeCategory === 'exam' ? 'active' : ''}`}
              onClick={() => setActiveCategory('exam')}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  background: '#fee2e2',
                  color: '#c8102e',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <ShieldAlert size={22} />
              </div>
              <div>
                <h3 style={{ color: '#991b1b' }}>
                  Real Exam (Mock Test)
                  {activeCategory === 'exam' && <span className="badge badge-exam">Selected</span>}
                </h3>
                <p>
                  Official IELTS countdown timer, mandatory fullscreen, and tab-switch lockdown (auto-submits after 3 violations).
                </p>
              </div>
            </button>

            <button
              type="button"
              className={`mode-card practice ${activeCategory === 'practice' ? 'active' : ''}`}
              onClick={() => setActiveCategory('practice')}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 10,
                  background: '#ccfbf1',
                  color: '#0f766e',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0
                }}
              >
                <Sparkles size={22} />
              </div>
              <div>
                <h3 style={{ color: '#115e59' }}>
                  Practice Mode
                  {activeCategory === 'practice' && <span className="badge badge-practice">Selected</span>}
                </h3>
                <p>
                  Choose official exam timing or unlimited time. Replay Listening audio, re-record Speaking, and check answer keys immediately.
                </p>
              </div>
            </button>
          </div>

          {/* Group / Level Filter Pills */}
          {groups.length > 0 && (
            <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <FolderKanban size={15} /> Level / Group:
              </span>
              <button
                type="button"
                className={`btn btn-sm ${activeGroupId === 'all' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setActiveGroupId('all')}
              >
                All ({tests.length})
              </button>
              {groups.map((g) => {
                const cnt = tests.filter((t) => t.groupId === g.id).length;
                if (cnt === 0) return null;
                return (
                  <button
                    key={g.id}
                    type="button"
                    className={`btn btn-sm ${activeGroupId === g.id ? 'btn-primary' : 'btn-outline'}`}
                    style={
                      activeGroupId === g.id
                        ? { background: g.color || 'var(--navy)', borderColor: g.color || 'var(--navy)' }
                        : undefined
                    }
                    onClick={() => setActiveGroupId(g.id)}
                  >
                    {g.name} ({cnt})
                  </button>
                );
              })}
            </div>
          )}

          {/* Search & Sort Toolbar */}
          <div
            style={{
              display: 'flex',
              gap: 10,
              marginBottom: 18,
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between'
            }}
          >
            <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 460 }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: 11,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#64748b',
                  pointerEvents: 'none'
                }}
              />
              <input
                type="text"
                className="form-control"
                placeholder="Search tests by title or keyword..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ paddingLeft: 34, paddingRight: searchQuery ? 32 : 12, height: 38, fontSize: 13.5 }}
              />
              {searchQuery && (
                <button
                  type="button"
                  title="Clear search"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: 8,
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
                  <X size={15} />
                </button>
              )}
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ArrowUpDown size={15} color="#475569" />
              <select
                className="form-control"
                aria-label="Sort tests"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                style={{ width: 'auto', minWidth: 205, height: 38, padding: '6px 10px', fontSize: 13.5 }}
              >
                {TEST_SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Grouped Tests List */}
          {loading ? (
            <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
              Loading tests...
            </div>
          ) : tests.length === 0 ? (
            <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
              No tests available yet for <strong>{activeSkill.toUpperCase()} — {activeCategory === 'exam' ? 'Real Exam' : 'Practice'}</strong>.
            </div>
          ) : (
            (() => {
              const groupFiltered =
                activeGroupId === 'all' ? tests : tests.filter((t) => t.groupId === activeGroupId);
              const visibleTests = filterAndSortTests(groupFiltered, { searchQuery, sortBy, groups });

              if (visibleTests.length === 0) {
                return (
                  <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                    <div style={{ marginBottom: 10 }}>
                      No tests match <strong>&ldquo;{searchQuery.trim()}&rdquo;</strong>.
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveGroupId('all');
                      }}
                    >
                      Clear Search & Filter
                    </button>
                  </div>
                );
              }

              const sections = [];
              groups.forEach((g) => {
                const items = visibleTests.filter((t) => t.groupId === g.id);
                if (items.length > 0) sections.push({ id: g.id, name: g.name, description: g.description, color: g.color, items });
              });
              const ungrouped = visibleTests.filter((t) => !t.groupId || !groups.some((g) => g.id === t.groupId));
              if (ungrouped.length > 0) {
                sections.push({
                  id: 'ungrouped',
                  name: sections.length > 0 ? 'Other Tests' : 'Available Tests',
                  description: '',
                  color: '#475569',
                  items: ungrouped
                });
              }

              return sections.map((sec) => (
                <div key={sec.id} style={{ marginBottom: 24 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      marginBottom: 12,
                      paddingBottom: 6,
                      borderBottom: `2px solid ${sec.color || '#cbd5e1'}`
                    }}
                  >
                    <span style={{ width: 10, height: 10, borderRadius: '50%', background: sec.color || '#0f2942', display: 'inline-block' }} />
                    <h3 style={{ margin: 0, fontSize: 16.5, color: 'var(--navy)' }}>{sec.name}</h3>
                    {sec.description && <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>— {sec.description}</span>}
                  </div>

                  <div className="test-list">
                    {sec.items.map((test) => {
                      const isPdfDirect = test.displayMode === 'pdf_direct';
                      const shortDate = formatTestShortDate(test);
                      const testAttempts = submissionsByTestId.get(test.id) || [];
                      const latestAttempt = testAttempts[0] || null;
                      const latestSummary = latestAttempt ? getSubmissionSummary(latestAttempt) : null;
                      const detailLabel =
                        test.skill === 'writing'
                          ? (test.tasks || []).length === 1
                            ? `Task ${test.tasks[0]?.taskNumber || (/task\s*2/i.test(test.tasks[0]?.title || '') ? 2 : 1)} Only`
                            : 'Task 1 & Task 2'
                          : test.skill === 'speaking'
                            ? `${(test.speakingParts || []).length || 3} Parts (Notes & Audio)`
                            : isPdfDirect
                              ? `${(test.answerSheet || []).length} Qs (PDF)`
                              : `${(test.parts || []).reduce((acc, p) => acc + (p.questions || []).length, 0)} questions`;
                      return (
                        <div key={test.id} className="test-card">
                          <div>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'flex-start',
                                gap: 10,
                                marginBottom: 8
                              }}
                            >
                              <div className="test-meta" style={{ marginBottom: 0 }}>
                                <span className={`badge ${activeCategory === 'exam' ? 'badge-exam' : 'badge-practice'}`}>
                                  {activeCategory === 'exam' ? 'Real Exam' : 'Practice'}
                                </span>
                                {isPdfDirect && (
                                  <span className="badge badge-both">
                                    <FileText size={11} /> PDF Test
                                  </span>
                                )}
                                <span><Clock size={13} style={{ verticalAlign: 'middle' }} /> {test.durationMinutes} mins</span>
                                <span>• {detailLabel}</span>
                                {shortDate && <span style={{ color: '#64748b' }}>• {shortDate}</span>}
                              </div>

                              {latestSummary && (
                                <button
                                  type="button"
                                  onClick={() => setHistoryTestModal(test)}
                                  title={`Latest attempt: ${new Date(latestAttempt.submittedAt).toLocaleString('en-GB')} — Click to view history`}
                                  style={{
                                    flexShrink: 0,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'flex-end',
                                    padding: '4px 9px',
                                    borderRadius: 8,
                                    cursor: 'pointer',
                                    lineHeight: 1.2,
                                    border:
                                      latestSummary.status === 'pending'
                                        ? '1px solid #fcd34d'
                                        : '1px solid #99f6e4',
                                    background:
                                      latestSummary.status === 'pending' ? '#fffbeb' : '#f0fdfa',
                                    color:
                                      latestSummary.status === 'pending' ? '#b45309' : '#0f766e'
                                  }}
                                >
                                  <span
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: 12,
                                      fontWeight: 800,
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    <CheckCircle2 size={13} />
                                    {latestSummary.status === 'pending'
                                      ? 'Submitted'
                                      : latestSummary.band !== null
                                        ? `Band ${latestSummary.band.toFixed(1)}`
                                        : 'Graded'}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: 10.5,
                                      fontWeight: 600,
                                      opacity: 0.85,
                                      marginTop: 2,
                                      whiteSpace: 'nowrap'
                                    }}
                                  >
                                    {latestSummary.status === 'pending'
                                      ? 'Pending review'
                                      : latestSummary.rawScore
                                        ? `${latestSummary.rawScore} • Latest`
                                        : 'Latest score'}
                                  </span>
                                </button>
                              )}
                            </div>
                            <h4>{test.title}</h4>
                            <p>{test.description || 'Official IELTS format assessment.'}</p>
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <button
                              type="button"
                              className={`btn ${activeCategory === 'exam' ? 'btn-crimson' : 'btn-teal'}`}
                              style={{ width: '100%' }}
                              onClick={() => {
                                setPracticeTiming('exam_timer');
                                setSelectedTest(test);
                              }}
                            >
                              <Play size={15} />
                              {activeCategory === 'exam' ? 'Enter Real Exam Room' : 'Start Practice'}
                            </button>

                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              style={{
                                width: '100%',
                                ...(testAttempts.length > 0
                                  ? {
                                      background: '#f8fafc',
                                      borderColor: '#cbd5e1',
                                      color: 'var(--navy)',
                                      fontWeight: 600
                                    }
                                  : { color: '#64748b' })
                              }}
                              onClick={() => setHistoryTestModal(test)}
                            >
                              <History size={13} /> Attempt History ({testAttempts.length})
                            </button>

                            {activeCategory === 'practice' && (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  style={{ flex: 1, minWidth: 110 }}
                                  disabled={Boolean(downloadingKey)}
                                  onClick={() =>
                                    handleDownloadAction(`paper-${test.id}`, () => downloadQuestionPaper(test))
                                  }
                                >
                                  <Download size={13} />{' '}
                                  {downloadingKey === `paper-${test.id}` ? 'Preparing...' : 'Download Paper'}
                                </button>

                                {test.skill === 'listening' && test.audioUrl && (
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    disabled={Boolean(downloadingKey)}
                                    onClick={() =>
                                      handleDownloadAction(`audio-${test.id}`, () =>
                                        downloadListeningAudio(test.audioUrl, test.title)
                                      )
                                    }
                                  >
                                    <Headphones size={13} />{' '}
                                    {downloadingKey === `audio-${test.id}` ? '...' : 'Audio'}
                                  </button>
                                )}

                                {test.skill === 'listening' && (test.transcriptUrl || test.transcript) && (
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    disabled={Boolean(downloadingKey)}
                                    onClick={() =>
                                      handleDownloadAction(`tr-${test.id}`, () =>
                                        downloadListeningTranscript({
                                          transcriptUrl: test.transcriptUrl,
                                          transcriptFileName: test.transcriptFileName,
                                          transcriptText: test.transcript,
                                          testTitle: test.title
                                        })
                                      )
                                    }
                                  >
                                    <FileText size={13} />{' '}
                                    {downloadingKey === `tr-${test.id}` ? '...' : 'Transcript'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ));
            })()
          )}
        </>
      )}

      {/* CHANGE PASSWORD MODAL */}
      {showPassModal && (
        <div className="modal-backdrop" onClick={() => setShowPassModal(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={18} /> Change Password
              </h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowPassModal(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleChangePassword}>
              <div className="modal-body">
                <div className="form-group">
                  <label>Current Password</label>
                  <input
                    type="password"
                    className="form-control"
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>New Password (at least 6 characters)</label>
                  <input
                    type="password"
                    className="form-control"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Confirm New Password</label>
                  <input
                    type="password"
                    className="form-control"
                    value={confirmPass}
                    onChange={(e) => setConfirmPass(e.target.value)}
                    required
                  />
                </div>
                {passErr && (
                  <div className="badge badge-exam" style={{ width: '100%', padding: '8px 10px', borderRadius: 6 }}>
                    {passErr}
                  </div>
                )}
                {passSuccess && (
                  <div className="badge badge-practice" style={{ width: '100%', padding: '8px 10px', borderRadius: 6 }}>
                    ✓ {passSuccess}
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setShowPassModal(false)}>
                  Close
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingPass}>
                  {savingPass ? 'Saving...' : 'Save New Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PER-TEST ATTEMPT HISTORY MODAL */}
      {historyTestModal && (() => {
        const attempts = submissionsByTestId.get(historyTestModal.id) || [];
        return (
          <div className="modal-backdrop" onClick={() => setHistoryTestModal(null)}>
            <div className="modal-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 720 }}>
              <div className="modal-header">
                <div>
                  <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0 }}>
                    <History size={18} /> Attempt History
                  </h2>
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                    <strong>{historyTestModal.title}</strong> • {attempts.length} attempt{attempts.length === 1 ? '' : 's'}
                  </div>
                </div>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setHistoryTestModal(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
                {attempts.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '26px 12px', color: 'var(--text-muted)' }}>
                    <p style={{ margin: '0 0 14px 0', fontSize: 14 }}>
                      You have not completed this test yet.
                    </p>
                    <button
                      type="button"
                      className={`btn ${activeCategory === 'exam' ? 'btn-crimson' : 'btn-teal'}`}
                      onClick={() => {
                        const target = historyTestModal;
                        setHistoryTestModal(null);
                        setPracticeTiming('exam_timer');
                        setSelectedTest(target);
                      }}
                    >
                      <Play size={15} /> {activeCategory === 'exam' ? 'Enter Real Exam Room' : 'Start Practice'}
                    </button>
                  </div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Mode</th>
                          <th>Submitted</th>
                          <th>Score / Status</th>
                          <th style={{ textAlign: 'right' }}>Review</th>
                        </tr>
                      </thead>
                      <tbody>
                        {attempts.map((sub, idx) => {
                          const summary = getSubmissionSummary(sub);
                          const attemptNum = attempts.length - idx;
                          return (
                            <tr key={sub.id}>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                <strong>#{attemptNum}</strong>
                                {idx === 0 && (
                                  <span
                                    className="badge badge-practice"
                                    style={{ marginLeft: 6, fontSize: 10.5, padding: '2px 6px' }}
                                  >
                                    Latest
                                  </span>
                                )}
                              </td>
                              <td>
                                <span className={`badge ${sub.mode === 'exam' ? 'badge-exam' : 'badge-practice'}`}>
                                  {sub.mode === 'exam' ? 'Real Exam' : 'Practice'}
                                </span>
                              </td>
                              <td style={{ whiteSpace: 'nowrap', fontSize: 13 }}>
                                {new Date(sub.submittedAt).toLocaleString('en-GB')}
                              </td>
                              <td style={{ whiteSpace: 'nowrap' }}>
                                {summary.status === 'pending' ? (
                                  <span className="badge badge-warn">Pending Review</span>
                                ) : summary.band !== null ? (
                                  <div>
                                    <strong style={{ color: 'var(--navy)' }}>Band {summary.band.toFixed(1)}</strong>
                                    {summary.rawScore && (
                                      <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 6 }}>
                                        ({summary.rawScore})
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="badge badge-practice">Graded ✓</span>
                                )}
                              </td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {sub.skill === 'writing' && (
                                  <button
                                    type="button"
                                    className="btn btn-outline btn-sm"
                                    style={{ marginRight: 6 }}
                                    disabled={downloadingKey === `sub-${sub.id}`}
                                    title="Download Writing PDF Report"
                                    onClick={() =>
                                      handleDownloadAction(`sub-${sub.id}`, () =>
                                        exportSubmissionPdf(sub, { includeGrading: summary.status === 'graded' })
                                      )
                                    }
                                  >
                                    <FileDown size={13} /> {downloadingKey === `sub-${sub.id}` ? '...' : 'PDF'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => {
                                    setHistoryTestModal(null);
                                    onViewSubmission(sub);
                                  }}
                                >
                                  View Results
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline" onClick={() => setHistoryTestModal(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* PRE-START MODAL */}
      {selectedTest && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <div className="modal-header">
              <h2>{activeCategory === 'exam' ? 'Real Exam Regulations' : 'Practice Timing Options'}</h2>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setSelectedTest(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ marginBottom: 14 }}>
                <strong style={{ color: 'var(--navy)', fontSize: 15.5 }}>{selectedTest.title}</strong>
                <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
                  Candidate: <strong>{user.name}</strong> • Official duration: <strong>{selectedTest.durationMinutes} mins</strong>
                </div>
              </div>

              {activeCategory === 'exam' ? (
                <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: 16, fontSize: 13.5, lineHeight: 1.65, color: '#7f1d1d' }}>
                  <strong>Mandatory Real Exam Rules:</strong>
                  <ul style={{ margin: '8px 0 0 0', paddingLeft: 18 }}>
                    <li>This exam launches in <strong>Fullscreen Mode</strong> with an official <strong>{selectedTest.durationMinutes}-minute</strong> countdown.</li>
                    <li><strong>Do not switch browser tabs, open other apps, or exit fullscreen.</strong> Violations are logged for your teacher; reaching 3 violations triggers <strong>automatic submission</strong>.</li>
                    {selectedTest.skill === 'listening' && <li>Listening audio plays <strong>once only</strong> without pause or rewind.</li>}
                    {selectedTest.skill === 'writing' && <li>Browser spellcheck is disabled just like official CD-IELTS.</li>}
                    {selectedTest.skill === 'speaking' && <li>Each Speaking part allows 1 recording take only (Take Note phase is untimed).</li>}
                  </ul>
                </div>
              ) : (
                <div>
                  <p style={{ margin: '0 0 8px 0', fontSize: 14, fontWeight: 600, color: 'var(--navy)' }}>
                    Choose your timing preference:
                  </p>
                  <div className="timing-choice-grid">
                    <button
                      type="button"
                      className={`timing-choice ${practiceTiming === 'exam_timer' ? 'selected' : ''}`}
                      onClick={() => setPracticeTiming('exam_timer')}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--navy)', marginBottom: 4 }}>
                        <Clock size={17} color="#0f766e" /> Official Exam Timer
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        Countdown of {selectedTest.durationMinutes} minutes to practice real exam pacing.
                      </div>
                    </button>

                    <button
                      type="button"
                      className={`timing-choice ${practiceTiming === 'unlimited' ? 'selected' : ''}`}
                      onClick={() => setPracticeTiming('unlimited')}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--navy)', marginBottom: 4 }}>
                        <InfinityIcon size={17} color="#0f766e" /> Unlimited Time
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                        Practice comfortably with no countdown and no automatic submission.
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-outline" onClick={() => setSelectedTest(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={`btn ${activeCategory === 'exam' ? 'btn-crimson' : 'btn-teal'}`}
                onClick={handleLaunchConfirmed}
              >
                {activeCategory === 'exam' ? (
                  <>
                    <Maximize2 size={15} /> Start Real Exam (Fullscreen)
                  </>
                ) : (
                  <>
                    <Play size={15} /> Start Practice
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
