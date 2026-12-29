import os
import json
from pathlib import Path
from typing import Optional
import bcrypt
from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field
from postgrest.exceptions import APIError
from supabase import create_client, Client
from google import genai
from services.rubric import build_department_prompt

# 1. Environment & Setup
env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(dotenv_path=env_path)

SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_KEY = os.getenv("SUPABASE_KEY")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

if not SUPABASE_URL or not SUPABASE_KEY:
    raise RuntimeError(f"Missing Supabase credentials in {env_path}")
if not GEMINI_API_KEY:
    raise RuntimeError("Missing GEMINI_API_KEY in .env file")

# Clients
supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
ai_client = genai.Client(api_key=GEMINI_API_KEY)

app = FastAPI(title="OmniVoice Interviewer API", version="1.0.0")

ALLOWED_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
]
extra_origin = os.getenv("FRONTEND_URL")
if extra_origin:
    ALLOWED_ORIGINS.append(extra_origin.rstrip("/"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    # Keeps CORS headers intact on unexpected errors and avoids leaking secrets/tracebacks
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error. Check server logs for request ID."},
    )


# 2. Schemas
class InterviewStartRequest(BaseModel):
    category: str = Field(..., example="DSA")
    difficulty: str = Field(..., example="JUNIOR")
    department: Optional[str] = None
    candidate_id: Optional[str] = None
    tenant_id: Optional[str] = None

class AnswerEvaluationRequest(BaseModel):
    interview_id: str
    turn_number: int
    question: str
    answer: str

# 3. Helper: Clean LLM JSON Output
def parse_llm_json(raw_text: str) -> dict:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[1]
        if cleaned.endswith("```"):
            cleaned = cleaned.rsplit("\n", 1)[0]
    return json.loads(cleaned.strip())

# 4. Endpoints
@app.get("/")
def root():
    return {"project": "OmniVoice Interviewer", "status": "online"}


@app.get("/health")
def health():
    return {"status": "ok", "service": "omnivoice-api"}


@app.post("/api/v1/interviews")
def start_interview(request: InterviewStartRequest):
    # A. Generate dynamic opening question with Gemini
    dept_context = ""
    if request.department:
        dept_context = build_department_prompt(request.department, request.difficulty) + " "
    prompt = (
        f"{dept_context}"
        f"You are a technical interviewer conducting a {request.category} interview "
        f"at the {request.difficulty} level. Generate ONE realistic, high-signal opening question. "
        f"Return ONLY the plain question text without greetings, pleasantries, or preamble."
    )
    
    try:
        response = ai_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        opening_question = response.text.strip()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Gemini generation failed: {str(e)}")

    # B. Persist Interview Session in Supabase
    interview_payload = {
        "category": request.category,
        "difficulty": request.difficulty,
        "status": "IN_PROGRESS",
        "total_questions": 5,
        "current_turn": 1,
    }
    if request.candidate_id:
        interview_payload["candidate_id"] = request.candidate_id
    if request.tenant_id:
        interview_payload["tenant_id"] = request.tenant_id

    try:
        session_res = supabase.table("interviews").insert(interview_payload).execute()
    except APIError as exc:
        if exc.code == "23503" and "candidate_id" in interview_payload:
            interview_payload.pop("candidate_id", None)
            session_res = supabase.table("interviews").insert(interview_payload).execute()
        else:
            raise
    if not session_res.data:
        raise HTTPException(status_code=500, detail="Failed to initialize interview session in database")

    session = session_res.data[0]
    interview_id = session["id"]

    # C. Record Turn 1 Question
    supabase.table("interview_turns").insert({
        "interview_id": interview_id,
        "turn_number": 1,
        "question_text": opening_question,
    }).execute()

    return {
        "interview_id": interview_id,
        "status": session["status"],
        "category": session["category"],
        "difficulty": session["difficulty"],
        "current_turn": 1,
        "total_questions": session["total_questions"],
        "current_question": {
            "sequence_order": 1,
            "question_text": opening_question,
        }
    }

@app.post("/api/v1/interviews/evaluate")
def evaluate_and_progress(request: AnswerEvaluationRequest):
    # A. Verify active session exists in Supabase
    session_res = supabase.table("interviews").select("*").eq("id", request.interview_id).single().execute()
    session = session_res.data
    if not session:
        raise HTTPException(status_code=404, detail="Interview session not found")

    is_final_turn = request.turn_number >= session["total_questions"]

    # B. Prompt Gemini to evaluate and optionally formulate next question
    prompt = f"""
You are an expert technical interviewer evaluating a candidate.
Category: {session['category']}
Difficulty: {session['difficulty']}
Question: {request.question}
Candidate's Answer: {request.answer}
Current Turn: {request.turn_number} of {session['total_questions']}

Provide an objective assessment. Return ONLY a valid JSON object matching this schema:
{{
  "score": <integer from 0 to 100>,
  "technical_accuracy": "<brief summary of factual correctness>",
  "strengths": "<specific strengths demonstrated>",
  "improvements": "<specific concepts missed or how to optimize>",
  "next_question": "<provide a follow-up or next technical question if current turn < {session['total_questions']}, else empty string>"
}}
"""
    try:
        response = ai_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
        )
        eval_data = parse_llm_json(response.text)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI evaluation parse failed: {str(e)}")

    # C. Update the Turn Record in Supabase
    supabase.table("interview_turns").update({
        "candidate_answer": request.answer,
        "score": eval_data.get("score", 0),
        "technical_accuracy": eval_data.get("technical_accuracy", ""),
        "strengths": eval_data.get("strengths", ""),
        "improvements": eval_data.get("improvements", "")
    }).eq("interview_id", request.interview_id).eq("turn_number", request.turn_number).execute()

    # D. Handle Session State Transitions
    if is_final_turn:
        # Calculate overall score across all turns
        turns_res = supabase.table("interview_turns").select("score").eq("interview_id", request.interview_id).execute()
        scores = [t["score"] for t in turns_res.data if t.get("score") is not None]
        avg_score = round(sum(scores) / len(scores), 2) if scores else eval_data.get("score", 0)

        supabase.table("interviews").update({
            "status": "COMPLETED",
            "average_score": avg_score
        }).eq("id", request.interview_id).execute()

        return {
            "status": "COMPLETED",
            "is_final_turn": True,
            "average_score": avg_score,
            "evaluation": eval_data
        }
    else:
        next_turn = request.turn_number + 1
        next_q = eval_data.get("next_question", "Explain your approach to concurrency and memory safety.")

        # Update session pointer
        supabase.table("interviews").update({
            "current_turn": next_turn
        }).eq("id", request.interview_id).execute()

        # Insert placeholder for next turn
        supabase.table("interview_turns").insert({
            "interview_id": request.interview_id,
            "turn_number": next_turn,
            "question_text": next_q
        }).execute()

        return {
            "status": "IN_PROGRESS",
            "is_final_turn": False,
            "current_turn": next_turn,
            "evaluation": eval_data,
            "next_question": {
                "sequence_order": next_turn,
                "question_text": next_q
            }
        }

