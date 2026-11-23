export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function notFound(message = "Không tìm thấy tài nguyên"): ApiError {
  return new ApiError(404, "NOT_FOUND", message);
}

export function forbidden(message = "Bạn không có quyền thực hiện thao tác này"): ApiError {
  return new ApiError(403, "FORBIDDEN", message);
}

export function unauthorized(message = "Bạn cần đăng nhập"): ApiError {
  return new ApiError(401, "UNAUTHENTICATED", message);
}

export function badRequest(code: string, message: string, details?: unknown): ApiError {
  return new ApiError(400, code, message, details);
}

export function conflict(code: string, message: string, details?: unknown): ApiError {
  return new ApiError(409, code, message, details);
}

export function unprocessable(code: string, message: string, details?: unknown): ApiError {
  return new ApiError(422, code, message, details);
}

export function payloadTooLarge(
  code = "PAYLOAD_TOO_LARGE",
  message = "Dung lượng request vượt quá giới hạn cho phép",
): ApiError {
  return new ApiError(413, code, message);
}
