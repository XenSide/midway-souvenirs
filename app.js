{
  const $ = id => document.getElementById(id), { heroes, souvenirs, blocked, disabled } = DATA;
  const TILE = 96, COLS = 16, KEY = 'midway-collected';
  const hero = Object.fromEntries(heroes.map(h => [h.id, h])), item = Object.fromEntries(souvenirs.map(s => [s.id, s]));
  const ids = souvenirs.map(s => s.id);
  souvenirs.forEach((s, i) => Object.assign(s, { i, main: [], extra: [] }));
  heroes.forEach((h, i) => { h.i = i; h.main.forEach(s => item[s].main.push(h.id)); h.extra.forEach(s => item[s].extra.push(h.id)); });
  const only = s => s.main.length + s.extra.length === 1;
  const esc = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const names = list => list.map(id => hero[id].name).join(', ').replace(/, ([^,]*)$/, ' and $1');

  let got = new Set(), first = true, added = null; // first = no earlier state to compare a screenshot with
  try { const saved = localStorage.getItem(KEY); if (saved) { got = new Set(JSON.parse(saved).filter(id => item[id])); first = false; } } catch {}
  try { $('hide').checked = localStorage.getItem('midway-hide') === '1'; } catch {}
  const saveHide = () => { try { localStorage.setItem('midway-hide', $('hide').checked ? '1' : '0'); } catch {} };
  const save = () => { first = false; try { localStorage.setItem(KEY, JSON.stringify([...got])); } catch {} };

  const left = h => h.main.filter(id => only(item[id]) && !got.has(id)).length;
  const mostLeft = () => [...heroes].sort((a, b) => left(b) - left(a)); // ties stay alphabetical

  const at = (i, cols, rows) => `--x:${i % cols / (cols - 1) * 100}%;--y:${Math.floor(i / cols) / (rows - 1) * 100}%`;
  const face = h => `<span class="face" style="${at(h.i, 8, Math.ceil(heroes.length / 8))}"></span>`;
  const faces = (label, list) => list.length ? `${label}<div>${list.map(id => `<a href="#${id}" title="${esc(hero[id].name)}" aria-label="${esc(hero[id].name)}">${face(hero[id])}</a>`).join('')}</div>` : '';

  const icon = s => at(s.i, COLS, Math.ceil(ids.length / COLS));
  const card = (s, showFrom) => `<li class="card"><span class="icon" style="${icon(s)}"></span>
    <label><span>${esc(s.name)}</span><span class="price"><img src="gold.webp" alt="Gold" width="20" height="13">${s.price}</span><input type="checkbox" id="got-${s.id}" value="${s.id}" aria-label="Collected ${esc(s.name)}"${got.has(s.id) ? ' checked' : ''}></label>
    <div>${s.text.map(t => `<p>${esc(t)}</p>`).join('')}${s.notWith ? `<p class="note">Never offered while ${esc(hero[s.notWith].name)} is in the party.</p>` : ''}${s.noDoorPrize ? '<p class="note">Never appears as a Door Prize.</p>' : ''}</div>
    ${!showFrom ? '' : `<div class="from">${only(s) ? `<a class="sole" href="#${s.main[0]}">${face(hero[s.main[0]])}Only ${esc(hero[s.main[0]].name)}</a>` : s.main.length + s.extra.length === heroes.length ? 'Every hero' : faces('Main pool', s.main) + faces('Secondary pool', s.extra)}</div>`}</li>`;

  // A Door Prize is one draw from each of these, all equally likely inside a group.
  const prize = h => {
    const slot = (title, list) => (list = list.map(id => item[id]).filter(s => !s.noDoorPrize), `<li><h3>${esc(title)}</h3><p><b>1 in ${list.length}</b> chance for each</p>
      <div>${list.map(s => `<span class="icon${got.has(s.id) ? ' have' : ''}" id="in-${s.id}" title="${esc(s.name)}" style="${icon(s)}"></span>`).join('')}</div></li>`);
    return `<div class="prize"><h2>Door Prize</h2><p>Crumpy offers three souvenirs, one from each group. The ones you have are faded.</p>
      <ol>${slot('Only ' + h.name, h.main.filter(id => only(item[id])))}${slot('Main pool', h.main.filter(id => !only(item[id])))}${slot('Secondary pool', h.extra)}</ol>
      <p>These are the chances at your first Door Prize. Souvenirs you hold or were already offered drop out, so the others get likelier during the run.</p></div>`;
  };

  function render() {
    const h = hero[location.hash.slice(1)], q = $('find').value.trim().toLowerCase();
    const shown = s => !($('hide').checked && got.has(s.id)) && (!q || (s.name + ' ' + s.text.join(' ')).toLowerCase().includes(q));
    const group = (title, text, list, showFrom) => (list = list.filter(shown)).length ? `<section><h2>${esc(title)}</h2><p>${text}</p><ul>${list.map(s => card(s, showFrom)).join('')}</ul></section>` : '';
    const shared = location.hash === '#shared';
    const html = h
      ? group('Only ' + h.name, 'No other hero can get these.', h.main.map(id => item[id]).filter(only)) +
        group('Main pool', 'Shared with other heroes.', h.main.map(id => item[id]).filter(s => !only(s)), true) +
        group('Secondary pool', 'Also shared with other heroes.', h.extra.map(id => item[id]), true)
      : (shared ? '' : group('One hero only', 'You need that exact hero for each of these.', mostLeft().flatMap(h => h.main.map(id => item[id]).filter(only)), true)) +
        group('Shared', 'Any of the heroes shown can get these.', souvenirs.filter(s => !only(s)), true);
    $('list').innerHTML = (h ? `<div class="who">${face(h)}<h2>${esc(h.name)}</h2></div>${prize(h)}` : '') +
      (html || `<div class="empty"><p>${q ? 'Nothing here matches that search.' : 'You have collected everything here.'}</p><button type="button" id="reset">Show everything</button></div>`);
    document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + (h ? h.id : shared ? 'shared' : 'all') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  }

  function progress() {
    $('have').textContent = got.size;
    $('fill').style.width = got.size / ids.length * 100 + '%';
    const shared = souvenirs.filter(s => !only(s) && !got.has(s.id)).length;
    $('shared-left').textContent = shared ? shared + ' left' : '✓';
    for (const h of mostLeft()) {
      const n = left(h), a = $('hero-' + h.id);
      $('heroes').append(a);
      a.classList.toggle('done', !n);
      a.lastElementChild.textContent = n || '✓';
      a.title = `${h.name}: ${n ? n + ' left that only this hero can get' : 'all exclusives collected'}`;
    }
  }

  function showAdded() {
    $('added').hidden = !added;
    if (!added) return;
    const list = added.filter(id => got.has(id)); // unticking a misread one takes it off
    $('added-title').textContent = list.length ? `${list.length} added since last time` : 'Nothing new since last time';
    $('added').lastElementChild.innerHTML = list.map(id => `<li><span class="icon" style="${icon(item[id])}"></span>${esc(item[id].name)}</li>`).join('');
  }

  const say = (text, kind = '') => { $('status').textContent = text; $('status').className = kind; };
  const pixels = source => {
    const c = Object.assign(document.createElement('canvas'), { width: source.width, height: source.height }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  };
  let sheet;
  async function importShot(file) {
    say('Reading the screenshot…');
    try {
      const shot = await createImageBitmap(file);
      if (!sheet) { const img = new Image(); img.src = 'souvenirs.webp'; await img.decode(); sheet = pixels(img); }
      const r = readScreenshot(pixels(shot), sheet, ids, souvenirs.map(s => s.name), TILE, COLS);
      if (!r || r.found < 20) return say('I could not find the souvenir tooltip in that image. It needs the grid of round icons under “Collect every souvenir”.', 'bad');
      if (!r.got) return say(`I found ${r.found} icons but the tooltip has ${ids.length}. Take the screenshot again with the whole grid visible. Nothing was changed.`, 'bad');
      if (r.match < 0.75) return say('The icons are too blurry or recoloured to read safely. Try a sharper screenshot, with HDR off. Nothing was changed.', 'bad');
      added = first ? null : r.got.filter(id => !got.has(id));
      got = new Set(r.got);
      save(); progress(); render(); showAdded();
      say(`Read ${r.got.length} collected and ${ids.length - r.got.length} missing. If the game's own counter differs, fix the odd one with its checkbox.`, 'good');
    } catch { say('That file could not be opened as an image.', 'bad'); }
  }

  $('all').textContent = ids.length;
  $('lead').textContent = `Every souvenir in Midway of Madness and who can get it. ${souvenirs.filter(only).length} of the ${ids.length} belong to a single hero, so the achievement takes a run on all ${heroes.length}.`;
  $('heroes').innerHTML = heroes.map(h => `<a id="hero-${h.id}" href="#${h.id}" aria-label="${esc(h.name)}">${face(h)}<b></b></a>`).join('');
  const block = {};
  blocked.forEach(([h, s]) => (block[s] ??= []).push(h));
  $('rules').innerHTML = [
    'A Door Prize is always three souvenirs: one only your hero can get, one from their main pool and one from their secondary pool.',
    `${souvenirs.filter(s => s.noDoorPrize).map(s => esc(s.name)).join(' and ')} never appear as a Door Prize.`,
    `The price on each souvenir is for the shop's Limited Time Offer, at ${DATA.discount}% off on every difficulty. Bigger Discounts and Hexed Bargain lower it further. From Jester up, Eldritch modifiers can raise it.`,
    'The achievement counts a souvenir only if you beat the first boss in that run.',
    'Some souvenirs copy a playable hero and are never offered to anyone while that hero is in the party: ' + souvenirs.filter(s => s.notWith).map(s => `${esc(s.name)} (${esc(hero[s.notWith].name)})`).join(', ') + '.',
    ...Object.entries(block).map(([s, list]) => `${esc(item[s].name)} is listed for ${esc(names(list))} in the files, but the game skips it because of their attack type. They are left out here.`),
    `${disabled.map(esc).join(' and ')} exist in the files but are switched off, and the achievement does not need them.`,
  ].map(t => `<li>${t}</li>`).join('');
  $('source').textContent = `Taken from the game files of ${new Date(DATA.date + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })} (client ${DATA.build}). Numbers are base values, before augments. Your progress is kept in this browser. Fan-made, not affiliated with Valve; Dota 2 names, text and art belong to Valve.`;

  $('list').addEventListener('change', e => { e.target.checked ? got.add(e.target.value) : got.delete(e.target.value); $('in-' + e.target.value)?.classList.toggle('have', e.target.checked); save(); progress(); showAdded(); });
  $('list').addEventListener('click', e => { if (e.target.id === 'reset') { $('find').value = ''; $('hide').checked = false; saveHide(); render(); } });
  $('find').addEventListener('input', render);
  $('hide').addEventListener('change', () => { saveHide(); render(); });
  addEventListener('hashchange', () => { render(); const top = $('list').closest('main').offsetTop; if (scrollY > top) scrollTo(0, top); });
  $('file').addEventListener('change', e => { if (e.target.files[0]) importShot(e.target.files[0]); e.target.value = ''; });
  const image = data => [...data.files].find(f => f.type.startsWith('image/'));
  addEventListener('paste', e => { const f = image(e.clipboardData); if (f) { e.preventDefault(); importShot(f); } });
  addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drop'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drop'); });
  addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drop'); const f = image(e.dataTransfer); f ? importShot(f) : say('Drop an image file.', 'bad'); });
  progress(); render();
}
