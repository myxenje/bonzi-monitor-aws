(() => {
  const $ = (s) => document.querySelector(s);
  const bubble = $('#bubble');
  const bonzi = $('#bonzi');
  const nameInput = $('#username');
  const msgInput = $('#message');
  const joinBtn = $('#btn-join');
  const sendBtn = $('#btn-send');
  const clearBtn = $('#btn-clear');
  const bananaBtn = $('#btn-banana');
  const stressBtn = $('#btn-stress');
  const stressBtnLabel = $('#btn-stress-label');
  const bonziRain = $('#bonzi-rain');

  let currentUser = '';

  const getUser = () => currentUser;

  function setJoined(name) {
    currentUser = name;

    const joined = !!name;

    nameInput.readOnly = joined;
    joinBtn.textContent = joined ? 'Trocar nome' : 'Entrar';

    msgInput.readOnly = !joined;

    msgInput.closest('label').classList.toggle('locked', !joined);

    [sendBtn, bananaBtn].forEach((btn) => {
      btn.classList.toggle('locked', !joined);
      btn.setAttribute('aria-disabled', String(!joined));
    });

    msgInput.placeholder = joined
      ? 'Fale de banana, vírus ou download...'
      : 'Digite seu nome e clique em Entrar';

    (joined ? msgInput : nameInput).focus();
  }


  $('#name-form').addEventListener('submit', (e) => {
    e.preventDefault();

    if (currentUser) {
      setJoined('');
      return;
    }

    const name = nameInput.value.trim().slice(0, 30);

    if (!name) {
      say('Preciso saber seu nome antes de conversar!');
      nameInput.focus();
      return;
    }

    nameInput.value = name;

    setJoined(name);

    say(`Prazer, ${name}! Agora você já pode falar comigo e me dar bananas.`);
  });

  async function api(path, opts = {}) {
    const t0 = performance.now();

    const res = await fetch('/api' + path, {
      headers: {
        'Content-Type': 'application/json'
      },
      ...opts
    });

    $('#m-lat').textContent =
      Math.round(performance.now() - t0) + ' ms';

    let data = null;

    try {
      data = await res.json();
    } catch (_) {}

    if (!res.ok) {
      throw new Error((data && data.error) || 'Erro ' + res.status);
    }

    return data;
  }

  const BANANA_LINES = [
    (r) => `Nham! Já são ${r.bananas} bananas para você, ${r.user}.`,
    (r) => `Uma banana! ${r.user}, você já me deu ${r.bananas}. Estou ficando fofo e potássico.`,
    (r) => `Delícia! Banana número ${r.bananas}. Você é meu(minha) favorito(a), ${r.user}!`,
    (r) => `Nhac nhac... ${r.bananas} bananas, ${r.user}! Meu nível de felicidade subiu 💛`,
    (r) => `${r.user}, com ${r.bananas} bananas você já pode abrir uma quitanda comigo.`,
    (r) => `Banana! Banana! Banana! (${r.bananas} no total, ${r.user}, mas quem está contando?)`,
    (r) => `Que gentileza, ${r.user}! ${r.bananas} bananas e nenhuma casca no chão.`,
    (r) => `Obrigado pela banana! Prometo não vender seus dados. Só as bananas. (${r.bananas})`
  ];

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  let typing;

  function say(text) {
    clearInterval(typing);

    bubble.textContent = '';

    bonzi.classList.add('talking');

    let i = 0;

    typing = setInterval(() => {
      bubble.textContent += text[i++];

      if (i >= text.length) {
        clearInterval(typing);
        bonzi.classList.remove('talking');
      }
    }, 22);
  }

  let stressActive = false;
  let stressToken = '';
  let stressSpawnTimer = null;
  let stressRequestTimer = null;
  let stressSpeechTimer = null;
  let stressStartedAt = 0;
  const MAX_VISIBLE_BONZIS = 100;

  const STRESS_BONZI_IMAGES = [
      './images/bonzi.png',
      './images/bonzi-glass.png',
      './images/bonzi-world.png'
  ];

  let stressBonziImageQueue = [];

  function pickStressBonziImage() {

      if (stressBonziImageQueue.length === 0) {

          stressBonziImageQueue = [...STRESS_BONZI_IMAGES];

          for (let i = stressBonziImageQueue.length - 1; i > 0; i--) {

              const j = Math.floor(Math.random() * (i + 1));

              const temp = stressBonziImageQueue[i];

              stressBonziImageQueue[i] = stressBonziImageQueue[j];

              stressBonziImageQueue[j] = temp;
          }
      }

      return stressBonziImageQueue.shift();
  }

  function askStressToken() {
    if (stressToken) return stressToken;

    const value = window.prompt('Token do teste de stress:');

    stressToken = (value || '').trim();

    return stressToken;
  }

  async function stressApi(payload) {
    const response = await fetch('/api/stress', {
      method: 'POST',

      headers: {
        'Content-Type': 'application/json',
        'X-Stress-Token': stressToken
      },

      body: JSON.stringify(payload)
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || 'Erro HTTP ' + response.status);
    }

    return data;
  }

function spawnStressBonzi() {

    if (!stressActive) return;

    while (bonziRain.children.length >= MAX_VISIBLE_BONZIS) {
        bonziRain.firstElementChild.remove();
    }

    const img = document.createElement('img');
    const selectedImage = pickStressBonziImage();

    img.className = 'stress-bonzi';
    img.alt = '';

    img.onload = () => {
        console.log('BONZI CARREGADO:', selectedImage);
    };

    img.onerror = () => {
        console.error('ERRO AO CARREGAR:', selectedImage);
        img.remove();
    };

    img.src = new URL(selectedImage, document.baseURI).href;

    const size = 60 + Math.random() * 100;

    const maxX = Math.max(0, window.innerWidth - size);
    const maxY = Math.max(0, window.innerHeight - size);

    img.style.width = `${size}px`;
    img.style.height = 'auto';

    img.style.left = `${Math.random() * maxX}px`;
    img.style.top = `${Math.random() * maxY}px`;

    img.style.setProperty(
        '--tilt',
        `${Math.random() * 26 - 13}deg`
    );
    img.style.setProperty(
        '--jump-height',
        `${-(45 + Math.random() * 65)}px`
    );
    img.style.setProperty(
        '--jump-duration',
        `${0.45 + Math.random() * 0.55}s`
    );
    img.style.setProperty(
        '--jump-delay',
        `${-Math.random()}s`
    );
    bonziRain.appendChild(img);

    setTimeout(() => img.remove(), 12000);
}

  const STRESS_LINES = [
    'TESTANDO SERVIDOR!',
    'AUMENTANDO A CARGA!',
    'MAIS BONZIS PARA O SERVIDOR!',
    'VAMOS MONITORAR ESSA CPU!',
    'QUANTA MEMORIA TEMOS AQUI?',
    'BONZI INVADINDO O SERVIDOR!'
  ];

  async function stressPulse() {
    if (!stressActive) return;
    const elapsed = (Date.now() - stressStartedAt) / 1000;
    const level = Math.min(
      10,
      1 + Math.floor(elapsed / 4.5)
    );
    try {
      await stressApi({
        action: 'load',
        level: level
      });
    } catch (err) {
    console.error('Erro na carga do backend:', err);
    say('Falha na comunicacao com o servidor!');
    return;
}

    if (!stressActive) return;
    stressRequestTimer = setTimeout(stressPulse, 1200);
  }

  function startStress() {
    if (!askStressToken()) {
      say('Teste cancelado. Token nao informado.');
      return;
    }

    stressActive = true;
    stressStartedAt = Date.now();
    stressBtnLabel.textContent = 'Parar';

    say('TESTANDO SERVIDOR! PREPARE-SE!');
    spawnStressBonzi();


    stressSpawnTimer = setInterval(
      spawnStressBonzi,
      100
    );

    stressSpeechTimer = setInterval(() => {
      if (stressActive) {
        say(pick(STRESS_LINES));
      }
    }, 6500);

    stressPulse();
  }

  function stopStress(message = 'Teste de stress interrompido.') {
    if (!stressActive) return;

    stressActive = false;

    clearInterval(stressSpawnTimer);
    clearInterval(stressSpeechTimer);
    clearTimeout(stressRequestTimer);

    stressBtnLabel.textContent = 'Iniciar';

    bonziRain.replaceChildren();

    if (stressToken) {
      stressApi({
        action: 'stop'
      }).catch((err) => {
        console.warn(
          'Nao foi possivel enviar parada ao servidor:',
          err
        );
      });
    }

    if (message) {
      say(message);
    }
  }

  stressBtn.addEventListener('click', () => {
    if (stressActive) {
      stopStress();
    } else {
      startStress();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && stressActive) {
      event.preventDefault();
      stopStress();
    }
  });

  let lastRows = [];
  let clearedUpTo = 0;

  try {
    clearedUpTo =
      Number(localStorage.getItem('bonzi_cleared_id')) || 0;
  } catch (_) {}

  const saveCleared = () => {
    try {
      localStorage.setItem(
        'bonzi_cleared_id',
        String(clearedUpTo)
      );
    } catch (_) {}
  };

  function renderChat(rows) {
    lastRows = rows;

    const maxId = rows.reduce(
      (m, r) => Math.max(m, r.id || 0),
      0
    );
    if (maxId && maxId < clearedUpTo) {
      clearedUpTo = 0;
      saveCleared();
    }
    const hasIds = rows.every(
      (r) => typeof r.id === 'number'
    );
    const visible = hasIds
      ? rows.filter((r) => r.id > clearedUpTo)
      : rows;
    const ul = $('#chat-log');
    ul.replaceChildren();
    if (!visible.length) {
      ul.innerHTML = rows.length
        ? '<li class="empty">Chat limpo.</li>'
        : '<li class="empty">Nenhuma mensagem ainda. Diga oi!</li>';
      return;
    }

    visible.slice().reverse().forEach((r) => {
      const li = document.createElement('li');
      const who = document.createElement('div');
      const name = document.createElement('span');
      name.className = 'who';
      name.textContent = r.username;
      const time = document.createElement('span');
      time.className = 'time';
      time.textContent = r.created_at;
      who.append(name, time);
      const msg = document.createElement('div');
      msg.textContent = r.message;
      const rep = document.createElement('div');
      rep.className = 'bonzi-line';
      rep.textContent = 'Bonzi: ' + r.reply;
      li.append(who, msg, rep);
      ul.appendChild(li);
    });

    ul.scrollTop = ul.scrollHeight;
  }

  clearBtn.addEventListener('click', () => {
    clearedUpTo = Math.max(
      clearedUpTo,
      lastRows.reduce(
        (m, r) => Math.max(m, r.id || 0),
        0
      )
    );

    saveCleared();

    renderChat(lastRows);

    say('Chat limpo!');
  });

  function renderRanking(rows) {
    const ol = $('#ranking');

    ol.replaceChildren();

    if (!rows.length) {
      ol.innerHTML =
        '<li class="empty">Ninguém alimentou o Bonzi ainda.</li>';
      return;
    }

    rows.forEach((r) => {
      const li = document.createElement('li');

      const row = document.createElement('span');
      row.className = 'row';

      const n = document.createElement('span');
      n.textContent = r.username;

      const q = document.createElement('span');
      q.className = 'qty';
      q.textContent = r.bananas + ' 🍌';

      row.append(n, q);
      li.appendChild(row);
      ol.appendChild(li);
    });
  }

  function setStatus(el, ok, okText, badText) {
    if (!el) return;

    el.textContent = ok ? okText : badText;
    el.className = ok ? 'ok' : 'bad';
  }

  let offline = false;

  const safe = (fn) => {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  };

  async function refresh() {
    const results = await Promise.allSettled([
      fetch('/api/health', { cache: 'no-store' }).then((r) => r.json()),
      api('/messages'),
      api('/ranking'),
      api('/stats')
    ]);

    const [health, messages, ranking, stats] = results;

    safe(() => {
      if (health.status === 'fulfilled') {
        setStatus($('#m-api'), true, 'Online', '');

        setStatus(
          $('#m-db'),
          health.value.db === 'up',
          'Conectado',
          'Fora do ar'
        );

      } else {
        setStatus($('#m-api'), false, '', 'Sem resposta');
        setStatus($('#m-db'), false, '', 'Desconhecido');
      }
    });

    safe(() => {
      if (messages.status === 'fulfilled') {
        renderChat(messages.value);
      }
    });

    safe(() => {
      if (ranking.status === 'fulfilled') {
        renderRanking(ranking.value);
      }
    });

    safe(() => {
      if (stats.status === 'fulfilled') {
        $('#m-msgs').textContent = stats.value.messages;
        $('#m-ban').textContent = stats.value.bananas;
        $('#m-users').textContent = stats.value.users;
      }
    });

    const online = results.some(
      (r) => r.status === 'fulfilled'
    );

    if (online && offline) {
      offline = false;
      say('Voltei! Estava tirando uma soneca no servidor.');

    } else if (!online && !offline) {
      offline = true;
      say('Ops! Perdi a conexão com o servidor. Tentando de novo...');
    }
  }

  $('#btn-joke').addEventListener('click', async (e) => {
    e.target.disabled = true;

    try {
      say((await api('/joke')).text);

    } catch (err) {
      say('Não consegui lembrar nenhuma piada: ' + err.message);
    }

    e.target.disabled = false;
  });

  bananaBtn.addEventListener('click', async () => {
    if (!currentUser) {
      say('Defina seu nome para poder dar banana!');
      nameInput.focus();
      return;
    }

    bananaBtn.disabled = true;

    try {
      const r = await api('/banana', {
        method: 'POST',
        body: JSON.stringify({
          user: getUser()
        })
      });

      say(pick(BANANA_LINES)(r));

      await refresh();

    } catch (err) {
      say('A banana caiu no chão: ' + err.message);
    }

    bananaBtn.disabled = false;
  });

  $('#chat-form').addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!currentUser) {
      say('Defina seu nome para poder escrever no chat!');
      nameInput.focus();
      return;
    }

    const message = msgInput.value.trim();

    if (!message) return;

    sendBtn.disabled = true;

    try {
      const r = await api('/chat', {
        method: 'POST',
        body: JSON.stringify({
          user: getUser(),
          message
        })
      });

      msgInput.value = '';

      say(r.reply);

      refresh();

    } catch (err) {
      say('Não consegui responder: ' + err.message);
    }

    sendBtn.disabled = false;
    msgInput.focus();
  });

  const tick = () => {
    $('#clock').textContent =
      new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit'
      });
  };

  tick();

  setInterval(tick, 15000);

  setJoined('');

  nameInput.focus();

  refresh();

  setInterval(refresh, 10000);

})();