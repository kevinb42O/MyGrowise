import {readTransferInput,transferMessage} from '../lib/transferMail';
import type {getTransferDelivery} from '../lib/transferDelivery';

const endpoint='/api/admin/informatiemail/verzenden';
const format=(count:number)=>count===1?'1 adres':count+' adressen';
const state=document.querySelector<HTMLElement>('.transfer [data-state]');
const sessionError='Je sessie is verlopen. Meld je in een nieuw tabblad aan en probeer opnieuw.';
const check=document.querySelector<HTMLButtonElement>('.transfer [data-check]');
check?.addEventListener('click',()=>window.location.reload());

function error(problem:HTMLElement,message:string){
  problem.hidden=!message;
  problem.textContent=message;
  if(message)problem.focus();
}
const post=(url:string,body:object)=>fetch(url,{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  signal:AbortSignal.timeout(25000),redirect:'error',credentials:'same-origin',
});

// Only an explicit rejection unlocks sending again. A lost response could hide a successful start.
async function start(body:object,problem:HTMLElement,feedback:HTMLElement,form?:HTMLFormElement){
  error(problem,'');
  feedback.textContent='Verzending starten…';
  try{
    const response=await post(endpoint,body);
    const result=await response.json();
    if(response.ok&&result.started===true){
      form?.dispatchEvent(new Event('form-saved'));
      window.location.reload();
      return true;
    }
    if(response.status>=400&&response.status<500&&result.error){
      feedback.textContent='De verzending is niet gestart.';
      error(problem,response.status===401?sessionError:result.error);
      return false;
    }
  }catch{ /* Check the saved status before allowing another attempt. */ }
  if(check)check.hidden=false;
  feedback.textContent='Verzending niet bevestigd.';
  error(problem,'We weten niet of de verzending is gestart. Controleer de status voor je verdergaat.');
  return true;
}

