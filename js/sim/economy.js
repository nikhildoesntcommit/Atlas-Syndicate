/* ATLAS SYNDICATE v8 — sim/economy.js
   The economy, in one loop:
     ICE  -> ice drill -> conveyor -> water plant -> WATER -> greenhouse / livestock farm -> FOOD -> workers
     CRUDE -> fuel pump -> conveyor -> refinery -> FUEL -> the military (it fights at the share of fuel it gets)
     GOLD -> gold mine -> GOLD -> sold on the market -> MONEY -> buildings, upgrades, military, systems
   Every building needs workers. Workers arrive with the building and eat food every cycle; if the food
   runs out some of them die, and buildings without a full crew stop until workers come back.
   Machinery never wears out: instead every building can be upgraded twice (+50% throughput per level).
   S.sysFlow() is the one place that decides what flows where, and why not: the renderer, the AI, the
   forecast and the cycle all read it, so what the screen shows is exactly what the simulation does. */
(function (AS) {
  'use strict';

  const U = AS.U, C = AS.CONFIG, S = AS.S, E = C.econ;

  /* ---------- modifiers: a faction's directives, plus Hard's stated rival bonus ---------- */
  S.recomputeMods = function (run, f) {
    const m = { extract: 1, gold: 1, build: 1, drill: 1, farm: 1, eat: 1, unit: 1, att: 1, def: 1, speed: 1, fuel: 1, buy: 1, tax: 0, salvage: 0, shield: 0, keepShield: 0, scan: 0 };
    if (f.id !== 0) m.extract = AS.DIFFICULTY[run.diff].income;
    for (const id of f.perks || []) {
      const d = AS.DIRECTIVES[id];
      if (d) for (const k in d.mods) { if (AS.MOD_ADD[k]) m[k] += d.mods[k]; else m[k] *= d.mods[k]; }
    }
    f.mods = m;
    return m;
  };

  /* ---------- directives ---------- */
  const DT = C.directives.at;
  /** How many directives a faction may still pick right now. */
  S.directivesDue = (run, f) => Math.max(0, DT.filter(t => run.t >= t).length - f.perks.length);
  /** The three on offer (one per branch) for a faction's next pick: fixed by the galaxy's seed, so a shared code offers the same. */
  S.directiveOffer = function (run, f) {
    const n = f.perks.length;
    if (n >= DT.length) return [];
    const rng = U.rng((run.seed ^ Math.imul(f.id + 1, 0x51ed270b) ^ Math.imul(n + 1, 0x2545f491)) >>> 0);
    return Object.keys(AS.BRANCHES).map(b => { const l = AS.DIRECTIVE_KEYS.filter(k => AS.DIRECTIVES[k].branch === b && f.perks.indexOf(k) < 0); return l[Math.floor(rng() * l.length)]; });
  };
  /** WAR CHEST pays by when the directive was offered, so waiting to pick it gains nothing. */
  S.chestValue = f => Math.round(C.directives.chest * DT[Math.min(f.perks.length, DT.length - 1)] / 60 / 10) * 10;
  S.takeDirective = function (run, fid, id) {
    const f = run.factions[fid];
    if (!S.directivesDue(run, f)) return { ok: false, reason: 'nodirective' };
    if (S.directiveOffer(run, f).indexOf(id) < 0) return { ok: false, reason: 'invalid' };
    if (AS.DIRECTIVES[id].chest) f.money += S.chestValue(f);
    f.perks.push(id);
    S.recomputeMods(run, f);
    run.fx.push({ type: 'directive', owner: fid, id });
    S.logMoment(run, f.short + ' ADOPTS ' + AS.DIRECTIVES[id].name, fid === 0 ? 'good' : 'info', fid);
    return { ok: true, id };
  };

  /* ---------- helpers ---------- */
  S.fac = (run, id) => run.factions[id];
  S.ownSystems = (run, fid) => run.systems.filter(s => s.owner === fid);
  S.ownCount = function (run, fid) { let n = 0; for (const s of run.systems) if (s.owner === fid) n++; return n; };
  S.canPay = (f, c) => f.money >= (c || 0) - 1e-9;
  function pay(f, c) { c = c || 0; if (!S.canPay(f, c)) return false; f.money -= c; f.stats.spent += c; return true; }
  S.pay = pay;
  const short = c => ({ ok: false, reason: 'cost', cost: c });
  /* every price a faction pays goes through these, so directives apply to all of them */
  S.bldCost = (kind, f) => Math.round(AS.BLD[kind].cost * (f ? f.mods.build : 1));
  S.upgCost = (kind, lvl, f) => Math.round(AS.upgPrice(kind, lvl) * (f ? f.mods.build : 1));
  S.levy = f => E.levy + (f ? f.mods.tax : 0);
  S.eatRate = f => E.eat * (f ? f.mods.eat : 1);
  S.pathwaySlots = () => E.maxPathways;
  S.pathwayById = (sys, id) => sys.pathways.find(p => p.id === id) || null;
  S.portsOf = (sys, pi) => sys.pathways.filter(p => p.a === pi || p.b === pi);
  S.otherPlanet = (pw, pi) => (pw.a === pi ? pw.b : pw.a);
  S.stormed = function (run, sys) {
    for (const e of run.events.active) if (e.type === 'storm' && (e.region === 'core' ? sys.region === 'core' : sys.arm === e.arm)) return true;
    return false;
  };
  /** Throughput multiplier of a building's level: 1, 1.5, 2. */
  S.lvlMult = b => 1 + C.upgrade.boost * ((b.lvl || 1) - 1);
  S.extRate = (f, dep, b) => (E.extractRate + E.depthRate * dep.depth) * (f ? f.mods.extract : 1) * (b ? S.lvlMult(b) : 1);
  /** +50% for a processor or farm on a planet that suits it. */
  S.procBonus = function (p, kind) {
    const B = AS.BLD[kind];
    if (B.role === 'farm') return AS.FARM_PLANETS.indexOf(p.kind) >= 0 ? E.bonus : 1;
    if (B.role === 'proc') return AS.RES[B.res].planets.indexOf(p.kind) >= 0 ? E.bonus : 1;
    return 1;
  };
  S.crewNeed = function (sys) { let n = 0; for (const p of sys.planets) n += p.blds.length; return n * E.crew; };
  S.workers = function (run, fid) { let n = 0; for (const s of run.systems) if (s.owner === fid) n += s.workers; return n; };

  /* ---------- the flow solver ---------- */
  /** What every building, conveyor, port and pathway in a system does this cycle, and why. Pure. */
  S.sysFlow = function (run, sys) {
    const f = sys.owner >= 0 ? run.factions[sys.owner] : null;
    const storm = S.stormed(run, sys);
    const out = { gold: 0, water: 0, food: 0, fuel: 0 }, B = {}, P = {}, ports = {};
    const capLeft = {}, pathLeft = {};
    const pathCap = E.pathCap;
    const portKey = (pi, pw) => pi + ':' + pw;
    // crews: food production is staffed first, then everything else in build order
    const all = [];
    sys.planets.forEach(p => { for (const b of p.blds) all.push(b); });
    const prio = b => { const R = AS.BLD[b.kind]; return R.role === 'farm' ? 0 : R.res === 'ice' ? 1 : 2; };
    const staffed = {};
    // A missed meal first creates a visible staffing shortfall. This gives the
    // player time to react through a farm or the market before attrition begins.
    let avail = Math.floor(sys.workers * (f && f.hungry > 0 ? E.hungerOutput : 1));
    for (const b of all.slice().sort((a, c) => prio(a) - prio(c) || a.id - c.id)) if (avail >= E.crew) { staffed[b.id] = true; avail -= E.crew; }
    for (const pw of sys.pathways) P[pw.id] = { ab: 0, ba: 0, ok: !storm, cap: pathCap, res: {} };
    sys.planets.forEach((p, pi) => {
      for (const b of p.blds) {
        const R = AS.BLD[b.kind];
        B[b.id] = { pi, rate: 0, potential: 0, input: 0, output: 0, water: 0, status: 'ok', reason: 'WORKING', role: R.role, res: R.res, staffed: !!staffed[b.id] };
        if (R.role === 'proc') capLeft[b.id] = staffed[b.id] ? E.procCap * S.lvlMult(b) : 0;
      }
      for (const pw of S.portsOf(sys, pi)) ports[portKey(pi, pw.id)] = { out: 0, in: 0, outRes: null, inRes: null };
    });
    const NOCREW = 'STOPPED: NO WORKERS. FEED THEM AND THEY COME BACK';
    // extractors, in id order, claim processor capacity
    const exts = [];
    sys.planets.forEach((p, pi) => { for (const b of p.blds) if (AS.BLD[b.kind].role === 'ext') exts.push([p, pi, b]); });
    exts.sort((a, b) => a[2].id - b[2].id);
    for (const [p, pi, b] of exts) {
      const st = B[b.id], res = st.res, R = AS.RES[res];
      const bad = (s, r) => { st.status = s; st.reason = r; };
      if (!st.staffed) { bad('nocrew', NOCREW); continue; }
      if (!b.drill) { bad('idle', 'IDLE: DRAG DOWN FROM IT TO A ' + R.name + ' DEPOSIT'); continue; }
      const dep = p.deposits[b.drill.dep];
      if (!dep || dep.amount <= 0) { bad('empty', 'DEPOSIT EMPTY: DEMOLISH IT OR DRILL ELSEWHERE'); continue; }
      const potential = Math.min(dep.amount, S.extRate(f, dep, b));
      st.potential = potential; st.dep = dep.id;
      if (!R.proc) {   // the gold mine: straight to the stockpile
        st.rate = potential; st.output = potential;
        out.gold += potential;
        continue;
      }
      if (!b.out) { bad('blocked', 'BLOCKED: DRAG IT ONTO A ' + AS.BLD[R.proc].name + ' OR A PORT'); continue; }
      let q = null, qp = null, pw = null, dir = null;
      if (b.out.b !== undefined) { q = S.bldById(p, b.out.b); qp = p; }
      else {
        pw = S.pathwayById(sys, b.out.p);
        if (!pw) { bad('blocked', 'BLOCKED: DRAG IT ONTO A ' + AS.BLD[R.proc].name); continue; }
        const oi = S.otherPlanet(pw, pi);
        dir = pw.a === pi ? 'ab' : 'ba';
        if (!P[pw.id].ok) { bad('idle', 'IDLE: SOLAR STORM ON THE PATHWAY'); continue; }
        const link = sys.planets[oi].portIn[pw.id];
        if (!link) { bad('blocked', 'BLOCKED: ON ' + sys.planets[oi].name + ' DRAG THE PORT ONTO A ' + AS.BLD[R.proc].name); continue; }
        qp = sys.planets[oi]; q = S.bldById(qp, link.b);
      }
      if (!q || AS.BLD[q.kind].res !== res || AS.BLD[q.kind].role !== 'proc') { bad('blocked', 'BLOCKED: DRAG IT ONTO A ' + AS.BLD[R.proc].name); continue; }
      if (!B[q.id].staffed) { bad('idle', 'IDLE: THE ' + AS.BLD[q.kind].name + ' HAS NO WORKERS'); continue; }
      let flow = Math.min(potential, capLeft[q.id]);
      let limit = flow < potential - 1e-9 ? 'PROCESSOR FULL (UPGRADE IT)' : '';
      if (pw) {
        const k = pw.id + dir, left = pathLeft[k] === undefined ? pathCap : pathLeft[k];
        if (left < flow) { flow = left; limit = 'PATHWAY FULL'; }
        pathLeft[k] = left - flow;
        P[pw.id][dir] += flow;
        P[pw.id].res[dir] = res;
        const po = ports[portKey(pi, pw.id)], pin = ports[portKey(S.otherPlanet(pw, pi), pw.id)];
        po.out += flow; po.outRes = res; pin.in += flow; pin.inRes = res;
      }
      capLeft[q.id] -= flow;
      st.rate = flow;
      B[q.id].input += flow;
      if (flow <= 1e-9) bad('idle', 'IDLE: ' + (limit || 'PROCESSOR FULL (UPGRADE IT)'));
      else if (limit) st.reason = 'WORKING: ' + limit;
      st.dest = q.id; st.destPlanet = sys.planets.indexOf(qp); st.via = pw ? pw.id : null;
    }
    // processors and farms
    let farmWater = 0, farmFood = 0;
    const frac = f ? f.farmFrac : 1;
    sys.planets.forEach(p => {
      for (const b of p.blds) {
        const st = B[b.id], R = AS.BLD[b.kind];
        if (st.role === 'proc') {
          if (!st.staffed) { st.status = 'nocrew'; st.reason = NOCREW; continue; }
          if (st.input <= 1e-9) { st.status = 'idle'; st.reason = 'IDLE: NOTHING ARRIVES. DRAG AN ' + AS.BLD[AS.RES[st.res].ext].name + ' ONTO IT'; continue; }
          const v = st.input * R.yield * S.procBonus(p, b.kind);
          st.output = v; st.rate = st.input;
          out[AS.RES[st.res].out] += v;
        } else if (st.role === 'farm') {
          if (!st.staffed) { st.status = 'nocrew'; st.reason = NOCREW; continue; }
          const w = R.water * S.lvlMult(b), fd = R.food * S.lvlMult(b) * S.procBonus(p, b.kind) * (f ? f.mods.farm : 1);
          st.water = w; st.potential = fd; st.output = fd * frac; st.rate = w * frac;
          farmWater += w; farmFood += fd;
          if (frac <= 1e-6) { st.status = 'idle'; st.reason = 'IDLE: NO WATER. BUILD AN ICE DRILL AND A WATER PLANT, OR BUY WATER'; }
          else if (frac < 0.999) st.reason = 'WORKING AT ' + Math.round(frac * 100) + '%: SHORT OF WATER';
        }
      }
    });
    out.food = farmFood * frac;
    return { B, P, ports, out, storm, farmWater, farmFood, crewNeed: all.length * E.crew };
  };

  /* ---------- military power ---------- */
  const UN = AS.UNITS;
  /** A stack's attack strength and its defence strength, before fuel and directives. */
  S.rawPower = u => (u ? (u.ship || 0) * UN.ship.att + (u.destroyer || 0) * UN.destroyer.att + (u.cannon || 0) * UN.cannon.att : 0);
  S.rawDef = u => (u ? (u.ship || 0) * UN.ship.def + (u.destroyer || 0) * UN.destroyer.def + (u.cannon || 0) * UN.cannon.def : 0);
  S.unitCount = u => (u ? (u.ship || 0) + (u.destroyer || 0) + (u.cannon || 0) : 0);
  S.fuelEff = (run, owner) => (owner >= 0 ? run.factions[owner].fuelEff : 1);
  /** What one raw point of a faction's attack or defence is really worth: fuel times directives. */
  S.attEff = (run, o) => (o >= 0 ? run.factions[o].fuelEff * run.factions[o].mods.att : 1);
  S.defEff = (run, o) => (o >= 0 ? run.factions[o].fuelEff * run.factions[o].mods.def : 1);
  /** Attack strength waiting in a garrison (what could march), and what the same units defend with at home. */
  S.garPower = (run, s) => S.rawPower(s.gar) * S.attEff(run, s.owner);
  S.garDef = (run, s) => S.rawDef(s.gar) * S.defEff(run, s.owner);
  /** Planetary shields: every capital has one until the 18:00 endgame; SHIELD GRID adds more. They never move and never die. */
  S.capitalShield = t => C.game.capitalShield + C.game.shieldGrowth * Math.max(0, Math.floor((Math.min(t, C.game.endgame) - C.game.protect) / 60));
  S.shield = function (run, s) {
    if (s.owner < 0) return 0;
    const m = run.factions[s.owner].mods;
    return (s.capital === s.owner && (run.t < C.game.endgame || m.keepShield) ? S.capitalShield(run.t) : 0) + Math.round(m.shield * S.capitalShield(run.t));
  };
  /** Everything an attacker has to beat: the garrison's defence plus any shield. */
  S.sysPower = (run, s) => S.garDef(run, s) + S.shield(run, s);
  S.armyPower = (run, a) => S.rawPower(a.units) * S.attEff(run, a.owner);
  /** Everything a faction has: garrisons plus armies on the move. */
  S.militaryUnits = function (run, fid) {
    const u = { ship: 0, destroyer: 0, cannon: 0 };
    const add = g => { for (const k of AS.UNIT_KEYS) u[k] += g[k] || 0; };
    for (const s of run.systems) if (s.owner === fid) add(s.gar);
    for (const a of run.armies) if (a.owner === fid) add(a.units);
    return u;
  };
  S.militaryPower = (run, fid) => S.rawPower(S.militaryUnits(run, fid)) * S.attEff(run, fid);
  S.fuelNeed = function (run, fid) { const u = S.militaryUnits(run, fid); let n = 0; for (const k of AS.UNIT_KEYS) n += u[k] * AS.UNITS[k].fuel; return n * run.factions[fid].mods.fuel; };
  /** The survivors of a stack with `power` raw strength left, counted by key ('att' for a winning attacker, 'def'
   *  for a holding defender): the best-fitting mix, preferring the most strength, then the fewest losses in money. */
  S.survivors = function (u, power, key) {
    key = key || 'att';
    const left = Math.floor(Math.max(0, power) + 1e-6);
    let best = { ship: 0, destroyer: 0, cannon: 0 }, bs = -1;
    const [A, B] = UN.cannon[key] >= UN.destroyer[key] ? ['cannon', 'destroyer'] : ['destroyer', 'cannon'];
    const hi = Math.min(u[A] || 0, Math.floor(left / UN[A][key]));
    for (let a = hi; a >= 0 && a > hi - 13; a--) {   // a dozen steps down covers every remainder of the smaller unit
      let r = left - a * UN[A][key];
      const b = Math.min(u[B] || 0, Math.floor(r / UN[B][key])); r -= b * UN[B][key];
      const c = Math.min(u.ship || 0, r); r -= c;
      const score = (left - r) * 1000 + a * UN[A].cost / 100 + b * UN[B].cost / 100;
      if (score > bs) { bs = score; best = { ship: c, destroyer: 0, cannon: 0 }; best[A] = a; best[B] = b; }
    }
    return best;
  };
  /** Use newly arrived fuel to bring a fleet that ran short back to full power. */
  S.refuel = function (f) {
    if (f.fuelEff >= 1 || !(f.fuelNeed > 0)) return;
    const missing = f.fuelNeed * (1 - f.fuelEff), take = Math.min(f.fuel, missing);
    f.fuel -= take; f.stats.fuelUsed += take;
    f.fuelEff = Math.min(1, f.fuelEff + take / f.fuelNeed);
  };

  /** Next cycle for every stock: what comes in, what goes out, and when anything runs dry. */
  S.forecast = function (run, f) {
    const inc = { money: 0, gold: 0, water: 0, food: 0, fuel: 0 };
    let sys = 0, farmW = 0, farmF = 0;
    for (const s of run.systems) {
      if (s.owner !== f.id) continue;
      sys++;
      const fl = S.sysFlow(run, s);
      inc.gold += fl.out.gold; inc.water += fl.out.water; inc.fuel += fl.out.fuel;
      farmW += fl.farmWater; farmF += fl.farmFood;
    }
    inc.money = S.levy(f) * sys;
    const frac = farmW > 0 ? Math.min(1, (f.water + inc.water) / farmW) : 1;
    inc.food = farmF * frac;
    const workers = S.workers(run, f.id), fuelNeed = S.fuelNeed(run, f.id);
    const outc = { money: 0, gold: 0, water: farmW * frac, food: workers * S.eatRate(f), fuel: fuelNeed };
    const res = {}, warn = [];
    for (const k of AS.STOCK_KEYS) {
      const net = inc[k] - outc[k];
      res[k] = { in: Math.round(inc[k] * 10) / 10, out: Math.round(outc[k] * 10) / 10, net: Math.round(net * 10) / 10 };
      if (net < -1e-6 && (k === 'food' || k === 'fuel' || k === 'water')) {
        const cyc = Math.floor(Math.max(0, f[k]) / -net);
        if (cyc <= 3) warn.push({ res: k, cycles: cyc });
      }
    }
    if (farmW > 0 && frac < 1 && !warn.some(w => w.res === 'water')) warn.push({ res: 'water', cycles: 0 });
    res.warn = warn;
    res.workers = workers; res.farmFrac = frac; res.fuelNeed = Math.round(fuelNeed * 100) / 100; res.farmWater = farmW; res.farmFood = farmF;
    res.net = res.money.net;
    return res;
  };

  /* ---------- the cycle ---------- */
  S.cycle = function (run) {
    run.cycleN++;
    for (const k in run.market) run.market[k] += (1 - run.market[k]) * C.market.recover;
    for (const f of run.factions) {
      if (!f.alive) continue;
      const got = { money: 0, gold: 0, water: 0, food: 0, fuel: 0 };
      let sys = 0, farmW = 0, farmF = 0;
      const own = [];
      for (const s of run.systems) {
        if (s.owner !== f.id) continue;
        sys++; own.push(s);
        const fl = S.sysFlow(run, s);
        s.flow = { t: run.t, out: fl.out };
        // deplete the deposits by what was actually extracted
        s.planets.forEach(p => { for (const b of p.blds) { const st = fl.B[b.id]; if (st.role === 'ext' && st.rate > 0) { const d = p.deposits[b.drill.dep]; d.amount = Math.max(0, d.amount - st.rate); } } });
        got.gold += fl.out.gold; got.water += fl.out.water; got.fuel += fl.out.fuel;
        farmW += fl.farmWater; farmF += fl.farmFood;
        if (fl.out.gold + fl.out.water + fl.out.fuel + fl.out.food > 0.5) run.fx.push({ type: 'yield', sys: s.id, owner: f.id, out: fl.out });
      }
      got.money = S.levy(f) * sys;
      f.money += got.money; f.gold += got.gold; f.water += got.water; f.fuel += got.fuel;
      // farms drink water and grow food
      const frac = farmW > 0 ? Math.min(1, f.water / farmW) : 1;
      f.water = Math.max(0, f.water - farmW * frac);
      got.food = farmF * frac;
      f.food += got.food;
      if (farmW > 0 && frac < 1 && f.farmFrac >= 1) run.fx.push({ type: 'nowater', owner: f.id });
      f.farmFrac = frac;
      // Workers first lose output, then leave only after a sustained shortage.
      const workers = own.reduce((a, s) => a + s.workers, 0), eat = workers * S.eatRate(f);
      let fed = 1;
      if (f.food >= eat) f.food -= eat;
      else { fed = eat > 0 ? f.food / eat : 1; f.food = 0; }
      if (fed < 1) {
        f.hungry++;
        let lost = 0;
        if (f.hungry > E.starveAfter) {
          for (const s of own) { const k = Math.min(s.workers, Math.ceil(s.workers * (1 - fed) * E.starve)); s.workers -= k; lost += k; }
          f.stats.starved += lost;
          if (lost) { run.fx.push({ type: 'starve', owner: f.id, n: lost }); S.logMoment(run, f.short + ': ' + lost + ' WORKERS LEFT AFTER SUSTAINED HUNGER', f.id === 0 ? 'bad' : 'info', f.id); }
        }
        if (!lost && f.hungry === 1) run.fx.push({ type: 'hunger', owner: f.id });
      } else {
        f.hungry = 0;
        for (const s of own) s.workers = Math.min(S.crewNeed(s), s.workers + E.regrow);
      }
      // the military burns fuel and fights at the share of it that it gets
      const need = S.fuelNeed(run, f.id), effBefore = f.fuelEff;
      if (need <= 1e-9) f.fuelEff = 1;
      else if (f.fuel >= need) { f.fuel -= need; f.fuelEff = 1; f.stats.fuelUsed += need; }
      else { f.fuelEff = f.fuel / need; f.stats.fuelUsed += f.fuel; f.fuel = 0; }
      f.fuelNeed = need;
      if (f.fuelEff < 1 && effBefore >= 1) run.fx.push({ type: 'lowfuel', owner: f.id, eff: f.fuelEff });
      f.stats.income += got.money; f.stats.goldMade += got.gold; f.stats.waterMade += got.water; f.stats.foodMade += got.food; f.stats.fuelMade += got.fuel;
      f.stats.foodUsed += eat * fed + 0; f.stats.waterUsed += farmW * frac;
      f.lastCycle = { income: Math.round(got.money), got, eat, fed, fuelNeed: need, farmFrac: frac };
    }
  };

  /* ---------- the market: one galaxy-wide price per good, moved by everybody's trades ---------- */
  S.newMarket = () => ({ water: 1, food: 1, fuel: 1 });
  const MK = C.market;
  /** The going rate. Gold is fixed (bar a Gold Rush); the rest is the base price times the market index. */
  S.price = function (run, res) {
    let p = AS.STOCK[res] ? AS.STOCK[res].price : 0;
    if (res === 'gold') { for (const e of run.events.active) if (e.type === 'boom') p *= AS.EVENTS.boom.value; }
    else if (run.market && run.market[res]) p *= run.market[res];
    return p;
  };
  /** What one unit sells for right now. */
  S.sellPrice = (run, res, f) => (res === 'gold' ? S.price(run, res) * (f ? f.mods.gold : 1) : S.price(run, res) * MK.spread);
  /** Total money for a trade: what `qty` would cost to buy (qty > 0) or bring in (qty < 0). The price moves as you trade. */
  S.quote = function (run, f, res, qty) {
    if (res === 'gold') return qty < 0 ? -qty * S.sellPrice(run, res, f) : Infinity;
    const D = MK.depth[res], p = S.price(run, res), n = Math.abs(qty);
    return qty > 0 ? Math.ceil(p * D * (Math.exp(n / D) - 1) - 1e-9) : p * MK.spread * D * (1 - Math.exp(-n / D));
  };
  /** The most units `money` buys at the current price. */
  S.affordable = function (run, res, money) {
    if (res === 'gold' || money <= 0) return 0;
    const D = MK.depth[res];
    let n = Math.floor(D * Math.log(1 + money / (S.price(run, res) * D)));
    while (n > 0 && S.quote(run, null, res, n) > money) n--;
    return n;
  };
  /** qty > 0 buys, qty < 0 sells (whole units). Gold can only be sold. */
  S.trade = function (run, fid, res, qty) {
    const f = run.factions[fid];
    if (AS.MARKET_KEYS.indexOf(res) < 0 || !Number.isFinite(qty)) return { ok: false, reason: 'invalid' };
    qty = Math.trunc(qty);
    if (!qty) return { ok: false, reason: 'invalid' };
    const move = k => { if (res !== 'gold') run.market[res] = U.clamp(run.market[res] * k, MK.lo, MK.hi); };
    if (qty > 0) {
      if (res === 'gold') return { ok: false, reason: 'goldbuy' };
      qty = Math.min(qty, 2000);
      const c = S.quote(run, f, res, qty);
      if (!pay(f, c)) return short(c);
      f[res] += qty;
      move(Math.exp(qty / MK.depth[res]));
      if (res === 'fuel') S.refuel(f);
      run.fx.push({ type: 'trade', owner: fid, res, qty });
      return { ok: true, qty, money: -c };
    }
    const n = Math.min(-qty, Math.floor(f[res] + 1e-9));
    if (n <= 0) return { ok: false, reason: 'nothing' };
    const v = S.quote(run, f, res, -n);
    f[res] -= n; f.money += v; f.stats.sold += v;
    if (res !== 'gold') move(Math.exp(-n / MK.depth[res]));
    run.fx.push({ type: 'trade', owner: fid, res, qty: -n });
    return { ok: true, qty: -n, money: v };
  };
  /** Buys food, water and fuel just before they run out (the player's AUTO-SUPPLY; rivals use it too). */
  S.autoSupply = function (run, f, fc, reserve, caps) {
    const bought = {};
    const topUp = (res, cycles, cap) => {
      const need = Math.ceil(Math.max(0, -fc[res].net * cycles - f[res])), can = S.affordable(run, res, Math.max(0, f.money - reserve) * cap), n = Math.min(need, can);
      if (n >= 1 && S.act(run, f.id, 'trade', { res, qty: n }).ok) bought[res] = n;
    };
    caps = caps || { food: 0.6, fuel: 0.4, water: 0.3 };
    if (fc.food.net < 0 && f.food < -fc.food.net * 3) topUp('food', 5, caps.food);
    if (fc.fuel.net < 0 && (f.fuelEff < 1 || f.fuel < -fc.fuel.net * 3)) topUp('fuel', 5, caps.fuel);
    if (fc.farmWater > 0 && fc.water.net < 0 && f.water < -fc.water.net * 2) topUp('water', 3, caps.water);
    return bought;
  };

  /* ---------- building actions (validated; return {ok, reason}) ---------- */
  function ownSys(run, fid, sysId) { const s = run.systems[sysId]; return s && s.owner === fid ? s : null; }
  function ownPlanet(run, fid, sysId, pi) { const s = ownSys(run, fid, sysId); return s && s.planets[pi] ? [s, s.planets[pi]] : [null, null]; }

  S.placeBuilding = function (run, fid, sysId, pi, slot, kind) {
    const f = run.factions[fid], [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p) return { ok: false, reason: 'notyours' };
    if (!AS.BLD[kind]) return { ok: false, reason: 'invalid' };
    if (!(slot >= 0 && slot < S.slotCount(p, f)) || slot !== Math.floor(slot)) return { ok: false, reason: 'slot' };
    if (S.bldAt(p, slot)) return { ok: false, reason: 'slotused' };
    const c = S.bldCost(kind, f);
    if (!pay(f, c)) return short(c);
    const b = { id: run.nextId++, slot, kind, lvl: 1, drill: null, out: null };
    p.blds.push(b);
    s.workers += E.crew;   // the crew arrives with the building
    run.fx.push({ type: 'build', sys: sysId, owner: fid, planet: pi, bld: b.id, kind });
    return { ok: true, bld: b, cost: c };
  };
  S.drill = function (run, fid, sysId, pi, bldId, path) {
    const f = run.factions[fid], [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p) return { ok: false, reason: 'notyours' };
    const b = S.bldById(p, bldId);
    if (!b) return { ok: false, reason: 'invalid' };
    if (b.drill) return { ok: false, reason: 'drilled' };
    const chk = S.checkDrill(f, p, b, path);
    if (!chk.ok) return chk;
    const c = chk.cost;
    if (!pay(f, c)) return short(c);
    b.drill = { path: path.slice(), dep: chk.dep.id, price: chk.cost };
    run.fx.push({ type: 'drill', sys: sysId, owner: fid, planet: pi, bld: b.id });
    void s;
    return { ok: true, cost: c, dep: chk.dep };
  };
  /** Conveyor. from: {b} extractor or {p} port; to: {b} processor or {p} port. */
  S.connect = function (run, fid, sysId, pi, from, to) {
    const f = run.factions[fid], [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p || !from || !to) return { ok: false, reason: 'notyours' };
    const c = AS.COSTS.conveyor;
    if (from.b !== undefined) {
      const b = S.bldById(p, from.b);
      if (!b || AS.BLD[b.kind].role !== 'ext') return { ok: false, reason: 'fromext' };
      if (!AS.RES[AS.BLD[b.kind].res].proc) return { ok: false, reason: 'direct' };
      if (b.out) return { ok: false, reason: 'connected' };
      if (to.b !== undefined) {
        const q = S.bldById(p, to.b);
        if (!q || AS.BLD[q.kind].role !== 'proc') return { ok: false, reason: 'toproc' };
        if (AS.BLD[q.kind].res !== AS.BLD[b.kind].res) return { ok: false, reason: 'wrongres' };
        if (!pay(f, c)) return short(c);
        b.out = { b: q.id };
      } else if (to.p !== undefined) {
        const pw = S.pathwayById(s, to.p);
        if (!pw || (pw.a !== pi && pw.b !== pi)) return { ok: false, reason: 'noport' };
        if (!pay(f, c)) return short(c);
        b.out = { p: pw.id };
      } else return { ok: false, reason: 'invalid' };
      run.fx.push({ type: 'conveyor', sys: sysId, owner: fid, planet: pi, bld: b.id });
      return { ok: true, cost: c };
    }
    if (from.p !== undefined && to.b !== undefined) {
      const pw = S.pathwayById(s, from.p);
      if (!pw || (pw.a !== pi && pw.b !== pi)) return { ok: false, reason: 'noport' };
      const q = S.bldById(p, to.b);
      if (!q || AS.BLD[q.kind].role !== 'proc') return { ok: false, reason: 'toproc' };
      if (p.portIn[pw.id]) return { ok: false, reason: 'connected' };
      if (!pay(f, c)) return short(c);
      p.portIn[pw.id] = { b: q.id };
      run.fx.push({ type: 'conveyor', sys: sysId, owner: fid, planet: pi, port: pw.id });
      return { ok: true, cost: c };
    }
    return { ok: false, reason: 'invalid' };
  };
  /** Remove the conveyor leaving an extractor, or the one leaving a port. */
  S.disconnect = function (run, fid, sysId, pi, from) {
    const [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p || !from) return { ok: false, reason: 'notyours' };
    if (from.b !== undefined) { const b = S.bldById(p, from.b); if (!b || !b.out) return { ok: false, reason: 'invalid' }; b.out = null; return { ok: true }; }
    if (from.p !== undefined) { if (!p.portIn[from.p]) return { ok: false, reason: 'invalid' }; delete p.portIn[from.p]; return { ok: true }; }
    void s;
    return { ok: false, reason: 'invalid' };
  };
  S.demolish = function (run, fid, sysId, pi, bldId) {
    const f = run.factions[fid], [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p) return { ok: false, reason: 'notyours' };
    const b = S.bldById(p, bldId);
    if (!b) return { ok: false, reason: 'invalid' };
    p.blds = p.blds.filter(x => x !== b);
    for (const x of p.blds) if (x.out && x.out.b === b.id) x.out = null;
    for (const k in p.portIn) if (p.portIn[k].b === b.id) delete p.portIn[k];
    s.workers = Math.min(s.workers, S.crewNeed(s));   // its crew leaves with it
    const back = Math.round(S.bldCost(b.kind, f) * 0.4);
    f.money += back;
    run.fx.push({ type: 'demolish', sys: sysId, owner: fid, planet: pi });
    return { ok: true, refund: back };
  };
  /** Machinery upgrade: level 2 and 3, +50% throughput each. */
  S.upgradeBuilding = function (run, fid, sysId, pi, bldId) {
    const f = run.factions[fid], [s, p] = ownPlanet(run, fid, sysId, pi);
    if (!p) return { ok: false, reason: 'notyours' };
    const b = S.bldById(p, bldId);
    if (!b) return { ok: false, reason: 'invalid' };
    if ((b.lvl || 1) >= C.upgrade.max) return { ok: false, reason: 'maxed' };
    const c = S.upgCost(b.kind, b.lvl || 1, f);
    if (!pay(f, c)) return short(c);
    b.lvl = (b.lvl || 1) + 1;
    f.stats.upgrades++;
    run.fx.push({ type: 'upgrade', sys: sysId, owner: fid, planet: pi, bld: b.id, lvl: b.lvl });
    void s;
    return { ok: true, cost: c, lvl: b.lvl };
  };
  S.openPathway = function (run, fid, sysId, a, b) {
    const f = run.factions[fid], s = ownSys(run, fid, sysId);
    if (!s) return { ok: false, reason: 'notyours' };
    if (a === b || !s.planets[a] || !s.planets[b]) return { ok: false, reason: 'invalid' };
    if (s.pathways.some(pw => (pw.a === a && pw.b === b) || (pw.a === b && pw.b === a))) return { ok: false, reason: 'linked' };
    if (s.pathways.length >= S.pathwaySlots(run, s)) return { ok: false, reason: 'pathways' };
    const c = AS.COSTS.pathway;
    if (!pay(f, c)) return short(c);
    const pw = { id: run.nextId++, a, b };
    s.pathways.push(pw);
    run.fx.push({ type: 'pathway', sys: sysId, owner: fid, pw: pw.id });
    return { ok: true, pathway: pw, cost: c };
  };
  S.closePathway = function (run, fid, sysId, pwId) {
    const f = run.factions[fid], s = ownSys(run, fid, sysId);
    const pw = s && S.pathwayById(s, pwId);
    if (!pw) return { ok: false, reason: 'invalid' };
    s.pathways = s.pathways.filter(x => x !== pw);
    for (const p of s.planets) {
      for (const b of p.blds) if (b.out && b.out.p === pw.id) b.out = null;
      delete p.portIn[pw.id];
    }
    f.money += Math.round(AS.COSTS.pathway * 0.5);
    return { ok: true };
  };

  /* ---------- the military shop ---------- */
  S.unitCost = function (run, kind, f) {
    let c = AS.UNITS[kind].cost * (f ? f.mods.unit : 1);
    for (const e of run.events.active) if (e.type === 'mercs') c *= AS.EVENTS.mercs.price;
    return Math.round(c);
  };
  S.buyUnits = function (run, fid, sysId, kind, n) {
    const f = run.factions[fid], s = ownSys(run, fid, sysId);
    if (!s) return { ok: false, reason: 'notyours' };
    if (!AS.UNITS[kind]) return { ok: false, reason: 'invalid' };
    n = Math.trunc(U.fin(n, 1));
    if (!(n >= 1 && n <= 999)) return { ok: false, reason: 'invalid' };
    const c = S.unitCost(run, kind, f) * n;
    if (!pay(f, c)) return short(c);
    s.gar[kind] += n;
    f.stats.military += c;
    run.fx.push({ type: 'unit', sys: sysId, owner: fid, kind, n });
    return { ok: true, n, cost: c };
  };
  S.buyPrice = function (run, f, sys) { return Math.round((C.buy.base * Math.pow(C.buy.growth, S.ownCount(run, f.id)) + C.buy.perPower * S.rawDef(sys.gar)) * f.mods.buy); };
  /** Governors: an appointed system (or, with sys < 0, every system now and later) builds its own economy each cycle. */
  S.setGovernor = function (run, fid, sysId, on) {
    const f = run.factions[fid];
    if (sysId < 0) { f.govAll = !!on; for (const s of run.systems) if (s.owner === fid) s.gov = !!on; return { ok: true, on: !!on }; }
    const s = ownSys(run, fid, sysId);
    if (!s) return { ok: false, reason: 'notyours' };
    s.gov = !!on;
    if (!on) f.govAll = false;
    return { ok: true, on: !!on };
  };
  S.buySystem = function (run, fid, sysId) {
    const f = run.factions[fid], s = run.systems[sysId];
    if (!s || s.owner !== -1) return { ok: false, reason: 'notneutral' };
    if (!S.neighbours(run, sysId).some(n => run.systems[n].owner === fid)) return { ok: false, reason: 'notadjacent' };
    if (run.coalition && run.coalition.target === fid && run.t < run.coalition.until) return { ok: false, reason: 'sanction' };
    const c = S.buyPrice(run, f, s);
    if (!pay(f, c)) return short(c);
    s.owner = fid; s.gar = { ship: 0, destroyer: 0, cannon: 0 }; s.lastCaptured = run.t; s.gov = !!f.govAll;
    f.stats.bought++;
    run.fx.push({ type: 'bought', sys: sysId, owner: fid });
    S.logMoment(run, f.short + ' BOUGHT ' + s.name, fid === 0 ? 'good' : 'info', fid);
    return { ok: true, cost: c };
  };
})(globalThis.AS = globalThis.AS || {});
