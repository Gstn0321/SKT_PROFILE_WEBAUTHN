import {mkdir,writeFile} from 'node:fs/promises';
await mkdir('public',{recursive:true});
const base='https://raw.githubusercontent.com/Gstn0321/SKT_PROFILE/main/';
for(const name of ['index.html','SCDream5.otf']){
 const r=await fetch(base+name); if(!r.ok)throw Error('Profile download failed: '+r.status);
 if(name==='index.html'){const html=await r.text();if(!html.includes('</body>'))throw Error('Invalid profile');await writeFile('public/index.html',html.replace('</body>','<script type="module" src="/passkey.js"></script></body>'));}
 else await writeFile('public/'+name,Buffer.from(await r.arrayBuffer()));
}