// historico.js — Etapa 10 (SIDED): preserva lançamentos para o histórico;
// consulta/visualização nunca altera resultado consolidado.
function resumirAnoHistorico({anoLetivo,notasOficiais=[],recuperacoes=[],frequencia=null,resultadoD=null,sl='ATIVA'}={}){
  return {anoLetivo,notasOficiais,recuperacoes,frequencia,resultadoD,sl,
    fonte:'notas_confirmadas.nota_final'};
}
if(typeof module!=='undefined')module.exports={resumirAnoHistorico};
