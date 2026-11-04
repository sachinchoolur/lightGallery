(function(global, factory) {
  typeof exports === "object" && typeof module !== "undefined" ? module.exports = factory() : typeof define === "function" && define.amd ? define(factory) : (global = typeof globalThis !== "undefined" ? globalThis : global || self, global.lightGallery = factory());
})(this, function() {
  "use strict";/*!
 * lightgallery | 3.0.0 | November 4th 2026
 * http://www.lightgalleryjs.com/
 * Copyright (c) 2020 Sachin Neravath;
 * @license GPLv3
 */

  function getVideoInfo(src, hasHtml5Video) {
    if (!src) {
      return hasHtml5Video ? { html5: true } : void 0;
    }
    const youtube = src.match(
      /\/\/(?:www\.)?youtu(?:\.be|be\.com|be-nocookie\.com)\/(?:watch\?v=|embed\/)?([a-z0-9\-_%]+)([&|?][\S]*)*/i
    );
    if (youtube) {
      return { youtube: [...youtube] };
    }
    const vimeo = src.match(
      /\/\/(?:www\.)?(?:player\.)?vimeo.com\/(?:video\/)?([0-9a-z\-_]+)(.*)?/i
    );
    if (vimeo) {
      return { vimeo: [...vimeo] };
    }
    const wistia = src.match(
      /https?:\/\/(.+)?(wistia\.com|wi\.st)\/(medias|embed)\/([0-9a-z\-_]+)(.*)/
    );
    if (wistia) {
      return { wistia: [...wistia] };
    }
    return hasHtml5Video ? { html5: true } : void 0;
  }
  function getYouTubePosterUrl(videoInfo) {
    if (!(videoInfo == null ? void 0 : videoInfo.youtube)) {
      return void 0;
    }
    return `//img.youtube.com/vi/${videoInfo.youtube[1]}/maxresdefault.jpg`;
  }
  function getFacadePoster(item, videoInfo, loadYouTubePoster) {
    if (!videoInfo || videoInfo.html5) {
      return item.poster || void 0;
    }
    return item.poster || (loadYouTubePoster ? getYouTubePosterUrl(videoInfo) : void 0) || item.thumb || void 0;
  }
  const TESTING_LICENSE_KEY = "0000-0000-000-0000";
  const LICENSE_KEY_PREFIX = "LIG";
  const LICENSE_DOCS = "https://www.lightgalleryjs.com/docs/license/";
  function checkLicenseKey(licenseKey) {
    const key = (licenseKey != null ? licenseKey : "").trim();
    if (!key) {
      return {
        level: "error",
        message: `lightGallery: please provide a valid license key. See ${LICENSE_DOCS}`
      };
    }
    if (key === TESTING_LICENSE_KEY) {
      return {
        level: "warn",
        message: `lightGallery: ${key} license key is not valid for production use. See ${LICENSE_DOCS}`
      };
    }
    if (!key.startsWith(LICENSE_KEY_PREFIX)) {
      return {
        level: "warn",
        message: `lightGallery: this license key is for v1 or v2 and is not valid for v3. Please upgrade to a v3 license. See ${LICENSE_DOCS}`
      };
    }
    return null;
  }
  let pageLicenseKey;
  const loggedNotices = /* @__PURE__ */ new Set();
  function setLicenseKey(licenseKey) {
    pageLicenseKey = licenseKey;
  }
  function resolveLicenseKey(instanceKey) {
    const own = (instanceKey != null ? instanceKey : "").trim();
    if (pageLicenseKey !== void 0 && (!own || own === TESTING_LICENSE_KEY)) {
      return pageLicenseKey;
    }
    return instanceKey != null ? instanceKey : TESTING_LICENSE_KEY;
  }
  function takeLicenseNotice(instanceKey) {
    const notice = checkLicenseKey(resolveLicenseKey(instanceKey));
    if (!notice || loggedNotices.has(notice.message)) return null;
    loggedNotices.add(notice.message);
    return notice;
  }
  function formatSlideAnnouncement(options) {
    const base = options.template.replace("{index}", String(options.index)).replace("{total}", String(options.total));
    const caption = (options.caption || "").replace(/\s+/g, " ").trim();
    return caption ? `${base}, ${caption}` : base;
  }
  var __defProp$5 = Object.defineProperty;
  var __defProps$4 = Object.defineProperties;
  var __getOwnPropDescs$4 = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols$5 = Object.getOwnPropertySymbols;
  var __hasOwnProp$5 = Object.prototype.hasOwnProperty;
  var __propIsEnum$5 = Object.prototype.propertyIsEnumerable;
  var __defNormalProp$5 = (obj, key, value) => key in obj ? __defProp$5(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues$5 = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp$5.call(b, prop))
        __defNormalProp$5(a, prop, b[prop]);
    if (__getOwnPropSymbols$5)
      for (var prop of __getOwnPropSymbols$5(b)) {
        if (__propIsEnum$5.call(b, prop))
          __defNormalProp$5(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps$4 = (a, b) => __defProps$4(a, __getOwnPropDescs$4(b));
  const REMOVED_GALLERY_MODES = [
    "lg-zoom-out-in",
    "lg-zoom-in-out",
    "lg-slide-circular",
    "lg-slide-circular-vertical",
    "lg-slide-vertical",
    "lg-slide-vertical-growth",
    "lg-slide-skew-only",
    "lg-slide-skew-only-rev",
    "lg-slide-skew-only-y",
    "lg-slide-skew-only-y-rev",
    "lg-slide-skew-rev",
    "lg-slide-skew-cross",
    "lg-slide-skew-cross-rev",
    "lg-slide-skew-ver",
    "lg-slide-skew-ver-rev",
    "lg-slide-skew-ver-cross",
    "lg-slide-skew-ver-cross-rev",
    "lg-lollipop",
    "lg-lollipop-rev",
    "lg-rotate",
    "lg-rotate-rev",
    "lg-tube"
  ];
  const warnedRemovedModes = /* @__PURE__ */ new Set();
  function resolveGalleryMode(mode) {
    if (!REMOVED_GALLERY_MODES.includes(mode)) {
      return mode;
    }
    if (!warnedRemovedModes.has(mode) && typeof console !== "undefined") {
      warnedRemovedModes.add(mode);
      console.warn(
        `lightGallery: the transition mode "${mode}" was removed in 3.1 and renders as lg-slide. See https://www.lightgalleryjs.com/docs/migration/#transition-modes`
      );
    }
    return "lg-slide";
  }
  const REDUCED_MOTION_PROFILE = {
    mode: "lg-fade",
    speed: 150,
    startAnimationDuration: 200,
    backdropDuration: 200,
    zoomFromOrigin: false,
    slideEndAnimation: false
  };
  function resolveMotion(motion, prefersReducedMotion) {
    if (motion === "auto") {
      return prefersReducedMotion ? "reduced" : "full";
    }
    return motion;
  }
  function applyMotionProfile(settings, prefersReducedMotion) {
    const motion = resolveMotion(settings.motion, prefersReducedMotion);
    if (motion === "reduced") {
      return __spreadProps$4(__spreadValues$5(__spreadValues$5({}, settings), REDUCED_MOTION_PROFILE), { motion });
    }
    return __spreadProps$4(__spreadValues$5({}, settings), { motion });
  }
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
  function sampleRelease(from, velocity, target, config = {}, {
    stepMs = 8,
    restDelta,
    restVelocity,
    maxMs = 5e3
  } = {}) {
    const times = [0];
    const positions = [from];
    let state = { position: from, velocity };
    let elapsed = 0;
    for (; ; ) {
      if (isSpringSettled(state, target, restDelta, restVelocity)) {
        break;
      }
      const step = sampleStepAt(elapsed, stepMs);
      if (elapsed + step > maxMs) {
        break;
      }
      state = stepSpring(state, target, step, config);
      elapsed += step;
      times.push(elapsed);
      positions.push(state.position);
    }
    positions[positions.length - 1] = target;
    return { duration: elapsed, times, positions };
  }
  function springStateAt(from, velocity, target, config = {}, tMs) {
    return stepSpring(
      { position: from, velocity },
      target,
      Math.max(tMs, 0),
      config
    );
  }
  const SWIPE_AXIS_THRESHOLD = 10;
  const FLICK_VELOCITY = 0.5;
  const FLICK_MIN_DISTANCE = 20;
  const VERTICAL_CLOSE_THRESHOLD = 100;
  const VERTICAL_CLOSE_RATIO = 0.4;
  const VERTICAL_CLOSE_MIN_DRAG = 40;
  const SLIDE_EDGE_FRICTION = 0.35;
  const RUBBER_BAND_STIFFNESS = 0.55;
  function getRubberBand(overshoot, limit, stiffness = RUBBER_BAND_STIFFNESS) {
    if (overshoot === 0 || limit <= 0) {
      return 0;
    }
    const x = Math.abs(overshoot);
    return Math.sign(overshoot) * (1 - 1 / (x * stiffness / limit + 1)) * limit;
  }
  function getEdgeFrictionedDelta(deltaX, hasPrev, hasNext, direction = "ltr", slideWidth = 0) {
    const [towardPrev, towardNext] = direction === "rtl" ? [hasNext, hasPrev] : [hasPrev, hasNext];
    if (deltaX > 0 && !towardPrev || deltaX < 0 && !towardNext) {
      return slideWidth > 0 ? getRubberBand(deltaX, slideWidth) : deltaX * SLIDE_EDGE_FRICTION;
    }
    return deltaX;
  }
  function getSwipeAxis(deltaX, deltaY, current) {
    if (current) {
      return current;
    }
    if (Math.abs(deltaX) > SWIPE_AXIS_THRESHOLD) {
      return "horizontal";
    }
    if (Math.abs(deltaY) > SWIPE_AXIS_THRESHOLD) {
      return "vertical";
    }
    return void 0;
  }
  function getHorizontalDragTransforms(deltaX, slideWidth, direction = "ltr") {
    const slideWidthAmount = slideWidth * 15 / 100;
    const gutter = slideWidthAmount - Math.abs(deltaX * 10 / 100);
    const before = `translate3d(${-slideWidth + deltaX - gutter}px, 0px, 0px)`;
    const after = `translate3d(${slideWidth + deltaX + gutter}px, 0px, 0px)`;
    return {
      current: `translate3d(${deltaX}px, 0px, 0px)`,
      // In RTL the prev slide rests to the physical right (lg-rtl.css
      // flips the resting positions the same way).
      prev: direction === "rtl" ? after : before,
      next: direction === "rtl" ? before : after
    };
  }
  function getVerticalDragEffects(deltaY, viewportWidth, viewportHeight) {
    const distance = Math.abs(deltaY);
    const scale = 1 - distance / (viewportWidth * 2);
    return {
      backdropOpacity: 1 - distance / viewportHeight,
      transform: `translate3d(0px, ${deltaY}px, 0px) scale3d(${scale}, ${scale}, 1)`,
      hideUi: distance > VERTICAL_CLOSE_THRESHOLD
    };
  }
  function getCloseDragEffects(deltaX, deltaY, viewportWidth, viewportHeight) {
    const distance = Math.hypot(deltaX, deltaY);
    const scale = Math.max(1 - distance / (viewportWidth * 2), 0.1);
    return {
      x: deltaX,
      y: deltaY,
      scale,
      backdropOpacity: Math.max(1 - distance / viewportHeight, 0),
      transform: `translate3d(${deltaX}px, ${deltaY}px, 0px) scale3d(${scale}, ${scale}, 1)`,
      hideUi: Math.abs(deltaY) > VERTICAL_CLOSE_THRESHOLD
    };
  }
  function getSwipeReleaseVerdict({
    deltaX,
    velocityX,
    threshold,
    flickVelocity = FLICK_VELOCITY,
    viewportWidth,
    direction = "ltr"
  }) {
    const distance = Math.abs(deltaX);
    const directionMatches = deltaX !== 0 && Math.sign(velocityX) === Math.sign(deltaX);
    const projected = deltaX + project(velocityX);
    const passes = distance > threshold || distance > FLICK_MIN_DISTANCE && directionMatches && Math.abs(velocityX) > flickVelocity || viewportWidth !== void 0 && distance > FLICK_MIN_DISTANCE && directionMatches && Math.abs(projected) > viewportWidth / 2;
    if (!passes) {
      return "stay";
    }
    const towardNext = direction === "rtl" ? deltaX > 0 : deltaX < 0;
    return towardNext ? "next" : "prev";
  }
  function shouldCloseOnVerticalDrag(deltaY, velocityY, viewportHeight, options) {
    if (!options.closable || !options.swipeToClose || deltaY === 0) {
      return false;
    }
    if (Math.abs(deltaY) < VERTICAL_CLOSE_MIN_DRAG) {
      return false;
    }
    const projected = deltaY + project(velocityY);
    return Math.sign(projected) === Math.sign(deltaY) && Math.abs(projected) > VERTICAL_CLOSE_RATIO * viewportHeight;
  }
  function resolveSwipeTarget(verdict, currentIndex, slidesCount, loop) {
    if (verdict === "stay") {
      return null;
    }
    const touchLoop = loop && slidesCount >= 3;
    if (verdict === "next") {
      if (currentIndex + 1 < slidesCount) {
        return currentIndex + 1;
      }
      return touchLoop ? 0 : null;
    }
    if (currentIndex > 0) {
      return currentIndex - 1;
    }
    return touchLoop ? slidesCount - 1 : null;
  }
  function getCaughtReleaseVerdict({
    heading,
    projectedTravel,
    swipe,
    direction
  }) {
    if (swipe !== "stay") {
      if (swipe === direction) {
        return heading === "to" ? "beyond" : "land";
      }
      return heading === "from" ? "behind" : "back";
    }
    return projectedTravel > 0.5 ? "land" : "back";
  }
  var __defProp$4 = Object.defineProperty;
  var __defProps$3 = Object.defineProperties;
  var __getOwnPropDescs$3 = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols$4 = Object.getOwnPropertySymbols;
  var __hasOwnProp$4 = Object.prototype.hasOwnProperty;
  var __propIsEnum$4 = Object.prototype.propertyIsEnumerable;
  var __defNormalProp$4 = (obj, key, value) => key in obj ? __defProp$4(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues$4 = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp$4.call(b, prop))
        __defNormalProp$4(a, prop, b[prop]);
    if (__getOwnPropSymbols$4)
      for (var prop of __getOwnPropSymbols$4(b)) {
        if (__propIsEnum$4.call(b, prop))
          __defNormalProp$4(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps$3 = (a, b) => __defProps$3(a, __getOwnPropDescs$3(b));
  const CROSSFADE_DRAG_RANGE = 0.5;
  const CROSSFADE_DRAG_PARALLAX = 0.35;
  const PARALLAX_INNER = 0.5;
  const STACK_COVERED_SCALE = 0.94;
  const STACK_COVERED_OPACITY = 0.5;
  const STACK_SHADE_NEAR = 0.2;
  const STACK_SHADE_FAR = 1 / 3;
  const WIPE_COVERED_OPACITY = 0.6;
  const WIPE_EDGE_BAND = 0.05;
  const crossfade = (prev, next) => ({
    prev,
    next,
    crossfade: true,
    range: CROSSFADE_DRAG_RANGE,
    parallax: CROSSFADE_DRAG_PARALLAX
  });
  const pinned = (prev, next) => ({ prev, next, crossfade: false, range: 1, parallax: 0 });
  const REDUCED_MOTION_DRAG = __spreadProps$3(__spreadValues$4({}, crossfade({}, {})), {
    parallax: 0
  });
  const DRAG_MODES = {
    "lg-fade": crossfade({}, {}),
    "lg-zoom-in": crossfade({ scale: 1.3 }, { scale: 1.3 }),
    "lg-zoom-in-big": crossfade({ scale: 2 }, { scale: 2 }),
    "lg-zoom-out": crossfade({ scale: 0.7 }, { scale: 0.7 }),
    "lg-zoom-out-big": crossfade({ scale: 0 }, { scale: 0 }),
    "lg-soft-zoom": crossfade({ scale: 1.1 }, { scale: 0.9 }),
    "lg-scale-up": crossfade({ scale: 0.8, y: 0.1 }, { scale: 0.8, y: 0.1 }),
    "lg-slide-skew": pinned({ skewX: 20, x: -1 }, { skewX: 20, x: 1 }),
    "lg-parallax": __spreadProps$3(__spreadValues$4({}, pinned({ x: -1 }, { x: 1 })), { inner: PARALLAX_INNER }),
    "lg-stack": __spreadProps$3(__spreadValues$4({}, pinned(
      {
        x: -0.22,
        scale: STACK_COVERED_SCALE,
        opacity: STACK_COVERED_OPACITY
      },
      { x: 1 }
    )), {
      shade: { near: STACK_SHADE_NEAR, far: STACK_SHADE_FAR }
    }),
    "lg-wipe": __spreadProps$3(__spreadValues$4({}, pinned(
      { x: -0.15, opacity: WIPE_COVERED_OPACITY },
      { x: 1 }
    )), {
      inner: 1,
      innerOnTop: true,
      shade: { near: WIPE_EDGE_BAND, far: WIPE_EDGE_BAND }
    })
  };
  function getDragMode(mode) {
    return mode in DRAG_MODES ? mode : "lg-slide";
  }
  function hasInnerFrame(mode) {
    var _a;
    return ((_a = DRAG_MODES[mode]) == null ? void 0 : _a.inner) !== void 0;
  }
  function getEdgeShade(travel, near, far) {
    if (travel <= 0 || travel >= 1) {
      return 0;
    }
    return format$1(Math.min(1, travel / near) * Math.min(1, (1 - travel) / far));
  }
  function getDragCommitDistance(mode, slideWidth) {
    const spec = DRAG_MODES[mode];
    return spec ? spec.range * slideWidth : slideWidth * 115 / 110;
  }
  function getSlideFrame(mode, offset, slideWidth, direction = "ltr", motion = "full") {
    const mirror = direction === "rtl" ? -1 : 1;
    const commit = motion === "reduced" ? REDUCED_MOTION_DRAG.range * slideWidth : getDragCommitDistance(mode, slideWidth);
    const deltaX = -offset * commit * mirror;
    return getDragFrame(mode, deltaX, slideWidth, direction, motion);
  }
  function getDragFrame(mode, deltaX, slideWidth, direction = "ltr", motion = "full") {
    const spec = motion === "reduced" ? REDUCED_MOTION_DRAG : DRAG_MODES[mode];
    if (!spec) {
      const transforms = getHorizontalDragTransforms(
        deltaX,
        slideWidth,
        direction
      );
      return {
        current: { transform: transforms.current, opacity: 1 },
        prev: { transform: transforms.prev, opacity: 1 },
        next: { transform: transforms.next, opacity: 1 }
      };
    }
    const mirror = direction === "rtl" ? -1 : 1;
    const towardNext = direction === "rtl" ? deltaX > 0 : deltaX < 0;
    const rangePx = spec.range * slideWidth;
    const travel = rangePx > 0 ? Math.abs(deltaX) / rangePx : 0;
    const progress = Math.min(travel, 1);
    const translateProgress = spec.crossfade ? progress : travel;
    const finger = slideWidth > 0 ? deltaX / slideWidth : 0;
    const outgoingShift = spec.parallax * finger;
    const incomingShift = spec.parallax * (finger - Math.sign(deltaX) * spec.range);
    const used = {
      skew: spec.prev.skewX !== void 0 || spec.next.skewX !== void 0,
      scale: spec.prev.scale !== void 0 || spec.next.scale !== void 0,
      translate: spec.parallax > 0 || spec.prev.x !== void 0 || spec.next.x !== void 0 || spec.prev.y !== void 0 || spec.next.y !== void 0
    };
    const rest = (state) => {
      var _a, _b, _c, _d, _e;
      return {
        x: ((_a = state.x) != null ? _a : 0) * mirror,
        y: (_b = state.y) != null ? _b : 0,
        scale: (_c = state.scale) != null ? _c : 1,
        skewX: (_d = state.skewX) != null ? _d : 0,
        opacity: (_e = state.opacity) != null ? _e : 1
      };
    };
    const centre = rest({});
    const prevRest = rest(spec.prev);
    const nextRest = rest(spec.next);
    const incomingRest = towardNext ? nextRest : prevRest;
    const outgoingRest = towardNext ? prevRest : nextRest;
    const otherRest = towardNext ? prevRest : nextRest;
    const between = (from, to, shift) => {
      const parts = [];
      const x = lerp(from.x, to.x, translateProgress) + shift;
      if (used.skew) {
        parts.push(
          `skew(${format$1(
            lerp(from.skewX, to.skewX, progress)
          )}deg, 0deg)`
        );
      }
      if (used.scale) {
        const scale = format$1(lerp(from.scale, to.scale, progress));
        parts.push(`scale3d(${scale}, ${scale}, 1)`);
      }
      if (used.translate) {
        const y = lerp(from.y, to.y, translateProgress);
        parts.push(
          `translate3d(${format$1(x * 100)}%, ${format$1(y * 100)}%, 0)`
        );
      }
      const transform = parts.length ? parts.join(" ") : "none";
      const style = {
        transform,
        // A pinned mode scrubs a resting opacity with the scale (the
        // covered card of lg-stack); a crossfade overrides it below.
        opacity: format$1(lerp(from.opacity, to.opacity, progress))
      };
      const top = from !== to && (from === nextRest || to === nextRest);
      if (spec.inner !== void 0) {
        const inner = spec.innerOnTop && !top ? 0 : spec.inner;
        style.inner = `translate3d(${format$1(-inner * x * 100)}%, 0%, 0)`;
      }
      if (spec.shade) {
        style.shade = top ? getEdgeShade(x * mirror, spec.shade.near, spec.shade.far) : 0;
      }
      return style;
    };
    const current = between(centre, outgoingRest, outgoingShift);
    const incoming = between(incomingRest, centre, incomingShift);
    const other = between(otherRest, otherRest, 0);
    if (spec.crossfade) {
      current.opacity = 1 - progress;
      incoming.opacity = progress;
      other.opacity = 0;
    }
    return {
      current,
      prev: towardNext ? other : incoming,
      next: towardNext ? incoming : other
    };
  }
  function lerp(from, to, t) {
    return from + (to - from) * t;
  }
  function format$1(value) {
    return Math.round(value * 1e4) / 1e4 || 0;
  }
  const CAPTION_RISE_PX = 6;
  function getCaptionFrame(travel, motion = "full") {
    const t = Math.min(Math.abs(travel), 1);
    if (t <= 0.5) {
      return { opacity: 1 - t / 0.5, y: 0 };
    }
    const arrived = (t - 0.5) / 0.5;
    return {
      opacity: arrived,
      y: motion === "reduced" ? 0 : CAPTION_RISE_PX * (1 - arrived)
    };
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
  function isUsableOriginRect(rect) {
    return !!rect && Number.isFinite(rect.left) && Number.isFinite(rect.top) && rect.width > 0 && rect.height > 0;
  }
  const CENTER_CLOSE_SCALE = 0.5;
  function getCenterCloseTransform(scale = CENTER_CLOSE_SCALE) {
    return `translate3d(0, 0, 0) scale3d(${scale}, ${scale}, 1)`;
  }
  function getOriginTransform(input) {
    return formatOriginPose(getOriginPose(input));
  }
  function formatOriginPose({ x, y, scaleX, scaleY }) {
    return `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
  }
  function getOriginPose(input) {
    const { triggerRect, containerRect, top, bottom, imageSize } = input;
    const availableWidth = containerRect.width;
    const availableHeight = containerRect.height - (top + bottom);
    const x = (availableWidth - triggerRect.width) / 2 - triggerRect.left + containerRect.left;
    const y = (availableHeight - triggerRect.height) / 2 - triggerRect.top + top;
    return {
      x: -x,
      y: -y,
      scaleX: triggerRect.width / imageSize.width,
      scaleY: triggerRect.height / imageSize.height
    };
  }
  const coreDefaultIcons = {
    close: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M810 664.667l-238-238 238-238-60-60-238 238-238-238-60 60 238 238-238 238 60 60 238-238 238 238z"/></svg>',
    // Three dots for the toolbar's More options menu button.
    more: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><circle cx="232" cy="512" r="80"/><circle cx="512" cy="512" r="80"/><circle cx="792" cy="512" r="80"/></svg>',
    prev: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M426.667 768q17.667 0 30.167-12.5t12.5-30.167q0-18-12.667-30.333l-225.667-225.667h665q17.667 0 30.167-12.5t12.5-30.167-12.5-30.167-30.167-12.5h-665l225.667-225.667q12.667-12.333 12.667-30.333 0-17.667-12.5-30.167t-30.167-12.5q-18 0-30.333 12.333l-298.667 298.667q-12.333 13-12.333 30.333t12.333 30.333l298.667 298.667q12.667 12.333 30.333 12.333z"/></svg>',
    next: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M597.333 768q18 0 30.333-12.333l298.667-298.667q12.333-12.333 12.333-30.333t-12.333-30.333l-298.667-298.667q-12.333-12.333-30.333-12.333-18.333 0-30.5 12.167t-12.167 30.5q0 18 12.333 30.333l226 225.667h-665q-17.667 0-30.167 12.5t-12.5 30.167 12.5 30.167 30.167 12.5h665l-226 225.667q-12.333 12.333-12.333 30.333 0 18.333 12.167 30.5t30.5 12.167z"/></svg>',
    download: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M170 128.667h684v-86h-684v86zM682 384.667l-170-172-170 172h128v426h84v-426h128z"/></svg>',
    maximize: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M793.003 768l-225.835-225.835c-16.683-16.683-16.683-43.691 0-60.331s43.691-16.683 60.331 0l225.835 225.835v-153.003c0-23.552 19.115-42.667 42.667-42.667s42.667 19.115 42.667 42.667v256c0 5.803-1.152 11.307-3.243 16.341s-5.163 9.728-9.216 13.781c-0.043 0.043-0.043 0.043-0.085 0.085-3.925 3.925-8.619 7.083-13.781 9.216-5.035 2.091-10.539 3.243-16.341 3.243h-256c-23.552 0-42.667-19.115-42.667-42.667s19.115-42.667 42.667-42.667zM230.997 85.334l225.835 225.835c16.683 16.683 16.683 43.691 0 60.331s-43.691 16.683-60.331 0l-225.835-225.835v153.003c0 23.552-19.115 42.667-42.667 42.667s-42.667-19.115-42.667-42.667v-256c0-23.552 19.115-42.667 42.667-42.667h256c23.552 0 42.667 19.115 42.667 42.667s-19.115 42.667-42.667 42.667z"/></svg>',
    minimize: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" fill="currentColor"><path transform="translate(0, 960) scale(1, -1)" d="M700.331 554.667l225.835 225.835c16.683 16.683 16.683 43.691 0 60.331s-43.691 16.683-60.331 0l-225.835-225.835v153.003c0 23.552-19.115 42.667-42.667 42.667s-42.667-19.115-42.667-42.667v-256c0-5.803 1.152-11.307 3.243-16.341s5.163-9.728 9.216-13.781c0.043-0.043 0.043-0.043 0.085-0.085 3.925-3.925 8.619-7.083 13.781-9.216 5.035-2.091 10.539-3.243 16.341-3.243h256c23.552 0 42.667 19.115 42.667 42.667s-19.115 42.667-42.667 42.667zM158.165 12.502l225.835 225.835v-153.003c0-23.552 19.115-42.667 42.667-42.667s42.667 19.115 42.667 42.667v256c0 5.803-1.152 11.307-3.243 16.341s-5.163 9.728-9.216 13.781c-0.043 0.043-0.043 0.043-0.085 0.085-4.096 4.053-8.789 7.125-13.781 9.216-5.035 2.091-10.539 3.243-16.341 3.243h-256c-23.552 0-42.667-19.115-42.667-42.667s19.115-42.667 42.667-42.667h153.003l-225.835-225.835c-16.683-16.683-16.683-43.691 0-60.331s43.691-16.683 60.331 0z"/></svg>'
  };
  var __defProp$3 = Object.defineProperty;
  var __defProps$2 = Object.defineProperties;
  var __getOwnPropDescs$2 = Object.getOwnPropertyDescriptors;
  var __getOwnPropSymbols$3 = Object.getOwnPropertySymbols;
  var __hasOwnProp$3 = Object.prototype.hasOwnProperty;
  var __propIsEnum$3 = Object.prototype.propertyIsEnumerable;
  var __defNormalProp$3 = (obj, key, value) => key in obj ? __defProp$3(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues$3 = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp$3.call(b, prop))
        __defNormalProp$3(a, prop, b[prop]);
    if (__getOwnPropSymbols$3)
      for (var prop of __getOwnPropSymbols$3(b)) {
        if (__propIsEnum$3.call(b, prop))
          __defNormalProp$3(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps$2 = (a, b) => __defProps$2(a, __getOwnPropDescs$2(b));
  const TOOLBAR_PINNED = Number.POSITIVE_INFINITY;
  const TOOLBAR_DEFAULT_PRIORITY = 20;
  const PRIORITY_BY_CLASS = [
    ["lg-close", TOOLBAR_PINNED],
    ["lg-share", 30],
    ["lg-autoplay-button", 30],
    ["lg-download", 30],
    ["lg-fullscreen", 20],
    ["lg-toggle-thumb", 20],
    ["lg-comment-toggle", 20],
    ["lg-maximize", 10],
    ["lg-rotate-left", 10],
    ["lg-rotate-right", 10],
    ["lg-flip-hor", 10],
    ["lg-flip-ver", 10],
    // Gesture duplicates go first: pinch and double-tap do the same. The
    // actual-size button carries one of these two classes as well.
    ["lg-zoom-in", 0],
    ["lg-zoom-out", 0]
  ];
  function getToolbarItemPriority(classList) {
    const classes = new Set(classList);
    for (const [className, priority] of PRIORITY_BY_CLASS) {
      if (classes.has(className)) {
        return priority;
      }
    }
    return TOOLBAR_DEFAULT_PRIORITY;
  }
  function getToolbarOverflow({
    available,
    reserved,
    moreWidth,
    items
  }) {
    if (available <= 0) {
      return [];
    }
    const total = items.reduce((sum, item) => sum + item.width, 0);
    if (reserved + total <= available) {
      return [];
    }
    const candidates = items.map((item, index) => __spreadProps$2(__spreadValues$3({}, item), { index })).filter((item) => item.priority !== TOOLBAR_PINNED).sort((a, b) => a.priority - b.priority || b.index - a.index);
    let used = reserved + moreWidth + total;
    const moved = [];
    for (const item of candidates) {
      if (used <= available) {
        break;
      }
      moved.push(item.index);
      used -= item.width;
    }
    return moved.sort((a, b) => a - b);
  }
  const BACKDROP_CLASS_NAMES = [
    "lg-outer",
    "lg-item",
    "lg-img-wrap",
    "lg-img-rotate"
  ];
  function consumeBackdropPress(event) {
    var _a;
    const classList = (_a = event.target) == null ? void 0 : _a.classList;
    if (!classList || !BACKDROP_CLASS_NAMES.some((name) => classList.contains(name))) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }
  function onTransitionSettle(element, property, fallbackMs, callback) {
    let settled = false;
    let timer;
    const isOwn = (event) => event.target === element && event.propertyName === property;
    const dispose = () => {
      clearTimeout(timer);
      element.removeEventListener("transitionstart", onStart);
      element.removeEventListener("transitionend", onEnd);
    };
    const settle = () => {
      if (settled) {
        return;
      }
      settled = true;
      dispose();
      callback();
    };
    const onStart = (event) => {
      if (isOwn(event)) {
        clearTimeout(timer);
        timer = setTimeout(settle, fallbackMs);
      }
    };
    const onEnd = (event) => {
      if (isOwn(event)) {
        settle();
      }
    };
    element.addEventListener("transitionstart", onStart);
    element.addEventListener("transitionend", onEnd);
    timer = setTimeout(settle, fallbackMs);
    return () => {
      settled = true;
      dispose();
    };
  }
  const DECODE_TIMEOUT_MS = 500;
  function awaitDecode(img, timeoutMs = DECODE_TIMEOUT_MS) {
    if (typeof img.decode !== "function") {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(finish, timeoutMs);
      img.decode().then(finish, finish);
    });
  }
  const OPEN_THUMB_WAIT_MS = 300;
  function whenImageHasPixels(img, ready, timeoutMs = OPEN_THUMB_WAIT_MS) {
    var _a;
    if (typeof img.decode !== "function" || img.complete && ((_a = img.naturalWidth) != null ? _a : 0) > 0) {
      ready();
      return;
    }
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        ready();
      }
    };
    const timer = setTimeout(finish, timeoutMs);
    img.decode().then(finish, finish);
  }
  var __defProp$2 = Object.defineProperty;
  var __defProps$1 = Object.defineProperties;
  var __getOwnPropDescs$1 = Object.getOwnPropertyDescriptors;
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
  var __spreadProps$1 = (a, b) => __defProps$1(a, __getOwnPropDescs$1(b));
  const MOTION_SPRINGS = {
    snap: { dampingRatio: 1, naturalFrequency: 28 },
    glide: {
      dampingRatio: SPRING_SETTLE_DAMPING,
      naturalFrequency: SPRING_NATURAL_FREQUENCY
    },
    flight: { dampingRatio: 0.78, naturalFrequency: 13 },
    flightY: { dampingRatio: 0.78, naturalFrequency: 10.4 },
    flightScale: { dampingRatio: 1, naturalFrequency: 15 },
    flightOut: { dampingRatio: 0.9, naturalFrequency: 16.9 },
    flightOutY: { dampingRatio: 0.9, naturalFrequency: 13.5 },
    flightScaleOut: { dampingRatio: 1, naturalFrequency: 19.5 },
    bounce: { dampingRatio: 0.55, naturalFrequency: 18 },
    drift: { dampingRatio: 1, naturalFrequency: 4 }
  };
  const SETTLE_FACTOR_1PCT = 6.64;
  const MIN_NAV_SPEED_MS = 1;
  function getNavSpring(speedMs) {
    const seconds = Math.max(speedMs, MIN_NAV_SPEED_MS) / 1e3;
    return {
      dampingRatio: SPRING_SETTLE_DAMPING,
      naturalFrequency: SETTLE_FACTOR_1PCT / seconds
    };
  }
  const END_BUMP_VELOCITY = 0.9;
  function getEndBumpVelocity(side, direction = "ltr", velocity = END_BUMP_VELOCITY) {
    const physical = side === "next" ? -velocity : velocity;
    return direction === "rtl" ? -physical : physical;
  }
  function getReleaseSpring(motion, speedMs) {
    return motion === "reduced" ? getNavSpring(speedMs) : MOTION_SPRINGS.glide;
  }
  function getSpringSettleTime(config, band = 0.01, maxMs = 1e4) {
    let state = { position: 0, velocity: 0 };
    let last = 0;
    for (let t = 1; t <= maxMs; t++) {
      state = stepSpring(state, 1, 1, config);
      if (Math.abs(state.position - 1) > band) {
        last = t;
      }
    }
    return last;
  }
  const LINEAR_REST_DELTA = 1e-3;
  const LINEAR_REST_VELOCITY = 5e-5;
  const LINEAR_MIN_MS = 16;
  const LINEAR_MAX_MS = 6e3;
  const LINEAR_TOLERANCE = 15e-4;
  const linearCache = /* @__PURE__ */ new Map();
  const bezierCache = /* @__PURE__ */ new Map();
  function springKey(config) {
    var _a, _b;
    return `${(_a = config.dampingRatio) != null ? _a : SPRING_SETTLE_DAMPING}/${(_b = config.naturalFrequency) != null ? _b : SPRING_NATURAL_FREQUENCY}`;
  }
  function sampleUnitStep(config) {
    const samples = [[0, 0]];
    let state = { position: 0, velocity: 0 };
    let t = 0;
    while (t < LINEAR_MAX_MS) {
      state = stepSpring(state, 1, 1, config);
      t++;
      samples.push([t, state.position]);
      if (t > LINEAR_MIN_MS && Math.abs(state.position - 1) < LINEAR_REST_DELTA && Math.abs(state.velocity) < LINEAR_REST_VELOCITY) {
        break;
      }
    }
    const duration = t;
    return {
      points: samples.map(([time, p]) => [time / duration, p]),
      duration
    };
  }
  function simplify(points, tolerance) {
    if (points.length < 3) {
      return points;
    }
    const a = points[0];
    const b = points[points.length - 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    let farthest = 0;
    let index = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i];
      const d = Math.abs(dy * p[0] - dx * p[1] + b[0] * a[1] - b[1] * a[0]) / length;
      if (d > farthest) {
        farthest = d;
        index = i;
      }
    }
    if (farthest > tolerance) {
      const left = simplify(points.slice(0, index + 1), tolerance);
      const right = simplify(points.slice(index), tolerance);
      return left.slice(0, -1).concat(right);
    }
    return [a, b];
  }
  function round(n, decimals) {
    const f = 10 ** decimals;
    return Math.round(n * f) / f;
  }
  function springToLinear(config) {
    const key = springKey(config);
    const cached = linearCache.get(key);
    if (cached) {
      return cached;
    }
    const { points, duration } = sampleUnitStep(config);
    const stops = simplify(points, LINEAR_TOLERANCE);
    const parts = stops.map(([x, y], i) => {
      if (i === 0) {
        return "0";
      }
      if (i === stops.length - 1) {
        return "1";
      }
      return `${round(y, 4)} ${round(x * 100, 2)}%`;
    });
    const result = {
      easing: `linear(${parts.join(", ")})`,
      duration,
      stops: stops.length
    };
    linearCache.set(key, result);
    return result;
  }
  function bezierY(x, x1, y1, x2, y2) {
    let lo = 0;
    let hi = 1;
    let t = x;
    for (let i = 0; i < 24; i++) {
      const u2 = 1 - t;
      const xt = 3 * u2 * u2 * t * x1 + 3 * u2 * t * t * x2 + t * t * t;
      if (xt < x) {
        lo = t;
      } else {
        hi = t;
      }
      t = (lo + hi) / 2;
    }
    const u = 1 - t;
    return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
  }
  const BEZIER_FIT_PROBES = 32;
  function springToCubicBezier(config) {
    const key = springKey(config);
    const cached = bezierCache.get(key);
    if (cached) {
      return cached;
    }
    const { points, duration } = sampleUnitStep(config);
    const probes = [];
    for (let i = 1; i < BEZIER_FIT_PROBES; i++) {
      const x = i / BEZIER_FIT_PROBES;
      const p = points[Math.round(x * (points.length - 1))];
      probes.push([x, p[1]]);
    }
    const error = (x1, y1, x2, y2) => {
      let worst = 0;
      for (const [x, y] of probes) {
        worst = Math.max(worst, Math.abs(bezierY(x, x1, y1, x2, y2) - y));
        if (worst > best) {
          break;
        }
      }
      return worst;
    };
    let best = Infinity;
    let bx1 = 0;
    let by1 = 0;
    let bx2 = 1;
    let by2 = 1;
    const search = (x1s, y1s, x2s, y2s) => {
      for (const x1 of x1s) {
        for (const y1 of y1s) {
          for (const x2 of x2s) {
            for (const y2 of y2s) {
              const e = error(x1, y1, x2, y2);
              if (e < best) {
                best = e;
                bx1 = x1;
                by1 = y1;
                bx2 = x2;
                by2 = y2;
              }
            }
          }
        }
      }
    };
    const range = (from, to, step, lo = -Infinity, hi = Infinity) => {
      const out = [];
      for (let v = from; v <= to + 1e-9; v += step) {
        out.push(round(Math.min(Math.max(v, lo), hi), 3));
      }
      return out;
    };
    search(
      range(0, 1, 0.1),
      range(0, 1.6, 0.1),
      range(0, 1, 0.1),
      range(0, 1.6, 0.1)
    );
    search(
      range(bx1 - 0.1, bx1 + 0.1, 0.02, 0, 1),
      range(by1 - 0.1, by1 + 0.1, 0.02),
      range(bx2 - 0.1, bx2 + 0.1, 0.02, 0, 1),
      range(by2 - 0.1, by2 + 0.1, 0.02)
    );
    const result = {
      easing: `cubic-bezier(${bx1}, ${by1}, ${bx2}, ${by2})`,
      duration
    };
    bezierCache.set(key, result);
    return result;
  }
  function getSpringEasing(config, supportsLinear) {
    if (supportsLinear) {
      const { easing, duration } = springToLinear(config);
      return { easing, duration };
    }
    return springToCubicBezier(config);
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
  function springTimeAt(config, progress, maxMs = 1e4) {
    if (progress <= 0) {
      return 0;
    }
    let state = { position: 0, velocity: 0 };
    for (let t = 1; t <= maxMs; t++) {
      state = stepSpring(state, 1, 1, config);
      if (state.position >= progress) {
        return t;
      }
    }
    return maxMs;
  }
  const SCALE_REST = { restDelta: 5e-4, restVelocity: 1e-5 };
  const CLOSE_THROW_MIN_TRAVEL = 0.35;
  const CLOSE_THROW_END_SCALE = 0.6;
  function getCloseFlightTracks(input) {
    const { from, velocity, viewportHeight } = input;
    let target = input.target;
    let fade = false;
    if (!target) {
      fade = true;
      const minTravel = CLOSE_THROW_MIN_TRAVEL * viewportHeight;
      const throwY = project(velocity.y);
      const directionY = Math.sign(throwY || from.y || 1);
      const travelY = Math.max(Math.abs(throwY), minTravel) * directionY;
      target = {
        x: from.x + project(velocity.x),
        y: from.y + travelY,
        scaleX: CLOSE_THROW_END_SCALE,
        scaleY: CLOSE_THROW_END_SCALE
      };
    }
    const scaleVelocity = 0;
    return {
      tracks: [
        __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.flightOut), {
          from: from.x,
          velocity: velocity.x,
          target: target.x
        }),
        __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.flightOutY), {
          from: from.y,
          velocity: velocity.y,
          target: target.y
        }),
        __spreadProps$1(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.flightScaleOut), SCALE_REST), {
          from: from.scale,
          velocity: scaleVelocity,
          target: target.scaleX
        }),
        __spreadProps$1(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.flightScaleOut), SCALE_REST), {
          from: from.scale,
          velocity: scaleVelocity,
          target: target.scaleY
        })
      ],
      fade
    };
  }
  function getFlightProgress(value, from, target) {
    if (from === target) {
      return 1;
    }
    const progress = (value - from) / (target - from);
    return Math.min(Math.max(progress, 0), 1);
  }
  function getOpenFlightTracks(from) {
    return [
      __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.flight), { from: from.x, velocity: 0, target: 0 }),
      __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.flightY), { from: from.y, velocity: 0, target: 0 }),
      __spreadProps$1(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.flightScale), SCALE_REST), {
        from: from.scaleX,
        velocity: 0,
        target: 1
      }),
      __spreadProps$1(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.flightScale), SCALE_REST), {
        from: from.scaleY,
        velocity: 0,
        target: 1
      })
    ];
  }
  function getBoxFlightTracks(boxes, springX, springY) {
    const tracks = [];
    boxes.forEach((box) => {
      tracks.push(
        __spreadProps$1(__spreadValues$2({}, springX), {
          from: box.from.x,
          velocity: box.velocity.x,
          target: box.target.x
        }),
        __spreadProps$1(__spreadValues$2({}, springY), {
          from: box.from.y,
          velocity: box.velocity.y,
          target: box.target.y
        })
      );
    });
    return tracks;
  }
  function getOpenBoxStates(shifts) {
    return shifts.map((shift) => ({
      from: { x: shift.x, y: shift.y },
      velocity: { x: 0, y: 0 },
      target: { x: 0, y: 0 }
    }));
  }
  let openFlightDuration;
  function getOpenFlightDuration() {
    if (openFlightDuration === void 0) {
      openFlightDuration = Math.max(
        getSpringSettleTime(MOTION_SPRINGS.flight),
        getSpringSettleTime(MOTION_SPRINGS.flightY),
        getSpringSettleTime(MOTION_SPRINGS.flightScale)
      );
    }
    return openFlightDuration;
  }
  function getFlightStateAt(tracks, tMs) {
    const states = tracks.map(
      (track) => springStateAt(track.from, track.velocity, track.target, track, tMs)
    );
    return {
      values: states.map((s) => s.position),
      velocities: states.map((s) => s.velocity)
    };
  }
  const FLIGHT_SHADOW = {
    /** The peak opacity of the open flight's shadow. */
    openPeak: 0.85,
    /** The peak of the close flight's shadow: it leaves a little lighter. */
    closePeak: 0.7
  };
  function getFlightShadowOpacity(progress, closing = false) {
    const p = Math.min(Math.max(progress, 0), 1);
    const peak = closing ? FLIGHT_SHADOW.closePeak : FLIGHT_SHADOW.openPeak;
    return Math.sin(Math.PI * p) * peak;
  }
  const REFIT_MIN_TRAVEL_PX = 1;
  const REFIT_MIN_SCALE_CHANGE = 5e-3;
  const REFIT_REST_VELOCITY = { x: 0, y: 0, scale: 0 };
  function isRect(rect) {
    return Number.isFinite(rect.left) && Number.isFinite(rect.top) && Number.isFinite(rect.width) && Number.isFinite(rect.height) && rect.width > 0 && rect.height > 0;
  }
  function getRefitPose(from, to) {
    if (!isRect(from) || !isRect(to)) {
      return null;
    }
    return {
      x: from.left + from.width / 2 - (to.left + to.width / 2),
      y: from.top + from.height / 2 - (to.top + to.height / 2),
      scale: from.width / to.width
    };
  }
  function isRefitNeeded(pose) {
    return Math.abs(pose.x) >= REFIT_MIN_TRAVEL_PX || Math.abs(pose.y) >= REFIT_MIN_TRAVEL_PX || Math.abs(pose.scale - 1) >= REFIT_MIN_SCALE_CHANGE;
  }
  function getRefitRect(rest, pose) {
    const width = rest.width * pose.scale;
    const height = rest.height * pose.scale;
    return {
      left: rest.left + rest.width / 2 + pose.x - width / 2,
      top: rest.top + rest.height / 2 + pose.y - height / 2,
      width,
      height
    };
  }
  function getRefitTracks(pose, velocity = REFIT_REST_VELOCITY) {
    return [
      __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.glide), {
        from: pose.x,
        velocity: velocity.x,
        target: 0
      }),
      __spreadProps$1(__spreadValues$2({}, MOTION_SPRINGS.glide), {
        from: pose.y,
        velocity: velocity.y,
        target: 0
      }),
      __spreadProps$1(__spreadValues$2(__spreadValues$2({}, MOTION_SPRINGS.glide), SCALE_REST), {
        from: pose.scale,
        velocity: velocity.scale,
        target: 1
      })
    ];
  }
  function retargetRefit(tracks, tMs, prevRest, nextRest) {
    const [sx, sy, ss] = tracks.map(
      (track) => springStateAt(track.from, track.velocity, track.target, track, tMs)
    );
    const visual = getRefitRect(prevRest, {
      x: sx.position,
      y: sy.position,
      scale: ss.position
    });
    const pose = getRefitPose(visual, nextRest);
    if (!pose) {
      return null;
    }
    return {
      pose,
      velocity: {
        x: sx.velocity,
        y: sy.velocity,
        scale: ss.velocity * prevRest.width / nextRest.width
      }
    };
  }
  let flightChromeEnterMs;
  function getFlightChromeEnterMs(enterAt = 0.65) {
    if (enterAt === 0.65) {
      if (flightChromeEnterMs === void 0) {
        flightChromeEnterMs = springTimeAt(
          MOTION_SPRINGS.flightScale,
          enterAt
        );
      }
      return flightChromeEnterMs;
    }
    return springTimeAt(MOTION_SPRINGS.flightScale, enterAt);
  }
  let closeFlightDuration;
  function getCloseFlightDuration() {
    if (closeFlightDuration === void 0) {
      closeFlightDuration = Math.max(
        getSpringSettleTime(MOTION_SPRINGS.flightOut),
        getSpringSettleTime(MOTION_SPRINGS.flightOutY),
        getSpringSettleTime(MOTION_SPRINGS.flightScaleOut)
      );
    }
    return closeFlightDuration;
  }
  const CHROME_CHOREOGRAPHY = {
    /** The chrome enters once the open flight has come this far. */
    enterAt: 0.65,
    /** The strip rises a little and fades in, its first thumbs one after another, each rising too. */
    strip: { staggerMs: 12 },
    /** On close everything leaves together, this much faster, before the flight. */
    exitScale: 0.6,
    /** Reduced motion: the controls only fade, this long. */
    reducedFadeMs: 120
  };
  const OPEN_FLIGHT_EASING = "cubic-bezier(0, 0, 0.25, 1)";
  function getChromeTiming(openMs, motion = "full", timeAt = (progress) => progress) {
    const c = CHROME_CHOREOGRAPHY;
    const enterDelayMs = Math.max(0, Math.round(openMs * timeAt(c.enterAt)));
    if (motion === "reduced") {
      return {
        enterDelayMs,
        durationMs: c.reducedFadeMs,
        exitMs: c.reducedFadeMs,
        staggerMs: 0,
        travels: false
      };
    }
    const durationMs = getSpringSettleTime(MOTION_SPRINGS.snap);
    return {
      enterDelayMs,
      durationMs,
      exitMs: Math.round(durationMs * c.exitScale),
      staggerMs: c.strip.staggerMs,
      travels: true
    };
  }
  const KEYWORDS = {
    linear: [0, 0, 1, 1],
    ease: [0.25, 0.1, 0.25, 1],
    "ease-in": [0.42, 0, 1, 1],
    "ease-out": [0, 0, 0.58, 1],
    "ease-in-out": [0.42, 0, 0.58, 1]
  };
  function parseCssEasing(easing) {
    const key = easing.trim().toLowerCase();
    if (KEYWORDS[key]) {
      return KEYWORDS[key];
    }
    const match = /^cubic-bezier\(\s*([^)]+)\)$/.exec(key);
    if (!match) {
      return null;
    }
    const parts = match[1].split(",").map((p) => parseFloat(p));
    if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) {
      return null;
    }
    return [parts[0], parts[1], parts[2], parts[3]];
  }
  const bezierAt = (t, a, b) => {
    const u = 1 - t;
    return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t;
  };
  function bezierTimeAt(progress, bezier) {
    const [x1, y1, x2, y2] = bezier;
    const target = Math.max(0, Math.min(progress, 1));
    if (target <= 0) {
      return 0;
    }
    if (target >= 1 || bezierAt(1, y1, y2) < target) {
      return 1;
    }
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (bezierAt(mid, y1, y2) < target) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return bezierAt((lo + hi) / 2, x1, x2);
  }
  function cssEasingTimeAt(easing) {
    const bezier = parseCssEasing(easing);
    if (!bezier) {
      return (progress) => Math.max(0, Math.min(progress, 1));
    }
    return (progress) => bezierTimeAt(progress, bezier);
  }
  const SPINNER_DELAY_MS = 300;
  const CACHED_LOAD_MS = 16;
  function getArrival(appendedAt, loadedAt, motion = "full") {
    if (loadedAt - appendedAt <= CACHED_LOAD_MS) {
      return { fade: false, durationMs: 0 };
    }
    return {
      fade: true,
      durationMs: motion === "reduced" ? CHROME_CHOREOGRAPHY.reducedFadeMs : getSpringSettleTime(MOTION_SPRINGS.snap)
    };
  }
  function getPlaceholderBox(size, containerWidth, containerHeight) {
    if (!size || !(size.width > 0) || !(size.height > 0) || !(containerWidth > 0) || !(containerHeight > 0)) {
      return null;
    }
    const box = fitImageSize(size, containerWidth, containerHeight);
    return box.width > 0 && box.height > 0 ? box : null;
  }
  const COUNTER_ROW_EM = 1.25;
  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }
  function format(value) {
    return Math.round(value * 1e4) / 1e4 || 0;
  }
  function getCounterRoll(travel, motion = "full") {
    const { from, to } = travel;
    if (motion === "reduced" || travel.travel === 0 || to === from) {
      return {
        numbers: [motion === "reduced" ? travel.index : from],
        offset: 0
      };
    }
    const t = clamp(Math.abs(travel.travel), 0, 1);
    if (travel.travel > 0) {
      return { numbers: [from, to], offset: format(t) };
    }
    return { numbers: [to, from], offset: format(1 - t) };
  }
  function getCounterRollTransform(offset) {
    return `translate3d(0, ${format(-offset * COUNTER_ROW_EM)}em, 0)`;
  }
  var __defProp$1 = Object.defineProperty;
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
  const REST_DELTA = 1e-3;
  const REST_VELOCITY = 5e-5;
  function indexAtPosition(position) {
    return Math.round(position);
  }
  function createPosition(options) {
    var _a;
    const motion = (_a = options.motion) != null ? _a : "full";
    let state = {
      position: options.index,
      velocity: 0,
      target: options.index,
      index: options.index,
      phase: "rest"
    };
    let spring = getNavSpring(options.speed);
    const set = (next) => {
      state = __spreadValues$1(__spreadValues$1({}, state), next);
      return state;
    };
    return {
      get state() {
        return state;
      },
      navigate(target, config) {
        spring = config != null ? config : getNavSpring(options.speed);
        if (state.phase === "held") {
          return set({ target });
        }
        return set({ target, phase: "flight" });
      },
      grab() {
        return set({ phase: "held", velocity: 0 });
      },
      move(position) {
        if (state.phase !== "held") {
          return state;
        }
        const index = indexAtPosition(position);
        return set({ position, index });
      },
      release(target, velocity) {
        spring = getReleaseSpring(motion, options.speed);
        return set({ target, velocity, phase: "flight" });
      },
      jump(target) {
        return set({
          position: target,
          velocity: 0,
          target,
          index: target,
          phase: "rest"
        });
      },
      sample(stepMs = 8) {
        if (state.phase !== "flight") {
          return {
            duration: 0,
            times: [0],
            positions: [state.position]
          };
        }
        return sampleRelease(
          state.position,
          state.velocity,
          state.target,
          spring,
          {
            stepMs,
            restDelta: REST_DELTA,
            restVelocity: REST_VELOCITY
          }
        );
      },
      step(dtMs) {
        if (state.phase !== "flight") {
          return { state, committed: null, settled: false };
        }
        const before = state.index;
        const next = stepSpring(
          { position: state.position, velocity: state.velocity },
          state.target,
          dtMs,
          spring
        );
        const settled = isSpringSettled(
          next,
          state.target,
          REST_DELTA,
          REST_VELOCITY
        );
        const position = settled ? state.target : next.position;
        const index = indexAtPosition(position);
        set({
          position,
          velocity: settled ? 0 : next.velocity,
          index,
          phase: settled ? "rest" : "flight"
        });
        return {
          state,
          committed: index !== before ? index : null,
          settled
        };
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
  let linearEasingSupport;
  function supportsLinearEasing() {
    if (linearEasingSupport === void 0) {
      linearEasingSupport = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("transition-timing-function", "linear(0, 1)");
    }
    return linearEasingSupport;
  }
  function getSpringTransition(spring) {
    const config = typeof spring === "string" ? MOTION_SPRINGS[spring] : spring;
    return getSpringEasing(config, supportsLinearEasing());
  }
  const lGEvents = {
    afterAppendSlide: "lgAfterAppendSlide",
    init: "lgInit",
    hasVideo: "lgHasVideo",
    containerResize: "lgContainerResize",
    updateSlides: "lgUpdateSlides",
    afterAppendSubHtml: "lgAfterAppendSubHtml",
    beforeOpen: "lgBeforeOpen",
    afterOpen: "lgAfterOpen",
    slideItemLoad: "lgSlideItemLoad",
    beforeSlide: "lgBeforeSlide",
    afterSlide: "lgAfterSlide",
    posterClick: "lgPosterClick",
    dragStart: "lgDragStart",
    dragMove: "lgDragMove",
    dragEnd: "lgDragEnd",
    beforeNextSlide: "lgBeforeNextSlide",
    beforePrevSlide: "lgBeforePrevSlide",
    beforeClose: "lgBeforeClose",
    afterClose: "lgAfterClose"
  };
  const lightGalleryCoreSettings = {
    mode: "lg-slide",
    easing: "ease",
    speed: 400,
    licenseKey: "0000-0000-000-0000",
    height: "100%",
    width: "100%",
    addClass: "",
    startClass: "lg-start-zoom",
    backdropDuration: 300,
    container: "",
    startAnimationDuration: 400,
    zoomFromOrigin: true,
    hideBarsDelay: 0,
    showBarsAfter: 1e4,
    slideDelay: 0,
    allowMediaOverlap: false,
    videoMaxSize: "1280-720",
    loadYouTubePoster: true,
    defaultCaptionHeight: 0,
    ariaLabelledby: "",
    ariaDescribedby: "",
    ariaAnnouncements: true,
    resetScrollPosition: true,
    hideScrollbar: false,
    closable: true,
    swipeToClose: true,
    closeOnTap: true,
    showCloseIcon: true,
    showMaximizeIcon: false,
    loop: true,
    escKey: true,
    keyPress: true,
    trapFocus: true,
    controls: true,
    slideEndAnimation: true,
    hideControlOnEnd: false,
    mousewheel: false,
    direction: "ltr",
    motion: "auto",
    getCaptionFromTitleOrAlt: true,
    appendSubHtmlTo: ".lg-sub-html",
    subHtmlSelectorRelative: false,
    preload: 2,
    numberOfSlideItemsInDom: 10,
    selector: "",
    selectWithin: "",
    nextHtml: "",
    prevHtml: "",
    index: 0,
    iframeWidth: "100%",
    iframeHeight: "100%",
    iframeMaxWidth: "100%",
    iframeMaxHeight: "100%",
    download: true,
    counter: true,
    appendCounterTo: ".lg-toolbar",
    swipeThreshold: 50,
    flickVelocity: 0.5,
    pinchToClose: true,
    enableSwipe: true,
    enableDrag: true,
    dynamic: false,
    dynamicEl: [],
    extraProps: [],
    exThumbImage: "",
    toolbarOverflow: true,
    showGestureButtons: true,
    isMobile: void 0,
    mobileSettings: {
      controls: false,
      showCloseIcon: false,
      download: false,
      showGestureButtons: false,
      // The thumbnail plugin's size on a phone: more thumbnails in the
      // strip, less of the stage taken.
      thumbWidth: 60,
      thumbHeight: "48px"
    },
    plugins: [],
    strings: {
      closeGallery: "Close gallery",
      toggleMaximize: "Toggle maximize",
      previousSlide: "Previous slide",
      nextSlide: "Next slide",
      download: "Download",
      playVideo: "Play video",
      mediaLoadingFailed: "Oops... Failed to load content...",
      galleryLabel: "Gallery",
      slideAnnouncement: "Image {index} of {total}",
      moreOptions: "More options",
      share: "Share",
      toggleThumbnails: "Toggle thumbnails",
      toggleAutoplay: "Toggle Autoplay",
      toggleFullscreen: "Toggle Fullscreen",
      zoomIn: "Zoom in",
      zoomOut: "Zoom out",
      viewActualSize: "View actual size",
      rotateLeft: "Rotate left",
      rotateRight: "Rotate right",
      flipHorizontal: "Flip horizontal",
      flipVertical: "Flip vertical",
      toggleComments: "Toggle Comments"
    },
    icons: {}
  };
  const schedule = typeof requestAnimationFrame === "function" ? (callback) => requestAnimationFrame(callback) : (callback) => window.setTimeout(callback, 16);
  const cancel = typeof cancelAnimationFrame === "function" ? (handle) => cancelAnimationFrame(handle) : (handle) => window.clearTimeout(handle);
  function toolbarButtons(toolbar, more) {
    return Array.from(toolbar.querySelectorAll(".lg-icon")).filter(
      (button) => {
        var _a;
        return button !== more && !button.closest(".lg-toolbar-menu, .lg-dropdown") && !((_a = button.parentElement) == null ? void 0 : _a.closest(".lg-icon"));
      }
    );
  }
  function visibleIconMarkup(button) {
    var _a, _b, _c;
    const icons = Array.from(button.querySelectorAll(".lg-ci"));
    if (!icons.length) {
      return (_b = (_a = button.querySelector("svg")) == null ? void 0 : _a.outerHTML) != null ? _b : "";
    }
    const shown = (_c = icons.find(
      (icon) => window.getComputedStyle(icon).display !== "none"
    )) != null ? _c : icons[0];
    return shown.outerHTML;
  }
  class ToolbarOverflow {
    constructor(toolbar, options) {
      this.toolbar = toolbar;
      this.options = options;
      this.menu = null;
      this.frame = 0;
      this.movedSignature = "";
      this.widths = /* @__PURE__ */ new WeakMap();
      this.requestUpdate = () => {
        if (this.frame) {
          return;
        }
        this.frame = schedule(() => {
          this.frame = 0;
          this.update();
        });
      };
      this.onMoreClick = () => {
        if (this.menu) {
          this.close(true);
        } else {
          this.open();
        }
      };
      this.onMenuKeydown = (event) => {
        var _a, _b, _c, _d;
        const items = this.items();
        const index = items.indexOf(document.activeElement);
        switch (event.key) {
          case "Escape":
            this.close(true);
            break;
          case "ArrowDown":
            (_a = items[(index + 1) % items.length]) == null ? void 0 : _a.focus();
            break;
          case "ArrowUp":
            (_b = items[(index - 1 + items.length) % items.length]) == null ? void 0 : _b.focus();
            break;
          case "Home":
            (_c = items[0]) == null ? void 0 : _c.focus();
            break;
          case "End":
            (_d = items[items.length - 1]) == null ? void 0 : _d.focus();
            break;
          case "ArrowLeft":
          case "ArrowRight":
            break;
          case "Tab":
            this.close(false);
            return;
          default:
            return;
        }
        event.preventDefault();
        event.stopPropagation();
      };
      this.onDocumentPointerDown = (event) => {
        var _a;
        const target = event.target;
        if (target && (((_a = this.menu) == null ? void 0 : _a.contains(target)) || this.more.contains(target))) {
          return;
        }
        consumeBackdropPress(event);
        this.close(false);
      };
      const more = document.createElement("button");
      more.type = "button";
      more.id = options.id;
      more.className = "lg-more lg-icon";
      more.hidden = true;
      more.setAttribute("aria-label", options.label);
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", this.onMoreClick);
      const close = toolbar.querySelector(".lg-close");
      if (close) {
        close.insertAdjacentElement("afterend", more);
      } else {
        toolbar.insertBefore(more, toolbar.firstChild);
      }
      this.more = more;
      if (typeof ResizeObserver === "function") {
        this.resizeObserver = new ResizeObserver(this.requestUpdate);
        this.resizeObserver.observe(toolbar);
      }
      if (typeof MutationObserver === "function") {
        this.mutationObserver = new MutationObserver((records) => {
          if (records.some(
            (record2) => {
              var _a, _b;
              return !((_b = (_a = record2.target).closest) == null ? void 0 : _b.call(
                _a,
                ".lg-toolbar-menu"
              ));
            }
          )) {
            this.requestUpdate();
          }
        });
        this.mutationObserver.observe(toolbar, {
          childList: true,
          subtree: true
        });
      }
    }
    /** Re-measure the row and move buttons in or out of the menu. */
    update() {
      var _a, _b;
      const buttons = toolbarButtons(this.toolbar, this.more);
      buttons.forEach((button) => {
        if (!button.hasAttribute("data-lg-overflow")) {
          const width = button.offsetWidth;
          if (width) {
            this.widths.set(button, width);
          }
        }
      });
      const fallback = (_a = buttons.map((button) => this.widths.get(button)).find((width) => !!width)) != null ? _a : 0;
      const counter = this.toolbar.querySelector(".lg-counter");
      const moved = getToolbarOverflow({
        available: this.toolbar.clientWidth,
        reserved: counter ? counter.offsetWidth : 0,
        moreWidth: (_b = this.widths.get(this.more)) != null ? _b : fallback,
        items: buttons.map((button) => {
          var _a2;
          return {
            width: (_a2 = this.widths.get(button)) != null ? _a2 : fallback,
            priority: getToolbarItemPriority(Array.from(button.classList))
          };
        })
      });
      const overflow = new Set(moved);
      buttons.forEach((button, index) => {
        if (overflow.has(index)) {
          button.setAttribute("data-lg-overflow", "");
        } else {
          button.removeAttribute("data-lg-overflow");
        }
      });
      this.more.hidden = overflow.size === 0;
      if (!this.more.hidden && this.more.offsetWidth) {
        this.widths.set(this.more, this.more.offsetWidth);
      }
      const signature = `${buttons.length}:${moved.join(",")}`;
      const changed = signature !== this.movedSignature;
      this.movedSignature = signature;
      if (!overflow.size) {
        this.close(false);
      } else if (this.menu && changed) {
        this.renderMenu();
      }
    }
    /** Close the menu; optionally hand focus back to the More button. */
    close(returnFocus) {
      if (!this.menu) {
        return;
      }
      this.menu.removeEventListener("keydown", this.onMenuKeydown);
      this.menu.remove();
      this.menu = null;
      document.removeEventListener(
        "pointerdown",
        this.onDocumentPointerDown,
        true
      );
      this.more.setAttribute("aria-expanded", "false");
      this.more.removeAttribute("aria-controls");
      if (returnFocus) {
        this.more.focus();
      }
    }
    destroy() {
      var _a, _b;
      this.close(false);
      cancel(this.frame);
      (_a = this.resizeObserver) == null ? void 0 : _a.disconnect();
      (_b = this.mutationObserver) == null ? void 0 : _b.disconnect();
      toolbarButtons(this.toolbar, this.more).forEach(
        (button) => button.removeAttribute("data-lg-overflow")
      );
      this.more.remove();
    }
    open() {
      var _a;
      const menu = document.createElement("div");
      menu.id = `${this.options.id}-menu`;
      menu.className = "lg-toolbar-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", this.options.label);
      menu.addEventListener("keydown", this.onMenuKeydown);
      this.menu = menu;
      this.renderMenu();
      this.toolbar.appendChild(menu);
      this.more.setAttribute("aria-expanded", "true");
      this.more.setAttribute("aria-controls", menu.id);
      document.addEventListener(
        "pointerdown",
        this.onDocumentPointerDown,
        true
      );
      (_a = this.items()[0]) == null ? void 0 : _a.focus();
    }
    renderMenu() {
      const menu = this.menu;
      if (!menu) {
        return;
      }
      menu.textContent = "";
      toolbarButtons(this.toolbar, this.more).filter((button) => button.hasAttribute("data-lg-overflow")).forEach((button) => {
        var _a;
        const item = document.createElement("button");
        item.type = "button";
        item.className = "lg-toolbar-menu-item";
        item.setAttribute("role", "menuitem");
        const icon = document.createElement("span");
        icon.className = "lg-toolbar-menu-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.innerHTML = visibleIconMarkup(button);
        const label = document.createElement("span");
        label.textContent = (_a = button.getAttribute("aria-label")) != null ? _a : "";
        item.append(icon, label);
        item.addEventListener("click", () => {
          this.close(true);
          button.click();
        });
        menu.appendChild(item);
      });
    }
    items() {
      return this.menu ? Array.from(
        this.menu.querySelectorAll('[role="menuitem"]')
      ) : [];
    }
  }
  const ICON_TARGETS = [
    { selector: ".lg-close", names: ["close"] },
    { selector: ".lg-prev", names: ["prev"] },
    { selector: ".lg-next", names: ["next"] },
    { selector: ".lg-download", names: ["download"] },
    { selector: ".lg-more", names: ["more"] },
    // Shown while `.lg-inline` (prompting maximize) / after maximizing.
    { selector: ".lg-maximize", names: ["maximize", "minimize"] },
    // The actual-size button's CLASS toggles between the two zoom
    // classes as the zoom state changes (2.x swapped the glyph that
    // way), it carries BOTH zoom icons and the class picks one in
    // CSS. Listed before the class-based zoom targets so the id match
    // claims it first (the pass skips already-processed elements).
    { selector: '[id^="lg-actual-size-"]', names: ["zoomIn", "zoomOut"] },
    { selector: ".lg-zoom-in", names: ["zoomIn"] },
    { selector: ".lg-zoom-out", names: ["zoomOut"] },
    // No '.lg-actual-size' target: vanilla's actual-size BUTTON never
    // carries that class (it rides the zoom classes above; the outer
    // gets `lg-actual-size` as a zoom-state class after build). The
    // `actualSize` name serves the framework ports' static button.
    { selector: ".lg-rotate-left", names: ["rotateLeft"] },
    { selector: ".lg-rotate-right", names: ["rotateRight"] },
    { selector: ".lg-flip-hor", names: ["flipHorizontal"] },
    { selector: ".lg-flip-ver", names: ["flipVertical"] },
    { selector: ".lg-share", names: ["share"] },
    { selector: ".lg-share-facebook .lg-icon", names: ["shareFacebook"] },
    { selector: ".lg-share-twitter .lg-icon", names: ["shareX"] },
    { selector: ".lg-share-pinterest .lg-icon", names: ["sharePinterest"] },
    // Shown while idle (prompting play) / while `.lg-show-autoplay`.
    {
      selector: ".lg-autoplay-button",
      names: ["autoplayPlay", "autoplayPause"]
    },
    // Shown while windowed / while `.lg-fullscreen-on`.
    { selector: ".lg-fullscreen", names: ["fullscreen", "fullscreenExit"] },
    { selector: ".lg-comment-toggle", names: ["comment"] },
    { selector: ".lg-comment-close", names: ["commentClose"] },
    { selector: ".lg-toggle-thumb", names: ["toggleThumbnails"] }
  ];
  const toKebab = (name) => name.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`);
  function getCustomIconMarkup(icons, names) {
    if (!names.every((name) => icons[name])) {
      return "";
    }
    return names.map(
      (name) => `<span class="lg-ci lg-ci-${toKebab(
        name
      )}" aria-hidden="true">${icons[name]}</span>`
    ).join("");
  }
  function applyCustomIcons(container, defaults, overrides) {
    ICON_TARGETS.forEach(({ selector, names }) => {
      const source = overrides && names.every((name) => overrides[name]) ? overrides : defaults;
      const markup = getCustomIconMarkup(source, names);
      if (!markup) {
        return;
      }
      container.querySelectorAll(selector).forEach((element) => {
        if (element.classList.contains("lg-icon-custom")) {
          return;
        }
        element.classList.add("lg-icon-custom");
        element.insertAdjacentHTML("afterbegin", markup);
      });
    });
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
  function runPositionFlight(position, onStep, onDone, handOff) {
    if (canHandOff(handOff)) {
      const { duration, times, positions } = position.sample(SAMPLE_STEP_MS);
      if (positions.length > 1) {
        const recorded = record(handOff, positions, times, handOff.render);
        const animations = animate(recorded, duration);
        let raf2 = 0;
        let done = false;
        let lastTime = 0;
        const sync = () => {
          const time = currentTimeOf(animations);
          const dt = time - lastTime;
          lastTime = time;
          if (dt <= 0) {
            return null;
          }
          const step = position.step(dt);
          onStep(step);
          return step;
        };
        const finish = () => {
          if (done) {
            return;
          }
          done = true;
          cancelAnimationFrame(raf2);
          const remaining = duration - lastTime;
          if (remaining > 0 && position.state.phase === "flight") {
            const step = position.step(remaining);
            onStep(step);
          }
          if (position.state.phase === "flight") {
            onStep(position.step(SAMPLE_STEP_MS));
          }
          handOff.render(positions[positions.length - 1]);
          animations.forEach((a) => a.cancel());
          settleStyles(recorded);
          onDone == null ? void 0 : onDone();
        };
        const loop = () => {
          if (done) {
            return;
          }
          const step = sync();
          if (step && (step.settled || step.state.phase !== "flight")) {
            finish();
            return;
          }
          raf2 = requestAnimationFrame(loop);
        };
        animations[0].onfinish = finish;
        raf2 = requestAnimationFrame(loop);
        return () => {
          if (done) {
            return;
          }
          done = true;
          cancelAnimationFrame(raf2);
          sync();
          animations.forEach((a) => a.cancel());
          handOff.render(position.state.position);
          settleStyles(recorded);
        };
      }
    }
    let raf = 0;
    let last = Date.now();
    const frame = () => {
      const now = Date.now();
      const dt = Math.min(Math.max(now - last, 0), MAX_FRAME_MS) * getMotionTimeScale();
      last = now;
      const step = position.step(dt);
      handOff == null ? void 0 : handOff.render(step.state.position);
      onStep(step);
      if (step.settled || step.state.phase !== "flight") {
        onDone == null ? void 0 : onDone();
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }
  const _lgQuery = class _lgQuery2 {
    constructor(selector) {
      this.cssVenderPrefixes = [
        "TransitionDuration",
        "TransitionTimingFunction",
        "Transform",
        "Transition"
      ];
      this.selector = this._getSelector(selector);
      this.firstElement = this._getFirstEl();
      return this;
    }
    static generateUUID() {
      return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
        /[xy]/g,
        function(c) {
          const r = Math.random() * 16 | 0, v = c == "x" ? r : r & 3 | 8;
          return v.toString(16);
        }
      );
    }
    _getSelector(selector, context = document) {
      if (typeof selector !== "string") {
        return selector;
      }
      context = context || document;
      const fl = selector.substring(0, 1);
      if (fl === "#") {
        return context.querySelector(selector);
      } else {
        return context.querySelectorAll(selector);
      }
    }
    _each(func) {
      if (!this.selector) {
        return this;
      }
      if (this.selector.length !== void 0) {
        [].forEach.call(this.selector, func);
      } else {
        func(this.selector, 0);
      }
      return this;
    }
    _setCssVendorPrefix(el, cssProperty, value) {
      if (cssProperty.startsWith("--")) {
        el.style.setProperty(cssProperty, String(value));
        return;
      }
      const property = cssProperty.replace(/-([a-z])/gi, function(s, group1) {
        return group1.toUpperCase();
      });
      if (this.cssVenderPrefixes.indexOf(property) !== -1) {
        el.style[property.charAt(0).toLowerCase() + property.slice(1)] = value;
        el.style["webkit" + property] = value;
        el.style["moz" + property] = value;
        el.style["ms" + property] = value;
        el.style["o" + property] = value;
      } else {
        el.style[property] = value;
      }
    }
    _getFirstEl() {
      if (this.selector && this.selector.length !== void 0) {
        return this.selector[0];
      } else {
        return this.selector;
      }
    }
    isEventMatched(event, eventName) {
      const eventNamespace = eventName.split(".");
      return event.split(".").filter((e) => e).every((e) => {
        return eventNamespace.indexOf(e) !== -1;
      });
    }
    attr(attr, value) {
      if (value === void 0) {
        if (!this.firstElement) {
          return "";
        }
        return this.firstElement.getAttribute(attr);
      }
      this._each((el) => {
        el.setAttribute(attr, value);
      });
      return this;
    }
    find(selector) {
      return $LG(this._getSelector(selector, this.selector));
    }
    first() {
      if (this.selector && this.selector.length !== void 0) {
        return $LG(this.selector[0]);
      } else {
        return $LG(this.selector);
      }
    }
    eq(index) {
      return $LG(this.selector[index]);
    }
    parent() {
      return $LG(this.selector.parentElement);
    }
    get() {
      return this._getFirstEl();
    }
    removeAttr(attributes) {
      const attrs = attributes.split(" ");
      this._each((el) => {
        attrs.forEach((attr) => el.removeAttribute(attr));
      });
      return this;
    }
    wrap(className) {
      if (!this.firstElement) {
        return this;
      }
      const wrapper = document.createElement("div");
      wrapper.className = className;
      this.firstElement.parentNode.insertBefore(wrapper, this.firstElement);
      this.firstElement.parentNode.removeChild(this.firstElement);
      wrapper.appendChild(this.firstElement);
      return this;
    }
    addClass(classNames = "") {
      this._each((el) => {
        classNames.split(" ").forEach((className) => {
          if (className) {
            el.classList.add(className);
          }
        });
      });
      return this;
    }
    removeClass(classNames) {
      this._each((el) => {
        classNames.split(" ").forEach((className) => {
          if (className) {
            el.classList.remove(className);
          }
        });
      });
      return this;
    }
    hasClass(className) {
      if (!this.firstElement) {
        return false;
      }
      return this.firstElement.classList.contains(className);
    }
    hasAttribute(attribute) {
      if (!this.firstElement) {
        return false;
      }
      return this.firstElement.hasAttribute(attribute);
    }
    toggleClass(className) {
      if (!this.firstElement) {
        return this;
      }
      if (this.hasClass(className)) {
        this.removeClass(className);
      } else {
        this.addClass(className);
      }
      return this;
    }
    css(property, value) {
      this._each((el) => {
        this._setCssVendorPrefix(el, property, value);
      });
      return this;
    }
    // Need to pass separate namespaces for separate elements
    on(events, listener) {
      if (!this.selector) {
        return this;
      }
      events.split(" ").forEach((event) => {
        if (!Array.isArray(_lgQuery2.eventListeners[event])) {
          _lgQuery2.eventListeners[event] = [];
        }
        _lgQuery2.eventListeners[event].push(listener);
        this.selector.addEventListener(event.split(".")[0], listener);
      });
      return this;
    }
    // @todo - test this
    once(event, listener) {
      this.on(event, () => {
        this.off(event);
        listener(event);
      });
      return this;
    }
    off(event) {
      if (!this.selector) {
        return this;
      }
      Object.keys(_lgQuery2.eventListeners).forEach((eventName) => {
        if (this.isEventMatched(event, eventName)) {
          _lgQuery2.eventListeners[eventName].forEach((listener) => {
            this.selector.removeEventListener(
              eventName.split(".")[0],
              listener
            );
          });
          _lgQuery2.eventListeners[eventName] = [];
        }
      });
      return this;
    }
    trigger(event, detail) {
      if (!this.firstElement) {
        return this;
      }
      const customEvent = new CustomEvent(event.split(".")[0], {
        detail: detail || null
      });
      this.firstElement.dispatchEvent(customEvent);
      return this;
    }
    // Does not support IE
    load(url) {
      fetch(url).then((res) => res.text()).then((html) => {
        this.selector.innerHTML = html;
      });
      return this;
    }
    html(html) {
      if (html === void 0) {
        if (!this.firstElement) {
          return "";
        }
        return this.firstElement.innerHTML;
      }
      this._each((el) => {
        el.innerHTML = html;
      });
      return this;
    }
    append(html) {
      this._each((el) => {
        if (typeof html === "string") {
          el.insertAdjacentHTML("beforeend", html);
        } else {
          el.appendChild(html);
        }
      });
      return this;
    }
    prepend(html) {
      this._each((el) => {
        if (typeof html === "string") {
          el.insertAdjacentHTML("afterbegin", html);
        } else if (html instanceof HTMLElement) {
          el.insertBefore(html.cloneNode(true), el.firstChild);
        }
      });
      return this;
    }
    remove() {
      this._each((el) => {
        el.parentNode.removeChild(el);
      });
      return this;
    }
    empty() {
      this._each((el) => {
        el.innerHTML = "";
      });
      return this;
    }
    scrollTop(scrollTop) {
      if (scrollTop !== void 0) {
        window.scrollTo(window.scrollX, scrollTop);
        return this;
      } else {
        return window.scrollY;
      }
    }
    scrollLeft(scrollLeft) {
      if (scrollLeft !== void 0) {
        window.scrollTo(scrollLeft, window.scrollY);
        return this;
      } else {
        return window.scrollX;
      }
    }
    offset() {
      if (!this.firstElement) {
        return {
          left: 0,
          top: 0
        };
      }
      const rect = this.firstElement.getBoundingClientRect();
      const bodyMarginLeft = $LG("body").style().marginLeft;
      return {
        left: rect.left - parseFloat(bodyMarginLeft) + this.scrollLeft(),
        top: rect.top + this.scrollTop()
      };
    }
    style() {
      if (!this.firstElement) {
        return {};
      }
      return this.firstElement.currentStyle || window.getComputedStyle(this.firstElement);
    }
    // Width without padding and border even if box-sizing is used.
    width() {
      const style = this.style();
      return this.firstElement.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    }
    // Height without padding and border even if box-sizing is used.
    height() {
      const style = this.style();
      return this.firstElement.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    }
  };
  _lgQuery.eventListeners = {};
  let lgQuery = _lgQuery;
  function $LG(selector) {
    return new lgQuery(selector);
  }
  const defaultDynamicOptions = [
    "src",
    "sources",
    "subHtml",
    "subHtmlUrl",
    "html",
    "video",
    "poster",
    "slideName",
    "responsive",
    "srcset",
    "sizes",
    "iframe",
    "downloadUrl",
    "download",
    "width",
    "shareUrl",
    "facebookShareUrl",
    "tweetText",
    "iframeTitle",
    "twitterShareUrl",
    "pinterestShareUrl",
    "pinterestText",
    "fbHtml",
    "disqusIdentifier",
    "disqusUrl",
    "lgSize",
    "focalPoint"
  ];
  function convertToData(attr) {
    if (attr === "href") {
      return "src";
    }
    attr = attr.replace("data-", "");
    attr = attr.charAt(0).toLowerCase() + attr.slice(1);
    attr = attr.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
    return attr;
  }
  const utils = {
    /**
     * Fetches HTML content from a given URL and inserts it into a specified element.
     *
     * @param url - The URL to fetch the HTML content from.
     * @param element - The DOM element (jQuery object) to insert the HTML content into.
     * @param insertMethod - The method to insert the HTML ('append' or 'replace').
     */
    fetchCaptionFromUrl(url, element, insertMethod) {
      fetch(url).then((response) => response.text()).then((htmlContent) => {
        if (insertMethod === "append") {
          const contentDiv = `<div class="lg-sub-html">${htmlContent}</div>`;
          element.append(contentDiv);
        } else {
          element.html(htmlContent);
        }
      });
    },
    /**
     * Fit the media's original size into the container. The size comes from
     * the element's `data-lg-size` attribute, then the item's `lgSize`
     * field, then `defaultLgSize`. Used for the zoom-from-origin animation.
     * A dynamic gallery's item has no element: the item's size alone.
     */
    getSize(el, container, spacing = 0, defaultLgSize, itemLgSize) {
      const lgSize = el && $LG(el).attr("data-lg-size") || itemLgSize || defaultLgSize;
      const parsed = parseImageSize(lgSize, window.innerWidth);
      if (!parsed) {
        return;
      }
      return fitImageSize(
        parsed,
        container.width(),
        container.height() - spacing
      );
    },
    /**
     * @desc Get transform value based on the imageSize. Used for ZoomFromOrigin option
     * @param {jQuery Element}
     * @returns {String} Transform CSS string
     */
    measureOrigin(el, container, top, bottom, imageSize) {
      if (!imageSize || imageSize.width <= 0 || imageSize.height <= 0) {
        return;
      }
      const origin = $LG(el).find("img").first().get() || el;
      if (!origin) {
        return;
      }
      const containerRect = container.get().getBoundingClientRect();
      const rect = origin.getBoundingClientRect();
      const triggerRect = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
      if (!isUsableOriginRect(triggerRect)) {
        return;
      }
      return {
        triggerRect,
        containerRect: {
          left: containerRect.left,
          top: containerRect.top,
          width: containerRect.width,
          // Element height, not rect height, includes the mobile
          // safari bottom bar handling this always had.
          height: container.height()
        },
        top,
        bottom,
        imageSize
      };
    },
    getOriginPose(el, container, top, bottom, imageSize) {
      const input = this.measureOrigin(el, container, top, bottom, imageSize);
      return input ? getOriginPose(input) : void 0;
    },
    getTransform(el, container, top, bottom, imageSize) {
      const input = this.measureOrigin(el, container, top, bottom, imageSize);
      return input ? getOriginTransform(input) : void 0;
    },
    getIframeMarkup(iframeWidth, iframeHeight, iframeMaxWidth, iframeMaxHeight, src, iframeTitle) {
      const title = iframeTitle ? 'title="' + iframeTitle + '"' : "";
      return `<div class="lg-media-cont lg-has-iframe" style="width:${iframeWidth}; max-width:${iframeMaxWidth}; height: ${iframeHeight}; max-height:${iframeMaxHeight}">
                    <iframe class="lg-object" frameborder="0" ${title} src="${src}"  allowfullscreen="true"></iframe>
                </div>`;
    },
    getImgMarkup(index, src, altAttr, srcset, sizes, sources) {
      const srcsetAttr = srcset ? `srcset="${srcset}"` : "";
      const sizesAttr = sizes ? `sizes="${sizes}"` : "";
      const imgMarkup = `<img ${altAttr} ${srcsetAttr}  ${sizesAttr} class="lg-object lg-image" data-index="${index}" src="${src}" />`;
      let sourceTag = "";
      if (sources) {
        const sourceObj = typeof sources === "string" ? JSON.parse(sources) : sources;
        sourceTag = sourceObj.map((source) => {
          let attrs = "";
          Object.keys(source).forEach((key) => {
            attrs += ` ${key}="${source[key]}"`;
          });
          return `<source ${attrs}></source>`;
        });
      }
      return `${sourceTag}${imgMarkup}`;
    },
    // Get src from responsive src
    getResponsiveSrc(srcItms) {
      const rsWidth = [];
      const rsSrc = [];
      let src = "";
      for (let i = 0; i < srcItms.length; i++) {
        const _src = srcItms[i].split(" ");
        if (_src[0] === "") {
          _src.splice(0, 1);
        }
        rsSrc.push(_src[0]);
        rsWidth.push(_src[1]);
      }
      const wWidth = window.innerWidth;
      for (let j = 0; j < rsWidth.length; j++) {
        if (parseInt(rsWidth[j], 10) > wWidth) {
          src = rsSrc[j];
          break;
        }
      }
      return src;
    },
    isImageLoaded(img) {
      if (!img) return false;
      if (!img.complete) {
        return false;
      }
      if (img.naturalWidth === 0) {
        return false;
      }
      return true;
    },
    getVideoPosterMarkup(_poster, dummyImg, videoContStyle, playVideoString, _isVideo) {
      let videoClass = "";
      if (_isVideo && _isVideo.youtube) {
        videoClass = "lg-has-youtube";
      } else if (_isVideo && _isVideo.vimeo) {
        videoClass = "lg-has-vimeo";
      } else if (_isVideo && _isVideo.wistia) {
        videoClass = "lg-has-wistia";
      } else {
        videoClass = "lg-has-html5";
      }
      let _dummy = dummyImg;
      if (typeof dummyImg !== "string") {
        _dummy = dummyImg.outerHTML;
      }
      return `<div class="lg-video-cont ${videoClass}" style="${videoContStyle}">
                <div class="lg-video-play-button">
                <svg
                    viewBox="0 0 20 20"
                    preserveAspectRatio="xMidYMid"
                    focusable="false"
                    aria-labelledby="${playVideoString}"
                    role="img"
                    class="lg-video-play-icon"
                >
                    <title>${playVideoString}</title>
                    <polygon class="lg-video-play-icon-inner" points="1,0 20,10 1,20"></polygon>
                </svg>
                <svg class="lg-video-play-icon-bg" viewBox="0 0 50 50" focusable="false">
                    <circle cx="50%" cy="50%" r="20"></circle></svg>
                <svg class="lg-video-play-icon-circle" viewBox="0 0 50 50" focusable="false">
                    <circle cx="50%" cy="50%" r="20"></circle>
                </svg>
            </div>
            ${_dummy}
            <img class="lg-object lg-video-poster" src="${_poster}" />
        </div>`;
    },
    getFocusableElements(container) {
      const elements = container.querySelectorAll(
        'a[href]:not([disabled]), button:not([disabled]), textarea:not([disabled]), input[type="text"]:not([disabled]), input[type="radio"]:not([disabled]), input[type="checkbox"]:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"]):not([disabled])'
      );
      const visibleElements = [].filter.call(
        elements,
        (element) => {
          const style = window.getComputedStyle(element);
          return style.display !== "none" && style.visibility !== "hidden" && // Hidden or moved into the toolbar's More menu, whatever
          // the stylesheet says about their display.
          !element.closest("[hidden], [data-lg-overflow]");
        }
      );
      return visibleElements;
    },
    /**
     * @desc Create dynamic elements array from gallery items when dynamic option is false
     * It helps to avoid frequent DOM interaction
     * and avoid multiple checks for dynamic elments
     *
     * @returns {Array} dynamicEl
     */
    getDynamicOptions(items, extraProps, getCaptionFromTitleOrAlt, exThumbImage) {
      const dynamicElements = [];
      const availableDynamicOptions = [
        ...defaultDynamicOptions,
        ...extraProps
      ];
      [].forEach.call(items, (item) => {
        const dynamicEl = {};
        for (let i = 0; i < item.attributes.length; i++) {
          const attr = item.attributes[i];
          if (attr.specified) {
            const dynamicAttr = convertToData(attr.name);
            let label = "";
            if (availableDynamicOptions.indexOf(dynamicAttr) > -1) {
              label = dynamicAttr;
            }
            if (label) {
              dynamicEl[label] = attr.value;
            }
          }
        }
        if (typeof dynamicEl.sources === "string") {
          try {
            dynamicEl.sources = JSON.parse(dynamicEl.sources);
          } catch (e) {
            console.warn(
              "lightGallery :- data-sources must be a JSON array of picture source objects. See https://www.lightgalleryjs.com/docs/responsive-loading/"
            );
            delete dynamicEl.sources;
          }
        }
        const currentItem = $LG(item);
        const alt = currentItem.find("img").first().attr("alt");
        const title = currentItem.attr("title");
        const thumb = exThumbImage ? currentItem.attr(exThumbImage) : currentItem.find("img").first().attr("src");
        dynamicEl.thumb = thumb;
        if (getCaptionFromTitleOrAlt && !dynamicEl.subHtml) {
          dynamicEl.subHtml = title || alt || "";
        }
        dynamicEl.alt = alt || title || "";
        dynamicElements.push(dynamicEl);
      });
      return dynamicElements;
    },
    isMobile() {
      return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    },
    /**
     * @desc Check the given src is video
     * @param {String} src
     * @return {Object} video type
     * Ex:{ youtube  :  ["//www.youtube.com/watch?v=c0asJgSyxcY", "c0asJgSyxcY"] }
     *
     * @todo - this information can be moved to dynamicEl to avoid frequent calls
     */
    isVideo(src, isHTML5VIdeo, index) {
      if (!src) {
        if (isHTML5VIdeo) {
          return {
            html5: true
          };
        } else {
          console.error(
            "lightGallery :- data-src is not provided on slide item " + (index + 1) + ". Please make sure the selector property is properly configured. More info - https://www.lightgalleryjs.com/demos/html-markup/"
          );
          return;
        }
      }
      return getVideoInfo(src, false);
    }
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
  function writeSlideStyle(el, style) {
    if (!el) {
      return;
    }
    el.style.transform = style.transform;
    el.style.opacity = String(style.opacity);
    if (style.shade !== void 0) {
      el.style.setProperty("--lg-shade", String(style.shade));
    }
    if (style.inner !== void 0) {
      const wrap = el.querySelector(".lg-img-wrap");
      if (wrap) {
        wrap.style.transform = style.inner;
      }
    }
  }
  function innerWraps(mode, slides) {
    if (!hasInnerFrame(mode)) {
      return [];
    }
    return slides.map((el) => el == null ? void 0 : el.querySelector(".lg-img-wrap")).filter((wrap) => !!wrap);
  }
  let lgId = 0;
  class LightGallery {
    constructor(element, options) {
      this.lgOpened = false;
      this.index = 0;
      this.plugins = [];
      this.lGalleryOn = false;
      this.lgBusy = false;
      this.defaultIcons = __spreadValues({}, coreDefaultIcons);
      this.swipeSamples = [];
      this.currentItemsInDom = [];
      this.prevScrollTop = 0;
      this.bodyPaddingRight = 0;
      this.isDummyImageRemoved = false;
      this.dragOrSwipeEnabled = false;
      this.openFlightLanded = [];
      this.openFlightBoxes = [];
      this.closeFlightBoxes = [];
      this.dragBase = 0;
      this.captionIndex = -1;
      this.counterRoll = null;
      this.counterRollNumbers = "";
      this.appendedAt = /* @__PURE__ */ new Map();
      this.loadTimers = /* @__PURE__ */ new Map();
      this.placeholderTimers = /* @__PURE__ */ new Map();
      this.positionListeners = [];
      this.mediaContainerPosition = {
        top: 0,
        bottom: 0
      };
      if (!element) {
        return this;
      }
      lgId++;
      this.lgId = lgId;
      this.el = element;
      this.LGel = $LG(element);
      this.userSettings = options;
      this.generateSettings(options);
      this.buildModules();
      if (this.settings.dynamic && this.settings.dynamicEl !== void 0 && !Array.isArray(this.settings.dynamicEl)) {
        throw "When using dynamic mode, you must also define dynamicEl as an Array.";
      }
      this.galleryItems = this.getItems();
      this.normalizeSettings();
      this.init();
      this.watchMotionPreference();
      this.validateLicense();
      return this;
    }
    generateSettings(options) {
      var _a;
      this.settings = __spreadProps(__spreadValues(__spreadValues({}, lightGalleryCoreSettings), options), {
        // Strings merge per-key (headless resolveSettings parity), // a partial override keeps every other default.
        strings: __spreadValues(__spreadValues({}, lightGalleryCoreSettings.strings), (_a = options == null ? void 0 : options.strings) != null ? _a : {})
      });
      if (this.settings.isMobile && typeof this.settings.isMobile === "function" ? this.settings.isMobile() : utils.isMobile()) {
        const mobileSettings = __spreadValues({}, this.settings.mobileSettings);
        this.settings = __spreadValues(__spreadValues({}, this.settings), mobileSettings);
      }
      this.motionBaseline = { motion: this.settings.motion };
      Object.keys(REDUCED_MOTION_PROFILE).forEach(
        (key) => {
          this.motionBaseline[key] = this.settings[key];
        }
      );
      this.settings = applyMotionProfile(
        this.settings,
        this.prefersReducedMotion()
      );
    }
    prefersReducedMotion() {
      var _a;
      return !!((_a = this.reducedMotionQuery()) == null ? void 0 : _a.matches);
    }
    reducedMotionQuery() {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
        return void 0;
      }
      return window.matchMedia("(prefers-reduced-motion: reduce)");
    }
    /**
     * With `motion: 'auto'`, follow the preference while the gallery
     * lives: a change re-resolves the settings and re-applies the parts
     * the profile touches (mode class, durations, the reduced class).
     */
    watchMotionPreference() {
      var _a;
      const query = this.reducedMotionQuery();
      if (!query || typeof query.addEventListener !== "function" || ((_a = this.motionBaseline) == null ? void 0 : _a.motion) !== "auto") {
        return;
      }
      this.motionPreferenceQuery = query;
      this.onMotionPreferenceChange = () => {
        const previousMode = this.settings.mode;
        this.settings = applyMotionProfile(
          __spreadValues(__spreadValues({}, this.settings), this.motionBaseline),
          query.matches
        );
        this.settings.mode = resolveGalleryMode(this.settings.mode);
        this.zoomFromOrigin = this.settings.zoomFromOrigin;
        if (previousMode !== this.settings.mode) {
          this.outer.removeClass(previousMode);
          this.outer.addClass(this.settings.mode);
        }
        this.applyMotionStyles();
      };
      query.addEventListener("change", this.onMotionPreferenceChange);
    }
    /** The inline durations and the reduced-motion class the profile drives. */
    applyMotionStyles() {
      this.$backdrop.css(
        "transition-duration",
        this.settings.backdropDuration + "ms"
      );
      this.$inner.css("transition-timing-function", this.settings.easing);
      this.$inner.css("transition-duration", this.settings.speed + "ms");
      this.$inner.css("--lg-speed", this.settings.speed + "ms");
      if (this.settings.motion === "reduced") {
        this.outer.addClass("lg-motion-reduced");
      } else {
        this.outer.removeClass("lg-motion-reduced");
      }
      this.publishChromeTiming();
    }
    /**
     * The chrome choreography's clock, as variables the stylesheet reads:
     * the snap spring (duration and easing), how long after the open the
     * controls may enter (65% of the open flight, or of the backdrop fade
     * without one) and their shared exit before the close flight.
     */
    publishChromeTiming(flight = this.settings.zoomFromOrigin && this.settings.motion !== "reduced" && this.settings.startAnimationDuration > 0 ? "spring" : this.settings.zoomFromOrigin ? "css" : "fade") {
      let timing;
      let enterDelay;
      if (flight === "spring") {
        const openMs = getOpenFlightDuration();
        timing = getChromeTiming(
          openMs,
          this.settings.motion,
          (progress) => getFlightChromeEnterMs(progress) / openMs
        );
        enterDelay = timing.enterDelayMs - 10;
      } else {
        const flies = flight === "css";
        timing = getChromeTiming(
          flies ? this.settings.startAnimationDuration : this.settings.backdropDuration,
          this.settings.motion,
          cssEasingTimeAt(flies ? OPEN_FLIGHT_EASING : "ease-in")
        );
        enterDelay = timing.enterDelayMs + (flies ? 90 : 0);
      }
      const { easing } = getSpringTransition("snap");
      this.outer.css("--lg-chrome-in", `${Math.max(0, enterDelay)}ms`);
      this.outer.css("--lg-chrome-duration", `${timing.durationMs}ms`);
      this.outer.css(
        "--lg-chrome-easing",
        timing.travels ? easing : "ease-out"
      );
      this.outer.css("--lg-chrome-out", `${timing.exitMs}ms`);
    }
    normalizeSettings() {
      if (this.settings.direction === "auto") {
        this.settings.direction = typeof window !== "undefined" && typeof window.getComputedStyle === "function" && window.getComputedStyle(this.el).direction === "rtl" ? "rtl" : "ltr";
      }
      if (this.settings.slideEndAnimation) {
        this.settings.hideControlOnEnd = false;
      }
      if (!this.settings.closable) {
        this.settings.swipeToClose = false;
      }
      this.settings.mode = resolveGalleryMode(this.settings.mode);
      this.zoomFromOrigin = this.settings.zoomFromOrigin;
      if (this.settings.container) {
        const { container } = this.settings;
        if (typeof container === "function") {
          this.settings.container = container();
        } else if (typeof container === "string") {
          const el = document.querySelector(container);
          this.settings.container = el != null ? el : document.body;
        }
      } else {
        this.settings.container = document.body;
      }
      this.settings.preload = Math.min(
        this.settings.preload,
        this.galleryItems.length
      );
    }
    init() {
      this.addSlideVideoInfo(this.galleryItems);
      this.buildStructure();
      this.LGel.trigger(lGEvents.init, {
        instance: this
      });
      if (this.settings.keyPress) {
        this.keyPress();
      }
      setTimeout(() => {
        this.enableDrag();
        this.enableSwipe();
        this.triggerPosterClick();
      }, 50);
      this.arrow();
      if (this.settings.mousewheel) {
        this.mousewheel();
      }
      if (!this.settings.dynamic) {
        this.openGalleryOnItemClick();
      }
    }
    openGalleryOnItemClick() {
      for (let index = 0; index < this.items.length; index++) {
        const element = this.items[index];
        const $element = $LG(element);
        const uuid = lgQuery.generateUUID();
        $element.attr("data-lg-id", uuid).on(`click.lgcustom-item-${uuid}`, (e) => {
          e.preventDefault();
          const currentItemIndex = this.settings.index || index;
          this.openGallery(currentItemIndex, element);
        });
      }
    }
    /**
     * Module constructor
     * Modules are build incrementally.
     * Gallery should be opened only once all the modules are initialized.
     * use moduleBuildTimeout to make sure this
     */
    buildModules() {
      this.settings.plugins.forEach((plugin) => {
        this.plugins.push(new plugin(this, $LG));
      });
    }
    validateLicense() {
      const notice = takeLicenseNotice(this.settings.licenseKey);
      if (notice) console[notice.level](notice.message);
    }
    getSlideItem(index) {
      return $LG(this.getSlideItemId(index));
    }
    getSlideItemId(index) {
      return `#lg-item-${this.lgId}-${index}`;
    }
    getIdName(id) {
      return `${id}-${this.lgId}`;
    }
    getElementById(id) {
      return $LG(`#${this.getIdName(id)}`);
    }
    manageSingleSlideClassName() {
      if (this.galleryItems.length < 2) {
        this.outer.addClass("lg-single-item");
      } else {
        this.outer.removeClass("lg-single-item");
      }
    }
    buildStructure() {
      const container = this.$container && this.$container.get();
      if (container) {
        return;
      }
      let controls = "";
      let subHtmlCont = "";
      if (this.settings.controls) {
        controls = `<button type="button" id="${this.getIdName(
          "lg-prev"
        )}" aria-label="${this.settings.strings["previousSlide"]}" class="lg-prev lg-icon"> ${this.settings.prevHtml} </button>
                <button type="button" id="${this.getIdName(
          "lg-next"
        )}" aria-label="${this.settings.strings["nextSlide"]}" class="lg-next lg-icon"> ${this.settings.nextHtml} </button>`;
      }
      if (this.settings.appendSubHtmlTo !== ".lg-item") {
        subHtmlCont = this.settings.ariaAnnouncements ? '<div class="lg-sub-html"></div>' : '<div class="lg-sub-html" role="status" aria-live="polite"></div>';
      }
      let addClasses = "";
      if (this.settings.allowMediaOverlap) {
        addClasses += "lg-media-overlap ";
      }
      const ariaLabelledby = this.settings.ariaLabelledby ? 'aria-labelledby="' + this.settings.ariaLabelledby + '"' : `aria-label="${this.settings.strings["galleryLabel"]}"`;
      const ariaDescribedby = this.settings.ariaDescribedby ? 'aria-describedby="' + this.settings.ariaDescribedby + '"' : "";
      const containerClassName = `lg-container ${this.settings.addClass} ${document.body !== this.settings.container ? "lg-inline" : ""}`;
      const closeIcon = this.settings.closable && this.settings.showCloseIcon ? `<button type="button" aria-label="${this.settings.strings["closeGallery"]}" id="${this.getIdName(
        "lg-close"
      )}" class="lg-close lg-icon"></button>` : "";
      const maximizeIcon = this.settings.showMaximizeIcon ? `<button type="button" aria-label="${this.settings.strings["toggleMaximize"]}" id="${this.getIdName(
        "lg-maximize"
      )}" class="lg-maximize lg-icon"></button>` : "";
      const template = `
        <div class="${containerClassName}" id="${this.getIdName(
        "lg-container"
      )}" tabindex="-1" aria-modal="true" ${ariaLabelledby} ${ariaDescribedby} role="dialog" dir="${this.getDirection()}"
        >
            <div id="${this.getIdName(
        "lg-backdrop"
      )}" class="lg-backdrop"></div>
            ${this.settings.ariaAnnouncements ? `<div id="${this.getIdName(
        "lg-announcer"
      )}" class="lg-announcer" role="status" aria-live="polite"></div>` : ""}

            <div id="${this.getIdName(
        "lg-outer"
      )}" class="lg-outer lg-use-css3 lg-css3 lg-hide-items ${addClasses} ">

              <div id="${this.getIdName("lg-content")}" class="lg-content">
                <div id="${this.getIdName("lg-inner")}" class="lg-inner">
                </div>
                ${controls}
              </div>
                <div id="${this.getIdName(
        "lg-toolbar"
      )}" class="lg-toolbar lg-group">
                    ${maximizeIcon}
                    ${closeIcon}
                    </div>
                    ${this.settings.appendSubHtmlTo === ".lg-outer" ? subHtmlCont : ""}
                <div id="${this.getIdName(
        "lg-components"
      )}" class="lg-components">
                    ${this.settings.appendSubHtmlTo === ".lg-sub-html" ? subHtmlCont : ""}
                </div>
            </div>
        </div>
        `;
      $LG(this.settings.container).append(template);
      if (document.body !== this.settings.container) {
        $LG(this.settings.container).css("position", "relative");
      }
      this.outer = this.getElementById("lg-outer");
      this.$lgComponents = this.getElementById("lg-components");
      this.$backdrop = this.getElementById("lg-backdrop");
      this.$container = this.getElementById("lg-container");
      this.$inner = this.getElementById("lg-inner");
      this.$content = this.getElementById("lg-content");
      this.$toolbar = this.getElementById("lg-toolbar");
      let outerClassNames = `${this.settings.mode} `;
      this.manageSingleSlideClassName();
      if (this.settings.enableDrag) {
        outerClassNames += "lg-grab ";
      }
      this.outer.addClass(outerClassNames);
      this.applyMotionStyles();
      if (this.settings.download) {
        this.$toolbar.append(
          `<a id="${this.getIdName(
            "lg-download"
          )}" target="_blank" rel="noopener" aria-label="${this.settings.strings["download"]}" download class="lg-download lg-icon"></a>`
        );
      }
      this.counter();
      $LG(window).on(
        `resize.lg.global${this.lgId} orientationchange.lg.global${this.lgId}`,
        () => {
          this.refreshOnResize();
        }
      );
      this.hideBars();
      this.manageCloseGallery();
      this.toggleMaximize();
      this.initModules();
      if (this.settings.toolbarOverflow) {
        this.toolbarOverflow = new ToolbarOverflow(this.$toolbar.get(), {
          id: this.getIdName("lg-more"),
          label: this.settings.strings.moreOptions
        });
        const update = () => {
          var _a;
          return (_a = this.toolbarOverflow) == null ? void 0 : _a.update();
        };
        this.LGel.on(`${lGEvents.afterOpen}.lg`, update);
        this.LGel.on(`${lGEvents.afterSlide}.lg`, update);
        this.LGel.on(`${lGEvents.containerResize}.lg`, update);
        this.LGel.on(
          `${lGEvents.beforeClose}.lg`,
          () => {
            var _a;
            return (_a = this.toolbarOverflow) == null ? void 0 : _a.close(false);
          }
        );
      }
      applyCustomIcons(
        this.$container.get(),
        this.defaultIcons,
        this.settings.icons
      );
    }
    /**
     * Merge a plugin's built-in icon SVGs into the default set (called
     * from plugin `init()`, before the icon pass runs). Consumer
     * `settings.icons` still win over anything registered here.
     */
    registerDefaultIcons(icons) {
      this.defaultIcons = __spreadValues(__spreadValues({}, this.defaultIcons), icons);
    }
    /**
     * Cache the fitted (contain) size of a slide's media. Every consumer
     * of `currentImageSize` measures against the CURRENT slide: the
     * actual-size zoom divides the natural width by it, and the
     * zoom-from-origin close flight positions against it. Recomputed on
     * every slide change, not just at open — one cached landscape size
     * makes a portrait slide zoom to the wrong scale and then snap to
     * its real size when the natural-px swap lands.
     */
    updateCurrentImageSize(index) {
      const { __slideVideoInfo, lgSize } = this.galleryItems[index];
      const { top, bottom } = this.mediaContainerPosition;
      this.currentImageSize = utils.getSize(
        this.items[index],
        this.outer,
        top + bottom,
        __slideVideoInfo && this.settings.videoMaxSize,
        lgSize
      );
    }
    refreshOnResize() {
      if (this.lgOpened) {
        const currentGalleryItem = this.galleryItems[this.index];
        const { __slideVideoInfo } = currentGalleryItem;
        this.mediaContainerPosition = this.getMediaContainerPosition();
        this.updateCurrentImageSize(this.index);
        if (__slideVideoInfo) {
          this.resizeVideoSlide(this.index, this.currentImageSize);
        }
        if (this.zoomFromOrigin && !this.isDummyImageRemoved) {
          const imgStyle = this.getDummyImgStyles(this.currentImageSize);
          this.outer.find(".lg-current .lg-dummy-img").first().attr("style", imgStyle);
        }
        this.resizePlaceholders();
        this.LGel.trigger(lGEvents.containerResize);
        this.refit();
      }
    }
    /** The current slide's photo and its wrap, when the slide shows an image. */
    getRefitTarget() {
      const $slide = this.getSlideItem(this.index);
      const wrap = $slide.find(".lg-img-wrap").first().get();
      const img = $slide.find(".lg-object").first().get();
      if (!wrap || !img || !(img instanceof HTMLImageElement)) {
        return null;
      }
      return { img, wrap };
    }
    /** Whether a plugin has the current photo rotated or flipped (it owns the refit then). */
    isCurrentSlideRotated() {
      const rotate = this.getSlideItem(this.index).find(".lg-img-rotate").first().get();
      if (!rotate) {
        return false;
      }
      const transform = rotate.style.transform;
      return /rotate\((?!0deg\))/.test(transform) || /scale3d\(-/.test(transform);
    }
    /**
     * Remember where the current photo rests, at a commit point. A
     * running refit is left alone: its own landing records.
     */
    recordImageRest() {
      if (this.cancelRefit) {
        return;
      }
      const target = this.getRefitTarget();
      this.restImageRect = target ? this.measureRect(target.img) : void 0;
    }
    measureRect(el) {
      const { left, top, width, height } = el.getBoundingClientRect();
      return { left, top, width, height };
    }
    /**
     * The photo has a new fit: spring it there from where it was (a
     * FLIP on `glide`) instead of jumping. Resize, orientation change,
     * the fullscreen toggle (a resize to the browser) and the inline
     * maximize all come through here. A refit interrupted by another
     * relayout retargets from where the photo is, velocity kept, so a
     * window dragged by its edge has the photo trail it. Instant (the
     * CSS layout alone) while a flight, a drag or a slide transition
     * runs, when the zoom plugin is zoomed, when a plugin has the photo
     * rotated, and with motion reduced.
     */
    refit() {
      const target = this.getRefitTarget();
      if (!target) {
        this.endRefit();
        this.restImageRect = void 0;
        return;
      }
      const { img, wrap } = target;
      const previous = this.restImageRect;
      const running = this.cancelRefit && this.refitTracks && previous ? {
        elapsed: this.cancelRefit(),
        tracks: this.refitTracks,
        rest: previous
      } : void 0;
      this.endRefit();
      const next = this.measureRect(img);
      this.restImageRect = next;
      if (this.settings.motion === "reduced" || this.cancelOpenFlight || this.cancelCloseFlight || this.lgBusy || this.flight || this.touchAction || this.outer.hasClass("lg-zoomed") || // The zoom plugin writes the image's scale inline whenever
      // it holds the photo, zoomed or on its way back to fit
      // (`lg-zoomed` drops as that toggle starts); it resets its
      // own pan on a resize, and a spring on the wrap would fight
      // it.
      !!img.style.transform || this.isCurrentSlideRotated()) {
        return;
      }
      let tracks;
      if (running) {
        const retarget = retargetRefit(
          running.tracks,
          running.elapsed,
          running.rest,
          next
        );
        if (retarget) {
          tracks = getRefitTracks(retarget.pose, retarget.velocity);
        }
      } else if (previous) {
        const pose = getRefitPose(previous, next);
        if (pose && isRefitNeeded(pose)) {
          tracks = getRefitTracks(pose);
        }
      }
      if (!tracks) {
        return;
      }
      this.refitTracks = tracks;
      this.refitWrap = wrap;
      wrap.style.transitionProperty = "none";
      const render = ([x, y, scale]) => {
        wrap.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scale}, ${scale}, 1)`;
      };
      render(tracks.map((track) => track.from));
      this.cancelRefit = runSprings(
        tracks,
        render,
        () => {
          this.endRefit();
          this.restImageRect = this.measureRect(img);
        },
        { elements: [wrap] }
      );
    }
    /** Stop a refit and give the wrap back to the stylesheet. */
    endRefit() {
      if (this.cancelRefit) {
        const cancel2 = this.cancelRefit;
        this.cancelRefit = void 0;
        cancel2();
      }
      this.refitTracks = void 0;
      if (this.refitWrap) {
        this.refitWrap.style.transform = "";
        this.refitWrap.style.transitionProperty = "";
        this.refitWrap = void 0;
      }
    }
    resizeVideoSlide(index, imageSize) {
      const lgVideoStyle = this.getVideoContStyle(imageSize);
      const currentSlide = this.getSlideItem(index);
      currentSlide.find(".lg-video-cont").attr("style", lgVideoStyle);
    }
    /**
     * Update slides dynamically.
     * Add, edit or delete slides dynamically when lightGallery is opened.
     * Modify the current gallery items and pass it via updateSlides method
     * @note
     * - Do not mutate existing lightGallery items directly.
     * - Always pass a new list of gallery items
     * - You need to take care of thumbnails outside the gallery if any
     * - use this method only if you want to update slides when the gallery is opened. Otherwise, use `refresh()` method.
     * @param items Gallery items
     * @param index After the update operation, which slide gallery should navigate to
     * @category lGPublicMethods
     * @example
     * const plugin = lightGallery();
     *
     * // Adding slides dynamically
     * let galleryItems = [
     * // Access existing lightGallery items
     * // galleryItems are automatically generated internally from the gallery HTML markup
     * // or directly from galleryItems when dynamic gallery is used
     *   ...plugin.galleryItems,
     *     ...[
     *       {
     *         src: 'img/img-1.png',
     *           thumb: 'img/thumb1.png',
     *         },
     *     ],
     *   ];
     *   plugin.updateSlides(
     *     galleryItems,
     *     plugin.index,
     *   );
     *
     *
     * // Remove slides dynamically
     * galleryItems = JSON.parse(
     *   JSON.stringify(plugin.galleryItems),
     * );
     * galleryItems.shift();
     * plugin.updateSlides(galleryItems, 1);
     * @see <a href="/demos/update-slides/">Demo</a>
     */
    updateSlides(items, index) {
      if (this.index > items.length - 1) {
        this.index = items.length - 1;
      }
      if (items.length === 1) {
        this.index = 0;
      }
      if (!items.length) {
        this.closeGallery();
        return;
      }
      const currentSrc = this.galleryItems[index].src;
      this.galleryItems = items;
      this.updateControls();
      this.$inner.empty();
      this.currentItemsInDom = [];
      let _index = 0;
      this.galleryItems.some((galleryItem, itemIndex) => {
        if (galleryItem.src === currentSrc) {
          _index = itemIndex;
          return true;
        }
        return false;
      });
      this.currentItemsInDom = this.organizeSlideItems(_index, -1);
      this.loadContent(_index, true);
      this.getSlideItem(_index).addClass("lg-current");
      this.index = _index;
      this.updateCurrentCounter(_index);
      this.LGel.trigger(lGEvents.updateSlides);
    }
    // Get gallery items based on multiple conditions
    getItems() {
      this.items = [];
      if (!this.settings.dynamic) {
        if (this.settings.selector === "this") {
          this.items.push(this.el);
        } else if (this.settings.selector) {
          if (typeof this.settings.selector === "string") {
            if (this.settings.selectWithin) {
              const selectWithin = $LG(this.settings.selectWithin);
              this.items = selectWithin.find(this.settings.selector).get();
            } else {
              this.items = this.el.querySelectorAll(
                this.settings.selector
              );
            }
          } else {
            this.items = this.settings.selector;
          }
        } else {
          this.items = this.el.children;
        }
        return utils.getDynamicOptions(
          this.items,
          this.settings.extraProps,
          this.settings.getCaptionFromTitleOrAlt,
          this.settings.exThumbImage
        );
      } else {
        return this.settings.dynamicEl || [];
      }
    }
    shouldHideScrollbar() {
      return this.settings.hideScrollbar && document.body === this.settings.container;
    }
    hideScrollbar() {
      if (!this.shouldHideScrollbar()) {
        return;
      }
      this.bodyPaddingRight = parseFloat($LG("body").style().paddingRight);
      const bodyRect = document.documentElement.getBoundingClientRect();
      const scrollbarWidth = window.innerWidth - bodyRect.width;
      $LG(document.body).css(
        "padding-right",
        scrollbarWidth + this.bodyPaddingRight + "px"
      );
      $LG(document.body).addClass("lg-overlay-open");
    }
    resetScrollBar() {
      if (!this.shouldHideScrollbar()) {
        return;
      }
      $LG(document.body).css("padding-right", this.bodyPaddingRight + "px");
      $LG(document.body).removeClass("lg-overlay-open");
    }
    /**
     * Open lightGallery.
     * Open gallery with specific slide by passing index of the slide as parameter.
     * @category lGPublicMethods
     * @param {Number} index  - index of the slide
     * @param {HTMLElement} element - Which image lightGallery should zoom from
     *
     * @example
     * const $dynamicGallery = document.getElementById('dynamic-gallery-demo');
     * const dynamicGallery = lightGallery($dynamicGallery, {
     *     dynamic: true,
     *     dynamicEl: [
     *         {
     *              src: 'img/1.jpg',
     *              thumb: 'img/thumb-1.jpg',
     *              subHtml: '<h4>Image 1 title</h4><p>Image 1 descriptions.</p>',
     *         },
     *         ...
     *     ],
     * });
     * $dynamicGallery.addEventListener('click', function () {
     *     // Starts with third item.(Optional).
     *     // This is useful if you want use dynamic mode with
     *     // custom thumbnails (thumbnails outside gallery),
     *     dynamicGallery.openGallery(2);
     * });
     *
     */
    openGallery(index = this.settings.index, element) {
      if (this.lgOpened) return;
      this.lgOpened = true;
      this.outer.removeClass("lg-hide-items");
      this.hideScrollbar();
      this.$container.addClass("lg-show");
      const itemsToBeInsertedToDom = this.getItemsToBeInsertedToDom(
        index,
        index
      );
      this.currentItemsInDom = itemsToBeInsertedToDom;
      let items = "";
      itemsToBeInsertedToDom.forEach((item) => {
        items = items + `<div id="${item}" class="lg-item"></div>`;
      });
      this.$inner.append(items);
      this.addHtml(index);
      let transform = "";
      this.mediaContainerPosition = this.getMediaContainerPosition();
      const { top, bottom } = this.mediaContainerPosition;
      if (!this.settings.allowMediaOverlap) {
        this.setMediaContainerPosition(top, bottom);
      }
      const { __slideVideoInfo, lgSize } = this.galleryItems[index];
      let springFlight;
      if (this.zoomFromOrigin && element) {
        this.currentImageSize = utils.getSize(
          element,
          this.outer,
          top + bottom,
          __slideVideoInfo && this.settings.videoMaxSize,
          lgSize
        );
        transform = this.getOriginTransform(element, this.currentImageSize);
        springFlight = this.getSpringFlight(
          element,
          transform,
          this.currentImageSize
        );
      }
      if (!this.zoomFromOrigin || !transform) {
        this.outer.addClass(this.settings.startClass);
        this.getSlideItem(index).removeClass("lg-complete");
      }
      this.publishChromeTiming(
        springFlight ? "spring" : transform ? "css" : "fade"
      );
      this.index = index;
      this.position = void 0;
      clearTimeout(this.closeFlightTimer);
      this.closeFlightTimer = void 0;
      this.LGel.trigger(lGEvents.beforeOpen);
      this.getSlideItem(index).addClass("lg-current");
      this.lGalleryOn = false;
      this.prevScrollTop = $LG(window).scrollTop();
      if (this.settings.trapFocus && document.body === this.settings.container) {
        this.prevActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : void 0;
      }
      const thumbSrc = this.zoomFromOrigin && transform ? this.getPlaceholderSrc(index) : void 0;
      let thumb;
      if (thumbSrc) {
        thumb = new Image();
        thumb.src = thumbSrc;
        this.openThumb = thumb;
      }
      const begin = () => setTimeout(() => {
        if (this.zoomFromOrigin && transform && springFlight) {
          this.flyOpen(this.getSlideItem(index), springFlight);
        } else if (this.zoomFromOrigin && transform) {
          const currentSlide = this.getSlideItem(index);
          currentSlide.css("transform", transform);
          setTimeout(() => {
            currentSlide.addClass("lg-start-progress lg-start-end-progress").css(
              "transition-duration",
              this.settings.startAnimationDuration + "ms"
            );
            this.outer.addClass("lg-zoom-from-image");
          });
          setTimeout(() => {
            currentSlide.css("transform", "translate3d(0, 0, 0)");
          }, 100);
        }
        setTimeout(() => {
          this.$backdrop.addClass("in");
          this.$container.addClass("lg-show-in");
          this.outer.addClass("lg-components-open");
        }, 10);
        setTimeout(() => {
          if (this.settings.trapFocus && document.body === this.settings.container) {
            this.trapFocus();
          }
        }, this.settings.backdropDuration + 50);
        if (!this.zoomFromOrigin || !transform) {
          setTimeout(() => {
            this.outer.addClass("lg-visible");
            this.recordImageRest();
          }, this.settings.backdropDuration);
        }
        this.slide(index, false, false, false);
        this.LGel.trigger(lGEvents.afterOpen);
      });
      if (thumb) {
        whenImageHasPixels(thumb, () => {
          if (this.lgOpened) {
            begin();
          }
        });
      } else {
        begin();
      }
      if (document.body === this.settings.container) {
        $LG("html").addClass("lg-on");
      }
    }
    /**
     * The zoom-from-origin transform for a trigger: it lands the slide on
     * the trigger's thumbnail, the start of the opening flight and the end
     * of the closing one. Undefined when the trigger cannot anchor a flight,
     * and the gallery opens or closes about the stage centre instead.
     * Plugins may replace it on the instance to fly differently.
     */
    getOriginTransform(element, imageSize) {
      const { top, bottom } = this.mediaContainerPosition;
      return utils.getTransform(element, this.outer, top, bottom, imageSize);
    }
    /**
     * The numbers of the origin flight for a trigger: the slide's pose on
     * its thumbnail, which the spring flights animate. Undefined when the
     * trigger cannot anchor a flight. Plugins may replace it on the
     * instance to fly differently (the origin crop adds the stage boxes
     * that fly with the slide); one that replaces only `getOriginTransform`
     * keeps the CSS curve.
     */
    getOriginFlight(element, imageSize) {
      const { top, bottom } = this.mediaContainerPosition;
      const pose = utils.getOriginPose(
        element,
        this.outer,
        top,
        bottom,
        imageSize
      );
      return pose ? { pose } : void 0;
    }
    /**
     * The flight the springs run, when they do: the flight's numbers
     * agree with its transform (a plugin that replaces the transform
     * alone keeps the CSS curve), the pose is finite (an unmeasured stage
     * would never rest), the flight has a duration and the profile is not
     * the calm one.
     */
    getSpringFlight(element, transform, imageSize) {
      var _a;
      if (!transform || this.settings.startAnimationDuration <= 0 || this.settings.motion === "reduced") {
        return void 0;
      }
      const flight = this.getOriginFlight(element, imageSize);
      if (!flight) {
        return void 0;
      }
      const { pose } = flight;
      const numbers = [pose.x, pose.y, pose.scaleX, pose.scaleY];
      ((_a = flight.boxes) != null ? _a : []).forEach((box) => numbers.push(box.x, box.y));
      if (!numbers.every(Number.isFinite)) {
        return void 0;
      }
      return formatOriginPose(pose) === transform ? flight : void 0;
    }
    /** A flight's stage boxes take their frames: cropping, no transition of their own. */
    holdFlightBoxes(boxes) {
      boxes.forEach((box) => {
        box.style.overflow = "hidden";
        box.style.transitionProperty = "none";
      });
    }
    /** The flight is over: the boxes are inert again. */
    releaseFlightBoxes(boxes) {
      boxes.forEach((box) => {
        box.style.overflow = "";
        box.style.transitionProperty = "";
        box.style.transform = "";
      });
    }
    /** One frame of a flight's stage boxes, from the tracks after the slide's four. */
    writeFlightBoxes(boxes, values) {
      boxes.forEach((box, i) => {
        box.style.transform = `translate3d(${values[4 + 2 * i]}px, ${values[5 + 2 * i]}px, 0)`;
      });
    }
    /**
     * The opening flight on springs: x and y on the flight family (y a
     * little slower, so the path bends), the scale critically damped,
     * from the thumbnail's pose to rest, handed to the compositor. The
     * backdrop and the shadow read the flight's progress; the chrome's
     * entrance is published from the same curve. The slide keeps the
     * `lg-start-end-progress` contract the stylesheet keys on (no mode
     * transition, no spinner) while the springs own its transform.
     */
    flyOpen($slide, flight) {
      var _a, _b;
      const slide = $slide.get();
      const backdrop = this.$backdrop.get();
      const shadow = this.mountFlightShadow($slide, this.currentImageSize);
      const boxes = ((_a = flight.boxes) != null ? _a : []).map((box) => box.el);
      const tracks = [
        ...getOpenFlightTracks(flight.pose),
        ...getBoxFlightTracks(
          getOpenBoxStates((_b = flight.boxes) != null ? _b : []),
          MOTION_SPRINGS.flight,
          MOTION_SPRINGS.flightY
        )
      ];
      const scaleTrack = tracks[2];
      this.openFlightTracks = tracks;
      this.openFlightBoxes = boxes;
      this.holdFlightBoxes(boxes);
      $slide.addClass("lg-start-end-progress");
      slide.style.transitionProperty = "none";
      this.outer.addClass("lg-zoom-from-image");
      this.$backdrop.css("transition-duration", "0ms");
      this.$backdrop.addClass("in");
      const backdropTo = this.getBackdropOpacity();
      const render = ([x, y, scaleX, scaleY]) => {
        const progress = getFlightProgress(
          scaleX,
          scaleTrack.from,
          scaleTrack.target
        );
        slide.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
        backdrop.style.opacity = String(backdropTo * progress);
        shadow.style.opacity = String(getFlightShadowOpacity(progress));
      };
      const renderAll = (values) => {
        render(values);
        this.writeFlightBoxes(boxes, values);
      };
      renderAll(tracks.map((track) => track.from));
      this.cancelOpenFlight = runSprings(
        tracks,
        renderAll,
        () => this.landOpenFlight($slide),
        { elements: [slide, backdrop, shadow, ...boxes] }
      );
    }
    /** The open flight rests: the slide is itself again, the gallery visible. */
    landOpenFlight($slide) {
      this.cancelOpenFlight = void 0;
      this.openFlightTracks = void 0;
      $slide.removeClass("lg-start-end-progress lg-start-progress").removeAttr("style");
      this.removeFlightShadow();
      this.releaseFlightBoxes(this.openFlightBoxes);
      this.openFlightBoxes = [];
      const backdrop = this.$backdrop.get();
      backdrop.style.opacity = "";
      backdrop.style.transitionDuration = this.settings.backdropDuration + "ms";
      this.outer.addClass("lg-visible");
      this.recordImageRest();
      const landed = this.openFlightLanded;
      this.openFlightLanded = [];
      landed.forEach((callback) => callback());
    }
    /** The backdrop's resting opacity, the theme's, read without any inline value. */
    getBackdropOpacity() {
      const backdrop = this.$backdrop.get();
      const inline = backdrop.style.opacity;
      backdrop.style.opacity = "";
      const value = parseFloat(window.getComputedStyle(backdrop).opacity);
      backdrop.style.opacity = inline;
      return Number.isFinite(value) && value > 0 ? value : 1;
    }
    /**
     * The shadow under a flying photo, sized like the photo's box, for
     * the flight alone: the runtime writes its opacity per frame.
     */
    mountFlightShadow($slide, imageSize) {
      this.removeFlightShadow();
      const shadow = document.createElement("span");
      shadow.className = "lg-flight-shadow";
      shadow.setAttribute("aria-hidden", "true");
      shadow.style.cssText = this.getDummyImgStyles(imageSize);
      $slide.get().appendChild(shadow);
      this.flightShadow = shadow;
      return shadow;
    }
    removeFlightShadow() {
      var _a;
      (_a = this.flightShadow) == null ? void 0 : _a.remove();
      this.flightShadow = void 0;
    }
    /**
     * Note - Changing the position of the media on every slide transition creates a flickering effect.
     * Therefore, the height of the caption is calculated dynamically, only once based on the first slide caption.
     * if you have dynamic captions for each media,
     * you can provide an appropriate height for the captions via defaultCaptionHeight option
     */
    getMediaContainerPosition() {
      if (this.settings.allowMediaOverlap) {
        return {
          top: 0,
          bottom: 0
        };
      }
      const top = this.$toolbar.get().clientHeight || 0;
      const subHtml = this.outer.find(".lg-components .lg-sub-html").get();
      const captionHeight = this.settings.defaultCaptionHeight || subHtml && subHtml.clientHeight || 0;
      const thumbContainer = this.outer.find(".lg-thumb-outer").get();
      const thumbHeight = thumbContainer ? thumbContainer.clientHeight : 0;
      const bottom = thumbHeight + captionHeight;
      return {
        top,
        bottom
      };
    }
    setMediaContainerPosition(top = 0, bottom = 0) {
      this.$content.css("top", top + "px").css("bottom", bottom + "px");
    }
    hideBars() {
      setTimeout(() => {
        this.outer.removeClass("lg-hide-items");
        if (this.settings.hideBarsDelay > 0) {
          this.outer.on("mousemove.lg click.lg touchstart.lg", () => {
            this.outer.removeClass("lg-hide-items");
            clearTimeout(this.hideBarTimeout);
            this.hideBarTimeout = setTimeout(() => {
              this.outer.addClass("lg-hide-items");
            }, this.settings.hideBarsDelay);
          });
          this.outer.trigger("mousemove.lg");
        }
      }, this.settings.showBarsAfter);
    }
    /**
     *  @desc Create image counter
     *  Ex: 1/10
     */
    counter() {
      var _a;
      if (this.settings.counter) {
        const counterA11yAttrs = this.settings.ariaAnnouncements ? 'aria-hidden="true"' : 'role="status" aria-live="polite"';
        const counterHtml = `<div class="lg-counter" ${counterA11yAttrs}>
                <span id="${this.getIdName(
          "lg-counter-current"
        )}" class="lg-counter-current"><span class="lg-counter-roll" aria-hidden="true"></span><span class="lg-counter-text">${this.index + 1} </span></span> /
                <span id="${this.getIdName(
          "lg-counter-all"
        )}" class="lg-counter-all">${this.galleryItems.length} </span></div>`;
        this.outer.find(this.settings.appendCounterTo).append(counterHtml);
        this.counterRoll = (_a = this.outer.find(".lg-counter-roll").get()) != null ? _a : null;
        this.sizeCounter();
        this.renderCounterRoll({ numbers: [this.index], offset: 0 });
      }
    }
    /** The current number's window is as wide as the total, so nothing shifts. */
    sizeCounter() {
      this.getElementById("lg-counter-current").css(
        "min-width",
        `${String(this.galleryItems.length).length}ch`
      );
    }
    /**
     * The counter's digits at one point of a navigation: the column
     * holds the pair the travel moves between and lifts by the travel.
     * Rebuilt only when the pair changes; the lift is one transform.
     */
    renderCounterRoll(roll) {
      const el = this.counterRoll;
      if (!el) {
        return;
      }
      const key = roll.numbers.join(",");
      if (key !== this.counterRollNumbers) {
        this.counterRollNumbers = key;
        el.innerHTML = roll.numbers.map((n) => `<i data-lg-n="${n + 1}"></i>`).join("");
      }
      el.style.transform = getCounterRollTransform(roll.offset);
    }
    /**
     * One point of a navigation for everything that says "where am I":
     * the counter rolls here, the plugins that watch the position
     * (thumbnail ring, pager) paint their own. At rest the travel is 0
     * from the index.
     */
    notifyPosition(from, to, travel, phase) {
      const point = {
        from,
        to,
        travel,
        index: this.index,
        phase
      };
      this.travel = phase === "rest" ? void 0 : point;
      if (this.settings.counter) {
        this.renderCounterRoll(getCounterRoll(point, this.settings.motion));
      }
      for (const listener of this.positionListeners) {
        listener(point);
      }
    }
    /** Whether a drag or a flight is moving the slides right now. */
    travelInProgress() {
      return this.travel !== void 0;
    }
    /**
     * Watch the navigation's travel frame by frame: a drag, a flight and
     * the rest after them. Returns the function that stops watching.
     * The listener writes styles only; it runs once per frame.
     */
    watchPosition(listener) {
      this.positionListeners.push(listener);
      return () => {
        this.positionListeners = this.positionListeners.filter(
          (item) => item !== listener
        );
      };
    }
    /**
     *  @desc add sub-html into the slide
     *  @param {Number} index - index of the slide
     */
    addHtml(index) {
      this.captionIndex = index;
      let subHtml;
      let subHtmlUrl;
      if (this.galleryItems[index].subHtmlUrl) {
        subHtmlUrl = this.galleryItems[index].subHtmlUrl;
      } else {
        subHtml = this.galleryItems[index].subHtml;
      }
      if (!subHtmlUrl) {
        if (subHtml) {
          const fL = subHtml.substring(0, 1);
          if (fL === "." || fL === "#") {
            try {
              if (this.settings.subHtmlSelectorRelative && !this.settings.dynamic) {
                subHtml = $LG(this.items).eq(index).find(subHtml).first().html();
              } else {
                subHtml = $LG(subHtml).first().html();
              }
            } catch (error) {
              console.warn(
                `lightGallery: error processing subHtml selector "${subHtml}". See https://www.lightgalleryjs.com/demos/captions/`
              );
              subHtml = "";
            }
          }
        } else {
          subHtml = "";
        }
      }
      if (this.settings.appendSubHtmlTo !== ".lg-item") {
        if (subHtmlUrl) {
          utils.fetchCaptionFromUrl(
            subHtmlUrl,
            this.outer.find(".lg-sub-html"),
            "replace"
          );
        } else {
          this.outer.find(".lg-sub-html").html(subHtml);
        }
      } else {
        const currentSlide = $LG(this.getSlideItemId(index));
        if (subHtmlUrl) {
          utils.fetchCaptionFromUrl(subHtmlUrl, currentSlide, "append");
        } else {
          currentSlide.append(
            `<div class="lg-sub-html">${subHtml}</div>`
          );
        }
      }
      if (typeof subHtml !== "undefined" && subHtml !== null) {
        if (subHtml === "") {
          this.outer.find(this.settings.appendSubHtmlTo).addClass("lg-empty-html");
        } else {
          this.outer.find(this.settings.appendSubHtmlTo).removeClass("lg-empty-html");
        }
      }
      this.LGel.trigger(
        lGEvents.afterAppendSubHtml,
        {
          index
        }
      );
    }
    /**
     *  @desc Preload slides
     *  @param {Number} index - index of the slide
     * @todo preload not working for the first slide, Also, should work for the first and last slide as well
     */
    preload(index) {
      for (let i = 1; i <= this.settings.preload; i++) {
        if (i >= this.galleryItems.length - index) {
          break;
        }
        this.loadContent(index + i, false);
      }
      for (let j = 1; j <= this.settings.preload; j++) {
        if (index - j < 0) {
          break;
        }
        this.loadContent(index - j, false);
      }
    }
    getDummyImgStyles(imageSize) {
      if (!imageSize) return "";
      return `width:${imageSize.width}px;
                margin-left: -${imageSize.width / 2}px;
                margin-top: -${imageSize.height / 2}px;
                height:${imageSize.height}px`;
    }
    getVideoContStyle(imageSize) {
      if (!imageSize) return "";
      return `width:${imageSize.width}px;
                height:${imageSize.height}px`;
    }
    /**
     * The thumbnail that flies in the open flight's slide while the photo
     * loads: the trigger's image (or `exThumbImage`), a dynamic item's
     * `thumb`. Without one the slide flies empty, which on a slow network
     * is a black box over a darkening page.
     */
    getDummyImageContent($currentSlide, index, alt) {
      const dummyImgSrc = this.getPlaceholderSrc(index);
      if (!dummyImgSrc) {
        return "";
      }
      const imgStyle = this.getDummyImgStyles(this.currentImageSize);
      const warm = this.openThumb;
      this.openThumb = void 0;
      const dummyImgContentImg = warm && warm.getAttribute("src") === dummyImgSrc ? warm : document.createElement("img");
      dummyImgContentImg.alt = alt || "";
      if (dummyImgContentImg !== warm) {
        dummyImgContentImg.src = dummyImgSrc;
      }
      dummyImgContentImg.className = `lg-dummy-img`;
      dummyImgContentImg.style.cssText = imgStyle;
      $currentSlide.addClass("lg-first-slide");
      this.outer.addClass("lg-first-slide-loading");
      return dummyImgContentImg;
    }
    setImgMarkup(src, $currentSlide, index) {
      const currentGalleryItem = this.galleryItems[index];
      const { alt, srcset, sizes, sources } = currentGalleryItem;
      let imgContent = "";
      const altAttr = alt ? 'alt="' + alt + '"' : "";
      if (this.isFirstSlideWithZoomAnimation()) {
        imgContent = this.getDummyImageContent(
          $currentSlide,
          index,
          altAttr
        );
      } else {
        imgContent = utils.getImgMarkup(
          index,
          src,
          altAttr,
          srcset,
          sizes,
          sources
        );
      }
      const picture = document.createElement("picture");
      picture.className = "lg-img-wrap";
      if (typeof imgContent === "string") {
        const placeholder = this.getPlaceholderContent(index);
        if (placeholder) {
          picture.appendChild(placeholder);
          $currentSlide.addClass("lg-has-placeholder");
        }
      }
      $LG(picture).append(imgContent);
      $currentSlide.prepend(picture);
    }
    /** The thumbnail a slide's placeholder (and the dummy image) shows. */
    getPlaceholderSrc(index) {
      var _a;
      if (this.settings.dynamic) {
        return (_a = this.galleryItems[index]) == null ? void 0 : _a.thumb;
      }
      const $item = $LG(this.items).eq(index);
      if (!$item.get()) {
        return void 0;
      }
      return this.settings.exThumbImage ? $item.attr(this.settings.exThumbImage) : $item.find("img").first().attr("src");
    }
    /**
     * A slide's photo fitted into the stage (its `lgSize`), or nothing.
     * A dynamic gallery has no trigger element: the size comes from the
     * item alone.
     */
    getPlaceholderBoxFor(index) {
      var _a;
      const item = this.items[index];
      const lgSize = (_a = this.galleryItems[index]) == null ? void 0 : _a.lgSize;
      if (!item && !lgSize) {
        return null;
      }
      const { top, bottom } = this.mediaContainerPosition;
      const size = utils.getSize(
        item,
        this.outer,
        top + bottom,
        void 0,
        lgSize
      );
      return getPlaceholderBox(
        size,
        this.outer.width(),
        this.outer.height() - top - bottom
      );
    }
    /**
     * The placeholder under a loading photo: the thumbnail, blurred and
     * cover-cropped into the photo's box (sized like the dummy image, and
     * resized with it). Nothing without a thumbnail or a size: a square
     * thumbnail stretched into a 3:2 box would pop when the photo lands.
     */
    getPlaceholderContent(index) {
      const src = this.getPlaceholderSrc(index);
      const box = this.getPlaceholderBoxFor(index);
      if (!src || !box) {
        return null;
      }
      const wrap = document.createElement("span");
      wrap.className = "lg-placeholder-box";
      wrap.setAttribute("aria-hidden", "true");
      wrap.setAttribute("data-index", String(index));
      wrap.style.cssText = this.getDummyImgStyles(box);
      const img = document.createElement("img");
      img.className = "lg-placeholder";
      img.alt = "";
      img.draggable = false;
      img.src = src;
      wrap.appendChild(img);
      return wrap;
    }
    /** Resize every placeholder's box with the stage. */
    resizePlaceholders() {
      this.outer.get().querySelectorAll(".lg-placeholder-box").forEach((boxEl) => {
        const index = Number(boxEl.getAttribute("data-index"));
        const box = this.getPlaceholderBoxFor(index);
        if (box) {
          boxEl.style.cssText = this.getDummyImgStyles(box);
        }
      });
    }
    /** The slide's content is in the DOM: the spinner waits for a slow load. */
    startLoadClock(index, $slide) {
      this.appendedAt.set(index, Date.now());
      this.clearLoadTimer(index);
      this.loadTimers.set(
        index,
        setTimeout(() => {
          this.loadTimers.delete(index);
          $slide.addClass("lg-loading");
        }, SPINNER_DELAY_MS)
      );
    }
    clearLoadTimer(index) {
      const timer = this.loadTimers.get(index);
      if (timer !== void 0) {
        clearTimeout(timer);
        this.loadTimers.delete(index);
      }
    }
    /**
     * The slide's content has landed: the spinner goes; a photo that took
     * longer than a frame fades in over its placeholder, which leaves
     * once the fade is over; a cached one lands at once.
     */
    arrive(index, $slide) {
      this.clearLoadTimer(index);
      $slide.removeClass("lg-loading");
      const appended = this.appendedAt.get(index);
      if (!$slide.hasClass("lg-has-placeholder")) {
        return;
      }
      const arrival = getArrival(
        appended != null ? appended : Date.now(),
        Date.now(),
        this.settings.motion
      );
      const leave = () => {
        this.placeholderTimers.delete(index);
        $slide.find(".lg-placeholder-box").remove();
        $slide.removeClass("lg-has-placeholder lg-arrive");
      };
      if (!arrival.fade) {
        leave();
        return;
      }
      $slide.addClass("lg-arrive");
      this.placeholderTimers.set(
        index,
        setTimeout(leave, arrival.durationMs + 50)
      );
    }
    clearSlideTimers() {
      this.loadTimers.forEach((timer) => clearTimeout(timer));
      this.loadTimers.clear();
      this.placeholderTimers.forEach((timer) => clearTimeout(timer));
      this.placeholderTimers.clear();
      this.appendedAt.clear();
    }
    onSlideObjectLoad($slide, isHTML5VideoWithoutPoster, onLoad, onError) {
      const mediaObject = $slide.find(".lg-object").first();
      const media = mediaObject.get();
      const gated = (handler) => {
        if (media instanceof HTMLImageElement && typeof media.decode === "function") {
          void awaitDecode(media).then(handler);
        } else {
          handler();
        }
      };
      if (utils.isImageLoaded(media) || isHTML5VideoWithoutPoster) {
        gated(onLoad);
      } else {
        mediaObject.on("load.lg error.lg", () => {
          gated(() => onLoad && onLoad());
        });
        mediaObject.on("error.lg", () => {
          onError && onError();
        });
      }
    }
    /**
     *
     * @param $el Current slide item
     * @param index
     * @param delay Delay is 0 except first time
     * @param speed Speed is same as delay, except it is 0 if gallery is opened via hash plugin
     * @param isFirstSlide
     */
    onLgObjectLoad(currentSlide, index, delay, speed, isFirstSlide, isHTML5VideoWithoutPoster) {
      this.onSlideObjectLoad(
        currentSlide,
        isHTML5VideoWithoutPoster,
        () => {
          this.triggerSlideItemLoad(
            currentSlide,
            index,
            delay,
            speed,
            isFirstSlide
          );
        },
        () => {
          this.clearLoadTimer(index);
          currentSlide.removeClass("lg-loading lg-has-placeholder");
          currentSlide.addClass("lg-complete lg-complete_");
          currentSlide.html(
            '<span class="lg-error-msg">' + this.settings.strings["mediaLoadingFailed"] + "</span>"
          );
        }
      );
    }
    triggerSlideItemLoad($currentSlide, index, delay, speed, isFirstSlide) {
      const currentGalleryItem = this.galleryItems[index];
      const _speed = isFirstSlide && this.getSlideType(currentGalleryItem) === "video" && !currentGalleryItem.poster ? speed : 0;
      setTimeout(() => {
        $currentSlide.addClass("lg-complete lg-complete_");
        this.arrive(index, $currentSlide);
        if (index === this.index && !this.lgBusy) {
          this.recordImageRest();
        }
        this.LGel.trigger(lGEvents.slideItemLoad, {
          index,
          delay: delay || 0,
          isFirstSlide
        });
      }, _speed);
    }
    isFirstSlideWithZoomAnimation() {
      return !!(!this.lGalleryOn && this.zoomFromOrigin && this.currentImageSize);
    }
    // Add video slideInfo
    addSlideVideoInfo(items) {
      items.forEach((element, index) => {
        element.__slideVideoInfo = utils.isVideo(
          element.src,
          !!element.video,
          index
        );
        const videoInfo = element.__slideVideoInfo;
        if (!videoInfo) {
          return;
        }
        if (this.settings.videoFacade !== false) {
          element.poster = getFacadePoster(
            element,
            videoInfo,
            this.settings.loadYouTubePoster
          );
        } else if (this.settings.loadYouTubePoster && !element.poster && videoInfo.youtube) {
          element.poster = getYouTubePosterUrl(videoInfo);
        }
      });
    }
    /**
     *  Load slide content into slide.
     *  This is used to load content into slides that is not visible too
     *  @param {Number} index - index of the slide.
     *  @param {Boolean} rec - if true call loadcontent() function again.
     */
    loadContent(index, rec) {
      const currentGalleryItem = this.galleryItems[index];
      const $currentSlide = $LG(this.getSlideItemId(index));
      const { poster, srcset, sizes, sources } = currentGalleryItem;
      let { src } = currentGalleryItem;
      const video = currentGalleryItem.video;
      const _html5Video = video && typeof video === "string" ? JSON.parse(video) : video;
      if (currentGalleryItem.responsive) {
        const srcDyItms = currentGalleryItem.responsive.split(",");
        src = utils.getResponsiveSrc(srcDyItms) || src;
      }
      const videoInfo = currentGalleryItem.__slideVideoInfo;
      let lgVideoStyle = "";
      const iframe = !!currentGalleryItem.iframe;
      const isFirstSlide = !this.lGalleryOn;
      let delay = 0;
      if (isFirstSlide) {
        if (this.zoomFromOrigin && this.currentImageSize) {
          delay = this.settings.startAnimationDuration + 10;
        } else {
          delay = this.settings.backdropDuration + 10;
        }
      }
      if (!$currentSlide.hasClass("lg-loaded")) {
        if (videoInfo) {
          const { top, bottom } = this.mediaContainerPosition;
          const videoSize = utils.getSize(
            this.items[index],
            this.outer,
            top + bottom,
            videoInfo && this.settings.videoMaxSize,
            this.galleryItems[index].lgSize
          );
          lgVideoStyle = this.getVideoContStyle(videoSize);
        }
        if (iframe) {
          const markup = utils.getIframeMarkup(
            this.settings.iframeWidth,
            this.settings.iframeHeight,
            this.settings.iframeMaxWidth,
            this.settings.iframeMaxHeight,
            src,
            currentGalleryItem.iframeTitle
          );
          $currentSlide.prepend(markup);
        } else if (poster) {
          let dummyImg = "";
          const hasStartAnimation = isFirstSlide && this.zoomFromOrigin && this.currentImageSize;
          if (hasStartAnimation) {
            dummyImg = this.getDummyImageContent(
              $currentSlide,
              index,
              ""
            );
          }
          const markup = utils.getVideoPosterMarkup(
            poster,
            dummyImg || "",
            lgVideoStyle,
            this.settings.strings["playVideo"],
            videoInfo
          );
          $currentSlide.prepend(markup);
        } else if (videoInfo) {
          const markup = `<div class="lg-video-cont " style="${lgVideoStyle}"></div>`;
          $currentSlide.prepend(markup);
        } else {
          this.setImgMarkup(src, $currentSlide, index);
        }
        if (poster || videoInfo) {
          this.LGel.trigger(lGEvents.hasVideo, {
            index,
            src,
            html5Video: _html5Video,
            hasPoster: !!poster
          });
        }
        if (!this.isFirstSlideWithZoomAnimation()) {
          this.startLoadClock(index, $currentSlide);
        }
        this.LGel.trigger(
          lGEvents.afterAppendSlide,
          { index }
        );
        if (this.lGalleryOn && this.settings.appendSubHtmlTo === ".lg-item") {
          this.addHtml(index);
        }
      }
      let _speed = 0;
      if (delay && !$LG(document.body).hasClass("lg-from-hash")) {
        _speed = delay;
      }
      if (this.isFirstSlideWithZoomAnimation()) {
        const settleFlight = (onLanded) => {
          if (this.cancelOpenFlight) {
            this.openFlightLanded.push(onLanded);
            return;
          }
          onTransitionSettle(
            $currentSlide.get(),
            "transform",
            this.settings.startAnimationDuration + 100,
            onLanded
          );
        };
        settleFlight(() => {
          $currentSlide.removeClass("lg-start-end-progress lg-start-progress").removeAttr("style");
          this.outer.addClass("lg-visible");
          this.recordImageRest();
        });
        if (!$currentSlide.hasClass("lg-loaded")) {
          settleFlight(() => {
            if (this.getSlideType(currentGalleryItem) === "image") {
              const { alt } = currentGalleryItem;
              const altAttr = alt ? 'alt="' + alt + '"' : "";
              $currentSlide.find(".lg-img-wrap").append(
                utils.getImgMarkup(
                  index,
                  src,
                  altAttr,
                  srcset,
                  sizes,
                  currentGalleryItem.sources
                )
              );
              this.startLoadClock(index, $currentSlide);
            }
            if (this.getSlideType(currentGalleryItem) === "image" || this.getSlideType(currentGalleryItem) === "video" && poster) {
              this.onLgObjectLoad(
                $currentSlide,
                index,
                delay,
                _speed,
                true,
                false
              );
              this.onSlideObjectLoad(
                $currentSlide,
                !!(videoInfo && videoInfo.html5 && !poster),
                () => {
                  this.loadContentOnFirstSlideLoad(
                    index,
                    $currentSlide,
                    _speed
                  );
                },
                () => {
                  this.loadContentOnFirstSlideLoad(
                    index,
                    $currentSlide,
                    _speed
                  );
                }
              );
            }
          });
        }
      }
      $currentSlide.addClass("lg-loaded");
      if (!this.isFirstSlideWithZoomAnimation() || this.getSlideType(currentGalleryItem) === "video" && !poster) {
        this.onLgObjectLoad(
          $currentSlide,
          index,
          delay,
          _speed,
          isFirstSlide,
          !!(videoInfo && videoInfo.html5 && !poster)
        );
      }
      if ((!this.zoomFromOrigin || !this.currentImageSize) && $currentSlide.hasClass("lg-complete_") && !this.lGalleryOn) {
        setTimeout(() => {
          $currentSlide.addClass("lg-complete");
        }, this.settings.backdropDuration);
      }
      this.lGalleryOn = true;
      if (rec === true) {
        if (!$currentSlide.hasClass("lg-complete_")) {
          $currentSlide.find(".lg-object").first().on("load.lg error.lg", () => {
            this.preload(index);
          });
        } else {
          this.preload(index);
        }
      }
    }
    /**
     * @desc Remove dummy image content and load next slides
     * Called only for the first time if zoomFromOrigin animation is enabled
     * @param index
     * @param $currentSlide
     * @param speed
     */
    loadContentOnFirstSlideLoad(index, $currentSlide, speed) {
      setTimeout(() => {
        $currentSlide.find(".lg-dummy-img").remove();
        $currentSlide.removeClass("lg-first-slide");
        this.outer.removeClass("lg-first-slide-loading");
        this.isDummyImageRemoved = true;
        this.preload(index);
      }, speed + 300);
    }
    getItemsToBeInsertedToDom(index, prevIndex, numberOfItems = 0) {
      const itemsToBeInsertedToDom = [];
      let possibleNumberOfItems = Math.max(numberOfItems, 3);
      possibleNumberOfItems = Math.min(
        possibleNumberOfItems,
        this.galleryItems.length
      );
      const prevIndexItem = `lg-item-${this.lgId}-${prevIndex}`;
      if (this.galleryItems.length <= 3) {
        this.galleryItems.forEach((_element, index2) => {
          itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${index2}`);
        });
        return itemsToBeInsertedToDom;
      }
      if (index < (this.galleryItems.length - 1) / 2) {
        for (let idx = index; idx > index - possibleNumberOfItems / 2 && idx >= 0; idx--) {
          itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${idx}`);
        }
        const numberOfExistingItems = itemsToBeInsertedToDom.length;
        for (let idx = 0; idx < possibleNumberOfItems - numberOfExistingItems; idx++) {
          itemsToBeInsertedToDom.push(
            `lg-item-${this.lgId}-${index + idx + 1}`
          );
        }
      } else {
        for (let idx = index; idx <= this.galleryItems.length - 1 && idx < index + possibleNumberOfItems / 2; idx++) {
          itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${idx}`);
        }
        const numberOfExistingItems = itemsToBeInsertedToDom.length;
        for (let idx = 0; idx < possibleNumberOfItems - numberOfExistingItems; idx++) {
          itemsToBeInsertedToDom.push(
            `lg-item-${this.lgId}-${index - idx - 1}`
          );
        }
      }
      if (this.settings.loop) {
        if (index === this.galleryItems.length - 1) {
          itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${0}`);
        } else if (index === 0) {
          itemsToBeInsertedToDom.push(
            `lg-item-${this.lgId}-${this.galleryItems.length - 1}`
          );
        }
      }
      if (itemsToBeInsertedToDom.indexOf(prevIndexItem) === -1) {
        itemsToBeInsertedToDom.push(`lg-item-${this.lgId}-${prevIndex}`);
      }
      return itemsToBeInsertedToDom;
    }
    organizeSlideItems(index, prevIndex) {
      var _a, _b;
      const itemsToBeInsertedToDom = this.getItemsToBeInsertedToDom(
        index,
        prevIndex,
        (_b = (_a = this.settings.virtualization) == null ? void 0 : _a.slides) != null ? _b : this.settings.numberOfSlideItemsInDom
      );
      itemsToBeInsertedToDom.forEach((item) => {
        if (this.currentItemsInDom.indexOf(item) === -1) {
          this.$inner.append(`<div id="${item}" class="lg-item"></div>`);
        }
      });
      this.currentItemsInDom.forEach((item) => {
        if (itemsToBeInsertedToDom.indexOf(item) === -1) {
          $LG(`#${item}`).remove();
        }
      });
      return itemsToBeInsertedToDom;
    }
    /**
     * Get previous index of the slide
     */
    getPreviousSlideIndex() {
      let prevIndex = 0;
      try {
        const currentItemId = this.outer.find(".lg-current").first().attr("id");
        prevIndex = parseInt(currentItemId.split("-")[3]) || 0;
      } catch (error) {
        prevIndex = 0;
      }
      return prevIndex;
    }
    setDownloadValue(index) {
      if (this.settings.download) {
        const currentGalleryItem = this.galleryItems[index];
        const hideDownloadBtn = currentGalleryItem.downloadUrl === false || currentGalleryItem.downloadUrl === "false";
        if (hideDownloadBtn) {
          this.outer.addClass("lg-hide-download");
        } else {
          const $download = this.getElementById("lg-download");
          this.outer.removeClass("lg-hide-download");
          $download.attr(
            "href",
            currentGalleryItem.downloadUrl || currentGalleryItem.src
          );
          if (currentGalleryItem.download) {
            $download.attr("download", currentGalleryItem.download);
          }
        }
      }
    }
    makeSlideAnimation(direction, currentSlideItem, previousSlideItem) {
      if (this.lGalleryOn) {
        previousSlideItem.addClass("lg-slide-progress");
      }
      setTimeout(
        () => {
          this.outer.addClass("lg-no-trans");
          this.outer.find(".lg-item").removeClass("lg-prev-slide lg-next-slide");
          if (direction === "prev") {
            currentSlideItem.addClass("lg-prev-slide");
            previousSlideItem.addClass("lg-next-slide");
          } else {
            currentSlideItem.addClass("lg-next-slide");
            previousSlideItem.addClass("lg-prev-slide");
          }
          setTimeout(() => {
            this.outer.find(".lg-item").removeClass("lg-current");
            currentSlideItem.addClass("lg-current");
            this.outer.removeClass("lg-no-trans");
          }, 50);
        },
        this.lGalleryOn ? this.settings.slideDelay : 0
      );
    }
    /**
     * Goto a specific slide.
     * @param {Number} index - index of the slide
     * @param {Boolean} fromTouch - true if slide function called via touch event or mouse drag
     * @param {Boolean} fromThumb - true if slide function called via thumbnail click
     * @param {String} direction - Direction of the slide(next/prev)
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  // to go to 3rd slide
     *  plugin.slide(2);
     *
     */
    slide(index, fromTouch, fromThumb, direction) {
      const prevIndex = this.getPreviousSlideIndex();
      this.currentItemsInDom = this.organizeSlideItems(index, prevIndex);
      if (this.lGalleryOn && prevIndex === index) {
        return;
      }
      const numberOfGalleryItems = this.galleryItems.length;
      if (this.lgBusy && this.flight && !fromTouch) {
        this.retargetFlight(index);
        return;
      }
      if (!this.lgBusy) {
        if (!direction) {
          if (index < prevIndex) {
            direction = "prev";
          } else if (index > prevIndex) {
            direction = "next";
          }
        }
        if (!fromTouch && this.lGalleryOn && direction && this.canFly()) {
          this.flyToSlide(index, prevIndex, direction, !!fromThumb);
          return;
        }
        this.commitSlide(index, prevIndex, !!fromTouch, !!fromThumb);
        const currentSlideItem = this.getSlideItem(index);
        const previousSlideItem = this.getSlideItem(prevIndex);
        this.lgBusy = true;
        this.endRefit();
        clearTimeout(this.hideBarTimeout);
        if (!fromTouch) {
          this.makeSlideAnimation(
            direction,
            currentSlideItem,
            previousSlideItem
          );
        } else {
          this.outer.find(".lg-item").removeClass("lg-prev-slide lg-current lg-next-slide");
          let touchPrev;
          let touchNext;
          if (numberOfGalleryItems > 2) {
            touchPrev = index - 1;
            touchNext = index + 1;
            if (index === 0 && prevIndex === numberOfGalleryItems - 1) {
              touchNext = 0;
              touchPrev = numberOfGalleryItems - 1;
            } else if (index === numberOfGalleryItems - 1 && prevIndex === 0) {
              touchNext = 0;
              touchPrev = numberOfGalleryItems - 1;
            }
          } else {
            touchPrev = 0;
            touchNext = 1;
          }
          if (direction === "prev") {
            this.getSlideItem(touchNext).addClass("lg-next-slide");
          } else {
            this.getSlideItem(touchPrev).addClass("lg-prev-slide");
          }
          currentSlideItem.addClass("lg-current");
        }
        if (!this.lGalleryOn) {
          this.loadContent(index, true);
        } else {
          setTimeout(() => {
            this.loadContent(index, true);
            if (this.settings.appendSubHtmlTo !== ".lg-item" && this.captionIndex !== index) {
              this.addHtml(index);
            }
          }, this.settings.speed + 50 + (fromTouch ? 0 : this.settings.slideDelay));
        }
        setTimeout(() => {
          this.lgBusy = false;
          previousSlideItem.removeClass("lg-slide-progress");
          this.recordImageRest();
          this.LGel.trigger(lGEvents.afterSlide, {
            prevIndex,
            index,
            fromTouch,
            fromThumb
          });
        }, (this.lGalleryOn ? this.settings.speed + 100 : 100) + (fromTouch ? 0 : this.settings.slideDelay));
      }
      this.index = index;
    }
    /** The position engine, created on the current slide and kept while open. */
    engine() {
      if (!this.position) {
        this.position = createPosition({
          index: this.index,
          speed: this.settings.speed,
          motion: this.settings.motion
        });
      }
      return this.position;
    }
    /**
     * Modes whose geometry the table knows fly on the engine; a custom
     * transition keeps the class path and its CSS transitions.
     */
    canFly() {
      const mode = this.settings.mode;
      return this.settings.speed > 0 && (mode === "lg-slide" || getDragMode(mode) === mode);
    }
    /**
     * Everything that commits with the index: counter, announcer, slide
     * type, download, fitted size, the video box, beforeSlide, arrows.
     * A class-driven navigation runs it at press time, a flight at the
     * midpoint.
     */
    commitSlide(index, prevIndex, fromTouch, fromThumb) {
      if (this.settings.counter) {
        this.updateCurrentCounter(index);
      }
      this.announceSlide(index);
      const currentGalleryItem = this.galleryItems[index];
      const videoInfo = currentGalleryItem.__slideVideoInfo;
      this.outer.attr(
        "data-lg-slide-type",
        this.getSlideType(currentGalleryItem)
      );
      this.setDownloadValue(index);
      this.updateCurrentImageSize(index);
      if (videoInfo) {
        const { top, bottom } = this.mediaContainerPosition;
        const videoSize = utils.getSize(
          this.items[index],
          this.outer,
          top + bottom,
          videoInfo && this.settings.videoMaxSize,
          this.galleryItems[index].lgSize
        );
        this.resizeVideoSlide(index, videoSize);
      }
      this.LGel.trigger(lGEvents.beforeSlide, {
        prevIndex,
        index,
        fromTouch,
        fromThumb
      });
      this.arrowDisable(index);
    }
    /**
     * One frame of the slide trio at `offset` slide units from rest, in
     * the mode's own geometry (see `getSlideFrame`). Inline opacity is
     * what keeps a crossfade mode's hidden neighbour hidden while
     * lg-dragging has the transitions off.
     */
    applySlideFrame($current, $prev, $next, offset, width) {
      const frame = getSlideFrame(
        getDragMode(this.settings.mode),
        offset,
        width,
        this.getDirection(),
        this.settings.motion
      );
      if (this.outer.hasClass("lg-zoomed")) {
        frame.current.inner = void 0;
      }
      writeSlideStyle($current.get(), frame.current);
      writeSlideStyle($prev.get(), frame.prev);
      writeSlideStyle($next.get(), frame.next);
    }
    /**
     * Fly from `prevIndex` to `index` on the position engine: the
     * arriving slide takes the side it comes from, the engine springs
     * one slide in that direction, every frame writes the trio, the
     * index commits when the position crosses the midpoint, and the
     * classes land at rest.
     */
    flyToSlide(index, prevIndex, direction, fromThumb, seed) {
      this.stopSlideSpring();
      this.lgBusy = true;
      this.endRefit();
      clearTimeout(this.hideBarTimeout);
      this.index = prevIndex;
      const $outgoing = this.getSlideItem(prevIndex);
      const $arriving = this.getSlideItem(index);
      this.outer.find(".lg-item").removeClass("lg-prev-slide lg-next-slide");
      $arriving.addClass(
        direction === "next" ? "lg-next-slide" : "lg-prev-slide"
      );
      this.loadContent(index, true);
      const $prev = this.outer.find(".lg-prev-slide").first();
      const $next = this.outer.find(".lg-next-slide").first();
      const width = $outgoing.get().offsetWidth;
      this.outer.addClass("lg-dragging");
      const engine = this.engine();
      const toward = direction === "next" ? 1 : -1;
      engine.jump(prevIndex);
      if (seed) {
        engine.grab();
        engine.move(prevIndex + seed.offset);
        engine.release(prevIndex + toward, seed.velocity);
      } else {
        engine.navigate(prevIndex + toward);
      }
      this.flight = {
        from: prevIndex,
        base: prevIndex,
        to: index,
        direction,
        fromThumb,
        $outgoing,
        $prev,
        $next,
        width,
        committedFrom: null,
        held: false,
        heldAt: 0,
        heading: "to"
      };
      this.applySlideFrame(
        $outgoing,
        $prev,
        $next,
        seed ? seed.offset : 0,
        width
      );
      this.startFlightRunner();
    }
    /**
     * Run the flight from the engine's state: the pure frame goes to
     * the compositor (see the spring runner), the engine's steps carry
     * the midpoint commit and the caption swap.
     */
    startFlightRunner() {
      const flight = this.flight;
      this.cancelFlight = runPositionFlight(
        this.engine(),
        (step) => this.onFlightStep(step),
        () => this.settleFlight(),
        {
          elements: [
            flight.$outgoing.get(),
            flight.$prev.get(),
            flight.$next.get(),
            this.captionEl(),
            ...innerWraps(getDragMode(this.settings.mode), [
              flight.$outgoing.get(),
              flight.$prev.get(),
              flight.$next.get()
            ])
          ],
          render: (position) => this.renderFlight(position)
        }
      );
    }
    /** The real slide the engine's whole number means during a flight. */
    realIndexAt(virtual) {
      const flight = this.flight;
      return virtual === flight.base ? flight.from : flight.to;
    }
    /** One frame of the flight's trio and caption: styles only. */
    renderFlight(position) {
      const flight = this.flight;
      if (!flight) {
        return;
      }
      this.applySlideFrame(
        flight.$outgoing,
        flight.$prev,
        flight.$next,
        position - flight.base,
        flight.width
      );
      this.applyCaptionStyle(position - flight.base);
    }
    /** What a flight step changes besides styles: the caption, the index. */
    onFlightStep(step) {
      const flight = this.flight;
      if (!flight) {
        return;
      }
      this.syncCaption(
        flight.from,
        flight.to,
        step.state.position - flight.base
      );
      if (step.committed !== null) {
        this.commitFlightIndex(step.committed);
      }
      this.notifyPosition(
        flight.from,
        flight.to,
        step.state.position - flight.base,
        "flight"
      );
    }
    /** The engine crossed a midpoint: the real slide it means commits. */
    commitFlightIndex(virtual) {
      const flight = this.flight;
      const real = this.realIndexAt(virtual);
      if (real === this.index) {
        return;
      }
      const prevIndex = this.index;
      this.index = real;
      flight.committedFrom = prevIndex;
      this.commitSlide(real, prevIndex, false, flight.fromThumb);
    }
    /**
     * The finger lands on a flight: the spring stops where it is, the
     * trio keeps its frame and its classes, and the drag goes on from
     * the fractional position. Nothing jumps, nothing is handed back.
     */
    catchFlight() {
      var _a;
      const flight = this.flight;
      (_a = this.cancelFlight) == null ? void 0 : _a.call(this);
      this.cancelFlight = void 0;
      const engine = this.engine();
      flight.heading = engine.state.target === flight.base ? "from" : "to";
      engine.grab();
      flight.held = true;
      flight.heldAt = engine.state.position;
    }
    /**
     * A held flight follows the finger from where it was caught. Only
     * the pair is on screen, so past either of them the drag meets the
     * wall. The index commits by the midpoint rule as it would in
     * flight: a drag back across it after a commit navigates back.
     */
    moveCaughtFlight(distanceX) {
      const flight = this.flight;
      const engine = this.engine();
      const toward = flight.direction === "next" ? 1 : -1;
      const lo = Math.min(flight.base, flight.base + toward);
      const hi = Math.max(flight.base, flight.base + toward);
      let position = flight.heldAt + this.slideOffset(distanceX, flight.width);
      if (position < lo) {
        position = lo - getRubberBand(lo - position, 1);
      } else if (position > hi) {
        position = hi + getRubberBand(position - hi, 1);
      }
      const before = engine.state.index;
      engine.move(position);
      if (engine.state.index !== before) {
        this.commitFlightIndex(engine.state.index);
      }
      this.renderFlight(position);
      this.syncCaption(flight.from, flight.to, position - flight.base);
      this.notifyPosition(
        flight.from,
        flight.to,
        position - flight.base,
        "drag"
      );
    }
    /**
     * The finger lets go of a held flight: momentum decides between the
     * pair as a swipe does (a throw that would carry the position past
     * the midpoint lands on the far slide), and the release spring flies
     * it there. Once the far slide is the one on screen, a swipe of the
     * finger's own in the flight's direction goes on to the slide beyond
     * (see getCaughtReleaseVerdict and flyOnward).
     */
    releaseCaughtFlight(velocityX, deltaX) {
      const flight = this.flight;
      const engine = this.engine();
      const toward = flight.direction === "next" ? 1 : -1;
      const velocity = this.slideVelocity(velocityX, flight.width);
      const travel = (engine.state.position - flight.base) * toward;
      const verdict = getCaughtReleaseVerdict({
        heading: flight.heading,
        projectedTravel: travel + project(velocity) * toward,
        swipe: getSwipeReleaseVerdict({
          deltaX,
          velocityX,
          threshold: this.settings.swipeThreshold,
          flickVelocity: this.settings.flickVelocity,
          viewportWidth: this.outer.get().offsetWidth,
          direction: this.getDirection()
        }),
        direction: flight.direction
      });
      flight.held = false;
      if (verdict === "beyond" && this.flyOnward(velocity, "to")) {
        return;
      }
      if (verdict === "behind" && this.flyOnward(velocity, "from")) {
        return;
      }
      engine.release(
        verdict === "back" || verdict === "behind" ? flight.base : flight.base + toward,
        velocity
      );
      this.startFlightRunner();
    }
    /**
     * The finger swiped on past one end of a held flight's pair: the
     * flight lands on that slide, now, and a new one leaves at once for
     * the slide past it, from the finger's offset with its velocity, so a
     * second swipe during the first's spring reaches the next slide
     * instead of the wall at the end of the pair, and a swipe back during
     * a flight sent back goes behind the slide it left. False at the
     * gallery's end, where the flight lands as usual.
     */
    flyOnward(velocity, end) {
      const flight = this.flight;
      const toward = flight.direction === "next" ? 1 : -1;
      const direction = end === "to" ? flight.direction : flight.direction === "next" ? "prev" : "next";
      const landed = end === "to" ? flight.to : flight.from;
      const target = resolveSwipeTarget(
        direction,
        landed,
        this.galleryItems.length,
        this.settings.loop
      );
      if (target === null) {
        return false;
      }
      const engine = this.engine();
      const virtual = end === "to" ? flight.base + toward : flight.base;
      const offset = engine.state.position - virtual;
      engine.jump(virtual);
      this.settleFlight();
      this.flyToSlide(target, landed, direction, false, {
        offset,
        velocity
      });
      return true;
    }
    /**
     * The caption bar reads the navigation's travel (slide units from
     * the slide it leaves): the caption on screen fades out to the
     * midpoint, where the arriving slide's caption takes its place and
     * fades in as it rises. Captions inside the slide ride their slide.
     */
    /**
     * The caption bar outside the slides (none when captions ride the
     * slide), looked up once per gesture: the style writer runs per
     * frame, and seventy times in a row when a release is sampled.
     */
    captionEl() {
      var _a;
      if (this.settings.appendSubHtmlTo === ".lg-item") {
        return null;
      }
      if (this.captionBar === void 0) {
        this.captionBar = (_a = this.outer.find(".lg-sub-html").get()) != null ? _a : null;
      }
      return this.captionBar;
    }
    /** The caption's text follows the travel: it swaps at the midpoint. */
    syncCaption(from, to, travel) {
      if (this.settings.appendSubHtmlTo === ".lg-item") {
        return;
      }
      const shown = Math.abs(travel) < 0.5 ? from : to;
      if (shown !== this.captionIndex) {
        this.addHtml(shown);
      }
    }
    /** The caption's frame at `travel`: styles only. */
    applyCaptionStyle(travel) {
      const el = this.captionEl();
      if (!el) {
        return;
      }
      const frame = getCaptionFrame(travel, this.settings.motion);
      el.style.transitionProperty = "none";
      el.style.opacity = String(frame.opacity);
      el.style.transform = frame.y ? `translate3d(0, ${frame.y}px, 0)` : "";
    }
    /** The travel a plain drag's caption reads: 0 past an edge with nothing there. */
    dragCaptionTravel(base, offset) {
      const to = offset === 0 ? null : resolveSwipeTarget(
        offset > 0 ? "next" : "prev",
        base,
        this.galleryItems.length,
        this.settings.loop
      );
      return { to: to != null ? to : base, travel: to === null ? 0 : offset };
    }
    /** The caption of a plain drag: toward the neighbour the finger reveals. */
    dragCaption(base, offset) {
      const { to, travel } = this.dragCaptionTravel(base, offset);
      this.syncCaption(base, to, travel);
      this.applyCaptionStyle(travel);
      this.notifyPosition(base, to, travel, "drag");
    }
    clearCaptionFrame() {
      const el = this.captionEl();
      this.captionBar = void 0;
      if (!el) {
        return;
      }
      el.style.opacity = "";
      el.style.transform = "";
      el.style.transitionProperty = "";
    }
    /**
     * A press during a flight: back to the slide it left, or on to the
     * one it is heading for. Any other target waits; nothing stacks.
     */
    retargetFlight(index) {
      const flight = this.flight;
      if (!flight) {
        return;
      }
      const engine = this.engine();
      if (index === flight.from) {
        engine.navigate(flight.base);
      } else if (index === flight.to) {
        engine.navigate(
          flight.base + (flight.direction === "next" ? 1 : -1)
        );
      }
    }
    /** The flight rests: classes land, inline styles clear, afterSlide. */
    settleFlight() {
      const flight = this.flight;
      if (!flight) {
        return;
      }
      const landed = this.realIndexAt(
        Math.round(this.engine().state.position)
      );
      if (landed !== this.index) {
        const prevIndex = this.index;
        this.index = landed;
        flight.committedFrom = prevIndex;
        this.commitSlide(landed, prevIndex, false, flight.fromThumb);
      }
      this.flight = void 0;
      this.cancelFlight = void 0;
      const other = landed === flight.to ? flight.from : flight.to;
      const otherSide = landed === flight.to ? flight.direction === "next" ? "lg-prev-slide" : "lg-next-slide" : flight.direction === "next" ? "lg-next-slide" : "lg-prev-slide";
      this.outer.find(".lg-item").removeClass("lg-prev-slide lg-current lg-next-slide");
      this.getSlideItem(other).addClass(otherSide);
      this.getSlideItem(landed).addClass("lg-current");
      this.endDragVisuals();
      this.lgBusy = false;
      this.recordImageRest();
      if (flight.committedFrom !== null) {
        this.loadContent(landed, true);
        if (this.settings.appendSubHtmlTo !== ".lg-item" && this.captionIndex !== landed) {
          this.addHtml(landed);
        }
        this.LGel.trigger(lGEvents.afterSlide, {
          prevIndex: flight.committedFrom,
          index: landed,
          fromTouch: false,
          fromThumb: flight.fromThumb
        });
      }
    }
    updateCurrentCounter(index) {
      this.getElementById("lg-counter-current").find(".lg-counter-text").html(index + 1 + " ");
      if (!this.travel) {
        this.renderCounterRoll({ numbers: [index], offset: 0 });
      }
    }
    /**
     * Plain-text caption of a slide for the aria-live announcer. Resolves
     * the same sources addHtml uses (inline subHtml markup or a selector)
     * and strips the markup down to readable text. Remote captions
     * (subHtmlUrl) are skipped, announcing can't wait on a fetch.
     */
    getSlideCaptionText(index) {
      const currentGalleryItem = this.galleryItems[index];
      if (!currentGalleryItem || currentGalleryItem.subHtmlUrl) {
        return "";
      }
      let subHtml = currentGalleryItem.subHtml || "";
      const firstLetter = subHtml.substring(0, 1);
      if (firstLetter === "." || firstLetter === "#") {
        try {
          if (this.settings.subHtmlSelectorRelative && !this.settings.dynamic) {
            subHtml = $LG(this.items).eq(index).find(subHtml).first().html();
          } else {
            subHtml = $LG(subHtml).first().html();
          }
        } catch (error) {
          subHtml = "";
        }
      }
      if (!subHtml) {
        return "";
      }
      const container = document.createElement("div");
      container.innerHTML = subHtml;
      return container.textContent || "";
    }
    /**
     * Update the polite live region with the shown slide's position and
     * caption ("Image X of Y, caption"). The single announcement source,
     * counter and caption bar are not live regions while this is enabled.
     */
    announceSlide(index) {
      if (!this.settings.ariaAnnouncements) {
        return;
      }
      const announcer = this.getElementById("lg-announcer").get();
      if (!announcer) {
        return;
      }
      announcer.textContent = formatSlideAnnouncement({
        template: this.settings.strings["slideAnnouncement"],
        index: index + 1,
        total: this.galleryItems.length,
        caption: this.getSlideCaptionText(index)
      });
    }
    updateCounterTotal() {
      this.getElementById("lg-counter-all").html(
        this.galleryItems.length + ""
      );
      this.sizeCounter();
    }
    getSlideType(item) {
      if (item.__slideVideoInfo) {
        return "video";
      } else if (item.iframe) {
        return "iframe";
      } else {
        return "image";
      }
    }
    /** Stop a running release spring; visuals stay at the live frame. */
    stopSlideSpring() {
      var _a;
      if (this.cancelSlideSpring) {
        this.cancelSlideSpring();
        this.cancelSlideSpring = void 0;
      }
      this.releaseSpring = void 0;
      if (this.flight) {
        (_a = this.cancelFlight) == null ? void 0 : _a.call(this);
        this.cancelFlight = void 0;
        this.settleFlight();
      }
    }
    touchMove(startCoords, endCoords, e) {
      var _a, _b;
      const distanceX = endCoords.pageX - startCoords.pageX;
      const distanceY = endCoords.pageY - startCoords.pageY;
      this.swipeSamples = pushVelocitySample(this.swipeSamples, {
        x: endCoords.pageX,
        y: endCoords.pageY,
        t: Date.now()
      });
      this.swipeDirection = ((_a = this.flight) == null ? void 0 : _a.held) ? "horizontal" : getSwipeAxis(distanceX, distanceY, this.swipeDirection);
      if (!this.swipeDirection) {
        return;
      }
      const $currentSlide = this.getSlideItem(this.index);
      if (this.swipeDirection === "horizontal") {
        e == null ? void 0 : e.preventDefault();
        this.outer.addClass("lg-dragging");
        if (hasInnerFrame(getDragMode(this.settings.mode))) {
          this.endRefit();
        }
        if ((_b = this.flight) == null ? void 0 : _b.held) {
          this.moveCaughtFlight(distanceX);
          return;
        }
        const width = $currentSlide.get().offsetWidth;
        const rendered = this.getEdgeDragDelta(distanceX, width);
        this.applyDragFrame(
          $currentSlide,
          this.outer.find(".lg-prev-slide").first(),
          this.outer.find(".lg-next-slide").first(),
          rendered,
          width
        );
        const offset = this.slideOffset(rendered, width);
        this.engine().move(this.dragBase + offset);
        this.dragCaption(this.dragBase, offset);
      } else if (this.swipeDirection === "vertical") {
        if (this.settings.swipeToClose) {
          e == null ? void 0 : e.preventDefault();
          this.$container.addClass("lg-dragging-vertical");
          const effects = getCloseDragEffects(
            distanceX,
            distanceY,
            window.innerWidth,
            window.innerHeight
          );
          this.closeDragPose = {
            x: effects.x,
            y: effects.y,
            scale: effects.scale
          };
          this.$backdrop.css("opacity", effects.backdropOpacity);
          $currentSlide.css("transform", effects.transform);
          if (effects.hideUi) {
            this.outer.addClass("lg-hide-items").removeClass("lg-components-open");
          }
        }
      }
    }
    /**
     * The horizontal delta as rendered: the edge wall, with the slide
     * width as its limit, when the drag points past the first/last
     * slide with nothing there (loop counts).
     */
    getEdgeDragDelta(distanceX, slideWidth) {
      const count = this.galleryItems.length;
      return getEdgeFrictionedDelta(
        distanceX,
        resolveSwipeTarget(
          "prev",
          this.index,
          count,
          this.settings.loop
        ) !== null,
        resolveSwipeTarget(
          "next",
          this.index,
          count,
          this.settings.loop
        ) !== null,
        this.getDirection(),
        slideWidth
      );
    }
    /** Resolved reading direction ('auto' is resolved at init). */
    getDirection() {
      return this.settings.direction === "rtl" ? "rtl" : "ltr";
    }
    /**
     * Spring the dragged slides back to rest, seeded with the release
     * velocity. Returns false (no spring) for sub-pixel drags.
     */
    springSlidesBack(deltaX, velocityX) {
      if (Math.abs(deltaX) < 1) {
        return false;
      }
      const $currentSlide = this.getSlideItem(this.index);
      const $prev = this.outer.find(".lg-prev-slide").first();
      const $next = this.outer.find(".lg-next-slide").first();
      const width = $currentSlide.get().offsetWidth;
      this.stopSlideSpring();
      const engine = this.engine();
      engine.move(this.dragBase + this.slideOffset(deltaX, width));
      engine.release(this.dragBase, this.slideVelocity(velocityX, width));
      const base = this.dragBase;
      const offset = engine.state.position - base;
      this.releaseSpring = {
        base,
        to: this.dragCaptionTravel(base, offset).to,
        direction: offset > 0 ? "next" : "prev",
        $current: $currentSlide,
        $prev,
        $next,
        width
      };
      this.cancelSlideSpring = runPositionFlight(
        engine,
        (step) => {
          const { to, travel } = this.dragCaptionTravel(
            base,
            step.state.position - base
          );
          this.syncCaption(base, to, travel);
          this.notifyPosition(base, to, travel, "flight");
        },
        () => {
          this.cancelSlideSpring = void 0;
          this.releaseSpring = void 0;
          this.endDragVisuals();
        },
        {
          elements: [
            $currentSlide.get(),
            $prev.get(),
            $next.get(),
            this.captionEl(),
            ...innerWraps(getDragMode(this.settings.mode), [
              $currentSlide.get(),
              $prev.get(),
              $next.get()
            ])
          ],
          render: (position) => {
            this.applySlideFrame(
              $currentSlide,
              $prev,
              $next,
              position - base,
              width
            );
            this.applyCaptionStyle(
              this.dragCaptionTravel(base, position - base).travel
            );
          }
        }
      );
      return true;
    }
    /** A finger delta (px) as slide units: one slide is the commit distance. */
    slideOffset(deltaX, width) {
      const commit = getDragCommitDistance(
        getDragMode(this.settings.mode),
        width
      );
      if (!commit) {
        return 0;
      }
      return -deltaX * (this.getDirection() === "rtl" ? -1 : 1) / commit;
    }
    /** A finger velocity (px/ms) as slide units per ms. */
    slideVelocity(velocityX, width) {
      return this.slideOffset(velocityX, width);
    }
    /**
     * Write one gesture frame to the current slide and its neighbors:
     * transform and opacity in the mode's drag geometry (see
     * `getDragFrame`). Inline opacity is what keeps a crossfade mode's
     * hidden neighbor hidden while lg-dragging has the transitions off.
     */
    applyDragFrame($current, $prev, $next, deltaX, width) {
      const frame = getDragFrame(
        getDragMode(this.settings.mode),
        deltaX,
        width,
        this.getDirection(),
        this.settings.motion
      );
      if (this.outer.hasClass("lg-zoomed")) {
        frame.current.inner = void 0;
      }
      writeSlideStyle($current.get(), frame.current);
      writeSlideStyle($prev.get(), frame.prev);
      writeSlideStyle($next.get(), frame.next);
    }
    /**
     * Carry the release velocity into a gesture navigation: navigate
     * immediately (events, counter and busy-lock on time; fromTouch
     * classes flip underneath, inline transforms keep the visuals),
     * then spring the same drag geometry until the arriving slide lands
     * at rest. Falls back to a snap-back when navigation declines
     * (busy, or an edge without loop, the 2.x end animation plays).
     */
    springSlideNavigation(verdict, deltaX, velocityX) {
      const $current = this.getSlideItem(this.index);
      const $prev = this.outer.find(".lg-prev-slide").first();
      const $next = this.outer.find(".lg-next-slide").first();
      const width = $current.get().offsetWidth;
      if (!width) {
        return false;
      }
      const prevIndex = this.index;
      if (verdict === "next") {
        this.goToNextSlide(true);
      } else {
        this.goToPrevSlide(true);
      }
      if (this.index === prevIndex) {
        return this.springSlidesBack(deltaX, velocityX);
      }
      this.stopSlideSpring();
      const engine = this.engine();
      const base = this.dragBase;
      engine.move(base + this.slideOffset(deltaX, width));
      engine.release(
        base + (verdict === "next" ? 1 : -1),
        this.slideVelocity(velocityX, width)
      );
      this.releaseSpring = {
        base,
        to: this.index,
        direction: verdict,
        $current,
        $prev,
        $next,
        width
      };
      this.cancelSlideSpring = runPositionFlight(
        engine,
        (step) => {
          const { to, travel } = this.dragCaptionTravel(
            base,
            step.state.position - base
          );
          this.syncCaption(base, to, travel);
          this.notifyPosition(base, to, travel, "flight");
        },
        () => {
          this.cancelSlideSpring = void 0;
          this.releaseSpring = void 0;
          this.endDragVisuals();
        },
        {
          elements: [
            $current.get(),
            $prev.get(),
            $next.get(),
            this.captionEl(),
            ...innerWraps(getDragMode(this.settings.mode), [
              $current.get(),
              $prev.get(),
              $next.get()
            ])
          ],
          render: (position) => {
            this.applySlideFrame(
              $current,
              $prev,
              $next,
              position - base,
              width
            );
            this.applyCaptionStyle(
              this.dragCaptionTravel(base, position - base).travel
            );
          }
        }
      );
      return true;
    }
    /**
     * Hand the slides back to CSS after a gesture. The inline transforms
     * go first, while lg-dragging still pins transition-duration to 0s,
     * so the snap from the released position to the slide's resting
     * place lands in a single frame. Dropping the class first animates
     * that snap instead, and the outgoing slide is seen travelling back
     * toward the centre while its fade is still running.
     */
    /**
     * The end bump: a navigation asked for past the first or last slide
     * (no loop) kicks the current slide with a velocity impulse on the
     * bounce spring and hands it back at rest. Transform only, on the
     * current slide alone, and a pointer down interrupts it like any
     * slide spring.
     */
    bumpEdge(side) {
      const $current = this.getSlideItem(this.index);
      const current = $current.get();
      if (!current) {
        return;
      }
      this.stopSlideSpring();
      this.outer.addClass("lg-dragging");
      this.cancelSlideSpring = runSprings(
        [
          __spreadProps(__spreadValues({}, MOTION_SPRINGS.bounce), {
            from: 0,
            velocity: getEndBumpVelocity(side, this.getDirection()),
            target: 0
          })
        ],
        ([x]) => {
          $current.css("transform", `translate3d(${x}px, 0px, 0px)`);
        },
        () => {
          this.cancelSlideSpring = void 0;
          $current.css("transform", "");
          void this.outer.get().offsetHeight;
          this.outer.removeClass("lg-dragging");
        },
        { elements: [current] }
      );
    }
    /**
     * The swipe-to-close flight: x, y and scale on the exit springs,
     * seeded with the release velocity and aimed at the thumbnail's
     * pose. The backdrop reads the flight's progress, so the two share
     * one clock; with no thumbnail the slide keeps going along the
     * throw and fades with its progress.
     */
    flyClose(pose, velocity, target, imageSize, boxes = []) {
      var _a;
      const $slide = this.getSlideItem(this.index);
      const slide = $slide.get();
      const backdrop = this.$backdrop.get();
      const backdropStart = parseFloat(backdrop.style.opacity);
      const backdropFrom = Number.isFinite(backdropStart) ? backdropStart : 1;
      const { tracks: slideTracks, fade } = getCloseFlightTracks({
        from: pose,
        velocity,
        target: target != null ? target : null,
        viewportHeight: window.innerHeight
      });
      const boxEls = boxes.map((box) => box.el);
      const tracks = [
        ...slideTracks,
        ...getBoxFlightTracks(
          boxes,
          MOTION_SPRINGS.flightOut,
          MOTION_SPRINGS.flightOutY
        )
      ];
      this.closeFlightBoxes = boxEls;
      this.holdFlightBoxes(boxEls);
      const scaleTrack = tracks[2];
      const shadow = this.mountFlightShadow(
        $slide,
        imageSize != null ? imageSize : this.currentImageSize
      );
      this.$backdrop.css("transition-duration", "0ms");
      const render = (values) => {
        const [x, y, scaleX, scaleY] = values;
        const progress = getFlightProgress(
          scaleX,
          scaleTrack.from,
          scaleTrack.target
        );
        slide.style.transform = `translate3d(${x}px, ${y}px, 0) scale3d(${scaleX}, ${scaleY}, 1)`;
        if (fade) {
          slide.style.opacity = String(1 - progress);
        }
        backdrop.style.opacity = String(backdropFrom * (1 - progress));
        shadow.style.opacity = String(
          getFlightShadowOpacity(progress, true)
        );
        this.writeFlightBoxes(boxEls, values);
      };
      (_a = this.cancelCloseFlight) == null ? void 0 : _a.call(this);
      render(tracks.map((track) => track.from));
      this.cancelCloseFlight = runSprings(
        tracks,
        render,
        () => {
          var _a2;
          this.cancelCloseFlight = void 0;
          (_a2 = this.onCloseFlightDone) == null ? void 0 : _a2.call(this);
        },
        { elements: [slide, backdrop, shadow, ...boxEls] }
      );
    }
    endDragVisuals() {
      this.outer.find(".lg-item").removeAttr("style");
      if (hasInnerFrame(getDragMode(this.settings.mode))) {
        this.outer.find(".lg-item .lg-img-wrap").removeAttr("style");
      }
      this.clearCaptionFrame();
      this.notifyPosition(this.index, this.index, 0, "rest");
      if (getDragMode(this.settings.mode) !== this.settings.mode) {
        this.outer.removeClass("lg-slide");
      }
      void this.outer.get().offsetHeight;
      this.outer.removeClass("lg-dragging");
    }
    /**
     * Spring a non-closing vertical drag back to rest, slide transform
     * and backdrop opacity together, seeded with the release velocity.
     */
    springVerticalRestore(deltaY, velocityY) {
      if (Math.abs(deltaY) < 1) {
        return false;
      }
      const $currentSlide = this.getSlideItem(this.index);
      this.stopSlideSpring();
      this.$container.addClass("lg-dragging-vertical");
      this.cancelSlideSpring = runSprings(
        [
          __spreadProps(__spreadValues({}, getReleaseSpring(
            this.settings.motion,
            this.settings.speed
          )), {
            from: deltaY,
            velocity: velocityY,
            target: 0
          })
        ],
        ([y]) => {
          const effects = getVerticalDragEffects(
            y,
            window.innerWidth,
            window.innerHeight
          );
          this.$backdrop.css("opacity", effects.backdropOpacity);
          $currentSlide.css("transform", effects.transform);
        },
        () => {
          this.cancelSlideSpring = void 0;
          this.$container.removeClass("lg-dragging-vertical");
          this.endDragVisuals();
          this.$backdrop.css("opacity", 1);
        },
        { elements: [$currentSlide.get(), this.$backdrop.get()] }
      );
      return true;
    }
    touchEnd(endCoords, startCoords, event) {
      const releaseVelocity = getWindowedVelocity(
        this.swipeSamples,
        Date.now()
      );
      if (getDragMode(this.settings.mode) !== this.settings.mode) {
        this.outer.addClass("lg-slide");
      }
      setTimeout(() => {
        var _a, _b;
        this.$container.removeClass("lg-dragging-vertical");
        this.outer.removeClass("lg-hide-items").addClass("lg-components-open");
        let triggerClick = true;
        let springing = false;
        if (this.swipeDirection === "horizontal" && ((_a = this.flight) == null ? void 0 : _a.held)) {
          triggerClick = false;
          springing = true;
          this.releaseCaughtFlight(
            releaseVelocity.x,
            endCoords.pageX - startCoords.pageX
          );
        } else if (this.swipeDirection === "horizontal") {
          const verdict = getSwipeReleaseVerdict({
            deltaX: endCoords.pageX - startCoords.pageX,
            velocityX: releaseVelocity.x,
            threshold: this.settings.swipeThreshold,
            flickVelocity: this.settings.flickVelocity,
            viewportWidth: this.outer.get().offsetWidth,
            direction: this.getDirection()
          });
          const renderedDeltaX = this.getEdgeDragDelta(
            endCoords.pageX - startCoords.pageX,
            this.getSlideItem(this.index).get().offsetWidth
          );
          if (verdict === "next" || verdict === "prev") {
            triggerClick = false;
            springing = this.springSlideNavigation(
              verdict,
              renderedDeltaX,
              releaseVelocity.x
            );
          } else {
            springing = this.springSlidesBack(
              renderedDeltaX,
              releaseVelocity.x
            );
          }
        } else if (this.swipeDirection === "vertical") {
          if (shouldCloseOnVerticalDrag(
            endCoords.pageY - startCoords.pageY,
            releaseVelocity.y,
            window.innerHeight,
            {
              closable: this.settings.closable,
              swipeToClose: this.settings.swipeToClose
            }
          )) {
            this.pendingFling = {
              pose: (_b = this.closeDragPose) != null ? _b : {
                x: endCoords.pageX - startCoords.pageX,
                y: endCoords.pageY - startCoords.pageY,
                scale: 1
              },
              velocity: releaseVelocity
            };
            this.closeDragPose = void 0;
            this.closeGallery();
            return;
          }
          this.closeDragPose = void 0;
          if (this.settings.swipeToClose) {
            springing = this.springVerticalRestore(
              endCoords.pageY - startCoords.pageY,
              releaseVelocity.y
            );
          }
        }
        if (!springing) {
          this.endDragVisuals();
          this.$backdrop.css("opacity", 1);
        }
        if (triggerClick && Math.abs(endCoords.pageX - startCoords.pageX) < 5) {
          const target = $LG(event.target);
          if (this.isPosterElement(target)) {
            this.LGel.trigger(lGEvents.posterClick);
          }
        }
        this.swipeDirection = void 0;
      });
      setTimeout(() => {
        if (!this.outer.hasClass("lg-dragging") && getDragMode(this.settings.mode) !== this.settings.mode) {
          this.outer.removeClass("lg-slide");
        }
      }, this.settings.speed + 100);
    }
    /**
     * A second finger landed during a swipe: the swipe stands down. A
     * flight the finger caught goes on from where it held it (as a
     * release without a swipe); a slide it dragged springs home; a
     * vertical drag restores; a finger that never moved leaves the
     * engine at rest. Nothing stays grabbed, busy or dragging.
     */
    standDownSwipe(startCoords, endCoords, moved) {
      var _a;
      if ((_a = this.flight) == null ? void 0 : _a.held) {
        this.releaseCaughtFlight(0, 0);
      } else if (moved && this.swipeDirection) {
        this.$container.removeClass("lg-dragging-vertical");
        this.outer.removeClass("lg-hide-items").addClass("lg-components-open");
        let springing = false;
        if (this.swipeDirection === "horizontal") {
          const width = this.getSlideItem(this.index).get().offsetWidth;
          springing = this.springSlidesBack(
            this.getEdgeDragDelta(
              endCoords.pageX - startCoords.pageX,
              width
            ),
            0
          );
        } else {
          this.closeDragPose = void 0;
          if (this.settings.swipeToClose) {
            springing = this.springVerticalRestore(
              endCoords.pageY - startCoords.pageY,
              0
            );
          }
        }
        if (!springing) {
          this.endDragVisuals();
          this.$backdrop.css("opacity", 1);
        }
      } else if (!this.releaseSpring) {
        this.engine().jump(this.index);
      }
      this.swipeDirection = void 0;
    }
    /**
     * Whether a press lands on the slides. Any slide, not only the
     * current one: during a flight the index has moved on at the midpoint
     * while the finger still meets the outgoing slide. And while a flight
     * or a release spring runs, anywhere on the stage: the gutter between
     * two moving slides passes under the finger for a few frames, and a
     * touch there means the slides as much as one on a photo.
     */
    isSlideTarget(target) {
      var _a;
      const el = target;
      const inner = this.$inner.get();
      if (!el || !inner.contains(el)) {
        return false;
      }
      return !!((_a = el.closest) == null ? void 0 : _a.call(el, ".lg-item")) || !!this.flight || !!this.releaseSpring;
    }
    enableSwipe() {
      let startCoords = {};
      let endCoords = {};
      let isMoved = false;
      let isSwiping = false;
      if (this.settings.enableSwipe) {
        this.$inner.on("touchstart.lg", (e) => {
          this.dragOrSwipeEnabled = true;
          if (isSwiping && e.touches.length === 2) {
            isSwiping = false;
            this.touchAction = void 0;
            this.standDownSwipe(startCoords, endCoords, isMoved);
            isMoved = false;
            return;
          }
          if (this.isSlideTarget(e.target) && !this.outer.hasClass("lg-zoomed") && // Busy means "in flight, catchable": the finger may
          // take a flight or a release spring over; nothing
          // else may stack on it.
          (!this.lgBusy || !!this.flight || !!this.releaseSpring) && e.touches.length === 1) {
            isSwiping = true;
            this.touchAction = "swipe";
            isMoved = false;
            endCoords = {};
            this.beginSlideDrag();
            this.swipeSamples = [
              {
                x: e.touches[0].pageX,
                y: e.touches[0].pageY,
                t: Date.now()
              }
            ];
            startCoords = {
              pageX: e.touches[0].pageX,
              pageY: e.touches[0].pageY
            };
          }
        });
        this.$inner.on("touchmove.lg", (e) => {
          if (isSwiping && this.touchAction === "swipe" && e.touches.length === 1) {
            endCoords = {
              pageX: e.touches[0].pageX,
              pageY: e.touches[0].pageY
            };
            this.touchMove(startCoords, endCoords, e);
            isMoved = true;
          }
        });
        this.$inner.on("touchend.lg", (event) => {
          if (this.touchAction === "swipe") {
            if (isMoved) {
              isMoved = false;
              this.touchEnd(endCoords, startCoords, event);
            } else if (isSwiping) {
              const target = $LG(event.target);
              if (this.isPosterElement(target)) {
                this.LGel.trigger(lGEvents.posterClick);
              }
            }
            this.touchAction = void 0;
            isSwiping = false;
          }
        });
        this.$inner.on("touchcancel.lg", () => {
          if (this.touchAction !== "swipe") {
            return;
          }
          this.touchAction = void 0;
          isSwiping = false;
          this.standDownSwipe(startCoords, endCoords, isMoved);
          isMoved = false;
        });
      }
    }
    enableDrag() {
      let startCoords = {};
      let endCoords = {};
      let isDraging = false;
      let isMoved = false;
      if (this.settings.enableDrag) {
        this.outer.on("mousedown.lg", (e) => {
          this.dragOrSwipeEnabled = true;
          if (this.isSlideTarget(e.target)) {
            if (!this.outer.hasClass("lg-zoomed") && (!this.lgBusy || !!this.flight || !!this.releaseSpring)) {
              e.preventDefault();
              this.beginSlideDrag();
              this.swipeSamples = [
                { x: e.pageX, y: e.pageY, t: Date.now() }
              ];
              startCoords = {
                pageX: e.pageX,
                pageY: e.pageY
              };
              isDraging = true;
              this.outer.get().scrollLeft += 1;
              this.outer.get().scrollLeft -= 1;
              this.outer.removeClass("lg-grab").addClass("lg-grabbing");
              this.LGel.trigger(lGEvents.dragStart);
            }
          }
        });
        $LG(window).on(`mousemove.lg.global${this.lgId}`, (e) => {
          if (isDraging && this.lgOpened) {
            isMoved = true;
            endCoords = {
              pageX: e.pageX,
              pageY: e.pageY
            };
            this.touchMove(startCoords, endCoords);
            this.LGel.trigger(lGEvents.dragMove);
          }
        });
        $LG(window).on(`mouseup.lg.global${this.lgId}`, (event) => {
          if (!this.lgOpened) {
            return;
          }
          const target = $LG(event.target);
          if (isMoved) {
            isMoved = false;
            this.touchEnd(endCoords, startCoords, event);
            this.LGel.trigger(lGEvents.dragEnd);
          } else if (this.isPosterElement(target)) {
            this.LGel.trigger(lGEvents.posterClick);
          }
          if (isDraging) {
            isDraging = false;
            this.outer.removeClass("lg-grabbing").addClass("lg-grab");
          }
        });
      }
    }
    triggerPosterClick() {
      this.$inner.on("click.lg", (event) => {
        if (!this.dragOrSwipeEnabled && this.isPosterElement($LG(event.target))) {
          this.LGel.trigger(lGEvents.posterClick);
        }
      });
    }
    /**
     * The finger takes the position. A flight in progress is caught
     * where it is; otherwise the engine counts this drag from the
     * current slide and the neighbours take their sides.
     */
    beginSlideDrag() {
      if (this.flight) {
        this.catchFlight();
        return;
      }
      if (this.releaseSpring) {
        this.catchReleaseSpring();
        return;
      }
      this.stopSlideSpring();
      this.dragBase = this.index;
      this.engine().jump(this.index);
      this.engine().grab();
      this.manageSwipeClass();
    }
    /**
     * The finger lands on the spring that follows a swipe (the slides
     * still settling after its release, or snapping back): the spring
     * stops where it is and becomes a held flight, so the drag goes on
     * from the fractional position with the flight's own rules: the
     * midpoint commit, the release by momentum, the classes landing at
     * rest. The swipe's commit stands; a drag back across the midpoint
     * navigates back.
     */
    catchReleaseSpring() {
      var _a;
      const spring = this.releaseSpring;
      (_a = this.cancelSlideSpring) == null ? void 0 : _a.call(this);
      this.cancelSlideSpring = void 0;
      this.releaseSpring = void 0;
      const engine = this.engine();
      engine.grab();
      this.lgBusy = true;
      this.endRefit();
      this.cancelFlight = void 0;
      this.flight = {
        from: spring.base,
        base: spring.base,
        to: spring.to,
        direction: spring.direction,
        fromThumb: false,
        $outgoing: spring.$current,
        $prev: spring.$prev,
        $next: spring.$next,
        width: spring.width,
        committedFrom: null,
        held: true,
        heldAt: engine.state.position,
        // A navigation spring heads for the far slide, a snap-back
        // for the slide it left.
        heading: engine.state.target === spring.base ? "from" : "to"
      };
    }
    manageSwipeClass() {
      let _touchNext = this.index + 1;
      let _touchPrev = this.index - 1;
      if (this.settings.loop && this.galleryItems.length > 2) {
        if (this.index === 0) {
          _touchPrev = this.galleryItems.length - 1;
        } else if (this.index === this.galleryItems.length - 1) {
          _touchNext = 0;
        }
      }
      this.outer.find(".lg-item").removeClass("lg-next-slide lg-prev-slide");
      if (_touchPrev > -1) {
        this.getSlideItem(_touchPrev).addClass("lg-prev-slide");
      }
      this.getSlideItem(_touchNext).addClass("lg-next-slide");
    }
    /**
     * Go to next slide
     * @param {Boolean} fromTouch - true if slide function called via touch event
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.goToNextSlide();
     * @see <a href="/demos/methods/">Demo</a>
     */
    goToNextSlide(fromTouch) {
      let _loop = this.settings.loop;
      if (fromTouch && this.galleryItems.length < 3) {
        _loop = false;
      }
      if (!this.lgBusy) {
        if (this.index + 1 < this.galleryItems.length) {
          const target = this.index + 1;
          this.LGel.trigger(lGEvents.beforeNextSlide, {
            index: target
          });
          this.slide(target, !!fromTouch, false, "next");
        } else {
          if (_loop) {
            this.LGel.trigger(lGEvents.beforeNextSlide, {
              index: 0
            });
            this.slide(0, !!fromTouch, false, "next");
          } else if (this.settings.slideEndAnimation && !fromTouch) {
            this.bumpEdge("next");
          }
        }
      }
    }
    /**
     * Go to previous slide
     * @param {Boolean} fromTouch - true if slide function called via touch event
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery({});
     *  plugin.goToPrevSlide();
     * @see <a href="/demos/methods/">Demo</a>
     *
     */
    goToPrevSlide(fromTouch) {
      let _loop = this.settings.loop;
      if (fromTouch && this.galleryItems.length < 3) {
        _loop = false;
      }
      if (!this.lgBusy) {
        if (this.index > 0) {
          const target = this.index - 1;
          this.LGel.trigger(lGEvents.beforePrevSlide, {
            index: target,
            fromTouch
          });
          this.slide(target, !!fromTouch, false, "prev");
        } else {
          if (_loop) {
            const target = this.galleryItems.length - 1;
            this.LGel.trigger(lGEvents.beforePrevSlide, {
              index: target,
              fromTouch
            });
            this.slide(target, !!fromTouch, false, "prev");
          } else if (this.settings.slideEndAnimation && !fromTouch) {
            this.bumpEdge("prev");
          }
        }
      }
    }
    keyPress() {
      $LG(window).on(`keydown.lg.global${this.lgId}`, (e) => {
        if (this.lgOpened && this.settings.escKey === true && e.keyCode === 27) {
          e.preventDefault();
          if (this.settings.allowMediaOverlap && this.outer.hasClass("lg-can-toggle") && this.outer.hasClass("lg-components-open")) {
            this.outer.removeClass("lg-components-open");
          } else {
            this.closeGallery();
          }
        }
        if (this.lgOpened && this.galleryItems.length > 1) {
          const rtl = this.getDirection() === "rtl";
          if (e.keyCode === 37) {
            e.preventDefault();
            if (rtl) {
              this.goToNextSlide();
            } else {
              this.goToPrevSlide();
            }
          }
          if (e.keyCode === 39) {
            e.preventDefault();
            if (rtl) {
              this.goToPrevSlide();
            } else {
              this.goToNextSlide();
            }
          }
        }
      });
    }
    arrow() {
      this.getElementById("lg-prev").on("click.lg", () => {
        this.goToPrevSlide();
      });
      this.getElementById("lg-next").on("click.lg", () => {
        this.goToNextSlide();
      });
    }
    arrowDisable(index) {
      if (!this.settings.loop && this.settings.hideControlOnEnd) {
        const $prev = this.getElementById("lg-prev");
        const $next = this.getElementById("lg-next");
        if (index + 1 === this.galleryItems.length) {
          $next.attr("disabled", "disabled").addClass("disabled");
        } else {
          $next.removeAttr("disabled").removeClass("disabled");
        }
        if (index === 0) {
          $prev.attr("disabled", "disabled").addClass("disabled");
        } else {
          $prev.removeAttr("disabled").removeClass("disabled");
        }
      }
    }
    setTranslate($el, xValue, yValue, scaleX = 1, scaleY = 1) {
      $el.css(
        "transform",
        "translate3d(" + xValue + "px, " + yValue + "px, 0px) scale3d(" + scaleX + ", " + scaleY + ", 1)"
      );
    }
    mousewheel() {
      let lastCall = 0;
      this.outer.on("wheel.lg", (e) => {
        if (!e.deltaY || this.galleryItems.length < 2) {
          return;
        }
        e.preventDefault();
        const now = (/* @__PURE__ */ new Date()).getTime();
        if (now - lastCall < 1e3) {
          return;
        }
        lastCall = now;
        if (e.deltaY > 0) {
          this.goToNextSlide();
        } else if (e.deltaY < 0) {
          this.goToPrevSlide();
        }
      });
    }
    isSlideElement(target) {
      return target.hasClass("lg-outer") || target.hasClass("lg-item") || target.hasClass("lg-img-wrap") || target.hasClass("lg-img-rotate");
    }
    isPosterElement(target) {
      const playButton = this.getSlideItem(this.index).find(".lg-video-play-button").get();
      return target.hasClass("lg-video-poster") || target.hasClass("lg-video-play-button") || playButton && playButton.contains(target.get());
    }
    /**
     * Bind the inline gallery's maximize button: each click toggles the
     * gallery between its container and the full viewport. Called once
     * during initialization.
     */
    toggleMaximize() {
      this.getElementById("lg-maximize").on("click.lg", () => {
        this.$container.toggleClass("lg-inline");
        this.refreshOnResize();
      });
    }
    invalidateItems() {
      for (let index = 0; index < this.items.length; index++) {
        const element = this.items[index];
        const $element = $LG(element);
        $element.off(`click.lgcustom-item-${$element.attr("data-lg-id")}`);
      }
    }
    trapFocus() {
      this.$container.get().focus({
        preventScroll: true
      });
      $LG(window).on(`keydown.lg.global${this.lgId}`, (e) => {
        if (!this.lgOpened) {
          return;
        }
        const isTabPressed = e.key === "Tab" || e.keyCode === 9;
        if (!isTabPressed) {
          return;
        }
        const focusableEls = utils.getFocusableElements(
          this.$container.get()
        );
        const firstFocusableEl = focusableEls[0];
        const lastFocusableEl = focusableEls[focusableEls.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === firstFocusableEl) {
            lastFocusableEl.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === lastFocusableEl) {
            firstFocusableEl.focus();
            e.preventDefault();
          }
        }
      });
    }
    manageCloseGallery() {
      if (!this.settings.closable) return;
      let mousedown = false;
      this.getElementById("lg-close").on("click.lg", () => {
        this.closeGallery();
      });
      if (this.settings.closeOnTap) {
        this.outer.on("mousedown.lg", (e) => {
          const target = $LG(e.target);
          if (this.isSlideElement(target)) {
            mousedown = true;
          } else {
            mousedown = false;
          }
        });
        this.outer.on("mousemove.lg", () => {
          mousedown = false;
        });
        this.outer.on("mouseup.lg", (e) => {
          const target = $LG(e.target);
          if (this.isSlideElement(target) && mousedown) {
            if (!this.outer.hasClass("lg-dragging")) {
              this.closeGallery();
            }
          }
        });
      }
    }
    /**
     * Close from a pose the current slide is held at, with the velocity
     * it has: the close flight continues from there, seeded like a
     * swipe-to-close release, instead of starting from rest. A plugin's
     * gesture that shrinks the photo under fit (the zoom plugin's pinch)
     * closes this way; the image is centred in the slide, so the
     * image's scale and pan read as the slide's. Nothing closes when
     * the gallery is not closable.
     *
     * @param pose - The slide's translation (px) and scale, 1 at rest
     * @param velocity - The release velocity, px per ms
     * @return the estimated time to close completely, like closeGallery
     */
    closeGalleryFrom(pose, velocity) {
      if (!this.lgOpened || !this.settings.closable) {
        return 0;
      }
      this.pendingFling = { pose, velocity };
      return this.closeGallery();
    }
    /**
     * Close lightGallery if it is opened.
     *
     * @description If closable is false in the settings, you need to pass true via closeGallery method to force close gallery
     * @return returns the estimated time to close gallery completely including the close animation duration
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.closeGallery();
     *
     */
    closeGallery(force) {
      var _a, _b;
      if (!this.lgOpened || !this.settings.closable && !force) {
        return 0;
      }
      this.LGel.trigger(lGEvents.beforeClose);
      this.endRefit();
      this.restImageRect = void 0;
      if (this.settings.resetScrollPosition && !this.settings.hideScrollbar) {
        $LG(window).scrollTop(this.prevScrollTop);
      }
      const currentItem = this.items[this.index];
      let transform;
      let originPose;
      let imageSize;
      let springFlight;
      if (this.zoomFromOrigin && currentItem) {
        const { top, bottom } = this.mediaContainerPosition;
        const { __slideVideoInfo, poster } = this.galleryItems[this.index];
        imageSize = utils.getSize(
          currentItem,
          this.outer,
          top + bottom,
          __slideVideoInfo && poster && this.settings.videoMaxSize
        );
        originPose = utils.getOriginPose(
          currentItem,
          this.outer,
          top,
          bottom,
          imageSize
        );
        transform = originPose ? this.getOriginTransform(currentItem, imageSize) : void 0;
        springFlight = this.getSpringFlight(
          currentItem,
          transform,
          imageSize
        );
      }
      const closePose = (_a = springFlight == null ? void 0 : springFlight.pose) != null ? _a : originPose;
      const closeBoxes = ((_b = springFlight == null ? void 0 : springFlight.boxes) != null ? _b : []).map(
        (box) => ({
          el: box.el,
          from: { x: 0, y: 0 },
          velocity: { x: 0, y: 0 },
          target: { x: box.x, y: box.y }
        })
      );
      let fling = this.pendingFling;
      this.pendingFling = void 0;
      if (this.cancelOpenFlight && this.openFlightTracks) {
        const elapsed = this.cancelOpenFlight();
        const { values, velocities } = getFlightStateAt(
          this.openFlightTracks,
          elapsed
        );
        this.cancelOpenFlight = void 0;
        this.openFlightTracks = void 0;
        this.openFlightLanded = [];
        fling = fling != null ? fling : {
          pose: { x: values[0], y: values[1], scale: values[2] },
          velocity: { x: velocities[0], y: velocities[1] }
        };
        this.openFlightBoxes.forEach((el, i) => {
          const from = { x: values[4 + 2 * i], y: values[5 + 2 * i] };
          const velocity = {
            x: velocities[4 + 2 * i],
            y: velocities[5 + 2 * i]
          };
          const box = closeBoxes.find((entry) => entry.el === el);
          if (box) {
            box.from = from;
            box.velocity = velocity;
          } else {
            closeBoxes.push({
              el,
              from,
              velocity,
              target: { x: 0, y: 0 }
            });
          }
        });
        this.openFlightBoxes = [];
      }
      const springClose = !fling && !!springFlight;
      if (fling) {
        this.outer.addClass("lg-closing lg-zoom-from-image lg-dragging");
        this.getSlideItem(this.index).addClass("lg-start-end-progress");
        this.flyClose(
          fling.pose,
          fling.velocity,
          closePose,
          imageSize,
          closeBoxes
        );
        transform = transform != null ? transform : getCenterCloseTransform();
      } else if (!transform) {
        transform = getCenterCloseTransform();
        this.outer.addClass("lg-close-to-center");
      }
      const chromeExit = fling ? 0 : getChromeTiming(
        this.settings.startAnimationDuration,
        this.settings.motion
      ).exitMs;
      const flightTransform = transform;
      const startFlight = () => {
        if (fling) ;
        else if (springClose) {
          this.outer.addClass("lg-zoom-from-image lg-dragging");
          const $slide = this.getSlideItem(this.index);
          $slide.addClass("lg-start-end-progress");
          $slide.get().style.transitionProperty = "none";
          this.flyClose(
            { x: 0, y: 0, scale: 1 },
            { x: 0, y: 0 },
            closePose,
            imageSize,
            closeBoxes
          );
        } else if (flightTransform) {
          this.outer.addClass("lg-zoom-from-image");
          this.getSlideItem(this.index).addClass("lg-start-end-progress").css(
            "transition-duration",
            this.settings.startAnimationDuration + "ms"
          ).css("transform", flightTransform);
        } else {
          this.outer.addClass("lg-hide-items");
          this.outer.removeClass("lg-zoom-from-image");
        }
        this.outer.removeClass("lg-visible");
        this.$backdrop.removeClass("in");
        if (!fling && !springClose) {
          this.$backdrop.css("opacity", 0);
        }
      };
      if (!fling) {
        this.outer.addClass("lg-closing");
      }
      if (chromeExit > 0) {
        clearTimeout(this.closeFlightTimer);
        this.closeFlightTimer = setTimeout(() => {
          var _a2;
          this.closeFlightTimer = void 0;
          if (!((_a2 = this.outer.get()) == null ? void 0 : _a2.isConnected)) {
            return;
          }
          startFlight();
        }, chromeExit);
      } else {
        startFlight();
      }
      this.destroyModules();
      if (this.cancelFlight) {
        this.cancelFlight();
        this.cancelFlight = void 0;
        this.flight = void 0;
      }
      this.lgBusy = false;
      this.lGalleryOn = false;
      this.isDummyImageRemoved = false;
      this.zoomFromOrigin = this.settings.zoomFromOrigin;
      clearTimeout(this.hideBarTimeout);
      this.hideBarTimeout = false;
      $LG("html").removeClass("lg-on");
      this.outer.removeClass("lg-components-open");
      const springs = !!fling || springClose;
      const removeTimeout = chromeExit + (springs ? getCloseFlightDuration() + 50 : transform ? Math.max(
        this.settings.startAnimationDuration,
        this.settings.backdropDuration
      ) : this.settings.backdropDuration);
      this.$container.removeClass("lg-show-in");
      let finished = false;
      const finish = () => {
        var _a2;
        if (finished) {
          return;
        }
        finished = true;
        if (springs) {
          this.onCloseFlightDone = void 0;
          (_a2 = this.cancelCloseFlight) == null ? void 0 : _a2.call(this);
          this.cancelCloseFlight = void 0;
          this.outer.removeClass("lg-dragging");
        }
        this.removeFlightShadow();
        this.releaseFlightBoxes(this.closeFlightBoxes);
        this.closeFlightBoxes = [];
        if (transform) {
          this.outer.removeClass("lg-zoom-from-image");
        }
        this.$container.removeClass("lg-show");
        this.resetScrollBar();
        this.$backdrop.removeAttr("style").css(
          "transition-duration",
          this.settings.backdropDuration + "ms"
        );
        this.outer.removeClass(
          `lg-closing lg-close-to-center ${this.settings.startClass}`
        );
        this.getSlideItem(this.index).removeClass("lg-start-end-progress");
        this.$inner.empty();
        const announcer = this.getElementById("lg-announcer").get();
        if (announcer) {
          announcer.textContent = "";
        }
        if (this.lgOpened) {
          this.LGel.trigger(lGEvents.afterClose, {
            instance: this
          });
        }
        if (this.$container.get()) {
          this.$container.get().blur();
        }
        if (this.prevActiveElement && this.prevActiveElement.isConnected) {
          this.prevActiveElement.focus({ preventScroll: true });
        }
        this.prevActiveElement = void 0;
        this.lgOpened = false;
      };
      if (springs) {
        this.onCloseFlightDone = finish;
        setTimeout(finish, (removeTimeout + 100) * 4);
      } else {
        setTimeout(finish, removeTimeout + 100);
      }
      return removeTimeout + 100;
    }
    initModules() {
      this.plugins.forEach((module2) => {
        try {
          module2.init();
        } catch (err) {
          console.warn(
            `lightGallery:- make sure lightGallery module is properly initiated. See https://www.lightgalleryjs.com/docs/methods/`
          );
        }
      });
    }
    destroyModules(destroy) {
      this.plugins.forEach((module2) => {
        try {
          if (destroy) {
            module2.destroy();
          } else {
            module2.closeGallery && module2.closeGallery();
          }
        } catch (err) {
          console.warn(
            `lightGallery:- make sure lightGallery module is properly destroyed. See https://www.lightgalleryjs.com/docs/methods/`
          );
        }
      });
    }
    /**
     * Refresh lightGallery with new set of children.
     *
     * @description This is useful to update the gallery when the child elements are changed without calling destroy method.
     *
     * If you are using dynamic mode, you can pass the modified array of dynamicEl as the first parameter to refresh the dynamic gallery
     * @see <a href="/demos/dynamic-mode/">Demo</a>
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  // Delete or add children, then call
     *  plugin.refresh();
     *
     */
    refresh(galleryItems) {
      if (!this.settings.dynamic) {
        this.invalidateItems();
      }
      if (galleryItems) {
        this.galleryItems = galleryItems;
      } else {
        this.galleryItems = this.getItems();
      }
      this.updateControls();
      this.openGalleryOnItemClick();
      this.LGel.trigger(lGEvents.updateSlides);
    }
    updateControls() {
      this.addSlideVideoInfo(this.galleryItems);
      this.updateCounterTotal();
      this.manageSingleSlideClassName();
    }
    destroyGallery() {
      var _a;
      this.clearSlideTimers();
      if (this.motionPreferenceQuery && this.onMotionPreferenceChange) {
        this.motionPreferenceQuery.removeEventListener(
          "change",
          this.onMotionPreferenceChange
        );
        this.motionPreferenceQuery = void 0;
        this.onMotionPreferenceChange = void 0;
      }
      this.destroyModules(true);
      if (!this.settings.dynamic) {
        this.invalidateItems();
      }
      $LG(window).off(`.lg.global${this.lgId}`);
      this.LGel.off(".lg");
      (_a = this.toolbarOverflow) == null ? void 0 : _a.destroy();
      this.toolbarOverflow = void 0;
      this.$container.remove();
    }
    /**
     * Destroy lightGallery.
     * Destroy lightGallery and its plugin instances completely
     *
     * @description This method also calls closeGallery function internally. Returns the time it takes to completely close and destroy the instance.
     * In case if you want to re-initialize lightGallery right after destroying it, initialize it only once the destroy process is completed.
     * You can use refresh method most of the time.
     * @category lGPublicMethods
     * @example
     *  const plugin = lightGallery();
     *  plugin.destroy();
     *
     */
    destroy() {
      const closeTimeout = this.closeGallery(true);
      if (closeTimeout) {
        setTimeout(this.destroyGallery.bind(this), closeTimeout);
      } else {
        this.destroyGallery();
      }
      return closeTimeout;
    }
  }
  function lightGallery(el, options) {
    return new LightGallery(el, options);
  }
  lightGallery.setLicenseKey = setLicenseKey;
  lightGallery.getSpringTransition = getSpringTransition;
  lightGallery.supportsLinearEasing = supportsLinearEasing;
  return lightGallery;
});
//# sourceMappingURL=lightgallery.umd.js.map
