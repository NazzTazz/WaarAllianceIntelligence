export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class UnauthorizedError extends AppError {
  constructor() {
    super(401, "unauthorized", "non autorisé");
    this.name = "UnauthorizedError";
  }
}

export class BadRequestError extends AppError {
  constructor(message: string) {
    super(400, "bad_request", message);
    this.name = "BadRequestError";
  }
}

export class ForbiddenScopeError extends AppError {
  constructor() {
    super(403, "forbidden_scope", "identité hors périmètre");
    this.name = "ForbiddenScopeError";
  }
}
