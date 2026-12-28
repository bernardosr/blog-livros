'use strict';
{
const $=(s,r=document)=>r.querySelector(s), app=$('#app');
let D;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const MES=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const data=d=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||'');return m?`${+m[3]} ${MES[m[2]-1]} ${m[1]}`:''};
const hoje=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const num=n=>Number(n||0).toLocaleString('pt-PT');
const nota=n=>n==null?'':`${String(n).replace('.',',')}<small>/10</small>`;
const EST={lido:['Lido','#1f6b77'],ler:['A ler','#861a39'],quero:['Quero ler','#8a5a00'],parado:['Deixei a meio','#5d5560']};
const est=b=>`<span class="est" style="--c:${EST[b.estado][1]}">${EST[b.estado][0]}</span>`;
// fundo, letra, desenho
const CORES={azul:['#476c9b','#fff','#8fb4de'],verde:['#2f7683','#fff','#8fd0d8'],vinho:['#984447','#fff','#d5808c'],ceu:['#add9f4','#14222f','#5b8fb8'],ouro:['#d9aa4f','#231a08','#a5701c'],noite:['#22384b','#eaf2f8','#5f8fb5'],papel:['#e9edf0','#1a232c','#984447']};
const cor=b=>CORES[b.cor]||CORES.azul;
const sess={get(k){try{return JSON.parse(sessionStorage.getItem('livros-'+k))}catch(e){return null}},set(k,v){try{v==null?sessionStorage.removeItem('livros-'+k):sessionStorage.setItem('livros-'+k,JSON.stringify(v))}catch(e){}}};
const byDate=(k)=>(a,b)=>(b[k]||'').localeCompare(a[k]||'');
const livro=id=>D.livros.find(b=>b.id===id), lidos=()=>D.livros.filter(b=>b.estado==='lido').sort(byDate('fim'));
let F={tab:'',q:'',gen:'',ord:'fim',...sess.get('filtros')}, anoSel=null;

// Desenho de cada capa, escolhido pelo id do livro
const DES=[
 c=>`<circle cx="62" cy="96" r="34" fill="${c}"/><circle cx="62" cy="96" r="20" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1.5"/>`,
 c=>[0,1,2,3,4,5].map(i=>`<path d="M0 ${72+i*11}q25 -${12-i} 50 0t50 0" fill="none" stroke="${c}" stroke-width="4"/>`).join(''),
 c=>`<path d="M0 122L34 66l20 30 16-22 30 48z" fill="${c}"/><circle cx="74" cy="62" r="7" fill="${c}"/>`,
 c=>[0,1,2,3,4].map(i=>`<rect x="${13+i*16}" y="${112-i*11}" width="11" height="${12+i*11}" fill="${c}"/>`).join(''),
 c=>[38,29,20,11].map((r,i)=>`<path d="M${50-r} 122a${r} ${r} 0 0 1 ${r*2} 0" fill="none" stroke="${c}" stroke-width="5"/>`).join(''),
 c=>`<path d="M50 60l9 24 25 1-20 16 7 25-21-14-21 14 7-25-20-16 25-1z" fill="${c}"/>`];
