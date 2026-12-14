// Deterministic release ID + content-derived versions for EVERY local JS/CSS
// reference, not just app.js. Wrangler runs this for dev, preview and deploy.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'../online/public');
const check=process.argv.includes('--check');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function walk(dir){return readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(resolve(dir,e.name)):[resolve(dir,e.name)]).sort();}
const relativeName=p=>relative(root,p).replaceAll('\\','/');
const names=walk(root).filter(p=>relativeName(p)!=='release.json')
 .sort((a,b)=>relativeName(a)<relativeName(b)?-1:relativeName(a)>relativeName(b)?1:0);
const ref=/\b(src|href)=(['"])(\/[^'"?#]+\.(?:js|css))(?:\?[^'"]*)?\2/g;
const meta=/<meta name="ih-release" content="[^"]*">\s*/g;
const source=names.map(p=>{
 const bytes=readFileSync(p);
 const canonical=p.endsWith('.html')?bytes.toString().replace(ref,'$1=$2$3$2').replace(meta,''):bytes;
 return relativeName(p)+'\0'+hash(canonical);
}).join('\n');
const version='ih-'+hash(source).slice(0,16);
let changed=0;
for(const path of names.filter(p=>p.endsWith('.html'))){
 const original=readFileSync(path,'utf8');
 let content=original.replace(ref,(_all,attribute,quote,url)=>{
   const digest=hash(readFileSync(resolve(root,'.'+url))).slice(0,16);
   return `${attribute}=${quote}${url}?v=${digest}${quote}`;
 }).replace(meta,'');
 content=content.replace('</head>',`<meta name="ih-release" content="${version}">\n</head>`);
 if(content!==original){changed++;if(!check)writeFileSync(path,content);}
}
const manifest=JSON.stringify({schema:1,version},null,2)+'\n';
let old='';try{old=readFileSync(resolve(root,'release.json'),'utf8');}catch{}
if(old!==manifest){changed++;if(!check)writeFileSync(resolve(root,'release.json'),manifest);}
if(check&&changed)throw Error('Online release assets are stale; run node scripts/prepare_online_release.mjs');
console.log(`${check?'Verified':'Prepared'} online release ${version}`);
