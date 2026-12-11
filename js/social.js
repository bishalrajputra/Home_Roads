// Home Roads · social world
// Accounts (email + password, or Google), a character (man or woman), status and contact,
// "people you may know" map, meeting other online players in the 3D world, private chat and voice calls.
// Backend: Supabase free plan (auth, database, realtime). Calls: WebRTC peer to peer.
import * as THREE from 'three';
import { SUPABASE_URL, SUPABASE_KEY, GOOGLE_LOGIN } from './social-config.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D2R = Math.PI / 180;
const wait = ms => new Promise(r => setTimeout(r, ms));
const store = { get(k, d) { try { const v = localStorage.getItem('hrs_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hrs_' + k, JSON.stringify(v)); } catch (e) { } } };
function distKm(a, b, c, d) { const x = (d - b) * Math.cos((a + c) / 2 * D2R), y = c - a; return Math.sqrt(x * x + y * y) * 111.32; }
function ago(t) { const s = (Date.now() - new Date(t).getTime()) / 1000; return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; }

/* ================= PANEL UI ================= */
const css = document.createElement('style');
css.textContent = `
.badge{display:inline-block;min-width:18px;padding:0 5px;border-radius:9px;background:#e8251a;color:#fff;font-size:11px;line-height:18px;margin-left:4px}
#soc{position:absolute;top:0;right:0;bottom:0;width:380px;max-width:100vw;z-index:7;background:#0d1117f2;backdrop-filter:blur(10px);border-left:1px solid #ffffff1a;display:flex;flex-direction:column;transform:translateX(105%);transition:transform .3s ease;color:#fff;font:14px/1.45 Inter,system-ui,sans-serif}
#soc.open{transform:none}
#soc header{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid #ffffff14}
#soc header b{flex:1;font:800 20px "Barlow Condensed",Inter;letter-spacing:.05em}
#soc .body{flex:1;overflow:auto;padding:12px 14px}
#soc h4{margin:16px 0 6px;font-size:11px;letter-spacing:.14em;opacity:.7}
#soc input[type=text],#soc input[type=email],#soc input[type=password],#soc textarea{width:100%;box-sizing:border-box;background:#ffffff10;border:1px solid #ffffff24;border-radius:10px;color:#fff;padding:9px 11px;font:14px Inter;margin:4px 0}
#soc label.ck{display:flex;gap:8px;align-items:flex-start;margin:6px 0;font-size:13px;opacity:.92}
#soc .row{display:flex;gap:8px;align-items:center}
#soc .btn{background:#ffffff14;border-radius:10px;padding:8px 12px;min-height:36px;color:#fff;border:0;cursor:pointer;font:600 13px Inter}
#soc .btn.pri{background:#ffd23f;color:#111}#soc .btn.red{background:#e8251a}
#soc .btn:hover{filter:brightness(1.15)}
#soc .tabs{display:flex;gap:4px;margin-bottom:8px}#soc .tabs .btn.on{background:#ffd23f;color:#111}
#soc .person{display:flex;gap:10px;align-items:center;padding:8px;border-radius:12px;background:#ffffff08;margin:6px 0;cursor:pointer}
#soc .person:hover{background:#ffffff12}
#soc .av,#chat .av{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;font-weight:800;flex:none}
#soc .av.male,#chat .av.male{background:#2f6fde}#soc .av.female,#chat .av.female{background:#d6336c}
#soc .dot{width:9px;height:9px;border-radius:50%;background:#22c55e;display:inline-block;margin-right:4px}
#soc .muted{opacity:.65;font-size:12px}
#soc .note{background:#ffd23f1a;border:1px solid #ffd23f55;border-radius:10px;padding:10px;font-size:13px;margin:8px 0}
#soc .err{color:#ff8a80;font-size:13px;min-height:18px}
#pmap{width:100%;height:190px;border-radius:12px;background:#1d2530;display:block;cursor:pointer}
#chat{position:absolute;right:390px;bottom:16px;width:330px;height:430px;max-height:70vh;z-index:7;background:#0d1117f5;border:1px solid #ffffff1f;border-radius:16px;display:flex;flex-direction:column;color:#fff;font:14px Inter}
#chat header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #ffffff14}
#chat .msgs{flex:1;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:6px}
#chat .m{max-width:78%;padding:7px 11px;border-radius:14px;background:#ffffff14;word-wrap:break-word;white-space:pre-wrap}
#chat .m.me{align-self:flex-end;background:#ffd23f;color:#111}
#chat form{display:flex;gap:6px;padding:8px;border-top:1px solid #ffffff14}
#chat input{flex:1;background:#ffffff10;border:1px solid #ffffff24;border-radius:10px;color:#fff;padding:8px 10px;font:14px Inter}
#callbox{position:absolute;left:50%;top:80px;transform:translateX(-50%);z-index:8;background:#0d1117f5;border:1px solid #ffffff2a;border-radius:16px;padding:14px 18px;color:#fff;font:14px Inter;display:flex;gap:12px;align-items:center;box-shadow:0 10px 40px #000a}
#callbox b{font-size:16px}
@media(max-width:820px){#chat{right:8px;left:8px;width:auto;bottom:8px;height:60vh}}
.hidden{display:none!important}`;
document.head.appendChild(css);
const panel = document.createElement('div'); panel.id = 'soc';
panel.innerHTML = `<header><b>PEOPLE</b><button class="btn" id="socX">Close</button></header><div class="body" id="socBody"></div>`;
document.body.appendChild(panel);
const chatEl = document.createElement('div'); chatEl.id = 'chat'; chatEl.className = 'hidden';
chatEl.innerHTML = `<header><div class="av" id="chAv"></div><div style="flex:1"><b id="chName"></b><div class="muted" id="chSub"></div></div><button class="btn" id="chCall" title="Voice call">📞</button><button class="btn" id="chX">✕</button></header><div class="msgs" id="chMsgs"></div><form id="chForm"><input id="chIn" maxlength="1000" placeholder="Write a message…" autocomplete="off"><button class="btn pri">Send</button></form>`;
document.body.appendChild(chatEl);
const callEl = document.createElement('div'); callEl.id = 'callbox'; callEl.className = 'hidden'; document.body.appendChild(callEl);
const audioEl = document.createElement('audio'); audioEl.autoplay = true; document.body.appendChild(audioEl);
['keydown', 'keyup'].forEach(t => [panel, chatEl].forEach(el => el.addEventListener(t, e => { if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') e.stopPropagation(); })));

$('bPeople').onclick = () => { panel.classList.toggle('open'); if (panel.classList.contains('open')) render(); };
$('socX').onclick = () => panel.classList.remove('open');
$('chX').onclick = () => { chatEl.classList.add('hidden'); chatWith = null; };

/* ================= STATE ================= */
let sb = null, me = null, profile = null, tab = 'signin', chatWith = null, unread = store.get('unread', {});
const online = new Map(); // id → {name, gender, status}
const others = new Map(); // id → {mesh, tag, target, last, name}
let HR = null;

function body(html) { $('socBody').innerHTML = html; }
function badge() { const n = Object.values(unread).reduce((a, b) => a + b, 0); $('pBadge').textContent = n; $('pBadge').classList.toggle('hidden', !n); store.set('unread', unread); }

async function boot() {
  while (!window.__HR || !window.supabase) await wait(200);
  HR = window.__HR;
  if (!SUPABASE_URL || !SUPABASE_KEY) { render(); return; }
  sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });
  sb.auth.onAuthStateChange((ev, session) => { const u = session && session.user; if ((u && u.id) !== (me && me.id)) { me = u || null; onUser(); } });
  const { data } = await sb.auth.getSession(); me = data.session ? data.session.user : null; onUser();
  HR.hooks.push(tick);
}
boot();

/* ================= AUTH ================= */
async function onUser() {
  leaveWorld();
  profile = null;
  if (me) {
    const { data } = await sb.from('profiles').select('*').eq('id', me.id).maybeSingle();
    profile = data;
    if (!profile) { const pend = store.get('pending', null); if (pend) { await saveProfile(pend, true); store.set('pending', null); } }
    if (profile) { HR.setChar(profile.gender); joinWorld(); }
  }
  render();
}
async function saveProfile(p, insert) {
  const row = { id: me.id, name: (p.name || 'Player').slice(0, 30), gender: p.gender === 'female' ? 'female' : 'male', status: (p.status || '').slice(0, 140), contact: (p.contact || '').slice(0, 60), share_contact: !!p.share_contact, share_location: !!p.share_location, last_seen: new Date().toISOString() };
  const loc = myLL(); if (loc) { row.lat = +loc[1].toFixed(2); row.lon = +loc[0].toFixed(2); }
  const { data, error } = insert ? await sb.from('profiles').insert(row).select().single() : await sb.from('profiles').update(row).eq('id', me.id).select().single();
  if (error) throw error; profile = data; return data;
}
function myLL() { try { return HR.toLL(HR.S.pos.x, HR.S.pos.z); } catch (e) { return null; } }

function render() {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    body(`<div class="note"><b>The social world is almost ready.</b><br>Accounts, chat and calls switch on as soon as the game owner connects the free database. You can keep driving, walking and flying meanwhile.</div>
    <h4>WHAT YOU WILL BE ABLE TO DO</h4><div class="muted">• Make an account with email or Google<br>• Choose a man or woman character<br>• Share a status and, if you want, your contact<br>• See people you may know on a small map (only if they choose to be shown)<br>• Meet other online players right here in the 3D world<br>• Chat and make voice calls</div>`);
    return;
  }
  if (!me) return renderAuth();
  if (!profile) return renderProfileForm(true);
  renderHome();
}
function renderAuth() {
  const up = tab === 'signup';
  body(`<div class="tabs"><button class="btn ${!up ? 'on' : ''}" id="tIn">Sign in</button><button class="btn ${up ? 'on' : ''}" id="tUp">Create account</button></div>
  ${GOOGLE_LOGIN ? `<button class="btn" id="gBtn" style="width:100%;background:#fff;color:#111">Continue with Google</button><div class="muted" style="text-align:center;margin:8px 0">or with email</div>` : ''}
  ${up ? `<input type="text" id="aName" placeholder="Your name (others will see this)" maxlength="30">` : ''}
  <input type="email" id="aEmail" placeholder="Email" autocomplete="email"><input type="password" id="aPass" placeholder="Password (at least 6 letters)" autocomplete="${up ? 'new-password' : 'current-password'}">
  ${up ? `<div class="row" style="margin:6px 0"><span>My character:</span><label class="ck"><input type="radio" name="g" value="male" checked> Man</label><label class="ck"><input type="radio" name="g" value="female"> Woman</label></div>
  <label class="ck"><input type="checkbox" id="aLoc"> Show me on the "People you may know" map (only your area, about 1 km, never your exact spot)</label>` : ''}
  <div class="err" id="aErr"></div><button class="btn pri" id="aGo" style="width:100%">${up ? 'Create account' : 'Sign in'}</button>
  ${!up ? `<div style="margin-top:10px"><a href="#" id="aForgot" style="color:#ffd23f;font-size:13px">Forgot password?</a></div>` : ''}`);
  $('tIn').onclick = () => { tab = 'signin'; render(); }; $('tUp').onclick = () => { tab = 'signup'; render(); };
  if ($('gBtn')) $('gBtn').onclick = () => sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.href.split('#')[0] + location.hash } });
  if ($('aForgot')) $('aForgot').onclick = async e => { e.preventDefault(); const em = $('aEmail').value.trim(); if (!em) { $('aErr').textContent = 'Type your email first.'; return; } const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.href.split('#')[0] }); $('aErr').textContent = error ? error.message : 'Check your email for a reset link.'; };
  $('aGo').onclick = async () => {
    const em = $('aEmail').value.trim(), pw = $('aPass').value; $('aErr').textContent = '';
    if (!em || pw.length < 6) { $('aErr').textContent = 'Enter your email and a password of at least 6 letters.'; return; }
    $('aGo').disabled = true;
    try {
      if (up) {
        const name = $('aName').value.trim(); if (!name) throw new Error('Please type your name.');
        const pend = { name, gender: document.querySelector('input[name=g]:checked').value, share_location: $('aLoc').checked };
        store.set('pending', pend);
        const { data, error } = await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: location.href.split('#')[0] } });
        if (error) throw error;
        if (!data.session) { $('aErr').style.color = '#9be7a0'; $('aErr').textContent = 'Almost done! Open the email we sent you, then come back and sign in.'; }
      } else { const { error } = await sb.auth.signInWithPassword({ email: em, password: pw }); if (error) throw error; }
    } catch (e) { $('aErr').style.color = ''; $('aErr').textContent = e.message || String(e); }
    $('aGo').disabled = false;
  };
}
function renderProfileForm(first) {
  const p = profile || store.get('pending', {}) || {};
  body(`${first ? '<div class="note">Welcome! Finish your profile to enter the world.</div>' : ''}
  <h4>MY NAME</h4><input type="text" id="pName" maxlength="30" value="${esc(p.name || (me.user_metadata && me.user_metadata.full_name) || '')}">
  <h4>MY CHARACTER</h4><div class="row"><label class="ck"><input type="radio" name="pg" value="male" ${p.gender !== 'female' ? 'checked' : ''}> Man</label><label class="ck"><input type="radio" name="pg" value="female" ${p.gender === 'female' ? 'checked' : ''}> Woman</label></div>
  <h4>MY STATUS</h4><input type="text" id="pStatus" maxlength="140" placeholder="What are you up to?" value="${esc(p.status || '')}">
  <h4>MY CONTACT (phone, Instagram…)</h4><input type="text" id="pContact" maxlength="60" placeholder="Optional" value="${esc(p.contact || '')}">
  <label class="ck"><input type="checkbox" id="pShareC" ${p.share_contact ? 'checked' : ''}> Let other players see my contact</label>
  <label class="ck"><input type="checkbox" id="pShareL" ${p.share_location ? 'checked' : ''}> Show me on the "People you may know" map (about 1 km, never your exact spot)</label>
  <div class="err" id="pErr"></div><div class="row"><button class="btn pri" id="pSave">${first ? 'Enter the world' : 'Save'}</button>${first ? '' : '<button class="btn" id="pBack">Back</button>'}</div>`);
  if ($('pBack')) $('pBack').onclick = renderHome;
  $('pSave').onclick = async () => {
    const v = { name: $('pName').value.trim(), gender: document.querySelector('input[name=pg]:checked').value, status: $('pStatus').value.trim(), contact: $('pContact').value.trim(), share_contact: $('pShareC').checked, share_location: $('pShareL').checked };
    if (!v.name) { $('pErr').textContent = 'Please type your name.'; return; }
    try { const was = !!profile; await saveProfile(v, !was); HR.setChar(profile.gender); if (!was) joinWorld(); else announce(); renderHome(); HR.tip('Profile saved.'); } catch (e) { $('pErr').textContent = e.message; }
  };
}

