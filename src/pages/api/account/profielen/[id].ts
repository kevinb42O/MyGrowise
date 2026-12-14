import type { APIRoute } from 'astro';
import { downloadProfileReport } from '../../../../lib/commerce/profileReports';
import { privateHeaders } from '../../../../lib/commerce/purchases';

export const GET: APIRoute = async ({locals, params}) => {
  try {
    return await downloadProfileReport({customer:locals.currentUser!.sub}, params.id || '');
  } catch {
    return new Response('Downloaden lukt even niet. Probeer opnieuw.', {status:503, headers:privateHeaders});
  }
};
