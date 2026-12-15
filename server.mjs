import express from 'express';
import session from 'express-session';
import connect from 'connect-pg-simple';
import pg from 'pg';
import {randomUUID} from 'node:crypto';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from '@simplewebauthn/server';
const {DATABASE_URL,SESSION_SECRET,APP_ORIGIN}=process.env;
if(!DATABASE_URL||!SESSION_SECRET||SESSION_SECRET.length<32||!APP_ORIGIN)throw Error('Configure DATABASE_URL, SESSION_SECRET (32+ chars), APP_ORIGIN');
const origin=new URL(APP_ORIGIN).origin,rpID=new URL(origin).hostname,secure=origin.startsWith('https:');
if(!secure&&rpID!=='localhost')throw Error('HTTPS required');
const db=new pg.Pool({connectionString:DATABASE_URL});
await db.query(`CREATE TABLE IF NOT EXISTS accounts(id uuid PRIMARY KEY, name text UNIQUE NOT NULL, items jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS credentials(id text PRIMARY KEY, owner uuid REFERENCES accounts(id), public_key bytea NOT NULL, counter bigint NOT NULL, label text NOT NULL, created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS challenges(id uuid PRIMARY KEY, sid text NOT NULL, kind text NOT NULL, value text NOT NULL, owner uuid NOT NULL, name text NOT NULL, label text NOT NULL, expires timestamptz NOT NULL);`);
const app=express(); if(secure)app.set('trust proxy',1);
app.use(express.json({limit:'64kb'}));
app.use(session({store:new (connect(session))({pool:db,createTableIfMissing:true}),secret:SESSION_SECRET,resave:false,saveUninitialized:false,cookie:{httpOnly:true,secure,sameSite:'strict',maxAge:3600000}}));
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');if(req.method!=='GET'&&req.get('origin')!==origin)return res.status(403).json({error:'origin'});next()});
const fail=(res,status,error)=>res.status(status).json({error});
const auth=(req,res,next)=>req.session.uid?next():fail(res,401,'authentication_required');
const q=async(sql,args=[]) => (await db.query(sql,args)).rows;
const save=s=>new Promise((resolve,reject)=>s.save(e=>e?reject(e):resolve()));
async function issue(req,kind,options,owner,name='',label=''){
 req.session.started=true;await save(req.session);
 const id=randomUUID();await q("DELETE FROM challenges WHERE expires<now()");
 await q("INSERT INTO challenges VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '5 minutes')",[id,req.sessionID,kind,options.challenge,owner,name,label]);return {id,options};
}
async function consume(req,kind){if(typeof req.body.id!=='string'||! /^[0-9a-f-]{36}$/i.test(req.body.id))return null;return (await q("DELETE FROM challenges WHERE id=$1 AND sid=$2 AND kind=$3 AND expires>now() RETURNING *",[req.body.id,req.sessionID,kind]))[0]}
async function login(req,uid){await new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));req.session.uid=uid;await save(req.session)}
app.post('/api/register/options',async(req,res)=>{
 const name=String(req.body.name||'').trim(),label=String(req.body.label||'').trim();
 if(!/^[a-zA-Z0-9_-]{3,32}$/.test(name)||!label||label.length>60)return fail(res,400,'invalid_input');
 const account=(await q('SELECT id FROM accounts WHERE name=$1',[name]))[0];
 if(account&&account.id!==req.session.uid)return fail(res,403,'owner_required');
 if(req.session.uid&&(!account||account.id!==req.session.uid))return fail(res,403,'logout_first');
 const uid=account?.id||randomUUID(),keys=await q('SELECT id FROM credentials WHERE owner=$1',[uid]);
 const options=await generateRegistrationOptions({rpName:'My Story',rpID,userName:name,userID:Buffer.from(uid),attestationType:'none',excludeCredentials:keys.map(k=>({id:k.id})),authenticatorSelection:{residentKey:'required',userVerification:'required'}});
 res.json(await issue(req,'register',options,uid,name,label));
});
app.post('/api/register/verify',async(req,res)=>{
 const c=await consume(req,'register');if(!c)return fail(res,400,'challenge_invalid');
 let v;try{v=await verifyRegistrationResponse({response:req.body.response,expectedChallenge:c.value,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true})}catch{return fail(res,401,'registration_invalid')}
 if(!v.verified)return fail(res,401,'registration_invalid');
 const client=await db.connect();try{await client.query('BEGIN');
 const existing=(await client.query('SELECT id FROM accounts WHERE name=$1 FOR UPDATE',[c.name])).rows[0];
 if(existing&&(existing.id!==c.owner||req.session.uid!==c.owner)){await client.query('ROLLBACK');return fail(res,403,'owner_required')}
 if(!existing){const items=[{title:'가상 프로젝트 메모',content:'실습 프로젝트 '+c.owner.slice(0,8)},{title:'가상 지원 계획',content:'가상 기업 '+c.owner.slice(9,13)},{title:'가상 회고',content:'일정 관리 연습 '+c.owner.slice(14,18)}];await client.query('INSERT INTO accounts VALUES($1,$2,$3)',[c.owner,c.name,JSON.stringify(items)])}
 const k=v.registrationInfo.credential;await client.query('INSERT INTO credentials(id,owner,public_key,counter,label) VALUES($1,$2,$3,$4,$5)',[k.id,c.owner,Buffer.from(k.publicKey),k.counter,c.label]);await client.query('COMMIT');
 await login(req,c.owner);res.json({verified:true,publicKey:Buffer.from(k.publicKey).toString('base64url'),credentialId:k.id});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
});
app.post('/api/login/options',async(req,res)=>{
 const a=(await q('SELECT id FROM accounts WHERE name=$1',[String(req.body.name||'')]))[0];if(!a)return fail(res,401,'unknown_account');
 const keys=await q('SELECT id FROM credentials WHERE owner=$1',[a.id]);if(!keys.length)return fail(res,401,'no_passkeys');
 res.json(await issue(req,'login',await generateAuthenticationOptions({rpID,userVerification:'required',allowCredentials:keys.map(k=>({id:k.id}))}),a.id));
});
app.post('/api/login/verify',async(req,res)=>{
 const c=await consume(req,'login');if(!c)return fail(res,400,'challenge_invalid');
 const k=(await q('SELECT * FROM credentials WHERE id=$1 AND owner=$2',[req.body.response?.id,c.owner]))[0];if(!k)return fail(res,401,'credential_invalid');
 let v;try{v=await verifyAuthenticationResponse({response:req.body.response,expectedChallenge:c.value,expectedOrigin:origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:k.id,publicKey:new Uint8Array(k.public_key),counter:Number(k.counter)}})}catch{return fail(res,401,'signature_invalid')}
 if(!v.verified)return fail(res,401,'signature_invalid');
 const updated=await q('UPDATE credentials SET counter=$1 WHERE id=$2 AND counter=$3 RETURNING id',[v.authenticationInfo.newCounter,k.id,k.counter]);if(!updated.length)return fail(res,401,'credential_changed');
 await login(req,c.owner);res.json({verified:true});
});
app.post('/api/logout',auth,async(req,res)=>{await new Promise((resolve,reject)=>req.session.destroy(e=>e?reject(e):resolve()));res.clearCookie('connect.sid');res.json({ok:true})});
app.get('/api/private',auth,async(req,res)=>{const a=(await q('SELECT id,name,items FROM accounts WHERE id=$1',[req.session.uid]))[0];res.json(a)});
app.get('/api/private/:id',auth,async(req,res)=>{if(req.params.id!==req.session.uid)return fail(res,403,'owner_required');res.json((await q('SELECT id,name,items FROM accounts WHERE id=$1',[req.session.uid]))[0])});
app.get('/api/passkeys',auth,async(req,res)=>res.json(await q('SELECT id,label,created FROM credentials WHERE owner=$1 ORDER BY created',[req.session.uid])));
app.delete('/api/passkeys/:id',auth,async(req,res)=>{const rows=await q('DELETE FROM credentials WHERE id=$1 AND owner=$2 RETURNING id',[req.params.id,req.session.uid]);if(!rows.length)return fail(res,403,'owner_required');await new Promise((resolve,reject)=>req.session.destroy(e=>e?reject(e):resolve()));res.clearCookie('connect.sid');res.json({ok:true})});
app.use('/vendor',express.static('node_modules/@simplewebauthn/browser/dist/bundle'));
app.use(express.static('public'));
app.use((err,req,res,next)=>{console.error(err.code||err.name);res.status(500).json({error:'server_error'})});
app.listen(process.env.PORT||3000);
