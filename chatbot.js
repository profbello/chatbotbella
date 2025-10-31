// ======================================================
// 🤖 Bella - Assistente de Recepção (INSIST / RESIST)
// Versão: com opção de voltar, emojis e envio ao grupo
// ======================================================
//
// Requisitos:
//   npm install whatsapp-web.js qrcode-terminal
//
// Funcionalidade nova:
//   - Cliente pode digitar "voltar" para refazer etapas.
//   - Ao agendar aula experimental, o bot envia os dados
//     para o grupo "Resist Personal Trainers".
//   - Textos com emojis e espaçamento mais leve.
//
// ======================================================

const qrcode = require('qrcode-terminal');
const { Client } = require('whatsapp-web.js');
const client = new Client();

// Mapa de sessões em memória (1 sessão por contato)
const SESSIONS = new Map(); // { from: { step, meta, paused } }

// Links e informações fixas 📍
const ADDRESS_TEXT = 'Rua Pereira Oliveira, 549, Mafra - SC, CEP 89300-160';
const GOOGLE_MAPS_LINK = 'https://www.google.com/maps/search/?api=1&query=Rua+Pereira+Oliveira+549+Mafra+SC+89300-160';
const CROSSX_PLAY = 'https://play.google.com/store/apps/details?id=com.startapps.crossx';
const CROSSX_APPSTORE = 'https://apps.apple.com/br/app/crossx/id1021204358';

// Tabela de preços 💰
const PRICE_TABLE = { 26:316,24:310,22:300,20:280,18:262,16:245,14:218,12:200,10:182,8:160,6:128,4:100 };
const SPECIAL_SEMESTRAL_FOR_4 = 90;
const SPECIAL_ANNUAL_FOR_4 = 81;

// Função auxiliar para formatar valores em BRL
function formatBR(v){ return 'R$ ' + Number(v).toFixed(2).replace('.', ','); }

// Calcula valores de planos com base no nº de aulas
function computePlansForClasses(n){
  n = Number(n); if (!PRICE_TABLE[n]) return null;
  const mensal = PRICE_TABLE[n];
  let semestralMonthly = (n===4) ? SPECIAL_SEMESTRAL_FOR_4 : (PRICE_TABLE[Math.max(n-2,4)] || PRICE_TABLE[4]);
  let annualMonthly = (n===4) ? SPECIAL_ANNUAL_FOR_4 : (PRICE_TABLE[Math.max(n-4,4)] || PRICE_TABLE[4]);
  return { mensal, semestralMonthly, annualMonthly, matricula:50 };
}

// Detecta número de aulas mencionado na mensagem
function detectClassesIntent(text){
  if (!text) return null;
  const m = text.match(/(\d{1,2})\s*(aulas|x|no mês|aulas no mês)?/i);
  if (m) return Number(m[1]);
  return null;
}

// Delay e simulação de digitação 💬
const delay = ms => new Promise(res => setTimeout(res, ms));
async function humanReply(chat, msMin=800, msMax=2000){
  try{ await chat.sendStateTyping(); }catch(e){}
  const t = Math.floor(Math.random()*(msMax-msMin))+msMin;
  await delay(t);
}

// Reinicia a sessão
function resetSession(session){
  session.step = null;
  session.meta = {};
  session.paused = false;
}

// Frases fixas
const OPENING = 'Oi! 😄 Que bom te ver por aqui! Me conta: o que te trouxe até a *INSIST* ou *RESIST*? Está buscando treinar em *grupo*, *individual* ou só quer conhecer mais sobre a gente?';
const RECEPTION_MSG = '📞 A Recepção está ativa das *8h às 12h* e das *14h às 18h40*, de segunda a sexta-feira. Aguarde, logo te atenderemos.\n\nDigite *menu* ou *oi* para voltar ao atendimento automático.';