document.querySelectorAll<HTMLFormElement>('[data-transfer]').forEach(form=>{
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>form.querySelector<T>(s)!;
  const input=(s:string)=>get<HTMLInputElement>(s);
  const fields=get<HTMLFieldSetElement>('fieldset');
  const subject=input('[name=subject]'),body=get<HTMLTextAreaElement>('textarea');
  const search=input('[data-search]'),only=input('[data-picked]'),confirm=input('[data-confirm]');
  const choices=[...form.querySelectorAll<HTMLInputElement>('[name=contact]')];
  const feedback=get('[data-feedback]'),problem=get('[data-problem]');
  const preview=get('[data-review]'),compose=get('[data-compose]');
  const send=get<HTMLButtonElement>('[data-send]');
  const hasSender=!!form.querySelector('[data-reply-to]');
  const selected=()=>choices.filter(c=>c.checked&&!c.disabled);
  const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const packet=()=>readTransferInput({revision:Number(form.dataset.revision),
    subject:subject.value,body:body.value,selection:selected().map(c=>({id:c.value,version:c.dataset.version})),review:false});
  let snapshot:ReturnType<typeof packet>=null;
  const filter=()=>{
    const query=normalize(search.value.trim());
    let visible=0;
    for(const c of choices){
      const row=c.closest('li')!;
      row.hidden=only.checked&&!c.checked||!normalize(row.textContent||'').includes(query);
      if(!row.hidden)visible++;
    }
    get('[data-empty]').hidden=visible>0;
    get('[data-count]').textContent=format(selected().length);
  };
  function showPreview(show:boolean){
    compose.hidden=show;
    preview.hidden=!show;
    get('[data-back]').hidden=send.hidden=!show;
    get('[data-preview]').hidden=get('[data-save]').hidden=show;
    confirm.checked=false;
    confirm.disabled=!hasSender||!snapshot?.selection.length;
    send.disabled=true;
    if(show)preview.querySelector('h2')!.focus();
    else subject.focus();
  }
  form.addEventListener('submit',e=>e.preventDefault());
  // Search, filtering and confirmation never modify the draft.
  for(const field of [search,only,confirm])for(const event of ['change','input'])field.addEventListener(event,e=>e.stopPropagation());
  search.addEventListener('input',filter);
  only.addEventListener('change',filter);
  const consentHint='Vink de bevestiging aan om te kunnen versturen.';
  confirm.addEventListener('change',()=>{
    send.disabled=confirm.disabled||!confirm.checked||!snapshot?.selection.length;
    feedback.textContent=send.disabled?consentHint:'Klaar om te versturen naar '+format(selected().length)+'.';
  });
  form.addEventListener('input',()=>{
    snapshot=null;
    confirm.checked=false;
    send.disabled=true;
    state!.textContent='Niet opgeslagen';
    feedback.textContent='Je wijzigingen zijn nog niet opgeslagen.';
    error(problem,'');
  });
  for(const choice of choices){
    choice.addEventListener('click',event=>{
      if(choice.checked&&selected().some(other=>other!==choice&&other.dataset.address===choice.dataset.address)){
        event.preventDefault();
        feedback.textContent='Dit adres is al gekozen. Je hoeft het maar één keer aan te vinken.';
      }
    });
    choice.addEventListener('change',filter);
  }
  get('[data-back]').addEventListener('click',()=>{
    snapshot=null;
    error(problem,'');
    showPreview(false);
    feedback.textContent='Je kunt de tekst en je selectie nog aanpassen.';
  });
  get('[data-preview]').addEventListener('click',()=>{
    if(fields.disabled||!form.reportValidity())return;
    snapshot=packet();
    if(!snapshot)return error(problem,'Controleer je onderwerp en tekst.');
    error(problem,'');
    const mail=transferMessage(snapshot.subject,snapshot.body);
    get('[data-subject]').textContent=mail.subject;
    get<HTMLIFrameElement>('iframe').srcdoc=mail.html;
    const list=get('[data-preview-list]');
    list.replaceChildren(...selected().map(choice=>{
      const row=document.createElement('li');
      row.textContent=choice.closest('label')!.querySelector('strong')!.textContent+' · '+choice.dataset.address;
      return row;
    }));
    const count=snapshot.selection.length;
    get('[data-preview-count]').textContent=count?
      format(count)+' gekozen. Elke ontvanger krijgt een aparte mail.':
      'Je hebt nog niemand gekozen. Ga terug naar bewerken om ontvangers aan te vinken.';
    send.textContent=count?'Verstuur naar '+format(count):'Verstuur';
    feedback.textContent=count&&hasSender?consentHint:'';
    showPreview(true);
  });
  get('[data-save]').addEventListener('click',async()=>{
    if(fields.disabled||compose.hidden||!form.reportValidity())return;
    const draft=packet();
    if(!draft)return error(problem,'Controleer je onderwerp, tekst en de gekozen adressen.');
    error(problem,'');
    fields.disabled=true;
    feedback.textContent='Opslaan…';
    try{
      const response=await post(form.action,draft);
      const result=await response.json();
      if(!response.ok||result.revision!==draft.revision+1){
        feedback.textContent='Controleer je wijzigingen.';
        return error(problem,response.status===401?sessionError:result.error||'We konden je wijzigingen niet bevestigen.');
      }
      form.dataset.revision=String(result.revision);
      form.dispatchEvent(new Event('form-saved'));
      state!.textContent='Concept';
      document.querySelector('.transfer [data-stale]')?.remove();
      feedback.textContent='Concept opgeslagen met '+format(draft.selection.length)+'. Er is niets verstuurd.';
    }catch{
      feedback.textContent='Je tekst blijft hier staan.';
      error(problem,'Opslaan kon niet worden bevestigd. Open het concept in een nieuw tabblad om het te controleren.');
    }finally{fields.disabled=false;}
  });
  send.addEventListener('click',async()=>{
    if(fields.disabled||preview.hidden||!hasSender||!confirm.checked||!snapshot?.selection.length)return;
    const draft=snapshot;
    send.disabled=true;
    confirm.checked=false;
    if(JSON.stringify(packet())!==JSON.stringify(draft)){
      snapshot=null;
      return error(problem,'Je mail of selectie is veranderd. Ga terug naar bewerken en bekijk het voorbeeld opnieuw.');
    }
    fields.disabled=true;
    const locked=await start({...draft,action:'send',confirmed:true},problem,feedback,form);
    if(locked)send.hidden=true;
    else fields.disabled=false;
  });
  filter();
  fields.disabled=false;
});

