import '@testing-library/jest-dom';
import lightGallery from '../src';
import Zoom from '../src/plugins/zoom/lg-zoom';

const setup = () => {
    document.body.innerHTML = `<div id="lightGallery">
            <a href="a.png"><img src="b.png" /></a>
            <a href="c.png"><img src="d.png" /></a>
        </div>`;
    return lightGallery(
        document.getElementById('lightGallery') as HTMLElement,
        {
            plugins: [Zoom],
        },
    );
};

describe('closed gallery pointer handlers', () => {
    let errors: string[];
    const onError = (event: ErrorEvent) => {
        errors.push(event.message);
        event.preventDefault();
    };

    beforeEach(() => {
        errors = [];
        window.addEventListener('error', onError);
    });

    afterEach(() => {
        window.removeEventListener('error', onError);
        document.body.innerHTML = '';
        jest.useRealTimers();
    });

    const setupAndRegisterHandlers = () => {
        jest.useFakeTimers();
        setup();
        // core registers enableDrag/enableSwipe inside a 50 ms timeout
        jest.advanceTimersByTime(50);
    };

    it('mousedown while closed does not throw', () => {
        setupAndRegisterHandlers();
        document
            .querySelector('.lg-outer')!
            .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(errors).toEqual([]);
    });

    it('touchstart while closed does not throw', () => {
        setupAndRegisterHandlers();
        const event = new Event('touchstart', {
            bubbles: true,
            cancelable: true,
        });
        Object.defineProperty(event, 'touches', {
            value: [{ pageX: 10, pageY: 10 }],
        });
        document.querySelector('.lg-inner')!.dispatchEvent(event);
        expect(errors).toEqual([]);
    });
});
