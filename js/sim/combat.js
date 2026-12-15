/* ATLAS SYNDICATE v8 — sim/combat.js
   Every unit has an attack and a defence score (see AS.UNITS): an arriving fleet counts its attack, a
   garrison its defence, both times the owner's fuel efficiency and directives. Armies move only along
   hyperlanes, at the speed of their slowest unit. When one arrives at a hostile system the fight is settled
   at once: the smaller side is wiped out and the winner keeps the difference.
   Ties go to the defender (with nothing left). No dice, no odds: the order panel shows the exact result. */
(function (AS) {
  'use strict';

  const U = AS.U, C = AS.CONFIG, S = AS.S;
  S.initCombat = () => {};
  /** What fog of war lets you see of a far system: S under 15, M under 40, L 40 and up. */
  S.sizeBand = v => (v < 20 ? 'S' : v < 80 ? 'M' : v < 250 ? 'L' : 'XL');

  /** The result of attackPower hitting sys right now. */
  S.outcome = function (run, attPower, sys) {
    const def = S.sysPower(run, sys);
    const win = attPower > def + 1e-9;
    return { att: attPower, def, win, left: Math.abs(attPower - def) };
  };
  /** Units sent from a garrison for a fraction 0..1 (each kind rounded; 'all' sends everything). */
  S.splitUnits = function (g, frac) {
    const u = {};
    for (const k of AS.UNIT_KEYS) u[k] = frac >= 1 ? g[k] : Math.round(g[k] * frac);
    return u;
  };

  /* ---------- orders ---------- */
  /** A fleet flies as fast as its slowest unit, times its owner's drives. */
  S.fleetSpeed = function (run, owner, units) {
    let v = 9;
    for (const k of AS.UNIT_KEYS) if (units[k] > 0) v = Math.min(v, AS.UNITS[k].speed);
    return (v === 9 ? 1 : v) * (owner >= 0 ? run.factions[owner].mods.speed : 1);
  };
  S.laneTime = function (run, owner, a, b, units) {
    const l = S.laneBetween(run, a, b);
    return (l ? l.len : 60) / (C.army.speed * (units ? S.fleetSpeed(run, owner, units) : 1));
  };
  S.pathTime = function (run, owner, path, units) { let t = 0; for (let i = 0; i + 1 < path.length; i++) t += Math.max(0.5, S.laneTime(run, owner, path[i], path[i + 1], units)); return t; };
  /** Send part of a garrison along lanes. Through own systems only; the last hop may attack. */
  S.sendArmy = function (run, fid, fromId, toId, frac) {
    const from = run.systems[fromId], to = run.systems[toId];
    if (!from || !to || from.owner !== fid) return { ok: false, reason: 'notyours' };
    if (fromId === toId) return { ok: false, reason: 'same' };
    const hostile = to.owner !== fid;
    if (hostile && run.t < C.game.protect) return { ok: false, reason: 'protected' };
    if (hostile && to.owner >= 0 && S.truceBlocks(run, fid, to.owner)) return { ok: false, reason: 'truce' };
    const path = S.path(run, fromId, toId, fid);
    if (!path) return { ok: false, reason: 'nopath' };
    frac = U.clamp(U.fin(frac, 1), 0.05, 1);
    const units = S.splitUnits(from.gar, frac);
    if (S.unitCount(units) <= 0) return { ok: false, reason: 'empty' };
    for (const k of AS.UNIT_KEYS) from.gar[k] -= units[k];
    const mode = hostile ? 'attack' : 'move';
    const a = { id: run.nextId++, owner: fid, units, path, seg: 0, prog: 0, mode, origin: path[path.length - 2], dest: toId, wait: 0, born: run.t };
    run.armies.push(a);
    run.fx.push({ type: 'depart', sys: fromId, to: toId, owner: fid, power: S.armyPower(run, a), mode, army: a.id });
    if (hostile) run.factions[fid].stats.attacks++;
    return { ok: true, army: a };
  };

  /** Every garrison of a system with no foreign neighbour, sent to one place: the border keeps its guard. */
  S.rally = function (run, fid, toId) {
    const to = run.systems[toId];
    if (!to || to.owner !== fid) return { ok: false, reason: 'notyours' };
    let n = 0, power = 0;
    for (const s of run.systems) {
      if (s.owner !== fid || s === to || S.unitCount(s.gar) <= 0 || S.isBorder(run, s)) continue;
      const r = S.sendArmy(run, fid, s.id, toId, 1);
      if (r.ok) { n++; power += S.armyPower(run, r.army); }
    }
    return n ? { ok: true, n, power } : { ok: false, reason: 'norally' };
  };
  S.isBorder = (run, s) => S.neighbours(run, s.id).some(n => run.systems[n].owner !== s.owner);

  /* ---------- movement ---------- */
  S.stepArmies = function (run, dt) {
    for (const a of run.armies.slice()) {
      if (run.armies.indexOf(a) < 0) continue;
      if (a.wait > 0) { a.wait -= dt; if (a.wait <= 0) arrive(run, a); continue; }
      const from = a.path[a.seg], to = a.path[a.seg + 1];
      const T = Math.max(0.5, S.laneTime(run, a.owner, from, to, a.units));
      a.prog += dt / T;
      if (a.prog < 1) continue;
      a.prog = 1;
      const node = run.systems[to];
      const partner = node.owner >= 0 && node.owner !== a.owner && S.truceBlocks(run, a.owner, node.owner);   // coalition partners let each other through
      if (a.seg + 1 < a.path.length - 1 && (node.owner === a.owner || partner)) {
        const next = S.laneBetween(run, to, a.path[a.seg + 2]);
        if (S.laneOpen(run, next)) { a.seg++; a.prog = 0; continue; }
        a.dest = to;   // lane closed ahead: stop here
      }
      if (a.seg + 1 < a.path.length - 1) a.dest = to;
      arrive(run, a);
    }
  };
  function removeArmy(run, a) { const i = run.armies.indexOf(a); if (i >= 0) run.armies.splice(i, 1); }
  function mergeInto(g, u) { for (const k of AS.UNIT_KEYS) g[k] += u[k] || 0; }
  function arrive(run, a) {
    const sysId = a.path[a.seg + 1], s = run.systems[sysId];
    if (s.owner === a.owner) {
      mergeInto(s.gar, a.units);
      removeArmy(run, a);
      run.fx.push({ type: 'arrive', sys: sysId, owner: a.owner });
      return;
    }
    if (run.t < C.game.protect || (s.owner >= 0 && S.truceBlocks(run, a.owner, s.owner))) {   // cannot happen through orders, but be safe: turn back
      return turnBack(run, a);
    }
    removeArmy(run, a);
    fight(run, a, s);
  }
  function turnBack(run, a) {
    const back = S.neighbours(run, a.path[a.seg + 1]).find(n => run.systems[n].owner === a.owner);
    if (back === undefined) { removeArmy(run, a); return; }
    a.path = [a.path[a.seg + 1], back]; a.seg = 0; a.prog = 0; a.mode = 'move'; a.dest = back; a.wait = 0;
  }

  /* ---------- the fight: bigger power wins, keeps the difference ---------- */
  function fight(run, a, s) {
    const af = run.factions[a.owner], prev = s.owner, df = prev >= 0 ? run.factions[prev] : null;
    const A = S.armyPower(run, a), D = S.sysPower(run, s);
    const wasCapital = s.capital >= 0 && s.capital === s.owner;
    const lead = S.leaderRaw ? S.leaderRaw(run) : -1;
    if (prev >= 0) {
      if (!run.stats.firstAttackAny) run.stats.firstAttackAny = Math.round(run.t);
      if (prev === 0) {   // was the player's side warned in time?
        run.stats.attacksOnPlayer++;
        if (!run.stats.firstAttackOnPlayer) run.stats.firstAttackOnPlayer = Math.round(run.t);
        const ws = run.warnHist.filter(w => w.owner === a.owner && run.t - w.t0 <= 90);
        const near = w => w.sys === s.id || S.neighbours(run, s.id).indexOf(w.sys) >= 0;
        if (ws.some(w => w.kind === 'mass' && near(w) && run.t - w.t0 >= 8)) run.stats.massWarned++;
        if (ws.some(w => near(w) && run.t - w.t0 >= 4)) run.stats.warnedAttacks++;
      }
      df.stats.attacked++;
    }
    s.lastBattle = run.t;
    const win = A > D + 1e-9;
    const Dg = S.garDef(run, s);   // units only: the shield absorbs the first blows and never dies
    const lostA = win ? D : A, lostD = win ? Dg : Math.min(Dg, Math.max(0, A - S.shield(run, s)));
    af.stats.lost += lostA; af.stats.killed += lostD;
    if (df) { df.stats.lost += lostD; df.stats.killed += lostA; }
    const loot = (f, v) => { const m = f && f.mods.salvage ? Math.round(v * f.mods.salvage) : 0; if (m > 0) { f.money += m; f.stats.salvaged = (f.stats.salvaged || 0) + m; run.fx.push({ type: 'salvage', owner: f.id, sys: s.id, money: m }); } };
    loot(af, lostD); loot(df, lostA);
    run.battleLog.push({ t: Math.round(run.t), sys: s.id, att: a.owner, def: prev, size: Math.round(A + D), att0: Math.round(A), def0: Math.round(D), winner: win ? a.owner : prev, capital: wasCapital, lead });
    if (run.battleLog.length > 400) run.battleLog.shift();
    run.fx.push({ type: 'battle', sys: s.id, owner: a.owner, def: prev, att: A, defP: D, win, size: A + D });
    if (!win) {
      // the defender holds with what is left
      const eff = S.defEff(run, prev);
      s.gar = S.survivors(s.gar, eff > 0 ? (D - A) / eff : 0, 'def');
      af.stats.failed++; af.lastDefeat = run.t;
      if (df) { df.stats.defended++; df.lastWin = run.t; }
      if (A + D > 40 || prev === 0 || a.owner === 0) S.logMoment(run, (df ? df.short : 'INDEPENDENTS') + ' HELD ' + s.name + ' AGAINST ' + af.short + ' (' + Math.round(D) + ' VS ' + Math.round(A) + ')', prev === 0 ? 'good' : a.owner === 0 ? 'bad' : 'info', prev, true);
      return;
    }
    // capture: the attacker moves in with what is left
    const eff = S.attEff(run, a.owner);
    if (df) { df.lastDefeat = run.t; df.stats.systemsLost++; }
    s.lastLost = run.t;
    S.capture(run, s, a.owner, prev);
    if (prev >= 0 && run.stats.leaders[prev]) run.stats.leaders[prev].lost++;   // did the 35% leader lose ground?
    if (run.coalition && prev === run.coalition.target) run.coalition.taken = (run.coalition.taken || 0) + 1;
    s.gar = S.survivors(a.units, eff > 0 ? (A - D) / eff : 0, 'att');
    af.stats.captured++; af.lastWin = run.t;
    run.fx.push({ type: 'captured', sys: s.id, owner: a.owner, prev, size: A + D });
    S.logMoment(run, af.short + ' TOOK ' + s.name + (df ? ' FROM ' + df.short : '') + ' (' + Math.round(A) + ' VS ' + Math.round(D) + ')', a.owner === 0 ? 'good' : prev === 0 ? 'bad' : 'info', a.owner, true);
    if (prev >= 0 && wasCapital) S.eliminate(run, prev, a.owner);
  }
  /** Ownership change. Buildings and their workers carry on for the new owner. */
  S.capture = function (run, s, newOwner, prev) {
    s.owner = newOwner;
    s.lastCaptured = run.t;
    s.captureCount++;
    s.gov = !!run.factions[newOwner].govAll;
    if (s.capital === prev && prev >= 0) s.capital = -1;
  };
  /** A capital falls: the faction is out. Its captor keeps the capital and plunders the treasury; the rest of the
   *  empire breaks away as independent systems, holding on with part of their garrison: a scramble for everyone. */
  S.eliminate = function (run, loserId, captorId) {
    const L = run.factions[loserId], cap = run.factions[captorId];
    if (!L.alive) return;
    let freed = 0;
    L.alive = false; L.outAt = run.t; L.outBy = captorId;
    for (const s of run.systems) {
      if (s.owner !== loserId) continue;
      s.owner = -1; s.gov = false;
      const g = C.game.breakaway, tough = 20 + Math.round(run.t / 60) * 3;
      for (const k of AS.UNIT_KEYS) s.gar[k] = Math.floor(s.gar[k] * g);
      if (S.rawDef(s.gar) < tough) S.setGarPower(s.gar, tough);
      if (s.capital === loserId) s.capital = -1;
      freed++;
    }
    const loot = Math.round(Math.max(0, L.money) * C.game.plunder);
    cap.money += loot; L.money -= loot;
    run.armies = run.armies.filter(a => a.owner !== loserId);
    cap.stats.eliminated++;
    run.fx.push({ type: 'eliminated', owner: loserId, by: captorId, loot, freed });
    S.logMoment(run, L.short + ' ELIMINATED BY ' + cap.short, loserId === 0 ? 'bad' : captorId === 0 ? 'good' : 'mega', captorId, true);
  };
})(globalThis.AS = globalThis.AS || {});
