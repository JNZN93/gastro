import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { A11yModule } from '@angular/cdk/a11y';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { trigger, transition, style, animate } from '@angular/animations';
import { ZXingScannerComponent, ZXingScannerModule } from '@zxing/ngx-scanner';
import { BarcodeFormat } from '@zxing/browser';
import { PfandLink, buildPfandLinks, computeAutoPfand, isPfandArticle } from './inventory-pfand';
import { CountRequestService } from '../services/count-request.service';
import { readStoredRole } from '../pwa/session-role';
import { encodeWindows1252 } from '../utils/windows-1252.util';
import { QuantityCalculatorComponent } from './quantity-calculator/quantity-calculator.component';

interface Article {
  article_number: string;
  article_text: string;
  category: string;
  current_stock?: number;
  ean?: string;
  eans?: string[]; // Array von EANs aus product_eans Tabelle
  article_notes?: string; // Artikel-Notizen
  custom_field_1?: string | null; // Artikelnummer des hinterlegten Pfand-Artikels
  orgamax_stock_quantity?: string | null; // Bestand aus dem letzten orgaMAX-Export (Dezimalzahl als Text), null = keiner geliefert
}

/** Automatisch mitgezählter Pfand, für die Listen in "Zählung" und "Gespeichert" */
interface AutoPfandLine {
  article_number: string;
  article_text: string;
  quantity: number;
}

interface InventoryEntry {
  article_number: string;
  quantity: number;
  article_text?: string;
}

interface InventoryHistoryEntry {
  article_number: string;
  article_text?: string;
  quantity: number;
  timestamp: string; // ISO string
}

/** Reiter der Seite. 'articles' gibt es nur mobil, am Desktop ist die Artikelliste immer sichtbar. */
type InventoryView = 'articles' | 'requests' | 'session' | 'saved' | 'history';

const ARTICLES_PER_PAGE = 60;
const MAX_REQUEST_MATCHES = 8;

@Component({
  selector: 'app-inventory',
  imports: [CommonModule, FormsModule, A11yModule, ZXingScannerModule, QuantityCalculatorComponent],
  templateUrl: './inventory.component.html',
  styleUrls: ['./inventory.component.scss', './inventory-modal.scss'],
  animations: [
    trigger('fadeInOut', [
      transition(':enter', [
        style({ opacity: 0, transform: 'translateY(-10px)' }),
        animate('300ms ease-out', style({ opacity: 1, transform: 'translateY(0)' }))
      ]),
      transition(':leave', [
        animate('300ms ease-in', style({ opacity: 0, transform: 'translateY(-10px)' }))
      ])
    ])
  ]
})
export class InventoryComponent implements OnInit, OnDestroy {
  @ViewChild(ZXingScannerComponent) scanner!: ZXingScannerComponent;
  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  private focusBeforeQuantityModal: HTMLElement | null = null;
  
  articles: Article[] = [];
  filteredArticles: Article[] = [];
  inventoryEntries: InventoryEntry[] = [];
  savedInventoryEntries: InventoryEntry[] = []; // Gespeicherte Daten aus der DB
  inventoryHistory: InventoryHistoryEntry[] = []; // Historie der eingegebenen Mengen
  inputText: string = '';
  searchTerm: string = '';
  isLoading: boolean = false;
  isLoadingSavedData: boolean = false; // Loading für gespeicherte Daten
  showSuccessMessage: boolean = false;
  successMessage: string = '';
  errorMessage: string = '';
  articlesFailed: boolean = false;

  // Ansicht und Filter
  activeView: InventoryView = 'articles';
  private articlesScrollTop = 0;
  categories: string[] = [];
  selectedCategory: string = '';
  onlyUncounted: boolean = false;

  // Es wird immer nur ein Ausschnitt gerendert, beim Scrollen kommt der nächste dazu
  visibleCount: number = ARTICLES_PER_PAGE;
  private moreObserver?: IntersectionObserver;

  // Mengen je Artikelnummer und Anteile des Fortschrittsbalkens, aktualisiert über refreshCounts().
  // Im Balken zählt ein Artikel nur einmal: neu gezählt geht vor gespeichert.
  private sessionQuantities = new Map<string, number>();
  private savedQuantities = new Map<string, number>();
  progress = { saved: 0, unsaved: 0, open: 0, total: 0 };

  // Reiter "Zu zählen": vom Admin vorgemerkte Artikel. Der Server löscht die Vormerkung beim Speichern der Zählung.
  readonly isAdmin = readStoredRole() === 'admin';
  private requestedNumbers: string[] = [];
  requestedArticles: Article[] = [];
  requestsFailed: boolean = false;
  isChangingRequest: boolean = false;
  requestSearchTerm: string = '';
  requestMatches: Article[] = [];

  // Automatischer Pfand (siehe inventory-pfand.ts): Artikel → Pfand-Artikel, und je Pfand-Artikel
  // die Menge, die aus gezählten Artikeln dazukommt. Von Hand gezählter Pfand steht in den Maps oben.
  private pfandLinks = new Map<string, PfandLink>();
  private autoPfandSession = new Map<string, number>();
  private autoPfandSaved = new Map<string, number>();
  autoPfandSessionLines: AutoPfandLine[] = [];
  autoPfandSavedLines: AutoPfandLine[] = [];

  // Suche unter "Gespeichert". Leere Suche zeigt alles, aktualisiert über filterSavedEntries().
  savedSearchTerm: string = '';
  visibleSavedEntries: InventoryEntry[] = [];
  visibleAutoPfandSavedLines: AutoPfandLine[] = [];

  // Modal properties
  showQuantityModal: boolean = false;
  showCalculator: boolean = false;
  selectedArticle: Article | null = null;
  quantityInput: number = 1;
  showConfirmClearModal: boolean = false;
  showConfirmDeleteModal: boolean = false;
  selectedEntryToDelete: InventoryEntry | null = null;
  showConfirmClearAllSavedModal: boolean = false;
  clearAllPasswordFirst: string = '';
  clearAllPasswordSecond: string = '';
  clearAllPasswordError: string = '';
  private readonly clearAllPassword = '1212';
  showConfirmRemoveModal: boolean = false;
  selectedEntryToRemove: InventoryEntry | null = null;
  showConfirmSaveModal: boolean = false;

  // Scanner properties
  isScanning: boolean = false;
  availableDevices: MediaDeviceInfo[] = [];
  selectedDevice?: MediaDeviceInfo;
  formatsEnabled: BarcodeFormat[] = [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF
  ];

