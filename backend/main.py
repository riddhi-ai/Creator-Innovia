"""Creator Innovia — modular local-development FastAPI application."""
from contextlib import asynccontextmanager
from pathlib import Path
from starlette.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, RedirectResponse

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from database import client, db, connect, create_indexes
from app_config import PRODUCTION, ALLOWED_HOSTS
from auth import check_origin
import auth
import expenses
import collaborations
import tasks
import team
import matches
import calendar_api
import showcases


@asynccontextmanager
async def lifespan(app):
    connect()
    create_indexes()
    if PRODUCTION:
        from email_verification import check_provider_config
        check_provider_config()
    yield
    client.close()


app = FastAPI(
    title="Creator Innovia API",
    version="5.0",
    docs_url=None if PRODUCTION else "/docs",
    redoc_url=None if PRODUCTION else "/redoc",
    openapi_url=None if PRODUCTION else "/openapi.json",
    lifespan=lifespan,
)
# Loopback-only local application; no public deployment or cross-origin frontend.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=ALLOWED_HOSTS)

@app.middleware("http")
async def harden(request: Request, call_next):
    # Reject LAN/public connections even if someone accidentally binds to 0.0.0.0.
    if not PRODUCTION and (request.client is None or request.client.host not in ("127.0.0.1","::1")):
        return JSONResponse(status_code=403,content={"detail":"This local application accepts loopback clients only."})
    response = await call_next(request)
    if PRODUCTION:
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    if request.url.path.startswith("/workspace"):
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
            "font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; "
            "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
        )
    return response


FRONTEND = Path(__file__).resolve().parent.parent / "frontend"

@app.get("/workspace", include_in_schema=False)
def workspace_redirect():
    return RedirectResponse("/workspace/")

@app.get("/workspace/", include_in_schema=False)
def workspace():
    return FileResponse(FRONTEND / "index.html",media_type="text/html")

@app.get("/workspace/src/{filename}", include_in_schema=False)
def workspace_asset(filename: str):
    allowed = {"app.js":"text/javascript","styles.css":"text/css","workspace-extras.css":"text/css"}
    if filename not in allowed or not (FRONTEND/"src"/filename).is_file():
        return JSONResponse(status_code=404,content={"detail":"Asset not found."})
    return FileResponse(FRONTEND/"src"/filename,media_type=allowed[filename])


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    # Do not return passwords, invite codes or raw submitted values.
    return JSONResponse(status_code=422, content={
        "detail": [{"loc": e["loc"], "msg": e["msg"], "type": e["type"]}
                   for e in exc.errors()]
    })


@app.exception_handler(PyMongoError)
async def database_error(request: Request, exc: PyMongoError):
    # Do not expose database credentials, connection details or raw exceptions.
    return JSONResponse(status_code=503, content={
        "detail": "Database operation failed. Check the backend and Atlas connection."
    })


@app.get("/", tags=["System"])
def home():
    if PRODUCTION:
        return RedirectResponse("/workspace/", status_code=303)
    return {"message": "Creator Innovia Backend Running", "workspace": "/workspace/"}


@app.get("/health", tags=["System"])
def health():
    client.admin.command("ping")
    return {"database": "Connected"}


app.include_router(auth.router)
app.include_router(expenses.router)
app.include_router(collaborations.router)
app.include_router(tasks.router)
app.include_router(team.router)

app.include_router(matches.router)

app.include_router(calendar_api.router)

app.include_router(showcases.router)
