import { useState, useRef, useEffect } from "react";

const API = "http://localhost:4000/api";

async function api(path, opts = {}, token = null) {
  const isForm = opts.body instanceof FormData;
  const headers = {
    ...(!isForm ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const res  = await fetch(`${API}${path}`, { ...opts, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data;
}

const THINKING = ["Reading document...","Finding sections...","Generating citations...","Analyzing clauses...","Almost done..."];

export default function App() {
  const [token, setToken]       = useState(() => localStorage.getItem("lexai_token"));
  const [user,  setUser]        = useState(null);
  const [page,  setPage]        = useState("dashboard");
  const [authMode, setAuthMode] = useState("login");
  const [authErr,  setAuthErr]  = useState("");
  const [authLoad, setAuthLoad] = useState(false);

  const [stats,     setStats]     = useState(null);
  const [documents, setDocuments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [upErr,     setUpErr]     = useState("");

  const [activeDoc,  setActiveDoc]  = useState(null);
  const [compareDoc, setCompareDoc] = useState(null);
  const [messages,   setMessages]   = useState([]);
  const [chatInput,  setChatInput]  = useState("");
  const [chatLoad,   setChatLoad]   = useState(false);
  const [thinkMsg,   setThinkMsg]   = useState("Analyzing...");

  const chatEnd = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, chatLoad]);

  useEffect(() => {
    if (!token) return;
    api("/auth/me", {}, token)
      .then((u) => { setUser(u); loadDashboard(token); })
      .catch(() => { localStorage.removeItem("lexai_token"); setToken(null); });
  }, []);

  async function loadDashboard(t = token) {
    try {
      const [s, d] = await Promise.all([api("/dashboard", {}, t), api("/documents", {}, t)]);
      setStats(s); setDocuments(d);
    } catch {}
  }

  // ── AUTH ──
  async function handleAuth(e) {
    e.preventDefault();
    setAuthErr(""); setAuthLoad(true);
    const f = e.target;
    try {
      const body = authMode === "register"
        ? { name: f.name.value.trim(), email: f.email.value.trim(), password: f.password.value }
        : { email: f.email.value.trim(), password: f.password.value };
      const data = await api(`/auth/${authMode}`, { method: "POST", body: JSON.stringify(body) });
      localStorage.setItem("lexai_token", data.token);
      setToken(data.token); setUser(data.user);
      await loadDashboard(data.token);
    } catch (err) { setAuthErr(err.message); }
    setAuthLoad(false);
  }

  function logout() {
    localStorage.removeItem("lexai_token");
    setToken(null); setUser(null); setStats(null);
    setDocuments([]); setMessages([]); setActiveDoc(null); setPage("dashboard");
  }

  // ── UPLOAD ──
  async function handleUpload(file) {
    if (!file || file.type !== "application/pdf") { setUpErr("Only PDF files allowed."); return; }
    setUploading(true); setUpErr("");
    try {
      const form = new FormData(); form.append("pdf", file);
      const doc = await api("/documents/upload", { method: "POST", body: form }, token);
      setDocuments((p) => [doc, ...p]);
      setStats((s) => s ? { ...s, totalDocuments: s.totalDocuments + 1 } : s);
    } catch (err) { setUpErr(err.message); }
    setUploading(false);
  }

  async function deleteDoc(id) {
    if (!confirm("Delete this document and its chat history?")) return;
    try {
      await api(`/documents/${id}`, { method: "DELETE" }, token);
      setDocuments((d) => d.filter((x) => x.id !== id));
      if (activeDoc?.id === id) { setActiveDoc(null); setMessages([]); setPage("dashboard"); }
    } catch (err) { alert(err.message); }
  }

  // ── OPEN CHAT ──
  async function openChat(doc) {
    setActiveDoc(doc); setCompareDoc(null); setPage("chat"); setMessages([]);
    try {
      const history = await api(`/chat/${doc.id}`, {}, token);
      setMessages(history.map((h) => ({ role: h.role, text: h.message })));
    } catch {}
  }

  // ── SEND CHAT ──
  async function sendChat(message) {
    if (!message.trim() || !activeDoc) return;
    setChatLoad(true); setChatInput("");
    setMessages((p) => [...p, { role: "user", text: message }]);
    let i = 0; setThinkMsg(THINKING[0]);
    const t = setInterval(() => { i = (i + 1) % THINKING.length; setThinkMsg(THINKING[i]); }, 1800);
    try {
      const data = await api("/chat", {
        method: "POST",
        body: JSON.stringify({ document_id: activeDoc.id, message, document_id_2: compareDoc?.id }),
      }, token);
      setMessages((p) => [...p, { role: "assistant", text: data.reply }]);
      setStats((s) => s ? { ...s, totalChats: s.totalChats + 2 } : s);
    } catch (err) {
      setMessages((p) => [...p, { role: "assistant", text: `⚠️ Error: ${err.message}` }]);
    }
    clearInterval(t); setChatLoad(false);
  }

  function quickAction(type) {
    const prompts = {
      summary:   "Generate a comprehensive section-wise summary. Explain each section in plain language. Include citations [Source: Page X].",
      checklist: "Generate a complete compliance checklist. Start every item with ✓ and cite the section/clause.",
      risks:     "List ALL risk flags, penalties, fines, deadlines. Start each with ⚠️, explain the consequence, cite the source.",
      explain:   "Explain this entire document in simple language for a non-lawyer. Use plain words and real examples.",
      compare:   compareDoc
        ? `Compare Document 1 (${activeDoc.original_name}) and Document 2 (${compareDoc.original_name}). Show: CHANGED, ADDED, REMOVED items.`
        : null,
    };
    if (type === "compare" && !compareDoc) { alert("Select a comparison document first."); return; }
    sendChat(prompts[type]);
  }

  function exportChat() {
    const text = messages.map((m) => `[${m.role === "user" ? "YOU" : "LEXAI"}]\n${m.text}`).join("\n\n---\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`LexAI Research\nDoc: ${activeDoc?.original_name}\nUser: ${user?.name}\n\n${text}`], { type: "text/plain" }));
    a.download = `lexai-${Date.now()}.txt`; a.click();
  }

  function renderMsg(text) {
    return text.split("\n").map((line, i) => {
      if (!line.trim()) return <div key={i} style={{ height: 5 }} />;
      if (/^##+ /.test(line))   return <div key={i} className="mh">{line.replace(/^#+\s/, "")}</div>;
      if (line.startsWith("⚠️")) return <div key={i} className="mr">{line}</div>;
      if (line.startsWith("✓"))  return <div key={i} className="mc">{line}</div>;
      if (line.includes("[Source:")) return <div key={i} className="mci">{line}</div>;
      if (/^\*\*.+\*\*$/.test(line)) return <div key={i} className="mb">{line.replace(/\*\*/g, "")}</div>;
      if (line.startsWith("- ") || line.startsWith("* ")) return <div key={i} className="mbu">• {line.slice(2)}</div>;
      return <div key={i} className="ml">{line}</div>;
    });
  }

  // ══════ AUTH SCREEN ══════
  if (!token || !user) {
    return (
      <div className="auth-bg">
        <div className="auth-card">
          <div className="auth-logo">⚖️</div>
          <h1 className="auth-title">LexAI</h1>
          <p className="auth-sub">AI Legal / Tax Research Assistant</p>

          <div className="auth-tabs">
            <button className={`atab ${authMode === "login" ? "active" : ""}`} onClick={() => { setAuthMode("login"); setAuthErr(""); }}>Login</button>
            <button className={`atab ${authMode === "register" ? "active" : ""}`} onClick={() => { setAuthMode("register"); setAuthErr(""); }}>Register</button>
          </div>

          <form onSubmit={handleAuth} className="auth-form">
            {authMode === "register" && (
              <div className="fgroup">
                <label>Full Name</label>
                <input name="name" type="text" placeholder="Your full name" required />
              </div>
            )}
            <div className="fgroup">
              <label>Email Address</label>
              <input name="email" type="email" placeholder="you@example.com" required />
            </div>
            <div className="fgroup">
              <label>Password</label>
              <input name="password" type="password" placeholder={authMode === "register" ? "Min. 6 characters" : "Your password"} required />
            </div>
            {authErr && <div className="auth-err">{authErr}</div>}
            <button type="submit" className="auth-btn" disabled={authLoad}>
              {authLoad ? "Please wait..." : authMode === "login" ? "Login →" : "Create Account →"}
            </button>
          </form>

          <p className="auth-switch">
            {authMode === "login" ? "Don't have an account? " : "Already have an account? "}
            <span onClick={() => { setAuthMode(authMode === "login" ? "register" : "login"); setAuthErr(""); }}>
              {authMode === "login" ? "Register here" : "Login here"}
            </span>
          </p>

          <div className="auth-chips">
            {[["📄","PDF Analysis"],["🔍","Citations"],["✅","Checklists"],["⚠️","Risk Flags"],["🔄","Compare"],["⬇️","Export"]].map(([ic,lb]) => (
              <div key={lb} className="chip"><span>{ic}</span><span>{lb}</span></div>
            ))}
          </div>
          <p className="auth-note">Free to use · Secure · Your data is private</p>
        </div>
      </div>
    );
  }

  // ══════ MAIN APP ══════
  return (
    <div className="app">
      {/* SIDEBAR */}
      <aside className="sidebar">
        <div className="brand">
          <span className="bicon">⚖️</span>
          <div><div className="bname">LexAI</div><div className="btag">Research Assistant</div></div>
        </div>

        <nav className="snav">
          <button className={`snav-btn ${page === "dashboard" ? "active" : ""}`} onClick={() => { setPage("dashboard"); loadDashboard(); }}>🏠 Dashboard</button>
          {activeDoc && <button className={`snav-btn ${page === "chat" ? "active" : ""}`} onClick={() => setPage("chat")}>💬 Active Chat</button>}
        </nav>

        <div className="ublock">
          <div className="ulabel">Upload Document</div>
          <div className={`dz ${uploading ? "busy" : ""}`} onClick={() => !uploading && fileRef.current.click()}>
            {uploading
              ? <><span className="dz-ic">⏳</span><span className="dz-h">Parsing PDF...</span></>
              : <><span className="dz-ic">⬆</span><span className="dz-h">Click to upload PDF</span><span className="dz-s">GST · Tax · Audit · Compliance</span></>}
          </div>
          <input ref={fileRef} type="file" accept=".pdf" hidden onChange={(e) => e.target.files[0] && handleUpload(e.target.files[0])} />
          {upErr && <p className="uerr">{upErr}</p>}
        </div>

        {documents.length > 0 && (
          <div className="doclist">
            <div className="ulabel">My Documents ({documents.length})</div>
            {documents.map((d) => (
              <div key={d.id} className={`docitem ${activeDoc?.id === d.id ? "sel" : ""}`}>
                <div className="docinfo" onClick={() => openChat(d)}>
                  <span>📄</span>
                  <div>
                    <div className="docname">{d.original_name}</div>
                    <div className="docmeta">{new Date(d.uploaded_at).toLocaleDateString("en-IN")} {d.pages ? `· ${d.pages}p` : ""}</div>
                  </div>
                </div>
                <button className="docdel" title="Delete" onClick={() => deleteDoc(d.id)}>🗑</button>
              </div>
            ))}
          </div>
        )}

        {page === "chat" && documents.length > 1 && (
          <div className="ublock">
            <div className="ulabel">Compare With <span className="opt">optional</span></div>
            <select className="cmpsel" value={compareDoc?.id || ""} onChange={(e) => setCompareDoc(documents.find((x) => x.id === e.target.value) || null)}>
              <option value="">-- None --</option>
              {documents.filter((d) => d.id !== activeDoc?.id).map((d) => <option key={d.id} value={d.id}>{d.original_name}</option>)}
            </select>
          </div>
        )}

        {page === "chat" && (
          <div className="ablock">
            <div className="alabel">Quick Actions</div>
            <button className="abtn" onClick={() => quickAction("summary")}>📋 Generate Summary</button>
            <button className="abtn" onClick={() => quickAction("checklist")}>✅ Compliance Checklist</button>
            <button className="abtn" onClick={() => quickAction("risks")}>⚠️ Identify Risk Flags</button>
            <button className="abtn" onClick={() => quickAction("explain")}>💡 Simple Explanation</button>
            <button className={`abtn ${!compareDoc ? "dis" : ""}`} onClick={() => quickAction("compare")}>🔄 Compare Documents</button>
            {messages.length > 0 && <button className="abtn" onClick={exportChat}>⬇ Export Research</button>}
            {messages.length > 0 && (
              <button className="abtn red" onClick={async () => {
                if (!confirm("Clear chat history?")) return;
                await api(`/chat/${activeDoc.id}`, { method: "DELETE" }, token);
                setMessages([]);
              }}>🗑 Clear History</button>
            )}
          </div>
        )}

        <div className="suser">
          <div className="surow">
            <div className="suav">{user.name[0].toUpperCase()}</div>
            <div className="suinfo">
              <div className="suname">{user.name}</div>
              <div className="suemail">{user.email}</div>
            </div>
          </div>
          <button className="logoutbtn" onClick={logout}>Logout</button>
        </div>
      </aside>

      {/* MAIN */}
      <main className="main">

        {/* ── DASHBOARD ── */}
        {page === "dashboard" && (
          <div className="dash">
            <div className="dash-hero">
              <div>
                <h2>Welcome, {user.name.split(" ")[0]}! 👋</h2>
                <p>Your AI-powered Legal & Tax Research Assistant</p>
              </div>
            </div>

            <div className="stats">
              {[
                { icon: "📄", num: stats?.totalDocuments ?? 0, label: "Documents Uploaded" },
                { icon: "💬", num: Math.floor((stats?.totalChats ?? 0) / 2), label: "Questions Asked" },
                { icon: "🔍", num: stats?.totalDocuments ?? 0, label: "Docs Analyzed" },
              ].map((s) => (
                <div key={s.label} className="stat">
                  <div className="stat-ic">{s.icon}</div>
                  <div className="stat-num">{s.num}</div>
                  <div className="stat-lbl">{s.label}</div>
                </div>
              ))}
            </div>

            {documents.length === 0 ? (
              <div className="empty">
                <div className="empty-ic">📂</div>
                <h3>No documents yet</h3>
                <p>Upload your first PDF to get started — GST, Tax, Audit, Compliance documents.</p>
                <button className="empty-btn" onClick={() => fileRef.current.click()}>⬆ Upload PDF</button>
              </div>
            ) : (
              <div className="docgrid-wrap">
                <h3>Your Documents</h3>
                <div className="docgrid">
                  {documents.map((d) => (
                    <div key={d.id} className="dcard" onClick={() => openChat(d)}>
                      <div className="dcard-ic">📄</div>
                      <div className="dcard-name">{d.original_name}</div>
                      <div className="dcard-meta">{new Date(d.uploaded_at).toLocaleDateString("en-IN", { day:"numeric", month:"short", year:"numeric" })}{d.pages ? ` · ${d.pages} pages` : ""}</div>
                      <div className="dcard-cta">Open Chat →</div>
                    </div>
                  ))}
                  <div className="dcard upload-card" onClick={() => fileRef.current.click()}>
                    <div className="dcard-ic">➕</div>
                    <div className="dcard-name">Upload New PDF</div>
                    <div className="dcard-meta">Click to add</div>
                  </div>
                </div>
              </div>
            )}

            <div className="disclaimer">⚠️ LexAI provides research support only — not professional legal or tax advice. Always consult a qualified professional.</div>
          </div>
        )}

        {/* ── CHAT ── */}
        {page === "chat" && (
          <>
            <div className="topbar">
              <div className="tl">
                <button className="back-btn" onClick={() => setPage("dashboard")}>← Dashboard</button>
                <span className="tdoc">📄 {activeDoc?.original_name}</span>
                {compareDoc && <span className="tbadge">↔ {compareDoc.original_name}</span>}
              </div>
              <span className="tmodel">🟢 AI Powered</span>
            </div>

            <div className="chat">
              {messages.length === 0 && (
                <div className="welcome">
                  <div className="w-ic">⚖️</div>
                  <h2>Ready to analyze your document</h2>
                  <p>Ask anything or click a Quick Action in the sidebar.</p>
                  <div className="sqs">
                    {["What is the main purpose of this document?","What are the key deadlines?","Explain the penalty clauses simply","What are my compliance obligations?"].map((q) => (
                      <button key={q} className="sq" onClick={() => sendChat(q)}>{q}</button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((m, i) => (
                <div key={i} className={`mrow ${m.role}`}>
                  <div className="mav">{m.role === "user" ? user.name[0].toUpperCase() : "⚖️"}</div>
                  <div className={`mbub ${m.role}`}>
                    <div className="mlbl">{m.role === "user" ? user.name : "LexAI Research"}</div>
                    <div className="mbody">{m.role === "assistant" ? renderMsg(m.text) : <span>{m.text}</span>}</div>
                  </div>
                </div>
              ))}

              {chatLoad && (
                <div className="mrow assistant">
                  <div className="mav">⚖️</div>
                  <div className="mbub assistant">
                    <div className="mlbl">LexAI Research</div>
                    <div className="typing"><span/><span/><span/><span className="ttext">{thinkMsg}</span></div>
                  </div>
                </div>
              )}
              <div ref={chatEnd} />
            </div>

            <div className="iarea">
              <div className="irow">
                <input
                  className="cinput"
                  placeholder="Ask anything about your document..."
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && chatInput.trim() && sendChat(chatInput)}
                  disabled={chatLoad}
                />
                <button className="sbtn" onClick={() => chatInput.trim() && sendChat(chatInput)} disabled={chatLoad || !chatInput.trim()}>Send ↗</button>
              </div>
              <p className="inote">Chat history saved automatically · Research support only, not legal advice</p>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
