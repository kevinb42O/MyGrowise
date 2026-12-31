import {BOOK_LIBRARY_PATH} from '../ebooks/book';
import {isEbook} from '../ebooks/book';
import {sendWebsiteEmail,websiteMailReady} from '../commerce/websiteMail';
import {makePurchaseLink} from '../commerce/purchases';
import {getSupabaseAdmin} from '../supabase/server';
import {money} from './pricing';
import {legacyTerms20261029} from '../commerce/termsArchive';
import {renderMessage} from '../emailTemplate';
import {saveCopy} from '../mailbox/saveCopy';
export async function deliverCommerceMail(limit=4,orderId?:string){
 if(!websiteMailReady())return {sent:0,failed:0,configured:false};
 const db=getSupabaseAdmin();const {data:jobs,error}=await db.rpc('claim_commerce_mail',{p_limit:limit,p_order_id:orderId||null});if(error)throw new Error('mail_claim_failed');

 const origin=(import.meta.env.PUBLIC_SITE_URL||(import.meta.env.PROD?'https://www.mygrowise.be':'http://localhost:4321')).replace(/\/$/,'');let sent=0,failed=0;
 for(const job of jobs||[]){try{
  const {data:order,error:oe}=await db.from('orders').select('customer_user_id,contact_snapshot,provider_reference,total_cents,status,payment_verified_at,commerce_buyers!orders_buyer_id_fkey(email,first_name,last_name),order_items(id,product_id,product_slug,product_type,product_title)').eq('id',job.order_id).single();if(oe||!order)throw new Error('order_missing');
  if(['paid','delivery'].includes(job.event)&&!['paid','fulfilled'].includes(order.status)){await db.from('commerce_mail_jobs').update({status:'sent',sent_at:new Date().toISOString(),lease_until:null,last_error:'delivery_access_inactive'}).eq('id',job.id).eq('lease_token',job.lease_token);continue;}
  const buyer=Array.isArray(order.commerce_buyers)?order.commerce_buyers[0]:order.commerce_buyers;
  const email=order.contact_snapshot?.email||buyer?.email;const recipient=job.target==='team'?'info@mygrowise.be':email;if(!recipient)throw new Error('recipient_missing');
  const clientName=[order.contact_snapshot?.first_name||buyer?.first_name,order.contact_snapshot?.last_name||buyer?.last_name].filter(Boolean).join(' ').trim();
  const team=job.target==='team';
  const event=job.event;
  const types=new Set((order.order_items||[]).map((i:any)=>i.product_type));
  const hasQuestions=[...types].some(type=>!['module','guide'].includes(type));
  const hasMaterials=types.has('module')||types.has('guide');
  const bookItem=order.order_items.find((item:any)=>isEbook(item));
  const bookMail=!team&&event==='paid'&&bookItem;
  if(bookMail&&!order.payment_verified_at)throw new Error('manual_payment_not_verified');
  const finalReport=event==='delivery' && job.event_key?.startsWith('profile:');
  const link=team?`${origin}/admin/bestellingen/${job.order_id}`:bookMail?await makePurchaseLink(email,BOOK_LIBRARY_PATH):event==='created'?await makePurchaseLink(email,`/bestellen?order=${job.order_id}`):await makePurchaseLink(email);
  const consent=order.contact_snapshot?.digital_delivery_consent;
  const confirmation=consent&&typeof consent.statement==='string'?`\n\nBevestiging directe digitale levering:\n${consent.statement}\nGeregistreerd bij bestelling ${order.provider_reference}. De toestemming geldt uitsluitend voor de digitale inhoud waarvoor je deze afzonderlijk gaf.`:'';
  const agreedTerms=typeof order.contact_snapshot?.terms_text==='string'?order.contact_snapshot.terms_text:legacyTerms20261029;
  const attachments=!team&&event==='created'?[{filename:'Voorwaarden-bij-je-bestelling.txt',content:`Bestelreferentie: ${order.provider_reference}\n\n${agreedTerms}${confirmation}`,contentType:'text/plain; charset=utf-8'}]:[];
  const name=String(order.contact_snapshot?.first_name||buyer?.first_name||'').trim();
  const details:[string,string][]=[['Referentie',order.provider_reference]];
  if(event!=='delivery')details.push(['Bedrag',money(order.total_cents)]);

  let title:string, intro:string, label:string;
  let subject:string;
  let note='Deze link is alleen voor jou. Hij werkt één keer en is 30 minuten geldig. Deel hem niet. Via ‘Mijn aankopen’ kan je altijd een nieuwe link aanvragen.';
  const extra:string[]=[];
  if(team){
    title=event==='created'?'Er is een nieuwe bestelling':'De betaling is bevestigd';
    subject=title;
    intro=event==='created'?'Je vindt de betaalgegevens bij de bestelling. Bevestig de betaling zodra je de overschrijving op je rekening ziet.':'Kijk bij de bestelling wat de klant al kan openen en wat je nog moet klaarzetten.';
    details.push(['Producten',order.order_items.map((i:any)=>i.product_title).join(' · ')],['Contact',String(email)],['Deelnemer',clientName]);
    label='Bekijk de bestelling';
    note='';
  }else if(event==='created'){
    title='Bedankt voor je bestelling!';
    subject='Je bestelling en de gegevens voor je overschrijving';
    intro='Je bestelling is goed bij ons aangekomen. Bij de betaalgegevens vind je het rekeningnummer en de mededeling voor je overschrijving.';
    label='Bekijk betaalgegevens';
    extra.push(bookItem?'Virginie controleert je betaling binnen één werkdag na ontvangst. Zodra ze de betaling bevestigt, krijg je een persoonlijke link om je boek te openen.':'Zodra Virginie je betaling heeft bevestigd, krijg je een mail met de volgende stap.');
    extra.push('De voorwaarden vind je in de bijlage.');
  }else if(event==='paid'){
    title=bookMail?'Je boek staat voor je klaar':'Bedankt voor je betaling!';
    subject='Je betaling is bevestigd';
    intro=bookMail?'Virginie heeft je betaling bevestigd. Open je boek op het toestel waarop je wil lezen. Je hebt geen account of activatiecode nodig.'
      :hasMaterials?'Je betaling is binnen. Je kan je materiaal meteen openen via ‘Mijn aankopen’.':'Je betaling is binnen. Je hoeft nu niets te doen.';
    if(hasQuestions)extra.push('Virginie zet je vragenlijst klaar. Je krijgt van haar een mail met de link en uitleg zodra je kan beginnen.');
    label=bookMail?'Open mijn boek':'Open mijn aankopen';
  }else{
    title=finalReport?'Je persoonlijke rapport is klaar':'Er is nieuws over je vragenlijst';
    subject='Er is nieuws bij Mijn aankopen';
    intro=finalReport?'Open ‘Mijn aankopen’ en ga naar ‘Mijn profielen’. Daar kan je je eindrapport downloaden en op je eigen tempo lezen.'
      :'Bij ‘Mijn aankopen’ vind je de laatste uitleg bij je vragenlijst en kan je de rapporten openen die al klaar zijn.';
    extra.push('Je hebt hiervoor geen account nodig.');
    label='Open mijn aankopen';
  }
  const mail=renderMessage(`${subject} — MyGrowise`,{
    title,preheader:intro,greeting:!team&&name?`Dag ${name},`:undefined,
    paragraphs:[intro,...extra],details,action:{label,url:link},note,
  });
  await sendWebsiteEmail(recipient,mail.subject,mail.text,undefined,undefined,mail.html,attachments);
  const {error,count}=await db.from('commerce_mail_jobs').update({
    status:'sent',recipient_email_snapshot:recipient,recipient_name_snapshot:team?'MyGrowise-team':clientName||null,
    client_name_snapshot:clientName||null,sent_at:new Date().toISOString(),lease_until:null,last_error:null,
  },{count:'exact'}).eq('id',job.id).eq('lease_token',job.lease_token);
  if(error)throw new Error('mail_status_failed');
  sent++;
  if(count===1)await saveCopy(db,{queue:'commerce_mail_jobs',jobId:job.id,mail,privateLink:link,attachment:attachments[0]});
 }catch{await db.from('commerce_mail_jobs').update({status:job.attempts>=6?'failed':'pending',next_attempt_at:new Date(Date.now()+Math.min(2**job.attempts*60000,21600000)).toISOString(),lease_until:null,last_error:'delivery_failed'}).eq('id',job.id).eq('lease_token',job.lease_token);failed++;}}
 return {sent,failed,configured:true};
}
