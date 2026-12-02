import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

@Directive({
  selector: '[appShelfScroll]',
  host: {
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(pointerup)': 'finish($event)',
    '(pointercancel)': 'finish($event)',
    '(lostpointercapture)': 'finish($event)',
    '(wheel)': 'onWheel($event)',
    '(scroll)': 'highlightCenter()',
    '(scrollend)': 'wrap()',
  },
})
export class ShelfScroll {
  private readonly viewport = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);
  private readonly motion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private pointer?: { id: number; x: number; left: number };
  private autoplayTimer?: number;
  private centeredCard?: Element;

  constructor() {
    afterNextRender(() => {
      this.scrollTo(this.cycleWidth);
      this.highlightCenter();
      const onResize = () => this.highlightCenter();
      window.addEventListener('resize', onResize);
      this.destroyRef.onDestroy(() => window.removeEventListener('resize', onResize));
      this.scheduleAutoplay();
      this.destroyRef.onDestroy(() => window.clearTimeout(this.autoplayTimer));
    });
  }

  start(event: PointerEvent): void {
    if (!event.isPrimary || event.button !== 0) return;
    window.clearTimeout(this.autoplayTimer);
    this.pointer = { id: event.pointerId, x: event.clientX, left: this.viewport.scrollLeft };
    if (event.pointerType !== 'mouse') return;
    this.viewport.setPointerCapture(event.pointerId);
    this.viewport.classList.add('isDragging');
  }

  move(event: PointerEvent): void {
    const pointer = this.pointer;
    if (pointer?.id !== event.pointerId || event.pointerType !== 'mouse') return;
    this.viewport.scrollLeft = pointer.left + pointer.x - event.clientX;
  }

  finish(event: PointerEvent): void {
    if (this.pointer?.id !== event.pointerId) return;
    this.pointer = undefined;
    this.scheduleAutoplay();
    if (!this.viewport.classList.contains('isDragging')) return;
    const step = this.step;
    const left = this.viewport.scrollLeft;
    this.viewport.classList.remove('isDragging');
    if (step) this.scrollTo(Math.round(left / step) * step, this.motion() ? 'instant' : 'smooth');
    this.wrap();
  }

  onWheel(event: WheelEvent): void {
    if (!event.ctrlKey && (event.deltaX || (event.shiftKey && event.deltaY))) {
      this.scheduleAutoplay();
    }
  }

  private scheduleAutoplay(): void {
    window.clearTimeout(this.autoplayTimer);
    if (this.pointer) return;

    this.autoplayTimer = window.setTimeout(() => {
      const step = this.step;
      if (step && !this.motion()) {
        this.scrollTo((Math.round(this.viewport.scrollLeft / step) + 1) * step, 'smooth');
      }
      this.scheduleAutoplay();
    }, 5000);
  }

  wrap(): void {
    if (this.pointer) return;
    const width = this.cycleWidth;
    const left = this.viewport.scrollLeft;
    if (width && (left < width - 1 || left >= 2 * width - 1)) {
      this.scrollTo(width + (((Math.round(left) % width) + width) % width));
    }
  }

  highlightCenter(): void {
    const step = this.step;
    const first = this.viewport.firstElementChild;
    if (!step || !first) return;

    const center = this.viewport.scrollLeft + this.viewport.clientWidth / 2;
    const index = Math.round((center - first.getBoundingClientRect().width / 2) / step);
    const card = this.viewport.children.item(index);
    if (!card || card === this.centeredCard) return;

    this.centeredCard?.classList.remove('isCentered');
    card.classList.add('isCentered');
    this.centeredCard = card;
  }

  private get step(): number {
    const [first, second] = this.viewport.children;
    return second && first
      ? second.getBoundingClientRect().left - first.getBoundingClientRect().left
      : 0;
  }

  private get cycleWidth(): number {
    return this.step * (this.viewport.children.length / 3);
  }

  private scrollTo(left: number, behavior: ScrollBehavior = 'instant'): void {
    this.viewport.scrollTo?.({ left, behavior });
  }
}
