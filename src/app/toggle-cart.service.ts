import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class ToggleCartService {

  private isVisible = new BehaviorSubject<boolean>(false); // Startwert: false
  isVisible$ = this.isVisible.asObservable(); // Observable für Komponenten

  /** Element, aus dem das Warenkorb-Popover heraus aufgeht (der Warenkorb-Button in der Navbar). */
  anchor?: HTMLElement;

  get visible(): boolean {
    return this.isVisible.value;
  }

  toggle(anchor?: HTMLElement) {
    if (anchor) this.anchor = anchor;
    this.isVisible.next(!this.isVisible.value); // Zustand umschalten
  }

  open(anchor?: HTMLElement) {
    if (anchor) this.anchor = anchor;
    if (!this.isVisible.value) this.isVisible.next(true);
  }

  close() {
    if (this.isVisible.value) this.isVisible.next(false);
  }
}
