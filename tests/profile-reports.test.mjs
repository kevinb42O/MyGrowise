import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {requiredAdminPermission,hasAdminPermission} from '../src/lib/adminPermissions.ts';

test('alleen de eigenaar mag eindrapporten publiceren', () => {
  const permission=requiredAdminPermission('/api/admin/profielrapporten/id','POST');
  assert.equal(permission,'assessments.manage');
  for(const role of ['support','employee','practitioner','customer','super_admin']) {
    assert.equal(hasAdminPermission([role],permission),role==='super_admin');
  }
});

test('eindrapport per betaald profiel, ook bij gastkoppeling en vervanging',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  const [actor,customer,buyer,order,item,other,part,report,next]=Array.from({length:9},()=>crypto.randomUUID());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create table commerce_buyers(id uuid primary key,email text);
    create table orders(id uuid primary key,buyer_id uuid,customer_user_id uuid,status text,created_at timestamptz,provider_reference text,contact_snapshot jsonb);
    create table order_items(id uuid primary key,order_id uuid,product_type text,product_title text);
    create table user_roles(user_id uuid,role text);
    create table entitlements(order_item_id uuid,status text,buyer_id uuid);
    create table assessment_deliveries(id uuid primary key,order_item_id uuid,title text,status text,created_at timestamptz,report_path text);
    create table security_audit_log(actor_user_id uuid,action text,object_type text,object_id text,metadata jsonb);
    insert into user_roles values('${actor}','super_admin'),('${customer}','customer');
    insert into commerce_buyers values('${buyer}','current@example.invalid');
    insert into orders values('${order}','${buyer}',null,'pending_payment',now(),'TEST','{"email":"original@example.invalid"}');
    insert into order_items values('${item}','${order}','profile','Profiel'),('${other}','${order}','questionnaire','Losse vragenlijst');
    insert into entitlements values('${item}','active','${buyer}'),('${other}','active','${buyer}');
    insert into assessment_deliveries values('${part}','${item}','Onderdeel','received',now(),'part.pdf');
    grant all on all tables in schema public to service_role;
  `);
  const migration = name=>readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
  await db.exec(migration('20261004153300_catalog_mail.sql').split('create function public.queue_commerce_order_mail')[0]);
  await db.exec(migration('20261214175746_profile_final_reports.sql'));
  const rows=async(sql,params=[])=>(await db.query(sql,params)).rows;
  for (const role of ['anon','authenticated']) {
    const [access]=await rows(`select has_table_privilege('${role}','profile_final_reports','select') as reports,
      has_table_privilege('${role}','active_profile_purchases','select') as purchases,
      has_function_privilege('${role}','publish_profile_report(uuid,uuid,uuid,uuid,uuid,uuid)','execute') as publish`);
    assert.deepEqual(access,{reports:false,purchases:false,publish:false});
  }
  await db.exec('set role service_role');
  const view=()=>rows('select * from active_profile_purchases');
  const publish=(owner=null,previous=null,file=report,user=actor,line=item)=>
    rows('select publish_profile_report($1,$2,$3,$4,$5,$6)',[user,line,order,owner,previous,file]);
  assert.deepEqual(await view(),[]);
  await assert.rejects(publish(),/profile_unavailable/);
  await db.exec("update orders set status='paid'");
  assert.equal((await view()).length,1);
  assert.equal((await view())[0].report_id,null);
  await assert.rejects(publish(null,null,report,customer),/forbidden/);
  await assert.rejects(publish(null,null,report,actor,other),/profile_unavailable/);
  await assert.rejects(publish(customer),/profile_unavailable/);
  await publish();
  await publish();
  assert.equal((await rows('select * from commerce_mail_jobs')).length,1);
  await db.exec(`update orders set customer_user_id='${customer}',status='fulfilled'`);
  const [linked]=await view();
  assert.equal(linked.report_id,report);
  assert.equal(linked.delivery_email,'original@example.invalid');
  assert.equal(linked.customer_user_id,customer);
  assert.deepEqual(linked.assessments,[{id:part,title:'Onderdeel',status:'received'}]);
  await assert.rejects(publish(null,report,next),/profile_unavailable/);
  await assert.rejects(publish(customer,null,next),/profile_changed/);
  await publish(customer,report,next);
  assert.equal((await view())[0].report_id,next);
  assert.deepEqual(await rows('select report_path,status from assessment_deliveries'),[{report_path:'part.pdf',status:'received'}]);
  assert.equal((await rows("select * from commerce_mail_jobs where event='delivery' and target='customer' and event_key like 'profile:%'")).length,2);
  assert.equal((await rows('select * from security_audit_log')).length,2);
  await db.exec("update entitlements set status='revoked'");
  assert.deepEqual(await view(),[]);
  await assert.rejects(publish(customer,next),/profile_unavailable/);
  await db.exec("update entitlements set status='active'; update orders set status='refunded'");
  assert.deepEqual(await view(),[]);
  await assert.rejects(publish(customer,next),/profile_unavailable/);
});

test('download volgt de klant of de geverifieerde bestellingen en tekent alleen het eigen eindrapport',async()=>{
  const {createClient}=await import('@supabase/supabase-js');
  const {default:ts}=await import('typescript');
  const {runInNewContext}=await import('node:vm');
  const [customer,order,item,report,other]=Array.from({length:5},()=>crypto.randomUUID());
  let signed=0;
  const db=createClient('https://synthetic.invalid','synthetic',{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:async(url,init)=>{
      const {pathname,searchParams}=new URL(url);
      if(pathname==='/rest/v1/active_profile_purchases'){
        const visible=searchParams.get('item_id')==='eq.'+item &&
          (searchParams.get('customer_user_id')==='eq.'+customer || searchParams.get('order_id')==='in.('+order+')');
        return Response.json(visible?[{item_id:item,report_id:report}]:[]);
      }
      assert.equal(pathname,'/storage/v1/object/sign/assessment-reports/profiles/'+item+'/'+report+'.pdf');
      assert.equal(JSON.parse(init.body).expiresIn,60);
      signed++;
      return Response.json({signedURL:'/object/sign/temporary'});
    }}
  });
  const deps={
    '../supabase/server':{getSupabaseAdmin:()=>db},
    '../catalog/pricing':await import('../src/lib/catalog/pricing.ts'),
    './purchases':{privateHeaders:{'cache-control':'private, no-store'}},
  };
  const exports={};
  const source=readFileSync(new URL('../src/lib/commerce/profileReports.ts',import.meta.url),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(code,{exports,require:name=>deps[name],Response});
  const get=exports.downloadProfileReport;
  for (const [scope,id] of [[{customer:other},item],[{orders:[other]},item],[{orders:[]},item],[{customer},other],[{customer},'']]) {
    assert.equal((await get(scope,id)).status,404);
  }
  assert.equal(signed,0);
  for(const scope of [{customer},{orders:[order]}]){
    const response=await get(scope,item);
    assert.equal(response.status,303);
    assert.match(response.headers.get('cache-control'),/no-store/);
    assert.match(response.headers.get('location'),/temporary/);
  }
  assert.equal(signed,2);
});
