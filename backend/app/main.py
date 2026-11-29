from collections.abc import Awaitable, Callable

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app.api.expansion import router as expansion_router
from app.api.expenses import router as expenses_router
from app.api.health import router as health_router
from app.api.homes import router as homes_router
from app.api.household import router as household_router
from app.api.me import router as me_router

app = FastAPI(title="Shared Home API", version="0.1.0")
app.include_router(health_router)
app.include_router(me_router)
app.include_router(homes_router)
app.include_router(expenses_router)
app.include_router(household_router)
app.include_router(expansion_router)

ERROR_CODES = {
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    409: "conflict",
    422: "validation_error",
}


@app.middleware("http")
async def no_store_private(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/api/v1/") and path != "/api/v1/health":
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(HTTPException)
async def http_exception_handler(
    _request: Request, exc: HTTPException
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": ERROR_CODES.get(exc.status_code, "request_error"),
                "message": str(exc.detail),
                "fields": {},
            }
        },
        headers=exc.headers,
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    fields: dict[str, str] = {}
    for error in exc.errors():
        location = [str(part) for part in error["loc"] if part != "body"]
        if location:
            fields[".".join(location)] = str(error["msg"])
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "validation_error",
                "message": "Validation failed.",
                "fields": fields,
            }
        },
    )