const hash=s=>[...String(s)].reduce((a,c)=>(a*31+c.charCodeAt(0))>>>0,7);
function capa(b,cls=''){
 const c=cor(b);
 if(b.capa)return `<span class="capa ${cls}"><img src="${esc(b.capa)}" alt="Capa de ${esc(b.titulo)}" loading="lazy"></span>`;
 return `<span class="capa ${cls}${b.titulo.length>24?' lg':''}" style="background:${c[0]};color:${c[1]}"><svg viewBox="0 0 100 150" aria-hidden="true">${DES[hash(b.id)%DES.length](c[2])}</svg><b>${esc(b.titulo)}</b><span>${esc(b.autor)}</span></span>`;
}
const prog=b=>b.paginas?Math.min(100,Math.round((b.pagina||0)/b.paginas*100)):0;
const cartaoLer=b=>`<a class="lc" href="/livro-${b.id}">${capa(b,'mini')}<div><div class="nm">${esc(b.titulo)}</div><div class="au">${esc(b.autor)}</div>${b.estado==='ler'?`<div class="bar"><i style="width:${prog(b)}%"></i></div><div class="mt">Página ${num(b.pagina)} de ${num(b.paginas)} (${prog(b)}%)</div>`:''}</div></a>`;
const linha=b=>`<a class="row" href="/livro-${b.id}">${capa(b,'mini')}<div><div class="n">${esc(b.titulo)}</div><div class="au">${esc(b.autor)}</div></div><span class="mt x">${esc(b.genero)}</span><span class="mt x">${data(b.fim)}</span><span class="nota">${nota(b.nota)}</span></a>`;
const cartaoPost=p=>{const b=livro(p.livro),c=b?cor(b):CORES.noite;return `<a class="card" href="/post-${p.id}"><div class="cimg" style="background:${b?c[2]:c[0]}">${b?capa(b):'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 6c-2-2-5-2-9-2v14c4 0 7 0 9 2 2-2 5-2 9-2V4c-4 0-7 0-9 2zm0 0v14"/></svg>'}</div><div class="cb"><div class="k">${esc(p.etiqueta)}</div><div class="nm">${esc(p.titulo)}</div><p>${esc(p.resumo)}</p><div class="mt">${data(p.data)}</div></div></a>`};
const cab=(t,s)=>`<h1 class="t">${t}</h1><p class="sub">${s}</p>`;
const prosa=t=>String(t||'').split(/\n{2,}/).filter(Boolean).map(p=>'<p>'+esc(p).replace(/\n/g,'<br>').replace(/(https:\/\/[^\s<]+)/g,'<a href="$1" target="_blank" rel="noopener">$1</a>')+'</p>').join('');

