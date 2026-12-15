import {startRegistration,startAuthentication} from '/vendor/index.js';
const section=document.createElement('section');
section.style.cssText='max-width:924px;margin:24px auto;padding:24px;border-top:2px solid #333;background:#fafafa;border-radius:12px';
section.innerHTML='<h2>🔒 PRIVATE AREA</h2><p>비공개 영역 · 패스키 인증 필요 · 모든 비공개 자료는 가상의 실습 데이터입니다.</p><label>가상 계정 이름 <input id="pk-name" autocomplete="off" placeholder="demo_a"></label> <label>패스키 이름 <input id="pk-label" placeholder="내 기기"></label><p><button id="pk-register">패스키 등록</button> <button id="pk-login">패스키 로그인</button> <button id="pk-logout" hidden>로그아웃</button></p><p id="pk-status" role="status"></p><div id="pk-data" hidden></div><p>마지막 패스키를 삭제하거나 모든 저장소를 잃으면 계정에 다시 로그인할 수 없습니다. 별도 복구 기능은 없습니다.</p>';
(document.querySelector('main')||document.body).append(section);
const el=id=>section.querySelector('#pk-'+id);
async function api(path,method='GET',body){const r=await fetch('/api/'+path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,cache:'no-store'});const data=await r.json();if(!r.ok)throw Error(r.status+' '+data.error);return data}
const status=s=>el('status').textContent=s;
function clear(){el('data').replaceChildren();el('data').hidden=true;el('logout').hidden=true}
async function refresh(){clear();let a;try{a=await api('private')}catch(e){if(!e.message.startsWith('401'))throw e;return}el('name').value=a.name;el('logout').hidden=false;el('data').hidden=false;
 const heading=document.createElement('h3');heading.textContent='비공개 자료 · '+a.name;el('data').append(heading);
 for(const item of a.items){const p=document.createElement('p');p.textContent=item.title+': '+item.content;el('data').append(p)}
 const h=document.createElement('h3');h.textContent='등록된 패스키';el('data').append(h);
 for(const key of await api('passkeys')){const p=document.createElement('p');p.textContent=key.label+' · '+new Date(key.created).toLocaleString('ko-KR')+' ';const b=document.createElement('button');b.textContent='삭제';b.onclick=()=>run(async()=>{if(!confirm('삭제하면 로그아웃됩니다. 계속할까요?'))return;await api('passkeys/'+encodeURIComponent(key.id),'DELETE');clear();status('삭제 완료. 남은 패스키로 로그인하세요.')});p.append(b);el('data').append(p)}
}
let busy=false;async function run(fn){if(busy)return;busy=true;try{await fn()}catch(e){status(e.name==='NotAllowedError'?'인증이 취소되었거나 시간이 초과되었습니다.':e.message)}finally{busy=false}}
el('register').onclick=()=>run(async()=>{const a=await api('register/options','POST',{name:el('name').value,label:el('label').value});const response=await startRegistration({optionsJSON:a.options});await api('register/verify','POST',{id:a.id,response});await refresh();status('패스키 등록 완료')});
el('login').onclick=()=>run(async()=>{const a=await api('login/options','POST',{name:el('name').value});const response=await startAuthentication({optionsJSON:a.options});await api('login/verify','POST',{id:a.id,response});await refresh();status('패스키 로그인 완료')});
el('logout').onclick=()=>run(async()=>{await api('logout','POST');clear();status('로그아웃 완료')});
run(refresh);
