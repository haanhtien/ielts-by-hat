import React, { useEffect, useState } from 'react';
import { GraduationCap, UserCheck, LogOut } from 'lucide-react';
import AuthScreen from './components/AuthScreen.jsx';
import StudentDashboard from './components/StudentDashboard.jsx';
import TeacherDashboard from './components/TeacherDashboard.jsx';
import IeltsTestRunner from './components/IeltsTestRunner.jsx';
import SpeakingTestRunner from './components/SpeakingTestRunner.jsx';
import SubmissionResultView from './components/SubmissionResultView.jsx';
import { fetchCurrentUser, getStoredToken, setStoredToken } from './api.js';

export default function App() {
  const [user, setUser] = useState(null);
  const [teacherInviteCode, setTeacherInviteCode] = useState('');
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [activeSession, setActiveSession] = useState(null); // { test, mode, timingOption }
  const [viewingSubmission, setViewingSubmission] = useState(null);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    fetchCurrentUser()
      .then((res) => {
        if (res?.user) {
          setUser(res.user);
          if (res.teacherInviteCode) setTeacherInviteCode(res.teacherInviteCode);
        } else {
          setStoredToken('');
        }
      })
      .catch(() => setStoredToken(''))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleAuthenticated = async (loggedInUser) => {
    setUser(loggedInUser);
    setViewingSubmission(null);
    setActiveSession(null);
    if (loggedInUser.role === 'teacher') {
      const me = await fetchCurrentUser();
      if (me?.teacherInviteCode) setTeacherInviteCode(me.teacherInviteCode);
    }
  };

  const handleLogout = () => {
    setStoredToken('');
    setUser(null);
    setViewingSubmission(null);
    setActiveSession(null);
  };

  // Fullscreen Test Runner Views
  if (user && activeSession) {
    const commonProps = {
      test: activeSession.test,
      mode: activeSession.mode,
      timingOption: activeSession.timingOption,
      studentName: user.name,
      studentCode: user.studentCode || '',
      onComplete: (submission) => {
        setActiveSession(null);
        setViewingSubmission(submission);
      },
      onExit: () => setActiveSession(null)
    };

    if (activeSession.test.skill === 'speaking') {
      return <SpeakingTestRunner {...commonProps} />;
    }
    return <IeltsTestRunner {...commonProps} />;
  }

  return (
    <div>
      {/* Top Global Navigation */}
      <nav className="app-navbar">
        <div className="brand" style={{ cursor: 'pointer' }} onClick={() => setViewingSubmission(null)}>
          <div className="brand-mark">HAT</div>
          <div>
            <div className="brand-title">IELTS by HAT</div>
            <div className="brand-sub">Official Mock Exam & Practice Platform</div>
          </div>
        </div>

        {user && (
          <div className="nav-actions">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span
                className="badge"
                style={{
                  background: user.role === 'teacher' ? '#c8102e' : '#0f766e',
                  color: '#fff',
                  padding: '5px 10px'
                }}
              >
                {user.role === 'teacher' ? <UserCheck size={13} /> : <GraduationCap size={13} />}
                {user.role === 'teacher' ? 'Teacher' : 'Student'}
              </span>
              <div style={{ textAlign: 'right', lineHeight: 1.25 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{user.name}</div>
                <div style={{ fontSize: 11, color: '#cbd5e1' }}>
                  {user.email}{user.studentCode ? ` • ${user.studentCode}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="cd-tool-btn"
                onClick={handleLogout}
                title="Sign Out"
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          </div>
        )}
      </nav>

      {/* Main Content */}
      {checkingAuth ? (
        <div className="container" style={{ textAlign: 'center', paddingTop: 60, color: 'var(--text-muted)' }}>
          Loading IELTS by HAT...
        </div>
      ) : !user ? (
        <AuthScreen onAuthenticated={handleAuthenticated} />
      ) : viewingSubmission ? (
        <SubmissionResultView
          submission={viewingSubmission}
          onBack={() => setViewingSubmission(null)}
        />
      ) : user.role === 'teacher' ? (
        <TeacherDashboard
          user={user}
          teacherInviteCode={teacherInviteCode}
          onInviteCodeChange={setTeacherInviteCode}
        />
      ) : (
        <StudentDashboard
          user={user}
          onStartTest={(session) => {
            setViewingSubmission(null);
            setActiveSession(session);
          }}
          onViewSubmission={(sub) => setViewingSubmission(sub)}
        />
      )}
    </div>
  );
}
