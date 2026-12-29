import React, { useState } from 'react';
import './index.css';
import { apiRequest } from './api/client';

const WaveLogo = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 10v3" /><path d="M6 6v11" /><path d="M10 3v18" /><path d="M14 8v7" /><path d="M18 5v13" /><path d="M22 10v3" />
  </svg>
);

const MicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </svg>
);

const StopIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="6" y="6" width="12" height="12" rx="2" />
  </svg>
);

const AudioIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
  </svg>
);

const DEPARTMENTS = [
  'Software Engineering',
  'Computer Science',
  'Artificial Intelligence & Data Science',
  'Cyber Security',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Business Administration (BBA)',
  'Accounting & Finance',
];

export default function App() {
  const [student, setStudent] = useState(null);
  const [session, setSession] = useState(null);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [category, setCategory] = useState('DSA');
  const [difficulty, setDifficulty] = useState('JUNIOR');
  const [answerText, setAnswerText] = useState('');
  const [loading, setLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recognition, setRecognition] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [isCompleted, setIsCompleted] = useState(false);
  const [finalReport, setFinalReport] = useState(null);
  const [error, setError] = useState('');

  const speakQuestion = (text) => {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.0;
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const startInterview = async (studentProfile = student) => {
    setLoading(true);
    setError('');
    setEvaluation(null);
    setIsCompleted(false);
    setFinalReport(null);
    try {
      const data = await apiRequest('/api/v1/interviews', {
        method: 'POST',
        body: {
          category,
          difficulty,
          ...(studentProfile?.department ? { department: studentProfile.department } : {}),
        },
      });
      setSession(data);
      setCurrentQuestion(data.current_question);
      speakQuestion(data.current_question.question_text);
    } catch (err) {
      setError(err.message || 'Server connection error');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const formData = new FormData(event.currentTarget);
      let studentProfile = null;
      try {
        const regData = await apiRequest('/api/v1/auth/register', {
          method: 'POST',
          body: {
            full_name: formData.get('full_name'),
            roll_number: formData.get('roll_number'),
            email: formData.get('email'),
            password: formData.get('password'),
            department: formData.get('department'),
          },
        });
        studentProfile = regData.student || null;
      } catch (regErr) {
        if (regErr.status === 409 && regErr.data?.detail?.code === 'email_exists') {
          try {
            studentProfile = await apiRequest('/api/v1/auth/login', {
              method: 'POST',
              body: {
                email: formData.get('email'),
                password: formData.get('password'),
              },
            });
          } catch {
            throw new Error('This email is already registered. Enter the existing password or use a different email.');
          }
        } else {
          throw regErr;
        }
      }
      setStudent(studentProfile);
      await startInterview(studentProfile);
    } catch (err) {
      setError(err.message || 'Registration failed. Check that FastAPI is running on port 8000.');
    } finally {
      setLoading(false);
    }
  };

  const submitAnswer = async () => {
    if (!answerText.trim()) return;
    if (isRecording && recognition) {
      recognition.stop();
      setIsRecording(false);
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/v1/interviews/evaluate', {
        method: 'POST',
        body: {
          interview_id: session.interview_id,
          turn_number: currentQuestion.sequence_order,
          question: currentQuestion.question_text,
          answer: answerText,
        },
        timeoutMs: 30000,
      });
      setEvaluation(data.evaluation);

      if (data.is_final_turn) {
        setIsCompleted(true);
        loadFinalReport(session.interview_id);
      } else {
        setSession((prev) => ({ ...prev, current_turn: data.current_turn }));
        setCurrentQuestion(data.next_question);
      }
    } catch (err) {
      setError(err.message || 'Failed to submit response');
    } finally {
      setLoading(false);
    }
  };

  const loadFinalReport = async (interviewId) => {
    try {
      const report = await apiRequest(`/api/v1/interviews/${interviewId}/report`);
      setFinalReport(report);
    } catch (err) {
      console.error('Error fetching report:', err);
    }
  };

  const proceedToNextTurn = () => {
    setEvaluation(null);
    setAnswerText('');
    if (currentQuestion?.question_text) {
      speakQuestion(currentQuestion.question_text);
    }
  };

  const toggleRecording = () => {
    if (isRecording) {
      if (recognition) recognition.stop();
      setIsRecording(false);
      return;
    }

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice capture requires Chrome or Edge. You can type your response below.');
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (event) => {
      let transcript = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setAnswerText((prev) => (prev ? prev + ' ' : '') + transcript);
    };

    rec.onerror = () => setIsRecording(false);
    rec.onend = () => setIsRecording(false);

    rec.start();
    setRecognition(rec);
    setIsRecording(true);
  };

  const turnNum = currentQuestion?.sequence_order || 1;
  const totalTurns = session?.total_questions || 5;
  const pct = Math.round((turnNum / totalTurns) * 100);

  return (
    <div className="studio-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-icon">
            <WaveLogo />
          </div>
          <div>
            <div className="brand-name">OmniVoice Studio</div>
            <div className="brand-tag">Autonomous AI Technical Screening</div>
          </div>
        </div>
        <div className="live-badge">
          <span className="live-dot" />
          Gemini 2.5 Active
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      {/* Screen 1: Setup */}
      {!session ? (
        <div className="panel">
          <div className="panel-hero">
            <h2>Register for Your Technical Assessment</h2>
            <p>
              Create your student profile and choose an interview track to begin.
            </p>
          </div>

          <form onSubmit={handleRegister}>
          <div className="config-grid">
            <div className="field-card">
              <label className="field-label" htmlFor="full_name">Full Name</label>
              <input className="registration-input" id="full_name" name="full_name" placeholder="Full Name" required />
            </div>

            <div className="field-card">
              <label className="field-label" htmlFor="roll_number">Roll Number</label>
              <input className="registration-input" id="roll_number" name="roll_number" placeholder="e.g., 24-ST-30" required />
            </div>

            <div className="field-card">
              <label className="field-label" htmlFor="email">Student Email</label>
              <input className="registration-input" id="email" name="email" type="email" placeholder="Student Email" required />
            </div>

            <div className="field-card">
              <label className="field-label" htmlFor="password">Password</label>
              <input className="registration-input" id="password" name="password" type="password" minLength={6} placeholder="Password (min 6 characters)" required />
            </div>

            <div className="field-card">
              <label className="field-label" htmlFor="department">Department</label>
              <select className="custom-select" id="department" name="department" defaultValue="" required>
                <option value="" disabled>Select Your Department</option>
                {DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>{dept}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="config-grid">
            <div className="field-card">
              <label className="field-label" htmlFor="category">Assessment Track</label>
              <select
                className="custom-select"
                id="category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="DSA">Data Structures & Algorithms</option>
                <option value="SYSTEM_DESIGN">Distributed System Design</option>
                <option value="BEHAVIORAL_HR">Engineering Leadership & Behavioral</option>
              </select>
            </div>

            <div className="field-card">
              <label className="field-label" htmlFor="difficulty">Target Role Level</label>
              <select
                className="custom-select"
                id="difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
              >
                <option value="JUNIOR">Junior Software Engineer</option>
                <option value="MID">Mid-Level Software Engineer</option>
                <option value="SENIOR">Senior / Staff Engineer</option>
              </select>
            </div>
          </div>

          <div style={{ textAlign: 'center' }}>
            <button className="btn-action btn-glow" type="submit" disabled={loading}>
              {loading ? 'Registering & Starting Interview...' : 'Register & Continue to Interview'}
            </button>
          </div>
          </form>
        </div>
      ) : isCompleted ? (
        /* Screen 3: Final Scorecard */
        <div className="panel">
          <div className="panel-hero" style={{ marginBottom: '24px' }}>
            <h2>Assessment Completed</h2>
            <p>Session transcript and evaluation metrics have been recorded to Supabase.</p>
          </div>

          {finalReport && (
            <>
              <div className="summary-hero">
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#a5b4fc', letterSpacing: '0.08em' }}>
                    AGGREGATE RUBRIC SCORE
                  </div>
                  <div style={{ fontSize: '14px', color: 'var(--text-muted)', marginTop: '4px' }}>
                    {finalReport.session.category} • {finalReport.session.difficulty}
                  </div>
                </div>
                <div style={{ fontSize: '36px', fontWeight: 800, color: '#fff' }}>
                  {finalReport.session.average_score}
                  <span style={{ fontSize: '16px', color: 'var(--text-muted)', fontWeight: 500 }}> / 100</span>
                </div>
              </div>

              {finalReport.transcript.map((t) => (
                <div key={t.id} className="turn-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '10px' }}>
                    <strong style={{ fontSize: '15.5px', color: '#fff' }}>
                      Q{t.turn_number}. {t.question_text}
                    </strong>
                    <span className="chip">{t.score}/100</span>
                  </div>
                  <p style={{ fontSize: '14px', color: 'var(--text-muted)', marginBottom: '8px' }}>
                    <strong style={{ color: '#cbd5e1' }}>Response:</strong> "{t.candidate_answer}"
                  </p>
                  <p style={{ fontSize: '13.5px', color: 'var(--emerald)', marginBottom: '4px' }}>
                    <strong>Strengths:</strong> {t.strengths}
                  </p>
                  <p style={{ fontSize: '13.5px', color: 'var(--amber)' }}>
                    <strong>Improvements:</strong> {t.improvements}
                  </p>
                </div>
              ))}
            </>
          )}

          <div style={{ textAlign: 'center', marginTop: '24px' }}>
            <button
              className="btn-action btn-glow"
              onClick={() => {
                window.speechSynthesis?.cancel();
                setSession(null);
              }}
            >
              Start Another Assessment
            </button>
          </div>
        </div>
      ) : (
        /* Screen 2: Active Interview */
        <div className="panel">
          <div className="session-bar">
            <span>QUESTION {turnNum} OF {totalTurns}</span>
            <span>{pct}% COMPLETE</span>
          </div>
          <div className="track-bar">
            <div className="track-fill" style={{ width: `${pct}%` }} />
          </div>

          <div className="ai-prompt-card">
            <div className="ai-prompt-top">
              <span className="chip">{session.category} • {session.difficulty}</span>
              <button
                className="btn-action btn-ghost"
                style={{ padding: '7px 14px', fontSize: '12.5px' }}
                onClick={() => speakQuestion(currentQuestion?.question_text)}
              >
                <AudioIcon /> Listen Again
              </button>
            </div>
            <div className="ai-prompt-body">{currentQuestion?.question_text}</div>
          </div>

          {evaluation ? (
            <div className="rubric-card">
              <div className="rubric-top">
                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--emerald)', letterSpacing: '0.06em' }}>
                    TURN EVALUATION
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 700, color: '#fff' }}>AI Rubric Feedback</div>
                </div>
                <div className="score-pill">{evaluation.score} / 100</div>
              </div>

              <div className="rubric-grid">
                <div className="rubric-item">
                  <span>Technical Accuracy</span>
                  {evaluation.technical_accuracy}
                </div>
                <div className="rubric-item">
                  <span>Demonstrated Strengths</span>
                  {evaluation.strengths}
                </div>
                <div className="rubric-item">
                  <span>Optimization & Improvements</span>
                  {evaluation.improvements}
                </div>
              </div>

              <button className="btn-action btn-emerald" onClick={proceedToNextTurn}>
                Proceed to Next Question →
              </button>
            </div>
          ) : (
            <div>
              <label className="field-label">Your Technical Answer</label>
              <textarea
                className="response-box"
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Click 'Record Voice' to speak your answer, or type your explanation directly..."
              />

              <div className="controls-row">
                <button
                  className={`btn-action ${isRecording ? 'btn-mic-active' : 'btn-ghost'}`}
                  onClick={toggleRecording}
                >
                  {isRecording ? <StopIcon /> : <MicIcon />}
                  {isRecording ? 'Stop Recording' : 'Record Voice'}
                </button>

                <button
                  className="btn-action btn-emerald"
                  onClick={submitAnswer}
                  disabled={!answerText.trim() || loading}
                >
                  {loading ? 'Evaluating Answer...' : 'Submit Response →'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}