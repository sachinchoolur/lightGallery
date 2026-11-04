export interface RotateStrings {
    flipVertical: string;
    flipHorizontal: string;
    rotateLeft: string;
    rotateRight: string;
}

export interface RotateSettings {
    /**
     * Enable/Disable rotate option
     */
    rotate: boolean;

    /**
     * Time, in milliseconds, a rotate or flip takes to settle. The turn
     * runs on a critically damped spring derived from it (a press
     * mid-turn continues from where the image is), and the rotate and
     * flip events fire when it rests. `0` applies the pose at once.
     * @default 400
     */
    rotateSpeed: number;

    /**
     * Enable rotate left.
     */
    rotateLeft: boolean;

    /**
     * Enable rotate right.
     */
    rotateRight: boolean;

    /**
     * Enable flip horizontal.
     */
    flipHorizontal: boolean;

    /**
     * Enable flip vertical.
     */
    flipVertical: boolean;

    /**
     * Turn the photo with two fingers on a touch device. The twist rides
     * the zoom plugin's pinch (both plugins loaded, or no twist): past a
     * small lock the photo follows the fingers' line, scaling and panning
     * with them, and settles on the nearest quarter turn when they lift,
     * a flick carrying it over. The rotate events fire as they do for the
     * buttons. See <a href="/docs/settings/#rotate-plugin">Rotate settings</a>.
     * @default true
     * @version 3.1.0
     */
    pinchToRotate: boolean;

    /**
     * Custom translation strings for aria-labels
     * @deprecated Set these labels on the core `strings` object instead,
     * every user-facing string lives in that one contract. An explicitly set
     * key here still wins (alias).
     */
    rotatePluginStrings?: Partial<RotateStrings>;
}
export const rotateSettings = {
    rotate: true,
    rotateSpeed: 400,
    rotateLeft: true,
    rotateRight: true,
    flipHorizontal: true,
    flipVertical: true,
    pinchToRotate: true,
};
