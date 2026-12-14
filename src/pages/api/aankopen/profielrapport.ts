import type { APIRoute } from 'astro';
import { downloadProfileReport } from '../../../lib/commerce/profileReports';
import { privateHeaders, purchaseOwner, purchaseOrders } from '../../../lib/commerce/purchases';

export const GET: APIRoute = async ({cookies, locals, url}) => {
  try {
    const owner = await purchaseOwner(cookies, locals.currentUser);
    if (!owner) return new Response('Open eerst je aankooplink.', {status:401, headers:privateHeaders});
    const orders = (await purchaseOrders(owner)).map(order => order.id);
    return await downloadProfileReport({orders}, url.searchParams.get('id') || '');
  } catch {
    return new Response('Downloaden lukt even niet. Probeer opnieuw.', {status:503, headers:privateHeaders});
  }
};
