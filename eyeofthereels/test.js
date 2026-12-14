'use strict';
const assert = require('assert');
const {createSession, init, spin, createRouter} = require('./server');
const s = createSession('tester');
assert.equal(init(s).player.balance,100000);
assert.equal(init(s).game.default_coin_value, '1000');
assert.equal(Number(init(s).previous_round.coin_value) * Number(init(s).previous_round.num_coins), 10000);
const input={coin_value:'10',num_coins:'10',request_type:'2',round_code:'same-for-entire-feature'};
let d=spin(s,input);
const scatters=[...d.current_round.matrix.replace(/;/g,'')].flatMap((c,i)=>c==='s'?[i%5]:[]);
assert.deepEqual(scatters,[2,3,4]);assert.equal(s.fs.left,10);assert.equal(s.balance,99900);
d=spin(s,input);assert(d.current_round.win_amount>20*100);assert.equal(d.current_round.lock_and_respin.lars_count,1);assert.equal(d.current_round.bonus_games_won.length,0);
assert.deepEqual(d.current_round.lock_and_respin.lars_matrices['0'].locked_positions,d.current_round.lock_and_respin.lars_matrices['1'].locked_positions);
assert.equal(d.current_round.lock_and_respin.lars_matrices['0'].matrix,'lllll;lllll;lllll;lotll');
assert.equal(d.current_round.lock_and_respin.lars_matrices['1'].matrix,d.current_round.matrix);
assert.equal(d.current_round.matrix,'lllll;lllll;lllll;lmall');
let sum=d.current_round.win_amount;
for(let level=1;level<=5;level++){
 d=spin(s,input);const r=d.current_round;
 assert.equal(r.extra.current_fs_level,level-1);
 assert.equal(r.bonus_games_won[0].fs_level,level);
 assert.equal(r.win_amount,0);assert.equal(r.payline_wins.details,'');
 if(r.lock_and_respin.lars_active){const l=r.lock_and_respin;assert.equal(Object.keys(l.lars_matrices).length,l.lars_count+1);assert.equal(l.lars_matrices[l.lars_count].matrix,r.matrix);}
 sum+=r.win_amount;assert.equal(r.total_fs_win_amount,sum);
}
d=spin(s,input);assert.equal(d.current_round.extra.current_fs_multiplier,5);
assert.equal(d.current_round.win_amount,1570*5);assert.equal(d.current_round.lock_and_respin.lars_active,true);
assert.equal(d.current_round.lock_and_respin.lars_count,1);
assert.equal(d.current_round.matrix,'mmmmm;jmmml;manko;lnoak');
assert.equal(d.current_round.lock_and_respin.lars_matrices['0'].matrix,'mmmmm;ommmn;mqjkj;jqtol');
assert.equal(d.current_round.lock_and_respin.lars_matrices['1'].matrix,d.current_round.matrix);sum+=d.current_round.win_amount;
while(s.fs.left){d=spin(s,input);assert.equal(d.current_round.win_amount,0);sum+=d.current_round.win_amount;}
assert.equal(s.index,28);assert.deepEqual(d.next_round,[]);assert.equal(d.current_round.freespin_state,1);
assert.equal(d.player.balance,99900+sum);assert.equal(init(s).player.balance,d.player.balance);
// Exercise real HTTP parsing and session isolation without contacting an upstream.
const app=require('express')();app.use('/mock-api',createRouter('freespins'));
app.use('/hns-api',createRouter('hns'));
app.use('/lars-api',createRouter('lock-and-respin'));
app.use('/stuck-api',createRouter('stuck-issue'));
const server=app.listen(0,'127.0.0.1',async()=>{
 try {
  const http=require('http');
  const post=(path,body,token,form,base='/mock-api')=>new Promise((resolve,reject)=>{
   const data=form?new URLSearchParams(body).toString():JSON.stringify(body);
   const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:base+path,method:'POST',headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json','Content-Length':Buffer.byteLength(data),...(token?{Authorization:'Bearer '+token}:{})}},res=>{let text='';res.on('data',b=>text+=b);res.on('end',()=>resolve({status:res.statusCode,data:JSON.parse(text)}));});req.on('error',reject);req.end(data);
  });
  const login=await post('/api/auth/login',{username:'tester'});const token=login.data.data.access_token;
  const launch=await post('/game/launch/111030001',{gameName:'eyeofthereels'},token);assert.equal(launch.data.data.player.balance,100000);
  const initial=await post('/api/casino/legacy/slots/play',{request_type:1},token,true);assert.equal(initial.data.game.num_rows,'4');
  const first=await post('/api/casino/legacy/slots/play',input,token,true);assert.equal(first.data.next_round.spins_left,10);
  const other=await post('/api/auth/login',{username:'other'});const second=await post('/api/casino/legacy/slots/play',{request_type:1},other.data.data.access_token,true);assert.equal(second.data.player.balance,100000);
  let final;
  for(let i=0;i<27;i++) {final=await post('/api/casino/legacy/slots/play',input,token,true);assert.equal(final.status,200);}
  assert.deepEqual(final.data.next_round,[]);assert.equal(final.data.current_round.freespin_state,1);
  const restarted=await post('/api/casino/legacy/slots/play',{request_type:1},token,true);
  assert.equal(restarted.data.player.balance,100000);assert.deepEqual(restarted.data.next_round,[]);
  const retrigger=await post('/api/casino/legacy/slots/play',input,token,true);
  assert.equal(retrigger.data.current_round.spin_type,'normal');assert.equal(retrigger.data.next_round.spins_left,10);
  const midFeatureReset=await post('/api/casino/legacy/slots/play',{request_type:1},token,true);
  assert.equal(midFeatureReset.data.player.balance,100000);assert.deepEqual(midFeatureReset.data.current_round,[]);
  const repeatInit=await post('/api/casino/legacy/slots/play',{request_type:1},token,true);
  assert.equal(repeatInit.data.player.balance,100000);assert.deepEqual(repeatInit.data.next_round,[]);
  const reset=await post('/reset',{},token);assert.equal(reset.data.player.balance,100000);

  const replayBase = '/stuck-api';
  const replayLogin = await post('/api/auth/login', {}, undefined, false, replayBase);
  const replayToken = replayLogin.data.data.access_token;
  const replayPlay = body => post('/api/casino/legacy/slots/play', body, replayToken, true, replayBase);
  const replayInit = (await replayPlay({request_type: 1})).data;
  assert.equal(replayInit.game.default_coin_value, '20');
  assert.equal(replayInit.next_round.spins_left, 1);

  for (const [type, matrix, frames, win, balance] of [
    ['freespin', 'ooalk;tqkkt;klnmt;jkkto', 1, 160, 110480],
    ['normal', 'okktn;qkotq;qsask;ajamk', 0, 0, 110280],
    ['normal', 'qqqql;qqaqq;aaqat;atama', 6, 1480, 111560],
    ['respin', 'nnnoa;wnnnn;nlnnn;kqwnt', 5, 4200, 115760]
  ]) {
    const result = await replayPlay({request_type: 2, coin_value: 20});
    assert.equal(result.status, 200);
    const {current_round: round, next_round: next, player} = result.data;
    assert.equal(round.spin_type, type);
    assert.equal(round.matrix, matrix);
    assert.equal(round.lock_and_respin.lars_count, frames);
    assert.equal(round.win_amount, win);
    assert.equal(player.balance, balance);
    if (frames) {
      const matrices = Object.values(round.lock_and_respin.lars_matrices);
      assert.equal(matrices.length, frames + 1);
      assert.equal(matrices[frames].matrix, matrix);
      assert.deepEqual(matrices[frames].locked_positions, matrices[frames - 1].locked_positions);
    }
    if (type === 'freespin') {
      assert.equal(round.freespin_state, 1);
      assert.equal(round.total_fs_win_amount, 10480);
      assert.deepEqual(next, []);
    }
    if (frames === 6) assert.equal(next._defer_award_persist.subGameId, 22);
    if (type === 'respin') {
      assert.deepEqual(round.base_features_info.feature_details.replaced_positions, ['0', '2', '6']);
      assert.deepEqual(next, []);
    }
    assert.deepEqual((await replayPlay({request_type: 5})).data, result.data);
  }
  assert.equal((await replayPlay({request_type: 2})).data.player.balance, 115560);
  assert.deepEqual((await replayPlay({request_type: 1})).data.next_round, replayInit.next_round);

  const hnsPath = '/api/casino/legacy/slots/play';
  const hnsLogin = await post('/api/auth/login', {username:'hns'}, undefined, false, '/hns-api');
  const hnsToken = hnsLogin.data.data.access_token;
  const hnsPlay = async body => {
   const response = await post(hnsPath, body, hnsToken, true, '/hns-api');
   assert.equal(response.status, 200);
   return response.data;
  };
  const symbolPositions = matrix => [...matrix.replace(/;/g, '')]
   .flatMap((symbol, position) => symbol === 'c' ? [position] : []);
  const triggerPositions = [6, 8, 10, 12, 14, 15];
  const clientTriggerPositions = triggerPositions.map(position => position + 5);
  // Run twice with different bets to check replay, payout scaling and one settlement per feature.
  let wallet = 100000;
  for (const coin of [10, 75]) {
   const request = {...input, coin_value:String(coin)};
   const bet = coin * 10;
   let response = await hnsPlay(request);
   wallet -= bet;
   assert.equal(response.current_round.spin_type, 'normal');
   assert.deepEqual(symbolPositions(response.current_round.matrix), triggerPositions);
   assert.equal(response.player.balance, wallet);
   let previous = clientTriggerPositions;
   const newPositions = [[7], [5, 9], [24], [], [], []];
   const counts = [3, 3, 3, 2, 1, 0];
   assert.deepEqual(symbolPositions(response.next_round.hns_matrix), previous);
   assert.equal(response.next_round.hns_fs_count, 3);
   for (const [i, expected] of newPositions.entries()) {
    response = await hnsPlay(request);
    const round = response.current_round;
    const hns = round.bonus_games_won[0];
    const occupied = symbolPositions(hns.hns_matrix);
    assert.equal(round.spin_type, 'respin');
    assert.deepEqual(symbolPositions(hns.hns_matrix_old), previous);
    assert.deepEqual(occupied.filter(position => !previous.includes(position)), expected);
    assert(previous.every(position => occupied.includes(position)));
    assert.deepEqual([...hns.cor_info[0]].sort((a, b) => a - b), occupied);
    assert.equal(hns.hns_fs_count, counts[i]);
    if (i === 0) {
     assert.equal(hns.collect_position, 7);
     assert.equal(hns.collect_value, 6 * bet);
    } else {
     assert.equal(hns.collect_position, undefined);
    }
    if (i === 2) assert.equal(hns.cor_info[1][hns.cor_info[0].indexOf(24)], 1000 * bet);
    if (counts[i]) {
     assert.equal(response.next_round.hns_fs_count, counts[i]);
     assert.equal(response.player.balance, wallet);
     assert.equal(round.win_amount, 0);
    }
    previous = occupied;
   }
   wallet += 1017 * bet;
   assert.deepEqual(response.next_round, []);
   assert.equal(response.current_round.win_amount, 1017 * bet);
   assert.equal(response.current_round.total_fs_win_amount, 1017 * bet);
   assert.equal(response.player.balance, wallet);
   assert.deepEqual(await hnsPlay({request_type:5}), response);
  }
  console.log('PASS: HNS trigger, Collect, fixed coin landings, Grand, respin countdown, settlement and replay.');

  const larsLogin = await post('/api/auth/login', {username:'queen'}, undefined, false, '/lars-api');
  const larsToken = larsLogin.data.data.access_token;
  const larsPlay = async body => {
   const response = await post(hnsPath, body, larsToken, true, '/lars-api');
   assert.equal(response.status, 200);
   return response.data;
  };
  await larsPlay({request_type:1});
  const queenPositions = matrix => [...matrix.replace(/;/g, '')]
   .flatMap((symbol, position) => symbol === 'l' ? [position] : []);
  const expectedLocks = [[6, 10, 12], [6, 8, 10, 12, 14], [6, 8, 10, 12, 14]];
  for (const coin of [10, 75]) {
   await larsPlay({request_type:1});
   let larsWallet = 100000;
   const response = await larsPlay({...input, coin_value:String(coin)});
   const r = response.current_round;
   const lars = r.lock_and_respin;
   assert.equal(r.spin_type, 'normal');
   assert.deepEqual(r.bonus_games_won, []);
   assert.deepEqual(response.next_round, []);
   assert.equal(lars.lars_active, true);
   assert.equal(lars.lars_count, 2);
   assert.deepEqual(Object.keys(lars.lars_matrices), ['0', '1', '2']);
   for (const [index, positions] of expectedLocks.entries()) {
    const frame = lars.lars_matrices[index];
    assert.deepEqual(queenPositions(frame.matrix), positions);
    assert.deepEqual(frame.locked_positions, (index === 0 ? [10, 6, 12] : positions).map(String));
   }
   assert.equal(evaluate(lars.lars_matrices[0].matrix, coin).total, 10 * coin);
   const added = lars.lars_matrices[1].locked_positions.filter(position =>
    !lars.lars_matrices[0].locked_positions.includes(position));
   assert.deepEqual(added, ['8', '14']);
   assert.equal(lars.lars_matrices[1].matrix, lars.lars_matrices[2].matrix);
   assert.equal(r.matrix, lars.lars_matrices[2].matrix);
   assert.equal(r.win_amount, 50 * coin);
   assert.equal(r.payline_wins.details, evaluate(r.matrix, coin).details);
   larsWallet += 40 * coin;
   assert.equal(response.player.balance, larsWallet);
   assert.deepEqual(await larsPlay({request_type:5}), response);
   const normal = await larsPlay({...input, coin_value:String(coin)});
   assert.equal(normal.current_round.spin_type, 'normal');
   assert.equal(normal.current_round.lock_and_respin.lars_active, false);
   assert.deepEqual(normal.next_round, []);
   assert.equal(normal.current_round.win_amount, 0);
   assert.equal(normal.player.balance, larsWallet - 10 * coin);
  }
  console.log('PASS: independent Lock & Respin, three Queen frames, payline, settlement and replay.');
  console.log('PASS: full 27-free-spin scenario, upgrades, matrices, awards, totals, settlement, HTTP login/launch/init/spin/reset, session isolation.');
 }catch(e){console.error(e);process.exitCode=1;}finally{server.close();}
});
// Rule-derived payouts at every supported bet, including displayed EUR 100 (coin 1000).
const {evaluate,noWinMatrix,paytable}=require('./payouts');
assert.deepEqual(paytable.l,[50,30,10]);
assert(init(createSession()).game.coin_values.split(';').includes('1000'));
for(const coin of [10,20,50,75,100,200,500,1000]){
 const session=createSession('payout-check');const request={...input,coin_value:String(coin)};
 spin(session,request);
 for(let n=1;n<=7;n++){
  const result=spin(session,request);const r=result.current_round;
  const calculated=evaluate(r.matrix,coin,r.extra.current_fs_multiplier);
  assert.equal(r.payline_wins.details,calculated.details);assert.equal(r.win_amount,calculated.total);
  const lineSum=r.payline_wins.details.split(';').filter(Boolean).reduce((sum,line)=>sum+Number(line.split(':')[1]),0);
  assert.equal(r.win_amount,lineSum*r.extra.current_fs_multiplier);
  if(n===1){assert.equal(r.lock_and_respin.lars_count,1);assert.deepEqual(Object.keys(r.lock_and_respin.lars_matrices),['0','1']);assert.equal(r.lock_and_respin.lars_matrices['0'].matrix,'lllll;lllll;lllll;lotll');assert.equal(r.lock_and_respin.lars_matrices['1'].matrix,r.matrix);assert.equal(r.matrix,'lllll;lllll;lllll;lmall');assert.deepEqual(r.lock_and_respin.lars_matrices['0'].locked_positions,r.lock_and_respin.lars_matrices['1'].locked_positions);assert.deepEqual(r.lock_and_respin.lars_matrices['0'].locked_positions,['0','1','2','3','4','5','6','7','8','9','10','11','12','13','14','15','18','19']);assert(!r.matrix.includes('k'));assert(r.matrix.includes('llll'));assert.equal(r.win_amount,coin*50*22);
   const landing=[...r.lock_and_respin.lars_matrices['0'].matrix.replace(/;/g,'')];
   const final=[...r.matrix.replace(/;/g,'')];
   const locked=new Set(r.lock_and_respin.lars_matrices['0'].locked_positions.map(String));
   for(const win of calculated.wins)for(const pos of win.positions){assert(locked.has(String(pos)),'winning position '+pos+' missing from first-spin locks');assert.equal(landing[pos],final[pos]);}
   for(const frame of Object.values(r.lock_and_respin.lars_matrices))assert(!frame.matrix.includes('k'));
  }
  if(n>=2 && n<=6){assert.equal(r.win_amount,0);assert.equal(r.bonus_games_won[0].fs_level,n-1);}
  if(n===7){assert.equal(r.extra.current_fs_level,5);assert.equal(r.extra.current_fs_multiplier,5);assert.equal(r.win_amount,coin*157*5);assert.equal(r.bonus_games_won.length,0);assert.equal(r.lock_and_respin.lars_active,true);assert.equal(r.lock_and_respin.lars_count,1);assert.equal(r.matrix,'mmmmm;jmmml;manko;lnoak');assert.equal(r.lock_and_respin.lars_matrices['0'].matrix,'mmmmm;ommmn;mqjkj;jqtol');assert.equal(r.lock_and_respin.lars_matrices['1'].matrix,r.matrix);assert.deepEqual(r.lock_and_respin.lars_matrices['0'].locked_positions,['0','1','2','3','4','6','7','8','10']);assert.deepEqual(r.lock_and_respin.lars_matrices['0'].locked_positions,r.lock_and_respin.lars_matrices['1'].locked_positions);assert.equal(r.payline_wins.details.split(';').filter(Boolean).every(line=>line.split(':')[4].startsWith('m')),true);assert(r.win_amount/5>10*10*coin);assert(r.win_amount/5<=20*10*coin);}
 }
 const matrices=new Set();
 while(session.fs.left){const r=spin(session,request).current_round;matrices.add(r.matrix);assert.equal(evaluate(r.matrix,coin,5).total,0);assert.equal(r.win_amount,0);assert.equal(r.payline_wins.details,'');assert.equal(r.extra.current_fs_multiplier,5);}
 assert(matrices.size>1);
}
for(let i=0;i<1000;i++)assert.equal(evaluate(noWinMatrix(),1000,5).total,0);
console.log('PASS: all eight bets, rule paytable, line sums and multipliers, first-spin L big win, five zero-win upgrades, live M LARS at 5x under big-win, then random losing matrices.');

