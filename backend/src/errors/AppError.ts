export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'USER_SANCTIONED'
  | 'NOT_FOUND'
  | 'BOOK_OUT_OF_STOCK'
  | 'DUPLICATE_BOOK_LOAN'
  | 'MAX_SIMULTANEOUS_LOANS'
  | 'LOAN_NOT_RENEWABLE_STATUS'
  | 'MAX_RENEWALS_REACHED'
  | 'DUPLICATE_REVIEW'
  | 'DUPLICATE_ISBN'
  | 'INVALID_STOCK_OPERATION'
  | 'BAD_REQUEST'
  | 'CONFLICT'
  | 'INTERNAL_SERVER_ERROR';

export interface ErrorDetail {
  field?: string;
  message: string;
}

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly details?: ErrorDetail[];
  public readonly isOperational: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    statusCode: number = 400,
    details?: ErrorDetail[]
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;
  }

  static unauthorized(
    message = 'Debes iniciar sesión para realizar esta acción.'
  ): AppError {
    return new AppError('UNAUTHORIZED', message, 401);
  }

  static forbidden(
    message = 'No tienes permisos suficientes para acceder a este recurso.'
  ): AppError {
    return new AppError('FORBIDDEN', message, 403);
  }

  static userSanctioned(
    message = 'Tu cuenta está sancionada por tener préstamos en mora. Devuelve los libros atrasados para desbloquear tu cuenta.'
  ): AppError {
    return new AppError('USER_SANCTIONED', message, 403);
  }

  static notFound(message = 'El recurso solicitado no fue encontrado.'): AppError {
    return new AppError('NOT_FOUND', message, 404);
  }

  static bookOutOfStock(
    message = 'Este libro se encuentra temporalmente agotado. Puedes agregarlo a tu lista de deseos para monitorear su disponibilidad.'
  ): AppError {
    return new AppError('BOOK_OUT_OF_STOCK', message, 409);
  }

  static duplicateBookLoan(
    message = 'Ya tienes una solicitud o préstamo activo para un ejemplar de este mismo libro.'
  ): AppError {
    return new AppError('DUPLICATE_BOOK_LOAN', message, 409);
  }

  static maxSimultaneousLoans(
    message = 'Has alcanzado el límite máximo de 3 libros prestados o solicitados simultáneamente.'
  ): AppError {
    return new AppError('MAX_SIMULTANEOUS_LOANS', message, 422);
  }

  static loanNotRenewableStatus(
    message = 'Solo se pueden renovar préstamos activos cuya fecha límite de entrega aún no haya vencido.'
  ): AppError {
    return new AppError('LOAN_NOT_RENEWABLE_STATUS', message, 400);
  }

  static maxRenewalsReached(
    message = 'Este préstamo ya alcanzó el límite máximo de 1 renovación permitida.'
  ): AppError {
    return new AppError('MAX_RENEWALS_REACHED', message, 422);
  }

  static duplicateReview(
    message = 'Ya has publicado una reseña para este libro. Puedes editar o eliminar tu reseña existente.'
  ): AppError {
    return new AppError('DUPLICATE_REVIEW', message, 409);
  }

  static duplicateIsbn(
    message = 'Ya existe un libro registrado en el catálogo con este código ISBN.'
  ): AppError {
    return new AppError('DUPLICATE_ISBN', message, 409);
  }

  static invalidStockOperation(
    message = 'Operación de inventario inválida.'
  ): AppError {
    return new AppError('INVALID_STOCK_OPERATION', message, 400);
  }

  static badRequest(message: string, details?: ErrorDetail[]): AppError {
    return new AppError('BAD_REQUEST', message, 400, details);
  }

  static validation(message: string, details?: ErrorDetail[]): AppError {
    return new AppError('VALIDATION_ERROR', message, 400, details);
  }
}
