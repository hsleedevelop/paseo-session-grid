'use strict';
// Original pixel shapes and synthetic data. No plugin imports, APIs or timers.
const statuses = {
  running:{label:'Running',color:'#2d725b',icon:'▶',screen:'#8bbba7'},
  waiting:{label:'Waiting',color:'#8b650d',icon:'!',screen:'#d4ba77'},
  finished:{label:'Finished',color:'#42669a',icon:'✓',screen:'#9db6d4'},
  error:{label:'Error',color:'#a44b58',icon:'×',screen:'#d5a0a7'},
  idle:{label:'Idle',color:'#717787',icon:'z',screen:'#87939e'},
};
const projects = ['session-grid','harness','daily-hub','research'];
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
const agents = fixtures.map(([title,status,provider,description],i)=>({id:i+1,title,status,provider,description,project:projects[Math.floor(i/5)],slot:(i%5)*4+Math.floor(i/5)}));
const rect=(x,y,w,h,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const box=(x,y,w,h,c,edge='#646c7a')=>rect(x,y,w,h,edge)+rect(x+1,y+1,w-2,h-2,c);
function plant(x,y){return `<g transform="translate(${x} ${y})">${rect(2,10,9,7,'#9b7770')+rect(3,11,7,4,'#b28a79')+rect(0,3,6,7,'#526e68')+rect(6,1,7,9,'#688b76')+rect(3,0,5,12,'#7b9b7b')+rect(7,3,5,3,'#91aa86')+rect(4,5,2,8,'#526e68')}</g>`;}
function windowArt(x) {
  return box(x,8,64,29,'#b4cbd8','#656e84')+rect(x+3,11,58,21,'#b7d7df')+rect(x+3,25,58,7,'#a5b7c4')+rect(x+6,22,7,10,'#8fa1b5')+rect(x+16,18,8,14,'#98afbf')+rect(x+36,21,10,11,'#91a7b8')+rect(x+49,17,7,15,'#a3b6c6')+rect(x+28,10,2,24,'#e0e1dc')+rect(x+2,34,60,3,'#9a9eac')+rect(x,37,64,2,'#565f73')+rect(x+4,12,10,2,'#e0edf0')+rect(x+5,14,3,4,'#d3e9ed');
}
function backgroundArt() {
  let art=rect(0,0,480,240,'#626e84')+rect(4,3,472,42,'#8995ab')+rect(4,43,472,3,'#566178')+rect(4,46,472,190,'#d2c8b5');
  // One continuous floor. No rugs, departments, partitions or project colors.
  for(let y=47;y<236;y+=16){art+=rect(4,y,472,1,'#bfb7a8')+rect(4,y+1,472,1,'#ded4bf');for(let x=(y%32===15?18:48);x<476;x+=62)art+=rect(x,y+1,1,15,'#c2baa9');}
  art+=rect(4,46,472,3,'#a69f96')+rect(4,46,4,190,'#b3ad9f')+rect(472,46,4,190,'#b3ad9f');
  for(const x of [27,124,221])art+=windowArt(x);
  art+=box(326,7,25,39,'#b9b9b4','#5b6579')+box(330,10,17,22,'#a4c4d1','#858f9f')+rect(344,34,2,3,'#edcf7c')+rect(328,44,21,2,'#d1c8b6');
  art+=box(368,8,17,16,'#e4e2d5','#657086')+rect(376,11,1,5,'#667188')+rect(376,15,5,1,'#667188');
  art+=box(394,21,65,21,'#bbb2a1','#636d7e')+rect(397,25,58,1,'#7a7c7c')+rect(397,33,58,1,'#7a7c7c');
  ['#a87878','#80999b','#c4b181','#7c8aa6','#a29aae'].forEach((c,i)=>{art+=rect(398+i*10,26,6,6,c)+rect(398+i*10,35,7,5,c);});
  art+=plant(8,28)+plant(306,28);
  // Common furniture lives at the outer edge, not between projects.
  art+=box(396,58,64,30,'#b8b6ac','#6a7485')+rect(397,59,62,4,'#e4ddcb')+rect(397,87,62,3,'#a4a499')+rect(427,64,1,20,'#8a9295')+rect(420,71,2,5,'#667080')+rect(431,71,2,5,'#667080');
  art+=box(401,45,15,13,'#526076','#404c60')+rect(404,47,9,3,'#849ba7')+rect(408,52,4,5,'#d8d2bd')+rect(404,56,10,2,'#35475b');
  art+=box(438,45,14,13,'#d7d8d1','#6c7787')+rect(441,47,8,5,'#b1cad1')+rect(443,53,4,2,'#889bb0')+rect(439,56,12,2,'#aab4bb');
  art+=box(402,103,48,12,'#a3adbb','#5f6b82')+rect(408,99,33,6,'#e7e6db')+rect(406,109,34,2,'#657287')+rect(445,106,2,2,'#8da989');
  for(const y of [155,207]){art+=rect(399,y+12,62,3,'#b2aa9e')+box(399,y,62,12,'#657f91','#56677c')+rect(401,y+2,58,3,'#89a3ad')+rect(403,y+6,53,4,'#7896a4')+rect(401,y+11,3,2,'#5f6471')+rect(455,y+11,3,2,'#5f6471');}
  art+=box(448,179,13,15,'#ac9781','#78786e')+rect(451,181,6,5,'#e6decb')+rect(453,182,4,2,'#a0977d');
  art+=plant(460,55)+plant(382,115)+plant(460,212);
  art+=rect(0,236,480,4,'#68758a')+rect(0,0,4,240,'#68758a')+rect(476,0,4,240,'#68758a')+rect(4,236,472,1,'#aab3bb');
  return art;
}
function avatar(agent){
  const n=agent.id-1,ink='#4b4e60',hair=['#514656','#755746','#363e53','#9a7555','#5b555b'][n%5],skin=['#edc69e','#cda480','#e2b58e','#f1d0b1'][n%4],shirt=['#7b9b9d','#b1847c','#8691af','#ac9a78','#9685a8','#6d9391'][n%6];
  let art=rect(3,23,11,2,'#aca79b')+rect(4,1,8,1,ink)+rect(3,2,10,3,ink)+rect(2,4,12,6,ink)+rect(3,4,10,7,skin)+rect(4,11,8,2,skin)+rect(3,2,10,3,hair)+rect(4,1,8,2,hair)+rect(3,5,2,3,hair)+rect(11,4,2,4,hair)+rect(5,4,4,1,hair)+rect(4,3,3,1,'#ffffff15');
  if(n%3===0)art+=rect(2,7,2,7,hair)+rect(12,7,2,7,hair);
  art+=rect(5,7,1,2,ink)+rect(10,7,1,2,ink)+rect(7,10,2,1,'#b08069');
  if(n%4===1)art+=rect(4,6,4,1,ink)+rect(9,6,4,1,ink)+rect(4,7,1,2,ink)+rect(7,7,3,1,ink)+rect(12,7,1,2,ink)+rect(5,9,3,1,ink)+rect(9,9,3,1,ink);
  art+=rect(3,13,10,7,ink)+rect(4,13,8,6,shirt)+rect(2,14,2,4,shirt)+rect(12,14,2,4,shirt)+rect(2,18,2,2,skin)+rect(12,18,2,2,skin)+rect(6,13,4,1,'#e6d5bd')+rect(4,20,3,3,'#5a657c')+rect(9,20,3,3,'#5a657c')+rect(3,23,4,2,ink)+rect(9,23,4,2,ink);
  return art;
}
function desk(agent){
  const idle=agent.status==='idle';let art=rect(4,30,42,2,'#b6af9e')+box(23,4,17,19,'#8b96a7','#6c7487')+rect(26,6,11,2,'#a6b1bc');
  if(!idle)art+=`<g transform="translate(23 0)">${avatar(agent)}</g>`;
  art+=rect(5,24,3,8,'#838584')+rect(42,24,3,8,'#838584')+box(3,18,44,11,'#cdc4b0','#7e8190')+rect(4,19,42,2,'#e0d7c1')+rect(4,26,42,2,'#aaa493')+rect(6,29,10,3,'#aaa79c')+rect(8,30,6,1,'#7d838a');
  art+=box(7,10,17,13,'#53637b','#48556b')+rect(9,12,13,8,statuses[agent.status].screen)+rect(10,13,7,1,idle?'#73818c':'#dae6d5')+rect(10,16,10,1,idle?'#73818c':'#d9e1cb')+rect(15,23,2,2,'#596a7f')+rect(11,25,11,1,'#7e8996')+rect(26,24,10,2,'#e9e5d5')+rect(27,24,1,1,'#a1a4a1')+rect(30,24,1,1,'#a1a4a1')+rect(33,24,1,1,'#a1a4a1')+rect(40,21,3,3,'#ebdfbc')+rect(43,22,1,1,'#d6c7a3');
  return `<svg class="sprite" viewBox="0 0 50 34" aria-hidden="true">${art}</svg>`;
}
const label=agent=>`<span class="label"><span class="id">${String(agent.id).padStart(2,'0')}</span><span class="name">${agent.title}</span></span>`;
const signal=agent=>`<span class="signal" aria-hidden="true">${statuses[agent.status].icon}</span>`;
document.getElementById('background').innerHTML=backgroundArt();
document.getElementById('stations').innerHTML=agents.map(agent=>{
  const x=42+(agent.slot%5)*68,y=59+Math.floor(agent.slot/5)*42,idle=agent.status==='idle';
  return `<${idle?'div':'button'} ${idle?'':'type="button" aria-pressed="false"'} class="station ${idle?'vacant':'agent'}" data-desk="${agent.id}" data-project="${agent.project}" ${idle?'':`data-agent="${agent.id}" data-status="${agent.status}"`} style="left:${x/480*100}%;top:${y/240*100}%;--status:${statuses[agent.status].color}" aria-label="${agent.project}, ${agent.title}, ${idle?'빈 책상. 휴게 공간에서 쉬는 중':statuses[agent.status].label}">${desk(agent)}${label(agent)}${idle?'':signal(agent)}</${idle?'div':'button'}>`;
}).join('');
document.getElementById('lounge').innerHTML=agents.filter(a=>a.status==='idle').map((agent,index)=>`<button type="button" class="lounger agent" data-agent="${agent.id}" data-status="idle" data-project="${agent.project}" aria-pressed="false" aria-label="휴게 공간, ${agent.project}, ${agent.title}, Idle" style="left:88%;top:${index?77:55}%;--status:${statuses.idle.color}"><svg class="sprite" viewBox="0 0 16 25" aria-hidden="true">${avatar(agent)}</svg>${label(agent)}${signal(agent)}</button>`).join('');
document.getElementById('projects').innerHTML=[['all','전체',20],...projects.map(name=>[name,name,5])].map(([key,name,count])=>`<button class="project" data-project-filter="${key}" type="button" aria-pressed="${key==='all'}">${name}<span class="count">${count}</span></button>`).join('');
let selectedProject='all',selectedStatus='all';
const matchingProject=a=>selectedProject==='all'||a.project===selectedProject;
function renderFilters(){
  const subset=agents.filter(matchingProject);
  document.getElementById('filters').innerHTML=[['all','전체',subset.length],...Object.entries(statuses).map(([key,s])=>[key,s.label,subset.filter(a=>a.status===key).length])].map(([key,name,count])=>`<button class="filter" type="button" data-status-filter="${key}" aria-pressed="${selectedStatus===key}" ${count===0?'disabled':''} style="--status:${statuses[key]?.color||'#53647d'}">${key==='all'?'':'<span class="status-dot" aria-hidden="true"></span>'}${name}<span class="count">${count}</span></button>`).join('');
}
function applyFilters(){
  const subset=agents.filter(matchingProject),match=subset.filter(a=>selectedStatus==='all'||a.status===selectedStatus);
  document.querySelectorAll('[data-desk],.lounger').forEach(el=>{el.hidden=selectedProject!=='all'&&el.dataset.project!==selectedProject;el.classList.toggle('dim',selectedStatus!=='all'&&el.dataset.status!==selectedStatus);});
  document.querySelectorAll('[data-project-filter]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.projectFilter===selectedProject)));
  document.getElementById('room-title').textContent=selectedProject==='all'?'공용 오피스':selectedProject;
  const idle=subset.filter(a=>a.status==='idle').length;
  document.getElementById('room-count').textContent=`${subset.length}명 · 책상 ${subset.length-idle} · 휴식 ${idle}`;
  document.getElementById('summary').textContent=selectedStatus==='all'?`${selectedProject==='all'?'전체':selectedProject} ${subset.length}개 세션을 보고 있습니다. 캐릭터를 눌러 작업을 확인하세요.`:`${selectedProject==='all'?'전체':selectedProject}에서 ${statuses[selectedStatus].label} ${match.length}개를 강조했습니다.`;
  renderFilters();
}
function selectAgent(id){
  const agent=agents.find(a=>a.id===Number(id));if(!agent)return;
  document.querySelectorAll('.agent').forEach(el=>el.setAttribute('aria-pressed',String(Number(el.dataset.agent)===agent.id)));
  document.getElementById('selected-avatar').innerHTML=`<svg viewBox="0 0 16 25" aria-hidden="true">${avatar(agent)}</svg>`;
  document.getElementById('selected-meta').textContent=`${agent.project} / ${String(agent.id).padStart(2,'0')} / ${agent.provider}`;
  document.getElementById('selected-title').textContent=agent.title;
  document.getElementById('selected-description').textContent=agent.description+(agent.status==='idle'?' 책상은 비워 두었습니다.':'');
  const badge=document.getElementById('selected-status');badge.textContent=statuses[agent.status].icon+' '+statuses[agent.status].label;badge.style.color=statuses[agent.status].color;
}
document.getElementById('projects').addEventListener('click',event=>{
  const button=event.target.closest('[data-project-filter]');if(!button)return;
  selectedProject=button.dataset.projectFilter;selectedStatus='all';applyFilters();
  const current=document.querySelector('.agent[aria-pressed="true"]');if(!current||current.hidden)selectAgent(agents.find(matchingProject).id);
});
document.getElementById('filters').addEventListener('click',event=>{const button=event.target.closest('[data-status-filter]');if(button&&!button.disabled){selectedStatus=button.dataset.statusFilter;applyFilters();}});
document.querySelectorAll('.agent').forEach(el=>el.addEventListener('click',()=>selectAgent(el.dataset.agent)));
applyFilters();selectAgent(3);
