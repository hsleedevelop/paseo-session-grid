'use strict';
// Isolated, synthetic design fixture. Does not import or connect to Paseo.
const statusInfo = {
  running: { label: 'Running', color: '#23694c', icon: '▶', screen: '#b7e1d2' },
  waiting: { label: 'Waiting', color: '#875800', icon: '!', screen: '#f2d9a5' },
  finished: { label: 'Finished', color: '#325d8b', icon: '✓', screen: '#bcd5e8' },
  error: { label: 'Error', color: '#a0313d', icon: '×', screen: '#edbbc1' },
  idle: { label: 'Idle', color: '#626b73', icon: 'z', screen: '#879898' },
};
const departments = [
  {name:'Product', accent:'#6d8d65',x:5.8,y:29.5, seats:[[12,33],[22.2,33],[32.4,33],[17.1,45.3],[27.3,45.3]]},
  {name:'Platform',accent:'#6c91ab',x:42.4,y:29.5,seats:[[48.6,33],[58.8,33],[69,33],[53.7,45.3],[63.9,45.3]]},
  {name:'Mobile',accent:'#ac7e74',x:5.8,y:60.2,seats:[[12,63.7],[22.2,63.7],[32.4,63.7],[17.1,76],[27.3,76]]},
  {name:'Research',accent:'#a78b54',x:42.4,y:60.2,seats:[[48.6,63.7],[58.8,63.7],[69,63.7],[53.7,76],[63.9,76]]},
];
const fixtures = [
  ['탐색 구조','running','codex','사이드바 탐색 흐름을 구현하고 있습니다.'],
  ['필터 UX','running','claude','상태 필터의 키보드 동작을 다듬고 있습니다.'],
  ['검토 요청','waiting','claude','레이아웃 변경안에 대한 승인을 기다립니다.'],
  ['아이콘 정리','finished','codex','아이콘 정리와 타입 검증을 마쳤습니다.'],
  ['대화 검색','idle','claude','검색 인덱스 작업을 마치고 휴식 중입니다.'],
  ['API 캐시','running','codex','호스트 응답 캐시를 구현하고 있습니다.'],
  ['배포 검토','waiting','claude','배포 전 확인을 기다립니다.'],
  ['이벤트 동기화','running','codex','실시간 상태 이벤트를 연결하고 있습니다.'],
  ['연결 복구','error','claude','테스트 호스트 연결이 끊겼습니다. 확인이 필요합니다.'],
  ['타입 정리','running','codex','공유 스키마 타입을 정리하고 있습니다.'],
  ['화면 전환','running','claude','모바일 화면 전환을 구현하고 있습니다.'],
  ['접근성','running','codex','스크린 리더 레이블을 보완하고 있습니다.'],
  ['알림 배지','finished','claude','알림 배지 구현과 검증을 마쳤습니다.'],
  ['권한 확인','waiting','codex','알림 권한 정책의 확인을 기다립니다.'],
  ['오프라인','running','claude','오프라인 상태 복원을 구현하고 있습니다.'],
  ['시안 피드백','waiting','claude','디자인 방향에 대한 피드백을 기다립니다.'],
  ['문서 분석','running','codex','참고 문서의 동작을 분석하고 있습니다.'],
  ['회귀 점검','error','codex','회귀 검증에서 실패한 항목을 확인해야 합니다.'],
  ['레이아웃 실험','running','claude','20개 세션의 공간 배치를 비교하고 있습니다.'],
  ['리서치 노트','idle','claude','참고 자료를 정리하고 휴식 중입니다.'],
];
const agents = fixtures.map(([title,status,provider,description],index) => ({id:index+1,title,status,provider,description,department:Math.floor(index/5),seat:index%5}));
const hairs=['#3e3432','#724d3b','#292f40','#a4744a','#484542','#383543'];
const shirts=['#688f8c','#b47666','#6e7caa','#9c8c64','#8e789c','#558078'];
const skins=['#eac19b','#f4d4b4','#c8916b','#e1ad86','#edc4a4'];
function person(agent,resting=false) {
  const n=agent.id-1,h=hairs[n%hairs.length],s=shirts[n%shirts.length],skin=skins[n%skins.length];
  const long=n%3===0,glasses=n%4===1;
  return `<g stroke="#4f4840" stroke-width="1.25" stroke-linejoin="round">
    ${resting?'<ellipse cx="45" cy="91" rx="29" ry="5" fill="#555b4f" opacity=".18" stroke="none"/><path d="M31 76l-3 14 11 1 6-13 6 13 11-1-3-14" fill="#4b5964"/>':''}
    <path d="M25 76q-1-29 20-30 21 0 21 30" fill="${s}"/><path d="M39 47v8q6 5 12 0v-8" fill="${skin}"/>
    ${long?`<path d="M27 27q-6 21-1 34l12-6 17 4 11-2q-1-17-5-29" fill="${h}"/>`:''}
    <ellipse cx="29" cy="35" rx="4" ry="6" fill="${skin}"/><ellipse cx="61" cy="35" rx="4" ry="6" fill="${skin}"/>
    <path d="M29 25q1-17 17-16 17 1 16 19l-2 15q-5 10-15 10-11-1-15-11z" fill="${skin}"/>
    <path d="M28 31q-7-18 7-24 10-6 21 2 12 5 7 25l-7-12-9-2 3-6-10 8-9 3z" fill="${h}"/>
    <path d="M34 32l5-1m11 0 5 1" fill="none" stroke="${h}"/>
    <ellipse cx="37" cy="36" rx="1.6" ry="2.3" fill="#343735" stroke="none"/><ellipse cx="53" cy="36" rx="1.6" ry="2.3" fill="#343735" stroke="none"/>
    <path d="M43 43q3 2 6-1" fill="none" stroke="#996a59"/>
    ${glasses?'<g fill="none" stroke="#42525a"><rect x="31" y="32" width="12" height="9" rx="3"/><rect x="47" y="32" width="12" height="9" rx="3"/><path d="M43 35h4"/></g>':''}
    <path d="M29 59l-6 12 10 4m28-16 6 12-10 4" fill="${s}"/><path d="M31 70l9 4m19-4-9 4" stroke="${skin}" stroke-width="6"/>
    <path d="M36 56l3 10m15-10-3 10" fill="none" stroke="#ffffff" opacity=".25"/>
  </g>`;
}
function portrait(agent,resting=false) {return `<svg viewBox="0 0 90 100" aria-hidden="true">${person(agent,resting)}</svg>`;}
function desk(agent) {
  const info=statusInfo[agent.status],idle=agent.status==='idle';
  return `<svg viewBox="0 0 156 133" aria-hidden="true"><defs><linearGradient id="wood-${agent.id}" x2="0" y2="1"><stop stop-color="#e9c894"/><stop offset="1" stop-color="#cda672"/></linearGradient></defs>
    <ellipse cx="78" cy="108" rx="62" ry="8" fill="#535748" opacity=".15"/>
    <g stroke="#71624d" stroke-width="1.25" stroke-linejoin="round">
    <path d="M28 69l-3 34h9l4-34m86 0 5 34h-9l-4-34" fill="#987650"/>
    <rect x="52" y="23" width="47" height="56" rx="14" fill="#788c87" stroke="#526b64"/>
    <path d="M58 75l-3 21h8l8-15h17l8 15h8l-7-21" fill="#53675f" stroke="#526b64"/>
    ${idle?'':`<g transform="translate(34 1)">${person(agent)}</g>`}
    <path d="M24 64l108 0 9 28H15z" fill="url(#wood-${agent.id})"/>
    <path d="M15 92h126v8H15z" fill="#bb925f"/><path d="M20 100h29v15H20z" fill="#c5a16e"/>
    <path d="M23 106h22m-13-2h5" fill="none" stroke="#8c724e"/>
    <path d="M29 72h20m-22 4h13m59 10h31" fill="none" stroke="#fff5d4" opacity=".4"/>
    <path d="M48 50h59v36H48z" fill="#5b6c70" stroke="#455a5a"/><path d="M52 54h51v27H52z" fill="${info.screen}" stroke="none"/>
    <path d="M55 57h19m-19 5h33m-33 5h13m-13 5h26" stroke="${idle?'#627575':info.color}" stroke-width="2" opacity=".65"/>
    <path d="M75 86v6m-9 1h23" fill="none" stroke="#5b6c70" stroke-width="3"/>
    <path d="M54 95h48l2 4H52z" fill="#e2ddd0" stroke="#a49c86"/>
    <path d="M119 77v9q0 6 7 6t7-6v-9z" fill="#f6edcf"/><path d="M133 80q8-1 5 6h-5" fill="none"/>
    </g>${idle?'':`<g><rect x="111" y="24" width="24" height="24" rx="8" fill="#fffdf2" stroke="${info.color}" stroke-width="1.5"/><text x="123" y="41" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="700" fill="${info.color}">${info.icon}</text></g>`}
  </svg>`;
}
function label(agent,vacant=false) {
  const info=statusInfo[agent.status];
  return `<span class="seat-label"><span class="seat-id">${String(agent.id).padStart(2,'0')}</span><span class="seat-name">${agent.title}</span></span><span class="seat-status"><b aria-hidden="true">${vacant?'↗':info.icon}</b>${vacant?'휴게실에 있음':info.label}</span>`;
}
document.getElementById('departments').innerHTML=departments.map(d=>`<div class="department" style="left:${d.x}%;top:${d.y}%;--accent:${d.accent}"><strong>${d.name}</strong><span>5명</span></div>`).join('');
document.getElementById('stations').innerHTML=agents.map(agent=>{
  const d=departments[agent.department],[x,y]=d.seats[agent.seat],vacant=agent.status==='idle';
  return `<${vacant?'div':'button'} ${vacant?'':`type="button" aria-pressed="false"`} class="station ${vacant?'vacant':'agent'}" data-desk="${agent.id}" ${vacant?'':`data-agent="${agent.id}" data-status="${agent.status}"`} style="left:${x}%;top:${y}%;--status:${statusInfo[agent.status].color}" aria-label="${d.name}, ${agent.title}, ${vacant?'빈 책상. 에이전트는 휴게실에 있습니다.':statusInfo[agent.status].label}">${desk(agent)}${label(agent,vacant)}</${vacant?'div':'button'}>`;
}).join('');
document.getElementById('lounge').innerHTML=agents.filter(a=>a.status==='idle').map((agent,index)=>`<button type="button" class="lounger agent" data-agent="${agent.id}" data-status="idle" aria-pressed="false" style="left:${index?88.5:83.8}%;top:${index?63:42}%;--status:${statusInfo.idle.color}" aria-label="공용 휴게실, ${departments[agent.department].name}, ${agent.title}, Idle">${portrait(agent,true)}${label(agent)}</button>`).join('');
let activeFilter='all';
const filters=[['all','전체',20],...Object.entries(statusInfo).map(([key,info])=>[key,info.label,agents.filter(a=>a.status===key).length])];
document.getElementById('filters').innerHTML=filters.map(([key,title,count])=>`<button type="button" class="filter" data-filter="${key}" aria-pressed="${key==='all'}" style="--status:${statusInfo[key]?.color||'#365f4e'}">${key==='all'?'':'<span class="status-dot" aria-hidden="true"></span>'}${title}<span class="filter-count">${count}</span></button>`).join('');
function filterBy(status) {
  activeFilter=status;
  document.querySelectorAll('[data-filter]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.filter===status)));
  document.querySelectorAll('.agent').forEach(el=>el.classList.toggle('dim',status!=='all'&&el.dataset.status!==status));
  const count=status==='all'?20:agents.filter(a=>a.status===status).length;
  document.getElementById('filter-summary').textContent=status==='all'?'20개 세션을 모두 보고 있습니다.':`${statusInfo[status].label} ${count}개를 강조했습니다. 전체 배치는 유지됩니다.`;
}
function selectAgent(id) {
  const agent=agents.find(a=>a.id===Number(id));if(!agent)return;
  document.querySelectorAll('.agent').forEach(el=>el.setAttribute('aria-pressed',String(Number(el.dataset.agent)===agent.id)));
  document.getElementById('selected-avatar').innerHTML=portrait(agent,agent.status==='idle');
  document.getElementById('selected-meta').textContent=`${departments[agent.department].name} / ${String(agent.id).padStart(2,'0')} / ${agent.provider}`;
  document.getElementById('selected-title').textContent=agent.title;
  document.getElementById('selected-description').textContent=agent.description+(agent.status==='idle'?' 원래 책상은 비워 두었습니다.':'');
  const badge=document.getElementById('selected-status');badge.textContent=statusInfo[agent.status].icon+' '+statusInfo[agent.status].label;badge.style.color=statusInfo[agent.status].color;
}
document.getElementById('filters').addEventListener('click',event=>{const button=event.target.closest('[data-filter]');if(button)filterBy(button.dataset.filter);});
document.getElementById('reset').addEventListener('click',()=>filterBy('all'));
document.querySelectorAll('.agent').forEach(el=>el.addEventListener('click',()=>selectAgent(el.dataset.agent)));
selectAgent(3);
