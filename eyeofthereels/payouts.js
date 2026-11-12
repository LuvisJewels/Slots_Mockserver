'use strict';
// Snapshot of Eye of the Reels rules, kept local so this project runs independently.
const {paytable, lines} = require('./rules.json');
const symbols = Object.keys(paytable);
if(lines.length !== 30) throw new Error('Expected 30 Eye of the Reels paylines');
function evaluate(matrix, coin, multiplier=1) {
  const cells=matrix.replace(/;/g,'').split('');
  if(cells.length !== 20) throw new Error('Expected 4x5 matrix');
  const wins=[];
  for(const line of lines){
    const sequence=line.positions.map(pos=>cells[pos]);
    let best=null;
    for(const symbol of symbols){
      let count=0;
      while(count<5 && (sequence[count]===symbol || (symbol!=='w' && sequence[count]==='w')))count++;
      const factor = symbol==='w' ? (count===5?paytable.w[0]:0) : (count>=3?paytable[symbol][5-count]:0);
      const amount=(factor||0)*coin;
      if(amount && (!best || amount>best.amount))best={amount,count};
    }
    if(best)wins.push({line:line.id,amount:best.amount,count:best.count,symbols:sequence.join(''),positions:line.positions.slice(0,best.count)});
  }
  return {details:wins.map(w=>`${w.line}:${w.amount}:${'1'.repeat(w.count).padEnd(5,'0')}:${w.count}:${w.symbols}:${w.positions.join(',')}`).join(';'),total:wins.reduce((sum,w)=>sum+w.amount,0)*multiplier,wins};
}
function noWinMatrix(previousMatrix){
  const previous = [...(previousMatrix || '').replaceAll(';', '')];
  const regular='lmnoakqjt';
  for(let attempt=0;attempt<10000;attempt++){
    const cells=Array.from({length:20},(_,position)=>{
      const choices=[...regular].filter(symbol=>symbol!==previous[position]);
      return choices[require('crypto').randomInt(choices.length)];
    });
    const matrix=Array.from({length:4},(_,i)=>cells.slice(i*5,i*5+5).join('')).join(';');
    if(evaluate(matrix,1).total===0)return matrix;
  }
  throw new Error('Could not generate a losing matrix');
}
function respinMatrix(landing, lockedPositions, allowedLines, keepUnlockedWilds = true) {
  const cells = [...landing.replaceAll(';', '')];
  const locked = new Set(lockedPositions.map(Number));
  const signature = matrix => JSON.stringify(evaluate(matrix, 1).wins
    .filter(win => !allowedLines || allowedLines.includes(win.line))
    .map(win => [win.line, win.amount, win.count, win.positions]));
  const expected = signature(landing);
  const regular = 'akqjto';
  for (let attempt = 0; attempt < 100000; attempt++) {
    const next = cells.map((symbol, position) => {
      if (locked.has(position) || (keepUnlockedWilds && symbol === 'w')) return symbol;
      const choices = [...regular].filter(value => value !== symbol);
      return choices[require('crypto').randomInt(choices.length)];
    });
    const matrix = Array.from({length: 4}, (_, row) => next.slice(row * 5, row * 5 + 5).join('')).join(';');
    if (signature(matrix) === expected) return matrix;
  }
  throw new Error('Could not generate a distinct LARS matrix with the intended payout');
}
module.exports={evaluate,noWinMatrix,respinMatrix,lines,paytable};
