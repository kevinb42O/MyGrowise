/** Stable storage values, shared by forms, records and queued mail. */
export const salutationLabels: Record<string, string> = {
 '': 'Geen aanhef', heer: 'Heer', meneer: 'Meneer', mevrouw: 'Mevrouw',
 heer_mevrouw: 'Heer/mevrouw', guardians: 'Ouder(s)/verzorger(s) van', couple: 'Echtpaar',
};
export function patientGreeting(name: string, salutation = ''): string {
 const label = Object.hasOwn(salutationLabels,salutation) ? salutationLabels[salutation] : '';
 const recipient = name.trim();
 if (!recipient) return 'Dag,';
 if (!label || !salutation) return `Dag ${recipient},`;
 if (salutation === 'guardians') return `Beste ouder of verzorger van ${recipient},`;
 if (salutation === 'heer_mevrouw') return `Beste heer of mevrouw ${recipient},`;
 return `Beste ${label.toLocaleLowerCase('nl-BE')} ${recipient},`;
}
