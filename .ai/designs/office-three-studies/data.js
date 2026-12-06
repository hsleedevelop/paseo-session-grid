'use strict';
// Shared synthetic fixture and original pixel characters for the three studies.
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
function avatar(agent){
  const n=agent.id-1,ink='#4b4e60',hair=['#514656','#755746','#363e53','#9a7555','#5b555b'][n%5],skin=['#edc69e','#cda480','#e2b58e','#f1d0b1'][n%4],shirt=['#7b9b9d','#b1847c','#8691af','#ac9a78','#9685a8','#6d9391'][n%6];
  let art=rect(3,23,11,2,'#aca79b')+rect(4,1,8,1,ink)+rect(3,2,10,3,ink)+rect(2,4,12,6,ink)+rect(3,4,10,7,skin)+rect(4,11,8,2,skin)+rect(3,2,10,3,hair)+rect(4,1,8,2,hair)+rect(3,5,2,3,hair)+rect(11,4,2,4,hair)+rect(5,4,4,1,hair)+rect(4,3,3,1,'#ffffff15');
  if(n%3===0)art+=rect(2,7,2,7,hair)+rect(12,7,2,7,hair);
  art+=rect(5,7,1,2,ink)+rect(10,7,1,2,ink)+rect(7,10,2,1,'#b08069');
  if(n%4===1)art+=rect(4,6,4,1,ink)+rect(9,6,4,1,ink)+rect(4,7,1,2,ink)+rect(7,7,3,1,ink)+rect(12,7,1,2,ink)+rect(5,9,3,1,ink)+rect(9,9,3,1,ink);
  art+=rect(3,13,10,7,ink)+rect(4,13,8,6,shirt)+rect(2,14,2,4,shirt)+rect(12,14,2,4,shirt)+rect(2,18,2,2,skin)+rect(12,18,2,2,skin)+rect(6,13,4,1,'#e6d5bd')+rect(4,20,3,3,'#5a657c')+rect(9,20,3,3,'#5a657c')+rect(3,23,4,2,ink)+rect(9,23,4,2,ink);
  return art;
}
