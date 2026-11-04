(function(global, factory) {
  typeof exports === "object" && typeof module !== "undefined" ? module.exports = factory() : typeof define === "function" && define.amd ? define(factory) : (global = typeof globalThis !== "undefined" ? globalThis : global || self, global.lgPager = factory());
})(this, function() {
  "use strict";/*!
 * lightgallery | 3.0.0 | November 4th 2026
 * http://www.lightgalleryjs.com/
 * Copyright (c) 2020 Sachin Neravath;
 * @license GPLv3
 */

  const PAGER_DOT_PX = 12;
  function translate(x) {
    return `translate3d(${format(x)}px, 0, 0)`;
  }
  function clamp(value, lo, hi) {
    return Math.min(hi, Math.max(lo, value));
  }
  function format(value) {
    return Math.round(value * 1e4) / 1e4 || 0;
  }
  function isIndicatorGlide(from, to, travel) {
    return travel !== 0 && Math.sign(to - from) === Math.sign(travel);
  }
  function getIndicatorPosition(travel, motion = "full") {
    if (motion === "reduced" || !isIndicatorGlide(travel.from, travel.to, travel.travel)) {
      return travel.index;
    }
    const t = clamp(Math.abs(travel.travel), 0, 1);
    return format(travel.from + t * (travel.to - travel.from));
  }
  function getPagerWorm(position, pitch) {
    const base = Math.floor(position);
    const f = position - base;
    const lead = base * pitch + pitch * Math.min(1, f * 2);
    const trail = base * pitch + pitch * Math.max(0, f * 2 - 1);
    return { x: format(trail), stretch: format(lead - trail) };
  }
  function getWormParts(x, stretch, dotPx = PAGER_DOT_PX) {
    return {
      lead: translate(x),
      body: `${translate(x + dotPx / 2)} scaleX(${format(stretch)})`,
      trail: translate(x + stretch)
    };
  }
  const lGEvents = {
    containerResize: "lgContainerResize",
    updateSlides: "lgUpdateSlides",
    afterOpen: "lgAfterOpen",
    beforeSlide: "lgBeforeSlide"
  };
  const pagerSettings = {
    pager: true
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
  class Pager {
    constructor(instance, $LG) {
      this.wormParts = [];
      this.core = instance;
      this.$LG = $LG;
      this.settings = __spreadValues(__spreadValues({}, pagerSettings), this.core.settings);
      return this;
    }
    getPagerHtml(items) {
      let pagerList = "";
      for (let i = 0; i < items.length; i++) {
        pagerList += `<span data-lg-item-id="${i}" class="lg-pager-cont">
                    <span data-lg-item-id="${i}" class="lg-pager"></span>
                    <div class="lg-pager-thumb-cont"><span class="lg-caret"></span> <img src="${items[i].thumb}" alt="${items[i].alt || ""}" /></div>
                    </span>`;
      }
      return pagerList;
    }
    init() {
      if (!this.settings.pager) {
        return;
      }
      let timeout;
      this.core.$lgComponents.prepend('<div class="lg-pager-outer"></div>');
      const $pagerOuter = this.core.outer.find(".lg-pager-outer");
      $pagerOuter.html(this.getPagerHtml(this.core.galleryItems));
      this.buildWorm();
      $pagerOuter.first().on("click.lg touchend.lg", (event) => {
        const $target = this.$LG(event.target);
        if (!$target.hasAttribute("data-lg-item-id")) {
          return;
        }
        const index = parseInt($target.attr("data-lg-item-id"));
        this.core.slide(index, false, true, false);
      });
      $pagerOuter.first().on("mouseover.lg", () => {
        clearTimeout(timeout);
        $pagerOuter.addClass("lg-pager-hover");
      });
      $pagerOuter.first().on("mouseout.lg", () => {
        timeout = setTimeout(() => {
          $pagerOuter.removeClass("lg-pager-hover");
        });
      });
      this.core.LGel.on(`${lGEvents.beforeSlide}.pager`, (event) => {
        const { index } = event.detail;
        this.manageActiveClass.call(this, index);
        if (!this.core.travelInProgress()) {
          this.paintWorm(index);
        }
      });
      this.unwatchPosition = this.core.watchPosition(
        (travel) => this.onTravel(travel)
      );
      this.core.LGel.on(`${lGEvents.afterOpen}.pager`, () => {
        this.dots = void 0;
        this.paintWorm(this.core.index);
      });
      this.core.LGel.on(`${lGEvents.containerResize}.pager`, () => {
        this.dots = void 0;
        this.paintWorm(this.core.index);
      });
      this.core.LGel.on(`${lGEvents.updateSlides}.pager`, () => {
        $pagerOuter.empty();
        $pagerOuter.html(this.getPagerHtml(this.core.galleryItems));
        this.buildWorm();
        this.manageActiveClass(this.core.index);
        this.dots = void 0;
        this.paintWorm(this.core.index);
      });
    }
    buildWorm() {
      const worm = document.createElement("span");
      worm.className = "lg-pager-worm";
      worm.setAttribute("aria-hidden", "true");
      this.wormParts = [
        "lg-pager-worm-cap",
        "lg-pager-worm-body",
        "lg-pager-worm-cap"
      ].map((className) => {
        const part = document.createElement("i");
        part.className = className;
        worm.appendChild(part);
        return part;
      });
      this.core.outer.find(".lg-pager-outer").append(worm);
      this.worm = worm;
    }
    /**
     * Where the dots sit: the first dot's left edge within the row and
     * the distance between dots (negative when the row reads right to
     * left). Measured once the row is on screen; a theme may size the
     * dots as it likes.
     */
    measureDots() {
      if (this.dots) {
        return this.dots;
      }
      const conts = this.core.outer.find(".lg-pager-cont");
      const first = conts.first().get();
      if (!first || !first.offsetWidth) {
        return void 0;
      }
      const dot = first.querySelector(".lg-pager");
      const second = conts.eq(1).get();
      this.dots = {
        first: first.offsetLeft + (dot ? dot.offsetLeft : 0),
        pitch: second ? second.offsetLeft - first.offsetLeft : 0
      };
      return this.dots;
    }
    /** The capsule at a fractional position along the row. */
    paintWorm(position) {
      const worm = this.worm;
      const dots = this.measureDots();
      if (!worm || !dots) {
        return;
      }
      const frame = getPagerWorm(position, Math.abs(dots.pitch));
      const x = dots.pitch < 0 ? dots.first - frame.x - frame.stretch : dots.first + frame.x;
      const parts = getWormParts(x, frame.stretch);
      const [lead, body, trail] = this.wormParts;
      lead.style.transform = parts.lead;
      body.style.transform = parts.body;
      trail.style.transform = parts.trail;
    }
    /** The navigation's travel: the capsule reads the fractional position. */
    onTravel(travel) {
      this.paintWorm(getIndicatorPosition(travel, this.core.settings.motion));
    }
    manageActiveClass(index) {
      const $pagerCont = this.core.outer.find(".lg-pager-cont");
      $pagerCont.removeClass("lg-pager-active");
      $pagerCont.eq(index).addClass("lg-pager-active");
    }
    destroy() {
      if (this.unwatchPosition) {
        this.unwatchPosition();
        this.unwatchPosition = void 0;
      }
      this.core.outer.find(".lg-pager-outer").remove();
      this.core.LGel.off(".lg.pager");
      this.core.LGel.off(".pager");
    }
  }
  return Pager;
});
//# sourceMappingURL=lg-pager.umd.js.map
