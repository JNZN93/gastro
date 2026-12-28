import { Component, OnInit, ViewChild } from '@angular/core';
import { environment } from '../../environments/environment';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule, HttpHeaders } from '@angular/common/http';
import { jsPDF } from 'jspdf';
import { Router } from '@angular/router';
import JsBarcode from 'jsbarcode';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MyDialogComponent } from '../my-dialog/my-dialog.component';
import { ZXingScannerComponent, ZXingScannerModule } from '@zxing/ngx-scanner';
import { BarcodeFormat } from '@zxing/browser';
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
  label_printed_sale_price?: number;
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

  constructor(private http: HttpClient, private router: Router, private dialog: MatDialog, private offersService: OffersService) {}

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
        this.priceChangeQueueError = 'Preisänderungen konnten nicht geladen werden. Bitte die Seite neu laden.';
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
        message: 'Alle Etiketten von der Druckliste entfernen? Artikel mit geändertem Preis erscheinen beim nächsten Öffnen wieder.',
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

  generateEanBarcode(ean: string): string {
    const canvas = document.createElement('canvas');
    try {
      // EAN-Code bereinigen (nur Zahlen)
      const cleanEan = ean.replace(/\D/g, '');
      
      // Format basierend auf der Länge bestimmen
      let format: string;
      let width: number;
      
      switch (cleanEan.length) {
        case 8:
          format = 'EAN8';
          width = 1.2;
          break;
        case 12:
          format = 'UPC';
          width = 1.5;
          break;
        case 13:
          format = 'EAN13';
          width = 1.5;
          break;
        default:
          // Fallback für andere Längen - versuche CODE128
          format = 'CODE128';
          width = 1.0;
          break;
      }
      
      JsBarcode(canvas, cleanEan, {
        format: format,
        width: width,
        height: 30,
        displayValue: false,
        margin: 0,
        background: '#ffffff',
        lineColor: '#000000'
      });
      
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.error('Error generating barcode for EAN:', ean, error);
      return '';
    }
  }

  generatePdf(): void {
    if (this.selectedProducts.length === 0) {
      alert('Bitte wählen Sie mindestens ein Produkt aus.');
      return;
    }

    const doc = new jsPDF();

    // Grid-Layout Einstellungen für 7x2 Grid (14 Etiketten pro Seite)
    const startY = 20;
    const cardWidth = 85;
    const cardHeight = 35; // Erhöht für Barcode
    const marginX = 10;
    const marginY = 4; // Reduzierter Abstand zwischen Reihen
    const cardsPerRow = 2;
    const rowsPerPage = 6; // 6 Reihen pro Seite (reduziert wegen größerer Karten)
    const cardsPerPage = cardsPerRow * rowsPerPage; // 12 Etiketten pro Seite
    const startX = 14;

    let currentX = startX;
    let currentY = startY;
    let cardIndex = 0;

    this.selectedProducts.forEach((product, index) => {
      // Neue Seite nach 12 Etiketten (6 Reihen x 2 Spalten)
      if (index > 0 && index % cardsPerPage === 0) {
        doc.addPage();
        currentY = startY;
        currentX = startX;
        cardIndex = 0;
      }

      // Produktkarte zeichnen
      // Rahmen
      doc.setLineWidth(0.5);
      doc.rect(currentX, currentY, cardWidth, cardHeight);

      // Produktname (Etikettenformat)
      const labelFormat = `${product.article_text}`
      
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      
      // Text umbrechen falls zu lang
      const maxWidth = cardWidth - 6;
      const lines = doc.splitTextToSize(labelFormat, maxWidth);
      
      let textY = currentY + 6;
      lines.forEach((line: string, lineIndex: number) => {
        if (lineIndex < 2) { // Maximal 2 Zeilen
          doc.text(line, currentX + 3, textY);
          textY += 4;
        }
      });

      // Artikelnummer
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.text(`Art.-Nr.: ${product.article_number}`, currentX + 3, currentY + 16);

      // EAN falls vorhanden
      if (product.ean) {
        doc.setFontSize(7);
        doc.text(`EAN: ${product.ean}`, currentX + 3, currentY + 20);
        
        // EAN Barcode generieren und hinzufügen
        const barcodeDataUrl = this.generateEanBarcode(product.ean);
        if (barcodeDataUrl) {
          const barcodeWidth = 30;
          const barcodeHeight = 6;
          doc.addImage(barcodeDataUrl, 'PNG', currentX + 3, currentY + 22, barcodeWidth, barcodeHeight);
        }
      }

      // Preis rechts platzieren - Angebotspreis verwenden wenn verfügbar
      let displayPrice = product.sale_price;
      let isOfferPrice = false;

      if (product.has_active_offer && product.use_offer_price && product.offer_price) {
        displayPrice = product.offer_price;
        isOfferPrice = true;
      }

            if (displayPrice) {
        // Angebot Badge über dem Preis
        if (isOfferPrice) {
          doc.setFontSize(8);
          doc.setFont('helvetica', 'bold');
          doc.setFillColor(220, 38, 38); // Rot
          doc.rect(currentX + cardWidth - 25, currentY + 15, 22, 5, 'F');
          doc.setTextColor(255, 255, 255); // Weiß
          doc.text('ANGEBOT', currentX + cardWidth - 23, currentY + 18.5);
          doc.setTextColor(0, 0, 0); // Schwarz zurücksetzen
        }

        doc.setFontSize(16);
        doc.setFont('helvetica', 'bold');

        // Preis in Rot bei Angeboten
        if (isOfferPrice) {
          doc.setTextColor(220, 38, 38); // Rot
        }

        const priceText = `€ ${displayPrice.toFixed(2).replace('.', ',')}`;
        const priceWidth = doc.getTextWidth(priceText);
        doc.text(priceText, currentX + cardWidth - priceWidth - 3, currentY + (isOfferPrice ? 26 : 24));

        // Textfarbe zurücksetzen
        if (isOfferPrice) {
          doc.setTextColor(0, 0, 0); // Schwarz
        }

        // MwSt.-Information unter dem Preis
        if (product.tax_code) {
          doc.setFontSize(6);
          doc.setFont('helvetica', 'normal');
          const taxText = product.tax_code === 1 ? 'zzgl. 19% MwSt.' :
                         product.tax_code === 2 ? 'zzgl. 7% MwSt.' :
                         ` zzgl. ${product.tax_code}% MwSt.`;
          const taxWidth = doc.getTextWidth(taxText);
          doc.text(taxText, currentX + cardWidth - taxWidth - 3, currentY + (isOfferPrice ? 30 : 28));
        }
      }

      // Kleine Trennlinie
      doc.setLineWidth(0.2);

      // Index/Nummer
      doc.setFontSize(8);
      doc.setFont('helvetica', 'italic');

      // Nächste Position berechnen
      cardIndex++;
      if (cardIndex % cardsPerRow === 0) {
        // Neue Zeile
        currentX = startX;
        currentY += cardHeight + marginY;
      } else {
        // Nächste Spalte
        currentX += cardWidth + marginX;
      }
    });


    // PDF öffnen
    doc.autoPrint();
    const pdfUrl = doc.output('bloburl');
    window.open(pdfUrl, '_blank');
    this.confirmLabelsPrintedAfterPrint();
  }

  generateFullPagePdf(): void {
    if (this.selectedProducts.length === 0) {
      alert('Bitte wählen Sie mindestens ein Produkt aus.');
      return;
    }

    const doc = new jsPDF('landscape'); // Querformat (Landscape)

    this.selectedProducts.forEach((product, index) => {
      // Neue Seite für jedes Produkt (außer dem ersten)
      if (index > 0) {
        doc.addPage();
      }

      // DIN A4 Querformat: 297mm x 210mm
      const pageWidth = 297;
      const pageHeight = 210;
      const margin = 20;
      const contentWidth = pageWidth - (2 * margin);
      const contentHeight = pageHeight - (2 * margin);

      // Rahmen für die gesamte Seite
      doc.setLineWidth(1);
      doc.rect(margin, margin, contentWidth, contentHeight);

      // Produktname (dynamische Schriftgröße für eine Zeile)
      doc.setFont('helvetica', 'bold');
      const productName = product.article_text;
      const maxNameWidth = contentWidth - 20;
      
      // Dynamische Schriftgröße: Starte mit 48 und reduziere bis es passt
      let fontSize = 48;
      let nameLines: string[] = [];
      
      while (fontSize > 8) {
        doc.setFontSize(fontSize);
        nameLines = doc.splitTextToSize(productName, maxNameWidth);
        if (nameLines.length <= 1) {
          break; // Text passt in eine Zeile
        }
        fontSize -= 2; // Reduziere Schriftgröße um 2
      }
      
      // Verwende die gefundene Schriftgröße
      doc.setFontSize(fontSize);
      let nameY = margin + 40;
      nameLines.forEach((line: string, lineIndex: number) => {
        if (lineIndex < 1) { // Nur eine Zeile
          doc.text(line, margin + 10, nameY);
        }
      });

      // Artikelnummer (mittelgroß)
      doc.setFontSize(18);
      doc.setFont('helvetica', 'normal');
      doc.text(`Artikelnummer: ${product.article_number}`, margin + 10, nameY + 20);

      // EAN falls vorhanden
      if (product.ean) {
        doc.setFontSize(16);
        doc.text(`EAN: ${product.ean}`, margin + 10, nameY + 40);
        
        // EAN Barcode (größer für DIN A4)
        const barcodeDataUrl = this.generateEanBarcode(product.ean);
        if (barcodeDataUrl) {
          const barcodeWidth = 80;
          const barcodeHeight = 20;
          doc.addImage(barcodeDataUrl, 'PNG', margin + 10, nameY + 50, barcodeWidth, barcodeHeight);
        }
      }

      // Preis (sehr groß und prominent) - Angebotspreis verwenden wenn verfügbar
      let displayPrice = product.sale_price;
      let isOfferPrice = false;

      if (product.has_active_offer && product.use_offer_price && product.offer_price) {
        displayPrice = product.offer_price;
        isOfferPrice = true;
      }

                        if (displayPrice) {
        // Angebot Badge weit über dem Preis
        if (isOfferPrice) {
          doc.setFontSize(16);
          doc.setFont('helvetica', 'bold');
          doc.setFillColor(220, 38, 38); // Rot
          doc.rect(pageWidth - margin - 55, pageHeight - margin - 110, 50, 10, 'F');
          doc.setTextColor(255, 255, 255); // Weiß
          doc.text('ANGEBOT', pageWidth - margin - 52, pageHeight - margin - 104);
          doc.setTextColor(0, 0, 0); // Schwarz zurücksetzen
        }

        doc.setFontSize(96);
        doc.setFont('helvetica', 'bold');

        // Preis in Rot bei Angeboten
        if (isOfferPrice) {
          doc.setTextColor(220, 38, 38); // Rot
        }

        const priceText = `€ ${displayPrice.toFixed(2).replace('.', ',')}`;
        const priceWidth = doc.getTextWidth(priceText);
        const priceX = pageWidth - margin - priceWidth - 10;
        const priceY = pageHeight - margin - 60;
        doc.text(priceText, priceX, priceY);

        // Textfarbe zurücksetzen
        if (isOfferPrice) {
          doc.setTextColor(0, 0, 0); // Schwarz
        }

        // MwSt.-Information unter dem Preis
        if (product.tax_code) {
          doc.setFontSize(14);
          doc.setFont('helvetica', 'normal');
          const taxText = product.tax_code === 1 ? 'zzgl. 19% MwSt.' :
                         product.tax_code === 2 ? 'zzgl. 7% MwSt.' :
                         `zzgl. ${product.tax_code}% MwSt.`;
          const taxWidth = doc.getTextWidth(taxText);
          const taxX = pageWidth - margin - taxWidth - 10;
          doc.text(taxText, taxX, priceY + 15);
        }
      }

      // Zusätzliche Produktinformationen (falls vorhanden)
      let infoY = nameY + 80;
      
      if (product.brand) {
        doc.setFontSize(14);
        doc.setFont('helvetica', 'normal');
        doc.text(`Marke: ${product.brand}`, margin + 10, infoY);
        infoY += 15;
      }

      if (product.category) {
        doc.setFontSize(14);
        doc.setFont('helvetica', 'normal');
        doc.text(`Kategorie: ${product.category}`, margin + 10, infoY);
        infoY += 15;
      }


    });

    // PDF öffnen
    doc.autoPrint();
    const pdfUrl = doc.output('bloburl');
    window.open(pdfUrl, '_blank');
    this.confirmLabelsPrintedAfterPrint();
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

  getPriceChangeCount(): number {
    return this.selectedProducts.filter((p) => p.price_change_pending).length;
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
