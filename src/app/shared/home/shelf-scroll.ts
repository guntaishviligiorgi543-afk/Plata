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
  }

  move(event: PointerEvent): void {
    const pointer = this.pointer;
    if (pointer?.id !== event.pointerId || event.pointerType !== 'mouse') return;
    if (!this.viewport.classList.contains('isDragging')) {
      if (Math.abs(pointer.x - event.clientX) < 5) return;
      this.viewport.setPointerCapture(event.pointerId);
      this.viewport.classList.add('isDragging');
    }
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
      const end = this.viewport.scrollWidth - this.viewport.clientWidth;
      if (step && end > 1 && !this.motion() && !this.viewport.matches(':hover, :focus-within')) {
        const left = this.viewport.scrollLeft;
        this.scrollTo(left >= end - 1 ? 0 : Math.min(end, left + step), 'smooth');
      }
      this.scheduleAutoplay();
    }, 5000);
  }

  highlightCenter(): void {
    const step = this.step;
    const first = this.viewport.firstElementChild;
    if (!first) return;

    const center = this.viewport.scrollLeft + this.viewport.clientWidth / 2;
    const index = step ? Math.round((center - first.getBoundingClientRect().width / 2) / step) : 0;
    const card = this.viewport.children.item(Math.max(0, Math.min(index, this.viewport.children.length - 1)));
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

  private scrollTo(left: number, behavior: ScrollBehavior = 'instant'): void {
    this.viewport.scrollTo?.({ left, behavior });
  }
}
