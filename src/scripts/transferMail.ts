import {readTransferInput,transferMessage} from '../lib/transferMail';

document.querySelectorAll<HTMLFormElement>('[data-transfer]').forEach(form=>{
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>form.querySelector<T>(s)!;
  const input=(s:string)=>get<HTMLInputElement>(s);
  const fields=get<HTMLFieldSetElement>('fieldset');
  const subject=input('[name=subject]'), body=get<HTMLTextAreaElement>('textarea');
  const search=input('[data-search]'), only=input('[data-picked]'), confirm=input('[data-confirm]');
  const choices=[...form.querySelectorAll<HTMLInputElement>('[name=contact]')];
  const feedback=get('[data-feedback]'),problem=get('[data-problem]');
  const preview=get('[data-review]'),compose=get('[data-compose]');
  const approve=get<HTMLButtonElement>('[data-approve]');
  const saveDraft=get<HTMLButtonElement>('[data-save]');
  const state=document.querySelector<HTMLElement>('[data-state]')!;
  const selected=()=>choices.filter(c=>c.checked&&!c.disabled);
  const format=(count:number)=>count===1?'1 adres':count+' adressen';
  const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const packet=(review:boolean)=>readTransferInput({revision:Number(form.dataset.revision),
    subject:subject.value,body:body.value,selection:selected().map(c=>({id:c.value,version:c.dataset.version})),review});
  let approved=state.textContent==='Nagekeken'?JSON.stringify(packet(false)):null;
  const unchangedApproval=()=>approved!==null&&JSON.stringify(packet(false))===approved;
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
  const error=(message:string)=>{
    problem.hidden=!message;
    problem.textContent=message;
    if(message)problem.focus();
  };
  function showPreview(show:boolean){
    compose.hidden=show;
    preview.hidden=!show;
    get('[data-back]').hidden=approve.hidden=!show;
    get('[data-preview]').hidden=get('[data-save]').hidden=show;
    confirm.checked=false;
    confirm.disabled=selected().length===0||unchangedApproval();
    approve.disabled=true;
    if(show)preview.querySelector('h2')!.focus();
    else subject.focus();
  }
  form.addEventListener('submit',e=>e.preventDefault());
  // Search and filtering do not change the draft or its approval.
  for(const field of [search,only,confirm])for(const event of ['change','input'])field.addEventListener(event,e=>e.stopPropagation());
  search.addEventListener('input',filter);
  only.addEventListener('change',filter);
  confirm.addEventListener('change',()=>approve.disabled=!confirm.checked||!selected().length);
  form.addEventListener('input',()=>{
    saveDraft.disabled=unchangedApproval();
    if(saveDraft.disabled){
      state.textContent='Nagekeken';
      feedback.textContent='Je akkoord is bewaard. Er is nog geen mail verstuurd.';
      queueMicrotask(()=>form.dispatchEvent(new Event('form-saved')));
      return;
    }
    state.textContent='Niet opgeslagen';
    feedback.textContent=approved?'Als je dit concept opslaat, vervalt je vorige akkoord.':'Je wijzigingen zijn nog niet opgeslagen.';
    error('');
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
    error('');showPreview(false);
    if(unchangedApproval())feedback.textContent='Je akkoord is bewaard. Er is nog geen mail verstuurd.';
  });
  get('[data-preview]').addEventListener('click',()=>{
    if(!form.reportValidity())return;
    const draft=packet(false);
    if(!draft)return error('Controleer je onderwerp en tekst.');
    const mail=transferMessage(draft.subject,draft.body);
    get('[data-subject]').textContent=mail.subject;
    get<HTMLIFrameElement>('iframe').srcdoc=mail.html;
    const list=get('[data-preview-list]');
    list.replaceChildren(...selected().map(choice=>{
      const row=document.createElement('li');
      row.textContent=choice.closest('label')!.querySelector('strong')!.textContent+' · '+choice.dataset.address;
      return row;
    }));
    get('[data-preview-count]').textContent=draft.selection.length?
      format(draft.selection.length)+' gekozen. Elke ontvanger krijgt een aparte mail.':
      'Je hebt nog niemand gekozen. Ga terug naar bewerken om ontvangers aan te vinken.';
    feedback.textContent=unchangedApproval()?'Je hebt deze versie al nagekeken. Er is niets verstuurd.':'Er wordt hier geen mail verstuurd.';
    showPreview(true);
  });
  async function save(review:boolean){
    if(fields.disabled||unchangedApproval()||review&&(preview.hidden||!confirm.checked)||!form.reportValidity())return;
    const draft=packet(review);
    if(!draft)return error('Controleer je onderwerp, tekst en de gekozen adressen.');
    error('');
    fields.disabled=true;
    feedback.textContent='Opslaan…';
    try{
      const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(draft),signal:AbortSignal.timeout(20000),redirect:'error'});
      const result=await response.json();
      if(!response.ok||result.revision!==draft.revision+1||result.reviewed!==review){
        feedback.textContent='Controleer je wijzigingen.';
        return error(response.status===401?'Je sessie is verlopen. Meld je in een nieuw tabblad aan en probeer opnieuw.':result.error||'We konden je wijzigingen niet bevestigen.');
      }
      form.dataset.revision=String(result.revision);
      approved=review?JSON.stringify(packet(false)):null;
      saveDraft.disabled=review;
      form.dispatchEvent(new Event('form-saved'));
      state.textContent=review?'Nagekeken':'Concept';
      feedback.textContent=review?'Je akkoord is bewaard voor Kevin. Er is niets verstuurd.':'Concept opgeslagen met '+format(draft.selection.length)+'. Er is niets verstuurd.';
      if(review){approve.disabled=true;confirm.checked=false;confirm.disabled=true;}
    }catch{
      feedback.textContent='Je tekst blijft hier staan.';
      error('Opslaan kon niet worden bevestigd. Open het concept in een nieuw tabblad om het te controleren.');
    }finally{fields.disabled=false;}
  }
  get('[data-save]').addEventListener('click',()=>save(false));
  approve.addEventListener('click',()=>save(true));
  filter();
  saveDraft.disabled=unchangedApproval();
  fields.disabled=false;
});
