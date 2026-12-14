import { renderMessage } from './emailTemplate';
import { UPDATE_STATES, updateDate, type UpdateState } from './platformUpdateTypes';
import { SITE_ORIGIN } from './site';
export type UpdateFeedbackPayload = {
  comment_id: string;
  slug: string;
  title: string;
  summary: string;
  status: UpdateState;
  next_step: string;
  category: string;
  audience: 'website' | 'dashboard';
  author_name: string;
  author_email: string | null;
  body: string;
  created_at: string;
  parent_body?: string | null;
  milestone_title?: string | null;
};
export function updateFeedbackMailContent(p: UpdateFeedbackPayload) {
  const url = `${SITE_ORIGIN}/admin/updates/${encodeURIComponent(p.slug)}#feedback-title`;
  const subject = `Feedback van ${p.author_name.replace(/[\r\n]/g, ' ')} · ${p.title.replace(/[\r\n]/g, ' ')} — MyGrowise`;
  const details: [string, string][] = [
    ['Van', p.author_name],
    ['Onderwerp', p.title],
    ['Omgeving', p.audience === 'website' ? 'Website' : 'Dashboard'],
    ['Onderdeel', p.category],
    ['Voortgang', UPDATE_STATES[p.status]],
    ['Geplaatst', updateDate(p.created_at)],
  ];
  const sections = [
    { title: 'Waar gaat deze update over?', body: p.summary },
    ...(p.next_step ? [{ title: 'Wat volgt er nog?', body: p.next_step }] : []),
    ...(p.parent_body ? [{ title: 'Het eerdere bericht', body: p.parent_body }] : []),
    ...(p.milestone_title ? [{ title: 'Over deze stap', body: p.milestone_title }] : []),
  ];
  return renderMessage(subject, {
    title: 'Een reactie bij je update',
    preheader: `${p.author_name} heeft gereageerd op ‘${p.title}’.`,
    greeting: 'Dag Kevin,',
    paragraphs: [`${p.author_name} schreef je over ‘${p.title}’.`],
    highlight: { label: 'Reactie', body: p.body },
    details, sections,
    action: { label: 'Antwoord bij de update', url },
    note: 'Antwoord in het dashboard. Zo blijft het gesprek bij de update. Een antwoord per mail verschijnt daar niet.',
  });
}
