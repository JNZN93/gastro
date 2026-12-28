import { Component, OnInit, ViewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule, HttpHeaders } from '@angular/common/http';
import { Router } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MyDialogComponent } from '../my-dialog/my-dialog.component';
import { ZXingScannerComponent, ZXingScannerModule } from '@zxing/ngx-scanner';
import { BarcodeFormat } from '@zxing/browser';
import { fullPageHtml, labelSheetHtml, printHtml } from './label-print';
import { LabelQueueService } from '../services/label-queue.service';
import { OffersService, OfferWithProducts } from '../offers.service';

interface Product {
  id: number;
  article_number: string;
  article_text: string;
  ean?: string;
  brand?: string;
  category?: string;
  price?: number;
  sale_price?: number;
  tax_code?: number;

  // Neue Angebotsfelder
  offer_name?: string;
  offer_description?: string;
  discount_percentage?: number;
  discount_amount?: number;
  offer_type?: string;
  start_date?: string;
  end_date?: string;
  offer_price?: number;
  use_offer_price?: boolean;
  has_active_offer?: boolean;
  price_change_pending?: boolean;
  label_printed_sale_price?: number | null;
}

@Component({
  selector: 'app-label-management',
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule, MatDialogModule, ZXingScannerModule],
  templateUrl: './label-management.component.html',
  // Gleiches Design wie die Produktverwaltung, eigene Regeln danach
  styleUrls: ['../product-management/product-management.component.scss', './label-management.component.scss']
})
export class LabelManagementComponent implements OnInit {
  @ViewChild(ZXingScannerComponent) scanner!: ZXingScannerComponent;
  
  products: Product[] = [];
  filteredProducts: Product[] = [];
  selectedProducts: Product[] = [];
  searchTerm: string = '';
  isLoading: boolean = false;
  isCartExpanded: boolean = false; // Cart starts collapsed by default
  isScanning = false;

  // Scanner properties
  availableDevices: MediaDeviceInfo[] = [];
  selectedDevice?: MediaDeviceInfo;
  formatsEnabled: BarcodeFormat[] = [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF
  ];

