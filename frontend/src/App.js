import React, { useState, useRef, useEffect } from "react";

const SYMPTOMS = [
  "fever", "headache", "cough", "fatigue", "nausea",
  "sore throat", "chest pain", "shortness of breath",
  "muscle pain", "dizziness", "rash", "joint pain",
  "vomiting", "diarrhea", "loss of appetite"
];

const SYMPTOM_ICONS = {
  "fever": "🌡️", "headache": "🧠", "cough": "😮‍💨", "fatigue": "😴",
  "nausea": "🤢", "sore throat": "🗣️", "chest pain": "💔",
  "shortness of breath": "🫁", "muscle pain": "💪", "dizziness": "😵",
  "rash": "🔴", "joint pain": "🦴", "vomiting": "🤮",
  "diarrhea": "🚽", "loss of appetite": "🍽️"
};

const SEVERITY_COLOR = (prob) => {
  if (prob >= 60) return "#ef4444";
  if (prob >= 35) return "#f59e0b";
  return "#22c55e";
};

const SEVERITY_LABEL = (prob) => {
  if (prob >= 60) return "High";
  if (prob >= 35) return "Moderate";
  return "Low";
};

// Detect if the user is asking to run a symptom diagnosis
// (as opposed to asking a general medical question)
const isSymptomDiagnosisRequest = (text) => {
  const lower = text.toLowerCase();
  const diagnosisKeywords = [
    "diagnose", "diagnosis", "what disease", "what condition",
    "what do i have", "what illness", "predict", "analyze my symptoms",
    "check symptoms", "symptom check", "run analysis"
  ];
  return diagnosisKeywords.some(k => lower.includes(k));
};

// Detect if the message contains known symptoms to trigger ML diagnosis
const extractSymptoms = (text) => {
  return SYMPTOMS.filter(s => text.toLowerCase().includes(s));
};

