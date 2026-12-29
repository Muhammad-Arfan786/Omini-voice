# OmniVoice Interviewer

OmniVoice is an AI-powered technical and HR mock interview coach. The project is organized as a React + Vite frontend and a FastAPI backend.

## Project structure

- `frontend/` — React 19 application built with Vite.
- `backend/` — FastAPI application, interview rubric service, and tests.
- `.github/workflows/ci.yml` — CI workflow.

## Technology

- Frontend: React, React DOM, Vite, Lucide React
- Backend: FastAPI, Uvicorn, Pydantic
- Data and authentication services: Supabase, bcrypt
- AI integration: Google Gemini SDK (`google-genai`)
- Tests: pytest

## Configuration

Create `backend/.env` using `backend/.env.example` as a template. Add your own Supabase and Gemini credentials. Never commit real API keys or secret values.

Required backend environment variables:

- `SUPABASE_URL`
- `SUPABASE_KEY`
- `GEMINI_API_KEY`
- `FRONTEND_URL` (optional frontend origin for CORS)

## Run locally

### Backend

From the repository root:

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload
```

### Frontend

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Use the local URL printed by Vite to open the frontend.

## Security

- Do not commit `.env` files, API keys, service-role keys, virtual environments, or `node_modules`.
- Configure credentials locally or through your deployment platform's secret manager.
- Rotate any credentials that may have been exposed outside a trusted environment.

## Notes

This README describes the current project layout and dependencies. Database tables and deployment settings must match the Supabase project configured by the developer.
