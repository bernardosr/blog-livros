(function () {
  'use strict';
  var esc = PF.esc;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var data = null, version = 0, section = 'livros';
  var editor = { sec: null, id: null, photos: {} };

  // ───────────── API ─────────────
  function api(method, url, body) {
    return fetch(url, {
      method: method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || 'Erro (' + r.status + ')'); e.status = r.status;
          if (r.status === 401 && $('#admin') && !$('#admin').hidden) { showAuth('f-login'); }
          throw e;
        }
        return j;
      });
    });
  }

  function toast(msg, bad) {
    var t = $('#toast');
    t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); }, bad ? 4000 : 2200);
  }

  // ───────────── autenticação ─────────────
  function showAuth(step) {
    $('#admin').hidden = true; $('#auth').hidden = false;
    $$('.step').forEach(function (s) { s.hidden = s.id !== step; });
    $('#auth-err').textContent = '';
    var f = $('#' + step + ' input'); if (f) setTimeout(function () { f.focus(); }, 50);
  }
  function authErr(e) { $('#auth-err').textContent = e.message; }

  $('#f-login').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target;
    api('POST', '/api/login', { user: f.user.value, password: f.password.value }).then(function (r) {
      f.password.value = '';
      if (r.stage === 'enroll') startEnroll(); else showAuth('f-totp');
    }).catch(authErr);
  });
  $('#f-totp').addEventListener('submit', function (e) {
    e.preventDefault();
    api('POST', '/api/login/totp', { code: e.target.code.value }).then(function (r) {
      e.target.code.value = '';
      if (r.recoveryLeft <= 2) toast('Restam ' + r.recoveryLeft + ' códigos de recuperação. Gera novos em Conta.', true);
      boot();
    }).catch(function (err) { authErr(err); if (err.status === 401 && /expirou/.test(err.message)) showAuth('f-login'); });
  });
  function startEnroll() {
    showAuth('f-enroll');
    api('POST', '/api/2fa/setup').then(function (r) {
      $('#qr').innerHTML = r.qr || '';
      $('#secret').textContent = r.secret.replace(/(.{4})/g, '$1 ').trim();
      $('#otp-link').href = r.uri;
    }).catch(authErr);
  }
  $('#f-enroll').addEventListener('submit', function (e) {
    e.preventDefault();
    api('POST', '/api/2fa/confirm', { code: e.target.code.value }).then(function (r) { showCodes(r.recovery, true); }).catch(authErr);
  });
  var codesAfterAuth = false;
  function showCodes(codes, afterAuth) {
    codesAfterAuth = afterAuth;
    $('#codes').innerHTML = codes.map(function (c) { return '<code>' + esc(c) + '</code>'; }).join('');
    showAuth('s-recovery');
  }

  // ───────────── arranque ─────────────
  function boot() {
    api('GET', '/api/session').then(function (s) {
      if (!s.configured) {
        showAuth('f-login');
        $('#auth-err').textContent = 'O backoffice ainda não está configurado: define a variável ADMIN_PASSWORD (12+ caracteres) no Railway.';
        return;
      }
      if (!s.authenticated) { showAuth(s.stage === 'totp' ? 'f-totp' : 'f-login'); return; }
      return api('GET', '/api/admin/data').then(function (d) {
        data = d; version = d.version;
        $('#auth').hidden = true; $('#admin').hidden = false;
        var w = $('#warn');
        w.hidden = s.persistent;
        w.innerHTML = '<b>Atenção:</b> o servidor não tem um volume persistente. As alterações e fotos perdem-se no próximo deploy. No Railway, adiciona um Volume ao serviço (ex.: montado em <code>/data</code>).';
        var h = location.hash.slice(1);
        go(SECTIONS[h] || h === 'perfil' || h === 'account' ? h : section);
      });
    }).catch(function (e) { showAuth('f-login'); authErr(e); });
  }

  function save(next, msg) {
    return api('PUT', '/api/data', { version: version, data: next }).then(function (r) {
      data = r.data; version = r.version;
      toast(msg || 'Guardado');
      render();
      return true;
    }).catch(function (e) {
      toast(e.message, true);
      if (e.status === 409) setTimeout(function () { location.reload(); }, 1500);
      return false;
    });
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ───────────── definição das secções ─────────────
  function hoje() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  var ESTADOS = [['lido', 'Lido'], ['ler', 'A ler'], ['quero', 'Quero ler'], ['parado', 'Deixei a meio']];
  var CORES = [['azul', 'Azul'], ['verde', 'Verde'], ['vinho', 'Vinho'], ['ceu', 'Azul-claro'], ['ouro', 'Dourado'], ['noite', 'Azul-noite'], ['papel', 'Branco']];
  var HEX = { azul: '#476c9b', verde: '#2f7683', vinho: '#984447', ceu: '#add9f4', ouro: '#d9aa4f', noite: '#22384b', papel: '#e9edf0' };
  function nomeEstado(k) { return ESTADOS.filter(function (o) { return o[0] === k; })[0][1]; }
  function nota(n) { return String(n).replace('.', ','); }

  var SECTIONS = {
    livros: {
      title: 'Livros', one: 'livro', g: 'o', sub: 'O que leste, estás a ler ou queres ler.',
      fields: [
        { k: 'titulo', l: 'Título', t: 'text', req: true, span: true },
        { k: 'autor', l: 'Autor', t: 'text', req: true, list: 'autores' },
        { k: 'genero', l: 'Género', t: 'text', list: 'generos', ph: 'Escolhe ou escreve' },
        { k: 'estado', l: 'Estado', t: 'select', opts: ESTADOS },
        { k: 'fim', l: 'Terminado em', t: 'date', hint: 'Só para livros lidos. Vazio = hoje.' },
        { k: 'paginas', l: 'Páginas', t: 'number', min: 1, max: 20000, step: 1 },
        { k: 'pagina', l: 'Página onde vais', t: 'number', min: 0, max: 20000, step: 1, hint: 'Só para o que estás a ler.' },
        { k: 'nota', l: 'Nota (0 a 10)', t: 'number', min: 0, max: 10, step: 0.5 },
        { k: 'ano', l: 'Ano de publicação', t: 'number', min: -3000, max: 2200, step: 1 },
        { k: 'cor', l: 'Cor da capa e da lombada', t: 'select', opts: CORES },
        { k: 'capa', l: 'Foto da capa (opcional)', t: 'photo', hint: 'Sem foto, a capa é desenhada.' },
        { k: 'critica', l: 'O que achaste', t: 'textarea', rows: 9, span: true, hint: 'Separa parágrafos com uma linha em branco.' },
        { k: 'citacoes', l: 'Citações', t: 'blocks', rows: 5, span: true, hint: 'Uma linha em branco entre cada citação. As aspas são postas sozinhas.' },
      ],
      fix: function (b) { if (b.estado === 'lido' && !b.fim) b.fim = hoje(); return b; },
      blank: function () { return { estado: 'ler', cor: 'azul', citacoes: [] }; },
      sort: function (a, b) {
        var o = { ler: 0, lido: 1, quero: 2, parado: 3 };
        return o[a.estado] - o[b.estado] || (b.fim || '').localeCompare(a.fim || '') || a.titulo.localeCompare(b.titulo, 'pt');
      },
      text: function (b) { return [b.titulo, b.autor, b.genero].join(' '); },
      row: function (b) {
        return '<div class="thumb cor" style="background:' + HEX[b.cor] + '">' + (b.capa ? '<img src="' + esc(b.capa) + '" alt="" loading="lazy"/>' : '') + '</div>' +
          '<div class="item-main"><div class="item-title">' + esc(b.titulo) + '</div>' +
          '<div class="item-sub">' + esc(b.autor) + ' · ' + nomeEstado(b.estado) + (b.fim ? ' · ' + esc(PF.fmtDate(b.fim)) : '') + '</div></div>' +
          '<div class="item-side">' + (b.nota != null ? esc(nota(b.nota)) + '<small>/10</small>' : '') + '</div>';
      },
    },
    posts: {
      title: 'Posts', one: 'post', g: 'o', sub: 'Notas de leitura, listas e opinião.',
      fields: [
        { k: 'rascunho', l: 'Rascunho (só tu vês)', t: 'check', span: true },
        { k: 'titulo', l: 'Título', t: 'text', req: true, span: true },
        { k: 'etiqueta', l: 'Etiqueta', t: 'text', list: 'etiquetas', ph: 'Notas de leitura, Listas…' },
        { k: 'data', l: 'Data', t: 'date', req: true },
        { k: 'livro', l: 'Livro relacionado', t: 'select', span: true, opts: function () {
          return [['', 'Nenhum']].concat(data.livros.slice().sort(function (a, b) { return a.titulo.localeCompare(b.titulo, 'pt'); }).map(function (b) { return [b.id, b.titulo]; }));
        } },
        { k: 'resumo', l: 'Resumo (aparece no cartão)', t: 'textarea', rows: 3, span: true },
        { k: 'texto', l: 'Texto completo', t: 'textarea', rows: 14, span: true, hint: 'Separa parágrafos com uma linha em branco. Links https:// ficam clicáveis.' },
      ],
      blank: function () { return { data: hoje(), livro: '' }; },
      sort: function (a, b) { return (b.data || '').localeCompare(a.data || ''); },
      text: function (p) { return [p.titulo, p.etiqueta, p.resumo].join(' '); },
      row: function (p) {
        return '<div class="item-main"><div class="item-title">' + esc(p.titulo) + (p.rascunho ? '<span class="pill pill-rp">Rascunho</span>' : '') + '</div><div class="item-sub">' + esc(PF.fmtDate(p.data)) + (p.etiqueta ? ' · ' + esc(p.etiqueta) : '') + '</div></div>';
      },
    },
  };
  var PROFILE_FIELDS = [
    { k: 'nome', l: 'Nome', t: 'text', req: true },
    { k: 'meta', l: 'Meta de livros por ano', t: 'number', min: 0, max: 999, step: 1 },
    { k: 'sobre', l: 'Linha por cima do título', t: 'text', span: true },
    { k: 'titulo', l: 'Título grande', t: 'textarea', rows: 3, span: true, hint: 'Uma palavra ou frase por linha. A última linha fica destacada.' },
    { k: 'bio', l: 'Apresentação', t: 'textarea', rows: 4, span: true },
    { k: 'tags', l: 'Etiquetas (separadas por vírgulas)', t: 'tags', span: true, ph: 'Romance, Poesia, Memórias' },
    { k: 'instagram', l: 'Instagram', t: 'url', span: true, ph: 'https://instagram.com/…' },
  ];

  // ───────────── campos de formulário ─────────────
  function datalists() {
    var uniq = function (arr) { return arr.filter(function (v, i) { return v && arr.indexOf(v) === i; }); };
    var lists = {
      autores: uniq(data.livros.map(function (b) { return b.autor; })),
      generos: uniq(data.livros.map(function (b) { return b.genero; }).concat(['Romance', 'Poesia', 'Conto', 'Ensaio', 'Memórias', 'Biografia', 'Policial', 'Ficção científica', 'Fantasia', 'História', 'Infantil'])),
      etiquetas: uniq(data.posts.map(function (p) { return p.etiqueta; }).concat(['Notas de leitura', 'Listas', 'Opinião'])),
    };
    return Object.keys(lists).map(function (k) {
      return '<datalist id="dl-' + k + '">' + lists[k].map(function (v) { return '<option value="' + esc(v) + '">'; }).join('') + '</datalist>';
    }).join('');
  }

  function fieldHtml(f, v) {
    var id = 'f-' + f.k, wrapCls = f.span ? ' span2' : '';
    var attrs = ' id="' + id + '" name="' + f.k + '"' + (f.req ? ' required' : '') + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : '');
    var hint = f.hint ? '<span class="hint" style="text-transform:none;letter-spacing:0;margin:0">' + esc(f.hint) + '</span>' : '';
    if (f.t === 'check') {
      return '<label class="check' + wrapCls + '"><input type="checkbox" name="' + f.k + '"' + (v ? ' checked' : '') + '/> ' + esc(f.l) + '</label>';
    }
    if (f.t === 'photos' || f.t === 'photo') {
      editor.photos[f.k] = f.t === 'photo' ? (v ? [v] : []) : (v || []).slice();
      return '<div class="lbl' + wrapCls + '"><span>' + esc(f.l) + '</span><div class="photos" data-photos="' + f.k + '" data-max="' + (f.t === 'photo' ? 1 : 30) + '"></div>' + hint + '</div>';
    }
    var input, opts = typeof f.opts === 'function' ? f.opts() : f.opts;
    if (f.t === 'blocks') v = (v || []).join('\n\n');
    if (f.t === 'textarea' || f.t === 'blocks') input = '<textarea class="in"' + attrs + ' rows="' + (f.rows || 4) + '">' + esc(v) + '</textarea>';
    else if (f.t === 'select') input = '<select class="in"' + attrs + '>' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
    else {
      var type = f.t === 'tags' ? 'text' : f.t;
      var val = f.t === 'tags' ? (v || []).join(', ') : (v == null ? '' : v);
      input = '<input class="in" type="' + type + '"' + attrs + ' value="' + esc(val) + '"' +
        (f.list ? ' list="dl-' + f.list + '" autocomplete="off"' : '') +
        (f.t === 'number' ? ' inputmode="decimal" min="' + f.min + '" max="' + f.max + '" step="' + (f.step || 'any') + '"' : '') + '/>';
    }
    return '<label class="lbl' + wrapCls + '" for="' + id + '"><span>' + esc(f.l) + (f.req ? ' *' : '') + '</span>' + input + hint + '</label>';
  }

  function formHtml(fields, item) {
    editor.photos = {};
    return '<div class="grid2">' + fields.map(function (f) { return fieldHtml(f, item[f.k]); }).join('') + '</div>' + datalists();
  }

  function collect(fields, root, base) {
    var out = clone(base || {}), errors = [];
    fields.forEach(function (f) {
      var el = root.querySelector('[name="' + f.k + '"]'), v;
      if (f.t === 'photos') v = editor.photos[f.k].slice();
      else if (f.t === 'photo') v = editor.photos[f.k][0] || '';
      else if (f.t === 'check') v = el.checked;
      else if (f.t === 'number') v = el.value === '' ? null : Number(el.value.replace(',', '.'));
      else if (f.t === 'tags') v = el.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      else if (f.t === 'blocks') v = el.value.split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
      else v = el.value.trim();
      if (f.req && (v === '' || v == null)) errors.push('Preenche "' + f.l + '".');
      if (f.t === 'number' && v != null && (isNaN(v) || v < f.min || v > f.max)) errors.push('"' + f.l + '" tem de estar entre ' + f.min + ' e ' + f.max + '.');
      if (f.t === 'url' && v && !/^https:\/\//i.test(v)) errors.push('"' + f.l + '" tem de começar por https://');
      if (f.check) { var c = f.check(v); if (c !== true) errors.push(c); }
      out[f.k] = v;
    });
    return { item: out, errors: errors };
  }

  // ───────────── fotos ─────────────
  function renderPhotos(box) {
    var k = box.getAttribute('data-photos'), max = Number(box.getAttribute('data-max'));
    var list = editor.photos[k];
    box.innerHTML = list.map(function (src, i) {
      if (src === 'loading') return '<div class="ph-item ph-loading">A enviar…</div>';
      return '<div class="ph-item"><img src="' + esc(src) + '" alt=""/>' + (i === 0 && max > 1 ? '<span class="cover">CAPA</span>' : '') +
        '<div class="ph-tools">' + (i > 0 ? '<button type="button" data-ph="left" data-i="' + i + '" title="Mover para a esquerda">◀</button>' : '<span></span>') +
        '<button type="button" data-ph="del" data-i="' + i + '" title="Remover">✕</button></div></div>';
    }).join('') + (list.length < max ? '<label class="ph-add"><span style="font-size:1.4rem">+</span>' + (max > 1 ? 'Adicionar fotos' : 'Escolher foto') +
      '<input type="file" accept="image/*"' + (max > 1 ? ' multiple' : '') + ' hidden data-ph-input="' + k + '"/></label>' : '');
  }

  // Reduz a foto no browser antes de enviar (máx. 1600 px, WebP ou JPEG)
  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas');
        c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var out = c.toDataURL('image/webp', 0.82);
        if (out.indexOf('data:image/webp') !== 0) out = c.toDataURL('image/jpeg', 0.85);
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Não consegui ler esta imagem.')); };
      img.src = url;
    });
  }

  function uploadFiles(k, files, box) {
    var max = Number(box.getAttribute('data-max'));
    var list = editor.photos[k];
    files = Array.prototype.slice.call(files, 0, max - list.length);
    if (max === 1) list.length = 0;
    return Promise.all(files.map(function (file) {
      list.push('loading');
      renderPhotos(box);
      return shrink(file).then(function (d) { return api('POST', '/api/upload', { data: d }); }).then(function (r) {
        list[list.indexOf('loading')] = r.url;
      }).catch(function (e) {
        list.splice(list.indexOf('loading'), 1);
        toast(e.message, true);
      }).then(function () { renderPhotos(box); });
    }));
  }

  document.addEventListener('change', function (e) {
    var k = e.target.getAttribute('data-ph-input');
    if (k) uploadFiles(k, e.target.files, e.target.closest('[data-photos]'));
  });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-ph]');
    if (!b) return;
    var box = b.closest('[data-photos]'), list = editor.photos[box.getAttribute('data-photos')], i = Number(b.getAttribute('data-i'));
    if (b.getAttribute('data-ph') === 'del') list.splice(i, 1);
    else { var t = list[i]; list[i] = list[i - 1]; list[i - 1] = t; }
    renderPhotos(box);
  });

  // ───────────── navegação ─────────────
  var listFilter = { q: '', extra: '' };
  function go(sec) {
    section = sec; listFilter = { q: '', extra: '' };
    history.replaceState(null, '', '#' + sec);
    $$('#secs button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-sec') === sec); });
    render();
    window.scrollTo(0, 0);
  }
  $('#secs').addEventListener('click', function (e) { var b = e.target.closest('[data-sec]'); if (b) go(b.getAttribute('data-sec')); });

  function render() {
    var v = $('#view');
    if (section === 'perfil') return renderProfile(v);
    if (section === 'account') return renderAccount(v);
    var S = SECTIONS[section];
    v.innerHTML = '<div class="v-head"><div><h1>' + S.title + '</h1><p>' + S.sub + '</p></div><div class="v-actions">' +
      '<button class="btn btn-primary" data-act="new">+ ' + novo(S) + '</button></div></div>' +
      '<div class="toolbar"><input class="in" type="search" id="list-q" placeholder="Pesquisar…" value="' + esc(listFilter.q) + '"/>' +
      (section === 'livros' ? '<select class="in" id="list-extra" aria-label="Estado"><option value="">Todos</option>' + ESTADOS.map(function (o) { return '<option value="' + o[0] + '"' + (listFilter.extra === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' : '') +
      '</div><div id="list-box"></div>';
    renderList();
  }
  function novo(S) { return (S.g === 'a' ? 'Nova ' : 'Novo ') + S.one; }
  function renderList() {
    var S = SECTIONS[section], q = PF.norm(listFilter.q);
    var items = data[section].filter(function (it) {
      if (listFilter.extra && it.estado !== listFilter.extra) return false;
      return !q || PF.norm(S.text(it)).indexOf(q) >= 0;
    }).sort(S.sort);
    $('#list-box').innerHTML = '<div class="count">' + items.length + ' de ' + data[section].length + '</div>' +
      (items.length ? '<div class="list">' + items.map(function (it) {
        return '<button class="item" data-edit="' + esc(it.id) + '">' + S.row(it) + '</button>';
      }).join('') + '</div>' : '<div class="list"><p class="empty">Nada aqui ainda. Carrega em “+ ' + novo(S) + '”.</p></div>');
  }
  document.addEventListener('input', function (e) {
    if (e.target.id === 'list-q') { listFilter.q = e.target.value; renderList(); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'list-extra') { listFilter.extra = e.target.value; renderList(); }
  });

  // ───────────── editor ─────────────
  var dlg = $('#editor');
  function openEditor(sec, id, preset) {
    var S = SECTIONS[sec];
    var item = id ? data[sec].filter(function (x) { return x.id === id; })[0] : Object.assign(S.blank(), preset || {});
    if (!item) return;
    editor.sec = sec; editor.id = id || null;
    $('#editor-title').textContent = id ? 'Editar ' + S.one : novo(S);
    $('#editor-body').innerHTML = formHtml(S.fields, item);
    $$('[data-photos]', dlg).forEach(renderPhotos);
    $('#editor-del').hidden = !id;
    dlg.showModal();
    dlg.querySelector('.dlg-body').scrollTop = 0;
  }
  $('#editor-form').addEventListener('submit', function (e) {
    e.preventDefault();
    if (Object.keys(editor.photos).some(function (k) { return editor.photos[k].indexOf('loading') >= 0; })) return toast('Espera que as fotos acabem de enviar.', true);
    var S = SECTIONS[editor.sec];
    var base = editor.id ? data[editor.sec].filter(function (x) { return x.id === editor.id; })[0] : {};
    var res = collect(S.fields, dlg, base);
    if (res.errors.length) return toast(res.errors[0], true);
    if (S.fix) S.fix(res.item);
    var next = clone(data), list = next[editor.sec];
    if (editor.id) list[list.findIndex(function (x) { return x.id === editor.id; })] = res.item;
    else list.push(res.item);
    $('#editor-save').disabled = true;
    save(next, editor.id ? 'Alterações guardadas' : S.one.charAt(0).toUpperCase() + S.one.slice(1) + (S.g === 'a' ? ' adicionada' : ' adicionado')).then(function (ok) {
      $('#editor-save').disabled = false;
      if (ok) dlg.close();
    });
  });
  function removeItem() {
    var S = SECTIONS[editor.sec];
    if (!confirm('Apagar ' + (S.g === 'a' ? 'esta ' : 'este ') + S.one + '? Fica uma cópia de segurança em Conta.')) return;
    var next = clone(data);
    next[editor.sec] = next[editor.sec].filter(function (x) { return x.id !== editor.id; });
    if (editor.sec === 'livros') next.posts.forEach(function (p) { if (p.livro === editor.id) p.livro = ''; });
    save(next, 'Apagado').then(function (ok) { if (ok) dlg.close(); });
  }

  // ───────────── perfil ─────────────
  function renderProfile(v) {
    v.innerHTML = '<div class="v-head"><div><h1>Perfil</h1><p>O que aparece na página principal.</p></div></div>' +
      '<form id="profile-form" class="card" novalidate>' + formHtml(PROFILE_FIELDS, data.perfil) +
      '<button class="btn btn-primary">Guardar perfil</button></form>';
    $$('[data-photos]', v).forEach(renderPhotos);
    $('#profile-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var res = collect(PROFILE_FIELDS, e.target, data.perfil);
      if (res.errors.length) return toast(res.errors[0], true);
      var next = clone(data); next.perfil = res.item;
      save(next, 'Perfil guardado');
    });
  }

  // ───────────── conta e segurança ─────────────
  function renderAccount(v) {
    v.innerHTML = '<div class="v-head"><div><h1>Conta e segurança</h1><p>Autenticação, sessões e cópias de segurança.</p></div></div><div id="acc">A carregar…</div>';
    Promise.all([api('GET', '/api/account'), api('GET', '/api/backups')]).then(function (r) {
      var a = r[0], b = r[1].backups;
      $('#acc').innerHTML =
        '<div class="card"><h2>Autenticação em dois passos</h2><p>Ativa' + (a.since ? ' desde ' + esc(PF.fmtDate(a.since.slice(0, 10))) : '') + ' para o utilizador <b>' + esc(a.user) + '</b>. ' +
        'Restam <b>' + a.recoveryLeft + '</b> códigos de recuperação.</p>' +
        '<button class="btn btn-ghost btn-sm" data-act="regen">Gerar novos códigos de recuperação</button>' +
        '<p class="hint" style="margin-top:.9rem">Perdeste o telemóvel e os códigos? No Railway, define a variável <code>RESET_2FA=1</code>, faz redeploy, entra e configura de novo. Depois remove a variável.</p></div>' +
        '<div class="card"><h2>Sessões</h2><p>As sessões expiram após 12 horas sem uso. Se entraste num computador que não é teu, termina todas.</p>' +
        '<button class="btn btn-danger btn-sm" data-act="logout-all">Terminar todas as sessões</button></div>' +
        '<div class="card"><h2>Cópias de segurança</h2><p>É criada uma cópia antes de cada alteração (ficam as últimas 50). ' + (a.persistent ? '' : '<b>Sem volume persistente, as cópias também se perdem num deploy.</b>') + '</p>' +
        '<div class="row-gap" style="margin-top:0"><button class="btn btn-ghost btn-sm" data-act="export">Descarregar tudo (JSON)</button></div>' +
        (b.length ? '<div class="backups">' + b.map(function (f) {
          var m = /data-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})/.exec(f);
          return '<div><span>' + (m ? esc(PF.fmtDate(m[1]) + ', ' + m[2] + ':' + m[3] + ' (UTC)') : esc(f)) + '</span><button class="btn btn-ghost btn-sm" data-restore="' + esc(f) + '">Repor</button></div>';
        }).join('') + '</div>' : '<p>Ainda não há cópias.</p>') + '</div>';
    }).catch(function (e) { $('#acc').textContent = e.message; });
  }

  // ───────────── ações ─────────────
  document.addEventListener('click', function (e) {
    var ed = e.target.closest('[data-edit]');
    if (ed) return openEditor(section, ed.getAttribute('data-edit'));
    var rs = e.target.closest('[data-restore]');
    if (rs) {
      if (!confirm('Repor o site como estava nesta cópia? O estado atual também fica guardado numa cópia.')) return;
      return api('POST', '/api/backups/restore', { name: rs.getAttribute('data-restore') }).then(function (r) {
        data = r.data; version = r.version; toast('Cópia reposta'); render();
      }).catch(function (err) { toast(err.message, true); });
    }
    var a = e.target.closest('[data-act]');
    if (!a) return;
    var act = a.getAttribute('data-act');
    if (act === 'new') openEditor(section);
    else if (act === 'close') a.closest('dialog').close();
    else if (act === 'delete') removeItem();
    else if (act === 'restart') showAuth('f-login');
    else if (act === 'copy-secret') copy($('#secret').textContent.replace(/\s/g, ''));
    else if (act === 'copy-codes') copy($$('#codes code').map(function (c) { return c.textContent; }).join('\n'));
    else if (act === 'codes-done') { if (codesAfterAuth) boot(); else { $('#auth').hidden = true; $('#admin').hidden = false; go('account'); } }
    else if (act === 'logout') api('POST', '/api/logout').then(function () { location.reload(); });
    else if (act === 'logout-all') { if (confirm('Terminar todas as sessões, incluindo esta?')) api('POST', '/api/logout-all').then(function () { location.reload(); }); }
    else if (act === 'regen') {
      var code = prompt('Para gerar novos códigos, introduz o código atual da app de autenticação:');
      if (code) api('POST', '/api/recovery', { code: code }).then(function (r) { showCodes(r.recovery, false); }).catch(function (err) { toast(err.message, true); });
    }
    else if (act === 'export') {
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var l = document.createElement('a');
      l.href = URL.createObjectURL(blob); l.download = 'livros-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(l); l.click(); l.remove();
    }
  });
  function copy(text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Copiado'); }, function () { prompt('Copia:', text); });
  }
  // não perder alterações por fechar o editor com Esc sem querer
  dlg.addEventListener('cancel', function (e) { if (!confirm('Fechar sem guardar?')) e.preventDefault(); });

  boot();
})();