function inicio(){
 const p=D.perfil,L=lidos(),y=hoje().slice(0,4),ler=D.livros.filter(b=>b.estado==='ler');
 const ls=p.titulo.split('\n').filter(Boolean),t=ls.map((l,i)=>i&&i===ls.length-1?`<em>${esc(l)}</em>`:esc(l)).join('<br>');
 const E=[...ler,...L,...D.livros.filter(b=>b.estado!=='ler'&&b.estado!=='lido')].slice(0,14),m=Math.ceil(E.length/2);
 const lomb=(b,i,a)=>{const c=cor(b),g=Math.min(700,Math.max(80,b.paginas||250));return `<a class="lomb${i===a.length-1&&a.length>2?' torto':''}" href="/livro-${b.id}" title="${esc(b.titulo)}, ${esc(b.autor)}" style="flex:${22+g/22} 1 0;height:${70+hash(b.id)%27}%;background:${c[0]};color:${c[1]}"><b>${esc(b.titulo)}</b><i></i></a>`};
 return `<section class="hero"><div><p class="eyebrow">${esc(p.sobre)}</p><h1>${t}</h1><p class="bio">${esc(p.bio)}</p><div class="tags">${p.tags.map(x=>`<span class="tag">${esc(x)}</span>`).join('')}</div><div class="acts"><a class="btn" href="/livros">Ver livros</a><a class="btn g" href="/posts">Ler posts</a></div></div>
 <div><div class="estante">${(E.length?[E.slice(0,m),E.slice(m)]:[[]]).map(r=>`<div class="prat">${r.map(lomb).join('')||(E.length?'':'<span class="vazia">Estante à espera de livros</span>')}</div>`).join('')}</div><div class="stats"><a href="/livros"><b>${L.length}</b>lidos</a><a href="/ano"><b>${L.filter(b=>(b.fim||'').startsWith(y)).length}</b>em ${y}</a><a href="/ano"><b>${num(L.reduce((a,b)=>a+(b.paginas||0),0))}</b>páginas</a></div></div></section>`
 +(ler.length?`<section class="hb"><h2>A ler agora</h2><div class="ler">${ler.map(cartaoLer).join('')}</div></section>`:'')
 +(L.length?`<section class="hb"><h2>Últimas leituras<a href="/livros">Ver todos</a></h2><div class="rows">${L.slice(0,4).map(linha).join('')}</div></section>`:'')
 +(D.posts.length?`<section class="hb"><h2>Do blog<a href="/posts">Ver todos</a></h2><div class="posts">${[...D.posts].sort(byDate('data')).slice(0,3).map(cartaoPost).join('')}</div></section>`:'');
}
const op=(v,t,c)=>`<option value="${esc(v)}"${v===c?' selected':''}>${esc(t)}</option>`;
function livros(){
 const n=e=>D.livros.filter(b=>!e||b.estado===e).length,G=[...new Set(D.livros.map(b=>b.genero).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt'));
 if(!G.includes(F.gen))F.gen='';
 return `<div class="section">${cab('Livros','O que li, o que estou a ler e o que vem a seguir.')}<div class="tabs">${[['','Todos'],['lido','Lidos'],['ler','A ler'],['quero','Quero ler'],['parado','A meio']].filter(x=>!x[0]||n(x[0])).map(([k,t])=>`<button data-tab="${k}" class="${F.tab===k?'on':''}">${t}<small>${n(k)}</small></button>`).join('')}</div>
 <div class="fil"><input class="inp" id="f-q" type="search" placeholder="Título ou autor" aria-label="Pesquisar" value="${esc(F.q)}"><select class="inp" id="f-gen" aria-label="Género">${op('','Géneros',F.gen)+G.map(g=>op(g,g,F.gen)).join('')}</select><select class="inp" id="f-ord" aria-label="Ordenar">${op('fim','Mais recentes',F.ord)+op('nota','Melhor nota',F.ord)+op('titulo','Título (A-Z)',F.ord)+op('paginas','Mais páginas',F.ord)}</select></div><div id="lista"></div></div>`;
}
function lista(){
 const box=$('#lista');if(!box)return;sess.set('filtros',F);
 const q=norm(F.q),L=D.livros.filter(b=>(!F.tab||b.estado===F.tab)&&(!F.gen||b.genero===F.gen)&&(!q||norm(b.titulo+' '+b.autor).includes(q)));
 const rk={ler:0,lido:1,quero:2,parado:3};
 L.sort(F.ord==='nota'?(a,b)=>(b.nota??-1)-(a.nota??-1):F.ord==='titulo'?(a,b)=>a.titulo.localeCompare(b.titulo,'pt'):F.ord==='paginas'?(a,b)=>(b.paginas||0)-(a.paginas||0):(a,b)=>rk[a.estado]-rk[b.estado]||(b.fim||'').localeCompare(a.fim||''));
 box.innerHTML=`<div class="mt">${L.length} ${L.length===1?'livro':'livros'}</div>`+(L.length?`<div class="grid">${L.map(b=>`<a class="lv" href="/livro-${b.id}">${capa(b)}<div class="n">${esc(b.titulo)}</div><div class="au">${esc(b.autor)}</div><div class="linha">${est(b)}<span class="nota">${nota(b.nota)}</span></div></a>`).join('')}</div>`:`<p class="empty">${D.livros.length?'Nenhum livro com estes filtros.':'Ainda sem livros.'}</p>`);
}
const falta=(h,t)=>`<div class="section"><a class="back" href="/${h==='inicio'?'':h}">← ${t}</a><p class="empty">Não encontrado.</p></div>`;
function detalhe(id){
 const b=livro(id);if(!b)return falta('livros','Livros');
 const ps=D.posts.filter(p=>p.livro===id),k=(l,v)=>v?`<div>${l}<b>${v}</b></div>`:'';
 return `<div class="section"><div class="top"><a class="back" href="/livros">← Livros</a></div><div class="det">${capa(b)}<div>${est(b)}<h1>${esc(b.titulo)}</h1><div class="au" style="font-size:1.05rem">${esc(b.autor)}</div>
 <div class="kpis">${k('Nota',b.nota!=null?nota(b.nota):'')+k('Páginas',b.paginas?num(b.paginas):'')+k('Publicado em',b.ano?esc(b.ano):'')+k('Terminado',data(b.fim))+k('Género',esc(b.genero))}</div>
 ${b.estado==='ler'?`<div class="bl"><div class="bar"><i style="width:${prog(b)}%"></i></div><div class="mt">Vou na página ${num(b.pagina)} de ${num(b.paginas)} (${prog(b)}%)</div></div>`:''}
 ${b.critica?`<div class="bl"><h2>${b.estado==='quero'?'Porque o quero ler':'O que achei'}</h2><div class="prose">${prosa(b.critica)}</div></div>`:''}
 ${b.citacoes.length?`<div class="bl"><h2>Citações</h2>${b.citacoes.map(c=>`<blockquote>«${esc(c)}»</blockquote>`).join('')}</div>`:''}
 ${ps.length?`<div class="bl"><h2>Posts sobre este livro</h2><div class="posts">${ps.map(cartaoPost).join('')}</div></div>`:''}</div></div></div>`;
}
function citacoes(){
 const C=D.livros.flatMap(b=>b.citacoes.map(c=>[b,c]));
 return `<div class="section">${cab('Citações','Frases que sublinhei. Toca numa para abrir o livro.')}${C.length?`<div class="cits">${C.map(([b,c])=>`<a class="cit" href="/livro-${b.id}" style="background:${cor(b)[0]};color:${cor(b)[1]}"><blockquote>«${esc(c)}»</blockquote><footer>${esc(b.autor)}, ${esc(b.titulo)}</footer></a>`).join('')}</div>`:'<p class="empty">Ainda sem citações.</p>'}</div>`;
}
const posts=()=>`<div class="section">${cab('Posts','Notas de leitura, listas e ideias que ficaram.')}${D.posts.length?`<div class="posts">${[...D.posts].sort(byDate('data')).map(cartaoPost).join('')}</div>`:'<p class="empty">Ainda sem posts.</p>'}</div>`;
function post(id){
 const p=D.posts.find(x=>x.id===id);if(!p)return falta('posts','Posts');const b=livro(p.livro);
 return `<article class="section post"><div class="top"><a class="back" href="/posts">← Posts</a></div><div class="k">${esc(p.etiqueta)}</div><h1>${esc(p.titulo)}</h1><p class="mt" style="margin-bottom:2rem">${data(p.data)}</p><div class="prose">${prosa(p.texto||p.resumo)}</div>${b?cartaoLer(b):''}</article>`;
}
function ano(){
 const Y=[...new Set([hoje().slice(0,4),...lidos().map(b=>(b.fim||'').slice(0,4)).filter(Boolean)])].sort().reverse(),y=Y.includes(anoSel)?anoSel:Y[0];
 const L=lidos().filter(b=>(b.fim||'').startsWith(y)),M=D.perfil.meta||0,N=L.filter(b=>b.nota!=null),md=N.length?Math.round(N.reduce((a,b)=>a+b.nota,0)/N.length*10)/10:null,mx=[...L].sort((a,b)=>(b.paginas||0)-(a.paginas||0))[0];
 return `<div class="section">${cab('O meu ano','Os livros que terminei, empilhados mês a mês.')}<div class="tabs">${Y.map(x=>`<button data-ano="${x}" class="${x===y?'on':''}">${x}</button>`).join('')}</div>
 <div class="meta"><b>${L.length}</b><div>${M?`<div class="bar"><i style="width:${Math.min(100,L.length/M*100)}%"></i></div>`:''}<div class="mt">${M?(L.length>=M?`Meta de ${M} livros cumprida.`:`de ${M} livros. Faltam ${M-L.length} para a meta.`):'livros terminados'}</div></div></div>
 <div class="mes">${MES.map((m,i)=>`<div>${L.filter(b=>+b.fim.slice(5,7)===i+1).map(b=>`<a href="/livro-${b.id}" title="${esc(b.titulo)}" aria-label="${esc(b.titulo)}" style="height:${Math.round(34+Math.min(700,b.paginas||200)/9)}px;background:${cor(b)[0]};color:${cor(b)[1]}">${esc(b.titulo)}</a>`).join('')}</div>`).join('')}</div><div class="ml">${MES.map(m=>`<span>${m}</span>`).join('')}</div>
 <div class="kpis"><div>Páginas lidas<b>${num(L.reduce((a,b)=>a+(b.paginas||0),0))}</b></div>${md!=null?`<div>Nota média<b>${nota(md)}</b></div>`:''}${mx?`<div>Mais longo<b>${esc(mx.titulo)}</b></div>`:''}</div>
 <div class="rows">${L.map(linha).join('')}</div></div>`;
}

const IC={inicio:'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',livros:'<path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l3.5-1L23 19l-3.500 1z"/>',citacoes:'<path d="M4 17c3-1 4-3 4-6H4V6h6v5c0 4-2 7-6 8zM14 17c3-1 4-3 4-6h-4V6h6v5c0 4-2 7-6 8z"/>',posts:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',ano:'<path d="M4 20V10h4v10M10 20V4h4v16M16 20v-7h4v7M2 20h20"/>'};
const NAV=[['inicio','Início'],['livros','Livros'],['citacoes','Citações'],['posts','Posts'],['ano','Ano']];
function moldura(at){
 const nm=esc(D.perfil.nome);
 $('#nav').innerHTML=`<a class="logo" href="/"><svg viewBox="0 0 18 22" fill="currentColor" aria-hidden="true"><path d="M2 0h14a1 1 0 0 1 1 1v21l-8-6-8 6V1a1 1 0 0 1 1-1z"/></svg>${nm}</a><div class="nav-links">${NAV.slice(1).map(([k,t])=>`<a href="/${k}" class="${k===at?'on':''}">${t}</a>`).join('')}</div>`;
 $('#tabbar').innerHTML=NAV.map(([k,t])=>`<a href="/${k==='inicio'?'':k}" class="${k===at?'on':''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>${t}</a>`).join('');
 const ig=/^https:\/\//.test(D.perfil.instagram||'')?`<a href="${esc(D.perfil.instagram)}" target="_blank" rel="noopener">Instagram</a>`:'';
 $('#rodape').innerHTML=`<span>© ${new Date().getFullYear()} ${nm}</span><span>${ig}</span>`;
}
let ultima=null;
function render(){
 const h=location.pathname.replace(/^\/|\/$/g,'')||'inicio',m=/^(livro|post)-(.+)$/.exec(h);
 const v={inicio,livros,citacoes,posts,ano}[h];
 moldura(m?m[1]+'s':v?h:'inicio');
 app.innerHTML=m?(m[1]==='livro'?detalhe(m[2]):post(m[2])):v?v():falta('inicio','Início');
 const nm=D.perfil.nome,o=m&&(m[1]==='livro'?livro(m[2]):D.posts.find(x=>x.id===m[2]));document.title=(o?o.titulo+' · ':h==='inicio'?'':(NAV.find(x=>x[0]===h)||[0,'Não encontrado'])[1]+' · ')+'Livros do '+nm;
 lista();if(ultima!==h&&ultima!==null)scrollTo(0,0);ultima=h;
}


document.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(b){if('tab' in b.dataset){F.tab=b.dataset.tab;b.parentNode.querySelectorAll('button').forEach(x=>x.classList.toggle('on',x===b));lista()}else if(b.dataset.ano){anoSel=b.dataset.ano;render()}return}
 const a=e.target.closest('a');
 if(!a||a.target||a.origin!==location.origin||e.metaKey||e.ctrlKey||e.shiftKey||e.button)return;
 e.preventDefault();if(a.pathname!==location.pathname)history.pushState(null,'',a.pathname);render();
});
document.addEventListener('input',e=>{const t=e.target,k={'f-q':'q','f-gen':'gen','f-ord':'ord'}[t.id];if(k){F[k]=t.value;lista()}});
addEventListener('popstate',render);
fetch('/api/data').then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>{D=d;render()}).catch(()=>{app.innerHTML='<div class="section"><p class="empty">Não foi possível carregar a página. Tenta recarregar.</p></div>'});
}
