export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

export function badRequest(message, errors) {
  return new HttpError(400, message, errors ? { errors } : {});
}

export function notFoundError(message) {
  return new HttpError(404, message);
}

export function forbidden(message) {
  return new HttpError(403, message);
}

export function conflict(message, code) {
  return new HttpError(409, message, code ? { code } : {});
}
