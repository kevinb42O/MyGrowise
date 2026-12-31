import MailIcon from './MailIcon';

// Use only the envelope already present in the list. Never load a remote profile image.
export default function MailInitials({name, address}: {name?:string; address?:string}) {
  const local = address?.split('@')[0] || '';
  const label = name && !name.includes('@') ? name : local;
  const words = label.match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const first = (word = '') => Array.from(word)[0] || '';
  const initials = (first(words[0]) + (words.length > 1 ? first(words.at(-1)) : '')).toLocaleUpperCase('nl-BE');
  const tone = Array.from((local || label).toLowerCase()).reduce((value, char) =>
    (value * 31 + char.codePointAt(0)!) % 5,0);
  return <span className="mb-initials" aria-hidden="true" data-tone={tone} dir="auto">
    {initials || <MailIcon name="unread" size={16}/>}
  </span>;
}
