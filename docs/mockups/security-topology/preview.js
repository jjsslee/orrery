// Static demonstration snapshot shared by the three views. No AWS or Orrery API calls.
const $ = selector => document.querySelector(selector);
const icon = (name, size = 16) => `<svg class="icon" aria-hidden="true" style="width:${size}px;height:${size}px"><use href="#${name}"/></svg>`;
const resources = {
  shop: ['shop.example.com', 'CloudFront', 'orbit', 'network'],
  alb: ['shop-alb', 'Application Load Balancer', 'waypoints', 'network'],
  api: ['orders-api', 'API Gateway · REST', 'braces', 'network'],
  promo: ['event.example.com', 'CloudFront', 'orbit', 'network'],
  catalog: ['catalog-api', 'AppSync', 'rss', 'network'],
  app: ['shop-service', 'ECS 서비스', 'container', 'compute'],
  fn: ['order-handler', 'Lambda', 'zap', 'compute'],
  db: ['shop-db', 'RDS 인스턴스', 'database', 'database'],
  table: ['orders', 'DynamoDB', 'table-2', 'database'],
  assets: ['shop-assets', 'S3 버킷', 'archive', 'storage'],
  edge: ['edge-acl', 'WAF Web ACL', 'shield-check', 'security'],
  regional: ['shop-acl', 'WAF Web ACL', 'shield-check', 'security'],
  cert: ['shop.example.com', 'ACM 인증서', 'file-key', 'security'],
  originCert: ['api.example.com', 'ACM 인증서', 'file-key', 'security'],
  ingress: ['shop-alb-sg', '보안 그룹', 'shield', 'security'],
  internal: ['shop-app-sg', '보안 그룹', 'shield', 'security'],
  role: ['orders-role', 'IAM 역할', 'key-round', 'security'],
  kms: ['shop-key', 'KMS 키', 'lock', 'security']
};
const region = 'ap-northeast-2';
const globalRegion = '글로벌';
const acm = 'ACM 인증서';
const sg = '보안 그룹';
const data = '데이터';
const identity = 'IAM · KMS';
const waf = 'WAF';
const settings = {
  edge: {
    group: waf, summary: 'CloudFront · 규칙 8개 · ALLOW', related: ['shop'], result: '연결 1개',
    facts: {'범위':'CLOUDFRONT','기본 동작':'ALLOW','규칙 수':'8개','조회 리전':'us-east-1'},
    note: '규칙과 일치하지 않는 요청에 기본 동작이 적용됩니다. 개별 규칙과 차단 건수는 수집하지 않습니다.'
  },
  regional: {
    group: waf, summary: 'Regional · 규칙 12개 · BLOCK', related: ['alb','api'], result: '연결 2개',
    facts: {'범위':'REGIONAL','기본 동작':'BLOCK','규칙 수':'12개','리전':region},
    note: 'ALB와 REST API에서 같은 Web ACL을 사용합니다. REST API는 연결된 스테이지를 API 단위로 묶어 표시합니다.'
  },
  cert: {
    group: acm, summary: '2026. 12. 27. 만료 · 사용 중', related: ['shop'], result: '만료 12일 전', review: '사용 중인 ACM 인증서',
    facts: {'만료일':'2026. 12. 27.','인증서 상태':'ISSUED','사용 중':'예','리전':'us-east-1'},
    note: '사용 중인 인증서가 30일 안에 만료됩니다. 갱신 상태와 배포 일정을 확인하세요.'
  },
  ingress: {
    group: sg, summary: '인바운드 2개 · 아웃바운드 1개', related: ['alb'], result: '전체 IP 허용', review: '보안 그룹 인바운드',
    facts: {'전체 IP 허용':'있음','인바운드 포트 요약':'TCP 80, TCP 443','VPC':'shop-vpc','리전':region},
    note: '모든 IPv4 또는 IPv6 주소를 허용하는 규칙이 있습니다. 포트 요약은 전체 인바운드 기준으로, 어떤 포트가 전체 IP에 열려 있는지는 알 수 없습니다.'
  },
  assets: {
    group: data, summary: '퍼블릭 액세스 차단 일부 또는 전체 꺼짐', related: ['shop'], result: '차단 설정 검토', review: 'S3 퍼블릭 액세스',
    facts: {'차단 옵션 4개 모두 켜짐':'아니요','버전 관리':'활성','리전':region},
    note: '버킷 차단 옵션 중 하나 이상이 꺼져 있습니다. 계정 설정과 버킷 정책을 함께 확인해야 실제 공개 여부를 알 수 있습니다.'
  },
  promo: {
    group: waf, summary: 'CloudFront · Web ACL 없음', related: [], result: '미연결', review: 'CloudFront WAF',
    facts: {'Web ACL':'없음','배포 활성화':'예','범위':globalRegion},
    note: 'CloudFront 배포 설정에 Web ACL이 없습니다. 이 배포가 WAF 적용 대상인지 확인하세요.'
  },
  catalog: {
    group: waf, summary: 'Web ACL 연결 정보 미수집', related: [], result: '미확인', unknown: true,
    facts: {'WAF 연결':'미확인','대상 유형':'AppSync','리전':region},
    note: 'Regional Web ACL의 AppSync 연결 정보를 모두 확인하지 못했습니다. 연결되지 않은 자원으로 집계하지 않습니다.'
  },
  originCert: {
    group: acm, summary: '2027. 08. 18. 만료 · 사용 중', related: ['alb'], result: '발급됨',
    facts: {'만료일':'2027. 08. 18.','인증서 상태':'ISSUED','사용 중':'예','리전':region},
    note: 'ALB 리스너에 설정된 기본 인증서입니다. 추가 SNI 인증서는 조회하지 않습니다.'
  },
  internal: {
    group: sg, summary: '인바운드 1개 · 아웃바운드 1개', related: ['app'], result: '전체 IP 허용 없음',
    facts: {'전체 IP 허용':'없음','인바운드 포트 요약':'TCP 8080','허용한 그룹':'shop-alb-sg','VPC':'shop-vpc'},
    note: '그룹 간 허용 규칙은 실제 통신이나 애플리케이션 접근 권한을 보장하지 않습니다.'
  },
  db: {
    group: data, summary: '스토리지 암호화 켜짐 · 퍼블릭 접근 꺼짐', related: ['app','kms'], result: '암호화 켜짐',
    facts: {'엔진':'PostgreSQL','퍼블릭 접근':'꺼짐','스토리지 암호화':'켜짐','VPC':'shop-vpc'},
    note: 'ECS 서비스의 구성에서 이 데이터베이스를 참조합니다. 실제 쿼리 실행 여부는 알 수 없습니다.'
  },
  role: {
    group: identity, summary: '신뢰 주체 · lambda.amazonaws.com', related: ['fn'], result: '신뢰 주체 확인',
    facts: {'신뢰 주체':'lambda.amazonaws.com','최대 세션':'1시간','범위':globalRegion},
    note: '신뢰 정책에서 추출한 주체 요약입니다. 정책 조건과 유효 권한은 평가하지 않습니다.'
  },
  kms: {
    group: identity, summary: '고객 관리형 · ENCRYPT_DECRYPT', related: ['db'], result: '사용 가능',
    facts: {'키 상태':'Enabled','관리 주체':'CUSTOMER','키 사양':'SYMMETRIC_DEFAULT','리전':region},
    note: '키 상태와 RDS 설정에서 확인된 키 참조를 표시합니다. 개별 주체의 복호화 권한은 확인하지 않습니다.'
  }
};
const checks = {shop:['edge','cert'], alb:['regional','ingress','originCert'], api:['regional'], app:['internal'], fn:['role'], db:['db','kms'], assets:['assets']};
const targets = ['shop','alb','api','promo','catalog'];
const reviewItems = ['cert','promo','ingress','assets','catalog'];
const badge = id => `<span class="tile ${resources[id][3]}">${icon(resources[id][2],18)}</span>`;
const nameOf = id => resources[id][0];
function resource(id, subtitle = resources[id][1]) {
  return `${badge(id)}<span class="label"><b>${nameOf(id)}</b><small>${subtitle}</small></span>`;
}
function result(id) {
  const s = settings[id];
  const tone = s.unknown ? 'faint' : s.review ? 'attention' : 'plain';
  return `<span class="result ${tone}">${icon(s.unknown ? 'circle-help' : s.review ? 'triangle-alert' : 'circle-check',14)}${s.result}</span>`;
}
function associations() {
  const endings = ['edge','regional','promo','catalog'];
  $('#associations').innerHTML = `
    <div class="endpoints">${targets.map(id => `<button data-detail="${id}">${resource(id)}</button>`).join('')}</div>
    <svg class="wires" viewBox="0 0 120 250" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 25H120 M0 75H42Q54 75 54 87V88Q54 100 66 100H120 M0 125H42Q54 125 54 113V112Q54 100 66 100"/>
      <circle cx="54" cy="100" r="3.5"/>
      <path class="broken" d="M0 175H48 M72 175H120"/>
      <path class="missing" d="M0 225H120"/>
    </svg>
    <div class="policies">${endings.map(id => {
      const s = settings[id];
      return s.review || s.unknown
        ? `<button class="unbound ${s.review ? 'attention' : 'faint'}" data-detail="${id}">${icon(s.review ? 'triangle-alert':'circle-help')} ${s.review ? 'Web ACL 미연결' : '연결 정보 미확인'}${icon('chevron-right')}</button>`
        : `<button class="acl" data-detail="${id}">${resource(id, s.summary)}${icon('chevron-right')}</button>`;
    }).join('')}</div>`;
  $('#reviews').innerHTML = reviewItems.map(id => `
    <button data-detail="${id}">${badge(id)}
      <span class="label"><b>${settings[id].review || 'AppSync WAF'}</b><small>${nameOf(id)}</small></span>
      ${result(id)}${icon('chevron-right')}
    </button>`).join('');
}
let group = '전체';
function inventory() {
  const search = $('#searchField').value.trim().toLowerCase();
  const matches = Object.keys(settings).filter(id => {
    const s = settings[id];
    const terms = [...resources[id], s.group, s.summary, s.result, ...s.related.map(nameOf), ...Object.entries(s.facts).flat()];
    return (group === '전체' || group === s.group) && terms.join(' ').toLowerCase().includes(search);
  });
  $('#total').textContent = matches.length;
  $('#rows').innerHTML = matches.map(id => {
    const s = settings[id];
    return `<tr data-detail="${id}">
      <td><button>${badge(id)}${nameOf(id)}</button></td><td>${resources[id][1]}</td>
      <td>${s.summary}</td><td>${s.related.map(nameOf).join(', ') || (s.unknown ? '미확인' : '—')}</td>
      <td>${result(id)}</td><td>${icon('chevron-right')}</td>
    </tr>`;
  }).join('') || '<tr><td colspan="6" class="empty">일치하는 보안 설정이 없습니다.</td></tr>';
}
function facts(data) {
  return `<dl>${Object.entries(data).map(([key,value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}
function relatedButton(id, attr, subtitle) {
  return `<button class="related" data-${attr}="${id}">${resource(id, subtitle)}${icon('chevron-right')}</button>`;
}
function detail(id) {
  const s = settings[id];
  const meta = s || nodes[id];
  const related = s ? s.related : checks[id];
  const location = nodes[id] ? id : related.find(key => nodes[key]);
  $('#detail').innerHTML = `
    <div class="detailHeading">${badge(id)}<div><small>${resources[id][1]}</small><h2 id="detailName">${nameOf(id)}</h2></div></div>
    ${s ? result(id) : ''}
    ${facts(meta.facts)}
    <p class="note">${icon('info')}${meta.note}</p>
    ${related.length ? `<h3>${s ? '관련 자원' : '보안 설정'} · ${related.length}</h3>` : ''}
    ${related.map(key => relatedButton(key, 'detail', settings[key]?.summary)).join('')}
    ${location ? `<button class="action" data-locate="${location}">${icon('workflow')}토폴로지에서 보기${location === id ? '' : ' · '+nameOf(location)} ${icon('arrow-right')}</button>` : ''}`;
  if (!$('dialog').open) $('dialog').showModal();
  else $('#close').focus();
  $('dialog').scrollTop = 0;
}
function theme(light) {
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  $('#theme').setAttribute('aria-label', light ? '다크 테마' : '라이트 테마');
  $('#theme').innerHTML = icon(light ? 'moon' : 'sun',18);
}
$('#theme').onclick = () => theme(document.documentElement.dataset.theme !== 'light');
$('#groups').innerHTML = ['전체',waf,sg,acm,data,identity].map(g => `<button aria-pressed="${g === group}">${g}</button>`).join('');
$('#groups').onclick = event => {
  if (!event.target.matches('button')) return;
  group = event.target.textContent;
  for (const b of $('#groups').children) b.setAttribute('aria-pressed', b === event.target);
  inventory();
};
$('#searchField').oninput = inventory;
$('#close').onclick = () => $('dialog').close();
$('dialog').onclick = event => {
  if (event.target === $('dialog')) $('dialog').close();
};
document.addEventListener('click', event => {
  const target = event.target.closest('[data-detail]');
  if (target) detail(target.dataset.detail);
});
theme(false);
associations();
inventory();
