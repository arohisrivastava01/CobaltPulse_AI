# CobaltPulse AI

CobaltPulse AI is a production-ready, full-stack chatbot built with React, Vite, Express, and the official `@google/genai` SDK. It streams Gemini interactions, preserves conversations locally, and includes grounded search, voice, artifacts, prompt tools, and export workflows.

## Features

- SSE streaming with cancellation
- Gemini model and thinking-depth controls
- Google Search grounding with citations
- Image, PDF, and code uploads
- Voice dictation and text-to-speech
- Personas and custom system prompts
- Markdown, line-numbered code blocks, and copy controls
- Sandboxed HTML/CSS/JS artifact preview
- Conversations, folders, tags, search, pinning, rename, and delete
- Slash commands and saved prompt templates
- Message editing, branching, and regeneration
- Tone adjustment and follow-up suggestions
- Token and estimated-cost indicators
- Command palette and keyboard shortcuts
- Markdown, JSON, and print/PDF chat exports
- Ice and high-contrast dark themes
- Prompt enhancer

## Architecture

- `client/`: React + Vite single-page application
- `server/`: Express API using `@google/genai`
- `/api/interactions`: SSE streaming endpoint
- `/api/enhance`: prompt enhancement endpoint

API credentials remain exclusively in server environment variables.

## Setup

Requirements: Node.js 20+ and an API key for the Gemini Interactions API.

```bash
npm install
cp server/.env.example server/.env
npm run dev
```

Set `GEMINI_API_KEY` in `server/.env`. The Vite development server runs on port 5173 and proxies `/api` to Express on port 8787.

## Commands

```bash
npm run dev
npm run build
npm start
```

## Deploy to Vercel

1. Import the repository in Vercel.
2. Set `GEMINI_API_KEY` in Project Settings > Environment Variables.
3. Keep the root directory as the repository root.
4. Deploy. `vercel.json` builds both the Vite client and Express serverless API.

## Verification

Run `npm run build` before deployment and verify that the output is written to `client/dist`.