// Mystery multiplier: preserve F1 trigger, retain locks for one cached respin, settle 5x once.
const mystery = require('./sequences/mystery-multiplier');
for (const coin of [10, 75, 1000]) {
 const session = createSession('mystery');
 const request = {...input, coin_value: String(coin)};
 const trigger = mystery(session, request);
 assert.equal(trigger.current_round.matrix, 'onqjm;qnqja;qonka;aaooq');
 assert.deepEqual(trigger.current_round.subscript_positions, ['17']);
 assert.deepEqual(trigger.current_round.extra.cor_positions, [[], []]);
 assert.equal(trigger.current_round.triggered_feature, 'F1');
 assert.equal(trigger.next_round.type, 'basefeature');
 assert.equal(trigger.next_round._defer_award_persist.subGameId, 20);
 assert.equal(session.balance, 100000 - coin * 10);
 const result = mystery(session, {...request, coin_value: '20'});
 const r = result.current_round;
 assert.equal(r.spin_type, 'respin');
 assert.equal(r.base_features_info.feature_details.myst_multiplier, 5);
 assert.equal(r.lock_and_respin.lars_count, 1);
 const frames = r.lock_and_respin.lars_matrices;
 assert.deepEqual(frames[0].locked_positions, frames[1].locked_positions);
 const landing = frames[0].matrix.replace(/;/g, '');
 const final = frames[1].matrix.replace(/;/g, '');
 for (const pos of frames[0].locked_positions) assert.equal(landing[pos], final[pos]);
 const payout = evaluate(r.matrix, coin, 5);
 assert.equal(payout.wins.length, 1);
 assert.deepEqual(payout.wins[0].positions, [10, 6, 12, 8]);
 assert.deepEqual(frames[0].locked_positions, ['6', '8', '10', '12']);
 for (const frame of Object.values(frames)) {
  const cells = frame.matrix.replace(/;/g, '');
  assert.equal([...cells].filter(symbol => symbol === 'n').length, 4);
  for (const pos of frame.locked_positions) assert.equal(cells[pos], 'n');
 }
 assert.equal(r.payline_wins.details, payout.details);
 assert.equal(r.win_amount, 50 * coin);
 assert(r.win_amount < 20 * coin * 10);
 assert.equal(r.total_fs_win_amount, payout.total);
 assert.deepEqual(result.next_round, []);
 assert.equal(session.balance, 100000 - coin * 10 + payout.total);
 const next = mystery(session, request);
 assert.equal(next.current_round.win_amount, 0);
 assert.equal(session.balance, 100000 - coin * 20 + payout.total);
}
console.log('PASS: mystery multiplier trigger, single LARS respin, 5x payout and settlement.');

