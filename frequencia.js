// frequencia.js — Etapa 6 (SIDED): frequência oficial e reclassificação.
// Só aulas lecionadas com chamada válida; ausência de registro não é falta;
// duplicidade não conta duas vezes. Mínimo configurável (referência 75).
function calcularFrequencia({chamadas=[],aulasLecionadas=[],minimo=75}={}){
  const lecionadas=new Set(aulasLecionadas.map(String));
  const vistos=new Set(); let presencas=0,faltas=0,duplicadas=0,invalidas=0;
  for(const c of chamadas){
    if(!lecionadas.has(String(c.aula_id))){invalidas++;continue;}
    const k=c.aula_id+'|'+c.aluno_id;
    if(vistos.has(k)){duplicadas++;continue;}
    vistos.add(k);
    if(c.presente===true)presencas++; else if(c.presente===false)faltas++; else invalidas++;
  }
  const total=presencas+faltas;
  const percentual=total?Number((presencas/total*100).toFixed(2)):null;
  return {total,presencas,faltas,percentual,minimo,
    situacao:percentual===null?'sem_dados':(percentual>=minimo?'regular':'abaixo_do_minimo'),
    pendencias:{duplicadas,invalidas,aulasSemChamada:[...lecionadas].filter(a=>![...vistos].some(k=>k.startsWith(a+'|'))).length}};
}
function validarReclassificacao({justificativa,responsavelId}={}){
  if(!justificativa||String(justificativa).trim().length<5)throw new Error('Reclassificação exige justificativa.');
  if(!responsavelId)throw new Error('Reclassificação exige responsável.');
}
// Registra decisão administrativa separada; nunca altera chamadas/faltas.
async function registrarReclassificacao(reg){
  validarReclassificacao(reg);
  return api('reclassificacoes_frequencia',{method:'POST',headers:{Prefer:'return=representation'},
    body:JSON.stringify({...reg,criado_em:new Date().toISOString()})});
}
if(typeof module!=='undefined')module.exports={calcularFrequencia,validarReclassificacao};
