import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type ReactElement,
} from 'react';

import { cx } from '../../cx';
import {
    useGalleryActions,
    useGalleryInternal,
    useGalleryState,
} from '../../context';
import { createWormDriver } from '../../indicatorRunners';
import { usePluginSettings } from '../runtime';
import type { LgPlugin } from '../types';

/** Pager plugin (2.x `lg-pager`): dot navigation with thumb popovers. */

export interface PagerSettings {
    /** Enable the pager. */
    pager: boolean;
}

export const pagerSettings: PagerSettings = {
    pager: true,
};

function PagerList(): ReactElement | null {
    const state = useGalleryState();
    const actions = useGalleryActions();
    const internal = useGalleryInternal();
    const settings = usePluginSettings<PagerSettings>();
    const [hover, setHover] = useState(false);
    const hoverTimerRef = useRef<number | undefined>(undefined);
    // The active mark: a capsule that stretches toward the neighbour with
    // the navigation's travel and contracts on arrival. Styles only, per
    // frame; the dots are measured once the row is on screen.
    const rowRef = useRef<HTMLDivElement>(null);
    const wormRef = useRef<HTMLSpanElement>(null);
    const motionRef = useRef(settings.motion);
    motionRef.current = settings.motion;
    const wormDriverRef = useRef(
        createWormDriver({
            el: () => wormRef.current,
            row: () => rowRef.current,
            motion: () => motionRef.current,
        }),
    );
    const worm = wormDriverRef.current;
    useEffect(
        () => internal.subscribePosition((travel) => worm.onTravel(travel)),
        [internal, worm],
    );
    // The dots move with the gallery's size and the slides; the capsule
    // lands on the current dot outside a travel.
    const itemCount = internal.items.length;
    useLayoutEffect(() => {
        worm.invalidate();
        if (!internal.travelRef.current) {
            worm.paint(state.currentIndex);
        }
    }, [internal, worm, state.currentIndex, state.open, itemCount]);
    useEffect(() => {
        if (!state.open) {
            return;
        }
        // The row is measured once the container is visible.
        const timer = window.setTimeout(() => {
            worm.invalidate();
            if (!internal.travelRef.current) {
                worm.paint(state.currentIndex);
            }
        }, 50);
        const onResize = () => {
            worm.invalidate();
            if (!internal.travelRef.current) {
                worm.paint(state.currentIndex);
            }
        };
        window.addEventListener('resize', onResize);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('resize', onResize);
        };
    }, [internal, worm, state.open, state.currentIndex]);

    if (!settings.pager) {
        return null;
    }

    return (
        <div
            ref={rowRef}
            className={cx('lg-pager-outer', hover && 'lg-pager-hover')}
            onMouseOver={() => {
                window.clearTimeout(hoverTimerRef.current);
                setHover(true);
            }}
            onMouseOut={() => {
                hoverTimerRef.current = window.setTimeout(
                    () => setHover(false),
                    0,
                );
            }}
        >
            {internal.items.map((item, index) => (
                <span
                    key={index}
                    data-lg-item-id={index}
                    className={cx(
                        'lg-pager-cont',
                        index === state.currentIndex && 'lg-pager-active',
                    )}
                    onClick={() => actions.goToSlide(index)}
                >
                    <span className="lg-pager" />
                    <div className="lg-pager-thumb-cont">
                        <span className="lg-caret" />
                        <img src={item.thumb} alt={item.alt ?? ''} />
                    </div>
                </span>
            ))}
            <span ref={wormRef} className="lg-pager-worm" aria-hidden="true">
                <i className="lg-pager-worm-cap" />
                <i className="lg-pager-worm-body" />
                <i className="lg-pager-worm-cap" />
            </span>
        </div>
    );
}

const Pager: LgPlugin<PagerSettings> = {
    name: 'pager',
    defaults: pagerSettings,
    slots: {
        components: PagerList,
    },
};

declare module '../../types' {
    interface LightGalleryPluginSettings {
        pager: Partial<PagerSettings>;
    }
}

export default Pager;
