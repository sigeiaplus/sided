const {resolverConfiguracao,duplicarConfiguracao}=require('./configuracao.js');
let ok=0;const t=(n,c)=>{console.log((c?'OK  ':'FALHOU ')+n);if(c)ok++;};
const cfgs=[{rede_id:'r1',ano_letivo:2026,media_minima:65},{rede_id:'r2',ano_letivo:2026,media_minima:60}];
t('redes com médias diferentes',resolverConfiguracao(cfgs,{redeId:'r2',anoLetivo:2026}).config.media_minima===60);
t('ausência não inventa',resolverConfiguracao(cfgs,{redeId:'r1',anoLetivo:2027}).ok===false);
const copia=duplicarConfiguracao(cfgs[0],2027); copia.media_minima=70;
t('duplicar preserva anterior',cfgs[0].media_minima===65&&copia.ano_letivo===2027);
console.log(ok+'/3 testes OK');process.exit(ok===3?0:1);
