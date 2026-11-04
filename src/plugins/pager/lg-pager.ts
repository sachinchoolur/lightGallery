import {
    getIndicatorPosition,
    getPagerWorm,
    getWormParts,
    type IndicatorTravel,
} from '@lightgallery/headless';

import { lGEvents } from '../../lg-events';
import { GalleryItem } from '../../lg-utils';
import { LgQuery } from '../../lgQuery';
import { LightGallery } from '../../lightgallery';
import { PagerSettings, pagerSettings } from './lg-pager-settings';

export default class Pager {
    core: LightGallery;
    settings: PagerSettings;
    private $LG!: LgQuery;
    // The active mark: a capsule over the dot row that stretches toward
    // the neighbour with the navigation. The dots' geometry is measured
    // once the row is on screen and again when it changes.
    private worm?: HTMLElement;
    // Its parts (a cap, the body, a cap): transforms written inline per frame.
    private wormParts: HTMLElement[] = [];
    private dots?: { first: number; pitch: number };
    private unwatchPosition?: () => void;
    constructor(instance: LightGallery, $LG: LgQuery) {
        // get lightGallery core plugin instance
        this.core = instance;
        this.$LG = $LG;
        // extend module default settings with lightGallery core settings
        this.settings = { ...pagerSettings, ...this.core.settings };

        return this;
    }

    private getPagerHtml(items: GalleryItem[]): string {
        let pagerList = '';
        for (let i = 0; i < items.length; i++) {
            pagerList += `<span data-lg-item-id="${i}" class="lg-pager-cont">
                    <span data-lg-item-id="${i}" class="lg-pager"></span>
                    <div class="lg-pager-thumb-cont"><span class="lg-caret"></span> <img src="${
                        items[i].thumb
                    }" alt="${items[i].alt || ''}" /></div>
                    </span>`;
        }
        return pagerList;
    }

    public init(): void {
        if (!this.settings.pager) {
            return;
        }
        let timeout: any;
        this.core.$lgComponents.prepend('<div class="lg-pager-outer"></div>');

        const $pagerOuter = this.core.outer.find('.lg-pager-outer');

        $pagerOuter.html(this.getPagerHtml(this.core.galleryItems));
        this.buildWorm();

        // @todo enable click
        $pagerOuter.first().on('click.lg touchend.lg', (event: MouseEvent) => {
            const $target = this.$LG(event.target);
            if (!$target.hasAttribute('data-lg-item-id')) {
                return;
            }
            const index = parseInt($target.attr('data-lg-item-id'));
            this.core.slide(index, false, true, false);
        });

        $pagerOuter.first().on('mouseover.lg', () => {
            clearTimeout(timeout);
            $pagerOuter.addClass('lg-pager-hover');
        });

        $pagerOuter.first().on('mouseout.lg', () => {
            timeout = setTimeout(() => {
                $pagerOuter.removeClass('lg-pager-hover');
            });
        });

        this.core.LGel.on(`${lGEvents.beforeSlide}.pager`, (event) => {
            const { index } = event.detail;
            this.manageActiveClass.call(this, index);
            // A navigation that is not a travel (a dot press, a far
            // jump) lands the capsule on the dot at once.
            if (!this.core.travelInProgress()) {
                this.paintWorm(index);
            }
        });
        this.unwatchPosition = this.core.watchPosition((travel) =>
            this.onTravel(travel),
        );
        this.core.LGel.on(`${lGEvents.afterOpen}.pager`, () => {
            this.dots = undefined;
            this.paintWorm(this.core.index);
        });
        this.core.LGel.on(`${lGEvents.containerResize}.pager`, () => {
            this.dots = undefined;
            this.paintWorm(this.core.index);
        });

        this.core.LGel.on(`${lGEvents.updateSlides}.pager`, () => {
            $pagerOuter.empty();
            $pagerOuter.html(this.getPagerHtml(this.core.galleryItems));
            this.buildWorm();
            this.manageActiveClass(this.core.index);
            this.dots = undefined;
            this.paintWorm(this.core.index);
        });
    }

    private buildWorm(): void {
        const worm = document.createElement('span');
        worm.className = 'lg-pager-worm';
        worm.setAttribute('aria-hidden', 'true');
        this.wormParts = [
            'lg-pager-worm-cap',
            'lg-pager-worm-body',
            'lg-pager-worm-cap',
        ].map((className) => {
            const part = document.createElement('i');
            part.className = className;
            worm.appendChild(part);
            return part;
        });
        this.core.outer.find('.lg-pager-outer').append(worm);
        this.worm = worm;
    }

    /**
     * Where the dots sit: the first dot's left edge within the row and
     * the distance between dots (negative when the row reads right to
     * left). Measured once the row is on screen; a theme may size the
     * dots as it likes.
     */
    private measureDots(): { first: number; pitch: number } | undefined {
        if (this.dots) {
            return this.dots;
        }
        const conts = this.core.outer.find('.lg-pager-cont');
        const first = conts.first().get() as HTMLElement | undefined;
        if (!first || !first.offsetWidth) {
            return undefined;
        }
        const dot = first.querySelector<HTMLElement>('.lg-pager');
        const second = conts.eq(1).get() as HTMLElement | undefined;
        this.dots = {
            first: first.offsetLeft + (dot ? dot.offsetLeft : 0),
            pitch: second ? second.offsetLeft - first.offsetLeft : 0,
        };
        return this.dots;
    }

    /** The capsule at a fractional position along the row. */
    private paintWorm(position: number): void {
        const worm = this.worm;
        const dots = this.measureDots();
        if (!worm || !dots) {
            return;
        }
        const frame = getPagerWorm(position, Math.abs(dots.pitch));
        const x =
            dots.pitch < 0
                ? dots.first - frame.x - frame.stretch
                : dots.first + frame.x;
        // Inline transforms on the parts: a browser applies these every
        // frame, where a stylesheet transform derived from a custom
        // property was held on a stale frame by Safari on iOS.
        const parts = getWormParts(x, frame.stretch);
        const [lead, body, trail] = this.wormParts;
        lead!.style.transform = parts.lead;
        body!.style.transform = parts.body;
        trail!.style.transform = parts.trail;
    }

    /** The navigation's travel: the capsule reads the fractional position. */
    private onTravel(travel: IndicatorTravel): void {
        this.paintWorm(getIndicatorPosition(travel, this.core.settings.motion));
    }

    private manageActiveClass(index: number): void {
        const $pagerCont = this.core.outer.find('.lg-pager-cont');
        $pagerCont.removeClass('lg-pager-active');
        $pagerCont.eq(index).addClass('lg-pager-active');
    }

    destroy(): void {
        if (this.unwatchPosition) {
            this.unwatchPosition();
            this.unwatchPosition = undefined;
        }
        this.core.outer.find('.lg-pager-outer').remove();
        this.core.LGel.off('.lg.pager');
        this.core.LGel.off('.pager');
    }
}