  videoConstraints: MediaTrackConstraints = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: { ideal: "environment" }
  };

  private readonly CART_STORAGE_KEY = 'label-management-cart';

  // Neue Eigenschaften für Angebote
  activeOffers: OfferWithProducts[] = [];
  isLoadingOffers: boolean = false;
  isLoadingPriceChangeQueue: boolean = false;
  priceChangeQueueError: string | null = null;

  constructor(private http: HttpClient, private router: Router, private dialog: MatDialog, private offersService: OffersService, private labelQueue: LabelQueueService) {}

  ngOnInit(): void {
    this.loadProducts();
    this.loadCartFromLocalStorage();
    this.loadActiveOffers();
  }

  loadProducts(): void {
    this.isLoading = true;
    this.http.get<Product[]>(`${environment.apiUrl}/api/products`).subscribe({
      next: (data) => {
        this.products = data;
        this.filteredProducts = [...this.products];
        this.isLoading = false;
        // After loading products, restore cart items that are still available
        this.restoreCartItems();
        // Enrich products with offer information after both products and offers are loaded
        this.enrichProductsWithOffers();
      },
      error: (error) => {
        console.error('Fehler beim Laden der Produkte:', error);
        this.isLoading = false;
      }
    });
  }

  // Neue Methode zum Laden aktiver Angebote
  loadActiveOffers(): void {
    this.isLoadingOffers = true;
    this.offersService.getAllOffersWithProducts().subscribe({
      next: (response) => {
        if (response.success && response.data) {
          // Filtere nur aktive Angebote
          this.activeOffers = response.data.filter(offer => {
            const startDate = new Date(offer.start_date);
            const endDate = new Date(offer.end_date);
            const now = new Date();

            // Setze die Zeit auf Mitternacht für besseren Vergleich
            const startDateMidnight = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
            const endDateMidnight = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
            const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            const isActive = offer.is_active &&
                             startDateMidnight <= nowMidnight &&
                             endDateMidnight >= nowMidnight;

            return isActive;
          });

          console.log('Aktive Angebote für Label-Management geladen:', this.activeOffers);

          // Enrich products with offer information after offers are loaded
          this.enrichProductsWithOffers();
        }
        this.isLoadingOffers = false;
      },
      error: (error) => {
        console.error('Fehler beim Laden der Angebote:', error);
        this.isLoadingOffers = false;
      }
    });
  }

  // Neue Methode zum Anreichern der Produkte mit Angebotsinformationen
  private enrichProductsWithOffers(): void {
    if (!this.products.length) {
      return;
    }

    this.products.forEach(product => {
      // Finde das passende Angebot für dieses Produkt
      let activeOffer: OfferWithProducts | null = null;
      let offerProduct: any = null;

      for (const offer of this.activeOffers) {
        const foundProduct = offer.products.find(op => op.product_id === product.id || op.article_number === product.article_number);
        if (foundProduct) {
          activeOffer = offer;
          offerProduct = foundProduct;
          break;
        }
      }

      if (activeOffer && offerProduct) {
        // Produkt hat ein aktives Angebot - reichere es mit Angebotsinformationen an
        product.has_active_offer = true;
        product.offer_name = activeOffer.name;
        product.offer_description = activeOffer.description;
        product.discount_percentage = activeOffer.discount_percentage;
        product.discount_amount = activeOffer.discount_amount;
        product.offer_type = activeOffer.offer_type;
        product.start_date = activeOffer.start_date;
        product.end_date = activeOffer.end_date;
        product.offer_price = offerProduct.offer_price;
        product.use_offer_price = offerProduct.use_offer_price;
      } else {
        // Produkt hat kein aktives Angebot
        product.has_active_offer = false;
        product.offer_name = undefined;
        product.offer_description = undefined;
        product.discount_percentage = undefined;
        product.discount_amount = undefined;
        product.offer_type = undefined;
        product.start_date = undefined;
        product.end_date = undefined;
        product.offer_price = undefined;
        product.use_offer_price = false;
      }
    });

    // Aktualisiere auch filteredProducts
    this.filteredProducts = [...this.products];

    console.log('Produkte mit Angebotsinformationen angereichert:', this.products.filter(p => p.has_active_offer));

    this.refreshSelectedProductsFromCatalog();
    this.syncPriceChangeQueue();
  }

  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    });
  }

  private normalizeProductId(id: number | string | undefined | null): number | null {
    if (id === undefined || id === null) {
      return null;
    }

    const numericId = Number(id);
    return Number.isNaN(numericId) ? null : numericId;
  }

  private findProductById(id: number | string): Product | undefined {
    const normalizedId = this.normalizeProductId(id);
    if (normalizedId === null) {
      return undefined;
    }

    return this.products.find((product) => this.normalizeProductId(product.id) === normalizedId);
  }

  private refreshSelectedProductsFromCatalog(): void {
    if (!this.selectedProducts.length || !this.products.length) {
      return;
    }

    this.selectedProducts = this.selectedProducts
      .map((selected) => {
        const fresh = this.findProductById(selected.id);
        if (!fresh) {
          return selected;
        }

        return {
          ...fresh,
          price_change_pending: selected.price_change_pending,
        };
      })
      .filter((selected) => this.findProductById(selected.id) !== undefined);
  }

  private syncPriceChangeQueue(): void {
    const token = localStorage.getItem('token');
    if (!token || !this.products.length) {
      return;
    }

    this.isLoadingPriceChangeQueue = true;
    this.priceChangeQueueError = null;

    this.http.get<Product[]>(
      `${environment.apiUrl}/api/products/label-reprint-queue`,
      { headers: this.getAuthHeaders() }
    ).subscribe({
      next: (queue) => {
        const queueById = new Map(queue.map((product) => [this.normalizeProductId(product.id), product]));

        // Die Produktliste kann aus dem Cache kommen. Für den Druck zählt der Preis
        // aus der Druckliste, die immer direkt aus der Datenbank gelesen wird.
        const applyQueuedPrice = (product: Product) => {
          const queued = queueById.get(this.normalizeProductId(product.id));
          if (queued) {
            product.sale_price = queued.sale_price;
            product.label_printed_sale_price = queued.label_printed_sale_price;
          }
          return !!queued;
        };

        this.products.forEach(applyQueuedPrice);
        this.selectedProducts.forEach((product) => {
          product.price_change_pending = applyQueuedPrice(product);
        });

        queue.forEach((queuedProduct) => {
          const queuedId = this.normalizeProductId(queuedProduct.id);
          if (queuedId === null) {
            return;
          }

          const alreadyInCart = this.selectedProducts.some(
            (product) => this.normalizeProductId(product.id) === queuedId
          );
          if (alreadyInCart) {
            return;
          }

          const catalogProduct = this.findProductById(queuedId);
          this.selectedProducts.push({
            ...(catalogProduct ?? { ...queuedProduct, id: queuedId }),
            price_change_pending: true,
          });
        });

        if (queue.length > 0) {
          this.isCartExpanded = true;
        }

        this.saveCartToLocalStorage();
        this.isLoadingPriceChangeQueue = false;
      },
      error: (error) => {
        console.error('Fehler beim Laden der Preisänderungs-Druckliste:', error);
        this.priceChangeQueueError = 'Neue Artikel und Preisänderungen konnten nicht geladen werden. Bitte die Seite neu laden.';
        this.isLoadingPriceChangeQueue = false;
      },
    });
  }

  private markSelectedAsPrinted(): void {
    const token = localStorage.getItem('token');
    if (!token) {
      return;
    }

    const productIds = [...new Set(
      this.selectedProducts
        .map((product) => this.normalizeProductId(product.id))
        .filter((id): id is number => id !== null)
    )];
    if (productIds.length === 0) {
      return;
    }

    this.http.post(
      `${environment.apiUrl}/api/products/label-reprint-mark-printed`,
      { productIds },
      { headers: this.getAuthHeaders() }
    ).subscribe({
      next: () => {
        this.labelQueue.refresh();
        this.selectedProducts = [];
        this.saveCartToLocalStorage();
      },
      error: (error) => {
        console.error('Fehler beim Markieren der gedruckten Etiketten:', error);
      },
    });
  }

  private confirmLabelsPrintedAfterPrint(): void {
    const dialogRef = this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Etiketten gedruckt?',
        message: 'Wurden die Etiketten erfolgreich gedruckt? Nur dann werden sie aus der Druckliste entfernt.',
        isConfirmation: true,
        confirmLabel: 'Ja, gedruckt',
        cancelLabel: 'Noch nicht'
      },
      maxWidth: '400px',
      minWidth: '300px',
    });

    dialogRef.afterClosed().subscribe((result) => {
      if (result === true) {
        this.markSelectedAsPrinted();
      }
    });
  }

  // Save cart to localStorage
  private saveCartToLocalStorage(): void {
    try {
      localStorage.setItem(this.CART_STORAGE_KEY, JSON.stringify(this.selectedProducts));
    } catch (error) {
      console.error('Fehler beim Speichern des Warenkorbs:', error);
    }
  }

  // Load cart from localStorage
  private loadCartFromLocalStorage(): void {
    try {
      const savedCart = localStorage.getItem(this.CART_STORAGE_KEY);
      if (savedCart) {
        this.selectedProducts = JSON.parse(savedCart);
      }
    } catch (error) {
      console.error('Fehler beim Laden des Warenkorbs:', error);
      this.selectedProducts = [];
    }
  }

  // Restore cart items that are still available in the products list
  private restoreCartItems(): void {
    if (this.selectedProducts.length > 0 && this.products.length > 0) {
      const availableProductIds = this.products.map(p => p.id);
      this.selectedProducts = this.selectedProducts.filter(item => 
        availableProductIds.includes(item.id)
      );
      this.saveCartToLocalStorage();
    }
  }

  filterProducts(): void {
    if (!this.searchTerm.trim()) {
      this.filteredProducts = [...this.products];
      return;
    }

    const searchTermLower = this.searchTerm.toLowerCase().trim();
    const terms = searchTermLower.split(/\s+/);
    
    // Filtere Produkte basierend auf Suchbegriffen
    const filtered = this.products.filter(product => 
      terms.every((term) =>
        product.article_number.toLowerCase().includes(term) ||
        product.article_text.toLowerCase().includes(term) ||
        (product.ean && product.ean.toLowerCase().includes(term))
      )
    );
    
    // Sortiere nach Prioritätsreihenfolge
    this.filteredProducts = filtered.sort((a, b) => {
      // Prüfe exakte Übereinstimmungen für jede Prioritätsstufe
      const aArticleNumberExact = a.article_number.toLowerCase() === searchTermLower;
      const bArticleNumberExact = b.article_number.toLowerCase() === searchTermLower;
      const aArticleTextExact = a.article_text.toLowerCase() === searchTermLower;
      const bArticleTextExact = b.article_text.toLowerCase() === searchTermLower;
      const aEanExact = a.ean?.toLowerCase() === searchTermLower;
      const bEanExact = b.ean?.toLowerCase() === searchTermLower;
      
      // Prüfe Teilübereinstimmungen (beginnend mit Suchbegriff)
      const aArticleNumberStartsWith = a.article_number.toLowerCase().startsWith(searchTermLower);
      const bArticleNumberStartsWith = b.article_number.toLowerCase().startsWith(searchTermLower);
      const aArticleTextStartsWith = a.article_text.toLowerCase().startsWith(searchTermLower);
      const bArticleTextStartsWith = b.article_text.toLowerCase().startsWith(searchTermLower);
      const aEanStartsWith = a.ean?.toLowerCase().startsWith(searchTermLower);
      const bEanStartsWith = b.ean?.toLowerCase().startsWith(searchTermLower);
      
      // Priorität 1: Exakte Übereinstimmung in article_number
      if (aArticleNumberExact && !bArticleNumberExact) return -1;
      if (!aArticleNumberExact && bArticleNumberExact) return 1;
      
      // Priorität 2: Exakte Übereinstimmung in article_text
      if (aArticleTextExact && !bArticleTextExact) return -1;
      if (!aArticleTextExact && bArticleTextExact) return 1;
      
      // Priorität 3: Exakte Übereinstimmung in ean
      if (aEanExact && !bEanExact) return -1;
      if (!aEanExact && bEanExact) return 1;
      
      // Priorität 4: Beginnt mit Suchbegriff in article_number
      if (aArticleNumberStartsWith && !bArticleNumberStartsWith) return -1;
      if (!aArticleNumberStartsWith && bArticleNumberStartsWith) return 1;
      
      // Priorität 5: Beginnt mit Suchbegriff in article_text
      if (aArticleTextStartsWith && !bArticleTextStartsWith) return -1;
      if (!aArticleTextStartsWith && bArticleTextStartsWith) return 1;
      
      // Priorität 6: Beginnt mit Suchbegriff in ean
      if (aEanStartsWith && !bEanStartsWith) return -1;
      if (!aEanStartsWith && bEanStartsWith) return 1;
      
      // Bei gleicher Priorität: zuerst nach article_number sortieren, dann nach article_text
      const articleNumberComparison = this.compareArticleNumbers(a.article_number, b.article_number);
      if (articleNumberComparison !== 0) {
        return articleNumberComparison;
      }
      return a.article_text.localeCompare(b.article_text);
    });
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.filterProducts();
    // Focus auf das Suchfeld setzen
    setTimeout(() => {
      const searchInput = document.querySelector('.search-input') as HTMLInputElement;
      if (searchInput) {
        searchInput.focus();
      }
    }, 100);
  }

  addToCart(product: Product): void {
    this.selectedProducts.push(product);
    this.saveCartToLocalStorage();
    
    // Clear search field and set focus after adding product
    this.searchTerm = '';
    this.filterProducts(); // Re-filter to show all products again
    
    setTimeout(() => {
      const searchInput = document.querySelector('.search-input') as HTMLInputElement;
      if (searchInput) {
        searchInput.focus();
      }
    }, 100);
  }

  removeFromCart(productId: number): void {
    const index = this.selectedProducts.findIndex(p => p.id === productId);
    if (index !== -1) {
      this.selectedProducts.splice(index, 1);
      this.saveCartToLocalStorage();
    }
  }

  clearCart(): void {
    const dialogRef = this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Druckliste leeren',
        message: 'Alle Etiketten von der Druckliste entfernen? Neue Artikel und Artikel mit geändertem Preis erscheinen beim nächsten Öffnen wieder.',
        isConfirmation: true,
        confirmLabel: 'Leeren',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    });

    dialogRef.afterClosed().subscribe(result => {
      if (result === true) {
        this.selectedProducts = [];
        this.saveCartToLocalStorage();
      }
    });
  }

  printLabels(): Promise<void> {
    return this.print(labelSheetHtml(this.selectedProducts));
  }

  printFullPages(): Promise<void> {
    return this.print(fullPageHtml(this.selectedProducts));
  }

  private async print(html: string): Promise<void> {
    try {
      await printHtml(html);
      this.confirmLabelsPrintedAfterPrint();
    } catch (error) {
      console.error('Druckfenster konnte nicht geöffnet werden:', error);
      alert('Das Druckfenster konnte nicht geöffnet werden. Bitte erneut versuchen.');
    }
  }

  // orgaMAX liefert geschützte Leerzeichen, damit bricht der Name mitten im Wort um
  displayName(product: Product): string {
    return product.article_text.replace(/\u00a0/g, ' ');
  }

  // Dezimalwerte kommen je nach Spalte als Zahl oder Text aus der API
  formatPrice(value: number | string | null | undefined): string {
    const price = Number(value);
    if (value === null || value === undefined || value === '' || Number.isNaN(price)) {
      return '–';
    }
    return `${price.toFixed(2).replace('.', ',')} €`;
  }

  isProductSelected(product: Product): boolean {
    return this.selectedProducts.some(p => p.id === product.id);
  }

  getProductCount(product: Product): number {
    return this.selectedProducts.filter(p => p.id === product.id).length;
  }

  getUniqueProductCount(): number {
    const uniqueIds = new Set(this.selectedProducts.map(p => p.id));
    return uniqueIds.size;
  }

  /** Neu = auf der Druckliste und noch nie ein Etikett gedruckt. */
  isNewProduct(product: Product): boolean {
    return !!product.price_change_pending && product.label_printed_sale_price == null;
  }

  getNewProductCount(): number {
    return this.selectedProducts.filter((p) => this.isNewProduct(p)).length;
  }

  getPriceChangeCount(): number {
    return this.selectedProducts.filter((p) => p.price_change_pending && !this.isNewProduct(p)).length;
  }

  toggleCart(): void {
    this.isCartExpanded = !this.isCartExpanded;
  }

  getAddToCartButtonText(product: Product): string {
    const count = this.getProductCount(product);
    if (count === 0) {
      return 'Hinzufügen';
    } else if (count === 1) {
      return 'Hinzugefügt';
    } else {
      return `Hinzugefügt (${count})`;
    }
  }

  openBarcodeScanner(): void {
    this.isScanning = true;
    navigator.mediaDevices.enumerateDevices().then(devices => {
      const videoDevices = devices.filter(d => d.kind === 'videoinput');
      this.availableDevices = videoDevices;

      // Wähle Kamera mit "back" im Namen, aber NICHT "wide", "ultra", "tele"
      const preferredCam = videoDevices.find(d => {
        const name = d.label.toLowerCase();
        return name.includes('back') &&
               !name.includes('wide') &&
               !name.includes('ultra') &&
               !name.includes('tele');
      });

      // Fallback: Erste Kamera
      this.selectedDevice = preferredCam || videoDevices[0];
    });
    this.scanner?.scanStart(); // aktiviert Kamera

    // Torch einschalten
    if (this.scanner) {
      this.scanner.torch = true;
    }
  }

  onCodeResult(result: string) {
    this.playBeep();
    this.stopScanner();
    this.searchTerm = result;
    this.filterProducts();
  }

  stopScanner() {
    this.isScanning = false;
    // Torch ausschalten
    if (this.scanner) {
      this.scanner.torch = false;
    }
    this.scanner?.reset(); // stoppt Kamera & löst Vorschau
  }

  playBeep(): void {
    const audio = new Audio('beep.mp3');
    audio.volume = 0.5;
    audio.play().catch(err => console.error('Fehler beim Abspielen des Tons:', err));
  }

  /**
   * Vergleicht zwei Artikelnummern intelligent (numerisch und alphabetisch)
   * @param a Erste Artikelnummer
   * @param b Zweite Artikelnummer
   * @returns -1 wenn a < b, 0 wenn a = b, 1 wenn a > b
   */
  private compareArticleNumbers(a: string, b: string): number {
    // Versuche numerischen Vergleich für reine Zahlen
    const aNum = parseFloat(a);
    const bNum = parseFloat(b);
    
    // Wenn beide Artikelnummern reine Zahlen sind, vergleiche sie numerisch
    if (!isNaN(aNum) && !isNaN(bNum) && a.toString() === aNum.toString() && b.toString() === bNum.toString()) {
      return aNum - bNum;
    }
    
    // Ansonsten alphabetischen Vergleich
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }
}
