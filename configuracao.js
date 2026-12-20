// configuracao.js — Etapa 9 (SIDED): configuração por rede+ano.
// Sem configuração válida não inventa valor: operação dependente é impedida.
function resolverConfiguracao(configs,{redeId,anoLetivo}={}){
  const c=(configs||[]).find(x=>String(x.rede_id)===String(redeId)&&Number(x.ano_letivo)===Number(anoLetivo));
  if(!c)return{ok:false,erro:'Configuração ausente para a rede e o ano letivo. Cadastre no SIREDE+.'};
  return{ok:true,config:c};
}
function duplicarConfiguracao(config,novoAno){
  if(!config)throw new Error('Sem configuração de origem para duplicar.');
  const copia={...config,ano_letivo:novoAno}; delete copia.id; delete copia.criado_em;
  return copia; // editar a cópia não altera o ano anterior
}
if(typeof module!=='undefined')module.exports={resolverConfiguracao,duplicarConfiguracao};
