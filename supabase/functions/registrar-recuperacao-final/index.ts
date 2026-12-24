// Edge Function: registro oficial da recuperação final (SIDEGE),
// consulta de recuperações pendentes/recentes (SIREDE, ação "consultar") e
// exclusão automática do registro anual quando a nota de uma divisão
// normal é alterada (ação "excluir-por-alteracao-nota").
// A tabela recuperacoes continua com RLS sem policy para o cliente.
// Aqui o servidor valida a sessão do SIGEIA-AUTH, o papel
// (professor/secretaria/admin) e a escola do aluno, recalcula a nota
// anual oficial e a média anual configurada, grava em recuperacoes e
// consolida em notas_confirmadas. Se a consolidação falhar, o registro
// em recuperacoes é desfeito (apagado se novo, restaurado se existente).
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: cors });

const PAPEIS = ["professor", "professor_individual", "secretaria", "admin", "diretor"];
const num = (v: unknown) =>
  v === null || v === undefined || v === "" || !Number.isFinite(Number(v))
    ? null
    : Number(v);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ erro: "método inválido" }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  if (!token) return json({ erro: "sessão inválida" }, 401);
  const { data: { user }, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !user) return json({ erro: "sessão inválida" }, 401);

  const body = await req.json().catch(() => ({}));

  // Ação de consulta (somente leitura): a tabela continua fechada; aqui o
  // servidor valida sessão, papel e escola e devolve só o que o vínculo alcança.
  if (body.acao === "consultar") {
    const { data: perfis, error: perfisErr } = await admin.from("perfis_usuarios")
      .select("papel,escola_id,professor_id")
      .eq("auth_uid", user.id).eq("ativo", true).in("papel", PAPEIS);
    if (perfisErr) return json({ erro: "não foi possível conferir o vínculo" }, 500);
    if (!perfis?.length) return json({ erro: "sem vínculo de professor/secretaria" }, 403);
    const escolaIds = [...new Set(perfis.map((p) => String(p.escola_id)).filter(Boolean))];
    const ehGestao = perfis.some((p) => ["secretaria", "admin", "diretor"].includes(p.papel));
    const professorIds = perfis.map((p) => p.professor_id).filter(Boolean).map(String);
    const tdIds = Array.isArray(body.turma_disciplina_ids)
      ? body.turma_disciplina_ids.map(String).filter(Boolean).slice(0, 500) : [];
    const campos = "id,aluno_id,turma_disciplina_id,divisao_id,tipo,nota_original,nota_recuperacao,nota_considerada,origem,justificativa,situacao,criado_em,escola_id";
    if (tdIds.length) {
      const { data: tds, error: tdErr } = await admin.from("turma_disciplinas")
        .select("id,turma_id,professor_id").in("id", tdIds);
      if (tdErr) return json({ erro: "não foi possível conferir as turmas/disciplinas" }, 500);
      if (!tds?.length || tds.length !== tdIds.length) {
        return json({ erro: "turma/disciplina não encontrada" }, 404);
      }
      const turmaIds = [...new Set(tds.map((t) => String(t.turma_id)))];
      const { data: turmas, error: turmaErr } = await admin.from("turmas")
        .select("id,escola_id").in("id", turmaIds);
      if (turmaErr) return json({ erro: "não foi possível conferir as turmas" }, 500);
      if ((turmas ?? []).some((t) => !escolaIds.includes(String(t.escola_id)))) {
        return json({ erro: "turma fora da escola do vínculo" }, 403);
      }
      if (!ehGestao && tds.some((t) => t.professor_id && !professorIds.includes(String(t.professor_id)))) {
        return json({ erro: "professor não é o responsável por esta turma/disciplina" }, 403);
      }
      let q = admin.from("recuperacoes").select(campos)
        .in("turma_disciplina_id", tdIds).in("escola_id", escolaIds);
      if (body.divisao_id) q = q.eq("divisao_id", String(body.divisao_id));
      if (body.tipo === "divisao" || body.tipo === "anual") q = q.eq("tipo", body.tipo);
      const { data, error } = await q.order("criado_em", { ascending: true });
      if (error) return json({ erro: "não foi possível consultar as recuperações" }, 500);
      return json({ ok: true, recuperacoes: data ?? [] });
    }
    // Recentes: só das escolas do vínculo.
    const limite = Math.min(Math.max(Number(body.limite) || 200, 1), 500);
    const { data, error } = await admin.from("recuperacoes").select(campos)
      .in("escola_id", escolaIds)
      .order("criado_em", { ascending: false }).limit(limite);
    if (error) return json({ erro: "não foi possível consultar as recuperações" }, 500);
    return json({ ok: true, recuperacoes: data ?? [] });
  }

  // Ação de exclusão por alteração de nota: a nota oficial de uma divisão
  // NORMAL mudou, então o registro da recuperação final (tipo "anual",
  // divisao_id nulo por constraint) daquele aluno/disciplina deixa de
  // valer e é apagado, junto da consolidação em notas_confirmadas na
  // divisão final (flag recuperacao_final) — a nota anual volta a ser a
  // soma das divisões normais. A nota lançada na avaliação de recuperação
  // NÃO é apagada: se ainda for necessária, o registro é refeito ao salvar
  // a recuperação de novo. Mesma validação de sessão/papel/escola do
  // registro; a tabela continua fechada, sem policy improvisada.
  if (body.acao === "excluir-por-alteracao-nota") {
    const alunoId = String(body.aluno_id ?? "");
    const turmaDisciplinaId = String(body.turma_disciplina_id ?? "");
    if (!alunoId || !turmaDisciplinaId) {
      return json({ erro: "dados da exclusão incompletos" }, 400);
    }
    // Alteração de nota existente: sem nota anterior é primeiro
    // lançamento, que não exclui (o cliente já filtra; aqui é a trava).
    if (body.nota_anterior === null || body.nota_anterior === undefined) {
      return json({ ok: true, excluidas: 0, motivo: "sem nota anterior" });
    }
    const notaAnterior = num(body.nota_anterior);
    const notaNova = num(body.nota_nova);
    if (notaAnterior !== null && notaNova !== null &&
        Math.abs(notaAnterior - notaNova) <= 0.0005) {
      return json({ ok: true, excluidas: 0, motivo: "nota não mudou" });
    }

    const { data: td } = await admin.from("turma_disciplinas")
      .select("id,turma_id,disciplina_id,professor_id")
      .eq("id", turmaDisciplinaId).maybeSingle();
    if (!td) return json({ erro: "turma/disciplina não encontrada" }, 404);
    const { data: turma } = await admin.from("turmas")
      .select("id,escola_id,periodo_letivo_id,ano")
      .eq("id", td.turma_id).maybeSingle();
    if (!turma) return json({ erro: "turma não encontrada" }, 404);
    const { data: aluno } = await admin.from("alunos")
      .select("id,turma_id,escola_id").eq("id", alunoId).maybeSingle();
    if (!aluno) return json({ erro: "aluno não encontrado" }, 404);
    if (aluno.turma_id && String(aluno.turma_id) !== String(turma.id)) {
      return json({ erro: "aluno não pertence à turma" }, 403);
    }
    if (aluno.escola_id && String(aluno.escola_id) !== String(turma.escola_id)) {
      return json({ erro: "aluno não pertence à escola da turma" }, 403);
    }

    // Papel e escola: vínculo ativo do próprio usuário na escola da turma.
    const { data: perfis, error: perfisErr } = await admin.from("perfis_usuarios")
      .select("papel,escola_id,professor_id,usuario_legado_id")
      .eq("auth_uid", user.id).eq("ativo", true).in("papel", PAPEIS)
      .eq("escola_id", turma.escola_id);
    if (perfisErr) return json({ erro: "não foi possível conferir o vínculo" }, 500);
    if (!perfis?.length) {
      return json({ erro: "sem vínculo de professor/secretaria nesta escola" }, 403);
    }
    const ehGestao = perfis.some((p) => ["secretaria", "admin", "diretor"].includes(p.papel));
    const professorIds = perfis.map((p) => p.professor_id).filter(Boolean).map(String);
    if (!ehGestao && td.professor_id && !professorIds.includes(String(td.professor_id))) {
      return json({ erro: "professor não é o responsável por esta turma/disciplina" }, 403);
    }

    // A divisão alterada, quando informada, não pode ser a própria
    // divisão de recuperação final: salvar a recuperação não a exclui.
    if (body.divisao_id) {
      const { data: divisaoAlterada } = await admin.from("divisoes")
        .select("id,recuperacao_final")
        .eq("id", String(body.divisao_id)).maybeSingle();
      if (!divisaoAlterada) return json({ erro: "divisão alterada não encontrada" }, 400);
      if (divisaoAlterada.recuperacao_final === true) {
        return json({ erro: "a divisão alterada é a de recuperação final: nada a excluir" }, 400);
      }
    }

    // Só o registro anual deste aluno/disciplina/escola; recuperação por
    // divisão (tipo "divisao") nunca é tocada aqui.
    const { data: registros, error: registrosErr } = await admin.from("recuperacoes")
      .select("*")
      .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id)
      .eq("escola_id", turma.escola_id).eq("tipo", "anual")
      .neq("situacao", "cancelada");
    if (registrosErr) {
      return json({ erro: "não foi possível conferir a recuperação final registrada" }, 500);
    }
    if (!registros?.length) return json({ ok: true, excluidas: 0 });

    // Consolidação a desfazer: linhas de notas_confirmadas na(s)
    // divisão(ões) final(is) da escola, identificadas só pela flag.
    const { data: divisoesFinais, error: divFinaisErr } = await admin.from("divisoes")
      .select("id,ordem,escola_id")
      .eq("recuperacao_final", true);
    if (divFinaisErr) {
      return json({ erro: "não foi possível identificar a divisão de recuperação final" }, 500);
    }
    // IDs de todas as divisões finais: a linha consolidada deste aluno só
    // pode apontar para a da própria escola. As ordens, só as da escola
    // (reserva: todas, se o cadastro não trouxer escola_id).
    const idsFinais = new Set((divisoesFinais ?? []).map((d) => String(d.id)));
    const finaisDaEscola = (divisoesFinais ?? [])
      .filter((d) => String(d.escola_id) === String(turma.escola_id));
    const ordensFinais = new Set(
      (finaisDaEscola.length ? finaisDaEscola : (divisoesFinais ?? []))
        .map((d) => Number(d.ordem)));
    const { data: oficiais, error: oficiaisErr } = await admin.from("notas_confirmadas")
      .select("*")
      .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id);
    if (oficiaisErr) {
      return json({ erro: "não foi possível ler a nota anual oficial" }, 500);
    }
    const linhasFinais = (oficiais ?? []).filter((r) =>
      r.divisao_id != null && idsFinais.has(String(r.divisao_id)));
    const notaAnualSemRecuperacao = (oficiais ?? [])
      .filter((r) =>
        !(r.divisao_id != null && idsFinais.has(String(r.divisao_id))) &&
        !ordensFinais.has(Number(r.trimestre)))
      .reduce((s, r) => s + (num(r.nota_final) ?? 0), 0);

    // bloqueado_secretaria respeitado como no registro: nada é apagado
    // sobre consolidação bloqueada; o cliente avisa o usuário.
    if (linhasFinais.length) {
      const trimestresFinais = [...new Set(linhasFinais.map((r) => Number(r.trimestre)))];
      const { data: totais } = await admin.from("totais_disciplina_trimestre")
        .select("bloqueado_secretaria")
        .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id)
        .in("trimestre", trimestresFinais);
      if ((totais ?? []).some((t) => t.bloqueado_secretaria === true)) {
        return json({ erro: "nota bloqueada pela secretaria: recuperação final não excluída" }, 409);
      }
    }

    // Apaga o registro anual e a consolidação da divisão final. Se a
    // consolidação não puder ser desfeita, o registro é restaurado para
    // não deixar oficial parcial (mesmo cuidado do registro).
    const { data: apagados, error: apagarErr } = await admin.from("recuperacoes")
      .delete().in("id", registros.map((r) => r.id)).select("id");
    if (apagarErr) {
      return json({ erro: "não foi possível excluir a recuperação final registrada" }, 500);
    }
    if (linhasFinais.length) {
      const { error: desfazerErr } = await admin.from("notas_confirmadas")
        .delete().in("id", linhasFinais.map((r) => r.id));
      if (desfazerErr) {
        await admin.from("recuperacoes").insert(registros);
        return json({ erro: "não foi possível desfazer a consolidação da recuperação final; registro restaurado" }, 500);
      }
    }
    return json({
      ok: true,
      excluidas: apagados?.length ?? registros.length,
      nota_anual_sem_recuperacao: notaAnualSemRecuperacao,
    });
  }
  const alunoId = String(body.aluno_id ?? "");
  const turmaDisciplinaId = String(body.turma_disciplina_id ?? "");
  const avaliacaoOrigemId = String(body.avaliacao_origem_id ?? "");
  const origem = body.origem === "manual" ? "manual" : "automatica";
  const justificativa = body.justificativa ? String(body.justificativa).trim() : null;
  if (!alunoId || !turmaDisciplinaId || !avaliacaoOrigemId) {
    return json({ erro: "dados da recuperação incompletos" }, 400);
  }
  if (origem === "manual" && (!justificativa || justificativa.length < 5)) {
    return json({ erro: "inclusão manual exige justificativa (mínimo 5 caracteres)" }, 400);
  }

  // Turma/disciplina, turma, aluno e avaliação de origem conferidos no banco.
  const { data: td } = await admin.from("turma_disciplinas")
    .select("id,turma_id,disciplina_id,professor_id")
    .eq("id", turmaDisciplinaId).maybeSingle();
  if (!td) return json({ erro: "turma/disciplina não encontrada" }, 404);
  const { data: turma } = await admin.from("turmas")
    .select("id,escola_id,periodo_letivo_id,ano")
    .eq("id", td.turma_id).maybeSingle();
  if (!turma) return json({ erro: "turma não encontrada" }, 404);
  const { data: aluno } = await admin.from("alunos")
    .select("id,turma_id,escola_id").eq("id", alunoId).maybeSingle();
  if (!aluno) return json({ erro: "aluno não encontrado" }, 404);
  if (aluno.turma_id && String(aluno.turma_id) !== String(turma.id)) {
    return json({ erro: "aluno não pertence à turma" }, 403);
  }
  if (aluno.escola_id && String(aluno.escola_id) !== String(turma.escola_id)) {
    return json({ erro: "aluno não pertence à escola da turma" }, 403);
  }
  const { data: avaliacao } = await admin.from("avaliacoes")
    .select("id,tipo,trimestre,turma_disciplina_id,divisao_id")
    .eq("id", avaliacaoOrigemId).maybeSingle();
  if (!avaliacao || avaliacao.tipo !== "recuperacao" ||
      String(avaliacao.turma_disciplina_id) !== String(td.id)) {
    return json({ erro: "avaliação de recuperação não encontrada para esta turma/disciplina" }, 404);
  }

  // Papel e escola: vínculo ativo do próprio usuário na escola da turma.
  const { data: perfis, error: perfisErr } = await admin.from("perfis_usuarios")
    .select("papel,escola_id,professor_id,usuario_legado_id")
    .eq("auth_uid", user.id).eq("ativo", true).in("papel", PAPEIS)
    .eq("escola_id", turma.escola_id);
  if (perfisErr) return json({ erro: "não foi possível conferir o vínculo" }, 500);
  if (!perfis?.length) {
    return json({ erro: "sem vínculo de professor/secretaria nesta escola" }, 403);
  }
  // Professor só registra na própria turma/disciplina; secretaria/admin/diretor, na escola.
  const ehGestao = perfis.some((p) => ["secretaria", "admin", "diretor"].includes(p.papel));
  const professorIds = perfis.map((p) => p.professor_id).filter(Boolean).map(String);
  if (!ehGestao && td.professor_id && !professorIds.includes(String(td.professor_id))) {
    return json({ erro: "professor não é o responsável por esta turma/disciplina" }, 403);
  }
  // Responsável = quem lançou (perfil de professor, senão a conta Auth).
  const responsavelId = professorIds[0] ?? user.id;

  // Divisão final pela flag, nunca pelo nome; precisa ser a da avaliação.
  const { data: divisao } = await admin.from("divisoes")
    .select("id,ordem,recuperacao_final,escola_id")
    .eq("id", String(body.divisao_final_id ?? avaliacao.divisao_id ?? ""))
    .maybeSingle();
  if (!divisao || divisao.recuperacao_final !== true) {
    return json({ erro: "divisão de recuperação final não identificada pela flag" }, 400);
  }
  if (avaliacao.divisao_id && String(avaliacao.divisao_id) !== String(divisao.id)) {
    return json({ erro: "avaliação não pertence à divisão de recuperação final" }, 400);
  }
  const trimestreFinal = Number(avaliacao.trimestre);

  // Média anual configurada: matriz da escola/período -> parametros.
  let mediaAnual: number | null = null;
  let parametroId: string | null = null;
  if (turma.periodo_letivo_id) {
    const { data: matriz } = await admin.from("matrizes_curriculares")
      .select("parametro_id").eq("escola_id", turma.escola_id)
      .eq("periodo_letivo_id", turma.periodo_letivo_id).limit(1).maybeSingle();
    if (matriz?.parametro_id) {
      parametroId = String(matriz.parametro_id);
      const { data: parametro } = await admin.from("parametros")
        .select("media_minima_anual").eq("id", matriz.parametro_id).maybeSingle();
      mediaAnual = num(parametro?.media_minima_anual);
    }
  }
  if (mediaAnual === null) {
    return json({ erro: "média mínima anual não configurada: recuperação final não registrada" }, 400);
  }

  // Ano letivo do período da turma.
  let anoLetivo: number | null = null;
  if (turma.periodo_letivo_id) {
    const { data: periodo } = await admin.from("periodos_letivos")
      .select("ano_administrativo").eq("id", turma.periodo_letivo_id).maybeSingle();
    anoLetivo = num(periodo?.ano_administrativo);
  }
  if (anoLetivo === null) anoLetivo = num(turma.ano);
  if (anoLetivo === null) return json({ erro: "ano letivo da turma não identificado" }, 400);

  // Nota da recuperação: a gravada na avaliação, não a enviada pelo cliente.
  const { data: notaRow } = await admin.from("notas")
    .select("nota,nao_realizado,ausente,excluido_rec")
    .eq("avaliacao_id", avaliacao.id).eq("aluno_id", alunoId).maybeSingle();
  if (!notaRow || notaRow.excluido_rec === true) {
    return json({ erro: "aluno fora desta recuperação" }, 400);
  }
  const notaRecuperacao = num(notaRow.nota);
  if (notaRecuperacao === null || notaRow.nao_realizado || notaRow.ausente) {
    return json({ erro: "sem nota válida de recuperação para o aluno" }, 400);
  }

  // Nota anual oficial: soma das notas_confirmadas das divisões normais.
  const { data: oficiais, error: oficiaisErr } = await admin.from("notas_confirmadas")
    .select("nota_final,divisao_id,trimestre")
    .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id);
  if (oficiaisErr) return json({ erro: "não foi possível ler a nota anual oficial" }, 500);
  const normais = (oficiais ?? []).filter((r) =>
    String(r.divisao_id) !== String(divisao.id) &&
    Number(r.trimestre) !== trimestreFinal);
  if (!normais.length) {
    return json({ erro: "sem nota anual oficial consolidada para o aluno" }, 400);
  }
  const notaOriginal = normais.reduce((s, r) => s + (num(r.nota_final) ?? 0), 0);
  if (origem !== "manual" && !(notaOriginal < mediaAnual)) {
    // Recuperação final é só para nota abaixo da média. Frequência
    // abaixo de 75% é reclassificação, decidida no Encerramento do
    // SIREDE com justificativa, sem nota e sem abonar falta.
    return json({
      erro: "aluno não elegível automaticamente à recuperação final (nota anual não está abaixo da média anual configurada). Frequência abaixo de 75% é reclassificação no Encerramento, sem nota. Use inclusão manual com justificativa somente para nota.",
    }, 400);
  }
  const notaConsiderada = Math.max(notaOriginal, notaRecuperacao);

  // Validações da consolidação antes de gravar qualquer coisa:
  // bloqueado_secretaria e colisão de divisão com a mesma ordem.
  const { data: totais } = await admin.from("totais_disciplina_trimestre")
    .select("bloqueado_secretaria")
    .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id)
    .eq("trimestre", trimestreFinal);
  if ((totais ?? []).some((t) => t.bloqueado_secretaria === true)) {
    return json({ erro: "nota bloqueada pela secretaria: consolidação não sobrescreve registro bloqueado" }, 409);
  }
  const colisao = (oficiais ?? []).find((r) =>
    Number(r.trimestre) === trimestreFinal &&
    r.divisao_id != null && String(r.divisao_id) !== String(divisao.id));
  if (colisao) {
    return json({ erro: "colisão de divisões com a mesma ordem: já existe nota oficial de outra divisão neste trimestre. Nada foi gravado." }, 409);
  }

  const payload = {
    aluno_id: alunoId,
    turma_id: turma.id,
    turma_disciplina_id: td.id,
    disciplina_id: td.disciplina_id,
    escola_id: turma.escola_id,
    ano_letivo: anoLetivo,
    divisao_id: null,
    tipo: "anual",
    trimestre: null,
    nota_original: notaOriginal,
    nota_recuperacao: notaRecuperacao,
    nota_considerada: notaConsiderada,
    origem,
    justificativa,
    responsavel_id: responsavelId,
    situacao: "concluida",
    avaliacao_origem_id: avaliacao.id,
    atualizado_em: new Date().toISOString(),
  };

  const { data: existentes } = await admin.from("recuperacoes")
    .select("*")
    .eq("aluno_id", alunoId).eq("turma_disciplina_id", td.id)
    .eq("ano_letivo", anoLetivo).eq("tipo", "anual")
    .neq("situacao", "cancelada").limit(1);
  const anterior = existentes?.[0] ?? null;

  const gravadoRes = anterior
    ? await admin.from("recuperacoes").update(payload).eq("id", anterior.id).select("*").single()
    : await admin.from("recuperacoes").insert(payload).select("*").single();
  if (gravadoRes.error) {
    return json({ erro: "não foi possível gravar o registro oficial da recuperação" }, 500);
  }
  const gravado = gravadoRes.data;

  const consolidacao = {
    aluno_id: alunoId,
    turma_id: turma.id,
    turma_disciplina_id: td.id,
    professor_id: responsavelId,
    trimestre: trimestreFinal,
    divisao_id: divisao.id,
    nota_final: notaConsiderada,
    soma_original: notaOriginal,
    justificativa: justificativa || "Recuperação final (maior nota)",
    updated_at: new Date().toISOString(),
  };
  const consRes = await admin.from("notas_confirmadas")
    .upsert(consolidacao, { onConflict: "aluno_id,trimestre,turma_disciplina_id" })
    .select("*").single();
  if (consRes.error) {
    // Desfaz o registro para não deixar oficial parcial.
    if (anterior) {
      const { id: _id, ...restaurar } = anterior;
      await admin.from("recuperacoes").update(restaurar).eq("id", anterior.id);
    } else {
      await admin.from("recuperacoes").delete().eq("id", gravado.id);
    }
    return json({ erro: "não foi possível consolidar a nota oficial; registro desfeito" }, 500);
  }

  return json({
    ok: true,
    recuperacao: gravado,
    nota_original: notaOriginal,
    nota_recuperacao: notaRecuperacao,
    nota_considerada: notaConsiderada,
    media_minima_anual: mediaAnual,
    resultado: notaConsiderada >= mediaAnual ? "APV" : "REP",
    responsavel_id: responsavelId,
  });
});
