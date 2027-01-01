// ── volume: the mouse wheel over a video's volume control changes the volume ─
// like youtube's volume slider: one wheel notch = one step, up louder, down quieter; the step is a setting (1–10 %).
// x's own slider only knows 5 % steps (an <input type=range> with step 0.05; checked live 2026-12-20: a value set from
// outside or a widened step attribute is ignored, its arrow keys always move 5 %). so:
// - 5 and 10 %: the step goes through x's slider (arrow keys on it), so x's slider, its mute button and the volume x
//   keeps for the next video agree.
// - 1–4 %: the step sets the video's volume itself; the module keeps that volume, writes it to x's saved volume
//   (localStorage `x-video:volume`, read on the next load) and puts it back on every video x starts with its own value.
//   a change made on x's own controls (pointer or keys on them in the last 1.5 s) becomes the kept volume. going up on
//   a muted video unmutes it through x's mute button, so x's button doesn't stay on "unmute".
// x-web's slider is mounted next to the mute button while the pointer is over that button; the old layout has the same
// <input type=range> (checked live 2026-12-20); a [role=slider] there counts too. the seek bar is a [role=slider] too, told apart by its time
// value ("00:21"). the page doesn't scroll while the pointer is over the volume control; anywhere else the wheel scrolls
// as usual.
// sound while scrolling (off by default): x autoplays timeline videos muted; the playing video closest to the middle of
// the screen is unmuted, every other one muted. a video muted by hand stays muted, also when x builds it anew.
// even out loudness (off by default): a video with sound runs through a web audio compressor, so loud ones get quieter
// and quiet ones louder.
defineModule((() => {
  const VOLUME = 'input[type="range"], [role="slider"]:not([aria-valuetext*=":"])';
  // a touchpad sends many small wheel events: one step per this many pixels, a mouse notch is one step
  const NOTCH = 100;

  return {
    id: 'volume',
    name: 'video sound',
    hint: 'volume by mouse wheel, sound while scrolling, even loudness',
    defaults: { step: '5', sound: false, even: false },
    fields: [
      ['mouse wheel', [
        ['step', 'volume step per scroll', [['1', '1%'], ['2', '2%'], ['3', '3%'], ['4', '4%'], ['5', '5%'], ['10', '10%']], 'over a video\'s volume button or slider'],
      ]],
      ['playback', [
        ['sound', 'sound while scrolling', 'switch', 'plays the video on screen with sound, one at a time; starts after your first click or key on the page'],
        ['even', 'even out loudness', 'switch', 'makes loud videos quieter and quiet ones louder; starts after your first click or key on the page'],
      ]],
    ],
    start,
  };

  function start(settings) {
    // the volume control the pointer is over: x's volume slider together with the mute button next to it
    const sliderAt = (el) => {
      for (let box = el, i = 0; box && box !== document.body && i < 8; box = box.parentElement, i++) {
        const found = box.querySelectorAll(VOLUME);
        if (found.length > 1) return null;
        if (!found.length) continue;
        // the slider's control: its closest box that also holds a button (the mute button); the video around it is not
        let area = found[0].parentElement;
        while (area && area !== document.body && !area.querySelector('button, [role="button"]')) area = area.parentElement;
        return area?.contains(el) ? found[0] : null;
      }
      return null;
    };
    let rest = 0;
    // the volume kept for 1–4 % steps (0–1), null until the wheel set one
    let kept = null;
    // when the pointer or a key was last on x's own volume control, and when the module last set a volume itself
    let touched = 0;
    let ours = 0;
    const videoOf = (slider) => {
      // the video sits 13 levels above the slider on the old layout (checked live 2026-12-20): walk up to the first box
      // that holds one
      for (let box = slider.parentElement; box && box !== document.body; box = box.parentElement) {
        const video = box.querySelector('video');
        if (video) return video;
      }
      return null;
    };
    const apply = (video, volume) => {
      ours = performance.now();
      video.volume = volume;
    };
    const fine = (slider, up, steps, step) => {
      const video = videoOf(slider);
      if (!video) return;
      if (video.muted) {
        if (!up) return;
        // x's mute button sits next to the slider; clicking it keeps x's own mute state in step
        let area = slider.parentElement;
        while (area && area !== document.body && !area.querySelector('button, [role="button"]')) area = area.parentElement;
        const mute = area?.querySelector('button, [role="button"]');
        if (mute) mute.click();
        if (video.muted) video.muted = false;
      }
      const now = Math.round(video.volume * 100);
      const volume = Math.min(100, Math.max(0, now + (up ? 1 : -1) * step * steps)) / 100;
      if (volume === video.volume) return;
      kept = volume;
      apply(video, volume);
      try { localStorage.setItem('x-video:volume', String(volume)); } catch { /* storage full or blocked */ }
    };
    let dragging = false; // a drag can go on long after its pointerdown
    for (const type of ['pointerdown', 'keydown']) {
      document.addEventListener(type, (e) => {
        const target = e.composedPath?.()[0] || e.target;
        const onSlider = target instanceof Element && !!sliderAt(target);
        if (type === 'pointerdown') dragging = onSlider;
        if (onSlider) touched = performance.now();
      }, true);
    }
    for (const type of ['pointerup', 'pointercancel']) {
      document.addEventListener(type, () => {
        if (dragging) touched = performance.now();
        dragging = false;
      }, true);
    }
    // x sets its own (5 %) volume on each video it starts: the kept one goes back on; a change on x's controls is kept
    const keep = (e) => {
      const video = e.target;
      if (kept === null || !(video instanceof HTMLVideoElement) || video.volume === kept) return;
      const t = performance.now();
      if (t - ours < 50) return;
      if (e.type === 'volumechange' && (dragging || t - touched < 1500)) kept = video.volume;
      else apply(video, kept);
    };
    document.addEventListener('play', keep, true);
    document.addEventListener('volumechange', keep, true);

    document.addEventListener('wheel', (e) => {
      if (!e.deltaY || e.ctrlKey || e.shiftKey) return;
      const target = e.composedPath?.()[0] || e.target;
      const slider = target instanceof Element && sliderAt(target);
      if (!slider || slider.disabled) return;
      e.preventDefault();
      // a mouse notch (a line, a page, or a big pixel jump) is one step, and notches chrome merges into one event
      // are as many steps; small touchpad pixels add up to one
      // firefox counts a notch as 3 lines
      const px = e.deltaMode === 1 ? e.deltaY / 3 * NOTCH : e.deltaMode ? e.deltaY * NOTCH : e.deltaY;
      let steps = 1;
      if (Math.abs(px) >= NOTCH / 2) {
        rest = 0;
        steps = Math.max(1, Math.floor(Math.abs(px) / NOTCH));
      } else {
        if (Math.sign(px) !== Math.sign(rest)) rest = 0;
        rest += px;
        if (Math.abs(rest) < NOTCH) return;
        rest = 0;
      }
      const step = Number(settings.step) || 5;
      if (step % 5) return fine(slider, px < 0, steps, step);
      const key = px < 0 ? 'ArrowUp' : 'ArrowDown';
      // x's slider reads its value once per tick: two keys in one tick move it once (checked live 2026-12-20), so each
      // key after the first waits a microtask
      (async () => {
        for (let i = 0; i < steps * step / 5; i++) {
          if (i) await Promise.resolve();
          slider.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
        }
      })();
    }, { passive: false, capture: true });
    const sound = soundWhileScrolling(settings);
    const even = evenLoudness(settings);
    // the step is read on every wheel
    return { refresh: () => { sound(); even(); } };
  }

  // returns what applies a changed setting
  function evenLoudness(settings) {
    // a video can be handed to web audio only once and never taken back: its nodes stay with it, switched off the sound
    // goes straight through
    const chains = new WeakMap();
    const routed = new Set(); // weak refs, to rewire them when the setting changes
    let ctx = null;

    // the video's own volume comes before the compressor (checked live 2026-12-31): undone in front of it and put back
    // behind it, so the volume doesn't change how much is evened out
    const level = (video, chain) => {
      const volume = Math.max(video.volume, 0.01);
      chain.before.gain.value = 1 / volume;
      chain.after.gain.value = volume;
    };
    const wire = (video, chain) => {
      chain.source.disconnect();
      level(video, chain);
      chain.source.connect(settings.even ? chain.before : ctx.destination);
    };
    const route = (video) => {
      // only x's blob: videos: one straight from another host has no sound in web audio
      if (video.muted || video.paused || chains.has(video) || !video.currentSrc.startsWith('blob:')) return;
      const chain = { source: ctx.createMediaElementSource(video), before: ctx.createGain(), after: ctx.createGain() };
      // the browser's compressor also raises its output, which lifts quiet videos
      const comp = new DynamicsCompressorNode(ctx, { threshold: -35, knee: 20, ratio: 8, attack: 0.005, release: 0.25 });
      chain.before.connect(comp).connect(chain.after).connect(ctx.destination);
      chains.set(video, chain);
      routed.add(new WeakRef(video));
      wire(video, chain);
    };
    const update = async () => {
      if (!settings.even || !(navigator.userActivation?.hasBeenActive ?? true)) return;
      ctx ||= new AudioContext();
      // a video on a context that isn't running would be silent
      if (ctx.state !== 'running') await ctx.resume().catch(() => {});
      if (ctx.state === 'running' && settings.even) document.querySelectorAll('video').forEach(route);
    };
    for (const type of ['playing', 'volumechange']) {
      document.addEventListener(type, (e) => {
        const chain = chains.get(e.target);
        if (chain) level(e.target, chain);
        else if (settings.even) update();
      }, true);
    }
    for (const type of ['pointerup', 'keyup']) document.addEventListener(type, () => { if (settings.even && ctx?.state !== 'running') update(); }, true);
    return () => {
      for (const ref of routed) {
        const video = ref.deref();
        if (video) wire(video, chains.get(video));
        else routed.delete(ref);
      }
      update();
    };
  }

  // returns what applies a changed setting
  function soundWhileScrolling(settings) {
    // what the module last set `muted` to, to tell its own changes from x's and the user's
    const set = new WeakMap();
    // videos muted by hand: x builds a video anew when it scrolls back, its poster stays the same
    const byHand = new Set();
    const idOf = (video) => video.poster || video;
    let current = null; // the video the module gave sound
    let chosen = null; // the one the user unmuted by hand: it goes before the one in the middle
    let pressed = null; // when and where the last click or key was: { t, x, y }
    let active = false;
    let timer = 0;

    const mute = (video, muted) => {
      set.set(video, muted);
      if (video.muted !== muted) video.muted = muted;
    };
    // gifs are videos without sound
    const plays = (video) => !video.paused && !video.ended && !/\/tweet_video\//.test(video.currentSrc);
    const distance = (video) => {
      const r = video.getBoundingClientRect();
      if (!r.width || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return Infinity;
      return Math.abs((r.top + r.bottom) / 2 - innerHeight / 2);
    };
    const update = () => {
      if (!settings.sound) {
        if (current) mute(current, true);
        current = chosen = null;
        return;
      }
      // browsers pause a video that is unmuted before the first click or key on the page
      if (!(navigator.userActivation ? navigator.userActivation.hasBeenActive : active)) return;
      let best = null;
      let least = Infinity;
      const playing = [...document.querySelectorAll('video')].filter(plays);
      for (const video of playing) {
        if (byHand.has(idOf(video))) continue;
        const d = distance(video);
        if (d === Infinity) continue;
        if (video === chosen) { best = video; break; }
        if (d < least) { best = video; least = d; }
      }
      for (const video of playing) if (video !== best) mute(video, true);
      if (current && current !== best) mute(current, true);
      current = best;
      if (!best) return;
      mute(best, false);
      if (best.paused) { // blocked after all: play on without sound
        mute(best, true);
        current = null;
        best.play().catch(() => {});
      }
    };
    const soon = () => { timer ||= setTimeout(() => { timer = 0; update(); }, 100); };

    // was the last click or key on this video's player?
    const pressedOn = (video) => {
      if (!pressed || performance.now() - pressed.t > 1000) return false;
      const r = video.getBoundingClientRect();
      const { x, y } = pressed;
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    for (const type of ['pointerdown', 'pointerup', 'keydown']) {
      document.addEventListener(type, (e) => {
        active = true;
        const el = e.composedPath?.()[0] || e.target;
        if (type !== 'keydown') pressed = { t: performance.now(), x: e.clientX, y: e.clientY };
        else if (el instanceof Element) {
          // a key works on the focused control: its place stands for the pointer's
          const r = el.getBoundingClientRect();
          pressed = { t: performance.now(), x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
        }
        if (settings.sound) soon();
      }, true);
    }
    document.addEventListener('volumechange', (e) => {
      const video = e.target;
      if (!settings.sound || !(video instanceof HTMLVideoElement) || set.get(video) === video.muted) return;
      set.set(video, video.muted);
      if (pressedOn(video)) {
        if (video.muted) {
          byHand.add(idOf(video));
          if (chosen === video) chosen = null;
        } else {
          byHand.delete(idOf(video));
          chosen = video;
        }
      }
      soon();
    }, true);
    for (const type of ['playing', 'pause', 'ended']) document.addEventListener(type, () => { if (settings.sound) soon(); }, true);
    addEventListener('scroll', () => { if (settings.sound) soon(); }, { passive: true, capture: true });
    return update;
  }
})());