// Feature metadata must reconstruct the landing, and locks must exactly match winning cells.
const createSymbolFeature = require('./sequences/symbol-features');
for (const [name, feature, subGameId, matrix] of [
 ['symbol-upgrade', 'F3', 22, 'qqktq;ljknq;omsom;taqaa'],
 ['random-wilds', 'F4', 23, 'jqnkj;jmoot;aqmnl;njjjt']
]) {
 for (const coin of [10, 75, 1000]) {
  const play = createSymbolFeature(name);
  const session = createSession('symbols');
  const request = {...input, coin_value: String(coin)};
  const trigger = play(session, request);
  assert.equal(trigger.current_round.matrix, matrix);
  assert.equal(trigger.current_round.triggered_feature, feature);
  assert.deepEqual(trigger.current_round.subscript_positions, ['14']);
  assert.equal(trigger.next_round._defer_award_persist.subGameId, subGameId);
  assert.equal(session.balance, 100000 - 10 * coin);
  const response = play(session, {...request, coin_value: '20'});
  const r = response.current_round;
  const details = r.base_features_info.feature_details;
  assert.equal(r.base_features_info.triggered_feature, feature);
  assert.equal(r.spin_type, 'respin');
  const frames = r.lock_and_respin.lars_matrices;
  assert.equal(r.lock_and_respin.lars_count, 1);
  assert.equal(r.lock_and_respin.lars_active, true);
  assert.equal(frames[1].matrix, r.matrix);
  const cells = details.original_matrix.replace(/;/g, '').split('');
  const positions = details.replaced_positions || details.rdm_wild_positions;
  if (name === 'symbol-upgrade') {
   assert.deepEqual(cells.flatMap((symbol, pos) => symbol === details.upgraded_symbols.low ? [String(pos)] : []), positions);
  } else {
   assert.equal(details.wild_count, positions.length);
   assert.equal(details.wild_count, 9);
   assert.equal(new Set(positions).size, 9);
   assert.deepEqual(r.extra.cor_positions, []);
   assert(!/[cs]/.test(details.original_matrix));
   assert.deepEqual(r.bonus_games_won, []);
  }
  for (const pos of positions) cells[pos] = name === 'symbol-upgrade' ? details.upgraded_symbols.high : 'w';
  assert.equal(cells.join(''), frames[0].matrix.replace(/;/g, ''));
  for (const frame of Object.values(frames)) {
   const payout = evaluate(frame.matrix, coin);
   const awarded = name === 'random-wilds' ? payout.wins.filter(win => win.line === 13) : payout.wins;
   const locks = [...new Set(awarded.flatMap(win => win.positions))].sort((a,b) => a-b).map(String);
   assert.deepEqual(frame.locked_positions, locks);
   assert.deepEqual(locks, name === 'symbol-upgrade' ? ['6', '8', '10', '12', '14'] : ['6', '8', '10', '12', '14']);
   if (name === 'symbol-upgrade') {
    assert.equal(payout.wins.length, 1);
    assert.deepEqual(payout.wins[0].positions, [10, 6, 12, 8, 14]);
    for (const pos of locks) assert.equal(frame.matrix.replace(/;/g, '')[pos], 'm');
   }
  }
  if (name === 'random-wilds') {
   for (const frame of Object.values(frames)) {
    const flat = frame.matrix.replace(/;/g, '');
    assert.equal([...flat].filter(symbol => symbol === 'w').length, frame === frames[0] ? 9 : 5);
    if (frame === frames[1]) {
     assert.deepEqual([...flat].flatMap((symbol, position) => symbol === 'w' ? [String(position)] : []), frame.locked_positions);
    }
    assert.equal([...flat].filter(symbol => symbol === 's').length, 0);
    assert.equal([...flat].filter(symbol => symbol === 'c').length, 0);
    const win = evaluate(frame.matrix, coin);
    const wildLine = win.wins.find(line => line.symbols === 'wwwww');
    assert.deepEqual(wildLine.positions, [10, 6, 12, 8, 14]);
   }
  }
  assert.deepEqual(frames[0].locked_positions, frames[1].locked_positions);
  for (const pos of frames[0].locked_positions) assert.equal(cells[pos], r.matrix.replace(/;/g, '')[pos]);
  assert(positions.some(pos => frames[0].locked_positions.includes(pos)));
  if (name !== 'symbol-upgrade') assert(positions.some(pos => !frames[0].locked_positions.includes(pos)));
  assert.equal(r.win_amount, (name === 'symbol-upgrade' ? 30 : 50) * coin);
  assert(r.win_amount > 10 * coin);
  assert.equal(r.payline_wins.details, name === 'random-wilds'
   ? `13:${50 * coin}:11111:5:wwwww:10,6,12,8,14` : evaluate(r.matrix, coin).details);
  assert.equal(r.total_fs_win_amount, r.win_amount);
  assert.deepEqual(response.next_round, []);
  assert.equal(session.balance, 100000 - 10 * coin + (name === 'symbol-upgrade' ? 30 : 50) * coin);
  assert.equal(play(session, request).current_round.win_amount, 0);
  assert.equal(session.balance, 100000 - 20 * coin + (name === 'symbol-upgrade' ? 30 : 50) * coin);
 }
}
console.log('PASS: F3/F4 triggers, feature transformations, contributing locks, one LARS respin and scaled settlement.');

