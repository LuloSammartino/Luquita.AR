import test from 'node:test';
import assert from 'node:assert/strict';
import {Telegram,telegramError} from '../src/telegram.js';
import {createServer} from 'node:http';
import {once} from 'node:events';

test('conserva el código y la descripción del conflicto de Telegram',async()=>{
  const original=globalThis.fetch;
  try{
    globalThis.fetch=async()=>({status:409,json:async()=>({ok:false,error_code:409,description:'Conflict: terminated by other getUpdates request'})});
    const t=new Telegram(' token ');
    assert.equal(t.token,'token');
    await assert.rejects(t.call('getUpdates'),error=>error.code===409&&error.message.includes('other getUpdates request'));
  }finally{globalThis.fetch=original;}
});
test('el diagnóstico incluye la causa de red y oculta el token',()=>{
  const error=new Error('fetch failed: https://api.telegram.org/botSECRETO/getUpdates',{cause:Object.assign(new Error('Connection timed out'),{code:'ETIMEDOUT'})});
  const message=telegramError(error,'SECRETO');
  assert.ok(message.includes('ETIMEDOUT'));
  assert.ok(message.includes('Connection timed out'));
  assert.ok(!message.includes('SECRETO'));
});

test('el transporte conecta por IPv4 para consultas y descarga de archivos',async()=>{
  const original=globalThis.fetch;
  const server=createServer((req,res)=>{
    res.setHeader('Connection','close');
    if(req.url==='/file/bottest/audio.ogg'){res.end('audio');return;}
    const result=req.url.endsWith('/getFile')?{file_path:'audio.ogg',file_size:5}:{username:'testbot'};
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,result}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  try{
    globalThis.fetch=(url,options)=>original(`http://localhost:${port}${new URL(url).pathname}`,options);
    const t=new Telegram('test');
    assert.equal((await t.call('getMe')).username,'testbot');
    assert.equal((await t.download('file-id')).toString(),'audio');
  }finally{globalThis.fetch=original;await new Promise(resolve=>server.close(resolve));}
});
