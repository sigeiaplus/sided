const {calcularFrequencia,validarReclassificacao}=require('./frequencia.js');
let ok=0;const t=(n,c)=>{console.log((c?'OK  ':'FALHOU ')+n);if(c)ok++;};
const ch=(a,p)=>({aula_id:a,aluno_id:'al1',presente:p});
t('100%',calcularFrequencia({chamadas:[ch(1,true),ch(2,true)],aulasLecionadas:[1,2]}).percentual===100);
t('exatamente 75 regular',calcularFrequencia({chamadas:[ch(1,true),ch(2,true),ch(3,true),ch(4,false)],aulasLecionadas:[1,2,3,4]}).situacao==='regular');
t('abaixo',calcularFrequencia({chamadas:[ch(1,true),ch(2,false)],aulasLecionadas:[1,2]}).situacao==='abaixo_do_minimo');
t('sem chamadas sem_dados',calcularFrequencia({}).situacao==='sem_dados');
t('duplicada não conta',calcularFrequencia({chamadas:[ch(1,true),ch(1,false)],aulasLecionadas:[1]}).percentual===100);
t('aula não lecionada fora',calcularFrequencia({chamadas:[ch(9,false)],aulasLecionadas:[1]}).total===0);
let e=null;try{validarReclassificacao({justificativa:'',responsavelId:'u1'});}catch(x){e=x;}
t('reclassificação exige justificativa',!!e);
console.log(ok+'/7 testes OK');process.exit(ok===7?0:1);
