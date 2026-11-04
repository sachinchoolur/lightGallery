export interface AutoplayStrings {
    toggleAutoplay: string;
}

export interface AutoplaySettings {
    /**
     * Enable autoplay plugin
     */
    autoplay: boolean;

    /**
     * Enable slideshow autoplay
     */
    slideShowAutoplay: boolean;

    /**
     * The time (in ms) between each auto transition.
     * The countdown starts once the slide on screen has loaded, so a slow
     * connection never advances past an image before it is visible.
     */
    slideShowInterval: number;

    /**
     * Show autoplay progressBar
     */
    progressBar: boolean;

    /**
     * If false autoplay will be stopped after first user action
     */
    forceSlideShowAutoplay: boolean;

    /**
     * Show/hide autoplay controls.
     */
    autoplayControls: boolean;

    /**
     * Ken Burns during the slideshow: while a slide dwells, its photo
     * scales from 1 to 1.06 about the item's `focalPoint` (the centre
     * when unset), so the show drifts toward what matters. A touch, a
     * drag or a stop eases it back instead of snapping. Off under
     * reduced motion.
     * @version 3.3
     * See <a href="/docs/settings/#kenBurns">kenBurns</a>.
     */
    kenBurns: boolean;

    /**
     * Specify where the autoplay controls should be appended.
     */
    appendAutoplayControlsTo: string;

    /**
     * Custom translation strings for aria-labels
     * @deprecated Set these labels on the core `strings` object instead,
     * every user-facing string lives in that one contract. An explicitly set
     * key here still wins (alias).
     */
    autoplayPluginStrings?: Partial<AutoplayStrings>;
}
export const autoplaySettings: AutoplaySettings = {
    autoplay: true,
    slideShowAutoplay: false,
    slideShowInterval: 5000,
    progressBar: true,
    forceSlideShowAutoplay: false,
    autoplayControls: true,
    kenBurns: false,
    appendAutoplayControlsTo: '.lg-toolbar',
};
