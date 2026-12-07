import React, { useState } from 'react';
import { GraduationCap, UserCheck, LogIn, UserPlus, KeyRound, ShieldCheck } from 'lucide-react';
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
              {tab === 'login' ? 'Sign in to your account' : 'Create your account'}
            </h1>
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
              Authentic Computer-Delivered IELTS Exam & Practice Platform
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {tab === 'register' && role === 'teacher' && (
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <KeyRound size={14} /> Teacher Invite Code (Default: <code>HAT2026</code>)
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

          {/* Quick Demo Credentials */}
          {tab === 'login' && (
            <div
              style={{
                marginTop: 18,
                padding: 12,
                background: '#f8fafc',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 12.5,
                color: '#475569'
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--navy)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 5 }}>
                <ShieldCheck size={14} /> Quick Demo Accounts:
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setEmail('teacher@ieltsbyhat.com');
                    setPassword('teacher123');
                  }}
                >
                  Fill Teacher Demo
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setEmail('student@ieltsbyhat.com');
                    setPassword('student123');
                  }}
                >
                  Fill Student Demo
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