/* ================= HOME: me, nearby, people you may know, contacts, chats ================= */
let pmapZ = 12, pmapPeople = [], selPerson = null;
async function renderHome() {
  const ghost = store.get('ghost', false);
  body(`<div class="person" style="cursor:default"><div class="av ${profile.gender}">${esc(profile.name[0] || '?').toUpperCase()}</div><div style="flex:1"><b>${esc(profile.name)}</b><div class="muted">${esc(profile.status || 'No status yet')}</div></div><button class="btn" id="hEdit">Edit</button></div>
  <label class="ck"><input type="checkbox" id="hGhost" ${ghost ? 'checked' : ''}> Hide me in the 3D world (invisible mode)</label>
  <label class="ck"><input type="checkbox" id="hLoc" ${profile.share_location ? 'checked' : ''}> Show me on the people map (about 1 km)</label>
  <h4>ONLINE NEAR YOU</h4><div id="hNear"><div class="muted">Looking…</div></div>
  <h4>PEOPLE YOU MAY KNOW</h4><canvas id="pmap" width="704" height="380"></canvas><div class="row" style="margin:6px 0"><button class="btn" id="zIn">＋</button><button class="btn" id="zOut">－</button><input type="text" id="hFind" placeholder="Find by name" style="flex:1"></div>
  <div id="hSel"></div><div id="hMay"><div class="muted">Loading…</div></div>
  <h4>MY CONTACTS</h4><div id="hCon"><div class="muted">Loading…</div></div>
  <h4>CHATS</h4><div id="hChats"><div class="muted">Loading…</div></div>
  <div style="margin-top:18px" class="row"><button class="btn" id="hOut">Sign out</button></div>
  <div class="muted" style="margin-top:10px">Only your name, character and status are public. Your contact and map area show only if you turn them on. Block anyone from their card.</div>`);
  $('hEdit').onclick = () => renderProfileForm(false);
  $('hOut').onclick = async () => { await sb.auth.signOut(); };
  $('hGhost').onchange = e => { store.set('ghost', e.target.checked); HR.tip(e.target.checked ? 'You are invisible in the world now.' : 'Other players can see you in the world now.'); };
  $('hLoc').onchange = async e => { try { await saveProfile({ ...profile, share_location: e.target.checked }); } catch (er) { } };
  $('zIn').onclick = () => { pmapZ = Math.min(14, pmapZ + 1); drawPmap(); }; $('zOut').onclick = () => { pmapZ = Math.max(2, pmapZ - 1); drawPmap(); };
  $('pmap').onclick = e => { const r = e.target.getBoundingClientRect(), x = (e.clientX - r.left) * e.target.width / r.width, y = (e.clientY - r.top) * e.target.height / r.height; let best = null, bd = 30; for (const p of pmapPeople) if (p._px) { const d = Math.hypot(p._px[0] - x, p._px[1] - y); if (d < bd) { bd = d; best = p; } } if (best) showPerson(best); };
  $('hFind').onkeydown = async e => { e.stopPropagation(); if (e.key !== 'Enter') return; const q = e.target.value.trim(); if (!q) return; const { data } = await sb.from('public_profiles').select('*').ilike('name', '%' + q.replace(/[%_]/g, '') + '%').neq('id', me.id).limit(20); $('hMay').innerHTML = (data || []).map(personRow).join('') || '<div class="muted">Nobody found.</div>'; wireRows($('hMay'), data || []); };
  renderNear(); loadMay(); loadContacts(); loadChats();
}
function personRow(p) {
  const on = online.has(p.id), ll = myLL(), d = p.lat != null && ll ? distKm(ll[1], ll[0], p.lat, p.lon) : null;
  return `<div class="person" data-id="${p.id}"><div class="av ${p.gender}">${esc((p.name || '?')[0]).toUpperCase()}</div><div style="flex:1;min-width:0"><b>${on ? '<span class="dot"></span>' : ''}${esc(p.name)}</b><div class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.status || '')}${d != null ? (p.status ? ' · ' : '') + (d < 1 ? 'under 1 km' : d.toFixed(d < 10 ? 1 : 0) + ' km') : ''}</div></div>${unread[p.id] ? `<span class="badge">${unread[p.id]}</span>` : ''}</div>`;
}
function wireRows(el, list) { el.querySelectorAll('.person[data-id]').forEach(r => r.onclick = () => { const p = list.find(x => x.id === r.dataset.id); if (p) showPerson(p); }); }
function renderNear() {
  const el = $('hNear'); if (!el) return; const list = [...others.entries()].filter(([id]) => id !== me.id).map(([id, o]) => ({ id, name: o.name, gender: o.gender, status: o.status }));
  el.innerHTML = list.length ? list.map(personRow).join('') : '<div class="muted">Nobody else is online close to you right now. Invite a friend to this place!</div>'; wireRows(el, list);
}
async function loadMay() {
  const ll = myLL(); let q = sb.from('public_profiles').select('*').neq('id', me.id).order('last_seen', { ascending: false }).limit(60);
  if (ll) q = q.gte('lat', ll[1] - 3).lte('lat', ll[1] + 3).gte('lon', ll[0] - 3).lte('lon', ll[0] + 3);
  const { data } = await q; pmapPeople = data || [];
  if (ll) pmapPeople.sort((a, b) => distKm(ll[1], ll[0], a.lat, a.lon) - distKm(ll[1], ll[0], b.lat, b.lon));
  const el = $('hMay'); if (!el) return; el.innerHTML = pmapPeople.length ? pmapPeople.slice(0, 25).map(personRow).join('') : '<div class="muted">No one has shared their area near here yet.</div>'; wireRows(el, pmapPeople); drawPmap();
}
const tileCache = new Map();
function tileImg(z, x, y) { const k = z + '/' + x + '/' + y; let im = tileCache.get(k); if (!im) { im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => drawPmap(); im.src = `https://a.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`; tileCache.set(k, im); } return im; }
function drawPmap() {
  const c = $('pmap'); if (!c) return; const g = c.getContext('2d'), W = c.width, H = c.height, ll = myLL() || [85.32, 27.7], z = pmapZ, n = 2 ** z;
  const px = (lon, lat) => { const s = Math.sin(lat * D2R); return [(lon + 180) / 360 * n * 256, (.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256]; };
  const [cx, cy] = px(ll[0], ll[1]); g.fillStyle = '#dfe6ec'; g.fillRect(0, 0, W, H);
  for (let tx = Math.floor((cx - W / 2) / 256); tx <= Math.floor((cx + W / 2) / 256); tx++) for (let ty = Math.floor((cy - H / 2) / 256); ty <= Math.floor((cy + H / 2) / 256); ty++) { if (ty < 0 || ty >= n) continue; const im = tileImg(z, ((tx % n) + n) % n, ty); if (im.complete && im.naturalWidth) g.drawImage(im, tx * 256 - cx + W / 2, ty * 256 - cy + H / 2); }
  for (const p of pmapPeople) { if (p.lat == null) { p._px = null; continue; } const [x, y] = px(p.lon, p.lat); const sx = x - cx + W / 2, sy = y - cy + H / 2; p._px = [sx, sy]; g.fillStyle = p.gender === 'female' ? '#d6336c' : '#2f6fde'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(sx, sy, online.has(p.id) ? 11 : 8, 0, 7); g.fill(); g.stroke(); if (online.has(p.id)) { g.fillStyle = '#22c55e'; g.beginPath(); g.arc(sx + 8, sy - 8, 5, 0, 7); g.fill(); } }
  g.fillStyle = '#ffd23f'; g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, H / 2 - 12); g.lineTo(W / 2 + 9, H / 2 + 9); g.lineTo(W / 2 - 9, H / 2 + 9); g.closePath(); g.stroke(); g.fill();
  g.fillStyle = '#000a'; g.fillRect(0, H - 26, 330, 26); g.fillStyle = '#fff'; g.font = '600 15px Inter'; g.fillText('Living people here · You may know them', 10, H - 8);
}
async function showPerson(p) {
  selPerson = p; const el = $('hSel'); if (!el) return;
  const { data: c } = await sb.from('contacts').select('other').eq('owner', me.id).eq('other', p.id).maybeSingle();
  el.innerHTML = `<div class="person" style="cursor:default;flex-wrap:wrap;background:#ffd23f14;border:1px solid #ffd23f44"><div class="av ${p.gender}">${esc((p.name || '?')[0]).toUpperCase()}</div><div style="flex:1"><b>${online.has(p.id) ? '<span class="dot"></span>' : ''}${esc(p.name)}</b><div class="muted">${esc(p.status || '')}</div>${p.contact ? `<div class="muted">Contact: ${esc(p.contact)}</div>` : ''}<div class="muted">${online.has(p.id) ? 'Online now' : 'Last seen ' + ago(p.last_seen)}</div></div>
  <div class="row" style="width:100%;margin-top:6px;flex-wrap:wrap"><button class="btn pri" id="sChat">Chat</button><button class="btn" id="sCall" ${online.has(p.id) ? '' : 'disabled title="They are offline"'}>Call</button><button class="btn" id="sAdd">${c ? 'Saved ✓' : 'Add contact'}</button><button class="btn" id="sGo" ${others.has(p.id) ? '' : 'disabled'}>Go to them</button><button class="btn red" id="sBlock">Block</button></div></div>`;
  $('sChat').onclick = () => openChat(p); $('sCall').onclick = () => startCall(p);
  $('sAdd').onclick = async () => { if (c) return; await sb.from('contacts').insert({ owner: me.id, other: p.id }); $('sAdd').textContent = 'Saved ✓'; loadContacts(); };
  $('sGo').onclick = () => { const o = others.get(p.id); if (o) { HR.S.pos.x = o.target.x + 3; HR.S.pos.z = o.target.z + 3; HR.tip('You are next to ' + p.name + '.'); } };
  $('sBlock').onclick = async () => { await sb.from('blocks').upsert({ owner: me.id, other: p.id }); blocked.add(p.id); removeOther(p.id); el.innerHTML = '<div class="muted">Blocked. They cannot message you or see you in the world.</div>'; };
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
async function loadContacts() {
  const { data } = await sb.from('contacts').select('other').eq('owner', me.id); const ids = (data || []).map(r => r.other); const el = $('hCon'); if (!el) return;
  if (!ids.length) { el.innerHTML = '<div class="muted">No contacts yet. Open someone\'s card and press "Add contact".</div>'; return; }
  const { data: ps } = await sb.from('public_profiles').select('*').in('id', ids); el.innerHTML = (ps || []).map(personRow).join(''); wireRows(el, ps || []);
}
async function loadChats() {
  const { data } = await sb.from('messages').select('from_id,to_id,created_at').or(`from_id.eq.${me.id},to_id.eq.${me.id}`).order('created_at', { ascending: false }).limit(200);
  const ids = []; for (const m of data || []) { const o = m.from_id === me.id ? m.to_id : m.from_id; if (!ids.includes(o)) ids.push(o); }
  const el = $('hChats'); if (!el) return; if (!ids.length) { el.innerHTML = '<div class="muted">No chats yet.</div>'; return; }
  const { data: ps } = await sb.from('public_profiles').select('*').in('id', ids.slice(0, 30)); const list = ids.map(i => (ps || []).find(p => p.id === i)).filter(Boolean);
  el.innerHTML = list.map(personRow).join(''); el.querySelectorAll('.person[data-id]').forEach(r => r.onclick = () => openChat(list.find(x => x.id === r.dataset.id)));
}

/* ================= CHAT ================= */
const blocked = new Set();
async function openChat(p) {
  chatWith = p; unread[p.id] = 0; badge(); chatEl.classList.remove('hidden');
  $('chAv').className = 'av ' + p.gender; $('chAv').textContent = (p.name || '?')[0].toUpperCase(); $('chName').textContent = p.name; $('chSub').textContent = online.has(p.id) ? 'Online' : 'Offline · they will see it later';
  $('chMsgs').innerHTML = '<div class="muted">Loading…</div>';
  const { data } = await sb.from('messages').select('*').or(`and(from_id.eq.${me.id},to_id.eq.${p.id}),and(from_id.eq.${p.id},to_id.eq.${me.id})`).order('created_at', { ascending: false }).limit(80);
  $('chMsgs').innerHTML = ''; (data || []).reverse().forEach(addMsg); $('chIn').focus();
}
function addMsg(m) { const d = document.createElement('div'); d.className = 'm' + (m.from_id === me.id ? ' me' : ''); d.textContent = m.body; d.title = new Date(m.created_at).toLocaleString(); $('chMsgs').appendChild(d); $('chMsgs').scrollTop = 1e9; }
$('chForm').onsubmit = async e => {
  e.preventDefault(); const t = $('chIn').value.trim(); if (!t || !chatWith) return; $('chIn').value = '';
  const { data, error } = await sb.from('messages').insert({ from_id: me.id, to_id: chatWith.id, body: t.slice(0, 1000) }).select().single();
  if (error) { HR.tip('Message not sent: ' + error.message); return; } addMsg(data);
};
$('chCall').onclick = () => chatWith && startCall(chatWith);
function onMessage(m) {
  if (m.to_id !== me.id || blocked.has(m.from_id)) return;
  if (chatWith && chatWith.id === m.from_id && !chatEl.classList.contains('hidden')) { addMsg(m); return; }
  unread[m.from_id] = (unread[m.from_id] || 0) + 1; badge();
  const n = online.get(m.from_id); HR.tip('💬 ' + (n ? n.name : 'New message') + ': ' + m.body.slice(0, 60), 4000);
}

/* ================= WORLD: online presence, other players in 3D ================= */
let chOnline = null, chInbox = null, chMsgs = null, areaChans = new Map(), myCells = '', lastSend = 0, lastSeenT = 0;
function cellOf(lat, lon) { return Math.floor(lat / .02) + '_' + Math.floor(lon / .02); }
function joinWorld() {
  if (!profile) return;
  sb.from('blocks').select('other').eq('owner', me.id).then(({ data }) => (data || []).forEach(r => blocked.add(r.other)));
  chOnline = sb.channel('online', { config: { presence: { key: me.id } } });
  chOnline.on('presence', { event: 'sync' }, () => { online.clear(); const st = chOnline.presenceState(); for (const id in st) { const p = st[id][0]; if (p && !blocked.has(id)) online.set(id, p); } if (panel.classList.contains('open') && $('hNear')) renderNear(); });
  chOnline.subscribe(s => { if (s === 'SUBSCRIBED') announce(); });
  chInbox = sb.channel('inbox:' + me.id); chInbox.on('broadcast', { event: 'sig' }, ({ payload }) => onSignal(payload)); chInbox.subscribe();
  chMsgs = sb.channel('msgs:' + me.id).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'to_id=eq.' + me.id }, ev => onMessage(ev.new)).subscribe();
  badge();
}
function announce() { if (chOnline && profile) chOnline.track({ name: profile.name, gender: profile.gender, status: profile.status || '' }); }
function leaveWorld() { [chOnline, chInbox, chMsgs, ...areaChans.values()].forEach(c => c && sb && sb.removeChannel(c)); chOnline = chInbox = chMsgs = null; areaChans.clear(); myCells = ''; online.clear(); for (const id of [...others.keys()]) removeOther(id); }
function updateAreas(lat, lon) {
  const cs = []; const ci = Math.floor(lat / .02), cj = Math.floor(lon / .02); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) cs.push((ci + a) + '_' + (cj + b));
  const key = cs.join(','); if (key === myCells) return; myCells = key;
  for (const [k, ch] of areaChans) if (!cs.includes(k)) { sb.removeChannel(ch); areaChans.delete(k); }
  for (const k of cs) if (!areaChans.has(k)) { const ch = sb.channel('area:' + k, { config: { broadcast: { self: false } } }); ch.on('broadcast', { event: 'pos' }, ({ payload }) => onPos(payload)); ch.subscribe(); areaChans.set(k, ch); }
}
function tick(dt) {
  if (!me || !profile || !chOnline) return;
  const S = HR.S, ll = HR.toLL(S.pos.x, S.pos.z); updateAreas(ll[1], ll[0]);
  const now = performance.now();
  if (!store.get('ghost', false) && now - lastSend > 300) {
    lastSend = now; const ch = areaChans.get(cellOf(ll[1], ll[0]));
    if (ch) ch.send({ type: 'broadcast', event: 'pos', payload: { id: me.id, name: profile.name, gender: profile.gender, status: profile.status || '', lat: ll[1], lon: ll[0], y: S.y, h: S.heading, walk: !!S.walk, veh: S.veh, v: S.speed } });
  }
  if (now - lastSeenT > 60000) { lastSeenT = now; const row = { last_seen: new Date().toISOString() }; if (profile.share_location) { row.lat = +ll[1].toFixed(2); row.lon = +ll[0].toFixed(2); } sb.from('profiles').update(row).eq('id', me.id).then(() => { }); }
  // move other players smoothly
  for (const [id, o] of others) {
    if (now - o.last > 12000) { removeOther(id); continue; }
    const m = o.mesh; m.position.x += (o.target.x - m.position.x) * Math.min(1, dt * 6); m.position.z += (o.target.z - m.position.z) * Math.min(1, dt * 6); m.position.y += (o.target.y - m.position.y) * Math.min(1, dt * 6);
    const dh = ((o.target.h - o.h + 540) % 360) - 180; o.h += dh * Math.min(1, dt * 6); m.rotation.y = -o.h * D2R;
    if (m.parts && m.parts.legL) { o.stride = (o.stride || 0) + dt * Math.abs(o.v) * 3.4; const a = Math.sin(o.stride) * Math.min(.7, Math.abs(o.v) * .28); m.parts.legL.rotation.x = a; m.parts.legR.rotation.x = -a; m.parts.armL.rotation.x = -a * .8; m.parts.armR.rotation.x = a * .8; }
    if (m.parts && m.parts.wheels) m.parts.wheels.forEach(w => w.parts && w.parts.spin && (w.parts.spin.rotation.x -= o.v * dt / .36));
  }
}
function onPos(p) {
  if (!p || !p.id || p.id === (me && me.id) || blocked.has(p.id)) return;
  const [x, z] = HR.toW(p.lon, p.lat); let o = others.get(p.id);
  const kind = p.walk ? 'walk:' + p.gender : p.veh;
  if (o && o.kind !== kind) { removeOther(p.id); o = null; }
  if (!o) {
    const mesh = p.walk ? HR.makeHuman(p.gender) : p.veh === 'bike' ? HR.makeBike() : HR.makeCar(p.gender === 'female' ? 0xd6336c : 0x2f6fde, true);
    mesh.position.set(x, p.y || 0, z); HR.scene.add(mesh);
    const tag = nameTag(p.name, p.status); tag.position.y = p.walk ? 2.4 : 2.6; mesh.add(tag);
    o = { mesh, tag, kind, h: p.h, name: p.name, gender: p.gender, status: p.status, target: { x, z, y: p.y || 0, h: p.h }, last: 0, v: 0 }; others.set(p.id, o);
    if (panel.classList.contains('open') && $('hNear')) renderNear();
    HR.tip(`${p.name} is nearby! Open People to say hi.`, 3000);
  }
  o.target = { x, z, y: p.y || 0, h: p.h || 0 }; o.v = p.v || 0; o.last = performance.now();
  if (o.status !== p.status || o.name !== p.name) { o.mesh.remove(o.tag); o.tag = nameTag(p.name, p.status); o.tag.position.y = p.walk ? 2.4 : 2.6; o.mesh.add(o.tag); o.status = p.status; o.name = p.name; }
}
function removeOther(id) { const o = others.get(id); if (!o) return; HR.scene.remove(o.mesh); others.delete(id); if (panel.classList.contains('open') && $('hNear')) renderNear(); }
function nameTag(name, status) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 140; const g = c.getContext('2d');
  g.font = '800 44px Inter, sans-serif'; const w1 = g.measureText(name).width; g.font = '500 30px Inter, sans-serif'; const st = (status || '').slice(0, 34); const w2 = st ? g.measureText(st).width : 0; const w = Math.min(500, Math.max(w1, w2) + 40);
  g.fillStyle = '#0d1117d0'; g.beginPath(); g.roundRect((512 - w) / 2, st ? 4 : 40, w, st ? 128 : 70, 22); g.fill();
  g.fillStyle = '#ffd23f'; g.font = '800 44px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(name, 256, st ? 52 : 90);
  if (st) { g.fillStyle = '#fff'; g.font = '500 30px Inter, sans-serif'; g.fillText(st, 256, 106); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(3.2, .875, 1); s.renderOrder = 10; return s;
}

