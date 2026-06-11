# ⚖️ LexAI — Full Stack (Fixed for Node 25)

## ✅ What was fixed
- Replaced `better-sqlite3` (fails on Node 25) with pure JSON file database
- Replaced `nodemon` with built-in `node --watch` (no install needed)
- Updated `multer` to v2 (fixed security warning)

---

## 🚀 How to Run

### Step 1 — Add your API key
Open `backend/.env` and replace the placeholder:
```

### Step 2 — Start Backend (Terminal 1)
```bash
cd ~/Downloads/lexai-fullstack/backend
npm install
npm run dev
```
✅ You should see: `LexAI Backend running → http://localhost:4000`

### Step 3 — Start Frontend (Terminal 2)
Click the **+** button in VS Code terminal to open a second terminal:
```bash
cd ~/Downloads/lexai-fullstack/frontend

npm install
npm run dev
```
✅ Browser opens at `http://localhost:5173`

---

## Features
- ✅ Register / Login / Logout
- ✅ Secure password hashing (bcrypt)
- ✅ JWT session management (7 days)
- ✅ Welcome user on dashboard
- ✅ Upload PDF documents
- ✅ View all previous uploads
- ✅ Chat history saved & restored
- ✅ AI Q&A with citations
- ✅ Summary / Checklist / Risk Flags
- ✅ Compare two documents
- ✅ Export research as .txt

## Database
Uses simple JSON files in `backend/db/` — no SQLite, no compilation needed. Works on any Node version.