function App() {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([
    {
      type: "bot",
      text: "Hello! I'm MediLink, your AI health assistant. 👋\n\nI can help you with:\n• **Medical questions** — diseases, medications, treatments\n• **Symptom diagnosis** — select symptoms and I'll analyze them\n• **Health advice** — diet, wellness, prevention\n\nHow can I help you today?",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }
  ]);
  const [chatHistory, setChatHistory] = useState([]); // for Claude API multi-turn
  const [symptoms, setSymptoms] = useState([]);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const chatRef = useRef(null);

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const addMessage = (type, text) => {
    const msg = {
      type, text,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };
    setMessages(prev => [...prev, msg]);
    return msg;
  };

  const toggleSymptom = (symptom) => {
    setSymptoms(prev =>
      prev.includes(symptom) ? prev.filter(s => s !== symptom) : [...prev, symptom]
    );
  };

  // ── Route 1: Claude API for general chat / medical Q&A ──
  const sendToClaude = async (userMessage) => {
    const newHistory = [...chatHistory, { role: "user", content: userMessage }];

    try {
      const res = await fetch("http://localhost:5000/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMessage, history: chatHistory })
      });

      const data = await res.json();

      if (data.success) {
        addMessage("bot", data.reply);
        // Update history with assistant reply for next turn
        setChatHistory([...newHistory, { role: "assistant", content: data.reply }]);
      } else {
        addMessage("bot", `⚠️ ${data.error || "Something went wrong. Please try again."}`);
      }
    } catch (err) {
      addMessage("bot", "🔌 Cannot connect to the server. Make sure the backend is running on port 5000.");
    }
  };

  // ── Route 2: ML Model for symptom → disease prediction ──
  const runDiagnosis = async (symptomsToSend) => {
    if (symptomsToSend.length === 0) {
      addMessage("bot", "⚠️ Please select or describe at least one symptom to run a diagnosis.");
      return;
    }

    setResults([]);

    try {
      const res = await fetch("http://localhost:5000/diagnose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symptoms: symptomsToSend })
      });

      const data = await res.json();

      if (data.success && data.predictions?.length > 0) {
        setResults(data.predictions);
        addMessage("bot", `✅ Diagnosis complete for: **${symptomsToSend.join(", ")}**.\n\nHere are the top possible conditions based on your symptoms. Please consult a doctor for professional advice.`);
      } else {
        addMessage("bot", `❌ ${data.error || "Could not identify conditions. Try adding more symptoms."}`);
      }
    } catch (err) {
      addMessage("bot", "🔌 Cannot connect to the diagnostic server. Ensure the backend is running.");
    }
  };

  // ── Main send handler: decides which route to use ──
  const sendMessage = async () => {
    if (!input.trim() || loading) return;

    const userText = input.trim();
    setInput("");
    setLoading(true);

    addMessage("user", userText);

    const detectedSymptoms = extractSymptoms(userText);
    const wantsDiagnosis = isSymptomDiagnosisRequest(userText);

    if (detectedSymptoms.length > 0 || wantsDiagnosis) {
      // Has symptoms in text — update chips and run ML diagnosis
      const updatedSymptoms = [...new Set([...symptoms, ...detectedSymptoms])];

      if (detectedSymptoms.length > 0) {
        setSymptoms(updatedSymptoms);
        addMessage("bot", `I've detected these symptoms: **${detectedSymptoms.join(", ")}**. Running ML diagnosis...`);
        await runDiagnosis(updatedSymptoms);
      } else if (wantsDiagnosis && symptoms.length > 0) {
        addMessage("bot", `Running ML diagnosis for your selected symptoms...`);
        await runDiagnosis(symptoms);
      } else {
        // Has diagnosis intent but no symptoms selected — route to Claude for advice
        await sendToClaude(userText);
      }
    } else {
      // General question or greeting — route to Claude API
      await sendToClaude(userText);
    }

    setLoading(false);
  };

  const analyzeSelected = async () => {
    if (symptoms.length === 0) {
      addMessage("bot", "Please select at least one symptom from the list first.");
      return;
    }
    setLoading(true);
    addMessage("user", `Analyze my symptoms: ${symptoms.join(", ")}`);
    await runDiagnosis(symptoms);
    setLoading(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const clearAll = () => {
    setSymptoms([]);
    setResults([]);
    setChatHistory([]);
    setMessages([{
      type: "bot",
      text: "Session cleared. How can I help you today?",
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    }]);
  };

  const renderMessage = (text) => {
    return text.split("\n").map((line, li) => (
      <span key={li}>
        {line.split("**").map((part, i) =>
          i % 2 === 1 ? <strong key={i}>{part}</strong> : part
        )}
        {li < text.split("\n").length - 1 && <br />}
      </span>
    ));
  };

  return (
    <div className="app-root">
      <div className="orb orb-1" />
      <div className="orb orb-2" />
      <div className="orb orb-3" />

      <div className="app-container">
        {/* Header */}
        <header className="app-header">
          <div className="header-left">
            <div className="logo-mark"><span className="logo-cross">✚</span></div>
            <div>
              <h1 className="app-title">MediLink</h1>
              <p className="app-subtitle">AI Diagnostic Assistant</p>
            </div>
          </div>
          <div className="header-right">
            <div className="status-dot" />
            <span className="status-text">Live</span>
            <button className="clear-btn" onClick={clearAll}>New Session</button>
          </div>
        </header>

        <div className="main-grid">
          {/* Chat Panel */}
          <div className="chat-panel">
            <div className="panel-label">Conversation</div>

            <div className="chat-window" ref={chatRef}>
              {messages.map((m, i) => (
                <div key={i} className={`message-row ${m.type}`}>
                  {m.type === "bot" && <div className="avatar bot-avatar">✚</div>}
                  <div className="bubble-wrap">
                    <div className={`bubble ${m.type}`}>{renderMessage(m.text)}</div>
                    <span className="msg-time">{m.time}</span>
                  </div>
                  {m.type === "user" && <div className="avatar user-avatar">You</div>}
                </div>
              ))}

              {loading && (
                <div className="message-row bot">
                  <div className="avatar bot-avatar">✚</div>
                  <div className="bubble-wrap">
                    <div className="bubble bot typing-bubble">
                      <span className="dot" /><span className="dot" /><span className="dot" />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="input-area">
              <input
                className="chat-input"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Ask a medical question or describe symptoms..."
                disabled={loading}
              />
              <button className="send-btn" onClick={sendMessage} disabled={loading}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </button>
            </div>
          </div>

          {/* Right Panel */}
          <div className="right-panel">
            <div className="panel-card symptom-card">
              <div className="panel-label">Select Symptoms</div>
              <div className="symptom-grid">
                {SYMPTOMS.map(s => (
                  <button
                    key={s}
                    className={`symptom-chip ${symptoms.includes(s) ? "active" : ""}`}
                    onClick={() => toggleSymptom(s)}
                  >
                    <span className="chip-icon">{SYMPTOM_ICONS[s]}</span>
                    <span className="chip-label">{s}</span>
                  </button>
                ))}
              </div>

              {symptoms.length > 0 && (
                <div className="selected-bar">
                  <span className="selected-count">{symptoms.length} symptom{symptoms.length > 1 ? "s" : ""} selected</span>
                  <button className="analyze-btn" onClick={analyzeSelected} disabled={loading}>
                    {loading ? "Analyzing..." : "Analyze →"}
                  </button>
                </div>
              )}
            </div>

            {results.length > 0 && (
              <div className="panel-card results-card">
                <div className="panel-label">Diagnostic Results</div>
                <div className="disclaimer">⚠️ For informational purposes only. Consult a qualified physician.</div>
                <div className="results-list">
                  {results.map((r, i) => (
                    <div key={i} className="result-item">
                      <div className="result-header">
                        <div className="result-rank">#{i + 1}</div>
                        <div className="result-name">{r.name}</div>
                        <div className="severity-badge" style={{ background: SEVERITY_COLOR(r.probability) + "22", color: SEVERITY_COLOR(r.probability) }}>
                          {SEVERITY_LABEL(r.probability)}
                        </div>
                      </div>
                      <div className="progress-bar-wrap">
                        <div className="progress-bar-fill" style={{ width: `${r.probability}%`, background: SEVERITY_COLOR(r.probability) }} />
                      </div>
                      <div className="result-prob">{r.probability}% match</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
