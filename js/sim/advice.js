/* ATLAS SYNDICATE — player-facing priority selector.
   Pure run-state reader shared by HUD, tutorial, and accessibility UI. */
(function (AS) {
  'use strict';
  const S = AS.S, C = AS.CONFIG;
  const has = (systems, kind, drilled) => systems.some(s => s.planets.some(p => p.blds.some(b => b.kind === kind && (!drilled || b.drill))));

  S.nextMove = function (run, fid) {
    fid = fid === undefined ? 0 : fid;
    const f = run && run.factions && run.factions[fid];
    if (!run || !f || !f.alive) return { kind: 'wait', title: 'STANDING BY', text: 'CHOOSE A NEW RUN TO BEGIN.', cta: '', action: 'none' };
    if (run.phase !== 'play') return { kind: 'home', title: 'CHOOSE A HOME', text: 'Pick a flashing arm-tip system. Every home begins on equal terms.', cta: 'CHOOSE HOME', action: 'home' };
    const own = S.ownSystems(run, fid), home = run.systems[f.capital] || own[0];
    const goHome = action => Object.assign({ sys: home && home.id }, action);
    if (S.directivesDue(run, f)) return { kind: 'directive', title: 'DIRECTIVE READY', text: 'Pick one of three standing orders. It lasts for the rest of the game, so choose for the war you plan to fight. The game pauses while you read.', cta: 'CHOOSE A DIRECTIVE', action: 'directive' };
    const warning = (run.warnings || []).find(w => w.kind === 'inc') || (run.warnings || []).find(w => w.kind === 'mass');
    if (warning) return { kind: 'defend', title: 'SECURE THE BORDER', text: warning.text + '. Buy or move power to the threatened system before committing elsewhere.', cta: 'VIEW THREAT', action: 'threat', sys: warning.sys };
    const fc = S.forecast(run, f);
    if (f.hungry > 0 || fc.warn.some(w => w.res === 'food')) return goHome({ kind: 'food', title: 'KEEP CREWS FED', text: 'Food is the immediate risk. Build a greenhouse or buy food now; fed crews restore production.', cta: 'OPEN MARKET', action: 'shop', tab: 'market' });
    if (fc.warn.some(w => w.res === 'water')) return goHome({ kind: 'water', title: 'RESTORE WATER', text: 'Farms need water. Route ice into a water plant, or buy water until the line is running.', cta: 'OPEN HOME', action: 'home' });
    if (f.fuelEff < 0.999 || fc.warn.some(w => w.res === 'fuel')) return goHome({ kind: 'fuel', title: 'FUEL THE FLEET', text: 'Your fleet is fighting below full strength. Build crude-to-fuel production or buy fuel.', cta: 'OPEN MARKET', action: 'shop', tab: 'market' });
    if (!has(own, 'goldmine', true)) return goHome({ kind: 'gold', title: 'START A CASH ENGINE', text: 'Build a gold mine, drill to gold, then sell it. Money funds every later choice.', cta: 'OPEN HOME', action: 'home' });
    if (!has(own, 'water')) return goHome({ kind: 'water', title: 'MAKE WATER', text: 'Build an ice drill and a water plant, then connect them. Water unlocks food security.', cta: 'OPEN HOME', action: 'home' });
    if (!has(own, 'greenhouse') && !has(own, 'livestock')) return goHome({ kind: 'food', title: 'SECURE FOOD', text: 'Use water in a greenhouse or livestock farm. Food keeps every machine staffed.', cta: 'OPEN HOME', action: 'home' });
    if (S.militaryPower(run, fid) < 5) return goHome({ kind: 'fleet', title: 'FIELD A FIRST FLEET', text: 'Buy at least 5 attack power before attacks open. Destroyers hold systems, cannons take them, ships are fast.', cta: 'BUY UNITS', action: 'shop', tab: 'units' });
    const mines = own.reduce((n, s) => n + s.planets.reduce((m, p) => m + p.blds.filter(b => b.kind === 'goldmine' && b.drill).length, 0), 0);
    if (mines < 3 && run.t < 900) return goHome({ kind: 'gold', title: 'GROW YOUR INCOME', text: 'Rivals are building war chests. Each gold mine earns about $14 a cycle: aim for at least three, on any planet with gold.', cta: 'OPEN HOME', action: 'home' });
    if (f.gold >= 20 && !(AS.G && AS.G.settings && AS.G.settings.autoSell)) return goHome({ kind: 'gold', title: 'CASH IN YOUR GOLD', text: 'You are sitting on ' + Math.floor(f.gold) + ' gold. Sell it (or turn on AUTO-SELL in the economy panel) and put the money to work.', cta: 'OPEN MARKET', action: 'shop', tab: 'market' });
    if (own.length >= 3 && !own.some(s => s.gov)) return { kind: 'free', title: 'DELEGATE', text: 'You hold ' + own.length + ' systems. Appoint governors and they will dig, build and upgrade for you every cycle while you run the war.', cta: 'APPOINT GOVERNORS', action: 'governAll' };
    const neutral = own.flatMap(s => S.neighbours(run, s.id).map(id => run.systems[id])).filter(s => s.owner === -1).sort((a, b) => S.sysPower(run, a) - S.sysPower(run, b))[0];
    if (neutral) return { kind: 'expand', title: 'CLAIM THE FRONTIER', text: 'Your first engine is online. Inspect a neighbouring independent system and decide whether to buy or take it.', cta: 'VIEW FRONTIER', action: 'threat', sys: neutral.id };
    if (!has(own, 'refinery')) return goHome({ kind: 'fuel', title: 'PREPARE FOR WAR', text: 'A fuel line keeps your growing fleet at full power. Build a fuel pump and refinery before the next push.', cta: 'OPEN HOME', action: 'home' });
    return goHome({ kind: 'free', title: 'CHOOSE YOUR NEXT EDGE', text: 'Your economy is stable. Upgrade a bottleneck, reinforce a border, or open a new pathway. ' + Math.ceil(Math.max(0, C.game.length - run.t) / 60) + ' minutes remain.', cta: 'OPEN HOME', action: 'home' });
  };
})(globalThis.AS = globalThis.AS || {});
