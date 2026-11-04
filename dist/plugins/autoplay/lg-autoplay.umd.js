(function(global, factory) {
  typeof exports === "object" && typeof module !== "undefined" ? module.exports = factory() : typeof define === "function" && define.amd ? define(factory) : (global = typeof globalThis !== "undefined" ? globalThis : global || self, global.lgAutoplay = factory());
})(this, function() {
  "use strict";/*!
 * lightgallery | 3.0.0 | November 4th 2026
 * http://www.lightgalleryjs.com/
 * Copyright (c) 2020 Sachin Neravath;
 * @license GPLv3
 */

  const SPRING_SETTLE_DAMPING = 1;
  const SPRING_NATURAL_FREQUENCY = 12;
  function stepSpring(state, target, dtMs, {
    dampingRatio = SPRING_SETTLE_DAMPING,
    naturalFrequency = SPRING_NATURAL_FREQUENCY
  } = {}) {
    const t = dtMs / 1e3;
    const w0 = naturalFrequency;
    const zeta = Math.min(dampingRatio, 1);
    const x0 = state.position - target;
    const v0 = state.velocity * 1e3;
    const decay = Math.exp(-zeta * w0 * t);
    let x;
    let v;
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      const a = x0;
      const b = (v0 + zeta * w0 * x0) / wd;
      const cos = Math.cos(wd * t);
      const sin = Math.sin(wd * t);
      x = decay * (a * cos + b * sin);
      v = decay * ((b * wd - zeta * w0 * a) * cos - (a * wd + zeta * w0 * b) * sin);
    } else {
      const b = v0 + w0 * x0;
      x = decay * (x0 + b * t);
      v = decay * (b - w0 * (x0 + b * t));
    }
    return { position: target + x, velocity: v / 1e3 };
  }
  function isSpringSettled(state, target, restDelta = 0.3, restVelocity = 0.012) {
    return Math.abs(state.position - target) < restDelta && Math.abs(state.velocity) < restVelocity;
  }
  function sampleStepAt(elapsedMs, stepMs) {
    if (elapsedMs < stepMs * 20) {
      return stepMs;
    }
    if (elapsedMs < stepMs * 40) {
      return stepMs * 2;
    }
    return stepMs * 4;
  }
  const autoplayDefaultIcons = {
    autoplayPlay: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M512 84.667q140 0 241 101t101 241-101 241-241 101-241-101-101-241 101-241 241-101zM512 852.667q176 0 301-125t125-301-125-301-301-125-301 125-125 301 125 301 301 125zM426 234.667v384l256-192z"/></svg>',
    autoplayPause: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M554 256.667v340h86v-340h-86zM512 84.667q140 0 241 101t101 241-101 241-241 101-241-101-101-241 101-241 241-101zM512 852.667q176 0 301-125t125-301-125-301-301-125-301 125-125 301 125 301 301 125zM384 256.667v340h86v-340h-86z"/></svg>'
  };
  const MOTION_SPRINGS = {
    drift: { dampingRatio: 1, naturalFrequency: 4 }
  };
  let motionTimeScale = 1;
  function getMotionTimeScale() {
    return motionTimeScale;
  }
  let motionHandOff = true;
  function getMotionHandOff() {
    return motionHandOff;
  }
  let springObserver;
  function getSpringObserver() {
    return springObserver;
  }
  const SCALE_REST = { restDelta: 5e-4, restVelocity: 1e-5 };
  var __defProp$1 = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols$1 = Object.getOwnPropertySymbols;
  var __hasOwnProp$1 = Object.prototype.hasOwnProperty;
  var __propIsEnum$1 = Object.prototype.propertyIsEnumerable;
  var __defNormalProp$1 = (obj, key, value) => key in obj ? __defProp$1(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues$1 = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp$1.call(b, prop))
        __defNormalProp$1(a, prop, b[prop]);
    if (__getOwnPropSymbols$1)
      for (var prop of __getOwnPropSymbols$1(b)) {
        if (__propIsEnum$1.call(b, prop))
          __defNormalProp$1(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  const KEN_BURNS_SCALE = 1.06;
  const FOCAL_CENTRE = { x: 0.5, y: 0.5 };
  function clamp01(value) {
    return Math.min(1, Math.max(0, value));
  }
  function parseFocalPoint(value) {
    if (value && typeof value === "object") {
      const point = value;
      if (typeof point.x === "number" && typeof point.y === "number") {
        return { x: clamp01(point.x), y: clamp01(point.y) };
      }
      return FOCAL_CENTRE;
    }
    if (typeof value === "string") {
      const parts = value.split(/[\s,;]+/).filter(Boolean).map(Number);
      if (parts.length === 2 && parts.every((n) => !Number.isNaN(n))) {
        return { x: clamp01(parts[0]), y: clamp01(parts[1]) };
      }
    }
    return FOCAL_CENTRE;
  }
  function getKenBurnsOrigin(value) {
    const point = parseFocalPoint(value);
    return `${round(point.x * 100)}% ${round(point.y * 100)}%`;
  }
  function getKenBurnsScale(elapsed, dwell) {
    if (dwell <= 0 || elapsed >= dwell) {
      return KEN_BURNS_SCALE;
    }
    if (elapsed <= 0) {
      return 1;
    }
    const k = elapsed / dwell;
    const eased = -(Math.cos(Math.PI * k) - 1) / 2;
    return round4(1 + (KEN_BURNS_SCALE - 1) * eased);
  }
  function getKenBurnsExit(scale) {
    return __spreadValues$1(__spreadProps(__spreadValues$1({}, MOTION_SPRINGS.drift), {
      from: scale,
      velocity: 0,
      target: 1
    }), SCALE_REST);
  }
  function getKenBurnsTransform(scale) {
    return scale === 1 ? "" : `scale(${round4(scale)})`;
  }
  function round(value) {
    return Math.round(value * 100) / 100;
  }
  function round4(value) {
    return Math.round(value * 1e4) / 1e4;
  }
  const lGEvents = {
    slideItemLoad: "lgSlideItemLoad",
    beforeSlide: "lgBeforeSlide",
    afterSlide: "lgAfterSlide",
    dragStart: "lgDragStart",
    dragEnd: "lgDragEnd",
    autoplay: "lgAutoplay",
    autoplayStart: "lgAutoplayStart",
    autoplayStop: "lgAutoplayStop"
  };
  const MAX_FRAME_MS = 64;
  const SAMPLE_STEP_MS = 8;
  function canHandOff(handOff) {
    return !!handOff && getMotionHandOff() && typeof Element !== "undefined" && typeof Element.prototype.animate === "function" && handOff.elements.some((el) => !!el);
  }
  const SHADE = "--lg-shade";
  function canAnimateShade() {
    const css = globalThis.CSS;
    return typeof (css == null ? void 0 : css.registerProperty) === "function";
  }
  function record(handOff, frames, times, render) {
    const els = handOff.elements.filter((el) => !!el);
    const lists = els.map(() => []);
    const duration = times[times.length - 1] || 1;
    frames.forEach((frame, k) => {
      render(frame);
      els.forEach((el, i) => {
        lists[i].push({
          offset: times[k] / duration,
          transform: el.style.transform,
          opacity: el.style.opacity,
          [SHADE]: el.style.getPropertyValue(SHADE)
        });
      });
    });
    render(frames[0]);
    return els.map((el, i) => {
      const keyframes = lists[i];
      const hasTransform = keyframes.some((k) => k.transform);
      const hasOpacity = keyframes.some((k) => k.opacity);
      const hasShade = canAnimateShade() && keyframes.some((k) => k[SHADE]);
      return {
        el,
        keyframes: keyframes.map((k) => {
          const frame = { offset: k.offset };
          if (hasTransform) {
            frame.transform = k.transform || "none";
          }
          if (hasOpacity) {
            frame.opacity = k.opacity || "1";
          }
          if (hasShade) {
            frame[SHADE] = k[SHADE] || "0";
          }
          return frame;
        })
      };
    });
  }
  function settleStyles(recorded) {
    recorded.forEach(({ el }) => {
      void getComputedStyle(el).transform;
    });
  }
  function animate(recorded, duration) {
    return recorded.map(({ el, keyframes }) => {
      const animation = el.animate(keyframes, {
        duration,
        easing: "linear",
        fill: "forwards"
      });
      animation.playbackRate = getMotionTimeScale();
      return animation;
    });
  }
  function currentTimeOf(animations) {
    var _a;
    const time = (_a = animations[0]) == null ? void 0 : _a.currentTime;
    return typeof time === "number" ? time : 0;
  }
  function sampleTracks(tracks) {
    let states = tracks.map((t) => ({
      position: t.from,
      velocity: t.velocity
    }));
    const times = [0];
    const frames = [states.map((s) => s.position)];
    let elapsed = 0;
    const settled = () => states.every(
      (s, i) => isSpringSettled(
        s,
        tracks[i].target,
        tracks[i].restDelta,
        tracks[i].restVelocity
      )
    );
    while (!settled() && elapsed < 5e3) {
      const step = sampleStepAt(elapsed, SAMPLE_STEP_MS);
      states = states.map(
        (s, i) => stepSpring(s, tracks[i].target, step, tracks[i])
      );
      elapsed += step;
      times.push(elapsed);
      frames.push(states.map((s) => s.position));
    }
    frames[frames.length - 1] = tracks.map((t) => t.target);
    return { duration: elapsed, times, frames };
  }
  function valuesAt(frames, times, tMs) {
    let hi = 1;
    while (hi < times.length - 1 && times[hi] < tMs) {
      hi++;
    }
    const lo = Math.max(hi - 1, 0);
    const span = times[hi] - times[lo];
    const f = span > 0 ? Math.max(0, Math.min((tMs - times[lo]) / span, 1)) : 0;
    return frames[lo].map((v, i) => v + (frames[hi][i] - v) * f);
  }
  function runSprings(tracks, onFrame, onDone, handOff) {
    if (canHandOff(handOff)) {
      const { duration, times, frames } = sampleTracks(tracks);
      if (frames.length > 1) {
        const recorded = record(handOff, frames, times, onFrame);
        const animations = animate(recorded, duration);
        let done = false;
        let raf2 = 0;
        const onTick = handOff.onTick;
        const finish = () => {
          if (done) {
            return;
          }
          done = true;
          cancelAnimationFrame(raf2);
          const last2 = frames[frames.length - 1];
          onTick == null ? void 0 : onTick(last2);
          onFrame(last2);
          animations.forEach((a) => a.cancel());
          settleStyles(recorded);
          onDone == null ? void 0 : onDone();
        };
        const tick = () => {
          var _a;
          if (done) {
            return;
          }
          const values = valuesAt(
            frames,
            times,
            currentTimeOf(animations)
          );
          onTick == null ? void 0 : onTick(values);
          (_a = getSpringObserver()) == null ? void 0 : _a({
            positions: values,
            velocities: values.map(() => 0),
            targets: tracks.map((t) => t.target),
            settled: false
          });
          raf2 = requestAnimationFrame(tick);
        };
        if (onTick || getSpringObserver()) {
          raf2 = requestAnimationFrame(tick);
        }
        animations[0].onfinish = finish;
        return () => {
          if (done) {
            return duration;
          }
          done = true;
          cancelAnimationFrame(raf2);
          const elapsed2 = currentTimeOf(animations);
          const values = valuesAt(frames, times, elapsed2);
          animations.forEach((a) => a.cancel());
          onFrame(values);
          settleStyles(recorded);
          return elapsed2;
        };
      }
    }
    let raf = 0;
    let last = Date.now();
    let elapsed = 0;
    const states = tracks.map((t) => ({
      position: t.from,
      velocity: t.velocity
    }));
    const frame = () => {
      var _a, _b;
      const now = Date.now();
      const dt = Math.min(Math.max(now - last, 0), MAX_FRAME_MS) * getMotionTimeScale();
      last = now;
      elapsed += dt;
      let settled = true;
      tracks.forEach((t, i) => {
        states[i] = stepSpring(states[i], t.target, dt, t);
        if (!isSpringSettled(
          states[i],
          t.target,
          t.restDelta,
          t.restVelocity
        )) {
          settled = false;
        }
      });
      if (settled) {
        const targets = tracks.map((t) => t.target);
        (_a = handOff == null ? void 0 : handOff.onTick) == null ? void 0 : _a.call(handOff, targets);
        onFrame(targets);
        onDone == null ? void 0 : onDone();
        return;
      }
      const positions = states.map((s) => s.position);
      (_b = handOff == null ? void 0 : handOff.onTick) == null ? void 0 : _b.call(handOff, positions);
      onFrame(positions);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      return elapsed;
    };
  }
  const autoplaySettings = {
    autoplay: true,
    slideShowAutoplay: false,
    slideShowInterval: 5e3,
    progressBar: true,
    forceSlideShowAutoplay: false,
    autoplayControls: true,
    kenBurns: false,
    appendAutoplayControlsTo: ".lg-toolbar"
  };
  var __defProp = Object.defineProperty;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  class Autoplay {
    constructor(instance) {
      this.running = false;
      this.timer = null;
      this.progressTimer = null;
      this.waitingFor = null;
      this.startedFromLoad = false;
      this.kenBurns = null;
      this.departing = null;
      this.exiting = null;
      this.pendingKenBurns = null;
      this.core = instance;
      this.settings = __spreadValues(__spreadValues({}, autoplaySettings), this.core.settings);
      return this;
    }
    init() {
      this.core.registerDefaultIcons(autoplayDefaultIcons);
      if (!this.settings.autoplay) {
        return;
      }
      this.fromAuto = true;
      this.pausedOnTouchDrag = false;
      this.pausedOnSlideChange = false;
      if (this.settings.autoplayControls) {
        this.controls();
      }
      if (this.settings.progressBar) {
        this.core.outer.append(
          '<div class="lg-progress-bar"><div class="lg-progress"></div></div>'
        );
      }
      this.core.LGel.on(
        `${lGEvents.slideItemLoad}.autoplay`,
        (event) => {
          if (this.settings.slideShowAutoplay && !this.startedFromLoad) {
            this.startedFromLoad = true;
            this.startAutoPlay();
            return;
          }
          if (this.running && this.waitingFor === event.detail.index) {
            this.countdown(event.detail.index);
          }
        }
      );
      const pause = () => {
        if (this.running) {
          this.stopAutoPlay();
          this.pausedOnTouchDrag = true;
        }
      };
      const resume = () => {
        if (!this.running && this.pausedOnTouchDrag) {
          this.startAutoPlay();
          this.pausedOnTouchDrag = false;
        }
      };
      this.core.LGel.on(`${lGEvents.dragStart}.autoplay`, pause);
      this.core.LGel.on(`${lGEvents.dragEnd}.autoplay`, resume);
      this.core.outer.on("touchstart.lg.autoplay", pause);
      this.core.outer.on(
        "touchend.lg.autoplay touchcancel.lg.autoplay",
        resume
      );
      this.core.LGel.on(`${lGEvents.beforeSlide}.autoplay`, () => {
        if (!this.fromAuto && this.running) {
          this.stopAutoPlay();
          this.pausedOnSlideChange = true;
        } else {
          this.pausedOnSlideChange = false;
        }
        this.fromAuto = false;
      });
      this.core.LGel.on(`${lGEvents.afterSlide}.autoplay`, () => {
        for (const run of [this.departing, this.kenBurns, this.exiting]) {
          if (run && run.index !== this.core.index) {
            this.clearKenBurns(run);
          }
        }
        if (this.pausedOnSlideChange && !this.running && this.settings.forceSlideShowAutoplay) {
          this.startAutoPlay();
          this.pausedOnSlideChange = false;
        }
      });
    }
    /**
     * Start the dwell drift on the slide on screen: the photo scales
     * toward the item's focal point over the cycle, one style write per
     * frame. Off under reduced motion. A drift still on another slide
     * (the one the advance is leaving) holds until that slide has gone.
     */
    startKenBurns(index) {
      var _a, _b, _c, _d;
      if (!this.settings.kenBurns || this.core.settings.motion === "reduced") {
        return;
      }
      if (((_a = this.kenBurns) == null ? void 0 : _a.index) === index) {
        return;
      }
      if (((_b = this.exiting) == null ? void 0 : _b.index) === index) {
        this.pendingKenBurns = index;
        return;
      }
      if (this.kenBurns) {
        if (this.departing) {
          this.clearKenBurns(this.departing);
        }
        this.departing = this.freezeKenBurns(this.kenBurns);
        this.kenBurns = null;
      }
      const img = (_c = this.core.getSlideItem(index).get()) == null ? void 0 : _c.querySelector(".lg-object");
      if (!img) {
        return;
      }
      const run = {
        index,
        img,
        raf: null,
        scale: 1,
        cancelExit: null
      };
      this.kenBurns = run;
      img.style.transformOrigin = getKenBurnsOrigin(
        (_d = this.core.galleryItems[index]) == null ? void 0 : _d.focalPoint
      );
      img.style.willChange = "transform";
      const dwell = this.cycleDuration();
      let startedAt = null;
      const tick = (now) => {
        run.raf = null;
        startedAt != null ? startedAt : startedAt = now;
        run.scale = getKenBurnsScale(now - startedAt, dwell);
        img.style.transform = getKenBurnsTransform(run.scale);
        if (run.scale < KEN_BURNS_SCALE) {
          run.raf = requestAnimationFrame(tick);
        }
      };
      run.raf = requestAnimationFrame(tick);
    }
    /** Hold a drift where it is: the loop stops, the scale stays. */
    freezeKenBurns(run) {
      if (run.raf !== null) {
        cancelAnimationFrame(run.raf);
        run.raf = null;
      }
      return run;
    }
    /**
     * Ease the photo back to rest on the drift spring, from wherever the
     * dwell left it, instead of snapping: a touch, a drag, a stop.
     */
    exitKenBurns() {
      const run = this.kenBurns;
      if (!run) {
        return;
      }
      this.kenBurns = null;
      this.pendingKenBurns = null;
      this.freezeKenBurns(run);
      if (run.scale <= 1 || run.cancelExit) {
        this.clearKenBurns(run);
        return;
      }
      if (this.exiting) {
        this.clearKenBurns(this.exiting);
      }
      this.exiting = run;
      const cancel = runSprings(
        [getKenBurnsExit(run.scale)],
        ([scale]) => {
          run.img.style.transform = getKenBurnsTransform(scale);
        },
        () => {
          const pending = this.pendingKenBurns;
          this.clearKenBurns(run);
          if (pending !== null && this.running && pending === this.core.index) {
            this.startKenBurns(pending);
          }
        },
        { elements: [run.img] }
      );
      run.cancelExit = () => {
        cancel();
      };
    }
    /** Drop a drift at once: its loop, its exit, its styles. */
    clearKenBurns(run) {
      this.freezeKenBurns(run);
      const cancelExit = run.cancelExit;
      run.cancelExit = null;
      cancelExit == null ? void 0 : cancelExit();
      run.img.style.transform = "";
      run.img.style.transformOrigin = "";
      run.img.style.willChange = "";
      if (this.kenBurns === run) {
        this.kenBurns = null;
      }
      if (this.departing === run) {
        this.departing = null;
      }
      if (this.exiting === run) {
        this.exiting = null;
        this.pendingKenBurns = null;
      }
    }
    cycleDuration() {
      return this.core.settings.speed + this.settings.slideShowInterval;
    }
    /**
     * Restart the progress bar from zero. Two-phase: the bar must paint at
     * width 0 before `lg-start` lands, or a bar that was already full
     * renders full again instead of animating.
     */
    showProgressBar() {
      if (!this.settings.progressBar) {
        return;
      }
      this.resetProgressBar();
      this.progressTimer = setTimeout(() => {
        this.progressTimer = null;
        if (!this.running || this.timer === null) {
          return;
        }
        this.core.outer.find(".lg-progress").css(
          "transition",
          "width " + this.cycleDuration() + "ms ease 0s"
        );
        this.core.outer.find(".lg-progress-bar").addClass("lg-start");
      }, 20);
    }
    resetProgressBar() {
      if (this.progressTimer !== null) {
        clearTimeout(this.progressTimer);
        this.progressTimer = null;
      }
      this.core.outer.find(".lg-progress").removeAttr("style");
      this.core.outer.find(".lg-progress-bar").removeClass("lg-start");
    }
    // Manage autoplay via play/stop buttons
    controls() {
      var _a, _b;
      const _html = `<button aria-label="${(_b = (_a = this.settings.autoplayPluginStrings) == null ? void 0 : _a.toggleAutoplay) != null ? _b : this.core.settings.strings.toggleAutoplay}" type="button" class="lg-autoplay-button lg-icon"></button>`;
      this.core.outer.find(this.settings.appendAutoplayControlsTo).append(_html);
      this.core.outer.find(".lg-autoplay-button").first().on("click.lg.autoplay", () => {
        if (this.core.outer.hasClass("lg-show-autoplay")) {
          this.stopAutoPlay();
        } else {
          if (!this.running) {
            this.startAutoPlay();
          }
        }
      });
    }
    isSlideLoaded(index) {
      return this.core.getSlideItem(index).hasClass("lg-complete_");
    }
    clearTimer() {
      if (this.timer !== null) {
        clearTimeout(this.timer);
        this.timer = null;
      }
      this.waitingFor = null;
    }
    /**
     * Arm the countdown for the slide at `index`. A slide that is still
     * loading holds the countdown (and the progress bar at zero) until its
     * slideItemLoad arrives, so a slow connection never skips past images
     * the viewer has not seen.
     */
    schedule(index) {
      this.clearTimer();
      if (this.isSlideLoaded(index)) {
        this.countdown(index);
        return;
      }
      this.waitingFor = index;
      this.resetProgressBar();
    }
    /** Count the dwell of the slide at `index` down, its drift with it. */
    countdown(index) {
      this.clearTimer();
      this.timer = setTimeout(() => {
        this.timer = null;
        this.advance();
      }, this.cycleDuration());
      this.showProgressBar();
      this.startKenBurns(index);
    }
    advance() {
      if (this.core.lgBusy) {
        this.countdown(this.core.index);
        return;
      }
      const target = this.core.index + 1 < this.core.galleryItems.length ? this.core.index + 1 : 0;
      this.core.LGel.trigger(lGEvents.autoplay, {
        index: target
      });
      this.fromAuto = true;
      this.core.slide(target, false, false, "next");
      if (this.running) {
        this.schedule(target);
      }
    }
    // Autostart gallery
    startAutoPlay() {
      if (this.running) {
        return;
      }
      this.running = true;
      this.core.outer.addClass("lg-show-autoplay");
      this.core.LGel.trigger(lGEvents.autoplayStart, {
        index: this.core.index
      });
      this.schedule(this.core.index);
    }
    // cancel Autostart
    stopAutoPlay() {
      if (this.running) {
        this.core.LGel.trigger(lGEvents.autoplayStop, {
          index: this.core.index
        });
        this.core.outer.removeClass("lg-show-autoplay");
      }
      this.running = false;
      this.clearTimer();
      this.resetProgressBar();
      this.exitKenBurns();
    }
    /** Drop every drift at once: a close or a destroy, nothing to ease. */
    clearAllKenBurns() {
      for (const run of [this.kenBurns, this.departing, this.exiting]) {
        if (run) {
          this.clearKenBurns(run);
        }
      }
      this.pendingKenBurns = null;
    }
    closeGallery() {
      this.clearAllKenBurns();
      this.stopAutoPlay();
    }
    destroy() {
      this.clearAllKenBurns();
      this.stopAutoPlay();
      if (this.settings.autoplay) {
        this.core.outer.find(".lg-progress-bar").remove();
      }
      this.core.LGel.off(".lg.autoplay");
      this.core.LGel.off(".autoplay");
      this.core.outer.off(".lg.autoplay");
    }
  }
  return Autoplay;
});
//# sourceMappingURL=lg-autoplay.umd.js.map
