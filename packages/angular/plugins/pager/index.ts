import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import {
    LG_PLUGIN_CONTEXT,
    createWormDriver,
    type LgFeature,
} from '@lightgallery/angular';

/** Pager feature (2.x `lg-pager`): dot navigation with thumb popovers. */

export interface PagerSettings {
    /** Enable the pager. */
    pager: boolean;
}

export const pagerSettings: PagerSettings = {
    pager: true,
};

@Component({
    selector: 'lg-pager-list',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (settings().pager) {
        <div
            #row
            class="lg-pager-outer"
            [class.lg-pager-hover]="hover()"
            (mouseover)="onMouseOver()"
            (mouseout)="onMouseOut()"
        >
            @for (item of ctx.items(); track $index) {
            <span
                class="lg-pager-cont"
                [class.lg-pager-active]="$index === currentIndex()"
                [attr.data-lg-item-id]="$index"
                (click)="ctx.actions.goToSlide($index)"
            >
                <span class="lg-pager"></span>
                <div class="lg-pager-thumb-cont">
                    <span class="lg-caret"></span>
                    <img
                        [attr.src]="item.thumb ?? null"
                        [alt]="item.alt ?? ''"
                    />
                </div>
            </span>
            }
            <!-- The active mark: a capsule that stretches toward the
                 neighbour with the navigation's travel and contracts on
                 arrival. Styles only, per frame, no change detection. -->
            <span #worm class="lg-pager-worm" aria-hidden="true"
                ><i class="lg-pager-worm-cap"></i
                ><i class="lg-pager-worm-body"></i
                ><i class="lg-pager-worm-cap"></i
            ></span>
        </div>
        }
    `,
})
export class LgPagerListComponent {
    protected readonly ctx = inject(LG_PLUGIN_CONTEXT);
    protected readonly settings = computed(
        () => this.ctx.settings() as unknown as PagerSettings,
    );
    protected readonly currentIndex = computed(
        () => this.ctx.state().currentIndex,
    );
    protected readonly hover = signal(false);
    private hoverTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly rowEl = viewChild<ElementRef<HTMLDivElement>>('row');
    private readonly wormEl = viewChild<ElementRef<HTMLSpanElement>>('worm');
    // The dots are measured once the row is on screen.
    private readonly worm = createWormDriver({
        el: () => this.wormEl()?.nativeElement ?? null,
        row: () => this.rowEl()?.nativeElement ?? null,
        motion: () => this.ctx.settings().motion,
    });
    private measureTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly landWorm = () => {
        this.worm.invalidate();
        if (!this.ctx.travelInProgress()) {
            this.worm.paint(this.ctx.state().currentIndex);
        }
    };

    constructor() {
        const unsubscribePosition = this.ctx.subscribePosition((travel) =>
            this.worm.onTravel(travel),
        );
        afterNextRender(() => {
            window.addEventListener('resize', this.landWorm);
        });
        // The capsule lands on the current dot outside a travel; the row
        // is measured again once the container is visible.
        effect(() => {
            this.currentIndex();
            this.ctx.items();
            this.wormEl();
            const open = this.ctx.state().open;
            this.landWorm();
            if (this.measureTimer !== null) {
                clearTimeout(this.measureTimer);
            }
            if (open) {
                this.measureTimer = setTimeout(this.landWorm, 50);
            }
        });
        inject(DestroyRef).onDestroy(() => {
            unsubscribePosition();
            window.removeEventListener('resize', this.landWorm);
            if (this.measureTimer !== null) {
                clearTimeout(this.measureTimer);
            }
            if (this.hoverTimer !== null) {
                clearTimeout(this.hoverTimer);
            }
        });
    }

    protected onMouseOver(): void {
        if (this.hoverTimer !== null) {
            clearTimeout(this.hoverTimer);
            this.hoverTimer = null;
        }
        this.hover.set(true);
    }

    protected onMouseOut(): void {
        this.hoverTimer = setTimeout(() => this.hover.set(false), 0);
    }
}

export function withPager(
    options: Partial<PagerSettings> = {},
): LgFeature<PagerSettings> {
    return {
        name: 'pager',
        defaults: pagerSettings,
        options,
        slots: {
            components: LgPagerListComponent,
        },
    };
}
