import { afterNextRender, DestroyRef, Directive, ElementRef, inject } from '@angular/core';

export function loopSlides<T>(items: readonly T[], showNextPreview = false) {
  const slides: { item: T; copyOf: number | null }[] = items.map((item) => ({ item, copyOf: null }));
  if (items.length < 2) return slides;
  slides.unshift({ item: items[items.length - 1], copyOf: items.length });
  slides.push({ item: items[0], copyOf: 1 });
  if (showNextPreview) slides.push({ item: items[1], copyOf: 2 });
  return slides;
}

@Directive({
  selector: '[appShelfScroll]',
  host: {
    '(pointerdown)': 'start($event)',
    '(pointermove)': 'move($event)',
    '(window:pointerup)': 'finish($event)',
    '(pointercancel)': 'finish($event)',
    '(lostpointercapture)': 'finish($event)',
    '(dragstart)': '$event.preventDefault()',
    '(wheel)': 'onWheel($event)',
    '(scroll)': 'highlightCenter()',
    '(scrollend)': 'resetCopy()',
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
      if (this.viewport.firstElementChild?.hasAttribute('data-shelf-copy')) {
        this.scrollTo(this.step);
      }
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
    const pointer = this.pointer;
    if (pointer?.id !== event.pointerId) return;
    this.pointer = undefined;
    this.scheduleAutoplay();
    if (!this.viewport.classList.contains('isDragging')) return;
    const step = this.step;
    const left = this.viewport.scrollLeft;
    this.viewport.classList.remove('isDragging');
    if (!step) return;
    const start = Math.round(pointer.left / step);
    const distance = left - pointer.left;
    let target = Math.round(left / step);
    if (target === start && Math.abs(distance) >= Math.min(40, step / 4)) {
      target += Math.sign(distance);
    }
    this.scrollTo(target * step, this.motion() ? 'instant' : 'smooth');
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
      const hovered = window.matchMedia('(hover: hover)').matches && this.viewport.matches(':hover');
      if (step && !this.motion() && !hovered && !this.viewport.matches(':focus-within')) {
        this.resetCopy();
        this.scrollTo((Math.round(this.viewport.scrollLeft / step) + 1) * step, 'smooth');
      }
      this.scheduleAutoplay();
    }, 5000);
  }

  resetCopy(): void {
    const step = this.step;
    if (!step || this.pointer) return;
    const index = Math.round(this.viewport.scrollLeft / step);
    const original = this.viewport.children.item(index)?.getAttribute('data-shelf-copy');
    if (original != null) this.scrollTo(Number(original) * step);
  }

  highlightCenter(): void {
    const step = this.step;
    const first = this.viewport.firstElementChild;
    if (!first) return;

    const center = this.viewport.getBoundingClientRect().left + this.viewport.clientWidth / 2;
    const { left, width } = first.getBoundingClientRect();
    const index = step ? Math.round((center - left - width / 2) / step) : 0;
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
