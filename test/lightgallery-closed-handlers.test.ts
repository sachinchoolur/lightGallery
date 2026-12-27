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
    });

    it('mousedown while closed does not throw', () => {
        setup();
        document
            .querySelector('.lg-outer')!
            .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        expect(errors).toEqual([]);
    });

    it('touchstart while closed does not throw', () => {
        setup();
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
