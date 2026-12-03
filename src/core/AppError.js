// An expected failure, such as "post not found" or "invalid cursor".
// Services throw it; the controller's handle() wrapper turns it into the usual JSON error.
// Anything else that is thrown is a bug and becomes a 500.
export default class AppError extends Error {
  constructor(status, message, code, errors = null, data = null) {
    super(message);
    this.status = status;
    this.code = code;
    // Field errors for forms, e.g. { email: ["Email is required"] }
    this.errors = errors;
    // Rarely, an error also carries data, e.g. { isAvailable: false } for a bad username
    this.data = data;
  }
}
