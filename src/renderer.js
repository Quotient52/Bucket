const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
let S = {};
const items = new Map();
let seq = 0;

// tabs
$$('.tab').forEach((t) => t.onclick = () => {
  $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === t.dataset.tab));
  if (t.dataset.tab === 'settings') window.bucket.engineVersion().then((v) => $('#engVer').textContent = 'yt-dlp ' + v);
});

function chips(id, key, after) {
  const box = $(id);
  const render = () => [...box.children].forEach((b) => b.classList.toggle('on', b.dataset.v === String(S[key])));
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S[key] = b.dataset.v; render(); after && after(); persist();
  };
  render();
}
const persist = () => window.bucket.setSettings(S);
function showMode() {
  $('#videoOpts').classList.toggle('hidden', S.mode === 'audio');
  $('#audioOpts').classList.toggle('hidden', S.mode !== 'audio');
}

async function init() {
  S = await window.bucket.getSettings();
  chips('#modeSeg', 'mode', showMode);
  chips('#qualityChips', 'quality');
  chips('#formatChips', 'format');
  chips('#audioChips', 'audioFormat');
  showMode();
  ['playlist', 'subtitles', 'embedThumb'].forEach((k) => {
    const el = $('#' + k); el.checked = !!S[k];
    el.onchange = () => { S[k] = el.checked; persist(); };
  });
  fillSettings();
}
function fillSettings() {
  $('#folder').value = S.folder; $('#saveTo').textContent = '📁 ' + S.folder;
  $('#speedLimit').value = S.speedLimit; $('#cookiesBrowser').value = S.cookiesBrowser; $('#template').value = S.template;
}
$('#chooseFolder').onclick = async () => { const f = await window.bucket.chooseFolder(); if (f) { S.folder = f; fillSettings(); persist(); } };
$('#saveSettings').onclick = () => {
  S.speedLimit = $('#speedLimit').value.trim(); S.cookiesBrowser = $('#cookiesBrowser').value;
  S.template = $('#template').value.trim() || S.template; persist();
  $('#saveSettings').textContent = 'Saved ✓'; setTimeout(() => $('#saveSettings').textContent = 'Save settings', 1200);
};
$('#updateEngine').onclick = async () => {
  $('#updateEngine').disabled = true;
  try { await window.bucket.updateEngine(); } catch (e) { banner('Update failed: ' + e.message, true); }
  $('#updateEngine').disabled = false;
  $('#engVer').textContent = 'yt-dlp ' + await window.bucket.engineVersion();
};

// engine banner
function banner(msg, err) { const b = $('#engine'); b.textContent = msg; b.classList.toggle('err', !!err); b.classList.remove('hidden'); }
window.bucket.onEngine((e) => {
  if (e.state === 'downloading') banner(`Setting up download engine… ${Math.round((e.progress || 0) * 100)}%`);
  else if (e.state === 'ready') { $('#engine').classList.add('hidden'); }
  else if (e.state === 'error') banner('Engine setup failed (check internet): ' + e.message, true);
});

// preview
let previewTimer;
$('#url').addEventListener('input', () => {
  clearTimeout(previewTimer);
  const u = $('#url').value.trim();
  if (!/^https?:\/\//i.test(u)) return $('#preview').classList.add('hidden');
  previewTimer = setTimeout(async () => {
    try {
      const i = await window.bucket.info(u);
      $('#thumb').src = i.thumbnail || ''; $('#ptitle').textContent = i.title;
      $('#pmeta').textContent = [i.site, i.uploader, i.duration && fmtDur(i.duration)].filter(Boolean).join(' · ');
      $('#preview').classList.remove('hidden');
    } catch { $('#preview').classList.add('hidden'); }
  }, 600);
});
const fmtDur = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.floor(s % 60);
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

$('#paste').onclick = async () => { $('#url').value = (await navigator.clipboard.readText()).trim(); $('#url').dispatchEvent(new Event('input')); };
$('#url').addEventListener('keydown', (e) => e.key === 'Enter' && start());
$('#go').onclick = start;

function start() {
  const url = $('#url').value.trim();
  if (!/^https?:\/\//i.test(url)) { $('#url').focus(); return; }
  const id = 'j' + (++seq);
  const title = $('#preview').classList.contains('hidden') ? url : $('#ptitle').textContent;
  const el = document.createElement('div');
  el.className = 'item';
  el.innerHTML = `<div class="top"><span class="name"></span><span><button class="small act">Cancel</button></span></div>
    <div class="bar"><i></i></div><div class="muted st">Starting…</div>`;
  el.querySelector('.name').textContent = title;
  $('#queue').prepend(el); $('#empty').classList.add('hidden');
  items.set(id, { el, file: '' });
  el.querySelector('.act').onclick = () => window.bucket.cancel(id);
  window.bucket.start({ id, url, options: { ...S } });
  $('#url').value = ''; $('#preview').classList.add('hidden');
}

window.bucket.onProgress((p) => {
  const it = items.get(p.id); if (!it) return;
  if (p.percent !== undefined) {
    it.el.querySelector('i').style.width = p.percent + '%';
    it.el.querySelector('.st').textContent = `${p.percent.toFixed(1)}% · ${p.speed} · ETA ${p.eta}`;
  } else if (p.status) it.el.querySelector('.st').textContent = p.status;
});
window.bucket.onDone((d) => {
  const it = items.get(d.id); if (!it) return;
  const st = it.el.querySelector('.st'), act = it.el.querySelector('.act');
  if (d.ok) {
    it.el.classList.add('done'); it.el.querySelector('i').style.width = '100%'; st.textContent = 'Completed ✓';
    act.textContent = 'Show in folder'; act.onclick = () => d.file ? window.bucket.showFile(d.file) : window.bucket.openFolder(S.folder);
  } else {
    it.el.classList.add('fail'); st.textContent = d.cancelled ? 'Cancelled' : 'Failed: ' + d.error;
    act.textContent = 'Remove'; act.onclick = () => it.el.remove();
  }
});

init();
