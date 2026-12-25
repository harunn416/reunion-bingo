import { createHmac, randomBytes, randomInt } from 'node:crypto';

export const LINES = [
  ...Array.from({length:5},(_,r)=>Array.from({length:5},(_,c)=>r*5+c)),
  ...Array.from({length:5},(_,c)=>Array.from({length:5},(_,r)=>r*5+c)),
  [0,6,12,18,24], [4,8,12,16,20]
];
export function validName(value) {
  if (typeof value !== 'string') throw new Error('氏名はひらがなで入力してください。');
  const name = value.normalize('NFC');
  if (!name.length || name.length > 40 || /[^ぁ-ゖゝゞ]/u.test(name)) throw new Error('氏名はひらがなのみ、スペースなしで入力してください。');
  return name;
}
export function freshGame() {
  return { version:1, id:randomBytes(12).toString('hex'), seed:randomBytes(32).toString('hex'), drawn:[] };
}
export function publicState(game) { return {id:game.id, drawn:game.drawn.slice()}; }
export function cardFor(game, input) {
  const name = validName(input);
  // HMAC blocks plus rejection sampling keep the shuffle deterministic and unbiased.
  let block = Buffer.alloc(0), offset = 0, counter = 0;
  function below(n) {
    while (true) {
      if (offset + 4 > block.length) {
        block = createHmac('sha256', Buffer.from(game.seed,'hex')).update('bingo-v1\0'+name+'\0'+counter++).digest();
        offset = 0;
      }
      const x = block.readUInt32BE(offset); offset += 4;
      if (x < 0x100000000 - (0x100000000 % n)) return x % n;
    }
  }
  const cols = Array.from({length:5},(_,c)=>{
    const pool = Array.from({length:15},(_,i)=>c*15+i+1);
    for(let i=14;i>0;i--){const j=below(i+1); [pool[i],pool[j]]=[pool[j],pool[i]];}
    return pool.slice(0,5);
  });
  return Array.from({length:25},(_,i)=>i===12?0:cols[i%5][Math.floor(i/5)]);
}
export function lineStatus(card, drawn) {
  const d = new Set(drawn);
  return LINES.map(line=>line.filter(i=>card[i]===0||d.has(card[i])).length);
}
export function drawNumber(game, requested) {
  const remaining=Array.from({length:75},(_,i)=>i+1).filter(n=>!game.drawn.includes(n));
  if (!remaining.length) throw new Error('全75個の番号が抽選済みです。');
  const n = requested===undefined ? remaining[randomInt(remaining.length)] : requested;
  if(!Number.isInteger(n)||n<1||n>75) throw new Error('1〜75の整数を入力してください。');
  if(!remaining.includes(n)) throw new Error('その番号は抽選済みです。');
  return {...game, drawn:[...game.drawn,n]};
}
