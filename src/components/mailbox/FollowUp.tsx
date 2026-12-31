import {useLayoutEffect,useId,useRef,useState} from 'react';
import {dayInBrussels,followUpLabel,nextDay} from '../../lib/mailbox/followUpDate';
import MailIcon from './MailIcon';

type Props = {
  date?:string;
  busy:boolean;
  onSchedule:(date:string)=>Promise<boolean>;
  onStop:()=>void;
};

export default function FollowUp({date,busy,onSchedule,onStop}:Props) {
  const panel = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [expanded,setExpanded] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (expanded) group.current?.scrollIntoView({block:'nearest'});
  },[expanded]);
  const today = dayInBrussels();
  const tomorrow = nextDay(today);
  const [value,setValue] = useState(today);
  function close() {
    setExpanded(false);
    toggle.current?.focus({preventScroll:true});
  }
  return <div ref={group} className="mb-follow" onKeyDown={event => {
    if (expanded && event.key === 'Escape') {event.stopPropagation(); close();}
  }}>
    <button type="button" ref={toggle} aria-expanded={expanded} aria-controls={panel}
      data-due={!!date && date <= today} onClick={()=>{
        setValue(date && date >= today ? date : today);
        setExpanded(!expanded);
      }}>
      <MailIcon name="appointment" size={16}/>Opvolgdatum
      {date && <time dateTime={date}>{followUpLabel(date,today)}</time>}
      <MailIcon name={expanded ? 'down' : 'right'} size={14}/>
    </button>
    <form id={panel} hidden={!expanded} onSubmit={async event=>{
      event.preventDefault();
      if (await onSchedule(value)) close();
    }}>
      <fieldset disabled={busy}>
        <legend>Wanneer wil je deze mail opvolgen?</legend>
        <div>
          <button type="button" aria-pressed={value === today} onClick={()=>setValue(today)}>Vandaag</button>
          <button type="button" aria-pressed={value === tomorrow} onClick={()=>setValue(tomorrow)}>Morgen</button>
          <input type="date" aria-label="Kies een opvolgdatum" value={value} min={today} required
            onChange={event=>setValue(event.currentTarget.value)}/>
        </div>
        <div>
          <button type="submit" className="mb-button mb-primary">Datum bewaren</button>
          <button type="button" onClick={close}>Annuleren</button>
          {date && <button type="button" onClick={()=>{onStop(); close();}}>Opvolging stoppen</button>}
        </div>
      </fieldset>
    </form>
  </div>;
}
