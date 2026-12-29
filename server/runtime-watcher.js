// One generation owns its socket. Wait for close, never reconnect on a stale event.
export function reconnect(open,bind,allowed=()=>true){
  let current,delay=1000,timer,stopped=false,closing;
  function retry(){
    if(stopped||timer||!allowed())return;
    timer=setTimeout(connect,delay);delay=Math.min(15000,delay*2);
  }
  function connect(){
    timer=null;if(stopped||!allowed())return;
    let socket;
    try{socket=open()}catch{retry();return}
    current=socket;
    const valid=()=>!stopped&&current===socket&&allowed();
    socket.on('error',()=>{if(current===socket)socket.terminate()});
    socket.once('close',()=>{if(current===socket){current=null;retry()}});
    socket.once('open',()=>{if(valid())delay=1000});
    bind(socket,valid);
  }
  connect();
  return ()=>{
    if(closing)return closing;
    stopped=true;clearTimeout(timer);
    const ws=current;
    return closing=new Promise(ok=>{
      if(!ws||ws.readyState===3)return ok();
      ws.once('close',ok);ws.terminate();
    });
  };
}
export function subscription(create,receive,allowed=()=>true){
  let stopped=false,closing,off,client;
  const init=(async()=>{
    client=await create();
    if(stopped||!allowed())return;
    off=await client.subscribeNotifications(event=>{
      if(stopped||!allowed()||event?.notification_type!=='payment_received')return;
      const n=event.notification,hash=n?.payment_hash||n?.paymentHash;
      if(hash)receive(hash);
    },['payment_received']);
    if(typeof off!=='function')throw Error('Missing subscription handle');
  })();
  init.catch(()=>console.warn('Subscription unavailable'));
  return ()=>{
    stopped=true;
    return closing??=(async()=>{
      try{await init;await off?.()}finally{await client?.close?.()}
    })();
  };
}
export function watcher(start,notify,allowed=()=>true){
  let stopped=false,closing,failed=false;
  const jobs=new Set();
  const valid=()=>!stopped&&allowed();
  const stop=start(value=>{
    if(!valid())return;
    const p=(async()=>notify(value))();
    jobs.add(p);p.then(()=>jobs.delete(p),()=>{failed=true;jobs.delete(p)});
  },valid);
  if(typeof stop!=='function')throw Error('Missing stop handle');
  return ()=>{
    stopped=true;
    return closing??=(async()=>{
      await stop();await Promise.all([...jobs]);
      if(failed)throw Error('Unconfirmed watcher callback');
    })();
  };
}
