import { profileImages } from './profileImages';

// Editorial details only. Publication status, title, summary and price live in Supabase.
export const profilePresentation = [
  {
    slug: 'stress-en-emotieprofiel',
    eyebrow: 'Een helder vertrekpunt',
    image: profileImages['stress-en-emotieprofiel'],
    features: [
      'Persoonlijk en genuanceerd inzicht',
      'Overzicht van stress- en emotiepatronen',
      'Concrete aanknopingspunten voor je volgende stap',
    ],
  },
  {
    slug: 'hechting-en-relatieprofiel',
    eyebrow: 'Inzicht in verbinding',
    image: profileImages['hechting-en-relatieprofiel'],
    features: [
      'Inzicht in relationele patronen',
      'Aandacht voor behoeften en grenzen',
      'Een basis voor verdere reflectie of begeleiding',
    ],
  },
];

// Keep unfinished profiles visible as previews, without accepting orders.
export const profilesInDevelopment = [
  {
    slug: 'hechting-en-relatieprofiel',
    title: 'Hechting- en relatieprofiel',
    summary: 'We werken aan een profiel rond hechting en relationele patronen.',
    image: profileImages['hechting-en-relatieprofiel'],
  },
];

export const isProfileInDevelopment = (slug: string) =>
  profilesInDevelopment.some((profile) => profile.slug === slug.toLowerCase());

export const practitioners = [
  {
    slug: 'virginie',
    name: 'Virginie',
    role: 'Oprichter · erkend klinisch psychotherapeut',
    focus: 'Jongeren en volwassenen · stress, emotionele belasting, burn-out, depressie, EMDR, hypnotherapie en cognitieve en oplossingsgerichte therapie',
    image: '/images/practitioners/virginie-real.jpg',
  },
  {
    slug: 'margot',
    name: 'Margot',
    role: 'Erkend klinisch psycholoog',
    focus: 'Online psychologische begeleiding en EMDR',
    image: '/images/practitioners/margot-real.jpg',
  },
  {
    slug: 'amy',
    name: 'Amy',
    role: 'Erkend seksuoloog',
    focus: 'Intimiteit, lichaamsbeleving en seksueel welzijn',
    image: '/images/practitioners/amy-real.jpg',
  },
];

// An uploaded replacement must never inherit the old portrait's srcset.
const portraitSizes: Record<string, [number, number, string]> = {
  '/images/practitioners/amy-real.jpg': [1429, 1726, 'amy'],
  '/images/practitioners/margot-real.jpg': [1067, 1600, 'margot'],
  '/images/practitioners/virginie-real.jpg': [1282, 1920, 'virginie'],
};
export function portraitAttributes(image: string) {
  const size = portraitSizes[image];
  if (!size) return {width: 600, height: 750};
  const [width, height, name] = size;
  return {width, height, srcset: `/images/responsive/${name}-800.webp 800w, ${image} ${width}w`};
}

export const homeFaqs = [
  {
    question: 'Waar begin ik als ik nog niet goed weet wat ik nodig heb?',
    answer:
      'Bij ‘Vind je startpunt’ helpen drie korte vragen je kiezen. Je kan ook meteen een gesprek plannen, zelfs als je nog niet goed weet hoe je moet vertellen wat er speelt.',
  },
  {
    question: 'Is een profiel hetzelfde als een diagnose?',
    answer:
      'Nee. Een profiel helpt je om patronen in je antwoorden te herkennen. Het vervangt geen diagnostisch onderzoek of persoonlijk advies van een bevoegde zorgprofessional.',
  },
  {
    question: 'Hoe verloopt online begeleiding?',
    answer:
      'Je kiest met wie je wil praten en wanneer. Zodra je boekt, staat je afspraak vast. Het gesprek verloopt via een beveiligde videoverbinding.',
  },
  {
    question: 'Kan ik alles op mijn eigen tempo doen?',
    answer:
      'Ja, je kan zelfstandig aan de slag met een profiel of een module. Wil je er later met iemand over praten? Dan kan je altijd nog een gesprek plannen.',
  },
];

export const recognitionItems = [
  'Je hoofd blijft doorgaan, ook wanneer je lichaam moe is.',
  'Je merkt dat emoties sneller of intenser binnenkomen.',
  'Je functioneert nog, maar het kost steeds meer energie.',
  'Je wil begrijpen wat er gebeurt vóór je een volgende stap kiest.',
];
