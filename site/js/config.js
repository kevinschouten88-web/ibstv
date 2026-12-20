/* Instellingen van de website.
 * De publieke sleutel (publishable key) mag in de site staan: wat iemand mag lezen of wijzigen,
 * regelen de beveiligingsregels in de database. Zet hier NOOIT een geheime sleutel (service_role / sb_secret_...).
 *
 * Welke achterkant:
 *  - 'supabase': echte accounts (de gewone site)
 *  - 'demo':     alles in deze browser, met voorbeeldklanten (voorbeeldweergave in Claude, of ?demo=1)
 * Wisselen kan met ?demo=1 of ?live=1 achter een adres; dat wordt onthouden in deze browser.
 */
window.IBS_CONFIG = (() => {
  let pick = null;
  try{
    const q = new URLSearchParams(location.search);
    if(q.has('demo')) localStorage.setItem('ibs.backend', 'demo');
    if(q.has('live')) localStorage.setItem('ibs.backend', 'supabase');
    pick = localStorage.getItem('ibs.backend');
  }catch(e){}
  const preview = /claude|localhost|127\.0\.0\.1/.test(location.hostname) || location.protocol === 'file:';
  // Op de echte site: niet laten insluiten in een frame van een andere site (tegen nep-knoppen erover heen)
  if(!preview){ try{ if(window.top !== window.self){ document.documentElement.style.display = 'none'; window.top.location = window.self.location.href; } }catch(e){ document.documentElement.style.display = 'none'; } }
  return {
    backend: pick || (preview ? 'demo' : 'supabase'),
    supabaseUrl: 'https://amhemszydmerwqspvomc.supabase.co',
    supabaseKey: 'sb_publishable_xiUR9lO_BCkNhXfgpB-UEA_itlgxzbh',
    // Cloudflare Turnstile ("ik ben geen robot"). Leeg = uit. De sitekey is openbaar; het geheim staat alleen in Supabase.
    captchaSiteKey: ''
  };
})();
