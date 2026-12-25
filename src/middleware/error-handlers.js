export function notFound(req, res) {
  res.status(404).json({ message: "Route not found" });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ message: "Request body is not valid JSON" });
  }

  if (error.type === "entity.too.large") {
    return res.status(413).json({ message: "Request body is too large" });
  }

  if (error.code === 11000) {
    return res.status(409).json({
      message: error.conflictMessage || "This record already exists",
      code: "DUPLICATE",
    });
  }

  const status = error.status || error.statusCode || 500;

  if (status >= 500) {
    console.error(error);
    return res
      .status(500)
      .json({ message: "Something went wrong on the server" });
  }

  const body = { message: error.message };
  if (error.code && typeof error.code === "string") body.code = error.code;
  if (error.errors) body.errors = error.errors;

  res.status(status).json(body);
}
