require("dotenv").config();
const express  = require("express");
const cors     = require("cors");
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");
const multer   = require("multer");
const pdfParse = require("pdf-parse");
const fetch    = require("node-fetch");
const path     = require("path");
const fs       = require("fs");
 
const app = express();
const PORT           = process.env.PORT || 4000;
const JWT_SECRET     = process.env.JWT_SECRET || "lexai_secret_2026";
const OPENROUTER_KEY = process.env.OPENROUTER_API_KEY;
const MODEL          = "google/gemini-2.0-flash-exp:free";
 
// ── SIMPLE JSON DATABASE (no sqlite, works on any Node version) ──
const DB_DIR = path.join(__dirname, "db");
if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR);
 
function readDB(name) {
  const file = path.join(DB_DIR, `${name}.json`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, "[]");
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return []; }
}
 
function writeDB(name, data) {
  fs.writeFileSync(path.join(DB_DIR, `${name}.json`), JSON.stringify(data, null, 2));
}
 
function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}
 
// ── MIDDLEWARE ──
app.use(cors({ origin: "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "10mb" }));
 
// ── MULTER ──
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, "uploads");
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});
const upload = multer({
  storage,
  fileFilter: (req, file, cb) => cb(null, file.mimetype === "application/pdf"),
  limits: { fileSize: 20 * 1024 * 1024 },
});
 
// ── AUTH MIDDLEWARE ──
function auth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No token" });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: "Invalid or expired token" }); }
}
 
// ══ REGISTER ══
app.post("/api/auth/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ error: "All fields are required" });
  if (password.length < 6)
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  const users = readDB("users");
  if (users.find((u) => u.email === email))
    return res.status(400).json({ error: "Email already registered" });
  const hashed = await bcrypt.hash(password, 12);
  const user = { id: makeId(), name, email, password: hashed, created_at: new Date().toISOString() };
  users.push(user);
  writeDB("users", users);
  const token = jwt.sign({ id: user.id, name, email }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, user: { id: user.id, name, email } });
});
 
// ══ LOGIN ══
app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: "Email and password required" });
  const users = readDB("users");
  const user  = users.find((u) => u.email === email);
  if (!user) return res.status(400).json({ error: "No account found with this email" });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(400).json({ error: "Incorrect password" });
  const token = jwt.sign({ id: user.id, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});
 
// ══ GET PROFILE ══
app.get("/api/auth/me", auth, (req, res) => {
  const user = readDB("users").find((u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ id: user.id, name: user.name, email: user.email, created_at: user.created_at });
});
 
// ══ UPLOAD PDF ══
app.post("/api/documents/upload", auth, upload.single("pdf"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No PDF uploaded" });
  try {
    const buffer = fs.readFileSync(req.file.path);
    const parsed = await pdfParse(buffer);
    const pageTexts = parsed.text.split(/\f/).map((p, i) => `--- PAGE ${i + 1} ---\n${p.trim()}`).join("\n\n");
    const doc = { id: makeId(), user_id: req.user.id, filename: req.file.filename, original_name: req.file.originalname, text_content: pageTexts, pages: parsed.numpages, uploaded_at: new Date().toISOString() };
    const docs = readDB("documents");
    docs.push(doc);
    writeDB("documents", docs);
    res.json({ id: doc.id, original_name: doc.original_name, uploaded_at: doc.uploaded_at, pages: doc.pages });
  } catch (err) {
    res.status(500).json({ error: "Failed to parse PDF: " + err.message });
  }
});
 
// ══ GET DOCUMENTS ══
app.get("/api/documents", auth, (req, res) => {
  const docs = readDB("documents")
    .filter((d) => d.user_id === req.user.id)
    .map(({ id, original_name, uploaded_at, pages }) => ({ id, original_name, uploaded_at, pages }))
    .sort((a, b) => new Date(b.uploaded_at) - new Date(a.uploaded_at));
  res.json(docs);
});
 
