(function(global, factory) {
  typeof exports === "object" && typeof module !== "undefined" ? module.exports = factory() : typeof define === "function" && define.amd ? define(factory) : (global = typeof globalThis !== "undefined" ? globalThis : global || self, global.lgRotate = factory());
})(this, function() {
  "use strict";/*!
 * lightgallery | 3.0.0 | November 4th 2026
 * http://www.lightgalleryjs.com/
 * Copyright (c) 2020 Sachin Neravath;
 * @license GPLv3
 */

  const SPRING_SETTLE_DAMPING = 1;
  const SPRING_NATURAL_FREQUENCY = 12;
  const DECELERATION_RATE = 0.995;
  function project(velocity, decelerationRate = DECELERATION_RATE) {
    return velocity * decelerationRate / (1 - decelerationRate);
  }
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
  function springStateAt(from, velocity, target, config = {}, tMs) {
    return stepSpring(
      { position: from, velocity },
      target,
      Math.max(tMs, 0),
      config
    );
  }
  const rotateDefaultIcons = {
    rotateLeft: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M554 764.667q126-16 213-112t87-226-87-226-213-112v86q92 16 153 87t61 165-61 165-153 87v-166l-194 190 194 194v-132zM302 156.667l62 62q46-34 106-44v-86q-96 12-168 68zM260 384.667q10-58 42-106l-60-60q-56 74-68 166h86zM304 574.667q-36-52-44-106h-86q12 90 70 166z"/></svg>',
    rotateRight: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M720 278.667q34 46 44 106h86q-12-92-68-166zM554 174.667q60 10 106 44l62-62q-72-56-168-68v86zM850 468.667h-86q-10 60-44 106l62 60q58-72 68-166zM664 702.667l-194-190v166q-92-16-153-87t-61-165 61-165 153-87v-86q-126 16-213 112t-87 226 87 226 213 112v132z"/></svg>',
    flipHorizontal: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M896 554.667l-170-170v128h-300v84h300v128zM298 468.667v-128h300v-84h-300v-128l-170 170z"/></svg>',
    flipVertical: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M384 810.667l170-170h-128v-300h-84v300h-128zM682 212.667h128l-170-170-170 170h128v300h84v-300z"/></svg>'
  };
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
  const SETTLE_FACTOR_1PCT = 6.64;
  const MIN_NAV_SPEED_MS = 1;
  function getNavSpring(speedMs) {
    const seconds = Math.max(speedMs, MIN_NAV_SPEED_MS) / 1e3;
    return {
      dampingRatio: SPRING_SETTLE_DAMPING,
      naturalFrequency: SETTLE_FACTOR_1PCT / seconds
    };
  }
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
  function getFlightStateAt(tracks, tMs) {
    const states = tracks.map(
      (track) => springStateAt(track.from, track.velocity, track.target, track, tMs)
    );
    return {
      values: states.map((s) => s.position),
      velocities: states.map((s) => s.velocity)
    };
  }
  const ROTATE_REST_VELOCITY = { angle: 0, scaleX: 0, scaleY: 0 };
  function getRotateTracks(from, to, spring, velocity = ROTATE_REST_VELOCITY) {
    return [
      __spreadProps(__spreadValues$1({}, spring), {
        from: from.angle,
        velocity: velocity.angle,
        target: to.angle
      }),
      __spreadProps(__spreadValues$1(__spreadValues$1({}, spring), SCALE_REST), {
        from: from.scaleX,
        velocity: velocity.scaleX,
        target: to.scaleX
      }),
      __spreadProps(__spreadValues$1(__spreadValues$1({}, spring), SCALE_REST), {
        from: from.scaleY,
        velocity: velocity.scaleY,
        target: to.scaleY
      })
    ];
  }
  function getRotateStateAt(tracks, tMs) {
    const { values, velocities } = getFlightStateAt(tracks, tMs);
    return {
      pose: { angle: values[0], scaleX: values[1], scaleY: values[2] },
      velocity: {
        angle: velocities[0],
        scaleX: velocities[1],
        scaleY: velocities[2]
      }
    };
  }
  function formatRotateTransform(pose) {
    return `rotate(${pose.angle}deg) scale3d(${pose.scaleX}, ${pose.scaleY}, 1)`;
  }
  const ROTATE_FLICK_DECELERATION = 0.98;
  const ROTATE_FLICK_MAX_DEGREES = 45;
  function getRotateSnap(startAngle, twistDegrees, velocityDegPerMs) {
    const thrown = project(velocityDegPerMs, ROTATE_FLICK_DECELERATION);
    const carried = Math.sign(thrown) * Math.min(Math.abs(thrown), ROTATE_FLICK_MAX_DEGREES);
    const landed = startAngle + twistDegrees + carried;
    const angle = Math.round(landed / 90) * 90 || 0;
    return {
      angle,
      quarterTurns: Math.round((angle - startAngle) / 90) || 0
    };
  }
  function isOrientationSwapped(slice) {
    const normalized = (slice.rotate % 360 + 360) % 360;
    return normalized === 90 || normalized === 270;
  }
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
  const lGEvents = {
    slideItemLoad: "lgSlideItemLoad",
    beforeSlide: "lgBeforeSlide",
    rotateLeft: "lgRotateLeft",
    rotateRight: "lgRotateRight",
    flipHorizontal: "lgFlipHorizontal",
    flipVertical: "lgFlipVertical"
  };
  const rotateSettings = {
    rotate: true,
    rotateSpeed: 400,
    rotateLeft: true,
    rotateRight: true,
    flipHorizontal: true,
    flipVertical: true,
    pinchToRotate: true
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
  const REST_POSE = { angle: 0, scaleX: 1, scaleY: 1 };
  const REST_VELOCITY = { angle: 0, scaleX: 0, scaleY: 0 };
  const samePose = (a, b) => a.angle === b.angle && a.scaleX === b.scaleX && a.scaleY === b.scaleY;
  const restingTransform = (pose) => samePose(pose, REST_POSE) ? "" : formatRotateTransform(pose);
  class Rotate {
    constructor(instance, $LG) {
      this.shown = {};
      this.core = instance;
      this.$LG = $LG;
      this.settings = __spreadValues(__spreadValues({}, rotateSettings), this.core.settings);
      return this;
    }
    buildTemplates() {
      var _a, _b, _c, _d, _e, _f, _g, _h;
      let rotateIcons = "";
      if (this.settings.flipVertical) {
        rotateIcons += `<button type="button" id="lg-flip-ver" aria-label="${(_b = (_a = this.settings.rotatePluginStrings) == null ? void 0 : _a.flipVertical) != null ? _b : this.core.settings.strings.flipVertical}" class="lg-flip-ver lg-icon"></button>`;
      }
      if (this.settings.flipHorizontal) {
        rotateIcons += `<button type="button" id="lg-flip-hor" aria-label="${(_d = (_c = this.settings.rotatePluginStrings) == null ? void 0 : _c.flipHorizontal) != null ? _d : this.core.settings.strings.flipHorizontal}" class="lg-flip-hor lg-icon"></button>`;
      }
      if (this.settings.rotateLeft) {
        rotateIcons += `<button type="button" id="lg-rotate-left" aria-label="${(_f = (_e = this.settings.rotatePluginStrings) == null ? void 0 : _e.rotateLeft) != null ? _f : this.core.settings.strings.rotateLeft}" class="lg-rotate-left lg-icon"></button>`;
      }
      if (this.settings.rotateRight) {
        rotateIcons += `<button type="button" id="lg-rotate-right" aria-label="${(_h = (_g = this.settings.rotatePluginStrings) == null ? void 0 : _g.rotateRight) != null ? _h : this.core.settings.strings.rotateRight}" class="lg-rotate-right lg-icon"></button>`;
      }
      this.core.$toolbar.append(rotateIcons);
    }
    init() {
      this.core.registerDefaultIcons(rotateDefaultIcons);
      if (!this.settings.rotate) {
        return;
      }
      this.buildTemplates();
      this.rotateValuesList = {};
      if (this.settings.pinchToRotate) {
        this.gesture = this.createGesture();
        this.core.rotateGesture = this.gesture;
      }
      this.core.LGel.on(`${lGEvents.slideItemLoad}.rotate`, (event) => {
        const { index } = event.detail;
        const rotateEl = this.core.getSlideItem(index).find(".lg-img-rotate").get();
        if (!rotateEl) {
          const imageWrap = this.core.getSlideItem(index).find(".lg-object").first();
          imageWrap.wrap("lg-img-rotate");
        }
      });
      this.core.outer.find("#lg-rotate-left").first().on("click.lg", this.rotateLeft.bind(this));
      this.core.outer.find("#lg-rotate-right").first().on("click.lg", this.rotateRight.bind(this));
      this.core.outer.find("#lg-flip-hor").first().on("click.lg", this.flipHorizontal.bind(this));
      this.core.outer.find("#lg-flip-ver").first().on("click.lg", this.flipVertical.bind(this));
      this.core.LGel.on(`${lGEvents.beforeSlide}.rotate`, (event) => {
        this.settleTurn();
        if (!this.rotateValuesList[event.detail.index]) {
          this.rotateValuesList[event.detail.index] = {
            rotate: 0,
            flipHorizontal: 1,
            flipVertical: 1
          };
        }
      });
      this.$LG(window).on(`resize.lg.rotate.global${this.core.lgId}`, () => {
        if (this.core.lgOpened && this.rotateValuesList[this.core.index] && this.isImageOrientationChanged()) {
          this.applyStyles();
        }
      });
    }
    // At 90/270 degrees the image's rendered width runs vertically, so it
    // must be scaled down to keep fitting the stage; rotation never
    // upscales. Offset dimensions ignore transforms, so measuring stays
    // correct regardless of the current rotation.
    getFitScale(index = this.core.index) {
      const rotateValue = this.rotateValuesList[index];
      const normalized = (rotateValue.rotate % 360 + 360) % 360;
      if (normalized !== 90 && normalized !== 270) {
        return 1;
      }
      const $rotateEl = this.core.getSlideItem(index).find(".lg-img-rotate").first();
      const stage = $rotateEl.get();
      const image = stage && stage.querySelector(".lg-object");
      if (!stage || !image) {
        return 1;
      }
      const imageWidth = image.offsetWidth;
      const imageHeight = image.offsetHeight;
      const stageWidth = stage.clientWidth;
      const stageHeight = stage.clientHeight;
      if (!imageWidth || !imageHeight || !stageWidth || !stageHeight) {
        return 1;
      }
      return Math.min(stageWidth / imageHeight, stageHeight / imageWidth, 1);
    }
    /** The pose a slide's stored values ask for. */
    getTargetPose(index = this.core.index) {
      const rotateValue = this.rotateValuesList[index];
      const fitScale = this.getFitScale(index);
      return {
        angle: rotateValue.rotate,
        scaleX: rotateValue.flipHorizontal * fitScale,
        scaleY: rotateValue.flipVertical * fitScale
      };
    }
    /**
     * Bring a slide's wrapper to its stored pose: on springs that settle
     * in `rotateSpeed` (a press mid-turn continues from the running pose
     * and velocity; a twist's release from the pose the fingers left,
     * `live`), or at once with motion reduced or a speed of 0. The
     * wrapper rides the compositor for the run.
     */
    applyStyles(live, index = this.core.index) {
      var _a;
      const wrapper = this.core.getSlideItem(index).find(".lg-img-rotate").first().get();
      if (!wrapper) {
        return;
      }
      const target = this.getTargetPose(index);
      let from = (_a = this.shown[index]) != null ? _a : REST_POSE;
      let velocity;
      let events = [];
      if (live) {
        this.settleTurn();
        from = live.pose;
        velocity = live.velocity;
      } else if (this.turn && this.turn.index === index) {
        const turn2 = this.turn;
        this.turn = void 0;
        const state = getRotateStateAt(turn2.tracks, turn2.cancel());
        from = state.pose;
        velocity = state.velocity;
        events = turn2.events;
      } else {
        this.settleTurn();
      }
      const instant = this.core.settings.motion === "reduced" || !(this.settings.rotateSpeed > 0) || // Fingers that lifted where the pose rests: nothing to run.
      !!live && samePose(from, target) && samePose(velocity, REST_VELOCITY);
      if (instant) {
        wrapper.style.transitionProperty = "";
        wrapper.style.transform = restingTransform(target);
        this.shown[index] = target;
        this.fireEvents(events);
        return;
      }
      const tracks = getRotateTracks(
        from,
        target,
        getNavSpring(this.settings.rotateSpeed),
        velocity
      );
      const render = ([angle = 0, scaleX = 1, scaleY = 1]) => {
        wrapper.style.transform = formatRotateTransform({
          angle,
          scaleX,
          scaleY
        });
      };
      wrapper.style.transitionProperty = "none";
      render(tracks.map((track) => track.from));
      const turn = {
        index,
        wrapper,
        target,
        tracks,
        cancel: () => 0,
        events
      };
      turn.cancel = runSprings(
        tracks,
        render,
        () => {
          if (this.turn === turn) {
            this.turn = void 0;
          }
          this.landTurn(turn);
        },
        { elements: [wrapper] }
      );
      this.turn = turn;
    }
    /**
     * The twist the pinch calls into: the wrapper follows the fingers'
     * line while they hold it, and their release picks the quarter turn
     * the stored values keep, on the same springs a press runs.
     */
    createGesture() {
      const livePose = (twist) => ({
        angle: twist.start.angle + twist.delta,
        scaleX: twist.start.scaleX,
        scaleY: twist.start.scaleY
      });
      return {
        begin: (index) => {
          this.twist = void 0;
          if (!this.rotateValuesList[index]) {
            this.rotateValuesList[index] = {
              rotate: 0,
              flipHorizontal: 1,
              flipVertical: 1
            };
          }
          const wrapper = this.core.getSlideItem(index).find(".lg-img-rotate").first().get();
          if (!wrapper) {
            this.settleTurn();
            return void 0;
          }
          let start;
          let events = [];
          let written = false;
          const turn = this.turn;
          if (turn && turn.index === index) {
            this.turn = void 0;
            start = getRotateStateAt(turn.tracks, turn.cancel()).pose;
            events = turn.events;
            wrapper.style.transitionProperty = "none";
            wrapper.style.transform = formatRotateTransform(start);
            written = true;
          } else {
            this.settleTurn();
            start = this.getTargetPose(index);
          }
          this.shown[index] = start;
          this.twist = {
            index,
            wrapper,
            start,
            delta: 0,
            events,
            written
          };
          return { angle: start.angle, fit: Math.abs(start.scaleX) };
        },
        move: (delta) => {
          const twist = this.twist;
          if (!twist) {
            return;
          }
          if (!twist.written) {
            twist.wrapper.style.transitionProperty = "none";
            twist.written = true;
          }
          twist.delta = delta;
          twist.wrapper.style.transform = formatRotateTransform(
            livePose(twist)
          );
        },
        end: (delta, velocity) => {
          const twist = this.twist;
          this.twist = void 0;
          const index = twist ? twist.index : this.core.index;
          const values = this.rotateValuesList[index];
          if (!twist || !values) {
            return { angle: 0, fit: 1 };
          }
          const previous = values.rotate;
          const snap = getRotateSnap(twist.start.angle, delta, velocity);
          if (!twist.written && snap.angle === previous) {
            const target2 = this.getTargetPose(index);
            return {
              angle: target2.angle,
              fit: Math.abs(target2.scaleX)
            };
          }
          values.rotate = snap.angle;
          const target = this.getTargetPose(index);
          twist.delta = delta;
          this.applyStyles(
            {
              pose: livePose(twist),
              velocity: { angle: velocity, scaleX: 0, scaleY: 0 }
            },
            index
          );
          this.carryEvents(twist, index);
          if (snap.angle !== previous) {
            this.triggerEvents(
              snap.angle > previous ? lGEvents.rotateRight : lGEvents.rotateLeft,
              { rotate: values.rotate, gesture: true }
            );
          }
          return { angle: target.angle, fit: Math.abs(target.scaleX) };
        },
        cancel: () => {
          const twist = this.twist;
          this.twist = void 0;
          if (!twist || !twist.written) {
            return;
          }
          this.applyStyles(
            { pose: livePose(twist), velocity: REST_VELOCITY },
            twist.index
          );
          this.carryEvents(twist, twist.index);
        }
      };
    }
    /**
     * The events of the turn a twist took over: queued on the twist's
     * own turn to fire when it lands, fired now when it landed at once.
     */
    carryEvents(twist, index) {
      if (!twist.events.length) {
        return;
      }
      if (this.turn && this.turn.index === index) {
        this.turn.events.unshift(...twist.events.splice(0));
      } else {
        this.fireEvents(twist.events);
      }
    }
    /** A turn in flight lands on its target at once (a slide change, the close). */
    settleTurn() {
      const turn = this.turn;
      if (!turn) {
        return;
      }
      this.turn = void 0;
      turn.cancel();
      this.landTurn(turn);
    }
    landTurn(turn) {
      turn.wrapper.style.transitionProperty = "";
      turn.wrapper.style.transform = restingTransform(turn.target);
      this.shown[turn.index] = turn.target;
      this.fireEvents(turn.events);
    }
    fireEvents(events) {
      events.splice(0).forEach(({ name, detail }) => {
        this.core.LGel.trigger(name, detail);
      });
    }
    rotateLeft() {
      this.rotateValuesList[this.core.index].rotate -= 90;
      this.applyStyles();
      this.triggerEvents(lGEvents.rotateLeft, {
        rotate: this.rotateValuesList[this.core.index].rotate
      });
    }
    rotateRight() {
      this.rotateValuesList[this.core.index].rotate += 90;
      this.applyStyles();
      this.triggerEvents(lGEvents.rotateRight, {
        rotate: this.rotateValuesList[this.core.index].rotate
      });
    }
    getCurrentRotation(el) {
      if (!el) {
        return 0;
      }
      const st = this.$LG(el).style();
      const tm = st.getPropertyValue("-webkit-transform") || st.getPropertyValue("-moz-transform") || st.getPropertyValue("-ms-transform") || st.getPropertyValue("-o-transform") || st.getPropertyValue("transform") || "none";
      if (tm !== "none") {
        const values = tm.split("(")[1].split(")")[0].split(",");
        if (values) {
          const angle = Math.round(
            Math.atan2(values[1], values[0]) * (180 / Math.PI)
          );
          return angle < 0 ? angle + 360 : angle;
        }
      }
      return 0;
    }
    flipHorizontal() {
      const rotateAxis = isOrientationSwapped(
        this.rotateValuesList[this.core.index]
      ) ? "flipVertical" : "flipHorizontal";
      this.rotateValuesList[this.core.index][rotateAxis] *= -1;
      this.applyStyles();
      this.triggerEvents(lGEvents.flipHorizontal, {
        flipHorizontal: this.rotateValuesList[this.core.index][rotateAxis]
      });
    }
    flipVertical() {
      const rotateAxis = isOrientationSwapped(
        this.rotateValuesList[this.core.index]
      ) ? "flipHorizontal" : "flipVertical";
      this.rotateValuesList[this.core.index][rotateAxis] *= -1;
      this.applyStyles();
      this.triggerEvents(lGEvents.flipVertical, {
        flipVertical: this.rotateValuesList[this.core.index][rotateAxis]
      });
    }
    /** The turn's event fires when its springs rest (at once without a turn). */
    triggerEvents(event, detail) {
      if (this.turn && this.turn.index === this.core.index) {
        this.turn.events.push({ name: event, detail });
        return;
      }
      this.core.LGel.trigger(event, detail);
    }
    isImageOrientationChanged() {
      const rotateValue = this.rotateValuesList[this.core.index];
      const isRotated = Math.abs(rotateValue.rotate) % 360 !== 0;
      const ifFlippedHor = rotateValue.flipHorizontal < 0;
      const ifFlippedVer = rotateValue.flipVertical < 0;
      return isRotated || ifFlippedHor || ifFlippedVer;
    }
    closeGallery() {
      if (!this.settings.rotate) return;
      if (this.isImageOrientationChanged()) {
        this.core.getSlideItem(this.core.index).css("opacity", 0);
      }
      this.settleTurn();
      this.twist = void 0;
      this.core.outer.find(".lg-img-rotate").css("transform", "");
      this.shown = {};
      this.rotateValuesList = {};
    }
    destroy() {
      this.settleTurn();
      this.twist = void 0;
      if (this.core.rotateGesture === this.gesture) {
        this.core.rotateGesture = void 0;
      }
      this.gesture = void 0;
      this.core.LGel.off(".lg.rotate");
      this.core.LGel.off(".rotate");
      this.$LG(window).off(`.lg.rotate.global${this.core.lgId}`);
    }
  }
  return Rotate;
});
//# sourceMappingURL=lg-rotate.umd.js.map
