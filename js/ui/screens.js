/* ATLAS SYNDICATE v8 — ui/screens.js
   Every menu screen, drawn in-canvas with the pixel fonts (v4's panel, card and chart code):
   title, new game, the shop (market and military), settings, achievements, how to play, code entry, pause,
   and the end-of-run report. */
(function (AS) {
  'use strict';

  const U = AS.U, S = AS.S, G = AS.G, D = AS.Draw, C = AS.CONFIG, PAL = AS.PALETTE, Act = AS.Act;
  const Sc = AS.Screens = { stack: [] };
  const T = (ctx, s, x, y, col, o) => D.text(ctx, s, x, y, col, o);
  const TS = (ctx, s, x, y, col, align) => D.text(ctx, s, x, y, col, { shadow: false, align });

  Sc.open = function (name, data) {
    if (G.screen) Sc.stack.push(G.screen);
    G.screen = name; G.screenData = data || {}; G.screenT = 0; G.focusField = null;
    if (name === 'code') Sc.field('', 16, v => Sc.startCode(v));
  };
  Sc.replace = function (name, data) { G.screen = null; Sc.stack = []; Sc.open(name, data); };
  Sc.back = function () { G.focusField = null; G.screen = Sc.stack.pop() || null; G.screenT = 0.3; if (!G.screen && G.mode === 'menu') G.screen = 'title'; blurKbd(); };
  Sc.close = function () { G.screen = null; Sc.stack = []; G.focusField = null; blurKbd(); };

  /* ---------- text field (keyboard; a hidden input raises phone keyboards) ---------- */
  Sc.field = function (value, max, onEnter) {
    G.focusField = { value: String(value || ''), max, onEnter };
    const k = document.getElementById('kbd');
    if (k && G.touch) { k.value = G.focusField.value; try { k.focus(); } catch (e) { /* ignore */ } }
  };
  function blurKbd() { const k = typeof document !== 'undefined' && document.getElementById('kbd'); if (k) try { k.blur(); } catch (e) { /* ignore */ } }
  Sc.fieldKey = function (e) {
    const f = G.focusField;
    if (!f) return false;
    if (e.key === 'Enter') { f.onEnter(f.value.trim()); return true; }
    if (e.key === 'Backspace') { f.value = f.value.slice(0, -1); AS.Sfx.play('type'); return true; }
    if (e.key.length === 1 && /[A-Za-z0-9\-]/.test(e.key) && f.value.length < f.max) { f.value += e.key.toUpperCase(); AS.Sfx.play('type'); return true; }
    return e.key !== 'Escape';
  };
  function drawField(ctx, x, y, w) {
    const f = G.focusField, v = f ? f.value : '';
    D.frame(ctx, x, y, w, 15, 0, 12);
    T(ctx, v, x + 5, y + 5, 13);
    if (Math.floor(G.time * 2) % 2 === 0) D.rect(ctx, x + 6 + D.tw(v) + (v ? 1 : 0), y + 4, 4, 7, 13);
    G.btns.push({ x, y, w, h: 15, fn: () => { const k = document.getElementById('kbd'); if (k) try { k.value = v; k.focus(); } catch (e) { /* ignore */ } } });
  }

  /* ---------- shared panel and card ---------- */
  function panel(ctx, w, h, title, sub, noDim) {
    w = Math.min(w, G.W - 8); h = Math.min(h, G.H - 8);
    const k = U.easeOut(U.clamp(G.screenT * 5, 0, 1));
    const x = Math.round(G.W / 2 - w / 2), y = Math.round(G.H / 2 - h / 2 + (1 - k) * 30);
    if (!noDim) D.dim(ctx, 0, 0, G.W, G.H, 0.62);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(x + 4, y + 4, w, h);
    D.plate(ctx, x, y, w, h, 2);
    D.hazard(ctx, x + 1, y + 1, w - 2, 3, 13, 0);
    G.block(x, y, w, h);
    if (title) T(ctx, title, G.W / 2, y + 9, 31, { align: 'center', big: true });
    if (sub) TS(ctx, sub, G.W / 2, y + 20, 6, 'center');
    return { x, y, w, h };
  }
  Sc.panel = panel;
  function backBtn(ctx, p, label) { G.button(ctx, Math.round(G.W / 2 - 40), p.y + p.h - 18, 80, 13, label || 'BACK', () => { AS.Sfx.play('click'); Sc.back(); }, { tip: 'ESC' }); }
  function card(ctx, x, y, w, h, key, title, desc, foot, stripe, fn, i, note) {
    const kk = U.easeOut(U.clamp(G.screenT * 5 - i * 0.15, 0, 1));
    y = Math.round(y + (1 - kk) * 20);
    const hov = G.pointIn(G.mouse, x, y, w, h);
    D.frame(ctx, x, y + 1, w, h, 0, 0);
    D.frame(ctx, x, y, w, h, hov ? 4 : 3, hov ? 13 : 0);
    D.rect(ctx, x + 1, y + 1, 3, h - 2, stripe);
    TS(ctx, key, x + 8, y + 5, 5);
    if (note) TS(ctx, note, x + w - 5, y + 5, stripe, 'right');
    const tl = U.wrapText(title, Math.floor((w - 14) / 6));
    tl.forEach((l, j) => T(ctx, l, x + 8, y + 14 + j * 9, 13, { big: true }));
    const dl = U.wrapText(desc, Math.floor((w - 14) / 4));
    dl.slice(0, 8).forEach((l, j) => TS(ctx, l, x + 8, y + 18 + tl.length * 9 + j * 7, 7));
    if (foot) TS(ctx, foot, x + 8, y + h - 9, 12);
    G.btns.push({ x, y, w, h, fn: () => { AS.Sfx.play('perk'); fn(); }, press: true });
  }

  /* ---------- title ---------- */
  function drawTitle(ctx) {
    const compact = G.W < 620;
    const cx = Math.round(compact ? G.W / 2 : Math.max(142, Math.min(G.W * 0.28, 210)));
    const k = U.easeOut(U.clamp(G.screenT * 2, 0, 1));
    const ly = Math.round(G.H * 0.10 - (1 - k) * 30);
    const sc = G.W >= 640 ? 4 : 3;
    // key art: a living world fills the corner, lit from the upper left, with traffic on its orbit
    if (!compact) {
      const R = Math.round(Math.min(G.H * 0.52, G.W * 0.3)), px = Math.round(G.W * 0.80), py = Math.round(G.H * 0.70 + (1 - k) * 40);
      const orbit = front => {   // a dotted orbit and its freighters, drawn behind and then in front of the globe
        for (let i = 0; i < 260; i++) { const a = i / 260 * U.TAU, z = Math.sin(a); if ((z > 0) !== front || i % 3 === 2) continue; D.rect(ctx, Math.round(px + Math.cos(a) * R * 1.2), Math.round(py + z * R * 0.3 - Math.cos(a) * R * 0.22), 1, 1, front ? 5 : 3); }
        for (let i = 0; i < 4; i++) {
          const a = G.time * 0.09 + i * 1.57, z = Math.sin(a);
          if ((z > 0) !== front) continue;
          AS.Spr.drawFreighter(ctx, Math.round(px + Math.cos(a) * R * 1.2), Math.round(py + z * R * 0.3 - Math.cos(a) * R * 0.22), z > 0, Math.floor(G.time * 2 + i) % 2, [13, 22, 17, 26][i], 2 + i % 2);
        }
      };
      orbit(false);
      ctx.drawImage(AS.Spr.globe(R, G.time), px - R, py - R);
      // thin air on the lit limb
      for (let i = 0; i < 400; i++) { const a = Math.PI * (0.78 + i / 400 * 0.9), d = R + 1 + (i % 2); if (U.bayer(i, i >> 2) < 11) D.rect(ctx, Math.round(px + Math.cos(a) * d), Math.round(py + Math.sin(a) * d), 1, 1, i % 2 ? 24 : 25); }
      orbit(true);
    }
    AS.Font.logo(ctx, 'ATLAS', cx, ly, sc);
    AS.Font.logo(ctx, 'SYNDICATE', cx, ly + 8 * sc + 4, Math.max(2, sc - 1), [7, 7, 6, 6, 5, 5, 4]);
    const ry = ly + 8 * sc + 4 + 8 * Math.max(2, sc - 1) + 6;
    const ruleW = compact ? 180 : 212;
    D.hazard(ctx, Math.round(cx - ruleW / 2), ry, ruleW, 3, 13, G.time * 6);
    TS(ctx, 'BUILD A WORLD. COMMAND A FLEET. TAKE THE GALAXY.', cx, ry + 7, 7, 'center');
    if (G.oldSaveMsg) T(ctx, 'YOUR SAVE FROM AN OLDER VERSION WAS REMOVED', cx, ry + 25, 17, { align: 'center' });
    TS(ctx, 'A 30-MINUTE OFFLINE STRATEGY SESSION.', cx, ry + 15, 5, 'center');
    const save = G.saveInfo;
    const items = [];
    if (save) items.push(['CONTINUE  ' + U.fmtTime(save.run.t), () => AS.Main.resume(save), { primary: true, tip: 'RESUME YOUR LAST GAME.' }]);
    items.push(['NEW GAME', () => Sc.open('newgame', { seed: U.randomSeed() }), { primary: !save, tip: 'A NEW RANDOM GALAXY.' }]);
    items.push(['ENTER CODE', () => Sc.open('code'), { tip: 'PLAY A GALAXY SOMEONE SHARED: SAME SEED AND DIFFICULTY.' }]);
    items.push(['WATCH THE AI PLAY', () => AS.Main.startAttract(0), { tip: 'DEMO MODE: AN AI PLAYS YOUR FACTION.' }]);
    const got = Object.keys(Act.achievements()).length;
    items.push(['ACHIEVEMENTS  ' + got + '/' + AS.ACHIEVEMENTS.length, () => Sc.open('ach'), {}]);
    items.push(['SETTINGS', () => Sc.open('settings'), {}]);
    items.push(['HOW TO PLAY', () => Sc.open('help'), {}]);
    const bw = compact ? 168 : 174, bh = 15, gap = 4;
    let y = Math.max(ry + 29, Math.round(G.H - items.length * (bh + gap) - 19));
    items.forEach(([label, fn, o], i) => {
      const kk = U.easeOut(U.clamp(G.screenT * 4 - i * 0.12, 0, 1));
      G.button(ctx, Math.round(cx - bw / 2 + (1 - kk) * 60), y, bw, bh, label, () => { AS.Sfx.play('click'); fn(); }, Object.assign({ big: true }, o));
      y += bh + gap;
    });
    TS(ctx, 'V' + AS.VERSION, G.W - 6, G.H - 9, 4, 'right');
  }

  /* ---------- new game: difficulty ---------- */
  function drawNewGame(ctx) {
    const d = G.screenData;
    const p = panel(ctx, 440, 132, 'NEW GAME', 'GALAXY SEED ' + d.seed + '  -  CHOOSE A DIFFICULTY');
    const cw = Math.floor((p.w - 24) / 3);
    AS.DIFF_KEYS.forEach((key, i) => {
      const Df = AS.DIFFICULTY[key], x = p.x + 8 + i * (cw + 4);
      card(ctx, x, p.y + 30, cw, 72, '[' + (i + 1) + ']', Df.name, Df.desc, key === 'normal' ? 'RECOMMENDED' : '', [22, 13, 17][i], () => AS.Main.newRun(d.seed, key), i);
    });
    G.button(ctx, p.x + 8, p.y + p.h - 18, 110, 13, 'DIFFERENT GALAXY', () => { AS.Sfx.play('click'); G.screenData = { seed: U.randomSeed() }; }, { tip: 'ROLL ANOTHER SEED.' });
    G.button(ctx, p.x + p.w - 88, p.y + p.h - 18, 80, 13, 'BACK', () => { AS.Sfx.play('click'); Sc.back(); });
  }

  /* ---------- settings ---------- */
  function drawSettings(ctx) {
    const p = panel(ctx, 320, 238, 'SETTINGS');
    const s = G.settings;
    let y = p.y + 26;
    const row = (label, value, fn, tip) => { T(ctx, label, p.x + 14, y + 3, 7, { big: true }); G.button(ctx, p.x + p.w - 114, y, 100, 13, value, () => { AS.Sfx.play('click'); fn(); }, { tip }); y += 16; };
    const vol = (label, key) => {
      T(ctx, label, p.x + 14, y + 3, 7, { big: true });
      const bx = p.x + p.w - 114;
      G.button(ctx, bx, y, 12, 11, '-', () => { s[key] = Math.max(0, Math.round((s[key] - 0.1) * 10) / 10); Act.saveSettings(); AS.Sfx.play('click'); });
      D.bar(ctx, bx + 14, y + 2, 62, 7, s[key], 12);
      G.button(ctx, bx + 78, y, 12, 11, '+', () => { s[key] = Math.min(1, Math.round((s[key] + 0.1) * 10) / 10); Act.saveSettings(); AS.Sfx.play('click'); });
      y += 16;
    };
    row('UI SCALE', s.uiScale + '%' + (G.scale ? '  (X' + G.scale + ')' : ''), () => { const L = G.UI_SCALES; s.uiScale = L[(L.indexOf(s.uiScale) + 1) % L.length]; Act.saveSettings(); G.layout(); }, 'HOW BIG EVERYTHING IS: 100, 125, 150 OR 200%. PIXELS STAY WHOLE, SO EACH STEP ROUNDS TO THE NEAREST WHOLE PIXEL SIZE THAT FITS THIS SCREEN.');
    row('SCREEN SHAKE', s.shake ? 'ON' : 'OFF', () => { s.shake = !s.shake; Act.saveSettings(); });
    row('TIPS', s.tips ? 'ON' : 'OFF', () => { s.tips = !s.tips; s.tipsSet = true; Act.saveSettings(); }, 'HOVER TOOLTIPS ON EVERY ELEMENT.');
    vol('MUSIC VOLUME', 'music');
    vol('EFFECTS VOLUME', 'sfx');
    row('SOUND', s.mute ? 'MUTED' : 'ON', () => { s.mute = !s.mute; Act.saveSettings(); });
    row('TUTORIAL', AS.Store.get('tutorialDone', false) ? 'REPLAY NEXT GAME' : 'ON NEXT GAME', () => { AS.Store.set('tutorialDone', false); G.showToast('THE TUTORIAL WILL RUN IN YOUR NEXT GAME', 13); });
    // saved games: two clicks (DELETE, then CONFIRM within 3 s) so a stray click never wipes a game
    const hasSave = Act.hasSave(), arm = G.delArm && G.time < G.delArm;
    const inGame = G.mode === 'play' && G.run && !G.run.over;
    T(ctx, 'SAVED GAME', p.x + 14, y + 3, 7, { big: true });
    G.button(ctx, p.x + p.w - 114, y, 100, 13, arm ? 'CONFIRM?' : hasSave ? 'DELETE' : 'NONE', () => {
      if (!arm) { G.delArm = G.time + 3; AS.Sfx.play('warning'); return; }
      G.delArm = 0;
      Act.deleteSaves();
      if (inGame) G.run.noSave = true;   // also stop autosaving the game in progress
      AS.Sfx.play('remove');
      G.showToast('SAVED GAME DELETED', 13);
    }, { disabled: !hasSave && !arm, col: arm ? 17 : undefined, tip: 'DELETE YOUR SAVED GAME FROM THIS BROWSER (CLICK TWICE). ' + (inGame ? 'THE GAME IN PROGRESS STOPS AUTOSAVING.' : 'CONTINUE DISAPPEARS FROM THE MENU.') });
    y += 14;
    const resetArm = G.resetArm && G.time < G.resetArm;
    T(ctx, 'FULL RESET', p.x + 14, y + 3, 17, { big: true });
    G.button(ctx, p.x + p.w - 114, y, 100, 13, resetArm ? 'CONFIRM WIPE' : 'RESET ALL DATA', () => {
      if (!resetArm) { G.resetArm = G.time + 3; AS.Sfx.play('warning'); return; }
      Act.resetAllData();
    }, { col: 17, tip: 'WIPES ATLAS SAVES, SETTINGS, ACHIEVEMENTS AND TUTORIAL STATE FROM THIS BROWSER, THEN RELOADS. CLICK TWICE TO CONFIRM.' });
    y += 16;
    backBtn(ctx, p);
  }

  /* ---------- achievements ---------- */
  function drawAch(ctx) {
    const got = Act.achievements();
    const p = panel(ctx, 440, 232, 'ACHIEVEMENTS', Object.keys(got).length + ' OF ' + AS.ACHIEVEMENTS.length + ' UNLOCKED');
    const colW = Math.floor((p.w - 24) / 2);
    AS.ACHIEVEMENTS.forEach((a, i) => {
      const x = p.x + 10 + (i % 2) * (colW + 4), y = p.y + 30 + Math.floor(i / 2) * 20;
      const ok = !!got[a.id];
      D.frame(ctx, x, y, colW, 18, ok ? 20 : 1, ok ? 21 : 3);
      ctx.drawImage(ok ? AS.Spr.icons.star : AS.Spr.icons.lock, x + 4, y + 6);
      T(ctx, a.name, x + 13, y + 3, ok ? 13 : 5);
      TS(ctx, a.desc, x + 13, y + 10, ok ? 7 : 4);
    });
    backBtn(ctx, p);
  }

  /* ---------- how to play ---------- */
  function drawHelp(ctx) {
    const p = panel(ctx, 500, 276, 'HOW TO PLAY');
    const L = [
      ['GOAL', 'ELIMINATE EVERY RIVAL, OR HOLD THE MOST SYSTEMS AT 30:00. LOSE YOUR CAPITAL AND YOU LOSE.'],
      ['VIEWS', 'GALAXY > SYSTEM > PLANET. CLICK YOUR SYSTEM, THEN A PLANET. ESC OR RIGHT-CLICK GOES BACK.'],
      ['BUILD', 'CLICK A + SLOT AND PICK FROM THE LIST. DRAG DOWN TO DRILL, OR PRESS "DRILL FOR ME".'],
      ['GOLD', 'GOLD MINE > GOLD > MONEY. ITS PRICE NEVER FALLS. TURN ON AUTO-SELL TO SKIP THE CLICKS.'],
      ['FOOD', 'ICE DRILL > CONVEYOR > WATER PLANT = WATER. GREENHOUSE OR LIVESTOCK FARM: WATER > FOOD.'],
      ['CREWS', 'EVERY BUILDING BRINGS 2 WORKERS WHO EAT. HUNGER CUTS OUTPUT FIRST, THEN WORKERS LEAVE.'],
      ['FUEL', 'FUEL PUMP > CONVEYOR > REFINERY = FUEL. SHORT OF FUEL, YOUR MILITARY LOSES POWER.'],
      ['UPGRADE', 'CLICK A BUILDING TO UPGRADE IT TO LEVEL 2 OR 3: +50% EACH. MACHINES NEVER WEAR OUT.'],
      ['UNITS', 'SHIPS ARE FAST (1 ATTACK, 1 DEFENCE). DESTROYERS HOLD (5, 8). CANNONS TAKE (12, 5) BUT ARE SLOW.'],
      ['WAR', 'DRAG FROM YOUR SYSTEM ONTO A NEIGHBOUR. ATTACK BEATS DEFENCE IF BIGGER, AND KEEPS THE DIFFERENCE.'],
      ['SHIELDS', 'NO ATTACKS BEFORE 4:00. CAPITAL SHIELDS START AT ' + C.game.capitalShield + ', GROW EVERY MINUTE, AND FALL AT 18:00.'],
      ['ORDERS', 'DIRECTIVES AT 3:00, 9:00 AND 15:00: PICK ONE OF THREE. GOVERNORS BUILD UP SYSTEMS FOR YOU.'],
      ['LEADER', 'WHOEVER HOLDS 35% OF THE GALAXY FACES A COALITION OF EVERYONE ELSE.'],
      ['KEYS', 'SPACE PAUSE  1 2 3 SPEED  ESC BACK  B SHOP  V DIRECTIVE  R RALLY  H HOME  TAB PANEL  WASD PAN  Q/E ZOOM'],
      ['TOUCH', 'TAP = CLICK. DRAG = PAN, DRILL OR CONNECT. PINCH = ZOOM.'],
    ];
    L.forEach(([h, t], i) => { const y = p.y + 25 + i * 15; if (h) T(ctx, h, p.x + 12, y, 12, { big: true }); TS(ctx, t, p.x + 70, y + 1, 7); });
    backBtn(ctx, p);
  }

  /* ---------- code entry ---------- */
  function drawCode(ctx) {
    const p = panel(ctx, 290, 110, 'ENTER CODE', 'A SHARE CODE FROM AN END REPORT, OR A SEED NUMBER');
    drawField(ctx, p.x + 30, p.y + 38, p.w - 60);
    const parsed = U.parseCode(G.focusField ? G.focusField.value : '');
    if (parsed) TS(ctx, 'SEED ' + parsed.seed + ' - ' + AS.DIFFICULTY[parsed.diff].name, G.W / 2, p.y + 60, 13, 'center');
    else if (G.focusField && G.focusField.value) TS(ctx, 'NOT A VALID CODE YET', G.W / 2, p.y + 60, 17, 'center');
    G.button(ctx, p.x + 30, p.y + p.h - 22, 100, 14, 'PLAY', () => Sc.startCode(G.focusField ? G.focusField.value : ''), { primary: !!parsed, disabled: !parsed });
    G.button(ctx, p.x + p.w - 130, p.y + p.h - 22, 100, 14, 'BACK', () => { AS.Sfx.play('click'); Sc.back(); });
  }
  Sc.startCode = function (v) {
    const c = U.parseCode(v);
    if (!c) { AS.Sfx.play('err'); return; }
    AS.Main.newRun(c.seed, c.diff);
  };

  /* ---------- pause ---------- */
  function drawPause(ctx) {
    const run = G.run;
    const p = panel(ctx, 230, 150, 'PAUSED', run ? 'SEED ' + run.seed + ' - ' + AS.DIFFICULTY[run.diff].name : '');
    const items = [
      ['RESUME', () => Sc.close(), { primary: true }],
      ['SETTINGS', () => Sc.open('settings'), {}],
      ['HOW TO PLAY', () => Sc.open('help'), {}],
      ['RESTART THIS GALAXY', () => AS.Main.newRun(run.seed, run.diff), {}],
      ['SAVE AND QUIT TO MENU', () => AS.Main.toMenu(true), {}],
    ];
    items.forEach(([l, fn, o], i) => G.button(ctx, p.x + 30, p.y + 30 + i * 18, p.w - 60, 14, l, () => { AS.Sfx.play('click'); fn(); }, o));
  }

  /* ---------- directives: three cards, pick one; the game waits ---------- */
  function drawDirective(ctx) {
    const run = G.run, f = run && run.factions[0];
    if (!f || !S.directivesDue(run, f)) { Sc.close(); return; }
    const n = f.perks.length, offer = S.directiveOffer(run, f);
    const p = panel(ctx, 470, 168, 'DIRECTIVE ' + (n + 1) + ' OF ' + C.directives.at.length, 'PICK ONE. IT LASTS FOR THE REST OF THE GAME. YOUR RIVALS ARE PICKING TOO.');
    const cw = Math.floor((p.w - 24) / 3), h = p.h - 64;
    offer.forEach((id, i) => {
      const d = AS.DIRECTIVES[id], br = AS.BRANCHES[d.branch], x = p.x + 8 + i * (cw + 4), y = p.y + 32;
      const hov = G.pointIn(G.mouse, x, y, cw, h), icon = AS.HUD.dirIcon(d);
      D.frame(ctx, x, y + 1, cw, h, 0, 0);
      D.frame(ctx, x, y, cw, h, hov ? 4 : 3, hov ? 13 : 0);
      D.rect(ctx, x + 1, y + 1, cw - 2, 10, 2); D.rect(ctx, x + 1, y + 11, cw - 2, 1, br.col);
      TS(ctx, br.name, x + 6, y + 3, br.col); TS(ctx, '[' + (i + 1) + ']', x + cw - 5, y + 3, 5, 'right');
      D.frame(ctx, Math.round(x + cw / 2 - 11), y + 18, 22, 22, 1, br.col);
      ctx.drawImage(icon, 0, 0, icon.width, icon.height, Math.round(x + cw / 2 - icon.width * 1.5), y + 22, icon.width * 3, icon.height * 3);
      U.wrapText(d.name, Math.floor((cw - 8) / 6)).forEach((l, j) => T(ctx, l, x + cw / 2, y + 47 + j * 9, 31, { align: 'center', big: true }));
      const desc = d.chest ? 'RECEIVE $' + S.chestValue(f) + ' RIGHT NOW.' : d.desc;
      U.wrapText(desc, Math.floor((cw - 10) / 4)).forEach((l, j) => TS(ctx, l, x + cw / 2, y + 62 + j * 8, 7, 'center'));
      G.btns.push({ x, y, w: cw, h, fn: () => Act.takeDirective(id), press: true, label: d.name });
    });
    if (f.perks.length) TS(ctx, 'YOU HOLD: ' + f.perks.map(k => AS.DIRECTIVES[k].name).join(', '), p.x + 10, p.y + p.h - 15, 12);
    G.button(ctx, p.x + p.w - 88, p.y + p.h - 20, 80, 13, 'DECIDE LATER', () => { AS.Sfx.play('click'); Sc.close(); }, { big: false, tip: 'ESC. THE CHOICE WAITS FOR YOU, BUT EVERY MINUTE WITHOUT IT IS WASTED.' });
  }

  /* ---------- the shop: market (left) and military (right) ---------- */
  const TREND = m => (m > 1.12 ? ['SCARCE', 17] : m < 0.88 ? ['GLUT', 22] : ['STEADY', 5]);
  const cash = v => '$' + (v >= 10 ? U.fmtNum(v) : String(Math.round(v * 100) / 100));
  function drawShop(ctx) {
    const run = G.run, f = run && run.factions[0];
    if (!f) { Sc.close(); return; }
    if (!(G.shopSys >= 0 && run.systems[G.shopSys] && run.systems[G.shopSys].owner === 0)) G.shopSys = f.capital;
    const p = panel(ctx, Math.min(G.W - 8, 560), Math.min(G.H - 8, 244), 'SHOP', 'YOU HAVE $' + U.fmtInt(f.money) + (G.paused ? '.  THE GAME IS PAUSED.' : '.  TIME KEEPS RUNNING.'));
    const fc = G.forecast || S.forecast(run, f);
    const colW = Math.floor((p.w - 24) / 2), lx = p.x + 8, rx = p.x + 16 + colW;
    const big = colW >= 240, tight = p.h < 240;
    // ---- market ----
    let y = p.y + (tight ? 27 : 30);
    D.rect(ctx, lx, y, colW, 11, 3); T(ctx, 'MARKET', lx + 4, y + 2, 13, { big: true }); TS(ctx, big ? 'PRICES MOVE WITH EVERY TRADE' : 'LIVE PRICES', lx + colW - 4, y + 3, 6, 'right');
    G.tip(lx, y, colW, 11, 'ONE MARKET FOR THE WHOLE GALAXY. SELLING PUSHES A PRICE DOWN, BUYING PUSHES IT UP, FOR YOU AND YOUR RIVALS ALIKE; IT DRIFTS BACK OVER TIME. GOLD ALWAYS SELLS AT ITS FULL PRICE.');
    y += 14;
    const rh = tight ? 37 : 42;
    for (const k of AS.MARKET_KEYS) {
      const st = AS.STOCK[k], have = Math.floor(f[k]), gold = k === 'gold';
      D.frame(ctx, lx, y, colW, rh - 3, 1, 3);
      ctx.drawImage(AS.Spr.goods[k], lx + 4, y + 4);
      T(ctx, st.name, lx + 12, y + 3, st.col, { big: true });
      const net = fc[k].net;
      TS(ctx, 'YOU HAVE ' + have + '  ' + (net >= 0 ? '+' : '') + net + '/CYCLE', lx + 12, y + 13, 6);
      if (gold) {
        const sp = S.sellPrice(run, k, f);
        T(ctx, 'SELLS $' + Math.round(sp * 100) / 100, lx + colW - 4, y + 3, sp > st.price ? 22 : 31, { big: true, align: 'right' });
        TS(ctx, 'FIXED PRICE', lx + colW - 4, y + 13, 5, 'right');
      } else {
        const [tn, tc] = TREND(run.market[k]);
        TS(ctx, 'BUY ' + cash(S.price(run, k)) + '  SELL ' + cash(S.sellPrice(run, k, f)), lx + colW - 4, y + 5, 31, 'right');
        TS(ctx, tn, lx + colW - 4, y + 13, tc, 'right');
        // where the price stands between its lowest and highest
        const bx = lx + colW - 8 - D.tw('STEADY') - 30, pos = U.clamp(Math.log(run.market[k] / C.market.lo) / Math.log(C.market.hi / C.market.lo), 0, 1);
        if (big) { D.rect(ctx, bx, y + 15, 28, 1, 4); D.rect(ctx, bx + 18, y + 14, 1, 3, 5); D.rect(ctx, bx + Math.round(pos * 26), y + 13, 2, 5, tc); }
      }
      G.tip(lx, y, colW, 19, st.name + ': ' + st.use);
      const bw = Math.floor((colW - 14) / 4), by = y + rh - 19;
      const btn = (i, n, label, fn, o) => G.button(ctx, lx + 4 + i * (bw + 2), by, n * bw + (n - 1) * 2, 12, label, fn, Object.assign({ big: false }, o));
      const get = q => S.quote(run, f, k, -Math.min(q, have)), pay = q => S.quote(run, f, k, q);
      if (gold) {
        btn(0, 2, have ? 'SELL ALL  ' + cash(get(have)) : 'NO GOLD', () => Act.trade(k, -have), { disabled: have < 1, primary: have >= 1, tip: 'SELL ' + have + ' GOLD FOR ' + cash(get(have)) + '.' });
        btn(2, 2, 'AUTO-SELL: ' + (G.settings.autoSell ? 'ON' : 'OFF'), () => Act.toggleAutoSell(), { active: G.settings.autoSell, tip: 'SELL ALL YOUR GOLD EVERY CYCLE.' });
      } else {
        btn(0, 1, 'SELL ALL', () => Act.trade(k, -have), { disabled: have < 1, tip: 'SELL ' + have + ' FOR ' + cash(get(have)) + '. SELLING A LOT AT ONCE DRIVES THE PRICE DOWN.' });
        btn(1, 1, 'SELL 25', () => Act.trade(k, -25), { disabled: have < 1, tip: 'SELL UP TO 25 FOR ' + cash(get(25)) + '.' });
        btn(2, 1, 'BUY 25', () => Act.trade(k, 25), { disabled: f.money < pay(25), tip: 'BUY 25 FOR ' + cash(pay(25)) + '.' });
        btn(3, 1, 'BUY 100', () => Act.trade(k, 100), { disabled: f.money < pay(100), tip: 'BUY 100 FOR ' + cash(pay(100)) + '.' });
      }
      y += rh;
    }
    // ---- military ----
    y = p.y + (tight ? 27 : 30);
    const sys = run.systems[G.shopSys], own = run.systems.filter(s => s.owner === 0);
    D.rect(ctx, rx, y, colW, 11, 3); T(ctx, 'MILITARY', rx + 4, y + 2, 17, { big: true });
    const cyc = d => { const i = own.indexOf(sys); G.shopSys = own[(i + d + own.length) % own.length].id; AS.Sfx.play('click'); };
    G.button(ctx, rx + colW - 26, y, 11, 11, '<', () => cyc(-1), { big: false, disabled: own.length < 2, tip: 'PREVIOUS SYSTEM.' });
    G.button(ctx, rx + colW - 13, y, 11, 11, '>', () => cyc(1), { big: false, disabled: own.length < 2, tip: 'NEXT SYSTEM.' });
    TS(ctx, 'FOR ' + sys.name, rx + colW - 30, y + 3, 31, 'right');
    G.tip(rx, y, colW - 28, 11, 'UNITS YOU BUY APPEAR IN ' + sys.name + '. CHANGE IT WITH < >, OR OPEN THE SHOP FROM A SYSTEM.');
    y += 14;
    TS(ctx, sys.name + ': ', rx, y, 6);
    let hx = rx + D.tw(sys.name + ': ');
    const put = (t, c) => { TS(ctx, t, hx, y, c); hx += D.tw(t) + 6; };
    put('DEFENCE ' + Math.round(S.sysPower(run, sys)), 26); put('ATTACK ' + Math.round(S.garPower(run, sys)), 17);
    if (f.fuelEff < 0.999) put('FUEL ' + Math.round(f.fuelEff * 100) + '%!', 17);
    y += 9;
    const uh = tight ? 46 : 50;
    for (const k of AS.UNIT_KEYS) {
      const un = AS.UNITS[k], cost = S.unitCost(run, k, f), max = Math.min(999, Math.floor(f.money / cost));
      D.frame(ctx, rx, y, colW, uh - 3, 1, 3);
      ctx.drawImage(AS.Spr.icons[un.icon], rx + 4, y + 4);
      T(ctx, big ? un.name : un.short.replace(/S$/, ''), rx + 12, y + 3, 31, { big: true });
      T(ctx, '$' + cost, rx + colW - 4, y + 3, cost < un.cost ? 22 : 13, { big: true, align: 'right' });
      // three little bars make the roles comparable at a glance: strength per $100, and speed
      const stat = (i, label, val, frac, col) => { const w3 = Math.floor((colW - 16) / 3), x = rx + 12 + i * w3; TS(ctx, label + ' ' + val, x, y + 13, col); D.rect(ctx, x, y + 20, w3 - 8, 2, 3); D.rect(ctx, x, y + 20, Math.max(1, Math.round((w3 - 8) * U.clamp(frac, 0, 1))), 2, col); };
      stat(0, big ? 'ATTACK' : 'ATK', un.att, un.att / cost * 10, 17); stat(1, big ? 'DEFENCE' : 'DEF', un.def, un.def / cost * 10, 26); stat(2, big ? 'SPEED' : 'SPD', un.role === 'FAST' ? 'FAST' : un.role === 'GUARD' ? 'MED' : 'SLOW', un.speed / 1.6, 13);
      if (big) TS(ctx, sys.gar[k] + ' HERE', rx + 12, y + 25, 5);
      TS(ctx, 'FUEL ' + Math.round(un.fuel * f.mods.fuel * 100) / 100 + '/CYCLE', rx + colW - 4, y + 25, 5, 'right');
      G.tip(rx, y, colW, uh - 18, un.name + ': ' + un.desc + ' THE BARS SHOW HOW MUCH ATTACK AND DEFENCE A DOLLAR BUYS.');
      const bw = Math.floor((colW - 14) / 4), by = y + uh - 17;
      const buy = (i, n, l) => G.button(ctx, rx + 4 + i * (bw + 2), by, bw, 12, l, () => Act.buyUnits(sys.id, k, n), { big: false, disabled: n < 1 || f.money < cost * n, primary: i === 0 && AS.Tutorial && AS.Tutorial.want('units') && f.money >= cost, tip: n < 1 ? 'NOT ENOUGH MONEY.' : n + ' FOR ' + cash(cost * n) + ': +' + n * un.att + ' ATTACK, +' + n * un.def + ' DEFENCE AT ' + sys.name + '.' });
      buy(0, 1, 'BUY 1'); buy(1, 5, 'BUY 5'); buy(2, 25, 'BUY 25'); buy(3, max, max > 0 ? 'MAX ' + max : 'MAX');
      y += uh;
    }
    G.button(ctx, Math.round(G.W / 2 - 40), p.y + p.h - 16, 80, 13, 'CLOSE', () => { AS.Sfx.play('click'); Sc.close(); }, { tip: 'ESC OR B' });
  }

  /* ---------- end-of-run report ---------- */
  function chart(ctx, x, y, w, h, hist, series, label, fmt) {
    D.frame(ctx, x, y, w, h, 1, 3);
    if (hist.length < 2) return;
    const tMax = Math.max(60, hist[hist.length - 1][0]);
    let hi = 1;
    for (const r of hist) for (const [i] of series) hi = Math.max(hi, r[i]);
    const px = t => x + 1 + Math.round(t / tMax * (w - 3)), py = v => y + h - 2 - Math.round(v / hi * (h - 10));
    for (let m = 300; m < tMax; m += 300) D.rect(ctx, px(m), y + h - 3, 1, 2, 4);
    for (const [idx, col] of series) {
      let prev = null;
      for (const r of hist) {
        const X = px(r[0]), Y = py(r[idx]);
        if (prev) { const st = Math.max(1, Math.abs(X - prev[0]), Math.abs(Y - prev[1])); for (let s = 0; s <= st; s++) D.rect(ctx, Math.round(prev[0] + (X - prev[0]) * s / st), Math.round(prev[1] + (Y - prev[1]) * s / st), 1, 1, col); }
        prev = [X, Y];
      }
    }
    TS(ctx, label, x + 3, y + 3, 7);
    TS(ctx, 'PEAK ' + fmt(hi), x + w - 3, y + 3, 5, 'right');
  }
  const ORD = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH'];
  function drawReport(ctx) {
    const d = G.screenData, run = d.run;
    if (!run) { Sc.close(); return; }
    const won = run.winner === 0, f = run.factions[0];
    const st = S.standings(run), place = st.findIndex(x => x.id === 0);
    const p = panel(ctx, 520, 270, won ? 'VICTORY' : f.alive ? 'GAME OVER' : 'DEFEATED', run.overReason + '  -  ' + U.fmtTime(run.endT || run.t));
    const lx = p.x + 10;
    let y = p.y + 30;
    T(ctx, 'RANK ' + ORD[place] + ' OF 6', lx, y, won ? 13 : 7, { big: true }); y += 12;
    const rows = [['SYSTEMS HELD (PEAK)', S.ownCount(run, 0) + ' (' + f.stats.peakSystems + ')'], ['CAPTURED / LOST', f.stats.captured + ' / ' + f.stats.systemsLost], ['BOUGHT', f.stats.bought], ['RIVALS ELIMINATED', f.stats.eliminated],
      ['DEFENCES HELD', f.stats.defended], ['PEAK ATTACK POWER', f.stats.peakPower], ['POWER LOST / DESTROYED', U.fmtNum(f.stats.lost) + ' / ' + U.fmtNum(f.stats.killed)], ['DIRECTIVES', f.perks.length ? f.perks.map(k => AS.DIRECTIVES[k].name.split(' ').pop()).join(', ') : 'NONE'],
      ['MARKET SALES', '$' + U.fmtNum(f.stats.sold)], ['SPENT ON MILITARY', '$' + U.fmtNum(f.stats.military)],
      ['GOLD/FOOD/FUEL MADE', U.fmtNum(f.stats.goldMade) + ' / ' + U.fmtNum(f.stats.foodMade) + ' / ' + U.fmtNum(f.stats.fuelMade)], ['DIFFICULTY', AS.DIFFICULTY[run.diff].name]];
    for (const [l, v] of rows) { TS(ctx, l, lx, y, 6); TS(ctx, v, lx + 160, y, 7, 'right'); y += 8; }
    y += 4;
    const code = U.makeCode(run.seed, run.diff);
    TS(ctx, 'SHARE CODE (SEED AND DIFFICULTY)', lx, y, 5);
    G.button(ctx, lx, y + 7, 160, 14, code, () => {
      try { if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => G.showToast('CODE COPIED', 13), () => G.showToast('CODE: ' + code, 13)); else G.showToast('CODE: ' + code, 13); } catch (e) { G.showToast('CODE: ' + code, 13); }
      AS.Sfx.play('click');
    }, { tip: 'CLICK TO COPY. A FRIEND ENTERS IT UNDER ENTER CODE TO PLAY THE SAME GALAXY.' });
    // charts
    const rx = p.x + 182, cw = p.w - 192;
    chart(ctx, rx, p.y + 28, cw, 62, run.hist, run.factions.map((x, i) => [1 + i, x.col]), 'SYSTEMS HELD PER FACTION', v => v);
    run.factions.forEach((x, i) => { ctx.drawImage(AS.Spr.factionIcon(x.icon, x.col), rx + 4 + i * 28, p.y + 92); TS(ctx, x.id === 0 ? 'YOU' : AS.PERS_NAMES[x.pers].slice(0, 4), rx + 10 + i * 28, p.y + 92, x.alive ? x.col : 4); });
    const half = Math.floor((cw - 4) / 2);
    chart(ctx, rx, p.y + 102, half, 40, run.hist, [[7, 31]], 'YOUR MONEY', v => '$' + v);
    chart(ctx, rx + half + 4, p.y + 102, half, 40, run.hist, [[8, 17]], 'YOUR MILITARY POWER', v => v);
    TS(ctx, 'DECISIVE BATTLES', rx, p.y + 148, 12);
    const dec = run.battleLog.filter(b => b.att >= 0).map(b => Object.assign({ s: b.size + (b.capital ? 200 : 0) + (b.att === 0 || b.def === 0 ? 40 : 0) }, b)).sort((a, b) => b.s - a.s).slice(0, 6).sort((a, b) => a.t - b.t);
    dec.forEach((b, i) => {
      const A = run.factions[b.att], Dn = b.def >= 0 ? run.factions[b.def].short : 'INDEPENDENTS';
      const W = b.winner === b.att ? A.short + ' TOOK ' : (b.def >= 0 ? run.factions[b.def].short : 'INDEPENDENTS') + ' HELD ';
      const txt = W + run.systems[b.sys].name + (b.winner === b.att ? ' FROM ' + Dn : ' VS ' + A.short) + (b.capital && b.winner === b.att ? ' (CAPITAL)' : '') + '  ' + b.att0 + ' VS ' + b.def0;
      TS(ctx, U.fmtTime(b.t), rx + 18, p.y + 157 + i * 8, 5, 'right');
      TS(ctx, txt.slice(0, Math.floor((cw - 24) / 4)), rx + 22, p.y + 157 + i * 8, b.att === 0 || b.def === 0 ? (b.winner === 0 ? 22 : 17) : 7);
    });
    const by = p.y + p.h - 20;
    if (G.attract) { TS(ctx, 'DEMO - RESTARTING SOON', G.W / 2, by + 4, 5, 'center'); return; }
    G.button(ctx, p.x + 10, by, 140, 14, 'PLAY THIS GALAXY AGAIN', () => { AS.Sfx.play('click'); AS.Main.newRun(run.seed, run.diff); }, { primary: true });
    G.button(ctx, p.x + 156, by, 90, 14, 'NEW GAME', () => { AS.Sfx.play('click'); AS.Main.toMenu(false); Sc.open('newgame', { seed: U.randomSeed() }); });
    G.button(ctx, p.x + p.w - 100, by, 90, 14, 'MAIN MENU', () => { AS.Sfx.play('click'); AS.Main.toMenu(false); });
  }

  const DRAW = { title: drawTitle, newgame: drawNewGame, shop: drawShop, directive: drawDirective, settings: drawSettings, ach: drawAch, help: drawHelp, code: drawCode, pause: drawPause, report: drawReport };
  Sc.draw = function (ctx, dt) {
    if (!G.screen) return;
    G.screenT += dt;
    const fn = DRAW[G.screen];
    if (fn) fn(ctx);
  };
  Sc.key = function (e) {
    if (Sc.fieldKey(e)) return true;
    const k = e.key, scr = G.screen;
    if (k === 'Escape') {
      if (scr === 'report' || scr === 'title') return true;
      if (scr === 'pause') { Sc.close(); return true; }
      Sc.back(); return true;
    }
    const n = parseInt(k, 10);
    if (scr === 'shop' && (k === 'u' || k === 'U' || k === 'b' || k === 'B')) { Sc.close(); return true; }
    if (scr === 'directive' && n >= 1 && n <= 3) { const o = S.directiveOffer(G.run, G.run.factions[0]); if (o[n - 1]) Act.takeDirective(o[n - 1]); return true; }
    if (scr === 'newgame' && n >= 1 && n <= 3) { AS.Main.newRun(G.screenData.seed, AS.DIFF_KEYS[n - 1]); return true; }
    if (scr === 'title' && (k === 'Enter' || k === ' ')) { if (G.saveInfo) AS.Main.resume(G.saveInfo); else Sc.open('newgame', { seed: U.randomSeed() }); return true; }
    return false;
  };
})(globalThis.AS = globalThis.AS || {});