// QR e inicialização
client.on('qr', qr => qrcode.generate(qr, { small: true }));
client.on('ready', () => console.log('✅ Bella — Assistente de Recepção pronta!'));

// ======================================================
// 🧠 Função para enviar mensagem ao grupo de treinadores
// ======================================================
async function sendToResistGroup(message){
  const chats = await client.getChats();
  const group = chats.find(c => c.isGroup && c.name === 'Resist Personal Trainers');
  if (group){
    await client.sendMessage(group.id._serialized, message);
    console.log('📤 Mensagem enviada ao grupo Resist Personal Trainers');
  } else {
    console.error('❌ Grupo "Resist Personal Trainers" não encontrado.');
  }
}

// ======================================================
// 🎯 Manipulador principal de mensagens
// ======================================================
client.on('message', async msg => {
  try{
    const from = msg.from;
    if (!from.endsWith('@c.us')) return; // apenas chats individuais

    const chat = await msg.getChat();
    const contact = await msg.getContact();
    const name = (contact.pushname || contact.number).split(' ')[0];
    const raw = (msg.body || '').trim();
    const lc = raw.toLowerCase();

    if (!SESSIONS.has(from)) SESSIONS.set(from, { step: null, meta: {}, paused: false });
    const session = SESSIONS.get(from);

    // Se estiver pausado (modo recepção)
    if (session.paused){
      if (/^(menu|oi|ol[áa]|bom dia|boa tarde|boa noite)$/i.test(lc)){
        resetSession(session);
        await humanReply(chat);
        return client.sendMessage(from, `Bem-vindo de volta, ${name}! 👋 Sou a Bella.\n\nDigite:\n1️⃣ - Conhecer *INSIST CrossFit* (grupo)\n2️⃣ - Conhecer *RESIST Personal Trainer* (individual)\n3️⃣ - Agendar aula experimental\n4️⃣ - Ver localização\n5️⃣ - Baixar app CROSSX`);
      } else return;
    }

    // ======================================================
    // 🔹 Etapa inicial - menu / oi / olá
    // ======================================================
    if (/^(menu|oi|ol[áa]|bom dia|boa tarde|boa noite)$/i.test(lc) && session.step === null){
      await humanReply(chat);
      session.step = 'asked_reason';
      return client.sendMessage(from, OPENING);
    }

    // ======================================================
    // 🔹 Cliente explica motivo do contato
    // ======================================================
    if (session.step === 'asked_reason'){
      session.meta.reason_raw = raw;
      if (/\b(grupo|crossfit|insist)\b/i.test(raw)) session.meta.preferred = 'INSIST';
      else if (/\b(individual|personal|resist)\b/i.test(raw)) session.meta.preferred = 'RESIST';
      else session.meta.preferred = 'UNKNOWN';

      await humanReply(chat);
      await client.sendMessage(from, `Entendi, ${name}! 🙌 Você mencionou: "${raw}".\n\nPoderia me contar qual é seu *principal objetivo*? (💪 Ex: melhorar condicionamento, perder peso, ganhar força, reabilitação...)`);
      session.step = 'clarify_goal';
      return;
    }

    // ======================================================
    // 🔹 Etapa: cliente fala objetivo
    // ======================================================
    if (session.step === 'clarify_goal'){
      if (lc === 'voltar'){ resetSession(session); return client.sendMessage(from, '🔙 Voltando ao início. Digite *menu* para recomeçar.'); }

      session.meta.goal = raw;
      await humanReply(chat);
      if (!session.meta.preferred || session.meta.preferred === 'UNKNOWN'){
        await client.sendMessage(from, `Perfeito! 🎯 Seu objetivo é: *"${raw}"*.\n\nVocê imagina treinar em *grupo* (CrossFit) ou com *acompanhamento individual* (Personal Trainer)?\nResponda: grupo / individual / não sei`);
        session.step = 'awaiting_group_or_individual';
        return;
      } else {
        session.step = 'explain_service';
        return handleExplainService(chat, from, session, name);
      }
    }

    // ======================================================
    // 🔹 Cliente decide entre grupo ou individual
    // ======================================================
    if (session.step === 'awaiting_group_or_individual'){
      if (lc === 'voltar'){ session.step = 'clarify_goal'; return client.sendMessage(from, '🔙 Tudo bem! Me relembra seu principal objetivo 😊'); }

      if (/\b(grupo|insist|crossfit)\b/i.test(lc)){
        session.meta.preferred = 'INSIST';
        session.step = 'explain_service';
        return handleExplainService(chat, from, session, name);
      }
      if (/\b(individual|resist|personal)\b/i.test(lc)){
        session.meta.preferred = 'RESIST';
        session.step = 'explain_service';
        return handleExplainService(chat, from, session, name);
      }

      await humanReply(chat);
      return client.sendMessage(from, 'Por favor, responda com: *grupo* ou *individual* 🙏');
    }

    // ======================================================
    // 🔹 Explicação dos serviços
    // ======================================================
    async function handleExplainService(chat, from, session, name){
      await humanReply(chat);
      if (session.meta.preferred === 'INSIST'){
        await client.sendMessage(from, `🔥 *INSIST CrossFit*\n\nTreinos em *grupo* com foco em ginástica, LPO, cardio e movimentos funcionais. Comunidade unida, técnica e evolução constante 💪\n\nAulas de 1h, turmas pequenas (até 10 alunos).`);
      } else {
        await client.sendMessage(from, `💼 *RESIST Personal Trainer*\n\nTreinos *individuais e personalizados*, com avaliação física, Pilates, musculação orientada e HIIT. Ideal para quem busca acompanhamento próximo e resultado sob medida.`);
      }
      await delay(400);
      await humanReply(chat);
      await client.sendMessage(from, `O que você gostaria de ver agora? 👇\n1️⃣ - Horários e regras\n2️⃣ - Vídeos / redes sociais\n3️⃣ - Valores / planos\n4️⃣ - Agendar aula experimental\n5️⃣ - Falar com a recepção\n\nOu digite *voltar* para retornar.`);
      session.step = 'post_explain_options';
      return;
    }

    // ======================================================
    // 🔹 Opções após explicação
    // ======================================================
    if (session.step === 'post_explain_options'){
      if (lc === 'voltar'){ session.step = 'awaiting_group_or_individual'; return client.sendMessage(from, '🔙 Quer mudar para *grupo* ou *individual*?'); }

      if (/^1\b/.test(lc)){
        await humanReply(chat);
        await client.sendMessage(from, `🕒 *Horários INSIST*\nSeg-Sex: 6:30, 7:30, 8:30 (exceto ter/qui), 14:00, 17:00, 18:00, 19:00, 20:00.\nSáb: 8:00.\n\n👦 *CrossFit Kids*: Ter 9:15 e 16:00 | Qui 16:00.\n\n✅ *Check-in:* via app CROSSX. Cancelamento até 30 min antes.`);
        await delay(400);
        await humanReply(chat);
        await client.sendMessage(from, `Deseja ver: a) Vídeos 🎥  b) Valores 💰  c) Agendar aula 📅  d) Falar com recepção ☎️  e) Voltar 🔙`);
        session.step = 'after_schedule_options';
        return;
      }

      if (/^2\b/.test(lc)){
        await humanReply(chat);
        const link = (session.meta.preferred === 'INSIST')
          ? 'https://www.instagram.com/reel/DGJz6i0s_r1/?utm_source=ig_web_copy_link'
          : 'https://www.instagram.com/reel/C6Qxy_hPhGX/?utm_source=ig_web_copy_link';
        await client.sendMessage(from, `🎥 Veja nossos vídeos no Instagram:\n${link}`);
        await delay(300);
        await client.sendMessage(from, `Quer ver: a) Horários 🕒  b) Valores 💰  c) Agendar aula 📅  d) Falar com recepção ☎️  e) Voltar 🔙`);
        session.step = 'after_video_options';
        return;
      }

      if (/^3\b/.test(lc)){
        await humanReply(chat);
        await client.sendMessage(from, '💰 Quantas aulas por mês você gostaria de fazer? (ex: 4 / 8 / 12 / 16)');
        session.step = 'awaiting_classes_for_price';
        return;
      }

      if (/^4\b/.test(lc)){
        session.step = 'awaiting_experiment_choice';
        await humanReply(chat);
        return client.sendMessage(from, '📅 Certo! Deseja agendar uma aula experimental de *grupo (INSIST)* ou *individual (RESIST)*?\nResponda: grupo / individual');
      }

      if (/^5\b/.test(lc)){
        await humanReply(chat);
        await client.sendMessage(from, RECEPTION_MSG);
        session.paused = true;
        resetSession(session);
        return;
      }
    }

    // ======================================================
    // 🔹 Agendamento de aula experimental
    // ======================================================
    if (session.step === 'awaiting_experiment_choice'){
      if (lc === 'voltar'){ session.step = 'post_explain_options'; return client.sendMessage(from, '🔙 Voltando. Escolha outra opção (1 a 5).'); }

      if (/\b(grupo|insist|crossfit)\b/i.test(lc)){
        session.meta.service = 'Aula experimental - Grupo (INSIST)';
        session.step = 'awaiting_schedule_info';
        await humanReply(chat);
        return client.sendMessage(from, 'Perfeito! 🙌 Envie seu *nome completo* e *3 opções de dia/horário* (ex: ter 19h / qua 17h / sáb 8h) 📅');
      }

      if (/\b(individual|resist|personal)\b/i.test(lc)){
        session.meta.service = 'Aula experimental - Individual (RESIST)';
        session.step = 'awaiting_pt_choice';
        await humanReply(chat);
        return client.sendMessage(from, 'Com qual Personal você prefere treinar? 🧑‍🏫\nRafael Bello / Rafael Giacomelli / Carlos Semmer / Alisson Arten / Qualquer um');
      }

      await client.sendMessage(from, 'Responda: *grupo* ou *individual* 🙏');
    }

    // ======================================================
    // 🔹 Escolha do personal trainer
    // ======================================================
    if (session.step === 'awaiting_pt_choice'){
      if (lc === 'voltar'){ session.step = 'awaiting_experiment_choice'; return client.sendMessage(from, '🔙 Quer agendar aula de *grupo* ou *individual*?'); }

      if (/rafael bello/i.test(raw)) session.meta.chosenPT = 'Prof. Rafael Bello';
      else if (/giacomelli/i.test(raw)) session.meta.chosenPT = 'Prof. Rafael Giacomelli';
      else if (/carlos semmer|semm/i.test(raw)) session.meta.chosenPT = 'Prof. Carlos Semmer';
      else if (/alisson/i.test(raw)) session.meta.chosenPT = 'Prof. Alisson Arten';
      else if (/qualquer/i.test(raw)) session.meta.chosenPT = 'Qualquer um';
      else return client.sendMessage(from, 'Por favor, digite o nome do professor desejado ou "Qualquer um".');

      session.step = 'awaiting_schedule_info';
      await humanReply(chat);
      return client.sendMessage(from, `Você escolheu ${session.meta.chosenPT}. 👌\nAgora envie seu *nome completo* e *3 opções de dia/horário* (ex: ter 19h / qua 17h / sáb 8h) 📅`);
    }

    // ======================================================
    // 🔹 Recebe informações e envia ao grupo
    // ======================================================
    if (session.step === 'awaiting_schedule_info'){
      if (lc === 'voltar'){ 
        if (session.meta.service.includes('Individual')) session.step = 'awaiting_pt_choice';
        else session.step = 'awaiting_experiment_choice';
        return client.sendMessage(from, '🔙 Voltando. Escolha novamente a opção anterior.');
      }

      const info = raw;
      const msgToGroup =
        `📥 *Novo pedido de aula experimental*\n\n👤 *Nome:* ${name}\n📞 *Contato:* ${contact.number}\n📘 *Serviço:* ${session.meta.service}\n🏋️ *Professor:* ${session.meta.chosenPT || 'Não especificado'}\n🎯 *Objetivo:* ${session.meta.goal || session.meta.reason_raw || 'Não informado'}\n🗓️ *Solicitação:* ${info}`;

      // Envia ao grupo de treinadores
      await sendToResistGroup(msgToGroup);

      await humanReply(chat);
      await client.sendMessage(from, `✅ Pedido recebido! Obrigado, ${name}! 🙌\n\nNossa equipe vai confirmar o horário em breve. 💬`);
      session.step = 'awaiting_crossx_link_confirm';
      return client.sendMessage(from, 'Deseja o link do app CROSSX para check-in? 📱 (Sim / Não)');
    }

    // ======================================================
    // 🔹 Link do app CROSSX
    // ======================================================
    if (session.step === 'awaiting_crossx_link_confirm'){
      if (/^sim|s$/i.test(lc)){
        resetSession(session);
        await humanReply(chat);
        return client.sendMessage(from, `📱 *App CROSSX:*\n• Google Play: ${CROSSX_PLAY}\n• App Store: ${CROSSX_APPSTORE}\n\nDigite *menu* para voltar ao início.`);
      }
      if (/^n[aã]o|n$/i.test(lc)){
        resetSession(session);
        await humanReply(chat);
        return client.sendMessage(from, 'Tudo bem! 😊 Se precisar, digite *menu* para voltar ao início.');
      }
    }

    // ======================================================
    // 🔹 Consulta de valores
    // ======================================================
    if (session.step === 'awaiting_classes_for_price'){
      if (lc === 'voltar'){ session.step = 'post_explain_options'; return client.sendMessage(from, '🔙 Voltando. Escolha outra opção (1 a 5).'); }

      const n = detectClassesIntent(raw);
      if (!n) return client.sendMessage(from, 'Por favor, envie o número de aulas no mês (ex: 4 / 8 / 12).');

      const plans = computePlansForClasses(n);
      if (!plans) return client.sendMessage(from, 'Número inválido. Tente novamente.');

      const msg = 
        `📊 *Planos para ${n} aulas/mês*\n\n💳 *Mensal:* ${formatBR(plans.mensal)}\n📅 *Semestral:* ${formatBR(plans.semestralMonthly)}\n📆 *Anual:* ${formatBR(plans.annualMonthly)}\n🧾 *Matrícula:* ${formatBR(plans.matricula)}\n\nDeseja *agendar aula experimental*? 📅 (Sim / Não / Voltar)`;

      await humanReply(chat);
      await client.sendMessage(from, msg);
      session.step = 'confirm_after_prices';
      return;
    }

    // ======================================================
    // 🔹 Após consulta de preços
    // ======================================================
    if (session.step === 'confirm_after_prices'){
      if (/^sim|s$/i.test(lc)){
        session.step = 'awaiting_experiment_choice';
        await humanReply(chat);
        return client.sendMessage(from, 'Perfeito! Deseja aula experimental de *grupo* ou *individual*?');
      }
      if (/voltar/i.test(lc)){ session.step = 'post_explain_options'; return client.sendMessage(from, '🔙 Voltando ao menu anterior.'); }
      if (/n[aã]o|n$/i.test(lc)){
        resetSession(session);
        return client.sendMessage(from, 'Tudo certo! 😊 Digite *menu* para voltar quando quiser.');
      }
    }

  }catch(err){
    console.error('Erro:', err);
  }
});

// ======================================================
// 🚀 Inicializa o bot
// ======================================================
client.initialize();
