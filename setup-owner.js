const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { createUser, db } = require('./server');
const lineReader = readline.createInterface({ input: stdin, output: stdout });

async function ask(question) { return (await lineReader.question(question)).trim(); }
async function askSecret(question) {
 if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') return ask(question);
 lineReader.close();
 stdout.write(question);
 stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
 return new Promise((resolve,reject)=>{
  let value='';
  function done(err){stdin.removeListener('data',onData);stdin.setRawMode(false);stdout.write('\n');err?reject(err):resolve(value);}
  function onData(chunk){
   for(const key of chunk){
    if(key==='\u0003') return done(new Error('Avbröts.'));
    if(key==='\r'||key==='\n') return done();
    if(key==='\u007f'||key==='\b'){if(value.length){value=value.slice(0,-1);stdout.write('\b \b');}continue;}
    if(/^\d$/.test(key)&&value.length<12){value+=key;stdout.write('*');}
   }
  }
  stdin.on('data',onData);
 });
}

async function main(){
 if(db.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").get()) throw new Error('Ett ägarkonto finns redan. Ändra dess PIN från ägarpanelen.');
 const username=await ask('Ägarens användarnamn: ');
 const displayName=await ask('Visningsnamn: ');
 const pin=await askSecret('Välj en personlig PIN (4–12 siffror): ');
 const confirmPin=await askSecret('Bekräfta PIN-koden: ');
 if(!/^\d{4,12}$/.test(pin)||pin!==confirmPin) throw new Error('PIN-koderna måste matcha och vara 4–12 siffror.');
 const id=await createUser({username,displayName,role:'owner',pin});
 console.log(`Ägarkontot skapades (konto-ID ${id}). Spara PIN-koden säkert.`);
}

main().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>{lineReader.close();db.close();});
