import { useLayoutEffect, type ReactElement } from 'react';

import {
    useGalleryInternal,
    useGallerySettings,
    useGallerySlots,
    useGalleryState,
} from './context';

/** Slide counter (`1 / 10`), overridable via `render.counter`. */
export function Counter(): ReactElement | null {
    const state = useGalleryState();
    const settings = useGallerySettings();
    const slots = useGallerySlots();
    const internal = useGalleryInternal();

    const current = state.currentIndex + 1;
    const total = state.slidesCount;
    // The rolling column lands on the slide outside a travel (a jump to
    // a far slide, the open); a travel's commit leaves it to the travel.
    useLayoutEffect(() => {
        if (!internal.travelRef.current) {
            internal.counterRoll.render({
                numbers: [state.currentIndex],
                offset: 0,
            });
        }
    }, [internal, state.currentIndex]);

    if (!settings.counter) {
        return null;
    }
    // With the announcer active the counter is decorative — the announcer
    // already conveys the position in a friendlier form.
    const a11yProps = settings.ariaAnnouncements
        ? ({ 'aria-hidden': true } as const)
        : ({ role: 'status', 'aria-live': 'polite' } as const);
    return (
        <div className="lg-counter" {...a11yProps}>
            {slots.counter ? (
                slots.counter(current, total)
            ) : (
                <>
                    {/* The current number: a column of digits that rolls
                        with the navigation (hidden from assistive tech,
                        drawn by the stylesheet from data attributes)
                        beside the stable text a screen reader, and a
                        test, reads. The window is as wide as the total,
                        so nothing shifts. */}
                    <span
                        className="lg-counter-current"
                        style={{ minWidth: `${String(total).length}ch` }}
                    >
                        <span
                            className="lg-counter-roll"
                            aria-hidden="true"
                            ref={internal.counterRoll.attach}
                        />
                        <span className="lg-counter-text">{current}</span>
                    </span>
                    {' / '}
                    <span className="lg-counter-all">{total}</span>
                </>
            )}
        </div>
    );
}
