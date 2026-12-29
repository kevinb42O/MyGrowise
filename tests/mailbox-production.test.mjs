// Dev mode and a login redirect can both succeed when the deployed SSR modules fail to load.
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {cpSync, mkdtempSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('Vercel mailbox loads behind login without require(ESM)', {timeout:120_000}, t=>{
  const root=fileURLToPath(new URL('../',import.meta.url));
  const cwd=mkdtempSync(join(tmpdir(),'mg-mailbox-production-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  for(const name of ['src','package.json','tsconfig.json','astro.config.mjs','tailwind.config.mjs'])
    cpSync(join(root,name),join(cwd,name),{recursive:true});
  for(const name of ['node_modules','public','data'])symlinkSync(join(root,name),join(cwd,name),'dir');
  const env={PATH:process.env.PATH,HOME:cwd,ASTRO_TELEMETRY_DISABLED:'1',
    PUBLIC_SUPABASE_URL:'https://mock.invalid',PUBLIC_SUPABASE_PUBLISHABLE_KEY:'test',SUPABASE_SECRET_KEY:'test',
    SUPPORT_SMTP_USER:'test@example.invalid',SUPPORT_SMTP_PASSWORD:'synthetic',SUPPORT_SMTP_VERIFIED:'true',
    SUPPORT_FROM_EMAIL:'test@example.invalid'};
  execFileSync(process.execPath,['node_modules/astro/bin/astro.mjs','build'],{cwd,env,stdio:'pipe'});
  execFileSync(process.execPath,['--no-experimental-require-module','--input-type=module'],{
    cwd,env,stdio:['pipe','pipe','inherit'],input:String.raw`
      import assert from 'node:assert/strict';
      import {existsSync} from 'node:fs';
      const root='https://www.mygrowise.be';
      const owner='11111111-1111-4111-8111-111111111111';
      const token='test.'+Buffer.from(JSON.stringify({exp:4102444800})).toString('base64url')+'.test';
      globalThis.fetch=async input=>{
        const url=new URL(input.url??input);
        assert.equal(url.origin,'https://mock.invalid');
        const responses={
          '/auth/v1/user':{id:owner,email:'test@example.invalid',user_metadata:{},email_confirmed_at:'2026-01-01'},
          '/rest/v1/user_roles':[{role:'super_admin'}],
          '/rest/v1/practitioners':[],
          '/rest/v1/mailbox_templates':[{id:owner,name:'Opvolging',subject:'Dag',html:'<p>Voorbeeldtekst</p><script>wegfilteren()</script>'}],
          '/rest/v1/patients':[]
        };
        assert.ok(Object.hasOwn(responses,url.pathname),url.pathname);
        return Response.json(responses[url.pathname]);
      };
      const deployed='./.vercel/output/functions/_render.func/dist/server/entry.mjs';
      const {default:app}=await import(existsSync(deployed)?deployed:'./.vercel/output/_functions/entry.mjs');
      const headers={cookie:'mg_session='+token,origin:root};
      const response=await app.fetch(new Request(root+'/admin/mailbox',{headers}));
      assert.equal(response.status,200);
      const html=await response.text();
      assert.match(html,/Voorbeeldtekst/);
      assert.doesNotMatch(html,/wegfilteren|Deze pagina bestaat niet/);
      const js=html.match(/component-url="([^"]*Mailbox[^"]*\.js)"/)?.[1];
      assert.ok(js && existsSync('.vercel/output/static'+js),'Missing mailbox script');
      const api=await app.fetch(new Request(root+'/api/admin/mailbox',{method:'POST',
        headers:{...headers,'content-type':'application/json'},body:JSON.stringify({action:'contacts',search:'Lea'})}));
      assert.equal(api.status,200);
      assert.deepEqual(await api.json(),[]);
    `
  });
});
