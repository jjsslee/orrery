const nodes = {
  shop: {facts:{'범위':globalRegion,'오리진':'3개','배포 상태':'Deployed'},note:'경로 패턴에 따라 요청을 전달할 오리진이 달라집니다.'},
  alb: {facts:{'VPC':'shop-vpc','서브넷':'public-a, public-c','리스너':'HTTPS 443','타깃 그룹':'shop-tg'},note:'리스너 규칙은 shop-tg로 전달하도록 설정되어 있습니다.'},
  app: {facts:{'VPC':'shop-vpc','설정 서브넷':'private-a, private-c','실행 작업':'3 / 3','컨테이너 포트':'8080'},note:'서비스에 설정된 서브넷과 타깃 그룹 기준입니다.'},
  db: settings.db,
  api: {facts:{'유형':'REST','리전':region,'통합 대상':'order-handler'},note:'WAF 연결은 스테이지 단위로 수집되어 여기서는 API 단위로 요약됩니다.'},
  fn: {facts:{'런타임':'Node.js 22','메모리':'512 MB','리전':region},note:'함수 구성에서 orders 테이블 식별자를 참조합니다.'},
  table: {facts:{'리전':region,'상태':'ACTIVE','암호화':'기본'},note:'Lambda 구성에서 확인된 참조입니다. 실제 읽기·쓰기 여부는 알 수 없습니다.'},
  assets: settings.assets
};
let view = 'security', mode = 'path', selected = 'shop', route = 'all', overlay = true, zoom = 1;

const routes = {all:'전체 경로', web:'/api/*', orders:'/orders/*', files:'기본 경로'};
const branches = {web:['alb','app','db'], orders:['api','fn','table'], files:['assets']};
const links = [
  ['shop','alb','/api/*'], ['shop','api','/orders/*'], ['shop','assets','기본 경로'],
  ['alb','app','shop-tg'], ['api','fn','호출'], ['app','db','설정 참조'], ['fn','table','설정 참조']
];
const pathLayout = {
  shop:[116,304], alb:[405,134], app:[680,134], db:[955,134],
  api:[405,304], fn:[680,304], table:[955,304], assets:[405,474]
};
const spaceLayout = {
  shop:[116,260], alb:[405,122], app:[680,122], db:[955,122],
  api:[405,328], fn:[680,328], table:[955,328], assets:[405,505]
};
const chips = {
  edge:'WAF', regional:'WAF', cert:'만료 D-12', ingress:'전체 IP 허용',
  internal:'SG', role:'IAM', db:'암호화', kms:'KMS', assets:'차단 검토'
};
const shortType = id => id === 'alb' ? 'ALB' : resources[id][1];
function active(id) {
  return route === 'all' || id === 'shop' || branches[route].includes(id);
}
function inspector() {
  const meta = nodes[selected];
  const attached = checks[selected] || [];
  const neighbors = links.filter(([a,b]) => (a === selected || b === selected) && active(a) && active(b));
  $('#inspector').innerHTML = `
    <div class="detailHeading">${badge(selected)}<div><small>${resources[selected][1]}</small><h2>${nameOf(selected)}</h2></div></div>
    ${facts(meta.facts)}<p class="note">${icon('info')}${meta.note}</p>
    ${attached.length ? '<h3>보안 설정</h3>' : ''}
    ${attached.map(id => `<button class="insight" data-detail="${id}">${icon(resources[id][2])}
      <span>${settings[id].group}</span>
      <b class="${settings[id].review ? 'attention' : ''}">${settings[id].review || nodes[id] ? settings[id].result : nameOf(id)}</b>${icon('chevron-right',14)}</button>`).join('')}
    <h3>연결 자원 · ${neighbors.length}</h3>
    ${neighbors.map(([a,b,label]) => {
      const peer = a === selected ? b : a;
      return relatedButton(peer, 'node', `${shortType(peer)} · ${label}`);
    }).join('')}`;
}

