import {makeMatch,evaluateDecision} from './mechanics.mjs';
export const FIRST_WHISTLE_KEY='touchline.first-whistle.v1';
export const ARRIVAL=[
 {speaker:'선배 심판',text:'오늘 친선경기 주심이 못 온대. 네가 맡아볼래?',button:'제가 맡아볼게요'},
 {speaker:'선배 심판',text:'휘슬이 울리면 VAR이 열려. 세 장면을 같이 보면서 시점을 바꾸고, 한 프레임씩 돌려 보고, 오프사이드 기준선도 그어 보자.',button:'피치로 나가기'}
];
export const LESSONS=[
 {type:'careless',title:'엇갈리는 주장',voices:'공격수 “발목부터 걸었어요!” · 수비수 “공 보고 들어갔어요!”',prompt:'말이 다르네. 접촉 순간을 네 눈으로 확인해 봐.',question:'공과 발목, 어느 쪽에 먼저 닿았지?',skill:'접촉 순서',success:'발목에 먼저 닿았지. 네가 확인한 근거로 경기를 다시 시작하면 돼.'},
 {type:'clean',title:'넘어졌다고 모두 반칙일까',voices:'공격수 “넘어졌잖아요!” · 수비수 “이번엔 공을 먼저 건드렸어요.”',prompt:'이번엔 네가 찾아봐. 넘어졌다는 사실만으로 결정하진 말고.',question:'공을 처리한 순서와, 그 뒤 접촉도 함께 보자.',skill:'정상적인 경합',success:'좋아. 공을 먼저 처리했고 뒤의 접촉도 위험하지 않았어. 플레이를 이어가자.'},
 {type:'offside',title:'마지막 침투',voices:'수비수 “오프사이드!” · 공격수 “패스할 때는 아니었어요!”',prompt:'이번엔 공이 발을 떠난 순간이 중요해. 패스 시점으로 돌아가 봐.',question:'공과 두 번째로 뒤에 있는 상대, 공격수의 위치를 비교해 봐.',skill:'패스 시점과 위치',success:'패스 순간 위치를 확인했고, 그 선수가 공을 받아 관여했어. 상대 팀 간접 프리킥이야.'}
];
export function readFirstWhistle(storage){try{const v=JSON.parse((storage??globalThis.localStorage)?.getItem(FIRST_WHISTLE_KEY)||'null');return {seen:!!v?.seen,completed:!!v?.completed};}catch{return {seen:false,completed:false};}}
export function saveFirstWhistle(progress,storage){try{const target=storage??globalThis.localStorage;if(!target?.setItem)return false;target.setItem(FIRST_WHISTLE_KEY,JSON.stringify({seen:!!progress.seen,completed:!!progress.completed}));return true;}catch{return false;}}
export function createFirstWhistle(){return {index:0,phase:'arrival',arrival:0,contact:false,angle:false,defenderLine:false,attackerLine:false,attempts:0,results:[],retry:''};}
export function lessonMatch(){
 const match=makeMatch(1),source=match.incidents;
 match.incidents=LESSONS.map((lesson,i)=>({...source.find(e=>e.type===lesson.type),id:i+1,minute:[5,15,25][i]}));
 return {...match,stageId:'lot',basePay:0,pay:0,reviewSeconds:null,careerId:'practice-first-whistle'};
}
export function observeLesson(story,action){
 if(story.phase!=='review')return false;
 if(action==='contact')story.contact=true;
 if(action==='angle'&&story.contact)story.angle=true;
 if(action==='defenderLine'&&story.contact)story.defenderLine=true;
 if(action==='attackerLine'&&story.contact)story.attackerLine=true;
 return lessonReady(story);
}
export function lessonReady(story){return story.phase==='review'&&story.contact&&(story.index===2?story.defenderLine&&story.attackerLine:story.angle);}
export function lessonSteps(story){
 const offside=story.index===2;
 return [
  {label:offside?'패스 순간':'접촉 순간',done:story.contact},
  ...(offside?[{label:'수비선',done:story.defenderLine},{label:'공격선',done:story.attackerLine}]:[{label:'다른 시점',done:story.angle}]),
  {label:'판정',done:story.phase==='result'}
 ];
}
export function lessonInstruction(story,{drawing=false,atMoment=true,restartSelected=false}={}){
 const lesson=LESSONS[story.index];
 if(story.phase==='arrival')return {...ARRIVAL[story.arrival],action:'arrival'};
 if(story.phase==='live')return {speaker:'선배 심판',text:'휘슬이 울리면 VAR이 열려. 경기 진행 패널의 「다음 판정 장면」을 누르면 사건 직전부터 볼 수 있어.',button:'다음 판정 장면',action:'skip'};
 if(story.phase==='result')return {speaker:'선배 심판',text:lesson.success+' 「경기 재개」를 눌러 판정이 어떻게 적용되는지 봐.',button:'',action:null};
 if(story.phase==='resume')return {speaker:'선배 심판',text:'네 판정대로 경기가 이어지는 걸 봐. 이제 다음 장면으로 가자.',button:'',action:null};
 const offside=story.index===2;
 const momentLabel=offside?'패스 순간':'접촉 순간';
 if(!story.contact||(offside&&!atMoment&&!lessonReady(story)))return {
  speaker:'선배 심판',
  text:offside?'VAR의 「패스 순간」을 누르면 공이 패스한 발을 떠나는 프레임에 멈춰. 그때 선수들의 위치를 비교해야 해.':'VAR의 「접촉 순간」을 눌러 두 선수가 부딪히는 프레임에 멈춰 봐. 공과 발목 중 무엇을 먼저 건드렸는지 볼 거야.',
  button:momentLabel+' 보기',action:'contact'
 };
 if(!offside&&!story.angle)return {speaker:'선배 심판',text:'「골라인」 시점에서 태클을 다른 방향으로 봐. VAR 막대를 왼쪽으로 끌거나 「접촉 순간」 옆 이전·다음 프레임 버튼으로 공이 움직인 순간을 찾아봐.',button:'골라인 시점 보기',action:'angle'};
 if(offside&&!drawing&&(!story.defenderLine||!story.attackerLine))return {speaker:'선배 심판',text:'VAR의 「기준선」을 누르면 위에서 내려다보는 시점으로 바뀌어. 파란 수비선과 주황 공격선을 한 번씩 놓아 봐.',button:'기준선 도구 열기',action:'lines'};
 if(offside&&(!story.defenderLine||!story.attackerLine))return {
  speaker:'선배 심판',
  text:!story.defenderLine?'노스 FC가 오른쪽 골대로 공격 중이야. 오른쪽 골라인에서 두 번째로 가까운 상대에 파란 선을 놓아 봐. 경기장을 클릭하거나 터치하고, 「위치 미세 조정」으로 맞춰. 팔과 손은 제외야.':'이제 주황 선을 공격수의 득점 가능한 신체 부위에 놓아 봐. 공격수가 파란 선과 공보다 모두 상대 골라인에 가까웠는지 확인해.',
  action:'lines'
 };
 return {
  speaker:'선배 심판',
  text:story.retry||(restartSelected?'「공을 받아 재개할 팀」을 확인한 뒤 「판정 확정」을 눌러.':lesson.question+' 판정 패널에서 「경기 재개」 방식과 공을 받을 팀을 골라.'),
  button:restartSelected?'':'판정 선택으로 이동',action:'judge'
 };
}
export function attemptLesson(story,event,decision){
 if(!lessonReady(story))return {accepted:false,correct:false};
 const result=evaluateDecision(event,decision);story.attempts++;
 if(!result.correct){story.retry='다시 한번 보자. '+event.explanation;return {accepted:true,correct:false};}
 story.results.push({index:story.index,attempts:story.attempts,skill:LESSONS[story.index].skill});story.phase='result';story.retry='';return {accepted:true,correct:true};
}
export function nextLesson(story){
 if(story.phase!=='resume')return false;
 if(story.index===LESSONS.length-1){story.phase='complete';return false;}
 story.index++;story.phase='live';story.contact=false;story.angle=false;story.defenderLine=false;story.attackerLine=false;story.attempts=0;story.retry='';return true;
}
