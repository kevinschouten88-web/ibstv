/* Kleine hulpjes voor alle pagina's: veilige tekst, meldingen, een eigen dialoogvenster en de voorbeeldbalk. */
(function(){
'use strict';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
function toast(msg, ok = true){
  let t = document.getElementById('toast');
  if(!t){ t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.className = ok ? 'show' : 'show bad';
  clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200);
}
// Dialoog met velden: geeft een object met de ingevulde waarden, of null bij Annuleren
function ask({title, text = '', fields = [], ok = 'Opslaan', danger = false, run}){
  return new Promise(resolve => {
    const w = document.createElement('div'); w.className = 'dlg';
    w.innerHTML = `<form class="box" novalidate><h1>${esc(title)}</h1>${text ? `<p>${text}</p>` : ''}
      ${fields.map((f, i) => `<label class="field"><span>${esc(f.label)}</span><input id="dlg${i}" name="${esc(f.name)}" type="${f.type || 'text'}" value="${esc(f.value || '')}" ${f.auto ? `autocomplete="${f.auto}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''}></label>`).join('')}
      <div class="err" role="alert"></div>
      <div class="row" style="gap:10px;margin:14px 0 0"><button class="btn ghost" type="button" style="flex:1" data-x>Annuleren</button><button class="btn ${danger ? 'danger' : ''}" type="submit" style="flex:1">${esc(ok)}</button></div></form>`;
    document.body.appendChild(w);
    const f = w.querySelector('form'), err = w.querySelector('.err'), first = w.querySelector('input,button[type=submit]');
    setTimeout(() => first && first.focus(), 30);
    const close = v => { w.remove(); resolve(v); };
    w.querySelector('[data-x]').onclick = () => close(null);
    w.addEventListener('keydown', e => { if(e.key === 'Escape') close(null); });
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = '';
      const v = Object.fromEntries(new FormData(f));
      const b = f.querySelector('[type=submit]'); b.disabled = true;
      try{ const r = run ? await run(v) : v; close(r === undefined ? v : r); }
      catch(x){ err.textContent = x.message; b.disabled = false; }
    };
  });
}
async function copy(text, btn){
  try{ await navigator.clipboard.writeText(text); toast('Gekopieerd'); }
  catch(e){ toast('Kopiëren lukt hier niet. Selecteer de code en kopieer hem zelf.', false); }
}
function demoBar(){
  if(!window.IBS || !IBS.demo || document.querySelector('.demobar')) return;
  const b = document.createElement('div'); b.className = 'demobar';
  b.innerHTML = 'Voorbeeldversie: gegevens staan alleen in deze browser en betalen wordt nagebootst. <a class="link" href="mijn.html">Klantportaal</a> <a class="link" href="beheer.html">Beheerdersportaal</a> <button class="link" type="button">Voorbeeld wissen</button>';
  b.querySelector('button').onclick = () => { IBS.resetDemo(); location.href = 'index.html'; };
  document.body.prepend(b);
}
window.UI = {esc, toast, ask, copy};
document.addEventListener('DOMContentLoaded', demoBar);
})();
