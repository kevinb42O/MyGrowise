import 'dotenv/config';
import {readdirSync,readFileSync} from 'node:fs';import {join} from 'node:path';import assert from 'node:assert/strict';
const walk=dir=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(dir,e.name)):[join(dir,e.name)]);
const files=walk('.vercel/output');
const forbidden=files.filter(f=>/\/(?:output\/(?:mail-test|modules|questionnaires|agenda|practice-dashboard)|tests)\//.test(f.replace(/^\.vercel\/output\//,''))||/\/\.env(?:\.|$)|\.sqlite(?:-wal|-shm)?$|\/messages\.jsonl$/.test(f));
assert.deepEqual(forbidden,[],'Local captures, tests and environment files must not be bundled.');
const secrets=['SUPABASE_SECRET_KEY','SUPABASE_DB_URL','SUPPORT_SMTP_PASSWORD','CRON_SECRET','MIJNDIAD_ICAL_URL'].map(k=>process.env[k]).filter(v=>v&&v.length>=12);
for(const file of files.filter(f=>f.startsWith('.vercel/output/static/')&&/\.(?:js|html|json|css)$/.test(f))){const body=readFileSync(file,'utf8');assert.ok(!secrets.some(value=>body.includes(value)),`Private configuration present in public artifact: ${file}`);}
const crons=JSON.parse(readFileSync('vercel.json','utf8')).crons;
for(const cron of crons)assert.match(cron.schedule,/^\d{1,2} \d{1,2} \* \* \*$/,'Vercel Hobby cron must run at most once per day.');
const routes=JSON.parse(readFileSync('.vercel/output/config.json','utf8')).routes;
for(const path of ['/nl/onlinebegeleiding/','/nl/onze-psychologen/virginie/','/p/fraaie-fles/']){
 const route=routes.find(r=>r.src&&r.dest&&new RegExp(r.src).test(path));
 assert.ok(route&&route.status!==404,`${path}: Vercel must not force 404 over middleware's 301/410 response.`);
}
console.log(`Release artifact checked: ${files.length} files, no local mailbox/environment data, no configured secrets in public assets, daily-only cron, legacy routes preserve middleware status.`);

// Do not let the project's node_modules hide a missing runtime dependency in a traced function.
const {execFileSync}=await import('node:child_process');
execFileSync(process.execPath,['--no-experimental-require-module','--no-global-search-paths','--input-type=module'],{
  cwd:'.vercel/output/functions/_render.func',env:{},stdio:['pipe','inherit','inherit'],input:String.raw`
    import assert from 'node:assert/strict';
    import {readdirSync,readFileSync,realpathSync} from 'node:fs';
    import {dirname,join,sep} from 'node:path';
    import {registerHooks} from 'node:module';
    import {fileURLToPath,pathToFileURL} from 'node:url';
    const root=realpathSync('.');
    registerHooks({resolve(specifier,context,next){
      const resolved=next(specifier,context);
      if(resolved.url.startsWith('file:')) {
        const path=realpathSync(fileURLToPath(resolved.url));
        assert.ok(path.startsWith(root+sep),'Unbundled dependency: '+specifier);
      }
      return resolved;
    }});
    const {handler}=JSON.parse(readFileSync('.vc-config.json','utf8'));
    const dir=join(dirname(handler),'chunks');
    const mailbox=readdirSync(dir).filter(name=>/^mailbox_.*\.mjs$/.test(name));
    assert.ok(mailbox.length>=2,'Missing server mailbox routes');
    for(const file of mailbox)await import(pathToFileURL(join(dir,file)));
    console.log('Both mailbox routes load with only the packaged server dependencies.');
  `
});
