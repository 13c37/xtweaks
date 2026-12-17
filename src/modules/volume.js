// ── volume: the mouse wheel over a video's volume control changes the volume ─
// like youtube's volume slider: one wheel notch = one step of x's own slider (5 %), up louder, down quieter.
// the step goes through x's slider (an arrow key on it), so x's slider, its mute button and the volume x keeps for the
// next video agree; setting video.volume directly would leave them behind. x-web's slider is an <input type=range> next
// to the mute button, mounted while the pointer is over that button; the old layout's is taken to be a [role=slider]
// there (not checked on the real page). the seek bar is a [role=slider] too, told apart by its time value ("00:21").
// the page doesn't scroll while the pointer is over the volume control; anywhere else the wheel scrolls as usual.
defineModule((() => {
  const VOLUME = 'input[type="range"], [role="slider"]:not([aria-valuetext*=":"])';
  // a touchpad sends many small wheel events: one step per this many pixels, a mouse notch is one step
  const NOTCH = 100;

  return {
    id: 'volume',
    name: 'wheel on volume',
    hint: 'scroll over a video\'s volume button or slider to change the volume, like on youtube',
    defaults: {},
    fields: [],
    start,
  };

  function start() {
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
      const key = px < 0 ? 'ArrowUp' : 'ArrowDown';
      for (let i = 0; i < steps; i++) slider.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
    }, { passive: false, capture: true });
  }
})());
