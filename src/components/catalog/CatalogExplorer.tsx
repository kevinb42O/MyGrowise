import {profileAges,profileThemes,profileMatchesAge,profileCountLabel,type ProfileLanding} from '../../lib/catalog/profiles';
import { useEffect, useState } from 'react';
import {cleanSelection} from '../../lib/modules/validation';
import type { CatalogProduct } from '../../lib/catalog/server';
import {BOOK_PATH,isEbook} from '../../lib/ebooks/book';
import { productFilters, calculatePrice, discountPercent, money, type PricingSettings } from '../../lib/catalog/pricing';
import '../../styles/catalog.css';
import { audienceGroupLabels, matchesAudience } from '../../lib/catalog/landing';
type Props = { products: (Pick<CatalogProduct,'id'|'slug'|'title'|'type'|'category'|'priceCents'|'summary'|'ageLabel'|'audience'|'audienceGroups'|'image'|'availability'> & {profileSummary: Pick<ProfileLanding,'question'|'ageMin'|'ageMax'|'themes'|'instrumentCount'|'ownCount'>|null})[]; settings: PricingSettings; ownedModuleIds?:string[]; mode: 'packages' | 'questionnaires' | 'builder' };
export default function CatalogExplorer({ products, settings, mode, ownedModuleIds=[] }: Props) {
 const [search,setSearch]=useState(''); const [category,setCategory]=useState(''); const [audience,setAudience]=useState(''); const [selected,setSelected]=useState<string[]>([]); const [ready,setReady]=useState(false);
 const [productType,setProductType]=useState<keyof typeof productFilters|''>('');
 const typeParam=productType?productFilters[productType]:'';
 const guides=products.filter(p=>p.type==='guide'&&p.availability==='available');
 const typeNames={module:'Modules',questionnaire:'Vragenlijsten',guide:guides.every(isEbook)?'E-book':'Boeken en audio'};
 const availableTypes=(Object.keys(productFilters) as Array<keyof typeof productFilters>).filter(kind=>products.some(p=>p.type===kind&&p.availability==='available'));
 const [basketVisible,setBasketVisible]=useState(false);
 const [filtersExpanded,setFiltersExpanded]=useState(false);
 const questions=products.filter(p=>(p.type==='questionnaire'||p.type==='module'||p.type==='guide') && p.availability==='available' && p.priceCents!==null&&!ownedModuleIds.includes(p.id));
 useEffect(()=>{
   if(mode==='questionnaires')return;
   const readFilters=()=>{
     const params=new URLSearchParams(location.search);
     if(mode==='builder'){
       setProductType(availableTypes.find(kind=>productFilters[kind]===params.get('type'))??'');
     }else{
       const age=params.get('leeftijd')||'';
       setAudience(Object.hasOwn(profileAges,age)?age:'');
       setCategory(profileThemes.find(theme=>theme===params.get('thema'))??'');
     }
   };
   // Fragment navigation can restore a different query without remounting this view.
   readFilters();
   window.addEventListener('popstate',readFilters);
   window.addEventListener('pageshow',readFilters);
   return ()=>{
     window.removeEventListener('popstate',readFilters);
     window.removeEventListener('pageshow',readFilters);
   };
 },[]);
 useEffect(()=>{
   if(mode==='packages'){setReady(true);return;}
   const url=new URL(window.location.href);
   const params=url.searchParams;
   const available=questions.map(p=>p.id);
   const restore=()=>{
     try {
       return cleanSelection(JSON.parse(sessionStorage.getItem('mg-selection-v1')??sessionStorage.getItem('mg-questionnaires')??'[]'),available);
     } catch { return null; }
   };
   const ids=restore()??[];
   // An add link is a one-time action. Keep filters, hash and browser history intact.
   if(params.has('voegtoe')){
     const add=params.get('voegtoe')!;
     if(available.includes(add)&&!ids.includes(add)&&ids.length<30)ids.push(add);
     params.delete('voegtoe');
     history.replaceState(history.state,'',url);
   }
   setSelected(ids);
   setReady(true);
   const sync=(event:PageTransitionEvent)=>{
     if(event.persisted){const current=restore();if(current)setSelected(current);}
   };
   window.addEventListener('pageshow',sync);
   const basket=document.getElementById('jouw-combinatie');
   const observer=basket?new IntersectionObserver(([entry])=>setBasketVisible(entry.isIntersecting)):null;
   if(basket)observer?.observe(basket);
   return ()=>{window.removeEventListener('pageshow',sync);observer?.disconnect();};
 },[]);
 useEffect(()=>{ if(ready&&mode!=='packages')try{sessionStorage.setItem('mg-selection-v1',JSON.stringify(selected));sessionStorage.removeItem('mg-questionnaires');}catch{} },[selected,ready]);
 useEffect(()=>{
   if(!ready||mode==='questionnaires')return;
   const url=new URL(window.location.href);
   const update=(key:string,value:string)=>value?url.searchParams.set(key,value):url.searchParams.delete(key);
   if(mode==='builder')update('type',typeParam);
   else {update('leeftijd',audience);update('thema',category);}
   if(url.href!==window.location.href)history.replaceState(history.state,'',url);
 },[audience,category,typeParam,ready,mode]);
 const toggle=(id:string)=>setSelected(ids=>ids.includes(id)?ids.filter(x=>x!==id):ids.length<30?[...ids,id]:ids);
 const kind=mode==='packages'?'profile':'questionnaire'; const visible=products.filter(p=>(mode==='builder'?(p.type!=='profile'&&p.availability==='available'):p.type===kind)&&p.availability!=='paused'&&(mode!=='packages'||p.profileSummary!==null));
 const categories=[...new Set(visible.map(p=>p.category))];
 const shown=visible.filter(p=>(!productType||p.type===productType)&&(!category||(mode==='packages'?p.profileSummary?.themes.includes(category):p.category===category))&&(mode==='packages'?profileMatchesAge(p.profileSummary,audience):matchesAudience(p,audience))&&(!search||`${p.title} ${p.summary} ${p.category}`.toLowerCase().includes(search.toLowerCase())));
 const basket=questions.filter(p=>selected.includes(p.id)); const price=basket.length?calculatePrice(basket.map(p=>({id:p.id,priceCents:p.priceCents!})),'custom',settings):null;
 const next=basket.length<settings.mediumMin?settings.mediumMin:basket.length<settings.largeMin?settings.largeMin:0;
 return <div aria-busy={!ready} className={`catalog-explorer ${mode==='builder'?'has-basket':mode==='packages'?'profile-explorer':''}`}>
  <div className="catalog-main">
   {mode==='builder'&&availableTypes.length>1&&<div className="catalog-chips catalog-type-filter" role="group" aria-label="Producttype">
    <button aria-pressed={!productType} onClick={()=>setProductType('')}>Alles</button>
    {availableTypes.map(kind=><button key={kind} aria-pressed={productType===kind} onClick={()=>setProductType(kind)}>{typeNames[kind]}</button>)}
   </div>}
   <div className="catalog-controls">{mode!=='packages'&&<label className="catalog-search"><span>Wat zoek je?</span><input type="search" placeholder="Zoek op naam of thema…" value={search} onChange={e=>setSearch(e.target.value)}/></label>}<label><span>{mode==='packages'?'Leeftijd':'Voor wie?'}</span><select value={audience} onChange={e=>setAudience(e.target.value)}><option value="">{mode==='packages'?'Alle leeftijden':'Iedereen'}</option>{Object.entries(mode==='packages'?profileAges:audienceGroupLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{mode==='packages'&&<label><span>Thema</span><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">Alle thema’s</option>{profileThemes.map(theme=><option key={theme} value={theme}>{theme}</option>)}</select></label>}</div>
   {mode!=='packages'&&<div className="catalog-theme-filter"><button type="button" className="catalog-filter-toggle" aria-expanded={filtersExpanded} aria-controls="catalog-theme-options" onClick={()=>setFiltersExpanded(open=>!open)}>Filter op thema{category?`: ${category}`:''}<span aria-hidden="true">{filtersExpanded?'−':'+'}</span></button><div id="catalog-theme-options" className={`catalog-chips catalog-theme-options ${filtersExpanded?'is-expanded':''}`} role="group" aria-label="Filter op thema"><button aria-pressed={!category} onClick={()=>setCategory('')}>Alle thema’s</button>{categories.map(c=><button key={c} aria-pressed={category===c} onClick={()=>setCategory(c)}>{c}</button>)}</div></div>}
   <div className="catalog-result"><span aria-live="polite">{shown.length} {mode==='packages'?(shown.length===1?'profiel':'profielen'):mode==='builder'?(shown.length===1?'product':'producten'):(shown.length===1?'vragenlijst':'vragenlijsten')} gevonden</span>{(search||category||audience||productType)&&<button onClick={()=>{setSearch('');setCategory('');setAudience('');setProductType('');}}>Filters wissen</button>}</div>
   <div className={`catalog-grid ${mode==='packages'?'profile-grid':''}`}>{shown.map((p,i)=>{const available=p.availability==='available'&&p.priceCents!==null;const added=selected.includes(p.id);const owned=p.type==='module'&&ownedModuleIds.includes(p.id);
     const ebook=isEbook(p);
     const detail=ebook?BOOK_PATH:`/${p.type==='profile'?'profielen':p.type==='module'?'modules':p.type==='guide'?'verdieping':'vragenlijsten'}/${p.slug}`;
     return <article key={p.id} className={`catalog-card ${added&&kind==='questionnaire'?'is-selected':''} `}>
    {mode==='packages'&&<div className="catalog-card-image"><img src={p.image} width={1536} height={1024} alt="" loading="lazy" decoding="async"/>{p.ageLabel&&<span>{p.ageLabel}</span>}</div>}
    <div className="catalog-card-content">
     <div className="catalog-card-top"><span>{mode==='packages'?'Persoonlijk profiel':ebook?'E-book':p.type==='module'?'Online module':p.category}</span><b aria-hidden="true">{String(i+1).padStart(2,'0')}</b></div>
     <h3><a href={detail}>{p.title}</a></h3>
     {mode==='packages'&&p.profileSummary?<><p className="profile-card-question">{p.profileSummary.question}</p>
       <p className="profile-card-count">{profileCountLabel(p.profileSummary)} · Persoonlijk verslag</p></>:<>
       <p>{ebook?p.summary.split(/(?<=[.!?])\s/)[0]:p.summary}</p>
       {(p.ageLabel||p.audience)&&<div className="catalog-age">{p.ageLabel}{p.ageLabel&&p.audience&&<span>·</span>}{p.audience}</div>}
       <a className="catalog-view-questionnaire" href={detail}>Bekijk {ebook?'e-book':p.type==='module'?'module':p.type==='guide'?'verdieping':'vragenlijst'} →</a>
     </>}
     <div className="catalog-card-bottom">{owned?<a className="catalog-action" href={`/account/modules/${p.slug}`}>Open mijn module →</a>:available?<><div><small>{settings.priceLabel}</small><strong>{money(p.priceCents!)}</strong></div>{mode==='packages'?<a className="catalog-action" href={`/profielen/${p.slug}`}>Bekijk dit profiel <span aria-hidden="true">↗</span></a>:<button className="catalog-action" aria-pressed={added} onClick={()=>toggle(p.id)}>{added?'Toegevoegd ✓':'Toevoegen +'}<span className="sr-only"> {p.title}</span></button>}</>:<span className="catalog-upcoming">In ontwikkeling</span>}</div>
    </div></article>})}</div>
   {!shown.length&&<div className="catalog-no-results"><h3>Geen resultaten</h3><p>Probeer een ander zoekwoord, pas je filters aan of <a href="/contact">vraag ons om hulp</a>.</p><button className="catalog-action" onClick={()=>{setSearch('');setCategory('');setAudience('');setProductType('');}}>Toon het aanbod</button></div>}
  </div>
  {mode==='builder'?<aside id="jouw-combinatie" className="catalog-basket" aria-label="Jouw samenstelling"><span className="catalog-kicker">Jouw combinatie</span><h2>Dit heb je gekozen.</h2><p>Je kiest voor één persoon. We rekenen je korting automatisch uit.</p><div className="discount-steps">{[[1,0],[settings.mediumMin,settings.mediumPercent],[settings.largeMin,settings.largePercent]].map(([n,d],i)=><div key={i} className={basket.length>=n?'reached':''}><b>{i===2?`${n}+`:i===1?`${n}–${settings.largeMin-1}`:'1'}</b><span>{d}% korting</span></div>)}</div>
   {basket.length?<><ul className="basket-lines">{basket.map(p=><li key={p.id}><div><b>{p.title}</b><small>{p.type==='module'?'Online module':p.ageLabel}</small></div><span>{money(p.priceCents!)}</span><button onClick={()=>toggle(p.id)} aria-label={`${p.title} verwijderen`}>×</button></li>)}</ul><div className="basket-totals"><div><span>Producten ({basket.length})</span><span>{money(price!.subtotalCents)}</span></div>{price!.discountCents>0&&<div className="basket-saving"><span>Combinatiekorting {price!.discountPercent}%</span><span>−{money(price!.discountCents)}</span></div>}<div className="basket-total"><b>Totaal</b><strong>{money(price!.totalCents)}</strong></div></div>{next>0&&<p className="basket-next">Nog {next-basket.length} {next-basket.length===1?'product':'producten'} voor {discountPercent(next,settings)}% korting.</p>}<a className="catalog-checkout" href={`/bestellen?producten=${basket.map(p=>p.id).join(',')}&type=${typeParam||'alles'}`}>Verder met mijn combinatie <span aria-hidden="true">→</span></a><button className="basket-clear" onClick={()=>setSelected([])}>Samenstelling wissen</button></>:<div className="basket-empty"><span aria-hidden="true">＋</span><p>Nog niets gekozen?<br/>Zodra je iets toevoegt, zie je hier de prijs.</p></div>}
   </aside>:null}
  {mode!=='packages'&&basket.length>0&&!basketVisible?<div className="catalog-floating" role="status"><div><b>{basket.length} geselecteerd</b><span>{money(price!.totalCents)}{price!.discountPercent>0?` · ${price!.discountPercent}% korting`:''}</span></div><a href={mode==='builder'?'#jouw-combinatie':'/samenstellen'}>Bekijk mijn combinatie →</a></div>:null}
 </div>;
}
