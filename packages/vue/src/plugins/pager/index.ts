import {
    defineComponent,
    h,
    inject,
    onBeforeUnmount,
    onMounted,
    ref,
    watch,
} from 'vue';

import { createWormDriver } from '../../indicatorRunners';
import { LG_PLUGIN_CONTEXT, type LgVuePlugin } from '../types';

/** Pager plugin (2.x `lg-pager`): dot navigation with thumb popovers. */

export interface PagerSettings {
    /** Enable the pager. */
    pager: boolean;
}

export const pagerSettings: PagerSettings = {
    pager: true,
};

export const PagerList = defineComponent({
    name: 'LgPagerList',
    setup() {
        const ctx = inject(LG_PLUGIN_CONTEXT)!;
        const hover = ref(false);
        let hoverTimer: ReturnType<typeof setTimeout> | null = null;
        onBeforeUnmount(() => {
            if (hoverTimer !== null) {
                clearTimeout(hoverTimer);
            }
        });
        // The active mark: a capsule that stretches toward the
        // neighbour with the navigation's travel and contracts on
        // arrival. Styles only, per frame; the dots are measured once
        // the row is on screen.
        const rowEl = ref<HTMLElement | null>(null);
        const wormEl = ref<HTMLElement | null>(null);
        const worm = createWormDriver({
            el: () => wormEl.value,
            row: () => rowEl.value,
            motion: () => ctx.settings.value.motion,
        });
        const unsubscribePosition = ctx.subscribePosition((travel) =>
            worm.onTravel(travel),
        );
        const landWorm = () => {
            worm.invalidate();
            if (!ctx.travelInProgress()) {
                worm.paint(ctx.store.currentIndex.value);
            }
        };
        let measureTimer: ReturnType<typeof setTimeout> | null = null;
        watch(
            [
                () => ctx.store.currentIndex.value,
                () => ctx.store.isOpen.value,
                () => ctx.items.value.length,
                () => wormEl.value,
            ],
            ([, isOpen]) => {
                landWorm();
                if (measureTimer !== null) {
                    clearTimeout(measureTimer);
                }
                if (isOpen) {
                    // The row is measured once the container is visible.
                    measureTimer = setTimeout(landWorm, 50);
                }
            },
            { flush: 'post' },
        );
        onMounted(() => {
            window.addEventListener('resize', landWorm);
        });
        onBeforeUnmount(() => {
            unsubscribePosition();
            window.removeEventListener('resize', landWorm);
            if (measureTimer !== null) {
                clearTimeout(measureTimer);
            }
        });
        return () => {
            const cfg = ctx.settings.value as unknown as PagerSettings;
            if (!cfg.pager) {
                return null;
            }
            return h(
                'div',
                {
                    ref: rowEl,
                    class: [
                        'lg-pager-outer',
                        { 'lg-pager-hover': hover.value },
                    ],
                    onMouseover: () => {
                        if (hoverTimer !== null) {
                            clearTimeout(hoverTimer);
                            hoverTimer = null;
                        }
                        hover.value = true;
                    },
                    onMouseout: () => {
                        hoverTimer = setTimeout(() => (hover.value = false), 0);
                    },
                },
                [
                    ...ctx.items.value.map((item, index) =>
                        h(
                            'span',
                            {
                                key: index,
                                'data-lg-item-id': index,
                                class: [
                                    'lg-pager-cont',
                                    {
                                        'lg-pager-active':
                                            index ===
                                            ctx.store.currentIndex.value,
                                    },
                                ],
                                onClick: () => ctx.actions.goToSlide(index),
                            },
                            [
                                h('span', { class: 'lg-pager' }),
                                h('div', { class: 'lg-pager-thumb-cont' }, [
                                    h('span', { class: 'lg-caret' }),
                                    h('img', {
                                        src: item.thumb,
                                        alt: item.alt ?? '',
                                    }),
                                ]),
                            ],
                        ),
                    ),
                    h(
                        'span',
                        {
                            key: 'worm',
                            ref: wormEl,
                            class: 'lg-pager-worm',
                            'aria-hidden': 'true',
                        },
                        [
                            h('i', { class: 'lg-pager-worm-cap' }),
                            h('i', { class: 'lg-pager-worm-body' }),
                            h('i', { class: 'lg-pager-worm-cap' }),
                        ],
                    ),
                ],
            );
        };
    },
});

const Pager: LgVuePlugin<PagerSettings> = {
    name: 'pager',
    defaults: pagerSettings,
    slots: {
        components: PagerList,
    },
};

export default Pager;
