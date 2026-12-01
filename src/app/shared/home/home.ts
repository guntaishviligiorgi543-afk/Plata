import { afterNextRender, Component, ElementRef, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

interface SlideDrag {
  pointerId: number;
  startX: number;
  startScroll: number;
  startSlide: number;
  moved: boolean;
}

@Component({
  imports: [RouterLink],
  selector: 'app-home',
  styleUrls: ['./home.css', './categories.css'],
  templateUrl: './home.html',
})
export class Home {
  protected readonly categories = [
    { title: 'laptops', image: 'laptop.png', tint: '#e3d7ff' },
    { title: 'phone', image: 'phone.png', tint: '#d4ebff' },
    { title: 'acssesories', image: 'acss.png', tint: '#cceee7' },
    {
      title: 'home appliances',
      image: 'Philips coffee machine with latte cup.png',
      tint: '#f8dbe9',
    },
  ];
  protected readonly categoriesPaused = signal(false);

  protected readonly slides = [
    {
      image: 'images/slide1.avif',
      title: 'Add Yours',
      description: 'you can add your own products to the store and it will fly like a rocket!',
      action: 'Add product',
      route: '/add-product',
      color: '#6243b8',
    },
    {
      image: 'images/slide2.jpg',
      title: 'or get your own',
      description: 'make wishes come true and get your dream products.',
      action: 'Find products',
      route: '/allproducts',
      color: '#126b63',
    },
    {
      image: 'images/slide3.jpg',
      title: 'trade it',
      description: 'you can offer anyting and wait',
      action: 'Trade',
      route: '/trade',
      color: '#a53950',
    },
  ];

  // The two end copies let the viewport keep moving in the same direction across the seam.
  protected readonly trackSlides = [
    this.slides[this.slides.length - 1],
    ...this.slides,
    this.slides[0],
  ];
  protected readonly activeSlide = signal(0);
  protected readonly cometSegments = Array.from({ length: 18 }, (_, index) => index);
  private readonly slider = viewChild.required<ElementRef<HTMLElement>>('slider');
  private drag?: SlideDrag;

  constructor() {
    afterNextRender({
      mixedReadWrite: () => this.scrollToTrackSlide(this.slider().nativeElement, 1, 'instant'),
    });
  }

  protected updateActiveSlide(slider: HTMLElement): void {
    const width = this.slideWidth(slider);
    if (!width) return;

    const position = slider.scrollLeft / width;
    const index = Math.round(position);
    const count = this.slides.length;
    this.activeSlide.set((index + count - 1) % count);

    if (this.drag?.moved || Math.abs(slider.scrollLeft - index * width) > 1) return;
    if (index === 0 || index === count + 1) {
      this.scrollToTrackSlide(slider, index === 0 ? count : 1, 'instant');
    }
  }

  protected goToSlide(slider: HTMLElement, index: number): void {
    this.scrollToTrackSlide(slider, index + 1);
  }

  protected stepSlide(slider: HTMLElement, direction: -1 | 1): void {
    const current = this.trackIndex(slider);
    const next = current + direction;
    const count = this.slides.length;

    if (next < 0 || next > count + 1) {
      const equivalent = current === 0 ? count : 1;
      this.scrollToTrackSlide(slider, equivalent, 'instant');
      this.scrollToTrackSlide(slider, equivalent + direction);
      return;
    }

    this.scrollToTrackSlide(slider, next);
  }

  protected onSliderKeydown(event: KeyboardEvent, slider: HTMLElement): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;

    event.preventDefault();
    if (event.target !== slider && slider.contains(event.target as Node)) {
      slider.focus({ preventScroll: true });
    }
    this.stepSlide(slider, event.key === 'ArrowRight' ? 1 : -1);
  }

  protected startDrag(event: PointerEvent, slider: HTMLElement): void {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;

    this.drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: slider.scrollLeft,
      startSlide: this.trackIndex(slider),
      moved: false,
    };
  }

  protected moveDrag(event: PointerEvent, slider: HTMLElement): void {
    const drag = this.drag;
    if (drag?.pointerId !== event.pointerId) return;

    const distance = drag.startX - event.clientX;
    if (!drag.moved) {
      if (Math.abs(distance) < 6) return;
      drag.moved = true;
      slider.setPointerCapture(event.pointerId);
      slider.classList.add('isDragging');
    }
    slider.scrollLeft = drag.startScroll + distance;
  }

  protected endDrag(event: PointerEvent, slider: HTMLElement): void {
    const drag = this.drag;
    if (drag?.pointerId !== event.pointerId) return;

    this.drag = undefined;
    if (!drag.moved) return;

    const distance = slider.scrollLeft - drag.startScroll;
    const threshold = Math.min(64, slider.clientWidth * 0.15);
    const index =
      Math.abs(distance) >= threshold ? drag.startSlide + Math.sign(distance) : drag.startSlide;
    slider.classList.remove('isDragging');
    this.scrollToTrackSlide(slider, index);
    if (Math.abs(slider.scrollLeft - index * this.slideWidth(slider)) <= 1) {
      this.updateActiveSlide(slider);
    }
  }

  protected leaveTrack(event: PointerEvent, slider: HTMLElement): void {
    if (!this.drag?.moved) this.endDrag(event, slider);
  }

  private slideWidth(slider: HTMLElement): number {
    return slider.firstElementChild?.getBoundingClientRect().width ?? 0;
  }

  private trackIndex(slider: HTMLElement): number {
    const width = this.slideWidth(slider);
    return width ? Math.round(slider.scrollLeft / width) : 1;
  }

  private scrollToTrackSlide(
    slider: HTMLElement,
    index: number,
    behavior: ScrollBehavior = 'auto',
  ): void {
    const width = this.slideWidth(slider);
    if (width) slider.scrollTo({ left: index * width, behavior });
  }
}