@app.get("/api/v1/interviews/{interview_id}/report")
def get_interview_report(interview_id: str):
    session_res = supabase.table("interviews").select("*").eq("id", interview_id).single().execute()
    if not session_res.data:
        raise HTTPException(status_code=404, detail="Interview not found")
    
    turns_res = supabase.table("interview_turns").select("*").eq("interview_id", interview_id).order("turn_number").execute()

    return {
        "session": session_res.data,
        "transcript": turns_res.data
    }
router = APIRouter(prefix="/api/v1/auth", tags=["Student Auth"])


class StudentRegister(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)
    roll_number: str = Field(..., min_length=2, max_length=40)
    department: str = Field(..., min_length=2, max_length=80)


class StudentLogin(BaseModel):
    email: EmailStr
    password: str


@router.post("/register")
async def register_student(data: StudentRegister):
    clean_email = data.email.lower()
    hashed_pw = bcrypt.hashpw(data.password.encode(), bcrypt.gensalt()).decode()
    # Save to Supabase `students` table
    try:
        student = supabase.table("students").insert({
            "full_name": data.full_name.strip(),
            "email": clean_email,
            "password_hash": hashed_pw,
            "roll_number": data.roll_number.strip(),
            "department": data.department.strip(),
        }).execute()
    except APIError as exc:
        if exc.code == "23505" and "students_email_key" in (exc.message or ""):
            raise HTTPException(
                status_code=409,
                detail={"code": "email_exists", "message": "This email is already registered."},
            ) from exc
        raise
    row = student.data[0]
    return {
        "message": "Registration successful",
        "student": {
            "id": row.get("id"),
            "full_name": row.get("full_name"),
            "email": row.get("email"),
            "roll_number": row.get("roll_number"),
            "department": row.get("department"),
        },
    }


@router.post("/login")
async def login_student(data: StudentLogin):
    res = supabase.table("students").select("*").eq("email", data.email.lower()).execute()
    if not res.data:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    student = res.data[0]
    if not bcrypt.checkpw(data.password.encode(), student["password_hash"].encode()):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return {
        "student_id": student["id"],
        "full_name": student["full_name"],
        "email": student.get("email"),
        "roll_number": student.get("roll_number"),
        "department": student["department"],
    }

app.include_router(router)