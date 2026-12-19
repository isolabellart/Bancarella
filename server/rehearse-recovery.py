# Disposable checkout only. Requires Python 3 + pexpect. No operator credentials.
# Suppress terminal buffers even on failures during emergency enrollment.
import os,tempfile,subprocess,secrets,pathlib,pexpect,sqlite3,time,hashlib,hmac,base64,struct,shutil,sys
from pathlib import Path
sys.excepthook=lambda typ,value,tb: print('Rehearsal failed',typ.__name__,file=sys.stderr)
src=Path(__file__).resolve().parent
assert not (src / ".env").exists() and not (src / "shop.db").exists()
def node(code,env,cwd):
 r=subprocess.run(['node','--input-type=module','-e',code],env=env,cwd=cwd,capture_output=True,timeout=60)
 if r.returncode: raise RuntimeError('fixture')
 return r.stdout.decode()
def totp(secret):
 k=base64.b32decode(secret+'='*((-len(secret))%8))
 mac=hmac.digest(k,struct.pack('>Q',int(time.time()//30)),'sha1')
 return '%06d'%((int.from_bytes(mac[mac[-1]&15:][:4],'big')&0x7fffffff)%1000000)
with tempfile.TemporaryDirectory() as folder:
 os.umask(0o077)
 root=Path(folder);source=root/'A';source.mkdir();dest=root/'B';dest.mkdir()
 home=root/'newhome';home.mkdir()
 shutil.copytree(src.parent/"client"/"src",root/"client"/"src");shutil.copy(src.parent/"client"/"package.json",root/"client")
 env={'PATH':os.environ['PATH'],'HOME':str(home)}
 for f in src.iterdir():
  if f.name=='node_modules': (dest/f.name).symlink_to(f,target_is_directory=True)
  elif f.is_file() and (f.suffix in ['.js','.mjs'] or f.name=='package.json'):shutil.copy(f,dest)
  elif f.is_dir() and (f/"package-lock.json").is_file() and (f/"node_modules").is_dir():
   shutil.copytree(f,dest/f.name,symlinks=True,ignore=shutil.ignore_patterns("node_modules",".env","*.db","*.sqlite*"))
   (dest/f.name/"node_modules").symlink_to(f/"node_modules",target_is_directory=True)
  elif f.is_dir() and f.name not in ["tests","node_modules",".git"] and any(f.glob("*.js")):
   (dest/f.name).mkdir()
   for module in f.glob("*.js"):shutil.copy(module,dest/f.name)
 setup={'DB_FILE':str(source/'shop.db'),'ADMIN_PIN':secrets.token_hex(16),'SESSION_SECRET':secrets.token_hex(32),'NODE_ENV':'test','ENABLE_WEBHOOKS':'false'}
 cfg=source/'.env';cfg.write_text(''.join(f'{k}={v}\n' for k,v in setup.items()))
 password=secrets.token_hex(24)
 start=time.monotonic()
 result=node("""
 import {db,Products,Orders} from './db.js';
 import {securityTables,vault,rotateFactor,enrollment} from './admin-security.js';
 import {backup} from './recovery.js';
 import {mountEdition} from './edition.js';
 import express from 'express';
 securityTables(db);
 mountEdition({app:express(),db,Orders,testing:true,requireAdmin:(_q,_s,n)=>n()});
 const t=enrollment("test");rotateFactor(db,vault(process.env.SESSION_SECRET).seal(t.secret),0,t.codes);
 db.pragma('journal_mode=WAL');
 Products.create({title:"Fixture",priceSats:200,images:[]});
 const order=Orders.create({items:[],totalSats:500,subtotalSats:500,shippingSats:0,paymentHash:"synthetic"});
 Orders.markPaidByHash("synthetic");
 db.exec("INSERT INTO zoom_sets VALUES('z','{\\"tileCount\\":96}',x'01',NULL,NULL)");
 const stmt=db.prepare("INSERT INTO zoom_tiles VALUES('z',1,?,0,randomblob(1048576))");
 db.transaction(()=>{for(let i=0;i<96;i++)stmt.run(i)})();
 await backup(db,process.env.OUTPUT,process.env.TEST_PHRASE);
 db.close(); console.log(t.secret)
 """,{**env,**setup,'DOTENV_CONFIG_PATH':str(cfg),'OUTPUT':str(root),'TEST_PHRASE':password},src)
 otp=result.strip().splitlines()[-1]
 def proof(dbfile):
  db=sqlite3.connect(dbfile.as_uri()+'?mode=ro',uri=True)
  h=hashlib.sha256()
  for (body,) in db.execute('select body from zoom_tiles order by id,level,x,y'):h.update(body)
  assert db.execute('select title from products').fetchone()==('Fixture',)
  assert db.execute('select status from orders').fetchone()==('PAID',)
  db.close();return h.digest()
 before=proof(source/'shop.db')
 print('snapshot',round(time.monotonic()-start,2),'s', (root/'export.bcbak').stat().st_size,'bytes')
 shutil.rmtree(source)
 start=time.monotonic()
 def cli(op,file):
  return pexpect.spawn('node',['recovery-cli.mjs',op,str(file)],cwd=str(dest),env=env,encoding='utf8',timeout=40,echo=False)
 def tell(c,prompt,value):
  c.expect_exact(prompt+' > '); c.sendline(value)
 def done(c):
  c.expect(pexpect.EOF);c.close();assert c.exitstatus==0
 c=cli('stage',root/'export.bcbak');tell(c,'Backup passphrase',password);done(c)
 config=next((home/'.bancarella-recovery').glob('*/.env'));dbfile=config.parent/'shop.db'
 assert proof(dbfile)==before
 print('stage + verify',round(time.monotonic()-start,2),'s')
 c=cli('inspect',config);c.expect_exact('MFA true · locked true');done(c)
 env2={**env,'DB_FILE':str(dbfile)}
 node('try {await import("./db.js");process.exit(1)}catch(e){if(!e.message.includes("locked"))throw e}',env2,dest)
 c=cli('reconcile',config)
 tell(c,'Type OFFLINE after stopping all writers','OFFLINE')
 c.expect_exact('type RECONCILED > ');c.sendline('RECONCILED')
 tell(c,'New pre-change backup passphrase',password);tell(c,'Repeat',password)
 tell(c,'TOTP',totp(otp));done(c)
 node('const {db,Products}=await import("./db.js");if(!Products.all)throw Error();db.close()',env2,dest)
 print('offline reconciliation OK',round(time.monotonic()-start,2),'s')
 c=cli('replace-password',config)
 tell(c,'Type OFFLINE after stopping all writers','OFFLINE')
 tell(c,'New pre-change backup passphrase',password);tell(c,'Repeat',password)
 tell(c,'Fresh TOTP',totp(otp));new=secrets.token_urlsafe(24)
 tell(c,'New Admin password',new);tell(c,'Repeat',new);done(c)
 with sqlite3.connect(dbfile.as_uri()+'?mode=ro',uri=True) as db:
  assert db.execute('select length(encoded) from admin_password').fetchone()==(97,)
  assert db.execute("select cipher is not null from admin_state").fetchone()==(1,)
 c=cli('replace-factor',config);tell(c,'Type OFFLINE after stopping all writers','OFFLINE');tell(c,'New pre-change backup passphrase',password);tell(c,'Repeat',password)
 c.expect_exact('codes privately.');c.expect(r'\r?\n([A-Z2-7]{16,}) ');fresh=c.match.group(1)
 assert otp!=fresh
 tell(c,'New TOTP',totp(fresh));tell(c,'Type SAVED to replace the factor and revoke sessions','SAVED');done(c)
 assert len(list((home/'.bancarella-recovery').glob('before-*.bcbak')))==3
 assert proof(dbfile)==before
 print('emergency replacement OK + 3 verified backups')