// ══ DELETE DOCUMENT ══
app.delete("/api/documents/:id", auth, (req, res) => {
  const docs = readDB("documents");
  const doc  = docs.find((d) => d.id === req.params.id && d.user_id === req.user.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  writeDB("documents", docs.filter((d) => d.id !== req.params.id));
  writeDB("chats", readDB("chats").filter((c) => c.document_id !== req.params.id));
  try { fs.unlinkSync(path.join(__dirname, "uploads", doc.filename)); } catch {}
  res.json({ success: true });
});
 
// ══ CHAT ══
const SYSTEM_PROMPT = `You are LexAI — an AI Legal/Tax Research Assistant.
RULES: Always cite [Source: Page X, Section Y]. Research support only — not legal advice.
SUMMARY: Section-wise explanation. CHECKLIST: Start with ✓. RISKS: Start with ⚠️.
COMPARE: Show CHANGED/ADDED/REMOVED. Be specific about ₹ amounts, deadlines.`;
 
app.post("/api/chat", auth, async (req, res) => {
  const { document_id, message, document_id_2 } = req.body;
  if (!document_id || !message) return res.status(400).json({ error: "document_id and message required" });
  const docs = readDB("documents");
  const doc  = docs.find((d) => d.id === document_id && d.user_id === req.user.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  const doc2 = document_id_2 ? docs.find((d) => d.id === document_id_2 && d.user_id === req.user.id) : null;
 
  const allChats = readDB("chats");
  const history  = allChats.filter((c) => c.document_id === document_id && c.user_id === req.user.id).slice(-10);
 
  allChats.push({ id: makeId(), user_id: req.user.id, document_id, role: "user", message, created_at: new Date().toISOString() });
  writeDB("chats", allChats);
 
  const docContext = `=== ${doc.original_name} ===\n${doc.text_content.slice(0, 55000)}` +
    (doc2 ? `\n\n=== COMPARE: ${doc2.original_name} ===\n${doc2.text_content.slice(0, 20000)}` : "");
 
  const aiMessages = [
    { role: "user", content: `${SYSTEM_PROMPT}\n\n${docContext}` },
    { role: "assistant", content: "I have read the document and am ready to help with citations." },
    ...history.map((h) => ({ role: h.role === "user" ? "user" : "assistant", content: h.message })),
    { role: "user", content: message },
  ];
 
  try {
    const aiRes = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${OPENROUTER_KEY}`, "Content-Type": "application/json", "HTTP-Referer": "https://lexai.app", "X-Title": "LexAI" },
      body: JSON.stringify({ model: MODEL, messages: aiMessages, max_tokens: 4096, temperature: 0.3 }),
    });
    if (!aiRes.ok) { const e = await aiRes.json(); throw new Error(e.error?.message || "AI error"); }
    const data  = await aiRes.json();
    const reply = data.choices?.[0]?.message?.content || "No response.";
    const updated = readDB("chats");
    updated.push({ id: makeId(), user_id: req.user.id, document_id, role: "assistant", message: reply, created_at: new Date().toISOString() });
    writeDB("chats", updated);
    res.json({ reply });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
 
app.get("/api/chat/:document_id", auth, (req, res) => {
  const chats = readDB("chats")
    .filter((c) => c.document_id === req.params.document_id && c.user_id === req.user.id)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  res.json(chats);
});
 
app.delete("/api/chat/:document_id", auth, (req, res) => {
  writeDB("chats", readDB("chats").filter((c) => !(c.document_id === req.params.document_id && c.user_id === req.user.id)));
  res.json({ success: true });
});
 
app.get("/api/dashboard", auth, (req, res) => {
  const docs  = readDB("documents").filter((d) => d.user_id === req.user.id);
  const chats = readDB("chats").filter((c) => c.user_id === req.user.id);
  res.json({
    totalDocuments: docs.length,
    totalChats: chats.length,
    recentDocuments: docs.sort((a, b) => new Date(b.uploaded_at) - new Date(a.uploaded_at)).slice(0, 5).map(({ id, original_name, uploaded_at, pages }) => ({ id, original_name, uploaded_at, pages })),
  });
});
 
app.listen(PORT, () => {
  console.log(`\n✅ LexAI Backend running → http://localhost:${PORT}`);
  console.log(`🔑 API Key: ${OPENROUTER_KEY && !OPENROUTER_KEY.includes("PUT_YOUR") ? "✓ Set" : "❌ MISSING — edit backend/.env"}\n`);
});