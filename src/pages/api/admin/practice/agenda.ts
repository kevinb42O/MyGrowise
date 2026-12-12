import { planningRoute } from '../../../../lib/agendaPlanning';
export const prerender = false;
export const GET = planningRoute(false);
export const POST = GET;
