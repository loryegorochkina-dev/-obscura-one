export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message); this.name = 'AppError'; this.statusCode = statusCode; this.code = code;
  }
}
export class UnauthorizedError extends AppError {
  constructor(message = 'Откройте приложение через Telegram.') { super(401, 'unauthorized', message); }
}
export class ValidationError extends AppError {
  constructor(message: string) { super(400, 'validation_error', message); }
}
export class QuotaExceededError extends AppError {
  constructor() { super(402, 'quota_exceeded', 'Дневной лимит бета-версии исчерпан. Покупки пока отключены.'); }
}
export class LlmUnavailableError extends AppError {
  constructor() { super(503, 'llm_unavailable', 'Не удалось получить проверяемый перевод. Исходный текст остался в поле; успешный перевод не засчитан.'); }
}
