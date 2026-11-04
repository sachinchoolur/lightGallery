(function(global, factory) {
  typeof exports === "object" && typeof module !== "undefined" ? module.exports = factory() : typeof define === "function" && define.amd ? define(factory) : (global = typeof globalThis !== "undefined" ? globalThis : global || self, global.lgZoom = factory());
})(this, function() {
  "use strict";/*!
 * lightgallery | 3.0.0 | November 4th 2026
 * http://www.lightgalleryjs.com/
 * Copyright (c) 2020 Sachin Neravath;
 * @license GPLv3
 */

  const SPRING_SETTLE_DAMPING = 1;
  const SPRING_BOUNCE_DAMPING = 0.82;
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
  const RUBBER_BAND_STIFFNESS = 0.55;
  function getRubberBand(overshoot, limit, stiffness = RUBBER_BAND_STIFFNESS) {
    if (overshoot === 0 || limit <= 0) {
      return 0;
    }
    const x = Math.abs(overshoot);
    return Math.sign(overshoot) * (1 - 1 / (x * stiffness / limit + 1)) * limit;
  }
  const DOUBLE_TAP_MS = 300;
  const DOUBLE_TAP_RADIUS = 30;
  const TAP_SLOP = 15;
  function tapHasMoved(tap, toX, toY) {
    const dx = toX - tap.x;
    const dy = toY - tap.y;
    return dx * dx + dy * dy > TAP_SLOP * TAP_SLOP;
  }
  function isDoubleTap(first, next) {
    if (!first || first.moved || !first.lifted) {
      return false;
    }
    if (next.t - first.t > DOUBLE_TAP_MS) {
      return false;
    }
    const dx = next.x - first.x;
    const dy = next.y - first.y;
    return dx * dx + dy * dy <= DOUBLE_TAP_RADIUS * DOUBLE_TAP_RADIUS;
  }
  function completesDoubleTap(second, t) {
    return !second.moved && t - second.t <= DOUBLE_TAP_MS;
  }
  function parseImageSize(lgSize, viewportWidth) {
    if (!lgSize) {
      return void 0;
    }
    let size = lgSize;
    const responsiveSizes = lgSize.split(",");
    if (responsiveSizes[1]) {
      for (let i = 0; i < responsiveSizes.length; i++) {
        const candidate = responsiveSizes[i].trim();
        const responsiveWidth = parseInt(candidate.split("-")[2], 10);
        if (responsiveWidth > viewportWidth) {
          size = candidate;
          break;
        }
        if (i === responsiveSizes.length - 1) {
          size = candidate;
        }
      }
    }
    const parts = size.trim().split("-");
    const width = parseInt(parts[0], 10);
    const height = parseInt(parts[1], 10);
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      return void 0;
    }
    return { width, height };
  }
  function fitImageSize(size, containerWidth, containerHeight) {
    const maxWidth = Math.min(containerWidth, size.width);
    const maxHeight = Math.min(containerHeight, size.height);
    const ratio = Math.min(maxWidth / size.width, maxHeight / size.height);
    return { width: size.width * ratio, height: size.height * ratio };
  }
  const zoomDefaultIcons = {
    zoomIn: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M512 512.667h-86v-86h-42v86h-86v42h86v86h42v-86h86v-42zM406 340.667q80 0 136 56t56 136-56 136-136 56-136-56-56-136 56-136 136-56zM662 340.667l212-212-64-64-212 212v34l-12 12q-76-66-180-66-116 0-197 80t-81 196 81 197 197 81 196-81 80-197q0-104-66-180l12-12h34z"/></svg>',
    zoomOut: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M298 554.667h214v-42h-214v42zM406 340.667q80 0 136 56t56 136-56 136-136 56-136-56-56-136 56-136 136-56zM662 340.667l212-212-64-64-212 212v34l-12 12q-76-66-180-66-116 0-197 80t-81 196 81 197 197 81 196-81 80-197q0-104-66-180l12-12h34z"/></svg>',
    actualSize: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M384 853.334h426.667q53 0 90.5-37.5t37.5-90.5v-426.667q0-53-37.5-90.5t-90.5-37.5h-426.667q-53 0-90.5 37.5t-37.5 90.5v426.667q0 53 37.5 90.5t90.5 37.5zM170.667 675.334v-547.333q0-17.667 12.5-30.167t30.167-12.5h547.333q-13.333-37.667-46.333-61.5t-74.333-23.833h-426.667q-53 0-90.5 37.5t-37.5 90.5v426.667q0 41.333 23.833 74.333t61.5 46.333zM810.667 768h-426.667q-17.667 0-30.167-12.5t-12.5-30.167v-426.667q0-17.667 12.5-30.167t30.167-12.5h426.667q17.667 0 30.167 12.5t12.5 30.167v426.667q0 17.667-12.5 30.167t-30.167 12.5z"/></svg>'
  };
  function getPanBounds(imageWidth, imageHeight, containerWidth, containerHeight, scale) {
    return {
      maxX: Math.max(0, (imageWidth * scale - containerWidth) / 2),
      maxY: Math.max(0, (imageHeight * scale - containerHeight) / 2)
    };
  }
  function getActualSizeScale(naturalWidth, renderedWidth) {
    if (!renderedWidth) {
      return 2;
    }
    return naturalWidth / renderedWidth || 2;
  }
  function getPointZoomPan(point, prevPan, prevScale, newScale) {
    const ratio = newScale / prevScale;
    return {
      x: point.x - (point.x - prevPan.x) * ratio,
      y: point.y - (point.y - prevPan.y) * ratio
    };
  }
  function clampPanToStage(pan, bounds, stageBottomExtra) {
    const floorY = Math.min(-bounds.maxY + stageBottomExtra, bounds.maxY);
    return {
      x: Math.min(Math.max(pan.x, -bounds.maxX), bounds.maxX),
      y: Math.min(Math.max(pan.y, floorY), bounds.maxY)
    };
  }
  function rubberBandPanToStage(pan, bounds, stageBottomExtra, stageWidth, stageHeight) {
    const floorY = Math.min(-bounds.maxY + stageBottomExtra, bounds.maxY);
    const band = (value, min, max, limit) => {
      if (value > max) {
        return max + getRubberBand(value - max, limit);
      }
      if (value < min) {
        return min + getRubberBand(value - min, limit);
      }
      return value;
    };
    return {
      x: band(pan.x, -bounds.maxX, bounds.maxX, stageWidth),
      y: band(pan.y, floorY, bounds.maxY, stageHeight)
    };
  }
  function getPointerDistance(a, b) {
    return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
  }
  const PINCH_UNDER_LIMIT = 0.5;
  const PINCH_OVER_LIMIT = 0.5;
  function getPinchScale(startDistance, currentDistance, startScale, maxScale, infiniteZoom, pinchToCloseArmed = false) {
    if (startDistance <= 0) {
      return startScale;
    }
    let scale = currentDistance / startDistance * startScale;
    if (scale < 1 && !pinchToCloseArmed) {
      scale = 1 + getRubberBand(scale - 1, PINCH_UNDER_LIMIT);
    }
    const cap = Math.max(maxScale, 1);
    if (!infiniteZoom && scale > cap) {
      scale = cap + getRubberBand(scale - cap, PINCH_OVER_LIMIT * cap);
    }
    return scale;
  }
  function shouldCloseOnPinch(input) {
    return input.pinchToClose && input.closable && !input.twisted && input.scale < 1 && input.maxGestureScale <= 1;
  }
  function parseSrcset(srcset) {
    const candidates = [];
    if (typeof srcset !== "string") {
      return candidates;
    }
    for (const entry of srcset.split(",")) {
      const parts = entry.trim().split(/\s+/);
      const url = parts[0];
      if (!url) {
        continue;
      }
      const descriptor = parts[1];
      if (!descriptor) {
        candidates.push({ url, density: 1 });
        continue;
      }
      const value = parseFloat(descriptor);
      if (Number.isNaN(value) || value <= 0) {
        continue;
      }
      if (descriptor.endsWith("w")) {
        candidates.push({ url, width: value });
      } else if (descriptor.endsWith("x")) {
        candidates.push({ url, density: value });
      }
    }
    return candidates;
  }
  function matchesMedia(media, viewport) {
    if (!media) {
      return true;
    }
    const condition = /^\(\s*(min|max)-width:\s*([\d.]+)px\s*\)$/.exec(
      media.trim()
    );
    if (!condition) {
      return false;
    }
    const bound = parseFloat(condition[2]);
    return condition[1] === "min" ? viewport.width >= bound : viewport.width <= bound;
  }
  function getActualSizeWidth(item, viewport, naturalWidth) {
    if (item.width) {
      const declared = parseFloat(item.width);
      if (!Number.isNaN(declared) && declared > 0) {
        return declared;
      }
    }
    let candidates = [];
    const sources = Array.isArray(item.sources) ? item.sources : [];
    for (const source of sources) {
      if (matchesMedia(source.media, viewport)) {
        candidates = parseSrcset(source.srcset);
        break;
      }
    }
    if (!candidates.length && item.srcset) {
      candidates = parseSrcset(item.srcset);
    }
    const widths = candidates.map((candidate) => candidate.width).filter((width) => width !== void 0);
    if (widths.length) {
      return Math.max(...widths);
    }
    const natural = parseImageSize(item.lgSize, viewport.width);
    if (natural && natural.width > 0) {
      return natural.width;
    }
    return naturalWidth;
  }
  var __defProp$2 = Object.defineProperty;
  var __defProps$2 = Object.defineProperties;
  var __getOwnPropDescs$2 = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols$2 = Object.getOwnPropertySymbols;
  var __hasOwnProp$2 = Object.prototype.hasOwnProperty;
  var __propIsEnum$2 = Object.prototype.propertyIsEnumerable;
  var __defNormalProp$2 = (obj, key, value) => key in obj ? __defProp$2(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues$2 = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp$2.call(b, prop))
        __defNormalProp$2(a, prop, b[prop]);
    if (__getOwnPropSymbols$2)
      for (var prop of __getOwnPropSymbols$2(b)) {
        if (__propIsEnum$2.call(b, prop))
          __defNormalProp$2(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps$2 = (a, b) => __defProps$2(a, __getOwnPropDescs$2(b));
  const MOTION_SPRINGS = {
    glide: {
      dampingRatio: SPRING_SETTLE_DAMPING,
      naturalFrequency: SPRING_NATURAL_FREQUENCY
    }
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
  function getFlightStateAt(tracks, tMs) {
    const states = tracks.map(
      (track) => springStateAt(track.from, track.velocity, track.target, track, tMs)
    );
    return {
      values: states.map((s) => s.position),
      velocities: states.map((s) => s.velocity)
    };
  }
  const ZOOM_REST_VELOCITY = { scale: 0, x: 0, y: 0 };
  function getZoomToggleTracks(from, to, velocity = ZOOM_REST_VELOCITY) {
    return [
      __spreadProps$2(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.glide), SCALE_REST), {
        from: from.scale,
        velocity: velocity.scale,
        target: to.scale
      }),
      __spreadProps$2(__spreadValues$2({}, MOTION_SPRINGS.glide), {
        from: from.x,
        velocity: velocity.x,
        target: to.x
      }),
      __spreadProps$2(__spreadValues$2({}, MOTION_SPRINGS.glide), {
        from: from.y,
        velocity: velocity.y,
        target: to.y
      })
    ];
  }
  function getZoomStateAt(tracks, tMs) {
    const { values, velocities } = getFlightStateAt(tracks, tMs);
    return {
      pose: { scale: values[0], x: values[1], y: values[2] },
      velocity: {
        scale: velocities[0],
        x: velocities[1],
        y: velocities[2]
      }
    };
  }
  const VELOCITY_WINDOW_MS = 100;
  const MIN_DISPLACEMENT = 1;
  const MIN_WINDOW_SPAN_MS = 5;
  function pushVelocitySample(samples, sample, windowMs = VELOCITY_WINDOW_MS) {
    return [...samples.filter((s) => sample.t - s.t <= windowMs), sample];
  }
  function getWindowedVelocity(samples, releaseTime, windowMs = VELOCITY_WINDOW_MS) {
    const recent = samples.filter((s) => releaseTime - s.t <= windowMs);
    if (recent.length < 2) {
      return { x: 0, y: 0 };
    }
    const first = recent[0];
    const last = recent[recent.length - 1];
    const dt = last.t - first.t;
    if (dt < MIN_WINDOW_SPAN_MS) {
      return { x: 0, y: 0 };
    }
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    return {
      x: Math.abs(dx) > MIN_DISPLACEMENT ? dx / dt : 0,
      y: Math.abs(dy) > MIN_DISPLACEMENT ? dy / dt : 0
    };
  }
  var __defProp$1 = Object.defineProperty;
  var __defProps$1 = Object.defineProperties;
  var __getOwnPropDescs$1 = Object.getOwnPropertyDescriptors;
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
  var __spreadProps$1 = (a, b) => __defProps$1(a, __getOwnPropDescs$1(b));
  const ROTATE_LOCK_DEGREES = 20;
  function getPointerAngle(a, b) {
    return Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  }
  function unwrapAngle(previous, next) {
    let angle = next;
    while (angle - previous > 180) {
      angle -= 360;
    }
    while (angle - previous < -180) {
      angle += 360;
    }
    return angle;
  }
  function startTwist(angle) {
    return { base: angle, last: angle, locked: false, offset: 0 };
  }
  function moveTwist(state, angle, lock = ROTATE_LOCK_DEGREES) {
    const next = unwrapAngle(state.last, angle);
    if (state.locked) {
      return __spreadProps$1(__spreadValues$1({}, state), { last: next });
    }
    const turned = next - state.base;
    if (Math.abs(turned) < lock) {
      return __spreadProps$1(__spreadValues$1({}, state), { last: next });
    }
    return { base: next, last: next, locked: true, offset: turned };
  }
  function getTwistDelta(state, lock = ROTATE_LOCK_DEGREES) {
    if (!state.locked) {
      return 0;
    }
    const turned = state.last - state.base;
    const caughtUp = lock > 0 ? Math.min(1, Math.abs(turned) / lock) : 1;
    return turned + state.offset * caughtUp;
  }
  function getTwoFingerPan(currentMid, startMid, startPan, startScale, scale, twistDegrees) {
    const ratio = startScale ? scale / startScale : 1;
    const radians = twistDegrees * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const dx = (startPan.x - startMid.x) * ratio;
    const dy = (startPan.y - startMid.y) * ratio;
    return {
      x: currentMid.x + dx * cos - dy * sin,
      y: currentMid.y + dx * sin + dy * cos
    };
  }
  function getRotatedVisualSize(width, height, transform) {
    if (!transform) {
      return { width, height };
    }
    const rotate = /rotate\((-?\d+(?:\.\d+)?)deg\)/.exec(transform);
    const scale = /scale3d\((-?\d+(?:\.\d+)?)/.exec(transform);
    const fit = (scale == null ? void 0 : scale[1]) ? Math.abs(parseFloat(scale[1])) : 1;
    const degrees = (rotate == null ? void 0 : rotate[1]) ? parseFloat(rotate[1]) : 0;
    return getRotatedVisualSizeFor(width, height, degrees, fit);
  }
  function getRotatedVisualSizeFor(width, height, degrees, fit = 1) {
    const normalized = (degrees % 360 + 360) % 360;
    return normalized === 90 || normalized === 270 ? { width: height * fit, height: width * fit } : { width: width * fit, height: height * fit };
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
  const zoomSettings = {
    scale: 1,
    zoom: true,
    infiniteZoom: true,
    actualSize: true,
    showZoomInOutIcons: false,
    actualSizeIcons: {
      zoomIn: "lg-zoom-in",
      zoomOut: "lg-zoom-out"
    },
    enableZoomAfter: 300
  };
  const lGEvents = {
    containerResize: "lgContainerResize",
    beforeOpen: "lgBeforeOpen",
    afterOpen: "lgAfterOpen",
    slideItemLoad: "lgSlideItemLoad",
    afterSlide: "lgAfterSlide",
    rotateLeft: "lgRotateLeft",
    rotateRight: "lgRotateRight",
    flipHorizontal: "lgFlipHorizontal",
    flipVertical: "lgFlipVertical"
  };
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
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
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  const ZOOM_SWIPE_SLOP = 15;
  const PINCH_SLOP = 5;
  const clampSlop = (delta) => Math.sign(delta) * Math.min(Math.abs(delta), ZOOM_SWIPE_SLOP);
  function writeZoomPose(wrap, image, dummy, pose) {
    const scale = `scale3d(${pose.scale}, ${pose.scale}, 1)`;
    if (image) {
      image.style.transform = scale;
    }
    if (dummy) {
      dummy.style.transform = scale;
    }
    if (wrap) {
      wrap.style.transform = `translate3d(${pose.x}px, ${pose.y}px, 0)`;
    }
  }
  class Zoom {
    constructor(instance, $LG) {
      this.zoomIndex = -1;
      this.core = instance;
      this.$LG = $LG;
      this.settings = __spreadValues(__spreadValues({}, zoomSettings), this.core.settings);
      return this;
    }
    // Append Zoom controls. Actual size, Zoom-in, Zoom-out
    buildTemplates() {
      var _a, _b, _c, _d, _e, _f;
      const gestureButtons = this.core.settings.showGestureButtons !== false;
      let zoomIcons = gestureButtons && this.settings.showZoomInOutIcons ? `<button id="${this.core.getIdName(
        "lg-zoom-in"
      )}" type="button" aria-label="${(_b = (_a = this.settings.zoomPluginStrings) == null ? void 0 : _a.zoomIn) != null ? _b : this.core.settings.strings.zoomIn}" class="lg-zoom-in lg-icon"></button><button id="${this.core.getIdName(
        "lg-zoom-out"
      )}" type="button" aria-label="${(_d = (_c = this.settings.zoomPluginStrings) == null ? void 0 : _c.zoomOut) != null ? _d : this.core.settings.strings.zoomOut}" class="lg-zoom-out lg-icon"></button>` : "";
      if (gestureButtons && this.settings.actualSize) {
        zoomIcons += `<button id="${this.core.getIdName(
          "lg-actual-size"
        )}" type="button" aria-label="${(_f = (_e = this.settings.zoomPluginStrings) == null ? void 0 : _e.viewActualSize) != null ? _f : this.core.settings.strings.viewActualSize}" class="${this.settings.actualSizeIcons.zoomIn} lg-icon"></button>`;
      }
      this.core.outer.addClass("lg-use-transition-for-zoom");
      this.core.$toolbar.first().append(zoomIcons);
    }
    /**
     * @desc Enable zoom option only once the image is completely loaded
     * If zoomFromOrigin is true, Zoom is enabled once the dummy image has been inserted
     *
     * Zoom styles are defined under lg-zoomable CSS class.
     */
    enableZoom(event) {
      let _speed = this.settings.enableZoomAfter + event.detail.delay;
      if (this.$LG("body").first().hasClass("lg-from-hash") && event.detail.delay) {
        _speed = 0;
      } else {
        this.$LG("body").first().removeClass("lg-from-hash");
      }
      this.zoomableTimeout = setTimeout(() => {
        if (!this.isImageSlide(this.core.index)) {
          return;
        }
        this.core.getSlideItem(event.detail.index).addClass("lg-zoomable");
        if (event.detail.index === this.core.index) {
          this.setZoomEssentials();
        }
      }, _speed + 30);
    }
    enableZoomOnSlideItemLoad() {
      this.core.LGel.on(
        `${lGEvents.slideItemLoad}.zoom`,
        this.enableZoom.bind(this)
      );
    }
    getDragCords(e) {
      return {
        x: e.pageX,
        y: e.pageY
      };
    }
    getSwipeCords(e) {
      const x = e.touches[0].pageX;
      const y = e.touches[0].pageY;
      return {
        x,
        y
      };
    }
    getDragAllowedAxises(scale, scaleDiff) {
      if (!this.containerRect) {
        return {
          allowX: false,
          allowY: false
        };
      }
      const box = this.getImageBox();
      let height = 0;
      let width = 0;
      const rect = box.rect;
      if (scale) {
        const visual = this.getVisualImageSize(
          box.image,
          box.width,
          box.height
        );
        height = visual.height * scale;
        width = visual.width * scale;
      } else if (scaleDiff) {
        height = rect.height + scaleDiff * rect.height;
        width = rect.width + scaleDiff * rect.width;
      } else if (this.core.currentImageSize) {
        const visual = this.getVisualImageSize(
          box.image,
          this.core.currentImageSize.width,
          this.core.currentImageSize.height
        );
        height = visual.height * this.scale;
        width = visual.width * this.scale;
      } else {
        height = rect.height;
        width = rect.width;
      }
      const allowY = height > this.containerRect.height;
      const allowX = width > this.containerRect.width;
      return {
        allowX,
        allowY
      };
    }
    setZoomEssentials() {
      this.containerRect = this.core.$content.get().getBoundingClientRect();
    }
    /**
     * @desc Image zoom: the target scale and the pan that keeps the
     * anchor point (the tap, or the stage centre) where it is, then the
     * springs that take the image there.
     *
     * @param scale - The scale to land on
     * @param scaleDiff - Its difference from the scale shown
     * @param reposition - Clamp the pan into the stage bounds
     * @param resetToMax - Swap the image to its natural pixels at rest
     * @param velocity - The velocity of a spring the toggle interrupted
     */
    zoomImage(scale, scaleDiff, reposition, resetToMax, velocity) {
      if (!this.containerRect || Math.abs(scaleDiff) <= 0) return;
      const offsetX = this.containerRect.width / 2 + this.containerRect.left;
      const offsetY = this.containerRect.height / 2 + this.containerRect.top + this.scrollTop;
      let originalX;
      let originalY;
      if (scale === 1) {
        this.positionChanged = false;
      }
      if (this.positionChanged) {
        const previousScale = this.scale;
        originalX = previousScale ? this.left / previousScale : 0;
        originalY = previousScale ? this.top / previousScale : 0;
        this.pageX = offsetX - originalX;
        this.pageY = offsetY - originalY;
        this.positionChanged = false;
      }
      let x;
      let y;
      let _x = offsetX - this.pageX;
      let _y = offsetY - this.pageY;
      if (scale - scaleDiff > 1) {
        const scaleVal = (scale - scaleDiff) / Math.abs(scaleDiff);
        _x = (scaleDiff < 0 ? -_x : _x) + this.left * (scaleVal + (scaleDiff < 0 ? -1 : 1));
        _y = (scaleDiff < 0 ? -_y : _y) + this.top * (scaleVal + (scaleDiff < 0 ? -1 : 1));
        x = _x / scaleVal;
        y = _y / scaleVal;
      } else {
        const scaleVal = (scale - scaleDiff) * scaleDiff;
        x = _x * scaleVal;
        y = _y * scaleVal;
      }
      if (reposition) {
        const clamped = this.clampPinchPan({ x, y }, scale);
        x = clamped.x;
        y = clamped.y;
      }
      this.zoomTo({ scale, x, y }, resetToMax, velocity);
    }
    /** The pose the image shows: the live scale and pan. */
    getPose() {
      return { scale: this.scale, x: this.left, y: this.top };
    }
    /** Whether the current slide's real image is in the DOM. */
    hasImage() {
      return !!this.core.getSlideItem(this.core.index).find(".lg-image").first().get();
    }
    /**
     * The photo's box: the image and its layout size and rect. While
     * the first slide's dummy stands in (the real image lands with the
     * flight and has no layout until it loads), the dummy's size and
     * rect, the fitted box the image takes on load, so a pinch or a
     * tap before the load clamps against the photo the user sees.
     */
    getImageBox() {
      const $item = this.core.getSlideItem(this.core.index);
      const image = $item.find(".lg-image").first().get();
      const dummy = image.offsetWidth ? void 0 : $item.find(".lg-dummy-img").first().get();
      const box = dummy != null ? dummy : image;
      return {
        image,
        width: box.offsetWidth,
        height: box.offsetHeight,
        rect: box.getBoundingClientRect()
      };
    }
    /**
     * Take the image to `target` on springs from the pose it shows (a
     * toggle: a double tap, a double click, the zoom buttons, actual
     * size), continuing with `velocity` when the toggle interrupted a
     * running spring. At rest a zoom back to fit strips the zoom styles
     * and a zoom that reaches actual size swaps the image to its natural
     * pixels. With motion reduced the target is written at once.
     */
    zoomTo(target, swap, velocity) {
      const land = () => {
        if (target.scale <= 1) {
          this.resetZoom();
        } else if (swap) {
          this.setZoomImageSize();
        }
      };
      if (this.core.settings.motion === "reduced") {
        this.stopZoomSpring();
        this.caught = void 0;
        this.left = target.x;
        this.top = target.y;
        this.setZoomStyles(target);
        land();
        return;
      }
      this.runZoom(
        getZoomToggleTracks(this.getPose(), target, velocity),
        land,
        {
          target,
          swap
        }
      );
    }
    /**
     * Run springs on scale, x and y (in that order) for the current
     * slide, the wrap and the image handed to the compositor. One run
     * at a time: a new one stops the one in flight.
     */
    runZoom(tracks, onDone, toggle) {
      this.stopZoomSpring();
      this.caught = void 0;
      const $item = this.core.getSlideItem(this.core.index);
      const wrap = $item.find(".lg-img-wrap").first().get();
      const image = $item.find(".lg-image").first().get();
      const dummy = this.core.outer.find(".lg-current .lg-dummy-img").first().get();
      const write = (pose) => {
        this.scale = pose.scale;
        this.left = pose.x;
        this.top = pose.y;
        writeZoomPose(wrap, image, dummy, pose);
      };
      write({
        scale: tracks[0].from,
        x: tracks[1].from,
        y: tracks[2].from
      });
      const run = { tracks, write, cancel: () => 0, toggle };
      run.cancel = runSprings(
        tracks,
        ([scale, x, y]) => write({ scale, x, y }),
        () => {
          if (this.run === run) {
            this.run = void 0;
          }
          onDone();
        },
        {
          elements: [wrap, image, dummy],
          // The compositor plays the frames; the state follows them
          // so a reader mid-run (a tap's settle, a gesture start)
          // sees where the image is, not where the run began.
          onTick: ([scale, x, y]) => {
            this.scale = scale;
            this.left = x;
            this.top = y;
          }
        }
      );
      this.run = run;
    }
    resetImageTranslate(index) {
      if (!this.isImageSlide(index)) {
        return;
      }
      const $image = this.core.getSlideItem(index).find(".lg-image").first();
      this.imageReset = false;
      $image.removeClass(
        "reset-transition reset-transition-y reset-transition-x"
      );
      this.core.outer.removeClass("lg-actual-size");
      $image.css("width", "auto").css("height", "auto");
      setTimeout(() => {
        $image.removeClass("no-transition");
      }, 10);
    }
    setZoomImageSize(delay = 0) {
      const $image = this.core.getSlideItem(this.core.index).find(".lg-image").first();
      setTimeout(() => {
        if (this.core.touchAction) {
          return;
        }
        const actualSizeScale = this.getCurrentImageActualSizeScale();
        if (this.scale >= actualSizeScale) {
          $image.addClass("no-transition");
          this.imageReset = true;
        }
      }, delay);
      setTimeout(() => {
        if (this.core.touchAction) {
          return;
        }
        const actualSizeScale = this.getCurrentImageActualSizeScale();
        if (this.scale >= actualSizeScale) {
          const dragAllowedAxises = this.getDragAllowedAxises(this.scale);
          const image = $image.get();
          const referenceWidth = this.getNaturalWidth(this.core.index);
          const referenceHeight = image.naturalWidth > 0 ? referenceWidth * image.naturalHeight / image.naturalWidth : image.naturalHeight;
          $image.css("width", referenceWidth + "px").css("height", referenceHeight + "px");
          this.core.outer.addClass("lg-actual-size");
          if (dragAllowedAxises.allowX && dragAllowedAxises.allowY) {
            $image.addClass("reset-transition");
          } else if (dragAllowedAxises.allowX && !dragAllowedAxises.allowY) {
            $image.addClass("reset-transition-x");
          } else if (!dragAllowedAxises.allowX && dragAllowedAxises.allowY) {
            $image.addClass("reset-transition-y");
          }
        }
      }, delay + 50);
    }
    /**
     * @desc apply scale3d to image and translate to image wrap
     * @param {style} X,Y and scale
     */
    setZoomStyles(style) {
      const $item = this.core.getSlideItem(this.core.index);
      this.scale = style.scale;
      writeZoomPose(
        $item.find(".lg-img-wrap").first().get(),
        $item.find(".lg-image").first().get(),
        this.core.outer.find(".lg-current .lg-dummy-img").first().get(),
        style
      );
    }
    /**
     * @param index - Index of the current slide
     * @param event - event will be available only if the function is called on clicking/taping the imags
     */
    setActualSize(index, event) {
      const currentItem = this.core.galleryItems[this.core.index];
      if (!currentItem.src || !this.hasImage()) {
        return;
      }
      const velocity = this.stopZoomSpring();
      if (this.core.touchAction === "zoomSwipe") {
        this.core.touchAction = void 0;
      }
      this.resetImageTranslate(index);
      const scale = this.getCurrentImageActualSizeScale();
      const target = this.core.outer.hasClass("lg-zoomed") ? 1 : this.getScale(scale);
      this.setPageCords(event);
      this.beginZoom(target);
      this.zoomImage(target, target - this.scale, true, true, velocity);
      this.core.outer.removeClass("lg-grabbing").addClass("lg-grab");
    }
    getNaturalWidth(index) {
      const $image = this.core.getSlideItem(index).find(".lg-image").first();
      return getActualSizeWidth(
        this.core.galleryItems[index],
        {
          width: window.innerWidth
        },
        $image.get().naturalWidth
      );
    }
    getActualSizeScale(naturalWidth, width) {
      let scale;
      if (naturalWidth >= width) {
        scale = getActualSizeScale(naturalWidth, width);
      } else {
        scale = 1;
      }
      return scale;
    }
    getCurrentImageActualSizeScale() {
      var _a;
      const $image = this.core.getSlideItem(this.core.index).find(".lg-image").first();
      const image = $image.get();
      let width = (_a = this.core.currentImageSize) == null ? void 0 : _a.width;
      if (!width) {
        if (this.core.outer.hasClass("lg-actual-size")) {
          if (!this.containerRect) {
            this.setZoomEssentials();
          }
          const referenceWidth = this.getNaturalWidth(this.core.index);
          const referenceHeight = image.naturalWidth > 0 ? referenceWidth * image.naturalHeight / image.naturalWidth : image.naturalHeight;
          width = fitImageSize(
            {
              width: referenceWidth,
              height: referenceHeight
            },
            this.containerRect.width,
            this.containerRect.height
          ).width;
        } else {
          width = image.offsetWidth;
        }
      }
      const naturalWidth = this.getNaturalWidth(this.core.index) || width;
      return this.getActualSizeScale(naturalWidth, width);
    }
    getPageCords(event) {
      const cords = {};
      if (event) {
        cords.x = event.pageX || event.touches[0].pageX;
        cords.y = event.pageY || event.touches[0].pageY;
      } else {
        const containerRect = this.core.$content.get().getBoundingClientRect();
        cords.x = containerRect.width / 2 + containerRect.left;
        cords.y = containerRect.height / 2 + this.scrollTop + containerRect.top;
      }
      return cords;
    }
    setPageCords(event) {
      const pageCords = this.getPageCords(event);
      this.pageX = pageCords.x;
      this.pageY = pageCords.y;
    }
    manageActualPixelClassNames() {
      const $actualSize = this.core.getElementById("lg-actual-size");
      $actualSize.removeClass(this.settings.actualSizeIcons.zoomIn).addClass(this.settings.actualSizeIcons.zoomOut);
    }
    /**
     * The state a toggle lands in, set as it starts: the chrome, the
     * swipe and the actual-size button follow at once while the springs
     * run. A zoom back to fit strips its styles when the springs rest
     * (`resetZoom`), not here. Returns whether the toggle zooms in.
     */
    beginZoom(scale) {
      this.core.outer.removeClass("lg-zoom-drag-transition lg-zoom-dragging");
      if (scale > 1) {
        this.zoomIndex = this.core.index;
        this.core.outer.addClass("lg-zoomed");
        this.manageActualPixelClassNames();
      } else {
        this.core.outer.removeClass("lg-zoomed");
        this.core.getElementById("lg-actual-size").removeClass(this.settings.actualSizeIcons.zoomOut).addClass(this.settings.actualSizeIcons.zoomIn);
      }
      return scale > 1;
    }
    getScale(scale) {
      const actualSizeScale = this.getCurrentImageActualSizeScale();
      if (scale < 1) {
        scale = 1;
      } else if (scale > actualSizeScale) {
        scale = actualSizeScale;
      }
      return scale;
    }
    init() {
      this.core.registerDefaultIcons(zoomDefaultIcons);
      if (!this.settings.zoom) {
        return;
      }
      this.buildTemplates();
      this.enableZoomOnSlideItemLoad();
      let tap;
      let second;
      this.core.outer.on("dblclick.lg", (event) => {
        if (!this.$LG(event.target).hasClass("lg-image")) {
          return;
        }
        this.setActualSize(this.core.index, event);
      });
      this.core.outer.on("touchstart.lg", (event) => {
        const $target = this.$LG(event.target);
        if (event.touches.length !== 1 || !$target.hasClass("lg-image")) {
          tap = void 0;
          second = void 0;
          return;
        }
        const point = {
          x: event.touches[0].pageX,
          y: event.touches[0].pageY,
          t: Date.now(),
          moved: false,
          lifted: false
        };
        if (isDoubleTap(tap, point)) {
          tap = void 0;
          second = point;
          event.preventDefault();
          return;
        }
        second = void 0;
        tap = point;
      });
      this.core.outer.on("touchmove.lg", (event) => {
        if (event.touches.length !== 1) {
          return;
        }
        const { pageX, pageY } = event.touches[0];
        if (tap && !tap.moved && tapHasMoved(tap, pageX, pageY)) {
          tap.moved = true;
        }
        if (second && tapHasMoved(second, pageX, pageY)) {
          second = void 0;
        }
      });
      this.core.outer.on("touchend.lg", () => {
        if (second) {
          const done = second;
          second = void 0;
          if (completesDoubleTap(done, Date.now())) {
            this.setActualSize(this.core.index, {
              pageX: done.x,
              pageY: done.y,
              touches: []
            });
          }
          return;
        }
        if (tap) {
          tap.lifted = true;
        }
      });
      this.core.outer.on("touchcancel.lg", () => {
        tap = void 0;
        second = void 0;
      });
      this.core.LGel.on(
        `${lGEvents.containerResize}.zoom ${lGEvents.rotateRight}.zoom ${lGEvents.rotateLeft}.zoom ${lGEvents.flipHorizontal}.zoom ${lGEvents.flipVertical}.zoom`,
        (event) => {
          var _a, _b;
          if ((_a = event.detail) == null ? void 0 : _a.gesture) {
            return;
          }
          if (!this.core.lgOpened || !this.isImageSlide(this.core.index) || this.core.touchAction) {
            return;
          }
          const toggle = (_b = this.run) == null ? void 0 : _b.toggle;
          this.stopZoomSpring();
          this.caught = void 0;
          const _LGel = this.core.getSlideItem(this.core.index).find(".lg-img-wrap").first();
          this.top = 0;
          this.left = 0;
          this.setZoomEssentials();
          this.setZoomSwipeStyles(_LGel, { x: 0, y: 0 });
          this.positionChanged = true;
          if (toggle) {
            this.zoomTo(
              { scale: toggle.target.scale, x: 0, y: 0 },
              toggle.swap
            );
          }
        }
      );
      this.$LG(window).on(`scroll.lg.zoom.global${this.core.lgId}`, () => {
        if (!this.core.lgOpened) return;
        this.scrollTop = this.$LG(window).scrollTop();
      });
      this.core.getElementById("lg-zoom-out").on("click.lg", () => {
        if (!this.isImageSlide(this.core.index)) {
          return;
        }
        const velocity = this.stopZoomSpring();
        if (this.imageReset) {
          this.resetImageTranslate(this.core.index);
        }
        let scale = this.scale - this.settings.scale;
        if (scale < 1) {
          scale = 1;
        }
        this.beginZoom(scale);
        this.zoomImage(
          scale,
          -this.settings.scale,
          true,
          !this.settings.infiniteZoom,
          velocity
        );
      });
      this.core.getElementById("lg-zoom-in").on("click.lg", () => {
        this.zoomIn();
      });
      this.core.getElementById("lg-actual-size").on("click.lg", () => {
        this.setActualSize(this.core.index);
      });
      this.core.LGel.on(`${lGEvents.beforeOpen}.zoom`, () => {
        this.core.outer.find(".lg-item").removeClass("lg-zoomable");
      });
      this.core.LGel.on(`${lGEvents.afterOpen}.zoom`, () => {
        this.scrollTop = this.$LG(window).scrollTop();
        this.pageX = this.core.outer.width() / 2;
        this.pageY = this.core.outer.height() / 2 + this.scrollTop;
        this.scale = 1;
      });
      this.core.LGel.on(
        `${lGEvents.afterSlide}.zoom`,
        (event) => {
          const { prevIndex, index } = event.detail;
          if (index !== prevIndex && this.zoomIndex === index && (this.scale !== 1 || !!this.run || this.core.touchAction === "pinch")) {
            this.stripZoomStyles(prevIndex);
            this.resetImageTranslate(prevIndex);
            this.setZoomEssentials();
            return;
          }
          this.scale = 1;
          this.positionChanged = false;
          this.resetZoom(prevIndex);
          this.resetImageTranslate(prevIndex);
          if (this.isImageSlide(this.core.index)) {
            this.setZoomEssentials();
          }
        }
      );
      this.zoomDrag();
      this.pinchZoom();
      this.zoomSwipe();
      this.zoomableTimeout = false;
      this.positionChanged = false;
    }
    zoomIn() {
      if (!this.isImageSlide(this.core.index)) {
        return;
      }
      const velocity = this.stopZoomSpring();
      let scale = this.scale + this.settings.scale;
      if (!this.settings.infiniteZoom) {
        scale = this.getScale(scale);
      }
      this.beginZoom(scale);
      this.zoomImage(
        scale,
        Math.min(this.settings.scale, scale - this.scale),
        true,
        !this.settings.infiniteZoom,
        velocity
      );
    }
    // Reset zoom effect
    resetZoom(index) {
      this.stopZoomSpring();
      this.caught = void 0;
      this.core.outer.removeClass("lg-zoomed lg-zoom-drag-transition");
      const $actualSize = this.core.getElementById("lg-actual-size");
      $actualSize.removeClass(this.settings.actualSizeIcons.zoomOut).addClass(this.settings.actualSizeIcons.zoomIn);
      this.stripZoomStyles(index !== void 0 ? index : this.core.index);
      this.scale = 1;
      this.left = 0;
      this.top = 0;
      this.zoomIndex = -1;
      this.setPageCords();
    }
    /** Strip the zoom's inline styles (the wrap's pan, the image's scale) off a slide. */
    stripZoomStyles(index) {
      const $item = this.core.getSlideItem(index);
      $item.find(".lg-img-wrap").first().removeAttr("style");
      $item.find(".lg-image").first().removeAttr("style");
    }
    /**
     * Stop a running spring; the image and the state hold the pose it
     * had reached. Returns the velocity there (nothing without a run),
     * so a toggle that interrupts the spring continues the motion. A
     * toggle stopped this way is kept as caught: a tap resumes it.
     */
    stopZoomSpring() {
      const run = this.run;
      if (!run) {
        return void 0;
      }
      this.run = void 0;
      const elapsed = run.cancel();
      const state = getZoomStateAt(run.tracks, elapsed);
      run.write(state.pose);
      this.caught = run.toggle;
      return state.velocity;
    }
    /**
     * Any gesture end must leave the image inside its pan bounds: a tap
     * interrupts a settling spring (stopZoomSpring at its touchstart),
     * and if it never turns into a drag nothing else re-clamps, the
     * fused pinch pan can legitimately be far outside mid-settle.
     * Springs home from wherever the interruption stopped it; a no-op
     * when already in bounds (the common tap).
     */
    settleIntoBounds() {
      var _a;
      const caught = this.caught;
      if (caught) {
        this.caught = void 0;
        this.zoomTo(caught.target, caught.swap);
        return;
      }
      if ((_a = this.run) == null ? void 0 : _a.toggle) {
        return;
      }
      this.setZoomEssentials();
      const rect = this.getImageBox().rect;
      const actualSizeScale = this.getCurrentImageActualSizeScale();
      const targetScale = this.settings.infiniteZoom ? Math.max(this.scale, 1) : Math.min(Math.max(this.scale, 1), Math.max(actualSizeScale, 1));
      const sizeRatio = this.scale > 0 ? targetScale / this.scale : 1;
      const width = rect.width * sizeRatio;
      const height = rect.height * sizeRatio;
      const { bottom } = this.core.mediaContainerPosition;
      const halfX = Math.abs(width - this.containerRect.width) / 2;
      const halfY = Math.abs(height - this.containerRect.height) / 2;
      const floorY = height > this.containerRect.height ? Math.min(-halfY + bottom, halfY) : -halfY;
      const targetX = Math.min(Math.max(this.left, -halfX), halfX);
      const targetY = Math.min(Math.max(this.top, floorY), halfY);
      if (Math.abs(targetX - this.left) < 1 && Math.abs(targetY - this.top) < 1 && Math.abs(targetScale - this.scale) < 1e-3) {
        return;
      }
      this.core.outer.addClass("lg-zoom-drag-transition lg-zoom-dragging");
      this.runZoom(
        [
          __spreadProps(__spreadValues(__spreadValues({}, MOTION_SPRINGS.glide), SCALE_REST), {
            from: this.scale,
            velocity: 0,
            target: targetScale
          }),
          __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
            from: this.left,
            velocity: 0,
            target: targetX
          }),
          __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
            from: this.top,
            velocity: 0,
            target: targetY
          })
        ],
        () => {
          this.core.outer.removeClass(
            "lg-zoom-dragging lg-zoom-drag-transition"
          );
          if (targetScale > 1 && targetScale >= Math.max(actualSizeScale, 1)) {
            this.setZoomImageSize();
          }
        }
      );
    }
    getTouchDistance(e) {
      return getPointerDistance(
        { x: e.touches[0].pageX, y: e.touches[0].pageY },
        { x: e.touches[1].pageX, y: e.touches[1].pageY }
      );
    }
    /** The finger line's angle, degrees, clockwise on screen. */
    getTouchAngle(e) {
      return getPointerAngle(
        { x: e.touches[0].pageX, y: e.touches[0].pageY },
        { x: e.touches[1].pageX, y: e.touches[1].pageY }
      );
    }
    /**
     * Pinch midpoint relative to the stage centre, the focal anchor the
     * whole gesture projects through.
     */
    getPinchMidPoint(e) {
      const centerX = this.containerRect.width / 2 + this.containerRect.left;
      const centerY = this.containerRect.height / 2 + this.containerRect.top + this.scrollTop;
      return {
        x: (e.touches[0].pageX + e.touches[1].pageX) / 2 - centerX,
        y: (e.touches[0].pageY + e.touches[1].pageY) / 2 - centerY
      };
    }
    /**
     * Clamp a pan into the stage-aware bounds at the given scale,
     * measured from the untransformed layout size (offset dimensions
     * ignore transforms, so this stays correct mid-gesture). Y matches
     * `getPossibleSwipeDragCords`: the vacated components strip belongs
     * to the stage, so the pan-up floor sits where the image's bottom
     * edge meets the SCREEN bottom, not the content box.
     */
    /**
     * Bounds-relevant size of the image: layout offsets swapped and
     * shrunk by the rotate plugin's wrapper transform when present,
     * at 90°/270° the visual width runs along the layout height, and
     * offsets don't see transforms.
     */
    getVisualImageSize($image, width, height) {
      const rotateWrap = $image.closest(".lg-img-rotate");
      return getRotatedVisualSize(width, height, rotateWrap == null ? void 0 : rotateWrap.style.transform);
    }
    clampPinchPan(pan, scale, visual) {
      const box = this.getImageBox();
      visual = visual != null ? visual : this.getVisualImageSize(box.image, box.width, box.height);
      const bounds = getPanBounds(
        visual.width,
        visual.height,
        this.containerRect.width,
        this.containerRect.height,
        scale
      );
      return clampPanToStage(
        pan,
        bounds,
        this.core.mediaContainerPosition.bottom
      );
    }
    pinchZoom() {
      let startDist = 0;
      let pinchStarted = false;
      let initScale = 1;
      let startMaxScale = 1;
      let startPan = { x: 0, y: 0 };
      let startMid = { x: 0, y: 0 };
      let maxGestureScale = 1;
      let lastMid = { x: 0, y: 0 };
      let midSamples = [];
      let startVisual = { width: 0, height: 0 };
      let gesture;
      let gestureStart = { angle: 0, fit: 1 };
      let twist;
      let angleSamples = [];
      let wasTwisted = false;
      let freeUnderFitAtLock = false;
      const onStage = (target) => target instanceof Node && this.core.$inner.get().contains(target);
      this.core.outer.on("touchstart.lg", (e) => {
        if (!this.isImageSlide(this.core.index)) {
          return;
        }
        if (e.touches.length === 2) {
          const fingerOnStage = (touch) => {
            var _a;
            return onStage((_a = touch.target) != null ? _a : e.target);
          };
          if (!fingerOnStage(e.touches[0]) || !fingerOnStage(e.touches[1])) {
            return;
          }
          e.preventDefault();
          if (!this.hasImage()) {
            return;
          }
          this.stopZoomSpring();
          this.setZoomEssentials();
          initScale = this.scale || 1;
          startPan = { x: this.left, y: this.top };
          startMid = this.getPinchMidPoint(e);
          this.core.outer.addClass(
            "lg-zoom-drag-transition lg-zoom-dragging"
          );
          this.setPageCords(e);
          this.resetImageTranslate(this.core.index);
          gesture = this.core.rotateGesture;
          const resting = gesture == null ? void 0 : gesture.begin(this.core.index);
          if (resting) {
            gestureStart = resting;
          } else {
            gesture = void 0;
          }
          const angle = this.getTouchAngle(e);
          twist = startTwist(angle);
          angleSamples = [{ x: angle, y: 0, t: Date.now() }];
          wasTwisted = false;
          startMaxScale = this.getCurrentImageActualSizeScale();
          const box = this.getImageBox();
          startVisual = this.getVisualImageSize(
            box.image,
            box.width,
            box.height
          );
          this.core.touchAction = "pinch";
          this.zoomIndex = this.core.index;
          startDist = this.getTouchDistance(e);
          maxGestureScale = initScale;
          lastMid = startMid;
          midSamples = [{ x: startMid.x, y: startMid.y, t: Date.now() }];
        }
      });
      this.core.$inner.on("touchmove.lg", (e) => {
        if (e.touches.length === 2 && this.core.touchAction === "pinch" && onStage(e.target)) {
          e.preventDefault();
          const endDist = this.getTouchDistance(e);
          const distance = startDist - endDist;
          if (twist) {
            twist = moveTwist(twist, this.getTouchAngle(e));
            angleSamples = pushVelocitySample(angleSamples, {
              x: twist.last,
              y: 0,
              t: Date.now()
            });
          }
          const twisted = !!gesture && !!twist && twist.locked;
          const closeArmed = this.core.settings.pinchToClose && this.core.settings.closable && maxGestureScale <= 1;
          if (twisted && !wasTwisted) {
            wasTwisted = true;
            freeUnderFitAtLock = closeArmed;
            startDist = endDist;
            startMid = this.getPinchMidPoint(e);
            startPan = { x: this.left, y: this.top };
            initScale = this.scale;
          }
          if (!pinchStarted && (Math.abs(distance) > PINCH_SLOP || twisted)) {
            pinchStarted = true;
            this.caught = void 0;
            startDist = endDist;
            startMid = this.getPinchMidPoint(e);
          }
          if (pinchStarted) {
            const _scale = getPinchScale(
              startDist,
              endDist,
              initScale,
              startMaxScale,
              this.settings.infiniteZoom,
              twisted ? freeUnderFitAtLock : closeArmed
            );
            const scale = Math.round((_scale + Number.EPSILON) * 1e4) / 1e4;
            const mid = this.getPinchMidPoint(e);
            lastMid = mid;
            midSamples = pushVelocitySample(midSamples, {
              x: mid.x,
              y: mid.y,
              t: Date.now()
            });
            const delta = twisted ? getTwistDelta(twist) : 0;
            if (twisted) {
              gesture.move(delta);
            }
            const pan = getTwoFingerPan(
              mid,
              startMid,
              startPan,
              initScale,
              scale,
              delta
            );
            const shown = scale > 1 && !twisted && this.containerRect.width > 0 && this.containerRect.height > 0 ? rubberBandPanToStage(
              pan,
              getPanBounds(
                startVisual.width,
                startVisual.height,
                this.containerRect.width,
                this.containerRect.height,
                scale
              ),
              this.core.mediaContainerPosition.bottom,
              this.containerRect.width,
              this.containerRect.height
            ) : pan;
            this.left = shown.x;
            this.top = shown.y;
            this.setZoomStyles({ x: shown.x, y: shown.y, scale });
            maxGestureScale = Math.max(maxGestureScale, scale);
          }
        }
      });
      const endPinch = (cancelled) => {
        const locked = pinchStarted;
        pinchStarted = false;
        startDist = 0;
        if (cancelled) {
          midSamples = [];
        }
        const twisted = !!gesture && !!twist && twist.locked;
        let settled;
        if (gesture) {
          if (cancelled || !locked) {
            gesture.cancel();
          } else {
            settled = gesture.end(
              twisted ? getTwistDelta(twist) : 0,
              twisted ? getWindowedVelocity(angleSamples, Date.now()).x : 0
            );
          }
        }
        const turn = settled ? settled.angle - gestureStart.angle : 0;
        const fitRatio = settled ? settled.fit / (gestureStart.fit || 1) : 1;
        const settledVisual = settled ? (() => {
          const box = this.getImageBox();
          return getRotatedVisualSizeFor(
            box.width,
            box.height,
            settled.angle,
            settled.fit
          );
        })() : void 0;
        gesture = void 0;
        twist = void 0;
        angleSamples = [];
        const held = this.caught;
        if (!locked && held) {
          this.caught = void 0;
          this.beginZoom(held.target.scale);
          this.zoomTo(held.target, held.swap);
          this.core.touchAction = void 0;
          return;
        }
        if (!cancelled && shouldCloseOnPinch({
          scale: this.scale,
          maxGestureScale,
          pinchToClose: this.core.settings.pinchToClose,
          closable: this.core.settings.closable,
          twisted
        })) {
          this.core.outer.removeClass("lg-zoom-dragging");
          this.core.closeGalleryFrom(
            this.getPose(),
            getWindowedVelocity(midSamples, Date.now())
          );
        } else if (this.scale <= 1) {
          this.core.outer.removeClass("lg-zoomed");
          this.runZoom(
            [
              __spreadProps(__spreadValues(__spreadValues({}, MOTION_SPRINGS.glide), SCALE_REST), {
                from: this.scale,
                velocity: 0,
                target: 1
              }),
              __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
                from: this.left,
                velocity: 0,
                target: 0
              }),
              __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
                from: this.top,
                velocity: 0,
                target: 0
              })
            ],
            () => {
              this.core.outer.removeClass("lg-zoom-dragging");
              this.resetZoom();
            }
          );
        } else {
          const actualSizeScale = startMaxScale;
          const targetScale = Math.min(
            this.scale,
            Math.max(actualSizeScale, 1)
          );
          const midVelocity = getWindowedVelocity(midSamples, Date.now());
          const basePan = getTwoFingerPan(
            lastMid,
            startMid,
            startPan,
            initScale,
            targetScale * fitRatio,
            turn
          );
          const glide = {
            x: basePan.x + project(midVelocity.x),
            y: basePan.y + project(midVelocity.y)
          };
          const pan = this.clampPinchPan(
            glide,
            targetScale,
            settledVisual
          );
          this.positionChanged = true;
          this.manageActualPixelClassNames();
          this.core.outer.addClass("lg-zoomed");
          this.runZoom(
            [
              __spreadProps(__spreadValues(__spreadValues({}, MOTION_SPRINGS.glide), SCALE_REST), {
                from: this.scale,
                velocity: 0,
                target: targetScale
              }),
              __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
                from: this.left,
                velocity: midVelocity.x,
                target: pan.x,
                dampingRatio: pan.x !== glide.x ? SPRING_BOUNCE_DAMPING : 1
              }),
              __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
                from: this.top,
                velocity: midVelocity.y,
                target: pan.y,
                dampingRatio: pan.y !== glide.y ? SPRING_BOUNCE_DAMPING : 1
              })
            ],
            () => {
              this.core.outer.removeClass(
                "lg-zoom-dragging lg-zoom-drag-transition"
              );
              if (targetScale >= actualSizeScale) {
                this.setZoomImageSize();
              }
            }
          );
        }
        this.core.touchAction = void 0;
      };
      this.core.$inner.on("touchend.lg", (e) => {
        if (this.core.touchAction === "pinch" && onStage(e.target)) {
          endPinch(false);
        }
      });
      this.core.$inner.on("touchcancel.lg", () => {
        if (this.core.touchAction === "pinch") {
          endPinch(true);
        }
      });
    }
    touchendZoom(startCoords, endCoords, allowX, allowY, velocity) {
      const _LGel = this.core.getSlideItem(this.core.index).find(".lg-img-wrap").first();
      const possibleSwipeCords = this.getPossibleSwipeDragCords();
      const current = this.getZoomSwipeCords(
        startCoords,
        endCoords,
        allowX,
        allowY,
        possibleSwipeCords
      );
      const caught = this.caught;
      if (caught) {
        this.caught = void 0;
        const scale = caught.target.scale;
        const glide = {
          x: allowX ? current.x + project(velocity.x) : this.left,
          y: allowY ? current.y + project(velocity.y) : this.top
        };
        const pan = scale > 1 ? this.clampPinchPan(
          getPointZoomPan(
            { x: 0, y: 0 },
            glide,
            this.scale,
            scale
          ),
          scale
        ) : { x: 0, y: 0 };
        this.left = current.x;
        this.top = current.y;
        this.positionChanged = true;
        this.beginZoom(scale);
        this.zoomTo({ scale, x: pan.x, y: pan.y }, caught.swap, {
          scale: 0,
          x: velocity.x,
          y: velocity.y
        });
        return;
      }
      const clampAxis = (value, min, max) => Math.min(Math.max(value, max), min);
      const targetX = allowX ? clampAxis(
        current.x + project(velocity.x),
        possibleSwipeCords.minX,
        possibleSwipeCords.maxX
      ) : this.left;
      const targetY = allowY ? clampAxis(
        current.y + project(velocity.y),
        possibleSwipeCords.minY,
        possibleSwipeCords.maxY
      ) : this.top;
      this.positionChanged = true;
      if (Math.abs(targetX - current.x) < 1 && Math.abs(targetY - current.y) < 1) {
        this.left = targetX;
        this.top = targetY;
        this.setZoomSwipeStyles(_LGel, { x: targetX, y: targetY });
        this.core.outer.removeClass(
          "lg-zoom-dragging lg-zoom-drag-transition"
        );
        return;
      }
      this.core.outer.addClass("lg-zoom-dragging");
      this.runZoom(
        [
          __spreadProps(__spreadValues(__spreadValues({}, MOTION_SPRINGS.glide), SCALE_REST), {
            from: this.scale,
            velocity: 0,
            target: this.scale
          }),
          __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
            from: current.x,
            velocity: velocity.x,
            target: targetX,
            dampingRatio: targetX !== current.x + project(velocity.x) ? SPRING_BOUNCE_DAMPING : 1
          }),
          __spreadProps(__spreadValues({}, MOTION_SPRINGS.glide), {
            from: current.y,
            velocity: velocity.y,
            target: targetY,
            dampingRatio: targetY !== current.y + project(velocity.y) ? SPRING_BOUNCE_DAMPING : 1
          })
        ],
        () => {
          this.core.outer.removeClass(
            "lg-zoom-dragging lg-zoom-drag-transition"
          );
        }
      );
    }
    getZoomSwipeCords(startCoords, endCoords, allowX, allowY, possibleSwipeCords) {
      const distance = {};
      if (allowY) {
        distance.y = this.top + (endCoords.y - startCoords.y);
        if (this.isBeyondPossibleTop(distance.y, possibleSwipeCords.minY)) {
          distance.y = possibleSwipeCords.minY + getRubberBand(
            distance.y - possibleSwipeCords.minY,
            this.containerRect.height
          );
        } else if (this.isBeyondPossibleBottom(distance.y, possibleSwipeCords.maxY)) {
          distance.y = possibleSwipeCords.maxY + getRubberBand(
            distance.y - possibleSwipeCords.maxY,
            this.containerRect.height
          );
        }
      } else {
        distance.y = this.top;
      }
      if (allowX) {
        distance.x = this.left + (endCoords.x - startCoords.x);
        if (this.isBeyondPossibleLeft(distance.x, possibleSwipeCords.minX)) {
          distance.x = possibleSwipeCords.minX + getRubberBand(
            distance.x - possibleSwipeCords.minX,
            this.containerRect.width
          );
        } else if (this.isBeyondPossibleRight(distance.x, possibleSwipeCords.maxX)) {
          distance.x = possibleSwipeCords.maxX + getRubberBand(
            distance.x - possibleSwipeCords.maxX,
            this.containerRect.width
          );
        }
      } else {
        distance.x = this.left;
      }
      return distance;
    }
    isBeyondPossibleLeft(x, minX) {
      return x >= minX;
    }
    isBeyondPossibleRight(x, maxX) {
      return x <= maxX;
    }
    isBeyondPossibleTop(y, minY) {
      return y >= minY;
    }
    isBeyondPossibleBottom(y, maxY) {
      return y <= maxY;
    }
    isImageSlide(index) {
      const currentItem = this.core.galleryItems[index];
      return this.core.getSlideType(currentItem) === "image";
    }
    getPossibleSwipeDragCords(scale) {
      const imgRect = this.getImageBox().rect;
      let imageHeight = imgRect.height;
      let imageWidth = imgRect.width;
      if (scale) {
        imageHeight = imageHeight + scale * imageHeight;
        imageWidth = imageWidth + scale * imageWidth;
      }
      const { bottom } = this.core.mediaContainerPosition;
      const minY = (imageHeight - this.containerRect.height) / 2;
      const maxY = (this.containerRect.height - imageHeight) / 2 + bottom;
      const minX = (imageWidth - this.containerRect.width) / 2;
      const maxX = (this.containerRect.width - imageWidth) / 2;
      const possibleSwipeCords = {
        minY,
        maxY,
        minX,
        maxX
      };
      return possibleSwipeCords;
    }
    setZoomSwipeStyles(LGel, distance) {
      LGel.css(
        "transform",
        "translate3d(" + distance.x + "px, " + distance.y + "px, 0)"
      );
    }
    zoomSwipe() {
      let startCoords = {};
      let endCoords = {};
      let isMoved = false;
      let allowX = false;
      let allowY = false;
      let samples = [];
      let possibleSwipeCords;
      let _LGel;
      let $item = this.core.getSlideItem(this.core.index);
      this.core.$inner.on("touchstart.lg", (e) => {
        if (!this.isImageSlide(this.core.index)) {
          return;
        }
        $item = this.core.getSlideItem(this.core.index);
        if ((this.$LG(e.target).hasClass("lg-item") || $item.get().contains(e.target)) && e.touches.length === 1 && this.core.outer.hasClass("lg-zoomed")) {
          e.preventDefault();
          this.stopZoomSpring();
          isMoved = false;
          endCoords = {};
          const startPoint = this.getSwipeCords(e);
          samples = [{ x: startPoint.x, y: startPoint.y, t: Date.now() }];
          this.core.touchAction = "zoomSwipe";
          _LGel = this.core.getSlideItem(this.core.index).find(".lg-img-wrap").first();
          const dragAllowedAxises = this.getDragAllowedAxises(0);
          allowY = dragAllowedAxises.allowY;
          allowX = dragAllowedAxises.allowX;
          startCoords = this.getSwipeCords(e);
          possibleSwipeCords = this.getPossibleSwipeDragCords();
          this.core.outer.addClass(
            "lg-zoom-dragging lg-zoom-drag-transition"
          );
        }
      });
      this.core.$inner.on("touchmove.lg", (e) => {
        if (e.touches.length === 1 && this.core.touchAction === "zoomSwipe" && (this.$LG(e.target).hasClass("lg-item") || $item.get().contains(e.target))) {
          e.preventDefault();
          this.core.touchAction = "zoomSwipe";
          endCoords = this.getSwipeCords(e);
          samples = pushVelocitySample(samples, {
            x: endCoords.x,
            y: endCoords.y,
            t: Date.now()
          });
          if (!isMoved && (Math.abs(endCoords.x - startCoords.x) > ZOOM_SWIPE_SLOP || Math.abs(endCoords.y - startCoords.y) > ZOOM_SWIPE_SLOP)) {
            isMoved = true;
            startCoords = {
              x: startCoords.x + clampSlop(endCoords.x - startCoords.x),
              y: startCoords.y + clampSlop(endCoords.y - startCoords.y)
            };
          }
          if (isMoved) {
            this.setZoomSwipeStyles(
              _LGel,
              this.getZoomSwipeCords(
                startCoords,
                endCoords,
                allowX,
                allowY,
                possibleSwipeCords
              )
            );
          }
        }
      });
      this.core.$inner.on("touchend.lg", (e) => {
        if (this.core.touchAction === "zoomSwipe" && (this.$LG(e.target).hasClass("lg-item") || $item.get().contains(e.target))) {
          e.preventDefault();
          this.core.touchAction = void 0;
          this.core.outer.removeClass("lg-zoom-dragging");
          if (!isMoved) {
            this.settleIntoBounds();
            return;
          }
          isMoved = false;
          this.touchendZoom(
            startCoords,
            endCoords,
            allowX,
            allowY,
            getWindowedVelocity(samples, Date.now())
          );
        }
      });
      this.core.$inner.on("touchcancel.lg", () => {
        if (this.core.touchAction !== "zoomSwipe") {
          return;
        }
        this.core.touchAction = void 0;
        this.core.outer.removeClass("lg-zoom-dragging");
        if (!isMoved) {
          this.settleIntoBounds();
          return;
        }
        isMoved = false;
        this.touchendZoom(startCoords, endCoords, allowX, allowY, {
          x: 0,
          y: 0
        });
      });
    }
    zoomDrag() {
      let startCoords = {};
      let endCoords = {};
      let isDragging = false;
      let isMoved = false;
      let allowX = false;
      let allowY = false;
      let dragSamples = [];
      let possibleSwipeCords;
      let _LGel;
      this.core.outer.on("mousedown.lg.zoom", (e) => {
        if (!this.isImageSlide(this.core.index)) {
          return;
        }
        const $item = this.core.getSlideItem(this.core.index);
        if (this.$LG(e.target).hasClass("lg-item") || $item.get().contains(e.target)) {
          if (this.core.outer.hasClass("lg-zoomed")) {
            this.stopZoomSpring();
          }
          dragSamples = [{ x: e.pageX, y: e.pageY, t: Date.now() }];
          _LGel = this.core.getSlideItem(this.core.index).find(".lg-img-wrap").first();
          const dragAllowedAxises = this.getDragAllowedAxises(0);
          allowY = dragAllowedAxises.allowY;
          allowX = dragAllowedAxises.allowX;
          if (this.core.outer.hasClass("lg-zoomed")) {
            if (this.$LG(e.target).hasClass("lg-object") && (allowX || allowY)) {
              e.preventDefault();
              startCoords = this.getDragCords(e);
              possibleSwipeCords = this.getPossibleSwipeDragCords();
              isDragging = true;
              this.core.outer.removeClass("lg-grab").addClass(
                "lg-grabbing lg-zoom-drag-transition lg-zoom-dragging"
              );
            }
          }
        }
      });
      this.$LG(window).on(
        `mousemove.lg.zoom.global${this.core.lgId}`,
        (e) => {
          if (isDragging) {
            isMoved = true;
            endCoords = this.getDragCords(e);
            dragSamples = pushVelocitySample(dragSamples, {
              x: endCoords.x,
              y: endCoords.y,
              t: Date.now()
            });
            const distance = this.getZoomSwipeCords(
              startCoords,
              endCoords,
              allowX,
              allowY,
              possibleSwipeCords
            );
            this.setZoomSwipeStyles(_LGel, distance);
          }
        }
      );
      this.$LG(window).on(`mouseup.lg.zoom.global${this.core.lgId}`, (e) => {
        if (isDragging) {
          isDragging = false;
          this.core.outer.removeClass("lg-zoom-dragging");
          if (isMoved && (startCoords.x !== endCoords.x || startCoords.y !== endCoords.y)) {
            endCoords = this.getDragCords(e);
            this.touchendZoom(
              startCoords,
              endCoords,
              allowX,
              allowY,
              getWindowedVelocity(dragSamples, Date.now())
            );
          } else {
            this.settleIntoBounds();
          }
          isMoved = false;
        } else if (this.caught) {
          this.settleIntoBounds();
        }
        this.core.outer.removeClass("lg-grabbing").addClass("lg-grab");
      });
    }
    closeGallery() {
      if (this.imageReset) {
        this.resetImageTranslate(this.core.index);
      }
      this.resetZoom();
    }
    destroy() {
      this.$LG(window).off(`.lg.zoom.global${this.core.lgId}`);
      this.core.LGel.off(".lg.zoom");
      this.core.LGel.off(".zoom");
      clearTimeout(this.zoomableTimeout);
      this.zoomableTimeout = false;
    }
  }
  return Zoom;
});
//# sourceMappingURL=lg-zoom.umd.js.map
