import type { APIRoute } from 'astro';
import { clientRecordsBaseForRequest } from '../../../../../lib/clientRecordNavigation';
import { isTrustedFormOrigin } from '../../../../../lib/adminAuth';

// Old forms must return to the dossier to review both identities before linking.
export const POST: APIRoute = ({request,params,redirect}) => {
  if (!isTrustedFormOrigin(request)) return new Response('Ongeldige aanvraag.', {status:403});
  return redirect(`${clientRecordsBaseForRequest(request)}/${encodeURIComponent(params.id || '')}?onderdeel=gegevens`,303);
};
