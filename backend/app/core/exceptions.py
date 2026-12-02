from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

FIELD_LABELS = {
    "amount": "Total Amount",
    "my_share_amount": "My Share",
    "share_amount": "Split Share Amount",
    "description": "Description",
    "transaction_at": "Date & Time",
    "category_id": "Category",
    "bank_account_id": "Account / Card",
    "paid_by_person_id": "Paid By",
    "from_account_id": "From Account",
    "to_account_id": "To Account",
    "transfer_at": "Transfer Date",
    "bank_name": "Bank / Provider Name",
    "account_number": "Account Number",
    "account_type": "Account Type",
    "current_balance": "Current Balance",
    "name": "Name",
    "email": "Email",
    "phone": "Phone",
    "currency": "Currency",
    "bin_retention_days": "Recycle Bin Retention Days",
    "person_id": "Contact",
    "mode": "Settlement Mode",
    "type": "Type",
}


class AppError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 400):
        self.code = code
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def _format_validation_error(err: dict) -> str:
    msg = str(err.get("msg", "Invalid value."))
    if msg.startswith("Value error, "):
        msg = msg[len("Value error, "):]

    loc = [p for p in err.get("loc", []) if p not in ("body", "query", "path")]
    # Ignore integer list indices when picking the human field label
    named_parts = [p for p in loc if isinstance(p, str)]
    if not named_parts:
        return msg

    field_key = named_parts[-1]
    label = FIELD_LABELS.get(field_key, field_key.replace("_", " ").title())
    return f"{label}: {msg}"


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": {"code": exc.code, "message": exc.message}},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        formatted = [_format_validation_error(err) for err in exc.errors()]
        combined_message = " ".join(formatted) if formatted else "Invalid request data."
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": combined_message,
                    "details": formatted,
                }
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": f"HTTP_{exc.status_code}",
                    "message": str(exc.detail or f"Request failed with status {exc.status_code}."),
                }
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected server error occurred. Please check your inputs and try again.",
                }
            },
        )