// Fixed projections keep the same branch order and selection for side-by-side review.
function mapLines(layout, space) {
  return links.map(([a,b,label]) => {
    const [x,y] = layout[a], [end,to] = layout[b];
    const start = x + (space ? 53 : 97);
    const stop = end - (space ? 55 : 100);
    const turn = Math.sign(to-y);
    const mid = space ? 252 : 231;
    const d = !turn ? `M${start} ${y}H${stop}` :
      `M${start} ${y}H${mid-17}q17 0 17 ${17*turn}V${to-17*turn}q0 ${17*turn} 17 ${17*turn}H${stop}`;
    const ref = label === '설정 참조';
    const focused = selected === a || selected === b || route !== 'all';
    const align = a === 'shop' ? (space ? 299 : b === 'api' ? 272 : 259) : (x + end)/2;
    return `<g class="edge ${active(b) ? focused ? 'focus' : '' : 'muted'} ${ref?'reference':''}">
      <path d="${d}"/><path class="arrow" d="M${stop-7} ${to-4}l7 4 -7 4"/>
      <text class="${label.includes('/')?'pattern':''}" x="${align}" y="${to + (b === 'assets' ? 26 : -13)}">${label}</text>
    </g>`;
  }).join('');
}
function columns() {
  return ['진입점','오리진','컴퓨팅','데이터'].map((title,i) => `
    <text class="col" x="${[116,405,680,955][i]}" y="36">${title}</text>
    ${i ? `<path class="divider" d="M${[0,252,543,818][i]} 20v550"/>` : ''}`).join('');
}
function drawNode(id, [x,y], space) {
  const [name,,symbol,cat] = resources[id];
  const labels = (checks[id] || []).filter(key => key !== 'originCert');
  const pins = overlay ? labels.map(key => `
    <button data-detail="${key}" title="${nameOf(key)} · ${settings[key].summary}" class="chip ${settings[key].review ? 'attention' : 'plain'}">
    ${icon(settings[key].review ? 'triangle-alert' : resources[key][2],13)}${chips[key]}</button>`).join('') : '';
  return `<div class="node ${cat} ${active(id) ? '' : 'muted'}" style="left:${x/10.8}%;top:${y/6}%">
    <button data-node="${id}" aria-pressed="${id === selected}">
      ${space ? sculpture(id,symbol) : badge(id)}
      <span class="nodeName"><small>${shortType(id)}</small><b>${name}</b></span>
    </button>
    <div class="pins">${pins}</div>
  </div>`;
}
function draw() {
  const space = mode === 'space';
  const layout = space ? spaceLayout : pathLayout;
  $('#scene').className = mode;
  $('#scene').innerHTML = `<svg viewBox="0 0 1080 600" class="map" aria-hidden="true">
    ${space ? platforms() : columns()}${mapLines(layout,space)}</svg>
    ${Object.entries(layout).map(([id,point]) => drawNode(id,point,space)).join('')}`;
  $('#overlay').setAttribute('aria-pressed',overlay);
  for (const button of document.querySelectorAll('[data-route]')) button.setAttribute('aria-pressed',button.dataset.route === route);
  for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed',button.dataset.mode === mode);
  inspector();
}
function navigate(next) {
  view = next;
  if (next !== 'security') mode = next;
  const isMap = view !== 'security';
  $('#security').hidden = isMap;
  $('#topology').hidden = $('#modes').hidden = !isMap;
  $('.timestamp').hidden = isMap;
  $('#mapNav').setAttribute('aria-pressed',isMap);
  $('#securityNav').setAttribute('aria-pressed',!isMap);
  $('h1').textContent = isMap ? '토폴로지' : '보안 현황';
  if (isMap) draw();
  if (location.hash.slice(1) !== next) history.replaceState(null,'','#'+next);
  window.scrollTo(0,0);
}
function scale(step) {
  zoom = step === 0 ? 1 : Math.min(1.6,Math.max(.8,zoom+step));
  $('#scene').style.width = Math.round(zoom*100)+'%';
  $('#scene').style.minWidth = Math.round(zoom*920)+'px';
  $('#reset').textContent = Math.round(zoom*100)+'%';
}
$('#out').onclick = () => scale(-.2);
$('#in').onclick = () => scale(.2);
$('#reset').onclick = () => scale(0);
$('#mapNav').onclick = () => navigate(mode);
$('#securityNav').onclick = () => navigate('security');
$('#routes').innerHTML = Object.entries(routes).map(([id,name]) => `<button data-route="${id}">${name}</button>`).join('');
$('#overlay').onclick = () => { overlay = !overlay; draw(); };
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.mode) navigate(data.mode);
  if (data.route) {
    route = data.route;
    if (!active(selected)) selected = 'shop';
    draw();
  }
  if (data.node || data.locate) {
    selected = data.node || data.locate;
    if (!active(selected)) route = 'all';
    if (data.locate) {
      $('dialog').close();
      overlay = true;
      navigate(mode);
    } else draw();
    const target = $('#scene [data-node="'+selected+'"]');
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest',inline:'nearest'});
  }
});


