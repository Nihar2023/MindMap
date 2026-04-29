import os
import re
import json
import tempfile
import secrets
import hashlib
import hmac
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, UploadFile, File, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from huggingface_hub import InferenceClient
from dotenv import load_dotenv
from bson import ObjectId
from pymongo import MongoClient, ASCENDING
from pymongo.errors import DuplicateKeyError

load_dotenv(override=True)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

client = InferenceClient(api_key=os.getenv("HF_TOKEN"))

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017/MindMap_Project")
mongo = MongoClient(MONGO_URL)
try:
    db_name = mongo.get_default_database().name
except Exception:
    db_name = os.getenv("DB_NAME", "MindMap_Project")
db = mongo[db_name]

users_col = db["users"]
mindmaps_col = db["mindmaps"]
node_descriptions_col = db["node_descriptions"]
media_uploads_col = db["media_uploads"]
sessions_col = db["sessions"]

users_col.create_index([("email", ASCENDING)], unique=True)
mindmaps_col.create_index([("userId", ASCENDING), ("updatedAt", ASCENDING)])
node_descriptions_col.create_index([("userId", ASCENDING), ("mindmapId", ASCENDING), ("nodeId", ASCENDING)])
media_uploads_col.create_index([("userId", ASCENDING), ("createdAt", ASCENDING)])
sessions_col.create_index([("tokenHash", ASCENDING)], unique=True)
sessions_col.create_index([("userId", ASCENDING), ("createdAt", ASCENDING)])

# ── Optional Whisper (pip install openai-whisper) ──────────────
try:
    import whisper
    _whisper_model = whisper.load_model("base")
    WHISPER_AVAILABLE = True
    print("✅ Whisper loaded (base model)")
except Exception as exc:
    _whisper_model = None
    WHISPER_AVAILABLE = False
    print(f"Whisper unavailable: {exc}")


class TextPayload(BaseModel):
    text: str


class NodeDescriptionPayload(BaseModel):
    label: str
    context: str | None = None
    mindmapId: str | None = None
    nodeId: str | None = None
    force: bool = False


class AuthPayload(BaseModel):
    email: str
    password: str


class SignupPayload(AuthPayload):
    name: str


class ProfilePayload(BaseModel):
    name: str | None = None
    email: str | None = None
    avatarUrl: str | None = None
    currentPassword: str | None = None
    newPassword: str | None = None


class MindmapPayload(BaseModel):
    title: str | None = None
    sourceType: str = "text"
    sourceText: str | None = None
    transcript: str | None = None
    nodes: list[dict] = []
    edges: list[dict] = []
    mediaId: str | None = None


class MediaRecordPayload(BaseModel):
    mindmapId: str | None = None
    originalFileName: str | None = None
    fileType: str | None = None
    sourceType: str = "uploaded_media"
    transcript: str | None = None
    transcriptionSource: str | None = None


def now_utc():
    return datetime.now(timezone.utc)


def serialize_doc(doc):
    if not doc:
        return None
    out = {}
    for key, value in doc.items():
        if isinstance(value, ObjectId):
            out[key] = str(value)
        elif isinstance(value, datetime):
            out[key] = value.isoformat()
        elif isinstance(value, list):
            out[key] = [serialize_doc(v) if isinstance(v, dict) else v for v in value]
        elif isinstance(value, dict):
            out[key] = serialize_doc(value)
        else:
            out[key] = value
    return out


def public_user(user):
    return {
        "id": str(user["_id"]),
        "name": user.get("name", "User"),
        "email": user.get("email", ""),
        "avatarUrl": user.get("avatarUrl", ""),
        "createdAt": user.get("createdAt").isoformat() if user.get("createdAt") else None,
    }


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 180_000)
    return f"pbkdf2_sha256${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        _, salt, expected = stored.split("$", 2)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 180_000).hex()
        return hmac.compare_digest(digest, expected)
    except Exception:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_session(user_id: ObjectId) -> str:
    token = secrets.token_urlsafe(40)
    sessions_col.insert_one({
        "userId": user_id,
        "tokenHash": hash_token(token),
        "createdAt": now_utc(),
        "revokedAt": None,
    })
    return token


