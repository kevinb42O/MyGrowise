// Only explicit JSON requests use the in-place form feedback.
export function practiceSaveResponse(request: Request, path: string, error = '') {
  if (request.headers.get('accept') !== 'application/json') return null;
  return Response.json(error ? { error } : { saved: true, path }, {
    status: error ? 422 : 200,
    headers: { 'cache-control': 'private, no-store' },
  });
}
