import React, { useState } from 'react';
import { GraduationCap, UserCheck, LogIn, UserPlus, KeyRound, BookOpen, ShieldCheck } from 'lucide-react';
import { loginAccount, registerAccount, setStoredToken } from '../api.js';

export default function AuthScreen({ onAuthenticated }) {
  const [tab, setTab] = useState('login'); // 'login' | 'register'
  const [role, setRole] = useState('student'); // 'student' | 'teacher'
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res =
        tab === 'login'
          ? await loginAccount({ email, password })
          : await registerAccount({ name, email, password, role, inviteCode });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: 'calc(100vh - 64px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ width: '100%', maxWidth: 480 }}>
        <div className="card card-pad" style={{ padding: 28 }}>
          <div style={{ textAlign: 'center', marginBottom: 22 }}>
            <div
              style={{
                display: 'inline-block',
                background: 'var(--crimson)',
                color: '#fff',
                fontWeight: 800,
                padding: '6px 14px',
                borderRadius: 8,
                letterSpacing: '0.06em',
                fontSize: 15,
                marginBottom: 10
              }}
            >
              IELTS by HAT
            </div>
            <h1 style={{ margin: '0 0 6px 0', fontSize: 22, color: 'var(--navy)' }}>
              {tab === 'login' ? 'Sign in to HAT Classroom' : 'Create your classroom account'}
            </h1>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
              Private Study & Practice Portal for HAT Students
            </p>
          </div>

          {/* Login / Register Toggle */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              background: '#f1f5f9',
              padding: 4,
              borderRadius: 10,
              gap: 4,
              marginBottom: 20
            }}
          >
            <button
              type="button"
              className={`btn btn-sm ${tab === 'login' ? 'btn-primary' : ''}`}
              style={tab !== 'login' ? { background: 'transparent', color: '#475569' } : undefined}
              onClick={() => {
                setTab('login');
                setError('');
              }}
            >
              <LogIn size={15} /> Sign In
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tab === 'register' ? 'btn-primary' : ''}`}
              style={tab !== 'register' ? { background: 'transparent', color: '#475569' } : undefined}
              onClick={() => {
                setTab('register');
                setError('');
              }}
            >
              <UserPlus size={15} /> Register
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            {tab === 'register' && (
              <>
                <div className="form-group">
                  <label>Account Type</label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => setRole('student')}
                      style={{
                        border: `2px solid ${role === 'student' ? '#0f766e' : '#dce3ec'}`,
                        background: role === 'student' ? '#f0fdfa' : '#fff',
                        borderRadius: 8,
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        fontWeight: 700,
                        fontSize: 13.5,
                        color: role === 'student' ? '#0f766e' : '#334155'
                      }}
                    >
                      <GraduationCap size={18} /> Student
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('teacher')}
                      style={{
                        border: `2px solid ${role === 'teacher' ? '#c8102e' : '#dce3ec'}`,
                        background: role === 'teacher' ? '#fef2f2' : '#fff',
                        borderRadius: 8,
                        padding: '10px 12px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        fontWeight: 700,
                        fontSize: 13.5,
                        color: role === 'teacher' ? '#c8102e' : '#334155'
                      }}
                    >
                      <UserCheck size={18} /> Teacher
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label>Full Name</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. Emily Tran"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            <div className="form-group">
              <label>Email Address</label>
              <input
                type="email"
                className="form-control"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label>Password</label>
              <input
                type="password"
                className="form-control"
                placeholder={tab === 'register' ? 'At least 6 characters' : 'Enter your password'}
                autoComplete={tab === 'register' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {tab === 'register' && role === 'teacher' && (
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <KeyRound size={14} /> Teacher Invite Code
                </label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Enter Teacher Invite Code"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                />
              </div>
            )}

            {error && (
              <div className="badge badge-exam" style={{ width: '100%', padding: '9px 12px', borderRadius: 8, marginBottom: 14 }}>
                {error}
              </div>
            )}

            <button
              type="submit"
              className={`btn ${tab === 'register' && role === 'teacher' ? 'btn-crimson' : 'btn-primary'}`}
              style={{ width: '100%', padding: '11px 16px', fontSize: 14.5 }}
              disabled={submitting}
            >
              {submitting
                ? 'Please wait...'
                : tab === 'login'
                  ? 'Sign In'
                  : `Create ${role === 'teacher' ? 'Teacher' : 'Student'} Account`}
            </button>
          </form>
        </div>

        {/* Private Classroom Info & Non-Affiliation Notice */}
        <div
          style={{
            marginTop: 14,
            padding: '14px 16px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            fontSize: 12.5,
            color: '#475569',
            lineHeight: 1.55
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: '#1e293b', marginBottom: 4 }}>
            <BookOpen size={14} color="#0f766e" /> About HAT Private Classroom
          </div>
          <p style={{ margin: '0 0 8px 0' }}>
            This is a private online study workspace created by HAT for enrolled English students to practice
            Listening, Reading, Writing, and Speaking assignments and receive teacher feedback.
          </p>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 11.5, color: '#64748b' }}>
            <ShieldCheck size={14} style={{ flexShrink: 0, marginTop: 1 }} color="#64748b" />
            <span>
              Independent educational portal — not affiliated with, endorsed by, or an official service of
              British Council, IDP Education, or Cambridge University Press &amp; Assessment.{' '}
              <a href="/privacy.html" style={{ color: '#0f766e', fontWeight: 600 }}>
                Privacy Policy
              </a>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
