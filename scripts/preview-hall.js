'use strict';
// Az előnézet saját fájlokat használ. A teszt minden induláskor üres tárat kap.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const testing = process.argv.includes('--test');
const root = path.resolve(__dirname, '..');
const port = testing ? '3483' : '3482';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kamu-hall-'));
const env = {
  HOST: '127.0.0.1', PORT: port, AUTH_BASE_URL: 'http://127.0.0.1:' + port,
  KB_NO_DOTENV: '1', KB_LOBBY_BOTS: '1', KB_VOICE: '0',
  AUTH_STORE_PATH: path.join(dir,'accounts.json'), KB_BUGIMAGES_DIR: path.join(dir,'images')
};
for (const name of ['SystemRoot','PATH','TEMP','TMP','HOME','USERPROFILE','LOCALAPPDATA','APPDATA','LANG','TZ']) {
  if(process.env[name]) env[name] = process.env[name];
}
for (const name of ['ERRORS','DMS','MODERATION','PACKS','CARDFB','ACTIVITY','STATS','AVATARS','COURTS','BUGREPORTS']) {
  env['KB_'+name+'_FILE'] = path.join(dir,name+'.json');
}
const server = spawn(process.execPath,['server.js'],{cwd:root,env,stdio:['ignore','pipe','inherit']});
let suite, ready=false, stopping=false;
function stop(code) {
  if (stopping) return;
  stopping=true;
  process.exitCode=code;
  if(suite) suite.kill();
  server.kill();
}
const timeout = setTimeout(()=>{ console.error('Az előnézet nem indult el a helyi porton.'); stop(1); },15000);
server.on('exit',()=>{
  clearTimeout(timeout);
  if(!stopping) stop(1);
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
});
for (const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>stop(0));
const queue=['test/hall.js','test/hall-input.js'];
function runTest() {
  if (!queue.length) return stop(0);
  suite=spawn(process.execPath,[queue.shift()],{cwd:root,stdio:'inherit',env:{...process.env,KB_HALL_TEST_PORT:port}});
  suite.on('exit',code=>{
    suite=null;
    if(stopping) return;
    if(code!==0) stop(1);
    else runTest();
  });
}
require('node:readline').createInterface({input:server.stdout}).on('line',line=>{
  if(ready || !line.startsWith('KAMU BÍRÓSÁG fut:')) return;
  ready=true;
  clearTimeout(timeout);
  console.log('Helyi előnézet • '+env.AUTH_BASE_URL+' • A próbaadatok szabályos leállításkor törlődnek.');
  if(testing) runTest();
});