// Axonometric SVG study. The platforms describe scope, not network hops.
function platforms() {
  const decks = [
    ['globalDeck', '63,155 239,155 176,359 0,359', '글로벌', 76,182],
    ['vpcDeck', '355,16 1070,16 1008,217 293,217', 'VPC · shop-vpc', 375,42],
    ['regionDeck', '355,232 1070,232 1008,433 551,433 500,598 242,598', '리전 서비스', 375,257]
  ];
  return `<defs>
    <pattern id="grid" patternUnits="userSpaceOnUse" width="46" height="24">
      <path d="M0 12L23 0L46 12L23 24Z" stroke="var(--ink-3)" opacity=".16" stroke-width=".7" fill="none"/>
    </pattern>
  </defs>` + decks.map(([cls,points,label,x,y]) => `
    <g class="deck ${cls}">
      <polygon points="${points}" transform="translate(0,6)" fill="var(--canvas-deep)"/>
      <polygon points="${points}" fill="var(--panel)"/>
      <polygon points="${points}" fill="currentColor" fill-opacity=".058"/>
      <polygon points="${points}" fill="url(#grid)" stroke="none"/>
      <text x="${x}" y="${y}">${label}</text>
    </g>`).join('');
}
function sculpture(id, symbol) {
  const block = (y,h,w) => {
    const top = y-h, side = w/2;
    return `<g stroke-linejoin="round" stroke-width=".9">
      <path d="M${-w} ${top}l${w} ${side}v${h}l${-w} ${-side}z" fill="url(#left-${id})"/>
      <path d="M${w} ${top}l${-w} ${side}v${h}l${w} ${-side}z" fill="url(#right-${id})"/>
      <path d="M${-w} ${top}l${w} ${-side} ${w} ${side} -${w} ${side}z" fill="url(#lid-${id})"/>
    </g>`;
  };
  const stack = (y,w,h) => `<g transform="translate(0,${y})">
    <path d="M-${w} 0a${w} 10 0 0 0 ${w*2} 0v-${h}h-${w*2}z" fill="url(#left-${id})"/>
    <ellipse cy="-${h}" rx="${w}" ry="10" fill="url(#lid-${id})"/>
    <circle cx="-12" cy="2" r="1.2" fill="white"/></g>`;
  let object;
  if (id === 'shop') {
    object = `<g transform="translate(0,-32)"><circle r="27" fill="url(#orb)"/>
      <g fill="none" stroke-width="1.1" stroke="#efeaff"><ellipse rx="12" ry="27"/><ellipse rx="27" ry="8"/>
      <path d="M-24 -13Q0 -4 24 -13M-24 13Q0 22 24 13M0 -27V27"/>
      <ellipse rx="39" ry="11" transform="rotate(-30)" stroke-width="2"/><circle cx="30" cy="-22" r="3" fill="white"/></g></g>`;
  } else if (id === 'app') {
    const server = y => `${block(y,10,26)}<path d="M-21 ${y-6}l12 6" stroke="#fff7dd" stroke-width="2"/><circle cx="20" cy="${y-3}" r="1.6" fill="white"/>`;
    object = server(-9)+server(-24)+server(-39);
  } else if (id === 'db' || id === 'table') {
    object = stack(-9,24,12)+stack(-24,24,12)+stack(-39,24,12);
    if (id === 'table') object += '<path stroke="white" fill="none" d="M-15 -54H15M-15 -48H15M-6 -58V-44M6 -58V-44"/>';
  } else if (id === 'assets') {
    object = `<path d="M-27 -47L-19 -10Q0 5 19 -10L27 -47Z" fill="url(#left-assets)"/>
      <ellipse cy="-47" rx="27" ry="10" fill="url(#lid-assets)"/><ellipse cy="-47" rx="21" ry="6" fill="url(#right-assets)"/>
      <path d="M-24 -37Q0 -4 24 -37" fill="none" stroke="#ecfff0" stroke-width="2"/>`;
  } else {
    object = block(-9,9,31) + `
      <g transform="matrix(1 .26 0 1 0 -39)">
        <rect x="-20" y="-23" width="43" height="46" rx="7" fill="url(#right-${id})"/>
        <rect x="-24" y="-21" width="43" height="46" rx="7" fill="url(#left-${id})"/>
        <use href="#${symbol}" x="-17" y="-13" width="30" height="30" fill="none" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </g>`;
  }
  return `<svg class="model" viewBox="-65 -74 130 110" aria-hidden="true">
    <defs>
      ${id === 'shop' ? '<radialGradient id="orb" cx=".3" cy=".2" r=".9"><stop stop-color="#d8cfff"/><stop offset=".52" stop-color="#9064ea"/><stop offset="1" stop-color="#3b208a"/></radialGradient>' : ''}
      ${[['lid',95,52],['right',42,16],['left',77,29]].map(([name,a,b]) => `
        <linearGradient id="${name}-${id}" x2="1" y2=".5">
          <stop stop-color="color-mix(in srgb, currentColor ${a}%, #162353)"/>
          <stop offset="1" stop-color="color-mix(in srgb, currentColor ${b}%, #0a1231)"/>
        </linearGradient>`).join('')}
    </defs>
    <ellipse cy="11" rx="50" ry="20" fill="#03081b" fill-opacity=".3" stroke="none"/>
    ${block(8,8,48)}${object}
  </svg>`;
}
function initialView() {
  const hash = location.hash.slice(1);
  navigate(['path','space'].includes(hash) ? hash : 'security');
}
window.addEventListener('hashchange',initialView);
scale(0);
initialView();
