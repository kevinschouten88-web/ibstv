/* IBStv op Samsung-tv's (Tizen).
   Deze laag geeft de gedeelde schermen dezelfde "ingebouwde speler" als de Android-app (window.IBSPlayer),
   maar dan met de speler van de tv zelf (AVPlay). Ook de afstandsbediening en het afsluiten regelen we hier. */
(function(){
  'use strict';
  window.IBSTIZEN = '1.0.0';                                  // de app gedraagt zich daardoor als tv-app
  window.IPTV = Object.assign(window.IPTV || {}, {direct: true});   // geen tussenserver nodig: rechtstreeks naar de provider

  function av(){ return window.webapis && webapis.avplay; }
  var FULL = [0, 0, 1920, 1080];
  var rect = FULL.slice(), token = 0, subTimer = null;
  var S = fresh('idle');
  function fresh(state){ return {state: state, t: 0, d: 0, w: 0, h: 0, buffering: false, audioSel: -1, tracks: [], sub: '', error: ''}; }
  function tryDo(f){ try{ return f(); }catch(e){ return undefined; } }

  function applyRect(){
    var a = av(); if(!a) return;
    tryDo(function(){ a.setDisplayRect(rect[0], rect[1], rect[2], rect[3]); });
    tryDo(function(){ a.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX'); });
  }
  function parse(s){ try{ return typeof s === 'string' ? JSON.parse(s) : (s || {}); }catch(e){ return {}; } }
  function readInfo(){
    var a = av(); if(!a) return;
    var tr = [];
    (tryDo(function(){ return a.getTotalTrackInfo(); }) || []).forEach(function(t){
      var x = parse(t.extra_info), lang = String(x.language || x.track_lang || x.lang || '').toLowerCase();
      if(t.type === 'AUDIO') tr.push({i: t.index, kind: 'audio', lang: lang});
      else if(t.type === 'TEXT' || t.type === 'SUBTITLE') tr.push({i: 100000 + t.index, kind: 'text', lang: lang});
    });
    S.tracks = tr;
    (tryDo(function(){ return a.getCurrentStreamInfo(); }) || []).forEach(function(t){
      if(t.type === 'VIDEO'){ var x = parse(t.extra_info); S.w = +x.Width || +x.width || 0; S.h = +x.Height || +x.height || 0; }
      if(t.type === 'AUDIO' && S.audioSel < 0) S.audioSel = t.index;
    });
    var d = tryDo(function(){ return a.getDuration(); });
    if(d > 0) S.d = d / 1000;
  }

  window.IBSPlayer = {
    play: function(url, startSec, audioIdx){
      var a = av(); var my = ++token;
      S = fresh('preparing'); S.t = startSec || 0;
      if(!a){ S.state = 'error'; S.error = 'GEEN_SPELER'; return; }
      tryDo(function(){ a.stop(); }); tryDo(function(){ a.close(); });
      try{ a.open(url); }catch(e){ S.state = 'error'; S.error = 'OPEN'; return; }
      applyRect();
      a.setListener({
        onbufferingstart: function(){ if(my === token) S.buffering = true; },
        onbufferingprogress: function(){},
        onbufferingcomplete: function(){ if(my === token) S.buffering = false; },
        oncurrentplaytime: function(ms){ if(my === token) S.t = ms / 1000; },
        onstreamcompleted: function(){ if(my !== token) return; S.state = 'ended'; tryDo(function(){ a.stop(); }); },
        onevent: function(){},
        onerror: function(err){ if(my !== token) return; S.state = 'error'; S.error = String(err || 'PLAYER_ERROR'); },
        onsubtitlechange: function(dur, text){
          if(my !== token) return;
          S.sub = String(text || '').replace(/<[^>]+>/g, '').trim();
          clearTimeout(subTimer);
          subTimer = setTimeout(function(){ S.sub = ''; }, Math.max(600, +dur || 3000));
        },
        ondrmevent: function(){}
      });
      tryDo(function(){ a.setTimeoutForBuffering(20); });
      tryDo(function(){ a.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 4); });
      tryDo(function(){ a.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 6); });
      a.prepareAsync(function(){
        if(my !== token) return;
        tryDo(function(){ a.setSilentSubtitle(true); });       // ondertitels pas tonen als je ze kiest
        readInfo();
        if(audioIdx >= 0) tryDo(function(){ a.setSelectTrack('AUDIO', audioIdx); S.audioSel = audioIdx; });
        try{ a.play(); }catch(e){ S.state = 'error'; S.error = 'PLAY'; return; }
        S.state = 'playing';
        if(startSec > 1 && S.d > 0) tryDo(function(){ a.seekTo(Math.floor(startSec * 1000)); });
        setTimeout(function(){ if(my === token) readInfo(); }, 1500);
      }, function(err){
        if(my !== token) return;
        S.state = 'error'; S.error = String(err || 'PREPARE');
      });
    },
    pause: function(){ var a = av(); tryDo(function(){ a.pause(); }); if(S.state === 'playing') S.state = 'paused'; },
    resume: function(){ var a = av(); tryDo(function(){ a.play(); }); if(S.state === 'paused') S.state = 'playing'; },
    seek: function(sec){ var a = av(); tryDo(function(){ a.seekTo(Math.max(0, Math.floor(sec * 1000))); }); },
    stop: function(){ token++; var a = av(); tryDo(function(){ a.stop(); }); tryDo(function(){ a.close(); }); S = fresh('idle'); },
    selectTrack: function(i){
      var a = av();
      if(i >= 100000){ tryDo(function(){ a.setSilentSubtitle(false); a.setSelectTrack('TEXT', i - 100000); }); }
      else { tryDo(function(){ a.setSelectTrack('AUDIO', i); }); S.audioSel = i; }
    },
    deselectTrack: function(i){ if(i >= 100000){ var a = av(); tryDo(function(){ a.setSilentSubtitle(true); }); S.sub = ''; } },
    layout: function(x, y, w, h, vw){
      if(!(w > 0 && h > 0)) rect = FULL.slice();
      else { var k = 1920 / (vw || window.innerWidth || 1920); rect = [Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)]; }
      applyRect();
    },
    setFill: function(){},
    state: function(){
      var a = av();
      if(a && (S.state === 'playing' || S.state === 'paused')){ var t = tryDo(function(){ return a.getCurrentTime(); }); if(t > 0) S.t = t / 1000; }
      return JSON.stringify(S);
    }
  };

  // Scherm niet laten dimmen (schermbeveiliging) zolang er iets speelt
  window.IBSApp = {
    immersive: function(){},
    setPlaying: function(on){
      on = !!on;
      if(on === window.__ibsSaver) return;          // alleen bij een wijziging
      window.__ibsSaver = on;
      tryDo(function(){
        var C = webapis.appcommon, st = C.AppCommonScreenSaverState;
        C.setScreenSaver(on ? st.SCREEN_SAVER_OFF : st.SCREEN_SAVER_ON);
      });
    }
  };

  // App even weg (andere app of bron): speler pauzeren en daarna verder
  document.addEventListener('visibilitychange', function(){
    var a = av(); if(!a) return;
    if(document.hidden) tryDo(function(){ a.suspend(); }); else tryDo(function(){ a.restore(); });
  });

  // Afstandsbediening
  var names = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
               'ChannelUp', 'ChannelDown', 'Info', 'Guide', 'Menu', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  var codes = {};
  names.forEach(function(n){
    tryDo(function(){ tizen.tvinputdevice.registerKey(n); });
    var k = tryDo(function(){ return tizen.tvinputdevice.getKey(n); });
    if(k) codes[k.code] = n;
  });
  var fixed = {10009: 'Back', 10252: 'MediaPlayPause', 415: 'MediaPlay', 19: 'MediaPause', 413: 'MediaStop',
               417: 'MediaFastForward', 412: 'MediaRewind', 427: 'ChannelUp', 428: 'ChannelDown', 457: 'Info', 458: 'Guide'};
  function exitApp(){ tryDo(function(){ window.IBSPlayer.stop(); }); tryDo(function(){ tizen.application.getCurrentApplication().exit(); }); }
  var TVK = {MediaPlayPause: 'playpause', MediaPlay: 'playpause', MediaPause: 'playpause', MediaFastForward: 'ff',
             MediaRewind: 'rew', ChannelUp: 'chup', ChannelDown: 'chdown', Info: 'menu', Menu: 'menu', Guide: 'guide'};
  window.addEventListener('keydown', function(e){
    var n = codes[e.keyCode] || fixed[e.keyCode] || (e.key === 'XF86Back' ? 'Back' : '');
    if(!n) return;
    if(n === 'Back'){
      e.preventDefault(); e.stopImmediatePropagation();
      if(!(window.tvBack && window.tvBack())) exitApp();
      return;
    }
    if(n === 'MediaStop'){ e.preventDefault(); e.stopImmediatePropagation(); if(document.body.classList.contains('full') && window.tvBack) window.tvBack(); return; }
    if(TVK[n]){ e.preventDefault(); e.stopImmediatePropagation(); if(window.tvKey) window.tvKey(TVK[n]); }
  }, true);
})();
