import { ChangeDetectorRef, Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { gsap } from 'gsap';
import { ToggleCartService } from '../toggle-cart.service';
import { GlobalService } from '../global.service';
import { OrderService } from '../order.service';
import { FormsModule } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { MyDialogComponent } from '../my-dialog/my-dialog.component';
import { environment } from '../../environments/environment';

@Component({
  selector: 'app-warenkorb',
  imports: [FormsModule],
  templateUrl: './warenkorb.component.html',
  styleUrl: './warenkorb.component.scss'
})
export class WarenkorbComponent implements OnInit, OnDestroy {

  isVisible = false;
  /** bleibt während der Schließ-Animation noch gerendert */
  rendered = false;
  @ViewChild('cartPanel') private cartPanel?: ElementRef<HTMLElement>;
  private cartTimeline?: gsap.core.Animation;
  private visibilitySub?: Subscription;
  orderData = {};
  isDelivery: boolean = true; // Standardmäßig auf Lieferung gesetzt
  street: string | null = localStorage.getItem('street') ? localStorage.getItem('street') : '';
  zipCode: string | null = localStorage.getItem('zipcode') ? localStorage.getItem('zipcode') : '';
  city: string | null= localStorage.getItem('city') ? localStorage.getItem('city') : '';
  delivery_date: string | null = '';
  dateInvalid = false;
  customer_notes: string | null = '';
  combinedValue: string = '';
  
  // Lokaler Bestätigungsdialog
  // showClearConfirmation: boolean = false;
  // showOrderConfirmation: boolean = false;
  // showRemoveItemConfirmation: boolean = false;
  // itemToRemove: any = null;

  

  constructor(
    private toggleService: ToggleCartService,
    public globalService: GlobalService,
    private orderService: OrderService,
    private dialog: MatDialog,
    private ngZone: NgZone,
    private cdr: ChangeDetectorRef
  ) {
    this.visibilitySub = this.toggleService.isVisible$.subscribe(state => {
      this.isVisible = state;
      if (state) this.showPopover();
      else this.hidePopover();
    });
  }

  ngOnDestroy(): void {
    this.visibilitySub?.unsubscribe();
    this.cartTimeline?.kill();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    // Escape in einem offenen Bestätigungsdialog schließt nur den Dialog
    if (this.isVisible && this.dialog.openDialogs.length === 0) {
      this.toggleService.close();
      this.toggleService.anchor?.focus();
    }
  }

  @HostListener('window:resize')
  onResize(): void {
    // Nicht schließen: am Smartphone löst schon die Bildschirmtastatur ein resize aus
    const panel = this.cartPanel?.nativeElement;
    if (!this.isVisible || !panel) return;
    this.positionPopover(panel);

    // Das Popover ist jetzt evtl. niedriger: aktives Eingabefeld sichtbar halten
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.matches('input, textarea') && panel.contains(active)) {
      active.scrollIntoView({ block: 'nearest' });
    }
  }

  /** Richtet das Popover am Warenkorb-Button aus und begrenzt es auf die sichtbare Höhe. */
  private positionPopover(panel: HTMLElement) {
    const anchor = this.toggleService.anchor;
    const btn = anchor?.getBoundingClientRect();
    const bar = anchor?.closest('header')?.getBoundingClientRect();
    const top = Math.round((bar?.bottom ?? 62) + 8);
    const width = panel.offsetWidth;
    const anchorRight = btn ? window.innerWidth - btn.right - 2 : 16;
    const right = Math.round(Math.min(Math.max(8, anchorRight), window.innerWidth - width - 8));

    panel.style.top = `${top}px`;
    panel.style.right = `${right}px`;
    panel.style.maxHeight = `${Math.max(260, window.innerHeight - top - 12)}px`;
    return { btn, top, right, width };
  }

  /**
   * Gleiche Bewegung wie das Benutzermenü: das Popover zoomt aus dem
   * Warenkorb-Button heraus auf (nur transform/opacity → läuft auf der GPU),
   * Kopf, Liste, Optionen und Fuß blenden kurz gestaffelt ein.
   */
  private showPopover(): void {
    this.rendered = true;
    this.cdr.detectChanges();

    const panel = this.cartPanel?.nativeElement;
    if (!panel) return;
    this.cartTimeline?.kill();
    panel.style.pointerEvents = '';

    const { btn, top, right, width } = this.positionPopover(panel);
    const panelLeft = window.innerWidth - right - width;
    const originX = btn ? btn.left + btn.width / 2 - panelLeft : width - 20;
    const originY = btn ? btn.top + btn.height / 2 - top : -20;
    const reveals = panel.querySelectorAll<HTMLElement>('.cart-reveal');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.ngZone.runOutsideAngular(() => {
      const tl = gsap.timeline();
      if (reduceMotion) {
        tl.set(reveals, { autoAlpha: 1, y: 0 })
          .fromTo(panel, { autoAlpha: 0, scale: 1, y: 0 }, { autoAlpha: 1, duration: 0.15, ease: 'none' });
      } else {
        tl.fromTo(
            panel,
            { transformOrigin: `${originX}px ${originY}px`, scale: 0.55, y: -4, autoAlpha: 0 },
            { scale: 1, y: 0, autoAlpha: 1, duration: 0.38, ease: 'expo.out', force3D: true },
            0
          )
          .fromTo(
            reveals,
            { autoAlpha: 0, y: -4 },
            { autoAlpha: 1, y: 0, duration: 0.26, stagger: { amount: 0.14 }, ease: 'power2.out', force3D: true },
            0.06
          );
      }
      this.cartTimeline = tl;
    });
  }

  private hidePopover(): void {
    const panel = this.cartPanel?.nativeElement;
    if (!this.rendered || !panel) {
      this.rendered = false;
      return;
    }
    this.cartTimeline?.kill();
    panel.style.pointerEvents = 'none'; // keine Hover-Zustände während des Schließens

    this.ngZone.runOutsideAngular(() => {
      this.cartTimeline = gsap.to(panel, {
        scale: 0.92,
        y: -4,
        autoAlpha: 0,
        duration: 0.18,
        ease: 'power2.out',
        force3D: true,
        onComplete: () => {
          this.ngZone.run(() => {
            // nur abbauen, wenn nicht inzwischen wieder geöffnet wurde
            if (!this.isVisible) this.rendered = false;
          });
        },
      });
    });
  }

  ngOnInit(): void {
    // Berechne den Gesamtpreis beim Initialisieren
    this.getTotalPrice();
  }

  toggleDelivery(fulfillment_type:string) {
     if (fulfillment_type == 'pickup') {
      this.isDelivery = false;
     }
     else {
      this.isDelivery = true
     }
  }

  onDeliveryDateChange(): void {
    if (this.delivery_date?.trim()) {
      this.dateInvalid = false;
    }
  }

  sendOrder() {
    if (!this.delivery_date?.trim()) {
      this.dateInvalid = true;
      const label = this.isDelivery ? 'Lieferdatum' : 'Abholdatum';
      this.dialog.open(MyDialogComponent, {
        data: {
          title: 'Datum fehlt',
          message: `Bitte ein ${label} angeben. Das Datum ist ein Pflichtfeld.`,
          buttonLabel: 'OK'
        },
        maxWidth: '400px',
        minWidth: '300px',
      });
      return;
    }

    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Bestellung bestätigen',
        message: 'Möchten Sie die Bestellung abschließen?',
        isConfirmation: true,
        confirmLabel: 'Bestellen',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        this.confirmOrder();
      }
    });
  }

  confirmOrder() {
    this.getTotalPrice();
    
    // PFAND-Artikel automatisch hinzufügen BEVOR die Bestellung abgesendet wird
    this.addPfandArticlesToOrder();
    
    const newAddress = this.city + '$' + this.zipCode + '$' + this.street;
    // save address for next orders
    localStorage.setItem('city', this.city ? this.city : '')
    localStorage.setItem('zipcode', this.zipCode ? this.zipCode : '')
    localStorage.setItem('street', this.street ? this.street : '')

    this.globalService.orderData.total_price = this.globalService.totalPrice
    
    // Ensure description is set for all items (wie in Customer Orders)
    this.globalService.warenkorb.forEach(item => {
      if (!item.description && item.article_text) {
        item.description = item.article_text;
      }
    });
    
    // Kundendaten hinzufügen, falls ein Kunde ausgewählt wurde
    let customerData: any = {};
    if (this.globalService.selectedCustomer) {
      customerData = {
        customer_id: this.globalService.selectedCustomer.id,
        customer_number: this.globalService.selectedCustomer.customer_number,
        customer_name: this.globalService.selectedCustomer.last_name_company,
        customer_addition: this.globalService.selectedCustomer.name_addition,
        customer_city: this.globalService.selectedCustomer.city,
        customer_email: this.globalService.selectedCustomer.email,
        different_company_name: this.globalService.selectedCustomer.last_name_company || ''
      };
    }
    
    const completeOrder = {
      orderData: {
          ...this.globalService.orderData,
          ...customerData,
          shipping_address: newAddress ? newAddress : '',
          fulfillment_type: this.isDelivery ? 'delivery' : 'pickup', // Hier den gewünschten Wert setzen TOGGLE
          delivery_date: this.delivery_date,
          customer_notes: this.customer_notes
      },
      orderItems: this.globalService.warenkorb
  };
    const getToken = localStorage.getItem("token");

    // 🔍 PAYLOAD LOGGING - Bestellung wird abgesendet
    console.log('🚀 [WARENKORB] Bestellung wird abgesendet:');
    console.log('📋 [WARENKORB] Vollständiges Order-Payload:', JSON.stringify(completeOrder, null, 2));
    console.log('💰 [WARENKORB] Gesamtpreis:', completeOrder.orderData.total_price);
    console.log('📦 [WARENKORB] Anzahl Artikel:', completeOrder.orderItems.length);
    console.log('👤 [WARENKORB] Kunde:', customerData.customer_id ? `ID: ${customerData.customer_id}` : 'Kein Kunde ausgewählt');
    console.log('📅 [WARENKORB] Lieferdatum:', completeOrder.orderData.delivery_date);
    console.log('📍 [WARENKORB] Lieferart:', completeOrder.orderData.fulfillment_type);
    console.log('🏠 [WARENKORB] Lieferadresse:', completeOrder.orderData.shipping_address);
    console.log('📝 [WARENKORB] Anmerkungen:', completeOrder.orderData.customer_notes);
    console.log('🔑 [WARENKORB] Token vorhanden:', !!getToken);
    console.log('🌐 [WARENKORB] Endpoint:', '${environment.apiUrl}/api/orders');

    this.orderService.placeOrder(completeOrder, getToken).subscribe({
      next: (response) => {
        console.log('✅ [WARENKORB] Bestellung erfolgreich abgesendet! Response:', response);
        this.showOrderCompletedDialog();
        // Warenkorb leeren
        this.globalService.warenkorb = [];
        this.globalService.totalPrice = 0;
        localStorage.removeItem('warenkorb');
        // Ausgewählten Kunden löschen
        this.globalService.clearSelectedCustomer();
      },
      error: (error) => {
        console.error('❌ [WARENKORB] Fehler beim Absenden der Bestellung:', error);
        console.error('❌ [WARENKORB] Fehler Details:', error?.message, error?.status, error?.statusText);
        this.showOrderErrorDialog();
        // Ausgewählten Kunden auch bei Fehler löschen
        this.globalService.clearSelectedCustomer();
      },
      complete: () => {
        this.toggleService.close(); // Warenkorb schließen nach Abschluss
      }
    });
    
  }

  cancelOrder() {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Bestellung abbrechen',
        message: 'Möchten Sie die Bestellung wirklich abbrechen?',
        buttonLabel: 'Abbrechen',
        cancelLabel: 'Zurück'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        this.toggleService.close();
      }
    });
  }

  // Neue Methode: PFAND-Artikel automatisch zur Bestellung hinzufügen
  addPfandArticlesToOrder() {
    console.log('🔄 [PFAND-LOGIC] Starte PFAND-Artikel Logik...');
    
    // Hole alle PFAND-Artikel aus dem GlobalService
    const pfandArtikels = this.globalService.getPfandArtikels();
    console.log('📦 [PFAND-LOGIC] Verfügbare PFAND-Artikel:', pfandArtikels.length);
    
    if (pfandArtikels.length === 0) {
      console.log('⚠️ [PFAND-LOGIC] Keine PFAND-Artikel verfügbar');
      return;
    }
    
    // Erstelle eine Kopie des Warenkorbs für die Verarbeitung
    const warenkorbCopy = [...this.globalService.warenkorb];
    const newItems: any[] = [];
    
    // Durchlaufe alle Artikel im Warenkorb
    warenkorbCopy.forEach((artikel, index) => {
      // Prüfe, ob der Artikel ein custom_field_1 hat (PFAND-Referenz)
      if (artikel.custom_field_1) {
        console.log(`🔍 [PFAND-LOGIC] Artikel ${artikel.article_text} hat custom_field_1: ${artikel.custom_field_1}`);
        
        // Suche nach dem passenden PFAND-Artikel
        const matchingPfand = pfandArtikels.find(pfand => 
          pfand.article_number === artikel.custom_field_1
        );
        
        if (matchingPfand) {
          console.log(`✅ [PFAND-LOGIC] PFAND-Artikel gefunden: ${matchingPfand.article_text}`);
          
          // Erstelle den PFAND-Artikel mit der gleichen Menge wie der Hauptartikel
          const pfandItem = {
            ...matchingPfand,
            quantity: artikel.quantity,
            description: matchingPfand.article_text,
            parent_article_number: artikel.article_number, // Referenz zum Hauptartikel
            is_pfand: true // Markierung als PFAND-Artikel
          };
          
          // Füge den PFAND-Artikel zur Liste der neuen Artikel hinzu
          newItems.push({
            item: pfandItem,
            insertAfterIndex: index
          });
          
          console.log(`➕ [PFAND-LOGIC] PFAND-Artikel wird hinzugefügt: ${pfandItem.article_text}, Menge: ${pfandItem.quantity}`);
        } else {
          console.log(`❌ [PFAND-LOGIC] Kein passender PFAND-Artikel gefunden für custom_field_1: ${artikel.custom_field_1}`);
        }
      } else {
        console.log(`ℹ️ [PFAND-LOGIC] Artikel ${artikel.article_text} hat kein custom_field_1`);
      }
    });
    
    // Füge alle PFAND-Artikel in umgekehrter Reihenfolge hinzu (damit die Indizes stimmen)
    newItems.reverse().forEach(({ item, insertAfterIndex }) => {
      this.globalService.warenkorb.splice(insertAfterIndex + 1, 0, item);
    });
    
    console.log(`🎯 [PFAND-LOGIC] PFAND-Logik abgeschlossen. ${newItems.length} PFAND-Artikel hinzugefügt.`);
    console.log(`📋 [PFAND-LOGIC] Neuer Warenkorb:`, this.globalService.warenkorb);
    
    // Aktualisiere den Warenkorb im localStorage
    localStorage.setItem('warenkorb', JSON.stringify(this.globalService.warenkorb));
    
    // Aktualisiere den Gesamtpreis
    this.getTotalPrice();
  }



  getTotalPrice() {
    this.globalService.totalPrice = this.globalService.warenkorb.reduce((summe, artikel) => {
      // Verwende different_price wenn ein Kunde ausgewählt ist und different_price vorhanden ist
      const itemPrice = (this.globalService.selectedCustomer && artikel.different_price !== undefined) 
        ? artikel.different_price 
        : artikel.sale_price;
      return summe + (itemPrice * parseInt(artikel.quantity));
    }, 0);
  }

  reduceQuantity(artikel: any) {
    if (artikel.quantity > 1) {
        artikel.quantity--;
    } else {
        this.removeItem(artikel);
        return; // Verhindert zusätzliches UI-Update nach removeItem
    }

    this.updateWarenkorb();
  }

  increaseQuantity(artikel: any) {
    artikel.quantity++;
    this.updateWarenkorb();
  }

  updateWarenkorb() {
    // Setze eine neue Referenz, damit Angular das UI updated
    this.globalService.warenkorb = [...this.globalService.warenkorb];
    this.getTotalPrice();
    localStorage.setItem('warenkorb', JSON.stringify(this.globalService.warenkorb))
  }

  
  removeItem(artikel: any) {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Artikel entfernen',
        message: `Möchten Sie das Artikel "${artikel.article_text}" wirklich aus dem Warenkorb entfernen?`,
        isConfirmation: true,
        confirmLabel: 'Entfernen',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        // Warenkorb im GlobalService aktualisieren
        this.globalService.warenkorb = this.globalService.warenkorb.filter(
          item => item.article_number !== artikel.article_number
        );

        // Neue Referenz setzen, damit Angular das UI aktualisiert
        this.globalService.warenkorb = [...this.globalService.warenkorb];
        this.getTotalPrice();
        localStorage.setItem('warenkorb', JSON.stringify(this.globalService.warenkorb));
        
        // Modal schließen und Referenz löschen
      }
    });
  }

  confirmRemoveItem() {
    // Diese Methode wird nicht mehr benötigt
  }

  cancelRemoveItem() {
    // Diese Methode wird nicht mehr benötigt
  }

  clearCart() {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Warenkorb leeren',
        message: 'Möchten Sie den gesamten Warenkorb wirklich leeren?',
        isConfirmation: true,
        confirmLabel: 'Leeren',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        // Warenkorb komplett leeren
        this.globalService.warenkorb = [];
        this.globalService.totalPrice = 0;
        localStorage.removeItem('warenkorb');
        
        // Ausgewählten Kunden löschen
        this.globalService.clearSelectedCustomer();
        
        // Dialog schließen
      }
    });
  }

  closeWarenkorb(){
    this.toggleService.close();
  }

  showOrderCompletedDialog(): void {
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Bestellung abgeschlossen',
        message: 'Vielen Dank für deine Bestellung! Eine Bestellbestätigung wurde an deine E-Mail-Adresse gesendet.',
        buttonLabel: 'OK'
      },
      maxWidth: '400px',
      minWidth: '300px',
    });
    }
  
    showOrderErrorDialog() {
      this.dialog.open(MyDialogComponent, {
        data: {
          title: 'Fehler!',
          message: 'Die Bestellung konnte nicht abgesendet werden! Versuche es erneut.',
          buttonLabel: 'OK'
        },
        maxWidth: '400px',
        minWidth: '300px',
      });
    }
}
