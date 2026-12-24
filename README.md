# NOVA AI — Vercel Floating HUD Platform

Next.js App Router + Tailwind CSS v4 + PWA floating command bar (`~540px` wide) backed by a secure `/api/agent` serverless route using `@google/genai` (`gemini-3.5-flash-lite` with Structured JSON Output).

## Deploy to Vercel
1. Push `/vercel-platform` to GitHub (or import the monorepo and set **Root Directory** to `vercel-platform`).
2. Add Environment Variable `GEMINI_API_KEY` in **Vercel Project Settings → Environment Variables**.
3. Deploy.
4. Run `/windows-bridge/start_bridge.bat` on your Windows 10/11 PC.
5. Open the Vercel URL in Chrome/Edge and install it as a frameless PWA window!

## Local Development
```bash
npm install
cp .env.example .env.local
# Add GEMINI_API_KEY to .env.local
npm run dev
```
