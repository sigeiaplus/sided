const SIDED_URL_LOGIN='https://sidege.vercel.app/';
function irParaLanding(){window.location.replace('./index.html');}
let session=JSON.parse(sessionStorage.getItem('ded_user')||'null');
window.__handoffPromise=(async()=>{
 const params=new URLSearchParams(location.search);const codigo=params.get('handoff');
 if(codigo){
  try{
   const ctrl=new AbortController();const timer=setTimeout(()=>ctrl.abort(),15000);let res;try{res=await fetch('https://biocjxggjjfeqmpuysik.supabase.co/functions/v1/handoff-sessao',{method:'POST',signal:ctrl.signal,headers:{'apikey':SUPABASE_KEY,'Authorization':`Bearer ${SUPABASE_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({acao:'trocar',codigo})});}finally{clearTimeout(timer);}
   const data=await res.json();
   if(!res.ok||!data.usuario)throw new Error(data.erro||'handoff inválido');
   session=data.usuario;sessionStorage.setItem('ded_user',JSON.stringify(session));
   if(data.escola_id)sessionStorage.setItem('escola_ativa_id',data.escola_id);
   if(data.token_hash&&window.supabase){try{await window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY).auth.verifyOtp({type:'magiclink',token_hash:data.token_hash});}catch(e){console.warn('[handoff] sessão Auth não estabelecida',e);}}
  }catch(e){console.error('[handoff]',e);session=null;sessionStorage.removeItem('ded_user');sessionStorage.setItem('sidege_erro_acesso',e?.name==='AbortError'?'O servidor demorou para confirmar seu acesso. Tente entrar novamente.':(e?.message||'Não foi possível confirmar seu vínculo de professor com a escola.'));}
  params.delete('handoff');history.replaceState({},'',location.pathname+(params.toString()?`?${params}`:''));
 }
 if(!session||!session.role||!['professor','admin'].includes(session.role)){window.__semSessao=true;const erro=sessionStorage.getItem('sidege_erro_acesso');if(erro){sessionStorage.removeItem('sidege_erro_acesso');document.body.innerHTML=`<main style="font-family:system-ui;padding:32px;text-align:center"><h1>SIDEGE</h1><p role="alert">${erro}</p><p><a href="https://sigeiauth.vercel.app/acesso.html?sent=sided">Entrar novamente</a></p></main>`;}else irParaLanding();return false;}
 return true;
})();
function sair(){sessionStorage.clear();irParaLanding();}
