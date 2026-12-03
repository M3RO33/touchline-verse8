export const DEFAULT_OUTFIT = 'sky';

export const REFEREE_OUTFITS = Object.freeze([
  {id:'sky', name:'스카이 주심복', level:1, price:0, color:'#2477bc', trim:'#17344f', detail:'처음 배정받는 파란색 주심 유니폼.'},
  {id:'kit-amber', name:'앰버 주심복', level:1, price:60_000, color:'#eab92d', trim:'#283039', pattern:'solid', detail:'금빛 단색 셔츠와 검은 칼라.'},
  {id:'kit-coral', name:'코랄 어깨 패널', level:1, price:120_000, color:'#dc5967', trim:'#4c2337', pattern:'shoulder', detail:'코랄 셔츠에 짙은 어깨 패널을 넣은 주심복.'},
  {id:'kit-violet', name:'바이올렛 핀스트라이프', level:1, price:200_000, color:'#7350a8', trim:'#b5a2e0', pattern:'pinstripe', detail:'보라색 바탕에 가는 세로줄이 들어간 주심복.'},
  {id:'kit-charcoal', name:'차콜 셰브론', level:1, price:320_000, color:'#252e3b', trim:'#4c6671', pattern:'chevron', detail:'차콜 셔츠의 가슴과 등 위쪽에 청회색 V자 패턴.'},
  {id:'medical-scrubs', name:'초록 수술복', level:1, price:850_000, color:'#188f72', trim:'#c4e8ea', detail:'초록색 수술복에 모자와 마스크를 갖춘 병원 근무복.'},
  {id:'orange-prison', name:'오렌지 죄수복', level:1, price:1_200_000, color:'#d87939', trim:'#564844', detail:'주황색 상하의와 번호표를 단 죄수복.'},
  {id:'bear-mascot', name:'테디곰 인형탈', level:1, price:2_600_000, color:'#985b39', trim:'#f4dabc', previewYaw:.25, previewRoom:.35, detail:'큰 얼굴과 두툼한 발을 가진 갈색 곰 전신 탈.'},
  {id:'bunny-mascot', name:'파란 토끼', level:1, price:1_800_000, color:'#568fd0', trim:'#f7dfb3', previewYaw:.22, detail:'파란 전신에 길게 솟은 귀가 달린 토끼 인형탈.'},
  {id:'burger-dog', name:'햄버거 강아지', level:1, price:3_200_000, color:'#d8893e', trim:'#66a347', previewYaw:.21, previewRoom:.57, detail:'햄버거 모양 몸통에 주황색 귀와 분홍 발바닥이 달린 강아지 인형탈.'},
  {id:'banana', name:'춤추는 바나나', level:1, price:650_000, color:'#f8c840', trim:'#fff1ad', previewYaw:.34, detail:'휘어진 꼭지와 벗겨진 껍질까지 갖춘 바나나 전신 탈.'},
].map(outfit => Object.freeze(outfit)));

const byId = new Map(REFEREE_OUTFITS.map(outfit => [outfit.id, outfit]));
export const refereeOutfit = id => byId.get(id);
export const isSavedRefereeOutfit = id => byId.has(id) || id === 'liberty';

const retiredPrices = new Map([
  ['classic',12000],['mint',22000],['check',48000],['boxcat',58000],
  ['breather',68000],['formal',110000],['rubberduck',134000],['kimchi',165000],
  ['snow',275000],['orbit',530000],['dino',760000],
]);
export const retiredOutfitRefund = id => retiredPrices.get(id) ?? 0;
