# 🚀 ESL Game Centre — Deployment Guide

## What you have (3 files):
```
index.html      ← The complete game client (125KB)
server.js       ← The multiplayer server (394 lines)
package.json    ← Node.js dependencies
```

---

## OPTION A — Railway.app (FREE, ~15 minutes)
**Recommended — supports real multiplayer with party codes & live chat**

### Step 1 — Prepare your files
Create a folder on your computer called `esl-game-centre` and put all 3 files inside it:
```
esl-game-centre/
  ├── server.js
  ├── package.json
  └── public/
        └── index.html   ← put index.html inside a "public" subfolder
```

### Step 2 — Create a free GitHub account
Go to https://github.com → Sign up (free)

### Step 3 — Upload your files to GitHub
1. Click **"New repository"** → name it `esl-game-centre`
2. Click **"uploading an existing file"**
3. Drag all your files in (keeping the `public/` folder structure)
4. Click **"Commit changes"**

### Step 4 — Deploy on Railway
1. Go to https://railway.app → **"Login with GitHub"**
2. Click **"New Project"** → **"Deploy from GitHub repo"**
3. Select your `esl-game-centre` repo
4. Railway auto-detects Node.js and runs `npm start`
5. Click **"Generate Domain"** → you'll get a URL like:
   ```
   https://esl-game-centre-production.up.railway.app
   ```
6. **That's it!** Share the URL with your students 🎉

### Railway free tier limits:
- 500 hours/month (enough for school use)
- Up to ~100 simultaneous players
- Sleeps after 30 min inactivity (wakes in ~10 seconds)

---

## OPTION B — Vercel (FREE, ~5 minutes, solo play only)
**No multiplayer** — students each get their own isolated game. Good for single-player practice.

1. Go to https://vercel.com → Sign up
2. Drag `index.html` into the Vercel deploy box
3. Get an instant URL — done!

---

## How multiplayer works once deployed:

```
Student A (Phone)  ──┐
Student B (Tablet) ──┤──→  Railway Server  ←──→  Real-time sync
Student C (PC)     ──┘         (Node.js)
Teacher (Screen)   ──┘
```

### What syncs in real-time:
| Feature | Works online |
|---|---|
| Online players list | ✅ Real players |
| Global lobby chat | ✅ All students see it |
| Party codes | ✅ Friends can join each other |
| Party chat | ✅ Party members only |
| Vote for minigame | ✅ Live vote bars |
| Game: player positions | ✅ See others move |
| Game: lava hits | ✅ Synced to all |
| Game: scores | ✅ Live leaderboard |

### Offline fallback:
If the server is unreachable, the game automatically falls back to
solo play with bots — students can always play!

---

## Checking your server is running:
Visit: `https://YOUR-RAILWAY-URL/health`

You'll see:
```json
{
  "status": "ok",
  "players": 3,
  "parties": 1,
  "uptime": "142s"
}
```

---

## Updating the game:
1. Edit `index.html` or `server.js` on your computer
2. Upload to GitHub (drag & drop)
3. Railway auto-redeploys in ~30 seconds

---

## Questions?
- Railway docs: https://docs.railway.app
- Socket.io docs: https://socket.io/docs
