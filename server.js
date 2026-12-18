const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

// ====== CONSTANTS ======
const TOTAL_ROUNDS = 11; // 10 normal + 1 Final Kupa round
const TURN_SECONDS = 30;
const SUITS = [
  { id: 'clubs', name: 'Sinek', sym: '♣', color: 'black', mult: 2 },
  { id: 'diamonds', name: 'Karo', sym: '♦', color: 'red', mult: 3 },
  { id: 'spades', name: 'Maça', sym: '♠', color: 'black', mult: 4 },
  { id: 'hearts', name: 'Kupa', sym: '♥', color: 'red', mult: 5 }
];
const SUIT_MAP = Object.fromEntries(SUITS.map(s => [s.id, s]));
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const RANK_NUM = { A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 11, Q: 12, K: 13 };
const RANK_VAL = { A: 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, J: 10, Q: 10, K: 10 };
const NICKNAMES = [
  { id: 'cayci', label: 'Çaycı', icon: '☕', desc: 'En düşük kartını rastgele bir rakibe ikram eder!' },
  { id: 'acemi', label: 'Acemi', icon: '🐣', desc: 'Kaybederse ekstra +20 ceza puanı yer!' },
  { id: 'sanssiz', label: 'Şanssız', icon: '⏳', desc: 'Bu el ekstra gergin bir baskı ile oynar!' },
  { id: 'borclu', label: 'Borçlu', icon: '💸', desc: 'Kazanırsa ödülün %20\'si önceki Ağaya vergi gider!' }
];
const BOT_PROFILES = [
  { name: 'Derya', avatar: '👩' },
  { name: 'Cemal Abi', avatar: '🧔' },
  { name: 'Kaan', avatar: '😎' }
];

const rooms = new Map();

function genRoomCode() {
  let code;
  do {
    code = String(Math.floor(1000 + Math.random() * 9000));
  } while (rooms.has(code));
  return code;
}

// ====== CARD / MELD ENGINE (SERVER AUTHORITATIVE) ======
function isRealOkey(room, card) {
  return !card.isJoker && card.suit === room.okeySuit && card.num === room.okeyNum;
}
function isGostergeCard(room, card) {
  return !card.isJoker && room.gosterge && card.suit === room.gosterge.suit && card.num === room.gosterge.num;
}
function effCard(room, card) {
  if (card.isJoker) {
    return { suit: room.okeySuit, num: room.okeyNum, rank: room.okeyRank, val: RANK_VAL[room.okeyRank] };
  }
  return { suit: card.suit, num: card.num, rank: card.rank, val: card.val };
}