/* ================= VOICE CALLS (WebRTC, peer to peer) ================= */
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
let call = null; // {peer, pc, stream, state, pend:[]}
const outCh = new Map();
function sendSig(to, payload) {
  const msg = { type: 'broadcast', event: 'sig', payload: { ...payload, from: me.id, name: profile.name, gender: profile.gender } };
  let o = outCh.get(to);
  if (!o) { o = { ch: sb.channel('inbox:' + to), ready: false, q: [] }; outCh.set(to, o); o.ch.subscribe(st => { if (st === 'SUBSCRIBED') { o.ready = true; o.q.splice(0).forEach(m => o.ch.send(m)); } }); }
  if (o.ready) o.ch.send(msg); else o.q.push(msg);
}
function callUI(html) { callEl.innerHTML = html; callEl.classList.toggle('hidden', !html); }
async function newPC(peer) {
  const pc = new RTCPeerConnection(ICE);
  pc.onicecandidate = e => e.candidate && sendSig(peer.id, { t: 'ice', c: e.candidate.toJSON() });
  pc.ontrack = e => { audioEl.srcObject = e.streams[0]; audioEl.play().catch(() => { }); };
  pc.onconnectionstatechange = () => { if (!call) return; if (pc.connectionState === 'connected') { call.state = 'on'; call.t0 = Date.now(); inCallUI(); } if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) { if (pc.connectionState === 'failed') HR.tip('The call could not connect. Some networks block direct calls.', 4000); endCall(false); } };
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  stream.getTracks().forEach(t => pc.addTrack(t, stream)); return { pc, stream };
}
async function startCall(p) {
  if (call) { HR.tip('You are already in a call.'); return; }
  if (!online.has(p.id)) { HR.tip(p.name + ' is offline. Send a message instead.'); return; }
  try {
    call = { peer: p, state: 'calling', pend: [] }; callUI(`<div class="av ${p.gender}" style="width:40px;height:40px;border-radius:50%;display:grid;place-items:center;font-weight:800">${esc(p.name[0]).toUpperCase()}</div><div><b>Calling ${esc(p.name)}…</b><div style="opacity:.7;font-size:12px">Waiting for them to answer</div></div><button class="btn red" id="cEnd" style="background:#e8251a;border:0;color:#fff;border-radius:10px;padding:8px 12px">Cancel</button>`);
    $('cEnd').onclick = () => endCall(true);
    const { pc, stream } = await newPC(p); call.pc = pc; call.stream = stream;
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer); sendSig(p.id, { t: 'offer', sdp: offer });
    setTimeout(() => { if (call && call.state === 'calling') { HR.tip(p.name + ' did not answer.'); endCall(true); } }, 35000);
  } catch (e) { HR.tip('Microphone is needed for calls: ' + e.message, 4000); endCall(false); }
}
async function onSignal(s) {
  if (!s || !s.from || blocked.has(s.from)) return;
  if (s.t === 'offer') {
    if (call) { sendSig(s.from, { t: 'busy' }); return; }
    call = { peer: { id: s.from, name: s.name, gender: s.gender }, state: 'ringing', offer: s.sdp, pend: [] };
    ring(true);
    callUI(`<div><b>📞 ${esc(s.name)} is calling you</b></div><button id="cYes" style="background:#22c55e;border:0;color:#fff;border-radius:10px;padding:8px 14px;font-weight:700">Answer</button><button id="cNo" style="background:#e8251a;border:0;color:#fff;border-radius:10px;padding:8px 14px;font-weight:700">Decline</button>`);
    $('cYes').onclick = acceptCall; $('cNo').onclick = () => { sendSig(s.from, { t: 'decline' }); endCall(false); };
    return;
  }
  if (!call || call.peer.id !== s.from) return;
  if (s.t === 'answer' && call.pc) { await call.pc.setRemoteDescription(s.sdp); for (const c of call.pend) await call.pc.addIceCandidate(c).catch(() => { }); call.pend = []; call.state = 'connecting'; }
  else if (s.t === 'ice') { if (call.pc && call.pc.remoteDescription) call.pc.addIceCandidate(s.c).catch(() => { }); else call.pend.push(s.c); }
  else if (s.t === 'decline') { HR.tip(call.peer.name + ' declined the call.'); endCall(false); }
  else if (s.t === 'busy') { HR.tip(call.peer.name + ' is busy on another call.'); endCall(false); }
  else if (s.t === 'hangup') { HR.tip('Call ended.'); endCall(false); }
}
async function acceptCall() {
  ring(false);
  try { const { pc, stream } = await newPC(call.peer); call.pc = pc; call.stream = stream; await pc.setRemoteDescription(call.offer); for (const c of call.pend) await pc.addIceCandidate(c).catch(() => { }); call.pend = []; const ans = await pc.createAnswer(); await pc.setLocalDescription(ans); sendSig(call.peer.id, { t: 'answer', sdp: ans }); call.state = 'connecting'; callUI(`<b>Connecting to ${esc(call.peer.name)}…</b><button id="cEnd" style="background:#e8251a;border:0;color:#fff;border-radius:10px;padding:8px 12px">End</button>`); $('cEnd').onclick = () => endCall(true); }
  catch (e) { HR.tip('Microphone is needed for calls: ' + e.message, 4000); sendSig(call.peer.id, { t: 'decline' }); endCall(false); }
}
function inCallUI() {
  const muted = call.stream && !call.stream.getAudioTracks()[0].enabled;
  callUI(`<div><b>🔊 On a call with ${esc(call.peer.name)}</b><div style="opacity:.7;font-size:12px" id="cTime">0:00</div></div><button id="cMute" style="background:#ffffff1a;border:0;color:#fff;border-radius:10px;padding:8px 12px">${muted ? 'Unmute' : 'Mute'}</button><button id="cEnd" style="background:#e8251a;border:0;color:#fff;border-radius:10px;padding:8px 12px">End</button>`);
  $('cMute').onclick = () => { const t = call.stream.getAudioTracks()[0]; t.enabled = !t.enabled; inCallUI(); }; $('cEnd').onclick = () => endCall(true);
}
setInterval(() => { if (call && call.state === 'on' && $('cTime')) { const s = Math.floor((Date.now() - call.t0) / 1000); $('cTime').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); } }, 1000);
function endCall(tell) { if (!call) return; ring(false); if (tell) sendSig(call.peer.id, { t: 'hangup' }); const pid = call.peer.id; setTimeout(() => { const o = outCh.get(pid); if (o && (!call || call.peer.id !== pid)) { sb.removeChannel(o.ch); outCh.delete(pid); } }, 3000); try { call.pc && call.pc.close(); } catch (e) { } if (call.stream) call.stream.getTracks().forEach(t => t.stop()); audioEl.srcObject = null; call = null; callUI(''); }
let ringT = null, ringAC = null;
function ring(on) { clearInterval(ringT); ringT = null; if (!on) return; try { ringAC = ringAC || new AudioContext(); } catch (e) { return; } const beep = () => { const o = ringAC.createOscillator(), g = ringAC.createGain(); o.frequency.value = 660; g.gain.value = .08; o.connect(g); g.connect(ringAC.destination); o.start(); g.gain.exponentialRampToValueAtTime(.001, ringAC.currentTime + .6); o.stop(ringAC.currentTime + .65); }; beep(); ringT = setInterval(beep, 1500); }