document.querySelectorAll<HTMLElement>('[data-delivery]').forEach(root=>{
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>root.querySelector<T>(s)!;
  const feedback=get('[data-feedback]'),problem=get('[data-problem]');
  const retry=root.querySelector<HTMLButtonElement>('[data-retry]');
  const eligible=()=>root.querySelectorAll('[data-recipient][data-status=failed][data-changed=false]').length;
  const rows=new Map([...root.querySelectorAll<HTMLElement>('[data-recipient]')].map(row=>[row.dataset.recipient,row]));
  const totals=[...root.querySelectorAll<HTMLElement>('[data-total]')];
  const date=new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',dateStyle:'medium',timeStyle:'short'});
  let locked=false;
  retry?.addEventListener('click',async()=>{
    const count=eligible();
    if(locked||pending()||!count||!window.confirm('Opnieuw versturen naar '+format(count)+'? Alleen mislukte mails met een ongewijzigd adres worden opnieuw geprobeerd.'))return;
    locked=true;
    retry.disabled=true;
    locked=await start({action:'retry',revision:Number(root.dataset.revision),confirmed:true},problem,feedback);
    retry.disabled=locked;
  });
  const pending=()=>root.querySelector('[data-recipient]:is([data-status=pending],[data-status=sending])');
  const deadline=Date.now()+120000;
  let delay=5000;
  const paused='Je kunt de laatste stand opvragen via ‘Status controleren’.';
  async function poll(){
    if(locked||!pending())return;
    if(Date.now()>=deadline){feedback.textContent=paused;return;}
    if(!document.hidden){
      try{
        const response=await fetch(endpoint,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
        if(!response.ok)throw Error();
        const {delivery}:{delivery:Awaited<ReturnType<typeof getTransferDelivery>>}=await response.json();
        if(locked)return;
        if(!delivery||String(delivery.revision)!==root.dataset.revision||delivery.recipients.length!==rows.size){
          if(retry)retry.disabled=true;
          feedback.textContent='De verzending is intussen gewijzigd. '+paused;
          return;
        }
        for(const entry of delivery.recipients){
          const row=rows.get(entry.patient_id);
          const total=totals.find(t=>t.dataset.total===entry.status);
          if(!row||!total)throw Error();
          row.dataset.status=entry.status;
          row.querySelector('[data-status-label]')!.textContent=total.previousElementSibling!.textContent;
          const time=row.querySelector('time')!;
          time.dateTime=entry.changed_at;
          time.textContent=date.format(new Date(entry.changed_at));
          if(entry.address_changed&&row.dataset.changed==='false'){
            row.dataset.changed='true';
            row.querySelector('[data-recipient-address]')!.textContent='Adres gewijzigd of niet meer beschikbaar';
          }
        }
        for(const total of totals)total.textContent=String(delivery.recipients.filter(row=>row.status===total.dataset.total).length);
        get('[data-unknown]').hidden=!delivery.recipients.some(row=>row.status==='unknown');
        if(retry)retry.hidden=!!pending()||!eligible();
        if(!pending()){
          state!.textContent='Verzendstatus';
          feedback.textContent='Verwerking afgerond. Bekijk de status per ontvanger.';
          return;
        }
      }catch{if(!locked)feedback.textContent='De status kon niet worden bijgewerkt. '+paused;}
    }
    delay=Math.min(20000,delay+5000);
    if(!locked)window.setTimeout(poll,Math.min(delay,Math.max(0,deadline-Date.now())));
  }
  if(pending())window.setTimeout(poll,delay);
});
