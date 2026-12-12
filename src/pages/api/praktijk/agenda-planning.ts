import { planningRoute } from '../../../lib/agendaPlanning';
export const prerender = false;
export const GET = planningRoute(true);
export const POST = GET;
