import { Component, OnInit } from '@angular/core';
import { environment } from '../../environments/environment';
import { CommonModule, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { KommissionierungPdfService } from '../services/kommissionierung-pdf.service';
import { Router } from '@angular/router';
import { Observable, of } from 'rxjs';
import { tap, catchError, map } from 'rxjs/operators';
import { AuthService } from '../authentication.service';
import { OrderService } from '../order.service';
import { GlobalService } from '../global.service';
import { ArtikelDataService } from '../artikel-data.service';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { PickingChangesPanelComponent } from '../customer-orders/picking-changes-panel/picking-changes-panel.component';
import {
  PickingChangeEntry,
  PickingChangeHint,
  pickingChangeHintsForArticle,
} from '../customer-orders/picking-changes-panel/picking-changes.model';

interface OrderItem {
  product_id: number;
  quantity: number;
  price: string;
  different_price: string | null;
  product_name: string;
  product_article_number: string;
  tax_code?: number;
}

interface Order {
  order_id: number;
  user_id: number;
  email: string;
  name: string;
  company: string;
  customer_number: string;
  total_price: string;
  total_gross?: string | number;
  fulfillment_type: string;
  order_date: string;
  created_at: string;
  updated_at?: string;
  updated_by?: number | null;
  updated_by_name?: string | null;
  shipping_address: string;
  payment_status: string;
  delivery_date: string;
  status: string;
  role?: string; // Neues role-Attribut
  customer_notes?: string; // Kundenanmerkungen
  picker_user_id?: number | null;
  picker_user_name?: string | null;
  items: OrderItem[];
}

interface OrdersResponse {
  orders: Order[];
}

@Component({
  selector: 'app-order-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, NgTemplateOutlet, MatButtonModule, MatFormFieldModule, MatIconModule, MatInputModule, MatTooltipModule, PickingChangesPanelComponent],
  templateUrl: './order-overview.component.html',
  styleUrls: ['./order-overview.component.scss']
})
export class OrderOverviewComponent implements OnInit {
  orders: Order[] = [];
  selectedOrder: Order | null = null;
  pickingChanges: PickingChangeEntry[] = [];
  isLoading = false;
  searchTerm = '';
  dateFrom: string = '';
  dateTo: string = '';
  sortBy: string = 'order_id';
  sortDirection: 'asc' | 'desc' = 'desc';
  showArchived: boolean = false;
  showParkedOnly: boolean = false;
  showDeleteModal = false;
  orderToDelete: Order | null = null;
  isDeleting = false;
  deleteConfirmationText = '';
  showConfirmationError = false;
  showDeleteAllModal = false;
  isDeletingAll = false;
  deleteAllConfirmationText = '';
  showDeleteAllConfirmationError = false;
  userRole: string = '';
  isReleasing = false;
  showReleaseModal = false;
  orderToRelease: Order | null = null;
  showParkModal = false;
  orderToPark: Order | null = null;
  updatingStatusOrderIds = new Set<number>();
  private statusSelectResetByOrderId = new Map<number, number>();

  readonly statusSelectValues = [
    'open',
    'parked',
    'completed'
  ] as const;

  /** Mitarbeiter sehen nur Bestellungen dieser Sachbearbeiter. */
  private readonly employeeClerkNames = new Set(['gastro01', 'gastro02', 'gastro03', 'gastro04']);
  
  // Warnung für bereits bearbeitete Bestellungen
  showProcessingWarning = false;
  processingWarningMessage = '';
  processingOrderId: number | null = null;

  // Palettenschein-Abfrage vor dem Drucken
  showPalettenscheinModal = false;
  hidePricesOnPrint = false;
  printAsAngebot = false;
  orderToPrint: Order | null = null;
  
  // Mapping Kundennummer -> Kundenname
  private customerNameByNumber: Record<string, string> = {};
  
  // Alle Artikel inkl. PFAND für die custom_field_1 Überprüfung (nur bei Kundenbestellungen)
  allArtikels: any[] = [];

  constructor(
    private http: HttpClient,
    private router: Router,
    private authService: AuthService,
    private orderService: OrderService,
    private globalService: GlobalService,
    private artikelService: ArtikelDataService,
    private kommissionierungPdfService: KommissionierungPdfService
  ) {}

  ngOnInit(): void {
    this.checkUserRole();
    this.loadOrders().subscribe();
    this.loadCustomers();
    this.loadAllArtikels();
    this.loadDateFiltersFromLocalStorage();
  }

  reloadOrders(): void {
    this.loadOrders({
      excludeArchived: !this.showArchived,
      includeItems: false
    }).subscribe();
    this.loadCustomers();
    this.loadAllArtikels();
  }

  // Neue Methode zum Laden aller Artikel (inkl. PFAND)
  loadAllArtikels(): void {
    this.artikelService.getData().subscribe({
      next: (response) => {
        // Alle Artikel inkl. PFAND für die custom_field_1 Überprüfung
        this.allArtikels = response;
        console.log('✅ [ORDER-OVERVIEW] Alle Artikel geladen (inkl. PFAND):', this.allArtikels.length);
      },
      error: (error) => {
        console.error('❌ [ORDER-OVERVIEW] Fehler beim Laden der Artikel:', error);
      }
    });
  }

  checkUserRole() {
    this.authService.checkToken(localStorage.getItem('token')).subscribe({
      next: (response) => {
        // Erlaube Zugriff für Admin und Employee
        if (response?.user?.role !== 'admin' && response?.user?.role !== 'employee') {
          this.router.navigate(['/login']);
        } else {
          this.userRole = response.user.role;
        }
      },
      error: (error) => {
        console.error(error);
        this.router.navigate(['/login']);
      }
    });
  }

  /**
   * Lädt Bestellungen für die Übersicht.
   * Standard: ohne archivierte, ohne Positionen (Performance).
   * Items werden bei Details/Bearbeiten/Drucken einzeln nachgeladen.
   */
  loadOrders(options?: { excludeArchived?: boolean; includeItems?: boolean }): Observable<OrdersResponse> {
    const excludeArchived = options?.excludeArchived ?? !this.showArchived;
    const includeItems = options?.includeItems ?? false;
    this.isLoading = true;
    const token = localStorage.getItem('token');

    if (!token) {
      this.router.navigate(['/login']);
      this.isLoading = false;
      return of({ orders: [] });
    }

    return this.orderService.getAllOrdersWithItems(token, {
      excludeArchived,
      includeItems,
      officeClerksOnly: true
    }).pipe(
      tap((response) => {
        const freshOrders = (response.orders || []).map((order) => this.normalizeOrder(order));
        if (excludeArchived) {
          const archivedOrders = this.orders.filter(order => order.status === 'archived');
          this.orders = [...freshOrders, ...archivedOrders];
        } else {
          this.orders = freshOrders;
        }
        this.isLoading = false;
      }),
      catchError((error) => {
        console.error('Fehler beim Laden der Bestellungen:', error);
        this.orders = [];
        this.isLoading = false;
        return of({ orders: [] });
      })
    );
  }

  private normalizeOrder(order: Order | any): Order {
    let items = order?.items;
    if (typeof items === 'string') {
      try {
        items = JSON.parse(items);
      } catch {
        items = [];
      }
    }
    if (!Array.isArray(items)) {
      items = [];
    }
    return { ...order, items };
  }

  private mergeOrderIntoList(order: Order): void {
    const index = this.orders.findIndex((o) => o.order_id === order.order_id);
    if (index === -1) {
      this.orders = [order, ...this.orders];
      return;
    }
    this.orders = [
      ...this.orders.slice(0, index),
      order,
      ...this.orders.slice(index + 1)
    ];
  }

  /**
   * Lädt eine einzelne Bestellung inkl. Positionen (für Details / PDF / Bearbeiten).
   */
  private fetchOrderWithItems(orderId: number): Observable<Order | null> {
    const token = localStorage.getItem('token');
    if (!token) {
      this.router.navigate(['/login']);
      return of(null);
    }

    return this.orderService.getOrderWithItems(orderId, token).pipe(
      map((response) => this.normalizeOrder(response.order)),
      tap((order) => this.mergeOrderIntoList(order)),
      catchError((error) => {
        console.error('Fehler beim Laden der Bestellung:', error);
        const status = error?.status;
        const message = error?.error?.error || 'Bestellung konnte nicht geladen werden.';
        if (status === 404) {
          this.orders = this.orders.filter((o) => o.order_id !== orderId);
          if (this.selectedOrder?.order_id === orderId) {
            this.selectedOrder = null;
          }
        }
        alert(message);
        return of(null);
      })
    );
  }

  private handleArchivedOrderLocally(order: Order): void {
    this.mergeOrderIntoList(order);
    if (!this.showArchived) {
      alert(`Bestellung #${order.order_id} ist archiviert und wird ausgeblendet.`);
    } else {
      alert(`Bestellung #${order.order_id} ist archiviert.`);
    }
  }

  private customersByNumber: Record<string, any> = {}; // Vollständige Kundendaten

  private loadCustomers() {
    const token = localStorage.getItem('token');
    if (!token) {
      return;
    }

    const headers = new HttpHeaders({
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    });

    this.http.get<any[]>(
      `${environment.apiUrl}/api/customers`,
      { headers }
    ).subscribe({
      next: (data) => {
        const map: Record<string, string> = {};
        for (const customer of data || []) {
          const numberStr = String(customer?.customer_number ?? '').trim();
          const nameStr = String(customer?.last_name_company ?? customer?.name ?? '').trim();
          if (numberStr && nameStr) {
            map[numberStr] = nameStr;
            // Speichere auch vollständige Kundendaten
            this.customersByNumber[numberStr] = customer;
          }
        }
        this.customerNameByNumber = map;
      },
      error: (error) => {
        console.error('Fehler beim Laden der Kunden:', error);
      }
    });
  }

  get filteredOrders(): Order[] {
    let filtered = this.orders;

    // Solange die Rolle unbekannt ist, dieselbe Einschränkung wie für Mitarbeiter.
    // Admins sehen alle Bestellungen, sobald die Rolle feststeht.
    if (this.userRole !== 'admin') {
      filtered = filtered.filter(order => this.isEmployeeClerkOrder(order));
    }
    
    if (this.showParkedOnly) {
      filtered = filtered.filter(order => order.status === 'parked');
    } else {
      filtered = filtered.filter(order => order.status !== 'parked');
      if (!this.showArchived) {
        filtered = filtered.filter(order => order.status !== 'archived');
      }
    }
    
    // Datumsfilter anwenden (Liefer-/Abholdatum)
    if (this.dateFrom || this.dateTo) {
      filtered = filtered.filter(order => {
        if (!order.delivery_date) return false;
        
        const deliveryDate = new Date(order.delivery_date);
        deliveryDate.setHours(0, 0, 0, 0);
        
        if (this.dateFrom) {
          const fromDate = new Date(this.dateFrom);
          fromDate.setHours(0, 0, 0, 0);
          if (deliveryDate < fromDate) return false;
        }
        
        if (this.dateTo) {
          const toDate = new Date(this.dateTo);
          toDate.setHours(23, 59, 59, 999);
          if (deliveryDate > toDate) return false;
        }
        
        return true;
      });
    }
    
    // Suchfilter anwenden - Leerzeichen trimmen und normalisieren
    const trimmedSearchTerm = this.searchTerm?.trim().replace(/\s+/g, ' ') || '';
    if (trimmedSearchTerm) {
      // Suchbegriff in einzelne Wörter aufteilen (Leerzeichen als Trenner)
      const searchWords = trimmedSearchTerm.toLowerCase().split(/\s+/).filter(word => word.length > 0);
      
      filtered = filtered.filter(order => {
        // Alle Suchfelder in einem String zusammenfassen für die Suche
        const searchableText = [
          order.order_id?.toString() || '',
          order.name || '',
          order.company || '',
          order.email || '',
          order.customer_number || '',
          order.role || '',
          this.getCustomerDisplayName(order) || ''
        ].join(' ').toLowerCase();
        
        // Jedes Suchwort muss im kombinierten Text gefunden werden
        // Die Reihenfolge spielt keine Rolle
        return searchWords.every(word => searchableText.includes(word));
      });
    }
    
    // Sortierung anwenden
    return this.sortOrders(filtered);
  }

  sortOrders(orders: Order[]): Order[] {
    const sorted = [...orders];
    
    sorted.sort((a, b) => {
      let aValue: any;
      let bValue: any;
      
      switch (this.sortBy) {
        case 'order_id':
          aValue = a.order_id;
          bValue = b.order_id;
          break;
        case 'order_date':
          aValue = a.order_date ? new Date(a.order_date).getTime() : 0;
          bValue = b.order_date ? new Date(b.order_date).getTime() : 0;
          break;
        case 'created_at':
          aValue = a.created_at ? new Date(a.created_at).getTime() : 0;
          bValue = b.created_at ? new Date(b.created_at).getTime() : 0;
          break;
        case 'delivery_date':
          aValue = a.delivery_date ? new Date(a.delivery_date).getTime() : 0;
          bValue = b.delivery_date ? new Date(b.delivery_date).getTime() : 0;
          break;
        case 'status':
          aValue = a.status || '';
          bValue = b.status || '';
          break;
        case 'customer_number':
          aValue = a.customer_number || '';
          bValue = b.customer_number || '';
          break;
        case 'total_price':
          aValue = parseFloat(a.total_price || '0');
          bValue = parseFloat(b.total_price || '0');
          break;
        case 'customer_name':
          aValue = this.getCustomerDisplayName(a).toLowerCase();
          bValue = this.getCustomerDisplayName(b).toLowerCase();
          break;
        case 'fulfillment_type':
          aValue = a.fulfillment_type || '';
          bValue = b.fulfillment_type || '';
          break;
        case 'payment_status':
          aValue = a.payment_status || '';
          bValue = b.payment_status || '';
          break;
        default:
          return 0;
      }
      
      if (aValue < bValue) {
        return this.sortDirection === 'asc' ? -1 : 1;
      }
      if (aValue > bValue) {
        return this.sortDirection === 'asc' ? 1 : -1;
      }
      return 0;
    });
    
    return sorted;
  }

  toggleSortDirection(): void {
    this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
  }

  sortByColumn(column: string): void {
    if (this.sortBy === column) {
      // Wenn bereits nach dieser Spalte sortiert wird, Richtung umkehren
      this.toggleSortDirection();
    } else {
      // Neue Spalte, Standardrichtung setzen
      this.sortBy = column;
      this.sortDirection = 'desc';
    }
  }

  isSortColumn(column: string): boolean {
    return this.sortBy === column;
  }

  getSortIcon(column: string): string {
    if (!this.isSortColumn(column)) {
      return '';
    }
    return this.sortDirection === 'asc' ? '↑' : '↓';
  }

  onOrderClick(order: Order) {
    this.selectedOrder = order;
    this.loadPickingChanges(order.order_id);
  }

  /** Erst aktuelle Bestellung inkl. Items laden, dann Details anzeigen. */
  openDetailsAfterReload(order: Order): void {
    this.fetchOrderWithItems(order.order_id).subscribe({
      next: (refreshed) => {
        if (!refreshed) {
          return;
        }
        this.onOrderClick(refreshed);
      }
    });
  }

  /** Erst aktuelle Bestellung inkl. Items laden, dann Palettenschein-Abfrage anzeigen. */
  printAfterReload(order: Order): void {
    this.fetchOrderWithItems(order.order_id).subscribe({
      next: (refreshed) => {
        if (!refreshed) {
          return;
        }
        this.openPalettenscheinPrompt(refreshed);
      }
    });
  }

  /** Öffnet die Abfrage, ob zusätzlich ein Palettenschein gedruckt werden soll. */
  openPalettenscheinPrompt(order: Order): void {
    this.orderToPrint = order;
    this.hidePricesOnPrint = false;
    this.printAsAngebot = false;
    this.showPalettenscheinModal = true;
  }

  /** Schließt das Palettenschein-Modal ohne zu drucken. */
  cancelPalettenscheinPrompt(): void {
    this.showPalettenscheinModal = false;
    this.orderToPrint = null;
  }

  /** Druckt nur den Lieferschein (ohne Palettenschein). */
  confirmPrintWithoutPalettenschein(): void {
    if (!this.orderToPrint) return;
    const order = this.orderToPrint;
    const hidePrices = this.hidePricesOnPrint;
    const asAngebot = this.printAsAngebot;
    this.showPalettenscheinModal = false;
    this.orderToPrint = null;
    this.hidePricesOnPrint = false;
    this.printAsAngebot = false;
    this.generatePdf(order, false, hidePrices, asAngebot);
  }

  /** Druckt Lieferschein + Palettenschein. */
  confirmPrintWithPalettenschein(): void {
    if (!this.orderToPrint) return;
    const order = this.orderToPrint;
    const hidePrices = this.hidePricesOnPrint;
    const asAngebot = this.printAsAngebot;
    this.showPalettenscheinModal = false;
    this.orderToPrint = null;
    this.hidePricesOnPrint = false;
    this.printAsAngebot = false;
    this.generatePdf(order, true, hidePrices, asAngebot);
  }

  /** Erst aktuelle Bestellung inkl. Items laden, dann Bearbeiten ausführen. */
  editOrderAfterReload(order: Order): void {
    this.fetchOrderWithItems(order.order_id).subscribe({
      next: (refreshed) => {
        if (!refreshed) {
          return;
        }
        if (refreshed.status === 'archived') {
          this.handleArchivedOrderLocally(refreshed);
          return;
        }
        this.editOrder(refreshed);
      }
    });
  }

  closeOrderDetails() {
    this.selectedOrder = null;
    this.pickingChanges = [];
  }

  /** Dieselben Kommissionier-Änderungen wie in der Auftragserstellung, nur für Admins. */
  private loadPickingChanges(orderId: number): void {
    this.pickingChanges = [];
    const token = localStorage.getItem('token');
    const role = this.userRole || this.globalService.getUserRole?.();
    if (!token || role !== 'admin') {
      return;
    }

    this.http
      .get<{ changes: PickingChangeEntry[] }>(`${environment.apiUrl}/api/orders/${orderId}/picking-changes`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      .subscribe({
        next: (response) => {
          if (this.selectedOrder?.order_id === orderId) {
            this.pickingChanges = response.changes || [];
          }
        },
        error: (error) => {
          console.error('Kommissionierungsänderungen konnten nicht geladen werden:', error);
        },
      });
  }

  pickingChangeHints(item: { product_article_number?: string | null }): PickingChangeHint[] {
    if (this.pickingChanges.length === 0) {
      return [];
    }
    return pickingChangeHintsForArticle(this.pickingChanges, item.product_article_number);
  }

  generatePdf(order: Order, includePalettenschein: boolean = false, hidePrices: boolean = false, asAngebot: boolean = false) {
    void this.kommissionierungPdfService.generate(order, includePalettenschein, {
      customerNameByNumber: this.customerNameByNumber,
      customersByNumber: this.customersByNumber,
      allArtikels: this.allArtikels,
      hidePrices,
      asAngebot,
    }).catch((error) => {
      console.error('PDF-Erstellung fehlgeschlagen:', error);
      alert('Fehler bei der PDF-Generierung. Bitte versuchen Sie es erneut.');
    });
  }

  formatDate(dateString: string): string {
    if (!dateString) return '';

    const date = new Date(dateString);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();

    return `${day}.${month}.${year}`;
  }

  getStatusClass(status: string): string {
    switch (status) {
      case 'open': return 'status-open';
      case 'parked': return 'status-parked';
      case 'released': return 'status-released';
      case 'in_progress': return 'status-progress';
      case 'picking': return 'status-picking';
      case 'partially_picked': return 'status-picking';
      case 'picked': return 'status-picked';
      case 'delivered': return 'status-delivered';
      case 'completed': return 'status-completed';
      case 'archived': return 'status-archived';
      default: return 'status-default';
    }
  }

  getStatusText(status: string): string {
    switch (status) {
      case 'open': return 'Offen';
      case 'parked': return 'Geparkt';
      case 'released': return 'Freigegeben';
      case 'in_progress': return 'In Bearbeitung';
      case 'picking': return 'Wird kommissioniert';
      case 'partially_picked': return 'Teilweise kommissioniert';
      case 'picked': return 'Fertig kommissioniert';
      case 'delivered': return 'Ausgeliefert';
      case 'completed': return 'Abgeschlossen';
      case 'archived': return 'Archiviert';
      default: return 'Unbekannt';
    }
  }

  getPaymentStatusText(status: string): string {
    switch (status) {
      case 'paid': return 'Bezahlt';
      case 'pending': return 'Ausstehend';
      case 'failed': return 'Fehlgeschlagen';
      default: return 'Unbekannt';
    }
  }

  formatPrice(price: string): string {
    const numPrice = parseFloat(price);
    return isNaN(numPrice) ? '0.00' : numPrice.toFixed(2);
  }

  getItemTotal(price: string, quantity: number): number {
    const numPrice = parseFloat(price);
    return isNaN(numPrice) ? 0 : numPrice * quantity;
  }

  isEmployee(order: Order): boolean {
    return order.role === 'admin' || order.role === 'employee';
  }

  private isEmployeeClerkOrder(order: Order): boolean {
    const name = (order.name || '').trim().toLowerCase();
    return this.employeeClerkNames.has(name);
  }

  isAdmin(): boolean {
    return this.userRole === 'admin';
  }

  getCustomerDisplayName(order: Order): string {
    const key = String(order.customer_number ?? '').trim();
    if (key) {
      const mapped = this.customerNameByNumber[key];
      if (mapped && mapped.trim()) {
        return mapped;
      }
      return `Kunde ${key}`;
    }
    if (this.isEmployee(order)) {
      return '-';
    }
    return order.name;
  }

  getFullCustomerInfo(order: Order): string {
    const key = String(order.customer_number ?? '').trim();
    if (!key) {
      if (this.isEmployee(order)) {
        return '-';
      }
      return order.name || '-';
    }

    const customer = this.customersByNumber[key];
    if (!customer) {
      return this.getCustomerDisplayName(order);
    }

    const parts: string[] = [];
    
    // Name/Firmenname
    const name = customer.last_name_company || customer.name || '';
    if (name) {
      parts.push(name);
    }
    
    // Namenszusatz
    if (customer.name_addition) {
      parts.push(customer.name_addition);
    }
    
    // Adresse
    if (customer.street) {
      parts.push(customer.street);
    }
    
    // PLZ und Stadt
    if (customer.postal_code || customer.city) {
      const cityLine = `${customer.postal_code || ''} ${customer.city || ''}`.trim();
      if (cityLine) {
        parts.push(cityLine);
      }
    }

    // Fallback: Wenn keine vollständigen Daten vorhanden sind, nutze shipping_address
    if (parts.length === 0 && order.shipping_address) {
      return order.shipping_address;
    }

    return parts.length > 0 ? parts.join('\n') : this.getCustomerDisplayName(order);
  }

  getEmployeeDisplayName(order: Order): string {
    if (this.isEmployee(order)) {
      return order.name;
    }
    return '-'; // Keine Anzeige für normale Kunden in der Sachbearbeiter-Spalte
  }

  getPickerDisplayName(order: Order): string {
    const name = String(order?.picker_user_name || '').trim();
    if (!name || name.includes('@')) {
      return '';
    }
    return name;
  }

  /** Last editor name for hover tooltip (explicit editor, else picker as fallback). */
  getOrderEditorName(order: Order): string {
    const editor = String(order?.updated_by_name || '').trim();
    if (editor) {
      return editor;
    }
    const picker = this.getPickerDisplayName(order);
    if (picker) {
      return picker;
    }
    return '';
  }

  wasOrderUpdated(order: Order): boolean {
    if (!order?.updated_at || !order?.created_at) {
      return false;
    }
    return new Date(order.updated_at).getTime() - new Date(order.created_at).getTime() > 60_000;
  }

  /** Hover-only audit info — only when we know who. */
  getOrderEditTooltip(order: Order): string {
    const who = this.getOrderEditorName(order);
    if (!who) {
      return '';
    }
    const when = order?.updated_at ? new Date(order.updated_at) : null;
    if (when && !Number.isNaN(when.getTime()) && this.wasOrderUpdated(order)) {
      const datePart = when.toLocaleString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      return `Zuletzt bearbeitet von ${who} · ${datePart}`;
    }
    return `Zuletzt bearbeitet von ${who}`;
  }

  deleteOrder(order: Order) {
    this.orderToDelete = order;
    this.showDeleteModal = true;
    this.deleteConfirmationText = '';
    this.showConfirmationError = false;
  }

  cancelDelete() {
    this.showDeleteModal = false;
    this.orderToDelete = null;
    this.isDeleting = false;
    this.deleteConfirmationText = '';
    this.showConfirmationError = false;
  }

  isConfirmationValid(): boolean {
    return this.deleteConfirmationText === this.orderToDelete?.order_id?.toString();
  }

  confirmDelete() {
    if (!this.orderToDelete) return;

    // Überprüfe, ob die Bestätigung korrekt ist
    if (!this.isConfirmationValid()) {
      this.showConfirmationError = true;
      return;
    }

    this.isDeleting = true;
    this.showConfirmationError = false;
    const token = localStorage.getItem('token');

    this.orderService.deleteOrder(this.orderToDelete.order_id, token).subscribe({
      next: (response) => {
        console.log('Bestellung erfolgreich gelöscht:', response);
        // Bestellung aus der lokalen Liste entfernen
        this.orders = this.orders.filter(order => order.order_id !== this.orderToDelete!.order_id);
        this.showDeleteModal = false;
        this.orderToDelete = null;
        this.isDeleting = false;
        this.deleteConfirmationText = '';
        this.showConfirmationError = false;
      },
      error: (error) => {
        console.error('Fehler beim Löschen der Bestellung:', error);
        this.isDeleting = false;
        // Hier könnte man eine Fehlermeldung anzeigen
      }
    });
  }

  deleteAllOrders() {
    this.showDeleteAllModal = true;
    this.deleteAllConfirmationText = '';
    this.showDeleteAllConfirmationError = false;
  }

  cancelDeleteAll() {
    this.showDeleteAllModal = false;
    this.isDeletingAll = false;
    this.deleteAllConfirmationText = '';
    this.showDeleteAllConfirmationError = false;
  }

  isDeleteAllConfirmationValid(): boolean {
    return this.deleteAllConfirmationText === 'ALLE LÖSCHEN';
  }

  confirmDeleteAll() {
    // Überprüfe, ob die Bestätigung korrekt ist
    if (!this.isDeleteAllConfirmationValid()) {
      this.showDeleteAllConfirmationError = true;
      return;
    }

    this.isDeletingAll = true;
    this.showDeleteAllConfirmationError = false;
    const token = localStorage.getItem('token');

    this.orderService.deleteAllOrders(token).subscribe({
      next: (response) => {
        console.log('Alle Bestellungen erfolgreich gelöscht:', response);
        // Alle Bestellungen aus der lokalen Liste entfernen
        this.orders = [];
        this.showDeleteAllModal = false;
        this.isDeletingAll = false;
        this.deleteAllConfirmationText = '';
        this.showDeleteAllConfirmationError = false;
      },
      error: (error) => {
        console.error('Fehler beim Löschen aller Bestellungen:', error);
        this.isDeletingAll = false;
        // Hier könnte man eine Fehlermeldung anzeigen
      }
    });
  }

  // Neue Methode zum Laden einer Bestellung in die Customer Orders Komponente
  loadOrderToCustomerOrders(order: Order): void {
    console.log('🔄 [LOAD-ORDER] Lade Bestellung in Customer Orders:', order);

    if (order.status === 'archived') {
      this.handleArchivedOrderLocally(order);
      return;
    }

    if (order.status === 'picking') {
      alert(
        order.picker_user_name
          ? `Diese Bestellung wird gerade von ${order.picker_user_name} kommissioniert und kann nicht bearbeitet werden.`
          : 'Diese Bestellung wird gerade kommissioniert und kann nicht bearbeitet werden.'
      );
      return;
    }
    
    // Speichere den ursprünglichen Status vor der Bearbeitung
    const originalStatus = order.status;
    console.log('💾 [LOAD-ORDER] Ursprünglicher Status gespeichert:', originalStatus);
    
    // Setze den Status auf "in_progress" wenn die Bestellung bearbeitet wird
    if (order.status !== 'in_progress') {
      console.log('📝 [LOAD-ORDER] Setze Status auf "in_progress" für Bestellung:', order.order_id);
      this.updateOrderStatusToInProgress(order);
    }
    
    // Transformiere die Bestelldaten in das erwartete Format für Customer Orders
    // Verwende nur die Kundennummer - die Kundendaten werden später aus der Datenbank geladen
    const orderData = {
      editMode: true, // ✅ Aktiviere Bearbeitungsmodus
      editingOrderId: order.order_id, // ✅ Speichere die Order-ID für Update (PUT)
      originalStatus: originalStatus, // ✅ Speichere den ursprünglichen Status
      orderDate: order.order_date || null, // Übernehme das Bestelldatum
      deliveryDate: order.delivery_date || null, // Übernehme das Lieferdatum
      customerNotes: order.customer_notes || '', // Übernehme die Kundenanmerkungen
      customer: {
        id: 0, // Wird später aus der Kundendatenbank gesetzt
        customer_number: order.customer_number || order.order_id.toString(),
        last_name_company: '', // Wird später aus der Kundendatenbank geladen
        name_addition: '',
        email: '', // Wird später aus der Kundendatenbank geladen
        street: '', // Wird später aus der Kundendatenbank geladen
        city: '',
        postal_code: '',
        _country_code: ''
      },
      items: order.items.map((item: OrderItem) => ({
        id: item.product_id, // Transformiere product_id zu id für Backend-Kompatibilität
        article_number: item.product_article_number,
        article_text: item.product_name,
        sale_price: parseFloat(item.price),
        quantity: item.quantity,
        different_price: item.different_price ? parseFloat(item.different_price) : null,
        description: item.product_name,
        cost_price: 0,
        original_price: parseFloat(item.price),
        tax_code: item.tax_code || 1 // MwSt-Code für Bruttopreis-Berechnung
      })),
      differentCompanyName: '' // Kein differentCompanyName beim Import, da die Kundendaten aus der Datenbank geladen werden
    };

    // PFAND-Logik entfernt - Bestellungen werden ohne automatische PFAND-Ergänzung geladen
    console.log('📦 [LOAD-ORDER] Bestellung wird ohne PFAND-Logik geladen');
    console.log('📦 [LOAD-ORDER] Anzahl Artikel:', orderData.items.length);
    
    // Kategorie-Sortierung entfernt - ursprüngliche Reihenfolge der Positionen wird beibehalten
    console.log('ℹ️ [LOAD-ORDER] Ursprüngliche Reihenfolge der Positionen wird beibehalten');

    console.log('📦 [LOAD-ORDER] Artikel werden zur Customer Orders Komponente weitergeleitet');
    console.log('📦 [LOAD-ORDER] Anzahl Artikel:', orderData.items.length);
    orderData.items.forEach((item: any) => {
      console.log(`📦 [LOAD-ORDER] Artikel: ${item.article_text} (${item.article_number}) - ID: ${item.id}`);
    });

    // Speichere die Bestelldaten im localStorage für die Customer Orders Komponente
    localStorage.setItem('pendingOrderData', JSON.stringify(orderData));
    
    console.log('💾 [LOAD-ORDER] Bestelldaten im localStorage gespeichert');
    
    // Navigiere zur Customer Orders Seite
    this.router.navigate(['/customer-orders']);
  }

  /**
   * Aktualisiert den Status einer Bestellung auf "in_progress"
   * @param order Die zu aktualisierende Bestellung
   */
  private updateOrderStatusToInProgress(order: Order): void {
    const token = localStorage.getItem('token');
    if (!token) {
      console.error('❌ [UPDATE-STATUS] Kein Token gefunden');
      return;
    }

    console.log('🔄 [UPDATE-STATUS] Aktualisiere Status für Bestellung:', order.order_id);
    
    // Verwende den neuen Status-Only Endpoint
    this.orderService.updateOrderStatusOnly(order.order_id, 'in_progress', token).subscribe({
      next: (response) => {
        console.log('✅ [UPDATE-STATUS] Status erfolgreich aktualisiert:', response);
        // Aktualisiere den lokalen Status
        order.status = 'in_progress';
        // Aktualisiere die Bestellung in der Liste
        const orderIndex = this.orders.findIndex(o => o.order_id === order.order_id);
        if (orderIndex !== -1) {
          this.orders[orderIndex].status = 'in_progress';
        }
      },
      error: (error) => {
        console.error('❌ [UPDATE-STATUS] Fehler beim Aktualisieren des Status:', error);
        // Auch bei Fehler weiterleiten, da die Bearbeitung trotzdem möglich ist
      }
    });
  }

  /**
   * Sortiert Artikel nach Kategorien basierend auf den globalen Artikeldaten
   * @param items Array der zu sortierenden Artikel
   * @returns Nach Kategorien sortiertes Array
   */
  private sortItemsByCategory(items: any[]): any[] {
    if (!this.allArtikels || this.allArtikels.length === 0) {
      console.log('⚠️ [SORT-CATEGORY] Keine globalen Artikel verfügbar, überspringe Sortierung');
      return items;
    }

    // Definiere die gewünschte Reihenfolge der Kategorien
    const categoryOrder = [
      'GEMÜSE',
      'OBST', 
      'MILCHPRODUKTE',
      'FLEISCH',
      'FISCH',
      'BROT & GEBÄCK',
      'GETRÄNKE',
      'GEWÜRZE',
      'KONSERVEN',
      'TIEFKÜHL',
      'HYGIENE',
      'KÜCHENBEDARF',
      'PFAND',
      'SCHNELLVERKAUF',
      'Sonstiges'
    ];

    // Erweitere jeden Artikel um seine Kategorie
    const itemsWithCategory = items.map(item => {
      const globalArtikel = this.allArtikels.find(artikel => 
        artikel.article_number === item.article_number
      );
      
      if (globalArtikel && globalArtikel.category) {
        return {
          ...item,
          category: globalArtikel.category
        };
      } else {
        return {
          ...item,
          category: 'Sonstiges'
        };
      }
    });

    // Gruppiere zusammengehörige Artikel (Hauptartikel + custom_field_1)
    const groupedItems: any[] = [];
    const processedIndices = new Set<number>();

    for (let i = 0; i < itemsWithCategory.length; i++) {
      if (processedIndices.has(i)) continue;

      const currentItem = itemsWithCategory[i];
      const currentGlobalArtikel = this.allArtikels.find(artikel => 
        artikel.article_number === currentItem.article_number
      );

      // Prüfe, ob der aktuelle Artikel ein custom_field_1 hat
      if (currentGlobalArtikel && currentGlobalArtikel.custom_field_1) {
        // Suche nach dem custom_field_1 Artikel in den nächsten Artikeln
        let customFieldItem: any = null;
        let customFieldIndex = -1;

        // Suche in den nächsten Artikeln nach dem custom_field_1
        for (let j = i + 1; j < itemsWithCategory.length; j++) {
          if (itemsWithCategory[j].article_number === currentGlobalArtikel.custom_field_1) {
            customFieldItem = itemsWithCategory[j];
            customFieldIndex = j;
            break;
          }
        }

        if (customFieldItem) {
          // Füge Hauptartikel und custom_field_1 als Gruppe hinzu
          groupedItems.push({
            ...currentItem,
            isGroup: true,
            groupId: i,
            sortCategory: currentItem.category
          });
          groupedItems.push({
            ...customFieldItem,
            isGroup: true,
            groupId: i,
            sortCategory: currentItem.category // Verwende die Kategorie des Hauptartikels
          });
          
          // Markiere beide als verarbeitet
          processedIndices.add(i);
          processedIndices.add(customFieldIndex);
          
          console.log(`📦 [SORT-CATEGORY] Gruppe erstellt: ${currentItem.article_text} + ${customFieldItem.article_text} (Kategorie: ${currentItem.category})`);
        } else {
          // Kein custom_field_1 gefunden, füge nur den Hauptartikel hinzu
          groupedItems.push({
            ...currentItem,
            isGroup: false,
            groupId: null,
            sortCategory: currentItem.category
          });
          processedIndices.add(i);
        }
      } else {
        // Kein custom_field_1, füge den Artikel normal hinzu
        groupedItems.push({
          ...currentItem,
          isGroup: false,
          groupId: null,
          sortCategory: currentItem.category
        });
        processedIndices.add(i);
      }
    }

    // Sortiere nach der definierten Kategoriereihenfolge, aber behalte Gruppen zusammen
    const sortedItems = groupedItems.sort((a, b) => {
      const indexA = categoryOrder.indexOf(a.sortCategory);
      const indexB = categoryOrder.indexOf(b.sortCategory);
      
      // Wenn beide Kategorien in der definierten Reihenfolge sind
      if (indexA !== -1 && indexB !== -1) {
        // Wenn beide zur gleichen Gruppe gehören, behalte die Reihenfolge bei
        if (a.isGroup && b.isGroup && a.groupId === b.groupId) {
          return 0; // Keine Änderung der Reihenfolge innerhalb der Gruppe
        }
        return indexA - indexB;
      }
      
      // Wenn nur eine Kategorie in der definierten Reihenfolge ist
      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;
      
      // Wenn beide Kategorien nicht in der definierten Reihenfolge sind, alphabetisch sortieren
      return a.sortCategory.localeCompare(b.sortCategory);
    });

    // Entferne die temporären Sortierfelder
    const finalItems = sortedItems.map(item => {
      const { isGroup, groupId, sortCategory, ...cleanItem } = item;
      return cleanItem;
    });

    console.log('📂 [SORT-CATEGORY] Artikel nach Kategorien sortiert (Gruppen beibehalten):');
    finalItems.forEach((item, index) => {
      const globalArtikel = this.allArtikels.find(artikel => 
        artikel.article_number === item.article_number
      );
      const category = globalArtikel?.category || 'Sonstiges';
      console.log(`  ${index + 1}. ${item.article_text} - Kategorie: ${category}`);
    });

    return finalItems;
  }

  // Hilfsmethode um zu prüfen, ob eine Bestellung bearbeitbar ist
  isOrderEditable(order: Order): boolean {
    return (
      order.status === 'open' ||
      order.status === 'parked' ||
      order.status === 'released' ||
      order.status === 'in_progress' ||
      order.status === 'picked' ||
      order.status === 'completed'
    );
  }

  canReleaseOrder(order: Order): boolean {
    return order.status === 'open' || order.status === 'parked';
  }

  isStatusUpdating(order: Order): boolean {
    return this.updatingStatusOrderIds.has(order.order_id);
  }

  getStatusSelectValues(order: Order): string[] {
    const values = [...this.statusSelectValues];
    if (order?.status && !values.includes(order.status as typeof values[number])) {
      return [order.status, ...values];
    }
    return values;
  }

  isStatusOptionSelectable(status: string): boolean {
    return (this.statusSelectValues as readonly string[]).includes(status);
  }

  onOrderStatusChange(order: Order, newStatus: string): void {
    if (!newStatus || newStatus === order.status) {
      return;
    }

    if (!this.isStatusOptionSelectable(newStatus)) {
      this.resetStatusSelect(order);
      return;
    }

    if (newStatus === 'parked') {
      this.openParkModal(order);
      return;
    }

    if (newStatus === 'completed') {
      const confirmed = confirm(
        `Status von Bestellung #${order.order_id} auf „${this.getStatusText(newStatus)}“ ändern?`
      );
      if (!confirmed) {
        this.resetStatusSelect(order);
        return;
      }
    }

    this.updateOrderStatusFromOverview(order, newStatus);
  }

  private openParkModal(order: Order): void {
    if (this.isStatusUpdating(order)) {
      return;
    }

    this.orderToPark = order;
    this.showParkModal = true;
  }

  cancelParkOrder(): void {
    if (this.orderToPark && this.isStatusUpdating(this.orderToPark)) {
      return;
    }

    const order = this.orderToPark;
    this.showParkModal = false;
    this.orderToPark = null;
    if (order) {
      this.resetStatusSelect(order);
    }
  }

  getStatusSelectReset(order: Order): number {
    return this.statusSelectResetByOrderId.get(order.order_id) ?? 0;
  }

  private resetStatusSelect(order: Order): void {
    const next = (this.statusSelectResetByOrderId.get(order.order_id) ?? 0) + 1;
    this.statusSelectResetByOrderId.set(order.order_id, next);
  }

  confirmParkOrder(): void {
    const order = this.orderToPark;
    if (!order || this.isStatusUpdating(order)) {
      return;
    }

    this.updateOrderStatusFromOverview(order, 'parked');
  }

  private updateOrderStatusFromOverview(order: Order, status: string): void {
    const token = localStorage.getItem('token');
    if (!token) {
      this.router.navigate(['/login']);
      return;
    }

    const previousStatus = order.status;
    const previousPickerId = order.picker_user_id ?? null;
    const previousPickerName = order.picker_user_name ?? null;
    const pickerReset = status === 'open' || status === 'parked' || status === 'released'
      ? { picker_user_id: null, picker_user_name: null }
      : undefined;

    order.status = status;
    if (pickerReset) {
      order.picker_user_id = null;
      order.picker_user_name = null;
    }
    this.applyLocalStatus(order.order_id, status, pickerReset);
    this.setStatusUpdating(order.order_id, true);

    this.orderService.updateOrderStatusOnly(order.order_id, status, token).subscribe({
      next: (response) => {
        const updated = response?.updatedOrder;
        const nextStatus = updated?.status || status;
        const pickerPatch = {
          picker_user_id: updated?.picker_user_id ?? (pickerReset ? null : order.picker_user_id),
          picker_user_name: updated?.picker_user_name ?? (pickerReset ? null : order.picker_user_name)
        };

        order.status = nextStatus;
        order.picker_user_id = pickerPatch.picker_user_id;
        order.picker_user_name = pickerPatch.picker_user_name;
        this.applyLocalStatus(order.order_id, nextStatus, pickerPatch);
        this.setStatusUpdating(order.order_id, false);
        if (status === 'parked') {
          this.showParkModal = false;
          this.orderToPark = null;
        }
      },
      error: (error) => {
        order.status = previousStatus;
        order.picker_user_id = previousPickerId;
        order.picker_user_name = previousPickerName;
        this.applyLocalStatus(order.order_id, previousStatus, {
          picker_user_id: previousPickerId,
          picker_user_name: previousPickerName
        });
        this.setStatusUpdating(order.order_id, false);
        if (status === 'parked') {
          this.showParkModal = false;
          this.orderToPark = null;
        }
        console.error('❌ [STATUS-UPDATE] Fehler beim Aktualisieren des Status:', error);
        alert(error?.error?.error || 'Status konnte nicht aktualisiert werden.');
      }
    });
  }

  private setStatusUpdating(orderId: number, updating: boolean): void {
    const next = new Set(this.updatingStatusOrderIds);
    if (updating) {
      next.add(orderId);
    } else {
      next.delete(orderId);
    }
    this.updatingStatusOrderIds = next;
  }

  releaseOrder(order: Order): void {
    if (!this.canReleaseOrder(order) || this.isReleasing) {
      return;
    }

    this.orderToRelease = order;
    this.showReleaseModal = true;
  }

  cancelReleaseOrder(): void {
    if (this.isReleasing) {
      return;
    }

    this.showReleaseModal = false;
    this.orderToRelease = null;
  }

  confirmReleaseOrder(): void {
    const order = this.orderToRelease;
    if (!order || !this.canReleaseOrder(order) || this.isReleasing) {
      return;
    }

    const token = localStorage.getItem('token');
    if (!token) {
      this.router.navigate(['/login']);
      return;
    }

    this.isReleasing = true;

    this.orderService.updateOrderStatusOnly(order.order_id, 'released', token).subscribe({
      next: () => {
        order.status = 'released';
        this.applyLocalStatus(order.order_id, 'released');
        this.isReleasing = false;
        this.showReleaseModal = false;
        this.orderToRelease = null;
      },
      error: (error) => {
        console.error('❌ [RELEASE-ORDER] Fehler beim Freigeben:', error);
        this.isReleasing = false;
        alert(error?.error?.error || 'Bestellung konnte nicht freigegeben werden.');
      },
    });
  }

  private applyLocalStatus(
    orderId: number,
    status: string,
    extra?: Partial<Pick<Order, 'picker_user_id' | 'picker_user_name'>>
  ): void {
    const orderIndex = this.orders.findIndex((o) => o.order_id === orderId);
    if (orderIndex !== -1) {
      this.orders[orderIndex].status = status;
      if (extra && 'picker_user_id' in extra) {
        this.orders[orderIndex].picker_user_id = extra.picker_user_id;
      }
      if (extra && 'picker_user_name' in extra) {
        this.orders[orderIndex].picker_user_name = extra.picker_user_name;
      }
    }
    if (this.selectedOrder?.order_id === orderId) {
      this.selectedOrder.status = status;
      if (extra && 'picker_user_id' in extra) {
        this.selectedOrder.picker_user_id = extra.picker_user_id;
      }
      if (extra && 'picker_user_name' in extra) {
        this.selectedOrder.picker_user_name = extra.picker_user_name;
      }
    }
  }

  // Methode zum Bearbeiten einer offenen Bestellung
  editOrder(order: Order): void {
    console.log('✏️ [EDIT-ORDER] Bearbeite offene Bestellung:', order);

    if (order.status === 'archived') {
      this.handleArchivedOrderLocally(order);
      return;
    }

    if (order.status === 'picking') {
      alert(
        order.picker_user_name
          ? `Diese Bestellung wird gerade von ${order.picker_user_name} kommissioniert und kann nicht bearbeitet werden.`
          : 'Diese Bestellung wird gerade kommissioniert und kann nicht bearbeitet werden.'
      );
      return;
    }
    
    // Prüfe, ob die Bestellung bearbeitbar ist
    if (!this.isOrderEditable(order)) {
      console.warn('⚠️ [EDIT-ORDER] Bestellung ist nicht bearbeitbar. Status:', order.status);
      return;
    }

    // Prüfe, ob die Bestellung bereits von jemandem bearbeitet wird
    this.checkOrderProcessingStatusBeforeEdit(order);
  }

  // Neue Methode zum Prüfen des Bearbeitungsstatus vor dem Editieren
  private checkOrderProcessingStatusBeforeEdit(order: Order): void {
    const token = localStorage.getItem('token');
    if (!token) {
      console.error('❌ [EDIT-ORDER] Kein Token gefunden');
      return;
    }

    console.log('🔍 [EDIT-ORDER] Prüfe Bearbeitungsstatus für Bestellung:', order.order_id);
    
    this.orderService.checkOrderProcessingStatus(order.order_id, token).subscribe({
      next: (response) => {
        console.log('✅ [EDIT-ORDER] Bearbeitungsstatus erhalten:', response);

        if (response?.status === 'archived' || response?.isArchived) {
          const archivedOrder = { ...order, status: response?.status || 'archived' };
          this.handleArchivedOrderLocally(archivedOrder);
          return;
        }
        
        if (response.isBeingProcessed) {
          // Zeige Warnung an, dass die Bestellung bereits bearbeitet wird
          this.showOrderBeingProcessedWarning(order, response.message);
        } else {
          // Bestellung kann bearbeitet werden
          this.proceedWithOrderEdit(order);
        }
      },
      error: (error) => {
        console.error('❌ [EDIT-ORDER] Fehler beim Prüfen des Bearbeitungsstatus:', error);
        // Bei Fehler trotzdem fortfahren (Fallback-Verhalten)
        this.proceedWithOrderEdit(order);
      }
    });
  }

  // Methode zum Fortfahren mit der Bearbeitung (nach Statusprüfung)
  private proceedWithOrderEdit(order: Order): void {
    // Speichere den ursprünglichen Status vor der Bearbeitung
    const originalStatus = order.status;
    console.log('💾 [EDIT-ORDER] Ursprünglicher Status gespeichert:', originalStatus);
    
    // Setze den Status auf "in_progress" wenn die Bestellung bearbeitet wird
    if (order.status !== 'in_progress') {
      console.log('📝 [EDIT-ORDER] Setze Status auf "in_progress" für Bestellung:', order.order_id);
      this.updateOrderStatusToInProgress(order);
    }
    
    // Transformiere die Bestelldaten in das erwartete Format für Customer Orders
    const orderData = {
      customer: {
        id: 0,
        customer_number: order.customer_number || order.order_id.toString(),
        last_name_company: '',
        name_addition: '',
        email: '',
        street: '',
        city: '',
        postal_code: '',
        _country_code: ''
      },
      items: order.items.map((item: OrderItem) => ({
        id: item.product_id,
        article_number: item.product_article_number,
        article_text: item.product_name,
        sale_price: parseFloat(item.price),
        quantity: item.quantity,
        different_price: item.different_price ? parseFloat(item.different_price) : null,
        description: item.product_name,
        cost_price: 0,
        original_price: parseFloat(item.price),
        tax_code: item.tax_code || 1 // MwSt-Code für Bruttopreis-Berechnung
      })),
      differentCompanyName: '',
      editMode: true, // Flag für Bearbeitungsmodus
      editingOrderId: order.order_id, // Speichere die Order ID
      originalStatus: originalStatus, // ✅ Speichere den ursprünglichen Status
      orderDate: order.order_date,
      deliveryDate: order.delivery_date,
      customerNotes: order.customer_notes || '' // Übernehme die Kundenanmerkungen
    };

    // Kategorie-Sortierung entfernt - ursprüngliche Reihenfolge der Positionen wird beibehalten
    console.log('ℹ️ [EDIT-ORDER] Ursprüngliche Reihenfolge der Positionen wird beibehalten');

    // Speichere die Bestelldaten im localStorage für die Customer Orders Komponente
    localStorage.setItem('pendingOrderData', JSON.stringify(orderData));
    
    console.log('💾 [EDIT-ORDER] Bestelldaten im localStorage gespeichert (Bearbeitungsmodus)');
    
    // Navigiere zur Customer Orders Seite
    this.router.navigate(['/customer-orders']);
  }

  goBack(): void {
    this.router.navigate(['/admin']);
  }

  goToCustomerOrders(): void {
    this.router.navigate(['/customer-orders']);
  }

  // Methode zum Anzeigen der Warnung bei bereits bearbeiteten Bestellungen
  private showOrderBeingProcessedWarning(order: Order, message: string): void {
    this.processingOrderId = order.order_id;
    this.processingWarningMessage = message;
    this.showProcessingWarning = true;
    console.warn('⚠️ [EDIT-ORDER] Bestellung wird bereits bearbeitet:', order.order_id);
  }

  // Methode zum Schließen der Bearbeitungswarnung
  closeProcessingWarning(): void {
    this.showProcessingWarning = false;
    this.processingWarningMessage = '';
    this.processingOrderId = null;
    
    // Lade die Bestellungen neu, um den aktuellen Status zu aktualisieren
    console.log('🔄 [CLOSE-WARNING] Lade Bestellungen neu nach Warnung...');
    this.loadOrders().subscribe();
  }

  // Hilfsmethode um MwSt-Rate basierend auf tax_code zu bekommen
  getTaxRate(taxCode?: number): number {
    switch (taxCode) {
      case 1: return 0.19; // 19% MwSt
      case 2: return 0.07; // 7% MwSt
      case 3: return 0.00; // 0% MwSt
      default: return 0.19; // Standard: 19% MwSt
    }
  }

  // Hilfsmethode um den MwSt-Prozentsatz als String zu bekommen
  getTaxRatePercent(taxCode?: number): string {
    const rate = this.getTaxRate(taxCode);
    return (rate * 100).toFixed(0) + '%';
  }

  // Hilfsmethode um Bruttopreis zu berechnen (Netto + MwSt)
  getGrossPrice(netPrice: number, taxCode?: number): number {
    const taxRate = this.getTaxRate(taxCode);
    return netPrice * (1 + taxRate);
  }

  // Hilfsmethode um den Bruttopreis für ein OrderItem zu bekommen
  getItemGrossPrice(item: OrderItem): number {
    const netPrice = parseFloat(item.different_price || item.price);
    return this.getGrossPrice(netPrice, item.tax_code);
  }

  // Hilfsmethode um den Gesamt-Bruttopreis einer Bestellung zu berechnen
  getOrderTotalGross(order: Order): number {
    if (!order) {
      return 0;
    }
    if (order.items && order.items.length > 0) {
      return order.items.reduce((sum, item) => {
        const netPrice = parseFloat(item.different_price || item.price || '0');
        const grossPrice = this.getGrossPrice(netPrice, item.tax_code);
        const quantity = Number(item.quantity) || 0;
        return sum + (grossPrice * quantity);
      }, 0);
    }
    // Schlanke Listenansicht: serverseitig berechnetes Brutto
    if (order.total_gross != null && order.total_gross !== '') {
      const gross = parseFloat(String(order.total_gross));
      if (!isNaN(gross)) {
        return gross;
      }
    }
    const fallback = parseFloat(order.total_price || '0');
    return isNaN(fallback) ? 0 : fallback;
  }

  // Datumsfilter-Methoden
  clearDateFilter(): void {
    this.dateFrom = '';
    this.dateTo = '';
    // Lösche die Datumswerte aus LocalStorage
    localStorage.removeItem('orderOverviewDateFrom');
    localStorage.removeItem('orderOverviewDateTo');
  }
  
  // Lade Datumsfilter aus LocalStorage
  private loadDateFiltersFromLocalStorage(): void {
    const savedDateFrom = localStorage.getItem('orderOverviewDateFrom');
    const savedDateTo = localStorage.getItem('orderOverviewDateTo');
    
    if (savedDateFrom) {
      this.dateFrom = savedDateFrom;
      console.log('📅 [ORDER-OVERVIEW] Datum Von aus LocalStorage geladen:', this.dateFrom);
    }
    
    if (savedDateTo) {
      this.dateTo = savedDateTo;
      console.log('📅 [ORDER-OVERVIEW] Datum Bis aus LocalStorage geladen:', this.dateTo);
    }
  }
  
  // Event-Handler für Datum Von Änderung
  onDateFromChange(value: string): void {
    if (value) {
      localStorage.setItem('orderOverviewDateFrom', value);
      console.log('💾 [ORDER-OVERVIEW] Datum Von in LocalStorage gespeichert:', value);
    } else {
      localStorage.removeItem('orderOverviewDateFrom');
    }
  }
  
  // Event-Handler für Datum Bis Änderung
  onDateToChange(value: string): void {
    if (value) {
      localStorage.setItem('orderOverviewDateTo', value);
      console.log('💾 [ORDER-OVERVIEW] Datum Bis in LocalStorage gespeichert:', value);
    } else {
      localStorage.removeItem('orderOverviewDateTo');
    }
  }

  focusDateInput(field: 'dateFrom' | 'dateTo'): void {
    const inputId = field === 'dateFrom' ? 'dateFrom' : 'dateTo';
    const input = document.getElementById(inputId) as HTMLInputElement;
    if (input) {
      input.focus();
      input.showPicker?.();
    }
  }

  openDatePicker(field: 'dateFrom' | 'dateTo'): void {
    const inputId = field === 'dateFrom' ? 'dateFrom' : 'dateTo';
    const input = document.getElementById(inputId) as HTMLInputElement;
    if (input) {
      input.focus();
      input.showPicker?.();
    }
  }

  toggleArchived(): void {
    this.showArchived = !this.showArchived;
    if (this.showArchived) {
      this.showParkedOnly = false;
      // Archivierte nachladen (weiterhin ohne Items)
      this.loadOrders({ excludeArchived: false, includeItems: false }).subscribe();
    }
  }

  toggleParkedOnly(): void {
    this.showParkedOnly = !this.showParkedOnly;
    if (this.showParkedOnly) {
      this.showArchived = false;
    }
  }
} 