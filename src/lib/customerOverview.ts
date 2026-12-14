import { ADMIN_PAGE_SIZE, adminPage } from './adminPagination';
import { type UserSession, hasPermission } from './adminAuth';
import { auditActor, writeSecurityAudit } from './securityAudit';
import { getSupabaseAdmin } from './supabase/server';
import { listAdminCustomers } from './superAdmin';

export const periods = { all: 'Alle accounts', week: 'Nieuw deze week', month: 'Nieuw deze maand' };
export const choices = {
  status: { all: 'Alle statussen', confirmed: 'Bevestigd', pending: 'Niet bevestigd' },
  aankopen: { all: 'Alle klanten', with: 'Met aankopen', without: 'Zonder aankopen' },
  dossier: { all: 'Alle klanten', with: 'Met dossier', without: 'Zonder dossier' },
};

export function customerFilters(form: FormData | null) {
  function pick<T extends Record<string, string>>(name: string, allowed: T): keyof T & string {
    const value = form?.get(name);
    return typeof value === 'string' && Object.hasOwn(allowed, value) ? value : 'all';
  }
  return {
    periode: pick('periode', periods),
    status: pick('status', choices.status),
    aankopen: pick('aankopen', choices.aankopen),
    dossier: pick('dossier', choices.dossier),
  };
}

type Customer = Awaited<ReturnType<typeof listAdminCustomers>>['items'][number] & {
  confirmed?: boolean;
  lastSignIn?: string | null;
  patientId?: string | null;
  patientStatus?: 'active' | 'archived' | null;
  paidCount?: number;
};

type Directory = {
  items: Customer[];
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  accounts?: number;
  week?: number;
  month?: number;
};

export async function customerOverview(user: UserSession, requestId: string | undefined, form: FormData | null, page: unknown) {
  if (!hasPermission(user, 'customers.read')) throw new Error('forbidden');
  const owner = user.roles.includes('super_admin');
  const q = String(form?.get('q') || '').trim().slice(0, owner ? 254 : 120);
  const filters = customerFilters(owner ? form : null);
  const requested = adminPage(form?.get('pagina') ?? page);
  const load = async (): Promise<Directory> => {
    // Support keeps its original sales-only view. Never send it dossier or login metadata.
    if (!owner) return listAdminCustomers(requested, q);
    await writeSecurityAudit({
      actor: auditActor(user, requestId, '/admin/klanten'),
      action: 'customer.directory_viewed', objectType: 'customer_directory', objectId: user.sub,
    });
    const { data, error } = await getSupabaseAdmin().rpc('dashboard_customer_overview', {
      p_actor: user.sub, p_search: q, p_period: filters.periode, p_confirmation: filters.status,
      p_purchases: filters.aankopen, p_dossier: filters.dossier, p_page: requested, p_size: ADMIN_PAGE_SIZE,
    });
    if (error || !data) throw new Error('customer_overview_unavailable');
    return data;
  };
  const result = await load().catch(() => null);
  return { owner, q, filters, result };
}