// Expanding Wilds: full tall reels, but alternating active LARS cells on the second tall reel.
for (const coin of [10, 75, 1000]) {
 const play = createSymbolFeature('expanding-wilds');
 const session = createSession('expanding');
 const request = {...input, coin_value: String(coin)};
 const trigger = play(session, request);
 assert.equal(trigger.current_round.matrix, 'kamak;knqoo;jnnnn;jomnn');
 assert.deepEqual(trigger.current_round.subscript_positions, ['11']);
 assert.equal(trigger.current_round.triggered_feature, 'F2');
 assert.equal(trigger.next_round._defer_award_persist.subGameId, 21);
 assert.deepEqual(trigger.next_round.details, trigger.current_round.bonus_games_won[0].details);
 assert.equal(session.balance, 100000 - coin * 10);
 const result = play(session, {...request, coin_value: '20'});
 const r = result.current_round;
 const info = r.base_features_info;
 assert.equal(info.triggered_feature, 'F2');
 assert.equal(r.spin_type, 'respin');
 assert.deepEqual(info.feature_details.exp_wild_positions, ['1,6,11,16', '3,8,13,18']);
 const original = info.feature_details.original_matrix.replace(/;/g, '').split('');
 const expanded = info.feature_details.exp_wild_positions.flatMap(reel => reel.split(','));
 for (const pos of expanded) original[pos] = 'w';
 const lars = r.lock_and_respin;
 assert.equal(lars.lars_active, true);
 assert.equal(lars.lars_count, 1);
 assert.deepEqual(Object.keys(lars.lars_matrices), ['0', '1']);
 const frames = lars.lars_matrices;
 assert.equal(original.join(''), frames[0].matrix.replace(/;/g, ''));
 assert.equal(frames[1].matrix, r.matrix);
 const expected = ['0','1','2','3','4','6','7','10','11','12','13','14','16'];
 for (const frame of Object.values(frames)) {
  const payout = evaluate(frame.matrix, coin);
  const locks = [...new Set(payout.wins.flatMap(win => win.positions))].sort((a,b) => a-b).map(String);
  assert.deepEqual(frame.locked_positions, locks.filter(pos => !['8', '18'].includes(pos)));
  assert.deepEqual(frame.locked_positions, expected);
  assert.deepEqual(frame.locked_positions.filter(pos => Number(pos) % 5 === 3), ['3', '13']);
  assert.deepEqual(frame.locked_positions.filter(pos => Number(pos) % 5 === 1), ['1', '6', '11', '16']);
  assert.equal(payout.total, 195 * coin);
  assert(payout.wins.every(win => /^[ow]{5}$/.test(win.symbols)));
  for (const pos of expanded) {
   assert.equal(frame.matrix.replace(/;/g, '')[pos], frame === frames[1] && ['8', '18'].includes(pos) ? 'o' : 'w');
   assert.equal(frame.locked_positions.includes(pos), !['8', '18'].includes(pos));
  }
 }
 for (const pos of expected) assert.equal(original[pos], r.matrix.replace(/;/g, '')[pos]);
 assert.equal(r.win_amount / (coin * 10), 19.5);
 assert.equal(r.payline_wins.details, evaluate(r.matrix, coin).details);
 assert.equal(r.payline_win_amount, r.win_amount);
 assert.equal(r.total_fs_win_amount, r.win_amount);
 assert.deepEqual(result.next_round, []);
 assert.equal(session.balance, 100000 - coin * 10 + coin * 195);
 const normal = play(session, request);
 assert.equal(normal.current_round.win_amount, 0);
 assert.equal(session.balance, 100000 - coin * 20 + coin * 195);
}
console.log('PASS: F2 trigger, expanding reels 2/4, O-symbol 19.5x wins, alternating second-tall-wild locks, one respin and settlement.');
