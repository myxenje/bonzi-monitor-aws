import json
import logging
import os
import re
import time
import unicodedata
import pymysql
import secrets
import threading
from dbutils.pooled_db import PooledDB
from flask import Flask, g, jsonify, request
from pymysql.cursors import DictCursor
from werkzeug.exceptions import HTTPException

LOG_FILE = os.getenv("LOG_FILE", "/var/log/bonzi/app.log")

class JsonFormatter(logging.Formatter):
    def format(self, record):
        data = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "msg": record.getMessage(),
        }
        data.update(getattr(record, "fields", {}))
        if record.exc_info:
            data["exc"] = self.formatException(record.exc_info)
        return json.dumps(data, ensure_ascii=False)


log = logging.getLogger("bonzi")
log.setLevel(logging.INFO)
try:
    _h = logging.FileHandler(LOG_FILE)
except OSError:  
    _h = logging.StreamHandler()
_h.setFormatter(JsonFormatter())
log.addHandler(_h)

pool = PooledDB(
    creator=pymysql,
    maxconnections=int(os.getenv("DB_POOL_MAX", "20")),
    mincached=0,
    blocking=True,       
    ping=1,              
    host=os.getenv("DB_HOST", "localhost"),
    port=int(os.getenv("DB_PORT", "3306")),
    user=os.getenv("DB_USER", "bonzi_app"),
    password=os.getenv("DB_PASSWORD", ""),
    database=os.getenv("DB_NAME", "bonzi"),
    charset="utf8mb4",
    cursorclass=DictCursor,
    autocommit=True,
    connect_timeout=5,
)


def db(sql, args=None, fetch="all"):
    """Executa uma query e acumula o tempo gasto no banco da requisicao atual."""
    t0 = time.perf_counter()
    conn = pool.connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, args)
            if fetch == "all":
                return cur.fetchall()
            if fetch == "one":
                return cur.fetchone()
            return cur.rowcount
    finally:
        conn.close()
        g.db_ms = getattr(g, "db_ms", 0.0) + (time.perf_counter() - t0) * 1000

app = Flask(__name__)
app.json.ensure_ascii = False

#test stress
STRESS_ENABLED = os.getenv(
    "STRESS_TEST_ENABLED", "false"
).lower() == "true"

STRESS_TOKEN = os.getenv("STRESS_TEST_TOKEN", "")

_STRESS_MAX_MEMORY_BYTES = 32 * 1024 * 1024

_stress_memory = []
_stress_memory_bytes = 0

_stress_lock = threading.Lock()
_stress_cpu_lock = threading.Lock()

_stress_cleanup_timer = None
_stress_cleanup_generation = 0

@app.before_request
def _start():
    g.t0 = time.perf_counter()
    g.db_ms = 0.0

@app.errorhandler(Exception)
def _error(exc):
    if isinstance(exc, HTTPException):
        return jsonify(error=exc.description), exc.code
    log.error("erro nao tratado", exc_info=exc, extra={"fields": {"endpoint": request.path}})
    return jsonify(error="O Bonzi travou! Tente de novo."), 500


def clean(value, max_len):
    return (value or "").strip()[:max_len]

def _release_stress_memory(generation):
    global _stress_memory_bytes, _stress_cleanup_timer

    with _stress_lock:
        if generation != _stress_cleanup_generation:
            return

        _stress_memory.clear()
        _stress_memory_bytes = 0
        _stress_cleanup_timer = None

def _schedule_stress_cleanup_locked():
    global _stress_cleanup_timer, _stress_cleanup_generation

    _stress_cleanup_generation += 1

    if _stress_cleanup_timer is not None:
        _stress_cleanup_timer.cancel()

    _stress_cleanup_timer = threading.Timer(
        6.0,
        _release_stress_memory,
        args=(_stress_cleanup_generation,)
    )

    _stress_cleanup_timer.daemon = True
    _stress_cleanup_timer.start()

def _clear_stress_memory_now():
    global _stress_memory_bytes
    global _stress_cleanup_timer
    global _stress_cleanup_generation

    with _stress_lock:
        _stress_cleanup_generation += 1

        if _stress_cleanup_timer is not None:
            _stress_cleanup_timer.cancel()

        _stress_cleanup_timer = None

        _stress_memory.clear()
        _stress_memory_bytes = 0

@app.post("/api/stress")
def stress():

    global _stress_memory_bytes

#verifica teste
    if not STRESS_ENABLED:
        return jsonify(error="Teste de stress desativado."), 404
    if not STRESS_TOKEN:
        return jsonify(error="Token nao configurado no backend."), 503
    supplied_token = request.headers.get("X-Stress-Token", "")
    if not secrets.compare_digest(supplied_token, STRESS_TOKEN):
        return jsonify(error="Token invalido."), 403
    body = request.get_json(silent=True) or {}
    action = body.get("action", "load")
    
#stopa stress
    if action == "stop":
        _clear_stress_memory_now()
        return jsonify(status="stopped")
    if action != "load":
        return jsonify(error="Acao invalida."), 400
    level = body.get("level")
    if type(level) is not int or not 1 <= level <= 10:
        return jsonify(error="Nivel deve estar entre 1 e 10."), 400
    if not _stress_cpu_lock.acquire(blocking=False):
        return jsonify(error="Carga ocupada. Tente novamente."), 429

    try:

