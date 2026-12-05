/** Validates params/query/body with zod. Results go to req.valid (req.query is read-only in Express 5). */
export const validate = (schemas) => (req, _res, next) => {
  req.valid = req.valid ?? {};
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      result.error.requestPart = part;
      throw result.error;
    }
    req.valid[part] = result.data;
  }
  next();
};