  // Export type toggle: true = Gesamtinventur (alle Artikel), false = Teilinventur (nur gezählte)
  isFullInventory: boolean = true;

  videoConstraints: MediaTrackConstraints = {
    width: { ideal: 1280 },
    height: { ideal: 720 },
    facingMode: { ideal: "environment" }
  };

  constructor(private http: HttpClient, private zone: NgZone, private countRequests: CountRequestService) {}

  @ViewChild('moreTrigger')
  set moreTrigger(element: ElementRef<HTMLElement> | undefined) {
    this.moreObserver?.disconnect();
    this.moreObserver = undefined;
    if (!element || typeof IntersectionObserver === 'undefined') {
      return;
    }
    this.moreObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          this.zone.run(() => this.showMoreArticles());
        }
      },
      { rootMargin: '600px 0px' }
    );
    this.moreObserver.observe(element.nativeElement);
  }

  @HostListener('document:keydown.escape')
  closeOpenDialog(): void {
    if (this.isScanning) { this.stopScanner(); }
    else if (this.showQuantityModal) { this.closeQuantityModal(); }
    else if (this.showConfirmRemoveModal) { this.cancelRemoveEntry(); }
    else if (this.showConfirmDeleteModal) { this.cancelDeleteSavedEntry(); }
    else if (this.showConfirmClearAllSavedModal) { this.cancelClearAllSavedEntries(); }
    else if (this.showConfirmClearModal) { this.cancelClearAllEntries(); }
    else if (this.showConfirmSaveModal) { this.cancelSaveInventory(); }
  }

  private getAuthHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    });
  }

  // localStorage methods for inventory persistence
  private saveInventoryToStorage(): void {
    if (this.inventoryEntries.length > 0) {
      localStorage.setItem('inventory_entries', JSON.stringify(this.inventoryEntries));
    } else {
      localStorage.removeItem('inventory_entries');
    }
  }

  private loadInventoryFromStorage(): void {
    const savedEntries = localStorage.getItem('inventory_entries');
    if (savedEntries) {
      try {
        this.inventoryEntries = JSON.parse(savedEntries);
        console.log('Inventur-Einträge aus localStorage geladen:', this.inventoryEntries.length);
      } catch (error) {
        console.error('Fehler beim Laden der gespeicherten Inventur-Einträge:', error);
        localStorage.removeItem('inventory_entries');
      }
    }
  }

  private clearInventoryStorage(): void {
    localStorage.removeItem('inventory_entries');
  }

  // Historie localStorage methods
  private saveHistoryToStorage(): void {
    if (this.inventoryHistory.length > 0) {
      // Begrenze Historie auf die letzten 1000 Einträge
      const limitedHistory = this.inventoryHistory.slice(-1000);
      localStorage.setItem('inventory_history', JSON.stringify(limitedHistory));
    } else {
      localStorage.removeItem('inventory_history');
    }
  }

  private loadHistoryFromStorage(): void {
    const savedHistory = localStorage.getItem('inventory_history');
    if (savedHistory) {
      try {
        this.inventoryHistory = JSON.parse(savedHistory);
        console.log('Inventur-Historie aus localStorage geladen:', this.inventoryHistory.length, 'Einträge');
      } catch (error) {
        console.error('Fehler beim Laden der Inventur-Historie:', error);
        localStorage.removeItem('inventory_history');
      }
    }
  }

  private addToHistory(articleNumber: string, articleText: string | undefined, quantity: number): void {
    const historyEntry: InventoryHistoryEntry = {
      article_number: articleNumber,
      article_text: articleText,
      quantity: quantity,
      timestamp: new Date().toISOString()
    };
    
    this.inventoryHistory.push(historyEntry);
    
    // Begrenze Historie auf die letzten 1000 Einträge
    if (this.inventoryHistory.length > 1000) {
      this.inventoryHistory = this.inventoryHistory.slice(-1000);
    }
    
    this.saveHistoryToStorage();
  }

  ngOnInit(): void {
    // Schaltet in styles.scss die Regeln ab, die sticky/fixed auf dieser Seite brechen
    document.body.classList.add('inventory-page');
    this.loadArticles();
    this.loadInventoryFromStorage();
    this.loadHistoryFromStorage();
    this.loadSavedInventoryData();
    this.loadCountRequests();
    this.refreshCounts();
  }

  ngOnDestroy(): void {
    document.body.classList.remove('inventory-page');
    this.moreObserver?.disconnect();
  }

  get visibleArticles(): Article[] {
    return this.filteredArticles.slice(0, this.visibleCount);
  }

  /** Unter 3 Zeichen wird nicht gesucht (siehe onSearchChange) */
  get isSearchTooShort(): boolean {
    const length = this.searchTerm.trim().length;
    return length > 0 && length < 3;
  }

  get hasFilter(): boolean {
    return !!this.searchTerm.trim() || !!this.selectedCategory || this.onlyUncounted;
  }

  showMoreArticles(): void {
    this.visibleCount += ARTICLES_PER_PAGE;
  }

  resetFilters(): void {
    this.searchTerm = '';
    this.selectedCategory = '';
    this.onlyUncounted = false;
    this.onSearchChange();
  }

  setView(view: InventoryView): void {
    if (view === this.activeView) {
      return;
    }
    // Nur mobil ersetzt der Reiter die Liste. Beim Zurückwechseln steht sie wieder an derselben Stelle.
    const replacesList = window.matchMedia('(max-width: 959.98px)').matches;
    if (replacesList && this.activeView === 'articles') {
      this.articlesScrollTop = window.scrollY;
    }
    this.activeView = view;
    if (view === 'requests') {
      this.loadCountRequests();
    }
    if (replacesList) {
      setTimeout(() => window.scrollTo({ top: view === 'articles' ? this.articlesScrollTop : 0 }));
    }
  }

  /** "BROT & BACKWAREN" -> "Brot & Backwaren" */
  categoryLabel(category: string | undefined): string {
    return (category || '').toLowerCase().replace(/(^|[\s&/-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase());
  }

  formatCount(value: number): string {
    return value.toLocaleString('de-DE');
  }

  /** Bestand aus dem letzten orgaMAX-Export. Leer, wenn orgaMAX keinen geliefert hat (z. B. Stücklisten); 0 ist ein Bestand. */
  orgamaxStockLabel(article: Article): string {
    const stock = article.orgamax_stock_quantity;
    return stock === null || stock === undefined ? '' : this.formatCount(Number(stock));
  }

  /** Nach jeder Änderung an Zählung, gespeicherten Mengen oder Artikeln aufrufen */
  private refreshCounts(): void {
    this.sessionQuantities = new Map(this.inventoryEntries.map(e => [e.article_number, e.quantity]));
    this.savedQuantities = new Map(this.savedInventoryEntries.map(e => [e.article_number, e.quantity]));
    this.autoPfandSession = computeAutoPfand(this.pfandLinks, this.sessionQuantities);
    this.autoPfandSaved = computeAutoPfand(this.pfandLinks, this.savedQuantities);
    this.autoPfandSessionLines = this.toAutoPfandLines(this.autoPfandSession);
    this.autoPfandSavedLines = this.toAutoPfandLines(this.autoPfandSaved);
    this.filterSavedEntries();

    let saved = 0;
    let unsaved = 0;
    for (const article of this.articles) {
      if (this.isInSession(article.article_number)) {
        unsaved++;
      } else if (this.isSaved(article.article_number)) {
        saved++;
      }
    }
    const total = this.articles.length;
    this.progress = { saved, unsaved, open: total - saved - unsaved, total };

    if (this.onlyUncounted) {
      this.filterArticles();
    }
  }

  /** Sucht wie die Artikelliste: Alle Begriffe müssen in Name, Nummer oder EAN vorkommen */
  filterSavedEntries(): void {
    const terms = this.savedSearchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) {
      this.visibleSavedEntries = this.savedInventoryEntries;
      this.visibleAutoPfandSavedLines = this.autoPfandSavedLines;
      return;
    }
    const articlesByNumber = new Map(this.articles.map(a => [a.article_number, a]));
    const matches = (entry: InventoryEntry) => {
      const article = articlesByNumber.get(entry.article_number);
      const fields = [entry.article_number, entry.article_text, article?.ean, ...(article?.eans ?? [])]
        .map(field => (field ?? '').toLowerCase());
      return terms.every(term => fields.some(field => field.includes(term)));
    };
    this.visibleSavedEntries = this.savedInventoryEntries.filter(matches);
    this.visibleAutoPfandSavedLines = this.autoPfandSavedLines.filter(matches);
  }

  clearSavedSearch(): void {
    this.savedSearchTerm = '';
    this.filterSavedEntries();
  }

  private matchesFilters(article: Article): boolean {
    if (this.selectedCategory && article.category !== this.selectedCategory) {
      return false;
    }
    return !this.onlyUncounted
      || !(this.isInSession(article.article_number) || this.isSaved(article.article_number));
  }

  /** In dieser Zählung erfasst, von Hand oder als automatischer Pfand */
  isInSession(articleNumber: string): boolean {
    return this.sessionQuantities.has(articleNumber) || this.autoPfandSession.has(articleNumber);
  }

  /** Gespeichert, von Hand oder als automatischer Pfand */
  isSaved(articleNumber: string): boolean {
    return this.savedQuantities.has(articleNumber) || this.autoPfandSaved.has(articleNumber);
  }

  private toAutoPfandLines(auto: Map<string, number>): AutoPfandLine[] {
    return [...auto.entries()]
      .map(([article_number, quantity]) => ({
        article_number,
        quantity,
        article_text: this.articles.find(a => a.article_number === article_number)?.article_text ?? ''
      }))
      .sort((a, b) => a.article_number.localeCompare(b.article_number));
  }

  /** Artikelnamen enthalten geschützte Leerzeichen, damit bricht der Text mitten im Wort um */
  private withBreakableNames<T extends { article_text?: string }>(items: T[]): T[] {
    return items.map(item => ({ ...item, article_text: (item.article_text ?? '').replace(/\u00a0/g, ' ') }));
  }

  loadArticles(): void {
    this.isLoading = true;
    this.articlesFailed = false;
    this.http.get<any[]>(`${environment.apiUrl}/api/inventory/products`, { headers: this.getAuthHeaders() }).subscribe({
      next: (products) => {
        this.articles = this.withBreakableNames(products);
        this.pfandLinks = buildPfandLinks(this.articles);
        this.categories = [...new Set(this.articles.map(a => a.category).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b, 'de'));
        this.refreshCounts();
        this.refreshRequests();
        this.filterArticles();
        this.isLoading = false;
      },
      error: (error) => {
        console.error('Fehler beim Laden der Artikel:', error);
        this.articlesFailed = true;
        this.isLoading = false;
      }
    });
  }

  loadCountRequests(): void {
    this.http.get<{ article_number: string }[]>(`${environment.apiUrl}/api/inventory/count-requests`, { headers: this.getAuthHeaders() }).subscribe({
      next: (requests) => {
        this.requestedNumbers = requests.map(request => request.article_number);
        this.requestsFailed = false;
        this.countRequests.count.set(requests.length);
        this.refreshRequests();
      },
      error: (error) => {
        console.error('Fehler beim Laden der Vormerkungen:', error);
        this.requestsFailed = true;
      }
    });
  }

  private refreshRequests(): void {
    const articlesByNumber = new Map(this.articles.map(a => [a.article_number, a]));
    this.requestedArticles = this.requestedNumbers
      .map(articleNumber => articlesByNumber.get(articleNumber))
      .filter((article): article is Article => !!article);
    this.filterRequestMatches();
  }

  /** Suche zum Vormerken: Alle Begriffe müssen in Name, Nummer oder EAN vorkommen */
  filterRequestMatches(): void {
    const terms = this.requestSearchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.join('').length < 3) {
      this.requestMatches = [];
      return;
    }
    const requested = new Set(this.requestedNumbers);
    this.requestMatches = this.articles.filter(article => {
      const fields = [article.article_number, article.article_text, article.ean, ...(article.eans ?? [])]
        .map(field => (field ?? '').toLowerCase());
      return !requested.has(article.article_number) && terms.every(term => fields.some(field => field.includes(term)));
    }).slice(0, MAX_REQUEST_MATCHES);
  }

  clearRequestSearch(): void {
    this.requestSearchTerm = '';
    this.filterRequestMatches();
  }

  requestCount(article: Article): void {
    this.changeRequest(this.http.post(`${environment.apiUrl}/api/inventory/count-requests`,
      { article_number: article.article_number }, { headers: this.getAuthHeaders() }));
  }

  cancelRequest(article: Article): void {
    this.changeRequest(this.http.delete(`${environment.apiUrl}/api/inventory/count-requests`,
      { headers: this.getAuthHeaders(), params: { article_number: article.article_number } }));
  }

  private changeRequest(change: Observable<unknown>): void {
    this.isChangingRequest = true;
    this.errorMessage = '';
    change.subscribe({
      next: () => {
        this.isChangingRequest = false;
        this.loadCountRequests();
      },
      error: (error) => {
        console.error('Fehler beim Ändern der Vormerkung:', error);
        this.isChangingRequest = false;
        this.errorMessage = 'Die Vormerkung wurde nicht geändert. '
          + (error.error?.error || 'Prüfen Sie die Verbindung und versuchen Sie es erneut.');
      }
    });
  }

  loadSavedInventoryData(): void {
    this.isLoadingSavedData = true;
    this.http.get<any[]>(`${environment.apiUrl}/api/inventory`, { headers: this.getAuthHeaders() }).subscribe({
      next: (savedEntries) => {
        this.savedInventoryEntries = this.withBreakableNames(savedEntries);
        this.refreshCounts();
        this.isLoadingSavedData = false;
        console.log('Gespeicherte Inventur-Daten geladen:', savedEntries.length, 'Einträge');
      },
      error: (error) => {
        console.error('Fehler beim Laden der gespeicherten Inventur-Daten:', error);
        this.isLoadingSavedData = false;
      }
    });
  }

  onSearchChange(): void {
    this.visibleCount = ARTICLES_PER_PAGE;
    this.filterArticles();
  }

  private filterArticles(): void {
    const candidates = this.articles.filter(article => this.matchesFilters(article));

    if (!this.searchTerm.trim()) {
      this.filteredArticles = candidates;
    } else {
      const trimmedTerm = this.searchTerm.trim();
      
      // Mindestlänge prüfen (außer bei EAN)
      const isEanSearch = /^\d{8}$|^\d{13}$/.test(trimmedTerm);
      if (!isEanSearch && trimmedTerm.length < 3) {
        this.filteredArticles = [];
        return;
      }

      // Mehrere Suchbegriffe unterstützen (getrennt durch Leerzeichen)
      const terms = trimmedTerm.toLowerCase().split(/\s+/);
      
      // Filtere Artikel: Alle Begriffe müssen gefunden werden (AND-Logik)
      const filtered = candidates.filter((article) => {
        return terms.every((term) => {
          // Suche nach Artikelnummer
          if (article.article_number.toLowerCase().includes(term)) {
            return true;
          }
          // Suche nach Artikeltext
          if (article.article_text.toLowerCase().includes(term)) {
            return true;
          }
          // Suche nach EAN aus products.ean (falls vorhanden)
          if (article.ean && article.ean.toLowerCase().includes(term)) {
            return true;
          }
          // Suche nach EANs aus product_eans Tabelle (Array)
          if (article.eans && Array.isArray(article.eans)) {
            const foundEan = article.eans.some(ean => 
              ean && ean.toLowerCase().includes(term)
            );
            if (foundEan) {
              return true;
            }
          }
          return false;
        });
      });

      // Intelligente Sortierung: exakte Matches zuerst, dann "starts with", dann alphabetisch
      const searchTermLower = trimmedTerm.toLowerCase();
      this.filteredArticles = filtered.sort((a, b) => {
        const aArticleNumberExact = a.article_number?.toLowerCase() === searchTermLower;
        const bArticleNumberExact = b.article_number?.toLowerCase() === searchTermLower;
        const aArticleTextExact = a.article_text.toLowerCase() === searchTermLower;
        const bArticleTextExact = b.article_text.toLowerCase() === searchTermLower;
        const aEanExact = a.ean?.toLowerCase() === searchTermLower;
        const bEanExact = b.ean?.toLowerCase() === searchTermLower;

        const aArticleNumberStartsWith = a.article_number?.toLowerCase().startsWith(searchTermLower);
        const bArticleNumberStartsWith = b.article_number?.toLowerCase().startsWith(searchTermLower);
        const aArticleTextStartsWith = a.article_text.toLowerCase().startsWith(searchTermLower);
        const bArticleTextStartsWith = b.article_text.toLowerCase().startsWith(searchTermLower);
        const aEanStartsWith = a.ean?.toLowerCase().startsWith(searchTermLower);
        const bEanStartsWith = b.ean?.toLowerCase().startsWith(searchTermLower);

        // Exakte Matches zuerst
        if (aArticleNumberExact && !bArticleNumberExact) return -1;
        if (!aArticleNumberExact && bArticleNumberExact) return 1;
        if (aArticleTextExact && !bArticleTextExact) return -1;
        if (!aArticleTextExact && bArticleTextExact) return 1;
        if (aEanExact && !bEanExact) return -1;
        if (!aEanExact && bEanExact) return 1;
        
        // Dann "starts with" Matches
        if (aArticleNumberStartsWith && !bArticleNumberStartsWith) return -1;
        if (!aArticleNumberStartsWith && bArticleNumberStartsWith) return 1;
        if (aArticleTextStartsWith && !bArticleTextStartsWith) return -1;
        if (!aArticleTextStartsWith && bArticleTextStartsWith) return 1;
        if (aEanStartsWith && !bEanStartsWith) return -1;
        if (!aEanStartsWith && bEanStartsWith) return 1;

        // Dann nach Artikelnummer sortieren (intelligent)
        const articleNumberComparison = this.compareArticleNumbers(a.article_number, b.article_number);
        if (articleNumberComparison !== 0) {
          return articleNumberComparison;
        }
        
        // Zuletzt alphabetisch nach Artikeltext
        return a.article_text.localeCompare(b.article_text);
      });
    }
  }

  /**
   * Vergleicht zwei Artikelnummern intelligent (numerisch und alphabetisch)
   * @param a Erste Artikelnummer
   * @param b Zweite Artikelnummer
   * @returns -1 wenn a < b, 0 wenn a = b, 1 wenn a > b
   */
  private compareArticleNumbers(a: string | undefined, b: string | undefined): number {
    // Behandle undefined/null Werte
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;
    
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

  clearSearch(): void {
    this.searchTerm = '';
    this.onSearchChange();
  }

  parseInventoryInput(): void {
    if (!this.inputText.trim()) {
      return;
    }

    const lines = this.inputText.trim().split('\n');
    const newEntries: InventoryEntry[] = [];

    lines.forEach(line => {
      const trimmedLine = line.trim();
      if (trimmedLine && trimmedLine.includes(';')) {
        const parts = trimmedLine.split(';');
        if (parts.length >= 2) {
          const articleNumber = parts[0].trim();
          const quantity = parseInt(parts[1].trim(), 10);

          if (articleNumber && !isNaN(quantity)) {
            // Prüfe ob Artikel existiert
            const existingArticle = this.articles.find(a => a.article_number === articleNumber);
            if (existingArticle) {
              const existingEntry = newEntries.find(e => e.article_number === articleNumber);
              if (existingEntry) {
                // Wenn Artikel bereits in der Eingabe vorhanden, Menge addieren
                existingEntry.quantity += quantity;
              } else {
                newEntries.push({
                  article_number: articleNumber,
                  quantity: quantity,
                  article_text: existingArticle.article_text
                });
              }
            }
          }
        }
      }
    });

    // Füge neue Einträge zu bestehenden hinzu
    newEntries.forEach(newEntry => {
      // Historie speichern
      this.addToHistory(
        newEntry.article_number,
        newEntry.article_text,
        newEntry.quantity
      );
      
      const existingIndex = this.inventoryEntries.findIndex(e => e.article_number === newEntry.article_number);
      if (existingIndex >= 0) {
        this.inventoryEntries[existingIndex].quantity += newEntry.quantity;
      } else {
        this.inventoryEntries.push(newEntry);
      }
    });

    // Sortiere nach Artikelnummer
    this.inventoryEntries.sort((a, b) => a.article_number.localeCompare(b.article_number));
    
    // Speichere in localStorage
    this.saveInventoryToStorage();
    this.refreshCounts();
    
    // Leere Eingabe
    this.inputText = '';
  }

  removeEntry(articleNumber: string): void {
    const entry = this.inventoryEntries.find(e => e.article_number === articleNumber);
    if (entry) {
      this.selectedEntryToRemove = entry;
      this.showConfirmRemoveModal = true;
    }
  }

  confirmRemoveEntry(): void {
    if (!this.selectedEntryToRemove) {
      return;
    }

    const articleNumber = this.selectedEntryToRemove.article_number;
    this.inventoryEntries = this.inventoryEntries.filter(entry => entry.article_number !== articleNumber);
    // Speichere in localStorage
    this.saveInventoryToStorage();
    this.refreshCounts();
    this.showConfirmRemoveModal = false;
    this.selectedEntryToRemove = null;
  }

  cancelRemoveEntry(): void {
    this.showConfirmRemoveModal = false;
    this.selectedEntryToRemove = null;
  }

  clearAllEntries(): void {
    if (this.inventoryEntries.length === 0) {
      return;
    }
    this.showConfirmClearModal = true;
  }

  confirmClearAllEntries(): void {
    this.inventoryEntries = [];
    // Speichere in localStorage (leert den Storage)
    this.saveInventoryToStorage();
    this.refreshCounts();
    this.showConfirmClearModal = false;
  }

  cancelClearAllEntries(): void {
    this.showConfirmClearModal = false;
  }

  saveInventory(): void {
    if (this.inventoryEntries.length === 0) {
      return;
    }
    this.showConfirmSaveModal = true;
  }

  confirmSaveInventory(): void {
    if (this.inventoryEntries.length === 0) {
      this.showConfirmSaveModal = false;
      return;
    }

    this.isLoading = true;
    this.errorMessage = '';
    this.showConfirmSaveModal = false;
    
    const inventoryData = {
      entries: this.inventoryEntries.map(entry => ({
        article_number: entry.article_number,
        quantity: entry.quantity
      }))
    };

    this.http.post<any>(`${environment.apiUrl}/api/inventory`, inventoryData, { headers: this.getAuthHeaders() }).subscribe({
      next: (response) => {
        console.log('Lagerbestand gespeichert:', response);
        this.isLoading = false;
        this.showSuccessMessage = true;
        this.successMessage = response.message || `${this.inventoryEntries.length} Artikel wurden erfolgreich inventarisiert.`;
        
        // Inventur-Einträge zurücksetzen
        this.inventoryEntries = [];
        
        // localStorage nach erfolgreichem Speichern leeren
        this.clearInventoryStorage();
        this.refreshCounts();
        
        // Gespeicherte Daten neu laden, gezählte Vormerkungen sind jetzt erledigt
        this.loadSavedInventoryData();
        this.loadCountRequests();
        
        // Nach 3 Sekunden Nachricht ausblenden
        setTimeout(() => {
          this.showSuccessMessage = false;
        }, 3000);
      },
      error: (error) => {
        console.error('Fehler beim Speichern des Lagerbestands:', error);
        this.isLoading = false;
        this.errorMessage = 'Die Inventur wurde nicht gespeichert. Ihre Zählung ist noch auf diesem Gerät. '
          + (error.error?.error || 'Prüfen Sie die Verbindung und speichern Sie erneut.');
      }
    });
  }

  cancelSaveInventory(): void {
    this.showConfirmSaveModal = false;
  }

  exportInventory(): void {
    this.isLoading = true;
    
    // Lade alle verfügbaren Artikel für Inventur und alle Inventur-Einträge parallel
    this.http.get<any[]>(`${environment.apiUrl}/api/inventory/products`, { headers: this.getAuthHeaders() }).subscribe({
      next: (availableProducts) => {
        // Lade alle Inventur-Einträge aus der Datenbank
        this.http.get<any[]>(`${environment.apiUrl}/api/inventory`, { headers: this.getAuthHeaders() }).subscribe({
          next: (dbEntries) => {
            // Erstelle Map für schnellen Zugriff auf Inventur-Einträge
            const inventoryMap = new Map<string, number>();
            dbEntries.forEach(entry => {
              inventoryMap.set(entry.article_number, entry.quantity);
            });

            // Pfand: von Hand gezählte Menge plus die Menge aller gezählten Artikel, die auf ihn verweisen
            const autoPfand = computeAutoPfand(buildPfandLinks(availableProducts), inventoryMap);

            // Erstelle Export-Liste: Alle verfügbaren Artikel mit ihren Mengen (0 wenn kein Eintrag)
            let exportEntries = availableProducts.map(product => {
              const quantity = (inventoryMap.get(product.article_number) || 0) + (autoPfand.get(product.article_number) || 0);
              return {
                article_number: product.article_number,
                quantity: quantity
              };
            });

            // Bei Teilinventur: Nur Artikel mit Menge > 0 und bewusst mit 0 gezählte exportieren
            if (!this.isFullInventory) {
              exportEntries = exportEntries.filter(entry => entry.quantity > 0 || inventoryMap.get(entry.article_number) === 0);
            }

            // Sortiere nach Artikelnummer
            exportEntries.sort((a, b) => a.article_number.localeCompare(b.article_number));

            // Erstelle CSV-Content
            const csvContent = exportEntries
              .map(entry => `${entry.article_number};${entry.quantity}`)
              .join('\n');
            
            // Windows-1252 statt UTF-8: Sonst erkennt orgaMAX Artikelnummern mit Umlaut oder ß nicht
            const exportType = this.isFullInventory ? 'gesamt' : 'teil';
            const blob = new Blob([encodeWindows1252(csvContent)], { type: 'text/csv;charset=windows-1252' });
            const link = document.createElement('a');
            const url = URL.createObjectURL(blob);
            link.setAttribute('href', url);
            link.setAttribute('download', `inventur_${exportType}_${new Date().toISOString().split('T')[0]}.csv`);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            
            this.isLoading = false;
            const entriesWithQuantity = exportEntries.filter(e => e.quantity > 0).length;
            const exportTypeLabel = this.isFullInventory ? 'Gesamtinventur' : 'Teilinventur';
            console.log(`${exportTypeLabel} abgeschlossen: ${exportEntries.length} Artikel exportiert (${entriesWithQuantity} mit Menge > 0${this.isFullInventory ? `, ${exportEntries.length - entriesWithQuantity} mit Menge 0` : ''}).`);
          },
          error: (error) => {
            console.error('Fehler beim Laden der Inventur-Einträge:', error);
            alert('Fehler beim Laden der Inventur-Einträge aus der Datenbank.');
            this.isLoading = false;
          }
        });
      },
      error: (error) => {
        console.error('Fehler beim Laden der verfügbaren Artikel:', error);
        alert('Fehler beim Laden der verfügbaren Artikel.');
        this.isLoading = false;
      }
    });
  }

  getTotalQuantity(): number {
    return this.inventoryEntries.reduce((sum, entry) => sum + entry.quantity, 0);
  }

  getInventoryQuantity(articleNumber: string): number {
    return this.sessionQuantities.get(articleNumber) ?? 0;
  }

  getSavedInventoryQuantity(articleNumber: string): number {
    return this.savedQuantities.get(articleNumber) ?? 0;
  }

  /** Pfand, der aus Artikeln dieser Zählung automatisch dazukommt */
  getAutoPfandSession(articleNumber: string): number {
    return this.autoPfandSession.get(articleNumber) ?? 0;
  }

  /** Pfand, der aus gespeicherten Artikeln automatisch dazukommt */
  getAutoPfandSaved(articleNumber: string): number {
    return this.autoPfandSaved.get(articleNumber) ?? 0;
  }

  /** Neu in dieser Zählung, von Hand und automatisch */
  getSessionTotal(articleNumber: string): number {
    return this.getInventoryQuantity(articleNumber) + this.getAutoPfandSession(articleNumber);
  }

  /** Gespeichert, von Hand und automatisch */
  getSavedTotal(articleNumber: string): number {
    return this.getSavedInventoryQuantity(articleNumber) + this.getAutoPfandSaved(articleNumber);
  }

  /** Automatischer Pfand insgesamt, gespeichert und neu */
  getAutoPfandTotal(articleNumber: string): number {
    return this.getAutoPfandSaved(articleNumber) + this.getAutoPfandSession(articleNumber);
  }

  isPfand(article: Article | null | undefined): boolean {
    return isPfandArticle(article ?? undefined);
  }

  /** Pfand-Artikel, der beim Zählen dieses Artikels mitgezählt wird */
  linkedPfand(article: Article | null | undefined): { article: Article; factor: number } | undefined {
    const link = article ? this.pfandLinks.get(article.article_number) : undefined;
    const pfand = link && this.articles.find(a => a.article_number === link.pfand);
    return link && pfand ? { article: pfand, factor: link.factor } : undefined;
  }

  deleteSavedInventoryEntry(articleNumber: string): void {
    const entry = this.savedInventoryEntries.find(e => e.article_number === articleNumber);
    if (entry) {
      this.selectedEntryToDelete = entry;
      this.showConfirmDeleteModal = true;
    }
  }

  confirmDeleteSavedEntry(): void {
    if (!this.selectedEntryToDelete) {
      return;
    }

    const articleNumber = this.selectedEntryToDelete.article_number;
    this.isLoadingSavedData = true;
    this.showConfirmDeleteModal = false;
    
    this.http.delete(`${environment.apiUrl}/api/inventory/${articleNumber}`, { headers: this.getAuthHeaders() }).subscribe({
      next: (response) => {
        console.log('Gespeicherter Inventur-Eintrag gelöscht:', response);
        
        // Entferne den Eintrag aus der lokalen Liste
        this.savedInventoryEntries = this.savedInventoryEntries.filter(entry => entry.article_number !== articleNumber);
        this.refreshCounts();
        
        this.isLoadingSavedData = false;
        
        // Zeige Erfolgsmeldung
        this.showSuccessMessage = true;
        this.successMessage = `Inventur-Eintrag für Artikel ${articleNumber} wurde gelöscht.`;
        
        // Nach 3 Sekunden Nachricht ausblenden
        setTimeout(() => {
          this.showSuccessMessage = false;
        }, 3000);
      },
      error: (error) => {
        console.error('Fehler beim Löschen des gespeicherten Inventur-Eintrags:', error);
        alert('Fehler beim Löschen des Inventur-Eintrags.');
        this.isLoadingSavedData = false;
      }
    });

    this.selectedEntryToDelete = null;
  }

  cancelDeleteSavedEntry(): void {
    this.showConfirmDeleteModal = false;
    this.selectedEntryToDelete = null;
  }

  clearAllSavedEntries(): void {
    if (this.savedInventoryEntries.length === 0) {
      return;
    }
    this.resetClearAllPassword();
    this.showConfirmClearAllSavedModal = true;
  }

  isClearAllPasswordValid(): boolean {
    return this.clearAllPasswordFirst === this.clearAllPassword
      && this.clearAllPasswordSecond === this.clearAllPassword;
  }

  confirmClearAllSavedEntries(): void {
    if (!this.isClearAllPasswordValid()) {
      this.clearAllPasswordError = 'Beide Passwörter müssen korrekt und identisch sein.';
      return;
    }

    this.isLoadingSavedData = true;
    this.showConfirmClearAllSavedModal = false;
    this.resetClearAllPassword();
    
    this.http.delete(`${environment.apiUrl}/api/inventory`, { headers: this.getAuthHeaders() }).subscribe({
      next: (response) => {
        console.log('Alle gespeicherten Inventur-Einträge gelöscht:', response);
        
        // Leere die lokale Liste
        this.savedInventoryEntries = [];
        this.refreshCounts();
        
        this.isLoadingSavedData = false;
        
        // Zeige Erfolgsmeldung
        this.showSuccessMessage = true;
        this.successMessage = 'Alle gespeicherten Inventur-Einträge wurden erfolgreich gelöscht.';
        
        // Nach 3 Sekunden Nachricht ausblenden
        setTimeout(() => {
          this.showSuccessMessage = false;
        }, 3000);
      },
      error: (error) => {
        console.error('Fehler beim Löschen aller gespeicherten Inventur-Einträge:', error);
        alert('Fehler beim Löschen aller gespeicherten Inventur-Einträge.');
        this.isLoadingSavedData = false;
      }
    });
  }

  cancelClearAllSavedEntries(): void {
    this.showConfirmClearAllSavedModal = false;
    this.resetClearAllPassword();
  }

  private resetClearAllPassword(): void {
    this.clearAllPasswordFirst = '';
    this.clearAllPasswordSecond = '';
    this.clearAllPasswordError = '';
  }

  trackByArticleNumber(index: number, article: Article): string {
    return article.article_number;
  }

  trackByEntry(index: number, entry: InventoryEntry): string {
    return entry.article_number;
  }

  trackByHistoryEntry(index: number, entry: InventoryHistoryEntry): string {
    return `${entry.article_number}-${entry.timestamp}`;
  }

  // Modal methods
  openQuantityModal(article: Article): void {
    this.focusBeforeQuantityModal = document.activeElement as HTMLElement | null;
    this.selectedArticle = article;
    this.quantityInput = null as any; // Leeres Inputfeld
    this.showCalculator = false;
    this.showQuantityModal = true;
    
    // Fokus auf Inputfeld nach kurzer Verzögerung
    setTimeout(() => {
      const inputElement = document.getElementById('quantityInput') as HTMLInputElement;
      if (inputElement) {
        inputElement.focus();
      }
    }, 100);
  }

  closeQuantityModal(): void {
    this.showQuantityModal = false;
    this.selectedArticle = null;
    this.quantityInput = null as any; // Leeres Inputfeld
    this.focusBeforeQuantityModal?.focus({ preventScroll: true });
    this.focusBeforeQuantityModal = null;
  }

  /** Öffnet den Mengen-Dialog aus der Zählliste heraus */
  editEntry(entry: InventoryEntry): void {
    this.openQuantityModal(
      this.articles.find(article => article.article_number === entry.article_number)
        ?? { article_number: entry.article_number, article_text: entry.article_text || '', category: '' }
    );
  }

  toggleCalculator(): void {
    this.showCalculator = !this.showCalculator;
    if (this.showCalculator) {
      // iOS lässt das Mengenfeld sonst fokussiert, die Bildschirmtastatur würde den Rechner verdecken
      document.getElementById('quantityInput')?.blur();
    }
  }

  stepQuantity(delta: number): void {
    this.quantityInput = (this.quantityInput || 0) + delta;
  }

  /** Menge in dieser Zählung, nachdem die Eingabe übernommen wurde */
  get resultingQuantity(): number {
    return this.getInventoryQuantity(this.selectedArticle?.article_number ?? '') + (this.quantityInput || 0);
  }

  /** "Bestand ist 0" geht nur, solange für den Artikel nichts erfasst ist: Mengen werden addiert, eine 0 würde nichts ändern */
  get canCountZero(): boolean {
    const articleNumber = this.selectedArticle?.article_number;
    return !!articleNumber && !this.isInSession(articleNumber) && !this.isSaved(articleNumber);
  }

  /** Bereits bewusst mit 0 gezählt, neu oder gespeichert */
  get isCountedZero(): boolean {
    const articleNumber = this.selectedArticle?.article_number ?? '';
    return (this.isInSession(articleNumber) || this.isSaved(articleNumber))
      && this.getSessionTotal(articleNumber) + this.getSavedTotal(articleNumber) === 0;
  }

  /** Grund, warum die Eingabe nicht übernommen werden kann */
  get quantityProblem(): string {
    if (this.quantityInput && !Number.isInteger(this.quantityInput)) {
      return 'Bitte eine ganze Zahl eingeben.';
    }
    if (this.quantityInput === 0 && !this.canCountZero && !this.isCountedZero) {
      return 'Für diesen Artikel ist schon eine Menge erfasst. Löschen Sie diese zuerst, um 0 zu zählen.';
    }
    if (this.resultingQuantity < 0) {
      const counted = this.getInventoryQuantity(this.selectedArticle?.article_number ?? '');
      return counted > 0
        ? `Sie können höchstens ${counted} abziehen.`
        : 'In dieser Zählung ist noch nichts erfasst, das abgezogen werden kann.';
    }
    return '';
  }

  get canSubmitQuantity(): boolean {
    return !this.quantityProblem && (!!this.quantityInput || (this.quantityInput === 0 && this.canCountZero));
  }

  get quantityActionLabel(): string {
    if (this.quantityInput === 0 && this.canCountZero) {
      return 'Mit 0 zählen';
    }
    if (!this.quantityInput || this.quantityProblem) {
      return this.quantityInput < 0 ? 'Abziehen' : 'Hinzufügen';
    }
    if (this.resultingQuantity === 0) {
      return 'Aus Zählung entfernen';
    }
    return this.quantityInput > 0 ? `${this.quantityInput} hinzufügen` : `${-this.quantityInput} abziehen`;
  }

  countZero(): void {
    this.quantityInput = 0;
    this.addToInventoryFromModal();
  }

  addToInventoryFromModal(): void {
    if (!this.selectedArticle || !this.canSubmitQuantity) {
      return;
    }

    const { article_number, article_text } = this.selectedArticle;
    const quantity = this.resultingQuantity;

    // Historie speichern
    this.addToHistory(article_number, article_text, this.quantityInput);

    this.inventoryEntries = this.inventoryEntries.filter(entry => entry.article_number !== article_number);
    // Eingabe 0 = bewusst mit 0 gezählt. Ergibt erst ein Abzug 0, wird der Eintrag entfernt.
    if (quantity > 0 || this.quantityInput === 0) {
      this.inventoryEntries.push({ article_number, quantity, article_text });
    }

    // Sortiere nach Artikelnummer
    this.inventoryEntries.sort((a, b) => a.article_number.localeCompare(b.article_number));

    // Speichere in localStorage
    this.saveInventoryToStorage();
    this.refreshCounts();

    this.closeQuantityModal();
    this.startNextSearch();
  }

  /** Nach einer übernommenen Menge: Suche leeren und Fokus ins Suchfeld für den nächsten Artikel */
  private startNextSearch(): void {
    if (this.searchTerm) {
      this.clearSearch();
    }
    // Direkt statt per setTimeout, sonst öffnet iOS die Tastatur nicht.
    // Im mobilen Reiter "Zählung" ist das Feld ausgeblendet, dort bleibt der Fokus in der Liste.
    this.searchInput?.nativeElement.focus({ preventScroll: true });
  }

  // Scanner methods
  openBarcodeScanner(): void {
    this.isScanning = true;
    this.loadAvailableDevices();
  }

  loadAvailableDevices(): void {
    navigator.mediaDevices.enumerateDevices().then((devices: MediaDeviceInfo[]) => {
      this.availableDevices = devices.filter(device => device.kind === 'videoinput');
      if (this.availableDevices.length > 0) {
        this.selectedDevice = this.availableDevices[0];
      }
    });
  }

  onCodeResult(result: string): void {
    this.playBeep();
    this.stopScanner();
    
    // Prüfe ob es ein EAN-Code ist (8 oder 13 Ziffern)
    const trimmedResult = result.trim();
    const isEanCode = /^\d{8}$|^\d{13}$/.test(trimmedResult);
    
    if (isEanCode) {
      // EAN-Code: Suche Artikel über API
      console.log('EAN-Code erkannt, suche Artikel:', trimmedResult);
      this.searchArticleByEan(trimmedResult);
    } else {
      // Kein EAN-Code: Normale Suche
      this.searchTerm = result;
      this.onSearchChange();
      console.log('Barcode gescannt und in Suchfeld eingetragen:', result);
    }
  }

  searchArticleByEan(ean: string): void {
    const eanLower = ean.toLowerCase().trim();
    
    // Zuerst in lokalen Artikeln suchen (schneller, kein API-Call nötig)
    const foundArticle = this.articles.find(article => {
      // Suche in products.ean
      if (article.ean && article.ean.toLowerCase() === eanLower) {
        return true;
      }
      // Suche in product_eans Array
      if (article.eans && Array.isArray(article.eans)) {
        return article.eans.some(e => e && e.toLowerCase() === eanLower);
      }
      return false;
    });
    
    if (foundArticle) {
      // Artikel lokal gefunden: Öffne direkt Mengen-Modal
      console.log('Artikel lokal gefunden für EAN:', ean, 'Artikelnummer:', foundArticle.article_number);
      this.openQuantityModal(foundArticle);
      return;
    }
    
    // Nicht lokal gefunden: Suche über API
    console.log('EAN nicht lokal gefunden, suche über API:', ean);
    this.isLoading = true;
    
    this.http.post<any>(`${environment.apiUrl}/api/product-eans/scan`, 
      { ean: ean }, 
      { headers: this.getAuthHeaders() }
    ).subscribe({
      next: (response) => {
        this.isLoading = false;
        
        if (response.success && response.data) {
          const articleNumber = response.data.article_number;
          console.log('Artikel über API gefunden für EAN:', ean, 'Artikelnummer:', articleNumber);
          
          // Suche Artikel in der lokalen Liste
          const article = this.articles.find(a => a.article_number === articleNumber);
          
          if (article) {
            // Artikel gefunden: Öffne Mengen-Modal
            this.openQuantityModal(article);
          } else {
            // Artikel nicht in lokaler Liste: Lade Artikel neu und öffne dann Modal
            console.log('Artikel nicht in lokaler Liste, lade Artikel neu...');
            this.loadArticles();
            
            // Warte kurz und versuche erneut
            setTimeout(() => {
              const reloadedArticle = this.articles.find(a => a.article_number === articleNumber);
              if (reloadedArticle) {
                this.openQuantityModal(reloadedArticle);
              } else {
                // Artikel konnte nicht geladen werden
                alert(`Artikel mit EAN ${ean} gefunden (${articleNumber}), aber konnte nicht geladen werden.`);
                this.searchTerm = articleNumber;
                this.onSearchChange();
              }
            }, 500);
          }
        } else {
          // EAN nicht gefunden
          console.log('EAN nicht in Datenbank gefunden:', ean);
          alert(`EAN-Code ${ean} wurde nicht gefunden. Bitte ordnen Sie ihn zuerst einem Artikel zu.`);
          this.searchTerm = ean;
          this.onSearchChange();
        }
      },
      error: (error) => {
        this.isLoading = false;
        console.error('Fehler beim Suchen nach EAN:', error);
        
        // Bei 404: EAN nicht gefunden
        if (error.status === 404) {
          alert(`EAN-Code ${ean} wurde nicht gefunden. Bitte ordnen Sie ihn zuerst einem Artikel zu.`);
        } else {
          alert(`Fehler beim Suchen nach EAN: ${error.error?.message || error.message}`);
        }
        
        // Fallback: Normale Suche
        this.searchTerm = ean;
        this.onSearchChange();
      }
    });
  }

  stopScanner(): void {
    this.isScanning = false;
  }

  playBeep(): void {
    // Einfacher Beep-Sound
    const audio = new Audio();
    audio.src = 'data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBSuBzvLZiTYIG2m98OScTgwOUarm7blmGgU7k9n1unEiBS13yO/eizEIHWq+8+OWT';
    audio.play().catch(() => {
      // Fallback für Browser ohne Audio-Support
      console.log('Beep sound played');
    });
  }

  formatTimestamp(timestamp: string): string {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) {
      return 'gerade eben';
    } else if (diffMins < 60) {
      return `vor ${diffMins} Min.`;
    } else if (diffHours < 24) {
      return `vor ${diffHours} Std.`;
    } else if (diffDays < 7) {
      return `vor ${diffDays} Tag${diffDays > 1 ? 'en' : ''}`;
    } else {
      // Format: DD.MM.YYYY HH:MM
      const day = String(date.getDate()).padStart(2, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const year = date.getFullYear();
      const hours = String(date.getHours()).padStart(2, '0');
      const minutes = String(date.getMinutes()).padStart(2, '0');
      return `${day}.${month}.${year} ${hours}:${minutes}`;
    }
  }

  getHistoryForArticle(articleNumber: string): InventoryHistoryEntry[] {
    return this.inventoryHistory
      .filter(entry => entry.article_number === articleNumber)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  clearHistory(): void {
    if (confirm('Möchten Sie wirklich die gesamte Historie löschen?')) {
      this.inventoryHistory = [];
      this.saveHistoryToStorage();
    }
  }
}