#consumo ram
        with _stress_lock:
            remaining = (
                _STRESS_MAX_MEMORY_BYTES - _stress_memory_bytes
            )
            chunk_size = min(
                640 * 1024 * level,
                remaining
            )
            if chunk_size > 0:
                memory_chunk = bytearray(chunk_size)
                for offset in range(0, chunk_size, 4096):
                    memory_chunk[offset] = 1
                _stress_memory.append(memory_chunk)
                _stress_memory_bytes += chunk_size
            _schedule_stress_cleanup_locked()
            memory_mb = round(
                _stress_memory_bytes / (1024 * 1024), 2
            )

#consumo cpu
        cpu_seconds = 0.05 * level
        deadline = time.perf_counter() + cpu_seconds
        counter = 1
        while time.perf_counter() < deadline:
            counter = (counter * 3 + 1) % 10000019
    finally:
        _stress_cpu_lock.release()
    return jsonify(
        status="running",
        level=level,
        worker_memory_mb=memory_mb,
        cpu_ms=round(cpu_seconds * 1000)
    )

#rotas
@app.get("/api/health")
def health():
    try:
        db("SELECT 1", fetch="one")
        return jsonify(status="ok", db="up", db_ms=round(g.db_ms, 1))
    except Exception as exc:
        log.error("health: banco indisponivel", extra={"fields": {"error": str(exc)}})
        return jsonify(status="degraded", db="down"), 503

@app.get("/api/joke")
def joke():
    row = db("SELECT text FROM bonzi_phrases WHERE category='piada' ORDER BY RAND() LIMIT 1", fetch="one")
    return jsonify(text=row["text"] if row else "Hoje eu estou sem piadas.")

KEYWORDS = {
    "piada":       ["piada", "piadas", "engracado", "rir", "humor", "graca"],
    "banana":      ["banana", "bananas", "fruta", "macaco"],
    "virus":       ["virus", "malware", "hacker", "trojan", "infectado", "antivirus"],
    "download":    ["download", "baixar", "baixei", "torrent", "instalar"],
    "agradecimento": ["obrigado", "obrigada", "valeu", "thanks", "brigado"],
    "despedida":   ["tchau", "adeus", "flw", "xau", "ate mais", "ate logo", "fui"],
    "saudacao":    ["oi", "ola", "eae", "e ai", "salve", "opa", "bom dia", "boa tarde", "boa noite", "hello", "hey"],
}
_PATTERNS = [
    (cat, re.compile(r"\b(?:" + "|".join(re.escape(w) for w in words) + r")\b"))
    for cat, words in KEYWORDS.items()
]

def normalize(text):
    text = unicodedata.normalize("NFD", text.lower())
    return "".join(ch for ch in text if unicodedata.category(ch) != "Mn")

def detect_category(msg):
    norm = normalize(msg)
    return next((cat for cat, pat in _PATTERNS if pat.search(norm)), "resposta")

@app.post("/api/chat")
def chat():
    body = request.get_json(silent=True) or {}
    user, msg = clean(body.get("user"), 30), clean(body.get("message"), 280)
    if not user or not msg:
        return jsonify(error="Informe seu nome e uma mensagem."), 400
    category = detect_category(msg)
    row = db("SELECT text FROM bonzi_phrases WHERE category=%s ORDER BY RAND() LIMIT 1", (category,), "one")
    if not row and category != "resposta":
        row = db("SELECT text FROM bonzi_phrases WHERE category='resposta' ORDER BY RAND() LIMIT 1", fetch="one")
    reply = row["text"] if row else "..."
    db("INSERT INTO bonzi_messages (username, message, reply) VALUES (%s,%s,%s)", (user, msg, reply), None)
    return jsonify(user=user, message=msg, reply=reply), 201

@app.get("/api/messages")
def messages():
    rows = db(
        "SELECT id, username, message, reply, "
        "DATE_FORMAT(created_at, '%d/%m %H:%i:%s') AS created_at "
        "FROM bonzi_messages "
        "ORDER BY id DESC "
        "LIMIT 20"
    )
    return jsonify(rows)

@app.post("/api/banana")
def banana():
    user = clean((request.get_json(silent=True) or {}).get("user"), 30)
    if not user:
        return jsonify(error="Informe seu nome."), 400
    db("INSERT INTO bonzi_bananas (username, bananas) VALUES (%s, 1) "
       "ON DUPLICATE KEY UPDATE bananas = bananas + 1", (user,), None)
    row = db("SELECT bananas FROM bonzi_bananas WHERE username=%s", (user,), "one")
    return jsonify(user=user, bananas=row["bananas"])

@app.get("/api/ranking")
def ranking():
    rows = db(
        "SELECT username, bananas "
        "FROM bonzi_bananas "
        "ORDER BY bananas DESC, updated_at DESC "
        "LIMIT 10"
    )
    response = jsonify(rows)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    return response

@app.get("/api/stats")
def stats():
    m = db("SELECT COUNT(*) AS n FROM bonzi_messages", fetch="one")
    b = db("SELECT CAST(COALESCE(SUM(bananas),0) AS UNSIGNED) AS n FROM bonzi_bananas", fetch="one")
    u = db("SELECT COUNT(*) AS n FROM (SELECT username FROM bonzi_messages "
           "UNION SELECT username FROM bonzi_bananas) v", fetch="one")
    response = jsonify(messages=m["n"], bananas=b["n"], users=u["n"])
    response.headers["Cache-Control"] = "no-store"
    return response

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000)