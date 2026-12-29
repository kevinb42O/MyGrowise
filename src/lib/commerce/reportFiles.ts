// The same checks run before transfer and again on the private object before publication.
export async function validReport(file: Blob) {
  return file.size <= 15 * 1024 * 1024 && await file.slice(0, 5).text() === '%PDF-' &&
    (await file.slice(-1024).text()).includes('%%EOF');
}

export async function uploadReport(uploadUrl: string, file: File) {
  const response = await fetch(uploadUrl, {
    method: 'PUT', body: file, credentials: 'omit',
    headers: {'Content-Type': 'application/pdf', 'Cache-Control': 'max-age=0'},
  });
  if (!response.ok) throw new Error('Uploaden mislukt. Controleer het bestand en probeer opnieuw.');
}
