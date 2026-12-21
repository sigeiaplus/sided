const SIDED_URL_LOGIN='https://sidedplus.vercel.app/';
function irParaLogin(){window.location.replace('https://sigeiauth.vercel.app/acesso.html');}
let session=JSON.parse(sessionStorage.getItem('ded_user')||'null');
window.__handoffPromise=(async()=>{
 const params=new URLSearchParams(location.search);const codigo=params.get('handoff');
 if(codigo){
  try{
   const res=await fetch('https://biocjxggjjfeqmpuysik.supabase.co/functions/v1/handoff-sessao',{method:'POST',headers:{'apikey':SUPABASE_KEY,'Authorization':`Bearer ${SUPABASE_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({acao:'trocar',codigo})});
   const data=await res.json();
   if(!res.ok||!data.usuario)throw new Error(data.erro||'handoff inválido');
   session=data.usuario;sessionStorage.setItem('ded_user',JSON.stringify(session));
   if(data.escola_id)sessionStorage.setItem('escola_ativa_id',data.escola_id);
   if(data.token_hash&&window.supabase){try{await window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY).auth.verifyOtp({type:'magiclink',token_hash:data.token_hash});}catch(e){console.warn('[handoff] sessão Auth não estabelecida',e);}}
  }catch(e){console.error('[handoff]',e);session=null;sessionStorage.removeItem('ded_user');}
  params.delete('handoff');history.replaceState({},'',location.pathname+(params.toString()?`?${params}`:''));
 }
 if(!session||!session.role||!['professor','admin'].includes(session.role)){window.__semSessao=true;irParaLogin();return false;}
 return true;
})();
function sair(){sessionStorage.clear();irParaLogin();}