def get_current_user(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Missing authentication token")
    token = authorization.split(" ", 1)[1].strip()
    session = sessions_col.find_one({"tokenHash": hash_token(token), "revokedAt": None})
    if not session:
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    user = users_col.find_one({"_id": session["userId"]})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def get_optional_user(authorization: str | None = Header(default=None)):
    if not authorization:
        return None
    try:
        return get_current_user(authorization)
    except HTTPException:
        return None


def parse_object_id(value: str, name: str = "id") -> ObjectId:
    try:
        return ObjectId(value)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid {name}")


# ── Prompt for structured text (notes, articles, etc.) ───────────────────────
MINDMAP_PROMPT = """You are a Mind Map Generator AI. Analyze the given text deeply and convert it into a rich, hierarchical mindmap.

CRITICAL RULES:
1. Output ONLY valid JSON. No markdown, no explanation, no backticks.
2. Create a concise, meaningful hierarchy of 2-3 levels.
3. The root node should be the core topic or title.
4. Level 1 nodes = major themes or categories found in the text.
5. Level 2 nodes = specific concepts, arguments, or subtopics under each theme.
6. Level 3 nodes = supporting details, examples, or key facts.
7. Do not create level 4 nodes.
8. Aim for 10-16 total nodes so the frontend remains fast and interactive.
9. Use distinct, vivid hex colors per level.
10. Each node must have exactly one parent (except root, parentId: null).
11. Labels must be concise (2-6 words max per node).

REQUIRED JSON STRUCTURE:
{{
  "nodes": [
    {{"id": "1", "label": "Main Topic", "parentId": null, "level": 0, "color": "#f97316"}},
    {{"id": "2", "label": "Theme One",  "parentId": "1",  "level": 1, "color": "#6366f1"}},
    {{"id": "3", "label": "Key Concept","parentId": "2",  "level": 2, "color": "#22d3ee"}},
    {{"id": "4", "label": "Detail",     "parentId": "3",  "level": 3, "color": "#a3e635"}}
  ]
}}

TEXT TO CONVERT:
{text}

OUTPUT ONLY THE JSON:"""


# ── Prompt specifically for spoken/transcribed audio ─────────────────────────
TRANSCRIPT_MINDMAP_PROMPT = """You are a Mind Map Generator AI specializing in spoken content. The text below is a TRANSCRIPTION of spoken audio (voice recording, lecture, podcast, meeting, etc.).

Your task: extract the rich knowledge structure from this transcript and build a detailed mindmap.

ANALYSIS STEPS (do internally, output only JSON):
1. Identify the MAIN TOPIC the speaker is discussing.
2. Find all MAJOR THEMES or sections the speaker covers.
3. Extract SPECIFIC POINTS, ARGUMENTS, EXAMPLES the speaker gives for each theme.
4. Capture any ACTION ITEMS, CONCLUSIONS, or KEY TAKEAWAYS mentioned.
5. Note any NAMED CONCEPTS, PEOPLE, TOOLS, or PROCESSES mentioned.

CRITICAL RULES:
1. Output ONLY valid JSON. No markdown, no explanation, no backticks.
2. Create a concise hierarchy of 2-3 levels (10-16 nodes total).
3. Root node = the overall topic/title of what was spoken about.
4. Level 1 = major themes or sections in the talk.
5. Level 2 = specific points, arguments, examples under each theme.
6. Level 3 = supporting details, names, numbers, actionable items.
7. Do not create level 4 nodes.
8. Node labels must be concise: 2-6 words max.
9. Use distinct vivid hex colors per level.
10. Each node must have exactly one parent (except root, parentId: null).
11. Do NOT include filler words, "um", "uh", or meta-commentary about the transcript.

REQUIRED JSON STRUCTURE:
{{
  "nodes": [
    {{"id": "1",  "label": "Talk Title",      "parentId": null, "level": 0, "color": "#f97316"}},
    {{"id": "2",  "label": "Major Theme",     "parentId": "1",  "level": 1, "color": "#6366f1"}},
    {{"id": "3",  "label": "Specific Point",  "parentId": "2",  "level": 2, "color": "#22d3ee"}},
    {{"id": "4",  "label": "Supporting Detail","parentId": "3", "level": 3, "color": "#a3e635"}}
  ]
}}

TRANSCRIPT:
{text}

OUTPUT ONLY THE JSON:"""


NODE_DESCRIPTION_PROMPT = """You explain concepts from a mindmap.

Write a concise, useful description for the selected node.

Rules:
1. Output plain text only. No markdown heading.
2. Keep it between 80 and 140 words.
3. Explain what the concept means, why it matters, and how it relates to the surrounding mindmap context.
4. If context is limited, explain the concept generally without inventing facts.

NODE LABEL:
{label}

MINDMAP CONTEXT:
{context}

DESCRIPTION:"""


def parse_llm_json(content: str) -> dict:
    content = re.sub(r'```json\s*|```', '', content).strip()
    start = content.find('{')
    end = content.rfind('}') + 1
    if start == -1 or end == 0:
        raise ValueError("No JSON object found in response")
    return json.loads(content[start:end])


def limit_mindmap_nodes(nodes: list[dict], max_nodes: int = 16) -> list[dict]:
    if len(nodes) <= max_nodes:
        return nodes
    by_id = {str(node.get("id")): node for node in nodes}
    by_parent = {}
    for node in nodes:
        parent_id = node.get("parentId")
        key = str(parent_id) if parent_id is not None else "__root__"
        by_parent.setdefault(key, []).append(str(node.get("id")))
    root_id = (by_parent.get("__root__") or [str(nodes[0].get("id"))])[0]
    kept = []
    queue = [root_id]
    seen = set()
    while queue and len(kept) < max_nodes:
        node_id = queue.pop(0)
        if not node_id or node_id in seen or node_id not in by_id:
            continue
        seen.add(node_id)
        kept.append(by_id[node_id])
        queue.extend(by_parent.get(node_id, [])[:4])
    kept_ids = {str(node.get("id")) for node in kept}
    for node in kept:
        parent_id = node.get("parentId")
        if parent_id is not None and str(parent_id) not in kept_ids:
            node["parentId"] = None
            node["level"] = 0
    return kept


def is_likely_transcript(text: str) -> bool:
    """Heuristic: spoken language tends to be longer, more informal, less structured."""
    word_count = len(text.split())
    has_spoken_markers = any(m in text.lower() for m in [
        "um", "uh", "you know", "i mean", "basically", "so ", "right,",
        "okay so", "alright", "gonna", "wanna", "kinda", "sorta",
        "like i said", "as i mentioned", "let me", "what i'm saying"
    ])
    # If it came from the /generate endpoint without transcript flag,
    # use length + spoken markers as signal
    return word_count > 80 and has_spoken_markers


@app.post("/auth/signup")
async def signup(payload: SignupPayload):
    email = payload.email.strip().lower()
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        raise HTTPException(status_code=400, detail="Enter a valid email")
    if len(payload.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")

    now = now_utc()
    user_doc = {
        "name": name,
        "email": email,
        "passwordHash": hash_password(payload.password),
        "avatarUrl": "",
        "createdAt": now,
        "updatedAt": now,
        "lastLoginAt": now,
    }
    try:
        result = users_col.insert_one(user_doc)
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="An account with this email already exists")

    user_doc["_id"] = result.inserted_id
    token = create_session(result.inserted_id)
    return {"user": public_user(user_doc), "token": token}


@app.post("/auth/login")
async def login(payload: AuthPayload):
    email = payload.email.strip().lower()
    user = users_col.find_one({"email": email})
    if not user or not verify_password(payload.password, user.get("passwordHash", "")):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    users_col.update_one({"_id": user["_id"]}, {"$set": {"lastLoginAt": now_utc()}})
    token = create_session(user["_id"])
    return {"user": public_user(user), "token": token}


@app.get("/auth/me")
async def me(current_user: dict = Depends(get_current_user)):
    return {"user": public_user(current_user)}


@app.patch("/auth/profile")
async def update_profile(payload: ProfilePayload, current_user: dict = Depends(get_current_user)):
    updates = {}

    if payload.name is not None:
        name = payload.name.strip()
        if not name:
            raise HTTPException(status_code=400, detail="Name is required")
        updates["name"] = name

    if payload.email is not None:
        email = payload.email.strip().lower()
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
            raise HTTPException(status_code=400, detail="Enter a valid email")
        existing = users_col.find_one({"email": email, "_id": {"$ne": current_user["_id"]}})
        if existing:
            raise HTTPException(status_code=409, detail="Email is already in use")
        updates["email"] = email

    if payload.avatarUrl is not None:
        updates["avatarUrl"] = payload.avatarUrl

    if payload.newPassword:
        if len(payload.newPassword) < 8:
            raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
        if not payload.currentPassword or not verify_password(payload.currentPassword, current_user.get("passwordHash", "")):
            raise HTTPException(status_code=401, detail="Current password is incorrect")
        updates["passwordHash"] = hash_password(payload.newPassword)

    if not updates:
        return {"user": public_user(current_user)}

    updates["updatedAt"] = now_utc()
    users_col.update_one({"_id": current_user["_id"]}, {"$set": updates})
    updated_user = users_col.find_one({"_id": current_user["_id"]})
    return {"user": public_user(updated_user)}


@app.post("/auth/logout")
async def logout(authorization: str | None = Header(default=None)):
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        sessions_col.update_one({"tokenHash": hash_token(token)}, {"$set": {"revokedAt": now_utc()}})
    return {"ok": True}


@app.post("/generate")
async def generate_map(payload: TextPayload):
    if not payload.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")

    # Auto-detect if input looks like a transcript
    use_transcript_prompt = is_likely_transcript(payload.text)
    if use_transcript_prompt:
        prompt = TRANSCRIPT_MINDMAP_PROMPT.format(text=payload.text)
    else:
        prompt = MINDMAP_PROMPT.format(text=payload.text)

    try:
        response = client.chat_completion(
            model="meta-llama/Meta-Llama-3-70B-Instruct",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=4000,
            temperature=0.7,
        )
        content = response.choices[0].message.content.strip()
        result = parse_llm_json(content)

        # Sanitise nodes
        for node in result.get("nodes", []):
            node.setdefault("level", 0)
            node.setdefault("color", "#6366f1")
            node.setdefault("parentId", None)
        result["nodes"] = limit_mindmap_nodes(result.get("nodes", []))

        return result

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/generate_from_transcript")
async def generate_map_from_transcript(payload: TextPayload):
    """
    Dedicated endpoint that always uses the transcript-optimised prompt.
    Called by the frontend after a successful /transcribe.
    """
    if not payload.text.strip():
        raise HTTPException(status_code=400, detail="Transcript cannot be empty")

    prompt = TRANSCRIPT_MINDMAP_PROMPT.format(text=payload.text)

    try:
        response = client.chat_completion(
            model="meta-llama/Meta-Llama-3-70B-Instruct",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=4000,
            temperature=0.65,
        )
        content = response.choices[0].message.content.strip()
        result = parse_llm_json(content)

        for node in result.get("nodes", []):
            node.setdefault("level", 0)
            node.setdefault("color", "#6366f1")
            node.setdefault("parentId", None)
        result["nodes"] = limit_mindmap_nodes(result.get("nodes", []))

        return result

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/describe_node")
async def describe_node(payload: NodeDescriptionPayload, current_user: dict | None = Depends(get_optional_user)):
    label = payload.label.strip()
    if not label:
        raise HTTPException(status_code=400, detail="Node label cannot be empty")

    context = (payload.context or "No additional mindmap context was provided.").strip()
    mindmap_oid = parse_object_id(payload.mindmapId, "mindmapId") if payload.mindmapId else None
    if current_user and not payload.force:
      cached = node_descriptions_col.find_one({
          "userId": current_user["_id"],
          "mindmapId": mindmap_oid,
          "nodeId": payload.nodeId,
          "nodeLabel": label,
          "context": context,
      })
      if cached:
          return {"description": cached["description"], "cached": True, "id": str(cached["_id"])}

    prompt = NODE_DESCRIPTION_PROMPT.format(label=label, context=context)

    try:
        response = client.chat_completion(
            model="meta-llama/Meta-Llama-3-70B-Instruct",
            messages=[{"role": "user", "content": prompt}],
            max_tokens=260,
            temperature=0.55,
        )
        description = response.choices[0].message.content.strip()
        description = re.sub(r"^#+\s*", "", description).strip()
        if not description:
            raise ValueError("Empty description returned")
        doc_id = None
        if current_user:
            now = now_utc()
            doc = {
                "userId": current_user["_id"],
                "mindmapId": mindmap_oid,
                "nodeId": payload.nodeId,
                "nodeLabel": label,
                "context": context,
                "description": description,
                "createdAt": now,
                "updatedAt": now,
            }
            if payload.force:
                node_descriptions_col.delete_many({
                    "userId": current_user["_id"],
                    "mindmapId": mindmap_oid,
                    "nodeId": payload.nodeId,
                    "nodeLabel": label,
                    "context": context,
                })
            doc_id = node_descriptions_col.insert_one(doc).inserted_id
        return {"description": description, "cached": False, "id": str(doc_id) if doc_id else None}

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/mindmaps")
async def list_mindmaps(current_user: dict = Depends(get_current_user)):
    docs = list(mindmaps_col.find({"userId": current_user["_id"]}).sort("updatedAt", -1).limit(50))
    return {"mindmaps": [serialize_doc(doc) for doc in docs]}


@app.get("/mindmaps/{mindmap_id}")
async def get_mindmap(mindmap_id: str, current_user: dict = Depends(get_current_user)):
    oid = parse_object_id(mindmap_id, "mindmapId")
    doc = mindmaps_col.find_one({"_id": oid, "userId": current_user["_id"]})
    if not doc:
        raise HTTPException(status_code=404, detail="Mindmap not found")
    return serialize_doc(doc)


@app.post("/mindmaps")
async def save_mindmap(payload: MindmapPayload, current_user: dict = Depends(get_current_user)):
    now = now_utc()
    title = (payload.title or payload.sourceText or payload.transcript or "Untitled Mindmap").strip()
    title = title[:80] + ("..." if len(title) > 80 else "")
    doc = {
        "userId": current_user["_id"],
        "title": title,
        "sourceType": payload.sourceType,
        "sourceText": payload.sourceText or "",
        "transcript": payload.transcript or "",
        "nodes": payload.nodes,
        "edges": payload.edges,
        "createdAt": now,
        "updatedAt": now,
    }
    media_oid = parse_object_id(payload.mediaId, "mediaId") if payload.mediaId else None
    if media_oid:
        doc["mediaId"] = media_oid
    result = mindmaps_col.insert_one(doc)
    doc["_id"] = result.inserted_id
    if media_oid:
        media_uploads_col.update_one(
            {"_id": media_oid, "userId": current_user["_id"]},
            {"$set": {"mindmapId": result.inserted_id, "updatedAt": now}},
        )
    return serialize_doc(doc)


@app.delete("/mindmaps/{mindmap_id}")
async def delete_mindmap(mindmap_id: str, current_user: dict = Depends(get_current_user)):
    oid = parse_object_id(mindmap_id, "mindmapId")
    result = mindmaps_col.delete_one({"_id": oid, "userId": current_user["_id"]})
    node_descriptions_col.delete_many({"mindmapId": oid, "userId": current_user["_id"]})
    media_uploads_col.update_many({"mindmapId": oid, "userId": current_user["_id"]}, {"$set": {"mindmapId": None}})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Mindmap not found")
    return {"ok": True}


@app.post("/media_uploads")
async def save_media_record(payload: MediaRecordPayload, current_user: dict = Depends(get_current_user)):
    now = now_utc()
    doc = {
        "userId": current_user["_id"],
        "mindmapId": parse_object_id(payload.mindmapId, "mindmapId") if payload.mindmapId else None,
        "originalFileName": payload.originalFileName or "",
        "fileType": payload.fileType or "",
        "sourceType": payload.sourceType,
        "transcript": payload.transcript or "",
        "transcriptionSource": payload.transcriptionSource or "",
        "createdAt": now,
        "updatedAt": now,
    }
    result = media_uploads_col.insert_one(doc)
    doc["_id"] = result.inserted_id
    return serialize_doc(doc)


# ── Supported audio/video extensions for Whisper ──────────────────────────────
SUPPORTED_AUDIO_EXTS = {'.mp3', '.mp4', '.wav', '.webm', '.ogg', '.m4a', '.flac', '.mpeg', '.mpga'}

def _get_audio_suffix(filename: str, content_type: str) -> str:
    """Return a safe file extension for the temp file."""
    if filename:
        ext = os.path.splitext(filename)[1].lower()
        if ext in SUPPORTED_AUDIO_EXTS:
            return ext
    # Fall back to content-type sniffing
    ct = (content_type or '').lower()
    if 'webm' in ct:   return '.webm'
    if 'ogg' in ct:    return '.ogg'
    if 'wav' in ct:    return '.wav'
    if 'mp4' in ct:    return '.mp4'
    if 'mpeg' in ct:   return '.mp3'
    return '.mp3'


def _simulate_transcript(filename: str) -> str:
    """
    Return a richer simulated transcript when Whisper is unavailable.
    Uses the filename as a hint for the topic.
    """
    base = os.path.splitext(filename or "audio")[0].replace('_', ' ').replace('-', ' ').title()
    return (
        f"Today I want to talk about {base}. "
        "Let me start with an introduction and give you an overview of the main ideas. "
        "The core methodology involves several important steps. "
        "First, we need to understand the problem we are solving. "
        "Second, we define our approach and the tools we will use. "
        "Third, we implement the solution step by step. "
        "The key benefits include improved efficiency, better outcomes, and reduced complexity. "
        "There are also challenges to consider such as scalability, cost, and team adoption. "
        "For implementation, the first action is to set up the environment. "
        "Then configure the necessary dependencies and run initial tests. "
        "In conclusion, the main takeaways are: understand your goals, iterate quickly, and measure results. "
        "Next steps include a pilot project, stakeholder review, and full rollout."
    )


@app.post("/transcribe")
async def transcribe_media(file: UploadFile = File(...), current_user: dict | None = Depends(get_optional_user)):
    """
    Transcribe an uploaded audio/video file using Whisper.
    Supports: MP3, MP4, WAV, WebM, OGG, M4A, FLAC.
    Requires Whisper so recorded voice and uploaded media use the same reliable transcription path.
    """
    content_type = file.content_type or ''
    suffix = _get_audio_suffix(file.filename or '', content_type)

    if not WHISPER_AVAILABLE:
        raise HTTPException(
            status_code=503,
            detail="Whisper is not available on the backend. Install openai-whisper and ffmpeg, then restart the server.",
        )

    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        # fp16=False avoids errors on CPU-only machines
        result = _whisper_model.transcribe(tmp_path, fp16=False, language=None)
        transcript = result.get("text", "").strip()
        if not transcript:
            raise ValueError("Whisper returned an empty transcript")
        media_id = None
        if current_user:
            now = now_utc()
            media_doc = {
                "userId": current_user["_id"],
                "mindmapId": None,
                "originalFileName": file.filename or "recording",
                "fileType": content_type,
                "sourceType": "voice" if (file.filename or "").startswith("recording-") else "uploaded_media",
                "transcript": transcript,
                "transcriptionSource": "whisper",
                "createdAt": now,
                "updatedAt": now,
            }
            media_id = media_uploads_col.insert_one(media_doc).inserted_id
        return {"transcript": transcript, "source": "whisper", "mediaId": str(media_id) if media_id else None}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Transcription failed: {e}")
    finally:
        try:
            os.unlink(tmp_path)
        except Exception:
            pass


@app.get("/health")
def health():
    return {"status": "ok", "whisper": WHISPER_AVAILABLE}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