function buildDeck(room) {
  const deck = [];
  for (let d = 0; d < 2; d++) {
    for (const s of SUITS) {
      for (const r of RANKS) {
        deck.push({
          id: room.nextCardId++, suit: s.id, sym: s.sym, color: s.color,
          rank: r, num: RANK_NUM[r], val: RANK_VAL[r], isJoker: false
        });
      }
    }
    deck.push({ id: room.nextCardId++, suit: 'joker', sym: '★', color: 'joker', rank: 'JK', num: 0, val: 25, isJoker: true });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function analyzePairs(room, hand) {
  const wilds = hand.filter(c => isRealOkey(room, c));
  const normals = hand.filter(c => !isRealOkey(room, c));
  const buckets = {};
  normals.forEach(c => {
    const e = effCard(room, c);
    const key = `${e.suit}_${e.rank}`;
    if (!buckets[key]) buckets[key] = [];
    buckets[key].push(c);
  });
  let pairs = 0;
  const singles = [];
  Object.values(buckets).forEach(arr => {
    while (arr.length >= 2) { arr.pop(); arr.pop(); pairs += 1; }
    if (arr.length === 1) singles.push(arr[0]);
  });
  let freeWilds = wilds.length;
  singles.sort((a, b) => effCard(room, b).val - effCard(room, a).val);
  const unpaired = [];
  for (const s of singles) {
    if (freeWilds > 0) { freeWilds -= 1; pairs += 1; } else unpaired.push(s);
  }
  if (freeWilds >= 2) pairs += Math.floor(freeWilds / 2);
  const rawUnpairedSum = unpaired.reduce((t, c) => t + effCard(room, c).val, 0);
  const validCift = pairs >= 5;
  const ciftAdjustedPts = validCift && unpaired.length > 0 ? rawUnpairedSum + (unpaired.length * 2) : rawUnpairedSum;
  return { pairs, validCift, unpaired, rawUnpairedSum, ciftAdjustedPts };
}

function findBestGrouping(room, hand) {
  const normals = hand.filter(c => !isRealOkey(room, c));
  const wilds = hand.filter(c => isRealOkey(room, c));
  const candidates = [];

  const byRank = {};
  normals.forEach(c => {
    const e = effCard(room, c);
    if (!byRank[e.rank]) byRank[e.rank] = [];
    byRank[e.rank].push(c);
  });
  for (const r of Object.keys(byRank)) {
    const uniq = []; const seen = new Set();
    byRank[r].forEach(c => { const es = effCard(room, c).suit; if (!seen.has(es)) { seen.add(es); uniq.push(c); } });
    if (uniq.length >= 3) {
      candidates.push(uniq.slice(0, 4));
      if (uniq.length === 4) candidates.push(uniq.slice(0, 3));
    }
  }

  const bySuit = {};
  normals.forEach(c => {
    const e = effCard(room, c);
    if (!bySuit[e.suit]) bySuit[e.suit] = [];
    bySuit[e.suit].push(c);
  });
  for (const s of Object.keys(bySuit)) {
    [false, true].forEach(highAce => {
      const mapped = bySuit[s].map(c => { const e = effCard(room, c); return { c, n: (highAce && e.rank === 'A') ? 14 : e.num }; });
      mapped.sort((a, b) => a.n - b.n);
      const uniq = [];
      mapped.forEach(m => { if (uniq.length === 0 || uniq[uniq.length - 1].n !== m.n) uniq.push(m); });
      for (let i = 0; i < uniq.length; i++) {
        const seq = [uniq[i].c];
        for (let j = i + 1; j < uniq.length; j++) {
          if (uniq[j].n === uniq[j - 1].n + 1) {
            seq.push(uniq[j].c);
            if (seq.length >= 3) candidates.push([...seq]);
          } else break;
        }
      }
    });
  }

  candidates.sort((a, b) => b.reduce((t, c) => t + effCard(room, c).val, 0) - a.reduce((t, c) => t + effCard(room, c).val, 0) || b.length - a.length);
  const usedIds = new Set();
  const melds = [];
  for (const cand of candidates) {
    if (cand.every(c => !usedIds.has(c.id))) {
      melds.push(cand);
      cand.forEach(c => usedIds.add(c.id));
    }
  }

  const freeWilds = [...wilds];
  let remaining = normals.filter(c => !usedIds.has(c.id));
  if (freeWilds.length > 0 && remaining.length >= 2) {
    for (let i = 0; i < remaining.length && freeWilds.length > 0; i++) {
      for (let j = i + 1; j < remaining.length && freeWilds.length > 0; j++) {
        const a = remaining[i], b = remaining[j];
        const ea = effCard(room, a), eb = effCard(room, b);
        if (!usedIds.has(a.id) && !usedIds.has(b.id) && ea.rank === eb.rank && ea.suit !== eb.suit) {
          const w = freeWilds.pop();
          melds.push([a, b, w]);
          usedIds.add(a.id); usedIds.add(b.id); usedIds.add(w.id);
        }
      }
    }
    remaining = normals.filter(c => !usedIds.has(c.id));
    for (let i = 0; i < remaining.length && freeWilds.length > 0; i++) {
      for (let j = i + 1; j < remaining.length && freeWilds.length > 0; j++) {
        const a = remaining[i], b = remaining[j];
        const ea = effCard(room, a), eb = effCard(room, b);
        if (!usedIds.has(a.id) && !usedIds.has(b.id) && ea.suit === eb.suit) {
          const d = Math.abs(ea.num - eb.num);
          const dHigh = Math.abs((ea.rank === 'A' ? 14 : ea.num) - (eb.rank === 'A' ? 14 : eb.num));
          if (d === 1 || d === 2 || dHigh === 1 || dHigh === 2) {
            const w = freeWilds.pop();
            melds.push([a, b, w]);
            usedIds.add(a.id); usedIds.add(b.id); usedIds.add(w.id);
          }
        }
      }
    }
  }

  const loose = hand.filter(c => !usedIds.has(c.id) && !isRealOkey(room, c));
  const loosePoints = loose.reduce((s, c) => s + effCard(room, c).val, 0);
  return { melds, loose, loosePoints, isFullPer: loose.length === 0 };
}

function checkFinishInfo(room, hand) {
  if (hand.length === 15) {
    let best = null;
    for (let i = 0; i < hand.length; i++) {
      const disc = hand[i];
      const rest = hand.slice(0, i).concat(hand.slice(i + 1));
      const grp = findBestGrouping(room, rest);
      const pr = analyzePairs(room, rest);
      if (grp.isFullPer || pr.pairs >= 7) {
        const isOkeyDrop = isRealOkey(room, disc);
        if (!best || (isOkeyDrop && !best.isOkeyDrop)) {
          best = { canFinish: true, discardCard: disc, isOkeyDrop };
        }
      }
    }
    if (best) return best;
  }
  return { canFinish: false, discardCard: null, isOkeyDrop: false };
}

// ====== ROOM LIFECYCLE ======
function createRoom(hostSocketId, name, avatar) {
  const code = genRoomCode();
  const room = {
    code,
    phase: 'lobby', // lobby | playing | results | slap | vote | final
    theme: 'emerald',
    round: 1,
    starterIdx: -1,
    kingIdx: -1,
    nextCardId: 1,
    deck: [],
    discard: [],
    gosterge: null,
    okeySuit: 'spades',
    okeyNum: 5,
    okeyRank: '5',
    multiplier: 4,
    currentTurn: 0,
    hasDrawn: false,
    turnTimeLeft: TURN_SECONDS,
    turnTimer: null,
    botTimer: null,
    slapTimer: null,
    slapTimeLeft: 5,
    slapCombo: 0,
    lastWinnerIdx: 0,
    lastLoserIdx: 0,
    lastResults: null,
    votes: {},
    statusMsg: 'Oda kuruldu! Arkadaşlarını bekliyoruz...',
    players: [
      {
        idx: 0, socketId: hostSocketId, isBot: false,
        name: name || 'Oyuncu 1', avatar: avatar || '🧑',
        chips: 1000, score: 0, hand: [], nickname: null, crowns: 0,
        slapsTaken: 0, slapsGiven: 0,
        everDrew: false, showedGosterge: false, showedDoubleOkey: false,
        goingCift: false, okeyDonuyor: false, turMode: false
      }
    ]
  };
  rooms.set(code, room);
  return room;
}

function getPublicStateForPlayer(room, socketId) {
  const meIdx = room.players.findIndex(p => p.socketId === socketId);
  const sInfo = SUIT_MAP[room.okeySuit] || SUITS[2];
  return {
    code: room.code,
    phase: room.phase,
    theme: room.theme,
    round: room.round,
    totalRounds: TOTAL_ROUNDS,
    kingIdx: room.kingIdx,
    gosterge: room.gosterge,
    okeySuit: room.okeySuit,
    okeySuitSym: sInfo.sym,
    okeySuitName: sInfo.name,
    okeyNum: room.okeyNum,
    okeyRank: room.okeyRank,
    multiplier: room.multiplier,
    deckCount: room.deck.length,
    topDiscard: room.discard.length > 0 ? room.discard[room.discard.length - 1] : null,
    currentTurn: room.currentTurn,
    hasDrawn: room.hasDrawn,
    turnTimeLeft: room.turnTimeLeft,
    statusMsg: room.statusMsg,
    meIdx,
    myHand: meIdx >= 0 ? room.players[meIdx].hand : [],
    myMeta: meIdx >= 0 ? {
      everDrew: room.players[meIdx].everDrew,
      showedGosterge: room.players[meIdx].showedGosterge,
      showedDoubleOkey: room.players[meIdx].showedDoubleOkey,
      goingCift: room.players[meIdx].goingCift,
      okeyDonuyor: room.players[meIdx].okeyDonuyor,
      turMode: room.players[meIdx].turMode
    } : null,
    players: room.players.map(p => ({
      idx: p.idx,
      name: p.name,
      avatar: p.avatar,
      isBot: p.isBot,
      chips: p.chips,
      score: p.score,
      cardCount: p.hand.length,
      nickname: p.nickname,
      crowns: p.crowns,
      slapsTaken: p.slapsTaken,
      slapsGiven: p.slapsGiven
      // NOTE: hand, okeyDonuyor, turMode are STRICTLY SECRET from other players!
    })),
    lastWinnerIdx: room.lastWinnerIdx,
    lastLoserIdx: room.lastLoserIdx,
    lastResults: room.lastResults,
    slapTimeLeft: room.slapTimeLeft,
    slapCombo: room.slapCombo,
    nicknames: NICKNAMES
  };
}

function broadcastRoom(room) {
  room.players.forEach(p => {
    if (!p.isBot && p.socketId) {
      io.to(p.socketId).emit('state', getPublicStateForPlayer(room, p.socketId));
    }
  });
}

function ensureDeckHasCard(room) {
  if (room.deck.length > 0) return true;
  if (room.discard.length <= 1) return false;
  const topCard = room.discard.pop();
  const recycled = room.discard.splice(0, room.discard.length);
  for (let i = recycled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [recycled[i], recycled[j]] = [recycled[j], recycled[i]];
  }
  room.deck = recycled;
  room.discard = [topCard];
  room.statusMsg = `🔄 Deste bitti! Yerdeki ${recycled.length} kâğıt tekrar karıldı.`;
  return true;
}

function clearTimers(room) {
  clearInterval(room.turnTimer);
  clearTimeout(room.botTimer);
  clearInterval(room.slapTimer);
}

function startTurnTimer(room) {
  clearInterval(room.turnTimer);
  room.turnTimeLeft = TURN_SECONDS;
  if (room.phase !== 'playing') return;
  const active = room.players[room.currentTurn];
  if (active.isBot) {
    room.botTimer = setTimeout(() => runBotTurn(room, active.idx), 850);
    return;
  }
  room.turnTimer = setInterval(() => {
    if (room.phase !== 'playing') { clearInterval(room.turnTimer); return; }
    room.turnTimeLeft -= 1;
    io.to(room.code).emit('tick', { timeLeft: room.turnTimeLeft, turnIdx: room.currentTurn });
    if (room.turnTimeLeft <= 0) {
      clearInterval(room.turnTimer);
      const p = room.players[room.currentTurn];
      if (!room.hasDrawn && ensureDeckHasCard(room)) {
        p.hand.push(room.deck.pop());
        p.everDrew = true;
        room.hasDrawn = true;
      }
      if (p.hand.length > 0) {
        const idx = Math.floor(Math.random() * p.hand.length);
        const [card] = p.hand.splice(idx, 1);
        room.discard.push(card);
        room.hasDrawn = false;
        room.statusMsg = `⏱ ${p.name}'nın süresi doldu, otomatik taş atıldı.`;
        advanceTurn(room);
      }
    }
  }, 1000);
}

function startRound(room) {
  clearTimers(room);
  room.phase = 'playing';
  room.deck = buildDeck(room);
  room.discard = [];
  room.lastResults = null;
  room.votes = {};

  const isFinal = room.round === TOTAL_ROUNDS;
  const gIdx = isFinal
    ? room.deck.findIndex(c => !c.isJoker && c.suit === 'hearts')
    : room.deck.findIndex(c => !c.isJoker);
  room.gosterge = room.deck.splice(gIdx, 1)[0];
  room.okeySuit = room.gosterge.suit;
  room.okeyNum = (room.gosterge.num % 13) + 1;
  room.okeyRank = RANKS[room.okeyNum - 1];
  room.multiplier = SUIT_MAP[room.okeySuit].mult;

  room.players.forEach(p => {
    p.hand = [];
    p.everDrew = false;
    p.showedGosterge = false;
    p.showedDoubleOkey = false;
    p.goingCift = false;
    p.okeyDonuyor = false;
    p.turMode = false;
    for (let i = 0; i < 14; i++) p.hand.push(room.deck.pop());
  });

  // Random Round 1 starter, then strictly clockwise!
  room.starterIdx = room.round === 1 ? Math.floor(Math.random() * 4) : (room.starterIdx + 1) % 4;
  room.currentTurn = room.starterIdx;
  room.players[room.starterIdx].hand.push(room.deck.pop());
  room.hasDrawn = true;

  // Apply Çaycı nickname penalty
  let note = '';
  room.players.forEach(p => {
    if (p.nickname === 'cayci') {
      p.hand.sort((a, b) => effCard(room, a).val - effCard(room, b).val);
      const gifted = p.hand.shift();
      const targetIdx = (p.idx + 1 + Math.floor(Math.random() * 3)) % 4;
      room.players[targetIdx].hand.push(gifted);
      note = `☕ ${p.name} (Çaycı) en düşük kartını ${room.players[targetIdx].name}'ye ikram etti!`;
    }
  });

  const sInfo = SUIT_MAP[room.okeySuit];
  room.statusMsg = note || (isFinal
    ? `🔥 +1 FİNAL RAUNDU (%100 Kupa ×5)! Başlayan: ${room.players[room.starterIdx].name}`
    : `${sInfo.sym}${room.okeyRank} OKEY (×${room.multiplier}) · Başlayan: ${room.players[room.starterIdx].name}`);

  broadcastRoom(room);
  startTurnTimer(room);
}

function advanceTurn(room) {
  room.currentTurn = (room.currentTurn + 1) % 4;
  room.hasDrawn = false;
  broadcastRoom(room);
  startTurnTimer(room);
}

function runBotTurn(room, idx) {
  if (room.phase !== 'playing') return;
  const bot = room.players[idx];
  if (!bot.everDrew && !bot.showedGosterge && bot.hand.some(c => isGostergeCard(room, c))) {
    bot.showedGosterge = true;
    const drop = 10 * room.multiplier;
    bot.score -= drop;
    io.to(room.code).emit('bubble', { idx, text: `✨ Gösterge! (-${drop})` });
  }
  const botOkeys = bot.hand.filter(c => isRealOkey(room, c)).length;
  if (!bot.showedDoubleOkey && botOkeys >= 2) {
    bot.showedDoubleOkey = true;
    const drop = 20 * room.multiplier;
    bot.score -= drop;
    io.to(room.code).emit('bubble', { idx, text: `💎 Çift Okey! (-${drop})` });
  }
  if (!bot.turMode && botOkeys >= 2 && Math.random() < 0.35) bot.turMode = true;
  else if (!bot.okeyDonuyor && botOkeys >= 1 && Math.random() < 0.14) bot.okeyDonuyor = true;

  if (bot.hand.length < 15) {
    if (!ensureDeckHasCard(room)) return;
    bot.hand.push(room.deck.pop());
    bot.everDrew = true;
  }

  const fin = checkFinishInfo(room, bot.hand);
  if (fin.canFinish) {
    if (fin.discardCard) {
      bot.hand = bot.hand.filter(c => c.id !== fin.discardCard.id);
      room.discard.push(fin.discardCard);
    }
    const isTurWin = bot.turMode && fin.isOkeyDrop && bot.hand.filter(c => isRealOkey(room, c)).length >= 1;
    finishRound(room, idx, fin.isOkeyDrop, isTurWin);
    return;
  }

  const grp = findBestGrouping(room, bot.hand);
  const loose = grp.loose.sort((a, b) => effCard(room, b).val - effCard(room, a).val);
  const disc = loose.length > 0 ? loose[0] : bot.hand[0];
  bot.hand = bot.hand.filter(c => c.id !== disc.id);
  room.discard.push(disc);
  advanceTurn(room);
}

function finishRound(room, winnerIdx, isOkeyDrop = false, isTurWin = false) {
  clearTimers(room);
  room.phase = 'results';

  const results = room.players.map(p => {
    const grp = findBestGrouping(room, p.hand);
    const pair = analyzePairs(room, p.hand);
    const useCift = (p.goingCift && pair.validCift);
    const loosePts = useCift ? pair.ciftAdjustedPts : grp.loosePoints;
    return {
      idx: p.idx, name: p.name, avatar: p.avatar,
      loosePts, usedCift: useCift, ciftPairs: pair.pairs, rawPairSum: pair.rawUnpairedSum,
      melds: grp.melds, looseCards: grp.loose,
      wasSpinningOkey: !!p.okeyDonuyor, wasTurMode: !!p.turMode,
      caughtOkey: false, delta: 0, label: '', totalScore: 0
    };
  });

  const loserIdx = [...results].sort((a, b) => {
    const pa = a.idx === winnerIdx ? -1 : (a.wasTurMode ? 20000 : (a.wasSpinningOkey ? 10000 : a.loosePts));
    const pb = b.idx === winnerIdx ? -1 : (b.wasTurMode ? 20000 : (b.wasSpinningOkey ? 10000 : b.loosePts));
    return pb - pa;
  })[0].idx;

  const silerValue = isTurWin ? -(200 * room.multiplier) : (isOkeyDrop ? -(100 * room.multiplier) : -100);
  const prevKingIdx = room.kingIdx;
  room.lastWinnerIdx = winnerIdx;
  room.lastLoserIdx = loserIdx;
  room.kingIdx = winnerIdx;
  room.players[winnerIdx].crowns += 1;

  results.forEach(r => {
    const p = room.players[r.idx];
    if (r.idx === winnerIdx) {
      r.delta = silerValue;
      r.label = isTurWin ? `🌀 TUR SİLER (${r.delta})` : (isOkeyDrop ? `OKEY SİLER (${r.delta})` : `SİLER (${r.delta})`);
    } else if (r.wasTurMode) {
      r.caughtOkey = true;
      r.delta = 200 * room.multiplier;
      r.label = `🚨 TUR YAKALANDI! (200×${room.multiplier}) = +${r.delta}`;
    } else if (r.wasSpinningOkey) {
      r.caughtOkey = true;
      r.delta = 100 * room.multiplier;
      r.label = `🚨 YAKALANDI! (100×${room.multiplier}) = +${r.delta}`;
    } else {
      const acemiExtra = p.nickname === 'acemi' ? 20 : 0;
      r.delta = r.loosePts * room.multiplier + acemiExtra;
      const prefix = r.usedCift ? `Çift(${r.ciftPairs}) ${r.rawPairSum}→${r.loosePts}` : `${r.loosePts}`;
      r.label = `${prefix} × ${room.multiplier}${acemiExtra ? ' + 20' : ''} = +${r.delta}`;
    }
    p.score += r.delta;
    r.totalScore = p.score;
  });

  let prize = 300;
  let taxNote = '';
  if (room.players[winnerIdx].nickname === 'borclu' && prevKingIdx >= 0 && prevKingIdx !== winnerIdx) {
    const tax = Math.round(prize * 0.2);
    prize -= tax;
    room.players[prevKingIdx].chips += tax;
    taxNote = ` (${tax} çip vergi ${room.players[prevKingIdx].name}'ye gitti!)`;
  }
  room.players[winnerIdx].chips += prize;
  room.players[loserIdx].chips = Math.max(0, room.players[loserIdx].chips - 200);
  room.players.forEach(p => { p.nickname = null; });

  results.sort((a, b) => a.delta - b.delta);
  room.lastResults = { results, isOkeyDrop, isTurWin, silerValue, prize, taxNote };
  broadcastRoom(room);
}

// ====== SOCKET.IO EVENTS ======
io.on('connection', (socket) => {
  let currentCode = null;

  socket.on('createRoom', ({ name, avatar }) => {
    const room = createRoom(socket.id, (name || '').trim().slice(0, 14), avatar);
    currentCode = room.code;
    socket.join(room.code);
    broadcastRoom(room);
  });

  socket.on('joinRoom', ({ code, name, avatar }) => {
    const cleanCode = String(code || '').trim();
    const room = rooms.get(cleanCode);
    if (!room) { socket.emit('err', 'Oda bulunamadı! Kodu kontrol et.'); return; }
    if (room.phase !== 'lobby') { socket.emit('err', 'Oyun çoktan başladı.'); return; }
    if (room.players.length >= 4) { socket.emit('err', 'Masa dolu (4/4).'); return; }
    room.players.push({
      idx: room.players.length, socketId: socket.id, isBot: false,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim().slice(0, 14),
      avatar: avatar || '😎',
      chips: 1000, score: 0, hand: [], nickname: null, crowns: 0,
      slapsTaken: 0, slapsGiven: 0,
      everDrew: false, showedGosterge: false, showedDoubleOkey: false,
      goingCift: false, okeyDonuyor: false, turMode: false
    });
    currentCode = room.code;
    socket.join(room.code);
    room.statusMsg = `${room.players.length}/4 oyuncu masada!`;
    broadcastRoom(room);
  });

  socket.on('fillWithBots', () => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'lobby') return;
    let b = 0;
    while (room.players.length < 4) {
      const prof = BOT_PROFILES[b % BOT_PROFILES.length];
      b++;
      room.players.push({
        idx: room.players.length, socketId: null, isBot: true,
        name: prof.name, avatar: prof.avatar,
        chips: 1000, score: 0, hand: [], nickname: null, crowns: 0,
        slapsTaken: 0, slapsGiven: 0,
        everDrew: false, showedGosterge: false, showedDoubleOkey: false,
        goingCift: false, okeyDonuyor: false, turMode: false
      });
    }
    startRound(room);
  });

  socket.on('startGame', () => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'lobby') return;
    if (room.players.length < 4) { socket.emit('err', 'Başlamak için 4 kişi olmalı veya "Bot ile Doldur" butonuna bas.'); return; }
    startRound(room);
  });

  socket.on('reorderHand', ({ orderedIds }) => {
    const room = rooms.get(currentCode);
    if (!room || !Array.isArray(orderedIds)) return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (!p) return;
    const byId = new Map(p.hand.map(c => [c.id, c]));
    const next = [];
    orderedIds.forEach(id => { if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); } });
    byId.forEach(c => next.push(c));
    p.hand = next;
    broadcastRoom(room);
  });

  socket.on('drawCard', ({ source, insertSlot }) => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'playing') return;
    const p = room.players[room.currentTurn];
    if (!p || p.socketId !== socket.id || room.hasDrawn) return;
    if (source === 'deck') ensureDeckHasCard(room);
    const card = source === 'discard' ? room.discard.pop() : room.deck.pop();
    if (!card) return;
    if (insertSlot !== null && insertSlot >= 0 && insertSlot <= p.hand.length) p.hand.splice(insertSlot, 0, card);
    else p.hand.push(card);
    room.hasDrawn = true;
    p.everDrew = true;
    room.statusMsg = `${p.name} ${source === 'discard' ? 'yerden' : 'desteden'} kâğıt çekti.`;
    broadcastRoom(room);
  });

  socket.on('discardCard', ({ cardId }) => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'playing') return;
    const p = room.players[room.currentTurn];
    if (!p || p.socketId !== socket.id || !room.hasDrawn) return;
    const cIdx = p.hand.findIndex(c => c.id === cardId);
    if (cIdx === -1) return;
    const [card] = p.hand.splice(cIdx, 1);
    room.discard.push(card);
    room.hasDrawn = false;

    const remGrp = findBestGrouping(room, p.hand);
    const remPair = analyzePairs(room, p.hand);
    if (remGrp.isFullPer || remPair.pairs >= 7) {
      const isOkeyDrop = isRealOkey(room, card);
      const isTurWin = p.turMode && isOkeyDrop && p.hand.filter(c => isRealOkey(room, c)).length >= 1;
      finishRound(room, p.idx, isOkeyDrop, isTurWin);
      return;
    }
    room.statusMsg = `${p.name} kâğıt attı.`;
    advanceTurn(room);
  });

  socket.on('showGosterge', () => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'playing') return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (!p || p.showedGosterge || p.everDrew) return;
    if (!p.hand.some(c => isGostergeCard(room, c))) return;
    p.showedGosterge = true;
    const drop = 10 * room.multiplier;
    p.score -= drop;
    io.to(room.code).emit('bubble', { idx: p.idx, text: `✨ Gösterge! (-${drop})` });
    room.statusMsg = `✨ ${p.name} GÖSTERGE yaptı! (-${drop} pt)`;
    broadcastRoom(room);
  });

  socket.on('showDoubleOkey', () => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'playing') return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (!p || p.showedDoubleOkey) return;
    if (p.hand.filter(c => isRealOkey(room, c)).length < 2) return;
    p.showedDoubleOkey = true;
    const drop = 20 * room.multiplier;
    p.score -= drop;
    io.to(room.code).emit('bubble', { idx: p.idx, text: `💎 Çift Okey! (-${drop})` });
    room.statusMsg = `💎 ${p.name} ÇİFT OKEY gösterdi! (-${drop} pt)`;
    broadcastRoom(room);
  });

  socket.on('toggleFlag', ({ flag }) => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'playing') return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (!p) return;
    if (flag === 'cift') p.goingCift = !p.goingCift;
    else if (flag === 'okeyDon' && p.hand.some(c => isRealOkey(room, c))) p.okeyDonuyor = !p.okeyDonuyor;
    else if (flag === 'tur' && p.hand.filter(c => isRealOkey(room, c)).length >= 2) p.turMode = !p.turMode;
    broadcastRoom(room);
  });

  socket.on('startSlapPhase', () => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'results') return;
    room.phase = 'slap';
    room.slapTimeLeft = 5;
    room.slapCombo = 0;
    broadcastRoom(room);
    clearInterval(room.slapTimer);
    room.slapTimer = setInterval(() => {
      room.slapTimeLeft -= 1;
      io.to(room.code).emit('slapTick', { timeLeft: room.slapTimeLeft });
      if (room.slapTimeLeft <= 0) clearInterval(room.slapTimer);
    }, 1000);
  });

  socket.on('slapHit', ({ weapon }) => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'slap' || room.slapTimeLeft <= 0) return;
    const hitter = room.players.find(x => x.socketId === socket.id);
    const loser = room.players[room.lastLoserIdx];
    room.slapCombo += 1;
    if (loser) loser.slapsTaken += 1;
    if (hitter) hitter.slapsGiven += 1;
    io.to(room.code).emit('slapFx', { weapon: weapon || '👋', combo: room.slapCombo, hitterName: hitter ? hitter.name : '' });
  });

  socket.on('openVoteOrFinal', () => {
    const room = rooms.get(currentCode);
    if (!room) return;
    room.phase = room.round >= TOTAL_ROUNDS ? 'final' : 'vote';
    room.votes = {};
    broadcastRoom(room);
  });

  socket.on('castVote', ({ nickId }) => {
    const room = rooms.get(currentCode);
    if (!room || room.phase !== 'vote') return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (!p) return;
    const loser = room.players[room.lastLoserIdx];
    if (p.idx === room.kingIdx) {
      // King veto power!
      loser.nickname = nickId;
      io.to(room.code).emit('voteDone', { nickId, byKing: true, loserName: loser.name });
      return;
    }
    room.votes[p.idx] = nickId;
    const humanCount = room.players.filter(x => !x.isBot).length;
    if (Object.keys(room.votes).length >= humanCount) {
      const counts = {};
      Object.values(room.votes).forEach(v => counts[v] = (counts[v] || 0) + 1);
      room.players.filter(x => x.isBot).forEach(() => {
        const pick = NICKNAMES[Math.floor(Math.random() * NICKNAMES.length)].id;
        counts[pick] = (counts[pick] || 0) + 1;
      });
      const maxV = Math.max(...Object.values(counts));
      const tied = Object.keys(counts).filter(k => counts[k] === maxV);
      const winId = tied[Math.floor(Math.random() * tied.length)];
      loser.nickname = winId;
      io.to(room.code).emit('voteDone', { nickId: winId, byKing: false, loserName: loser.name });
    }
  });

  socket.on('nextRound', () => {
    const room = rooms.get(currentCode);
    if (!room) return;
    room.round += 1;
    startRound(room);
  });

  socket.on('restartMatch', () => {
    const room = rooms.get(currentCode);
    if (!room) return;
    room.round = 1;
    room.kingIdx = -1;
    room.players.forEach(p => { p.score = 0; p.chips = 1000; p.nickname = null; p.crowns = 0; });
    startRound(room);
  });

  socket.on('changeTheme', ({ theme }) => {
    const room = rooms.get(currentCode);
    if (!room) return;
    room.theme = theme;
    broadcastRoom(room);
  });

  socket.on('ringBell', () => {
    const room = rooms.get(currentCode);
    if (!room) return;
    const p = room.players.find(x => x.socketId === socket.id);
    io.to(room.code).emit('bell', { name: p ? p.name : 'Ağa' });
  });

  socket.on('disconnect', () => {
    if (!currentCode) return;
    const room = rooms.get(currentCode);
    if (!room) return;
    const p = room.players.find(x => x.socketId === socket.id);
    if (p && room.phase === 'lobby') {
      room.players = room.players.filter(x => x.socketId !== socket.id);
      room.players.forEach((pl, i) => pl.idx = i);
      if (room.players.length === 0) { clearTimers(room); rooms.delete(currentCode); }
      else broadcastRoom(room);
    } else if (p) {
      // Turn disconnected player into bot so the table never freezes!
      p.isBot = true;
      p.socketId = null;
      if (room.phase === 'playing' && room.currentTurn === p.idx) {
        startTurnTimer(room);
      }
      broadcastRoom(room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`51 Kahvehane Raconu sunucusu calisiyor: http://localhost:${PORT}`);
});
