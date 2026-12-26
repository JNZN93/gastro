import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { environment } from '../../environments/environment';
import { Component, OnInit, inject, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MyDialogComponent } from '../my-dialog/my-dialog.component';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';


@Component({
  selector: 'app-public-order-review',
  standalone: true,
  imports: [CommonModule, MatDialogModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="review-page">
      <div class="topbar">
        <button class="back" (click)="goBack()">←</button>
        <div class="heading">
          <h1>Bestellübersicht</h1>
          <div class="customer" *ngIf="customer?.last_name_company">für {{ customer.last_name_company }}</div>
        </div>
        <button class="clear-cart" (click)="clearCart()" *ngIf="items && items.length > 0">
          <span class="clear-text-desktop">Warenkorb leeren</span>
          <span class="clear-text-mobile">Leeren</span>
        </button>
      </div>

      <!-- Lieferart und Datum Auswahl -->
      <div class="delivery-options" *ngIf="items && items.length && !orderSubmitted">
        <div class="delivery-options-content">
          <h3>Lieferdetails</h3>
          
          <!-- Lieferart Auswahl -->
          <div class="form-group">
            <label for="fulfillmentType">Lieferart *</label>
            <div class="radio-group">
              <label class="radio-option">
                <input 
                  type="radio" 
                  id="delivery" 
                  name="fulfillmentType" 
                  value="delivery" 
                  [(ngModel)]="selectedFulfillmentType"
                  (change)="onFulfillmentTypeChange()"
                />
                <span class="radio-label">
                  <span class="radio-icon">🚚</span>
                  Lieferung
                </span>
              </label>
              
              <label class="radio-option">
                <input 
                  type="radio" 
                  id="pickup" 
                  name="fulfillmentType" 
                  value="pickup" 
                  [(ngModel)]="selectedFulfillmentType"
                  (change)="onFulfillmentTypeChange()"
                />
                <span class="radio-label">
                  <span class="radio-icon">🏪</span>
                  Abholung
                </span>
              </label>
            </div>
          </div>
          
          <!-- Datum Auswahl -->
          <div class="form-group">
            <label for="deliveryDate">{{ selectedFulfillmentType === 'pickup' ? 'Abholdatum' : 'Lieferdatum' }} *</label>
            <input 
              type="date" 
              id="deliveryDate" 
              class="date-input"
              [(ngModel)]="selectedDate"
              [min]="getMinDate()"
              (change)="onDateChange()"
              placeholder="Bitte Datum wählen"
            />
          </div>
          
          <!-- Uhrzeit Auswahl (nur bei Abholung) -->
          <div class="form-group" *ngIf="selectedFulfillmentType === 'pickup'">
            <label for="pickupTime">Abholzeit *</label>
            <input 
              type="time" 
              id="pickupTime" 
              class="date-input"
              [(ngModel)]="selectedTime"
              (change)="onTimeChange()"
              placeholder="Bitte Uhrzeit wählen"
            />
          </div>
          
          <div class="form-hint" *ngIf="!isFormValid()">
            <span class="warning-icon">⚠️</span>
            <span *ngIf="selectedFulfillmentType === 'pickup'">
              Bitte wählen Sie eine Lieferart, ein Datum und eine Uhrzeit aus
            </span>
            <span *ngIf="selectedFulfillmentType !== 'pickup'">
              Bitte wählen Sie eine Lieferart und ein Datum aus
            </span>
          </div>
        </div>
      </div>

      <!-- Submit button directly under topbar -->
      <div class="submit-container" *ngIf="items && items.length && !orderSubmitted">
        <button class="submit" (click)="confirmAndSubmitOrder()" [disabled]="isSubmitting || !isFormValid()">
          <span *ngIf="!isSubmitting">Bestellung absenden</span>
          <span *ngIf="isSubmitting">Sende...</span>
        </button>
        

      </div>

      <!-- PDF Download button after successful order -->
      <div class="pdf-download-container" *ngIf="orderSubmitted">
        <button class="pdf-download-btn" (click)="downloadOrderPDF()">
          📄 Bestellung als PDF herunterladen
        </button>
        <button class="shop-btn" (click)="goToOnlineShop()">
          🛒 Zum Online-Shop
        </button>
        <div class="success-message">
          ✅ Bestellung erfolgreich abgesendet!
        </div>
      </div>

      <!-- Content Container mit fester Höhe für mobile/tablet -->
      <div class="content-container">
        <div class="content">
          <ng-container *ngIf="items && items.length; else empty">
            <div class="items">
              <div class="item-card" *ngFor="let item of items; trackBy: trackByItem">
                <div class="media">
                  <img *ngIf="item.main_image_url" [src]="item.main_image_url" [alt]="item.article_text" />
                  <div *ngIf="!item.main_image_url" class="placeholder">📦</div>
                </div>
                <div class="info">
                  <div class="name">{{ item.article_text }}</div>
                  <div class="meta">Art.-Nr.: {{ item.article_number || item.product_id }}</div>
                  <div class="price-line" *ngIf="unitPrice(item) > 0">
                    <span>{{ item.quantity }} × {{ unitPrice(item) | currency:'EUR':'symbol':'1.2-2' }}</span>
                    <strong>{{ item.quantity * unitPrice(item) | currency:'EUR':'symbol':'1.2-2' }}</strong>
                  </div>
                </div>
                <div class="actions">
                  <div class="quantity-controls">
                    <button class="qty-btn minus" (click)="reduceQuantity(item)" [disabled]="item.quantity <= 1">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 12H4"/>
                      </svg>
                    </button>
                    <span class="qty-display">{{ item.quantity }}</span>
                    <button class="qty-btn plus" (click)="increaseQuantity(item)">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                      </svg>
                    </button>
                  </div>
                  <button class="remove-btn" (click)="removeItem(item)" title="Entfernen">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2m3 0v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6h14z"/>
                    </svg>
                  </button>
                </div>
                <!-- Pfand wird nicht gespeichert, sondern immer aus der Menge berechnet -->
                <div class="pfand-line" *ngIf="pfandFor(item) as pfand">
                  <span>+ Pfand: {{ pfand.quantity }} × {{ pfand.unitPrice | currency:'EUR':'symbol':'1.2-2' }}</span>
                  <span>{{ pfand.total | currency:'EUR':'symbol':'1.2-2' }}</span>
                </div>
              </div>
            </div>

            <!-- Summe: Ware, Pfand, Gesamt (netto) -->
            <div class="order-summary">
              <div class="sum-row"><span>Ware</span><span>{{ wareTotal | currency:'EUR':'symbol':'1.2-2' }}</span></div>
              <div class="sum-row" *ngIf="pfandTotal > 0"><span>Pfand</span><span>{{ pfandTotal | currency:'EUR':'symbol':'1.2-2' }}</span></div>
              <div class="sum-row sum-total"><span>Summe netto</span><span>{{ wareTotal + pfandTotal | currency:'EUR':'symbol':'1.2-2' }}</span></div>
              <p class="price-hint">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/>
                  <line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
                <span>Alle Preise Nettopreise (zzgl. MwSt.). Preise und Pfand können abweichen.</span>
              </p>
            </div>
          </ng-container>
          <ng-template #empty>
            <div class="empty">Keine Artikel ausgewählt.</div>
          </ng-template>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .review-page { 
      height: 100vh; /* Vollständige Viewport-Höhe */
      background: #f8f9fb; 
      display: flex; 
      flex-direction: column;
      overflow: hidden;
      margin-top: 0; /* margin-top entfernen */
      position: fixed; /* WICHTIG: Fixed positioning für Safari */
      top: 0;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 1; /* Unter dem Header */
    }
    
    /* Safari-spezifische Fixes */
    @supports (-webkit-touch-callout: none) {
      .review-page {
        height: calc(100vh - 80px - env(safe-area-inset-bottom)); /* Automatisch für alle iPhones */
        -webkit-overflow-scrolling: touch;
        -webkit-transform: translateZ(0); /* Hardware-Beschleunigung */
        transform: translateZ(0);
      }
    }
    .topbar { 
      height: var(--header-height, 80px);
      flex-shrink: 0;
      z-index: 5; 
      display: flex; 
      align-items: center; 
      gap: 12px; 
      padding: 12px 16px; 
      background: linear-gradient(180deg, #ffffff 0%, #fafafa 100%); 
      border-bottom: 1px solid #eee; 
      justify-content: space-between;
    }
    .back { 
      appearance: none; 
      border: 1px solid #9ca3af; 
      background: #f3f4f6; 
      color: #6b7280;
      padding: 8px 12px; 
      border-radius: 10px; 
      cursor: pointer; 
      font-weight: 500; 
    }
    .heading h1 { 
      margin: 0; 
      font-size: 20px; 
    }
    .clear-cart {
      appearance: none;
      border: 1px solid #dc2626;
      background: #fff;
      color: #dc2626;
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
      font-weight: 500;
      font-size: 14px;
      transition: all 0.2s;
    }
    .clear-cart:hover {
      background: #dc2626;
      color: #fff;
    }

    // Responsive text display for clear cart button
    .clear-text-desktop {
      display: inline;
    }
    
    .clear-text-mobile {
      display: none;
    }
    
    // Mobile and tablet: show shorter text
    @media (max-width: 1024px) {
      .clear-text-desktop {
        display: none;
      }
      
      .clear-text-mobile {
        display: inline;
      }
    }
    .customer { 
      color: #6b7280; 
      font-size: 12px; 
      margin-top: 2px; 
    }
    
    /* Lieferart und Datum Styles */
    .delivery-options {
      flex-shrink: 0;
      padding: 20px 16px;
      background: #ffffff;
      border-bottom: 1px solid #eee;
      box-shadow: 0 2px 8px rgba(0,0,0,0.05);
    }
    
    .delivery-options-content {
      max-width: 600px;
      margin: 0 auto;
    }
    
    .delivery-options h3 {
      margin: 0 0 16px 0;
      font-size: 18px;
      font-weight: 600;
      color: #111827;
    }
    
    .form-group {
      margin-bottom: 16px;
    }
    
    .form-group label {
      display: block;
      font-weight: 600;
      color: #374151;
      margin-bottom: 8px;
      font-size: 14px;
    }
    
    .radio-group {
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
    }
    
    .radio-option {
      flex: 1;
      min-width: 140px;
      position: relative;
      cursor: pointer;
    }
    
    .radio-option input[type="radio"] {
      position: absolute;
      opacity: 0;
      cursor: pointer;
    }
    
    .radio-label {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 12px 16px;
      background: #f9fafb;
      border: 2px solid #e5e7eb;
      border-radius: 10px;
      transition: all 0.2s;
      font-weight: 500;
      color: #374151;
    }
    
    .radio-option input[type="radio"]:checked + .radio-label {
      background: #dbeafe;
      border-color: #3b82f6;
      color: #1e40af;
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
    }
    
    .radio-label:hover {
      border-color: #3b82f6;
    }
    
    .radio-icon {
      font-size: 20px;
    }
    
    .date-input {
      width: 100%;
      padding: 12px 16px;
      border: 2px solid #e5e7eb;
      border-radius: 10px;
      font-size: 16px;
      font-family: inherit;
      transition: all 0.2s;
      background: #ffffff;
      color: #111827;
    }
    
    .date-input:focus {
      outline: none;
      border-color: #3b82f6;
      box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
    }
    
    .date-input:invalid {
      border-color: #ef4444;
    }
    
    .form-hint {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px;
      background: #fef3c7;
      border: 1px solid #fbbf24;
      border-radius: 8px;
      color: #92400e;
      font-size: 13px;
      margin-top: 12px;
    }
    
    .warning-icon {
      font-size: 16px;
    }
    
    @media (max-width: 767px) {
      .delivery-options {
        padding: 16px 12px;
      }
      
      .delivery-options h3 {
        font-size: 16px;
      }
      
      .radio-option {
        min-width: 120px;
      }
      
      .radio-label {
        padding: 10px 12px;
        font-size: 14px;
      }
      
      .date-input {
        font-size: 15px;
        padding: 10px 14px;
      }
    }
    
    .content { 
      flex: 1;
      max-width: 1000px; 
      margin: 0 auto; 
      padding: 16px 16px 32px 16px; 
      overflow-y: auto; 
      -webkit-overflow-scrolling: touch;
      width: 100%;
      box-sizing: border-box;
      padding-bottom: 300px;
      margin-bottom: 0;
    }
    
    .submit-container {
      flex-shrink: 0;
      padding: 16px;
      background: #fff;
      border-bottom: 1px solid #eee;
      display: flex;
      justify-content: center;
      align-items: center;
      gap: 12px;
    }
    
    .submit {
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      color: white;
      border: none;
      padding: 16px 32px;
      border-radius: 12px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);
      min-width: 200px;
    }
    
    .submit:hover:not(:disabled) {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(16, 185, 129, 0.4);
    }
    
    .submit:disabled {
      opacity: 0.6;
      cursor: not-allowed;
      transform: none;
    }

    /* PDF Download Container */
    .pdf-download-container {
      flex-shrink: 0;
      padding: 16px;
      background: #fff;
      border-bottom: 1px solid #eee;
      box-shadow: 0 2px 8px rgba(0,0,0,0.05);
      z-index: 5;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }

    .pdf-download-btn {
      background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%);
      color: white;
      border: none;
      padding: 16px 32px;
      border-radius: 12px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      box-shadow: 0 4px 12px rgba(59, 130, 246, 0.3);
      min-width: 250px;
    }

    .pdf-download-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(59, 130, 246, 0.4);
    }

    .shop-btn {
      background: linear-gradient(135deg, #10b981 0%, #059669 100%);
      color: white;
      border: none;
      padding: 16px 32px;
      border-radius: 12px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.2s;
      box-shadow: 0 4px 12px rgba(16, 185, 129, 0.3);
      min-width: 200px;
    }

    .shop-btn:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(16, 185, 129, 0.4);
    }

    .success-message {
      color: #059669;
      font-weight: 600;
      font-size: 16px;
    }
    
    /* Content Container für mobile/tablet mit fester Höhe */
    .content-container {
      flex: 1;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    
    /* Mobile und Tablet Styles */
    @media (max-width: 1024px) {
      .content-container {
        height: calc(100vh - 80px - 80px - 32px); /* viewport - header - submit container - padding */
        max-height: calc(100vh - 80px - 80px - 32px);
        overflow: hidden;
        -webkit-overflow-scrolling: touch;
        -webkit-transform: translate3d(0, 0, 0);
        transform: translate3d(0, 0, 0);
      }
      
      .content {
        flex: 1;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        padding: 16px;
        margin: 0;
        max-width: none;
        -webkit-transform: translate3d(0, 0, 0);
        transform: translate3d(0, 0, 0);
      }
    }
    
    /* Kleine Mobile Geräte */
    @media (max-width: 480px) {
      .content-container {
        height: calc(100vh - 80px - 80px - 16px); /* Reduzierter Padding für kleine Bildschirme */
        max-height: calc(100vh - 80px - 80px - 16px);
      }
      
      .content {
        padding: 12px;
      }
      
      .submit-container {
        padding: 12px;
      }
      
      .submit {
        padding: 14px 24px;
        font-size: 15px;
        min-width: 180px;
      }
    }
    
    /* Desktop Styles - normale Darstellung beibehalten */
    @media (min-width: 1025px) {
      .content-container {
        overflow: visible;
        height: auto;
        max-height: none;
      }
      
      .content {
        overflow-y: auto;
        max-height: calc(100vh - 80px - 80px - 80px - 32px); /* viewport - margin-top - header - submit container - padding */
        padding-bottom: 300px;
        margin-bottom: 0;
      }
    }
    .items { 
      display: flex; 
      flex-direction: column; 
      gap: 12px; 
      margin-bottom: 24px; 
    }
    .item-card { 
      display: grid; 
      grid-template-columns: 72px 1fr auto; 
      gap: 12px; 
      align-items: center; 
      background: #fff; 
      border: 1px solid #eee; 
      border-radius: 14px; 
      padding: 10px 12px; 
      box-shadow: 0 4px 12px rgba(0,0,0,0.04); 
    }
    .media { 
      width: 72px; 
      height: 72px; 
      border-radius: 10px; 
      background: #f2f2f2; 
      display: flex; 
      align-items: center; 
      justify-content: center; 
      overflow: hidden; 
    }
    .media img { 
      width: 100%; 
      height: 100%; 
      object-fit: cover; 
    }
    .placeholder { 
      font-size: 28px; 
    }
    .info { 
      min-width: 0; 
    }
    .name { 
      font-weight: 600; 
      color: #111827; 
      word-break: break-word; 
      font-size: 14px;
      line-height: 1.3;
    }
    .meta { 
      color: #6b7280; 
      font-size: 11px; 
      margin-top: 2px; 
    }
    .price-line {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 4px;
      font-size: 12px;
      color: #4b5563;
    }
    .price-line strong {
      color: #111827;
      font-weight: 600;
    }
    .pfand-line {
      grid-column: 2 / -1;
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid #f0f1f3;
      font-size: 12px;
      color: #4b5563;
    }
    .order-summary {
      background: #fff;
      border: 1px solid #eee;
      border-radius: 14px;
      padding: 12px 14px;
      margin-bottom: 24px;
      font-size: 14px;
    }
    .sum-row {
      display: flex;
      justify-content: space-between;
      padding: 2px 0;
      color: #374151;
    }
    .sum-total {
      border-top: 1px solid #e5e7eb;
      margin-top: 6px;
      padding-top: 8px;
      font-weight: 600;
      font-size: 16px;
      color: #111827;
    }
    .price-hint {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      margin: 10px 0 0;
      font-size: 11px;
      color: #6b7280;
    }
    .price-hint svg {
      flex: none;
      margin-top: 1px;
      color: #b45309;
    }
    .actions {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .quantity-controls {
      display: flex;
      align-items: center;
      gap: 4px;
      background: #f8f9fa;
      border-radius: 8px;
      padding: 2px;
    }
    .qty-btn {
      appearance: none;
      border: none;
      background: #fff;
      width: 28px;
      height: 28px;
      border-radius: 6px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0,0,0,0.1);
      transition: all 0.2s;
    }
    .qty-btn:hover:not(:disabled) {
      background: #f3f4f6;
      transform: translateY(-1px);
    }
    .qty-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .qty-btn svg {
      width: 16px;
      height: 16px;
      stroke: #374151;
    }
    .qty-display {
      min-width: 24px;
      text-align: center;
      font-weight: 600;
      color: #111827;
      font-size: 14px;
    }
    .remove-btn {
      appearance: none;
      border: none;
      background: #fee2e2;
      width: 32px;
      height: 32px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.2s;
    }
    .remove-btn:hover {
      background: #fecaca;
      transform: translateY(-1px);
    }
    .remove-btn svg {
      width: 18px;
      height: 18px;
      stroke: #dc2626;
    }
    .empty { 
      max-width: 1000px; 
      margin: 40px auto; 
      text-align: center; 
      color: #6b7280; 
    }
    .submit-container {
      flex-shrink: 0;
      padding: 16px;
      background: #fff;
      border-bottom: 1px solid #eee;
      box-shadow: 0 2px 8px rgba(0,0,0,0.05);
      z-index: 5;
    }
    .submit { 
      width: 100%; 
      appearance: none; 
      border: none; 
      background: #ff7a00; 
      color: #fff; 
      padding: 14px 20px; 
      border-radius: 12px; 
      font-weight: 700; 
      cursor: pointer; 
      box-shadow: 0 6px 16px rgba(255,122,0,0.35); 
      font-size: 16px; 
    }
    .submit[disabled] { 
      opacity: 0.6; 
      cursor: not-allowed; 
      box-shadow: none; 
    }


    
    /* Mobile-specific improvements */
    @media (max-width: 767px) {
      .topbar {
        padding: 12px;
      }
      .content {
        padding: 12px 12px 24px 12px;
      }
      .submit-container {
        padding: 12px;
      }
      .submit {
        padding: 16px 20px;
        font-size: 16px;
      }
      
      .pdf-download-container {
        padding: 12px;
      }
      
      .pdf-download-btn {
        padding: 14px 20px;
        font-size: 15px;
        min-width: 220px;
      }
      
      .shop-btn {
        padding: 14px 20px;
        font-size: 15px;
        min-width: 180px;
      }
      .item-card {
        grid-template-columns: 64px 1fr auto;
        gap: 10px;
        padding: 8px 10px;
      }
      .media {
        width: 64px;
        height: 64px;
      }
      .name {
        font-size: 13px;
      }
      .meta {
        font-size: 10px;
      }
      .qty-btn {
        width: 26px;
        height: 26px;
      }
      .qty-btn svg {
        width: 14px;
        height: 14px;
      }
      .remove-btn {
        width: 30px;
        height: 30px;
      }
      .remove-btn svg {
        width: 16px;
        height: 16px;
      }
    }
    
    /* Tablet-specific improvements */
    @media (min-width: 768px) and (max-width: 1023px) {
      .content {
        padding: 16px 16px 40px 16px;
      }
      .submit-container {
        padding: 24px;
      }
      .submit {
        padding: 18px 24px;
        font-size: 17px;
      }
    }
    
    @media (min-width: 768px) {
      .item-card { 
        grid-template-columns: 88px 1fr auto; 
        padding: 14px 16px; 
      }
      .media { 
        width: 88px; 
        height: 88px; 
      }
      .heading h1 { 
        font-size: 22px; 
      }
      .name {
        font-size: 15px;
      }
      .meta {
        font-size: 12px;
      }
    }
  `]
})
export class PublicOrderReviewComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);
  private dialog = inject(MatDialog);


  token = '';
  items: any[] = [];
  total = 0;
  /** PFAND-Artikel aus der Produktliste (für Anzeige und Bestellung, einmal geladen) */
  pfandArticles: any[] = [];
  isSubmitting = false;
  customer: any = null;
  orderSubmitted = false;
  savedItems: any[] = []; // Lokale Kopie der Artikel für PDF-Download
  savedTotal: number = 0; // Lokale Kopie des Gesamtpreises
  savedFulfillmentType: 'delivery' | 'pickup' = 'delivery'; // Lokale Kopie für PDF
  savedDate: string = ''; // Lokale Kopie für PDF
  savedTime: string = ''; // Lokale Kopie der Uhrzeit für PDF
  
  // Neue Properties für Lieferart und Datum
  selectedFulfillmentType: 'delivery' | 'pickup' = 'delivery';
  selectedDate: string = '';
  selectedTime: string = ''; // Neue Property für Uhrzeit

  /** Stabiler Warenkorb-Key: Custom-Artikel über product_id */
  private getCartItemKey(article: any): string {
    if (!article) return '';
    const productId = article.product_id != null ? String(article.product_id) : '';
    const isCustom =
      !!article.isCustom ||
      productId.startsWith('custom_') ||
      article.article_number === 'Eigener Artikel';

    if (isCustom && productId) {
      return productId;
    }

    return String(article.product_id || article.article_number || '');
  }

  ngOnInit(): void {
    // Verhindere Body-Scroll auf Safari
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.width = '100%';
    document.body.style.height = '100%';
    
    this.route.params.subscribe(params => {
      this.token = params['token'];
    });

    // Artikel aus localStorage laden
    this.loadFromLocalStorage();



    // Automatisch nach oben scrollen, damit die Artikelliste sichtbar ist
    setTimeout(() => {
      const contentElement = document.querySelector('.content');
      if (contentElement) {
        contentElement.scrollTop = 0;
      }
    }, 100);

    // PFAND-Artikel einmal laden: daraus werden Pfand-Zeilen und Summe berechnet
    if (this.items && this.items.length > 0) {
      this.loadPfandArticles().then(pfandArticles => {
        this.pfandArticles = pfandArticles || [];
        this.updateTotal();
      });
    }
  }

  ngOnDestroy() {
    // Stelle Body-Scroll wieder her
    document.body.style.overflow = '';
    document.body.style.position = '';
    document.body.style.width = '';
    document.body.style.height = '';
  }

  private loadFromLocalStorage() {
    if (!this.token) return;
    
    try {
      // Kundennummer anhand des Tokens aus dem localStorage extrahieren
      const customerNumber = this.extractCustomerNumberFromToken();
      if (!customerNumber) {
        console.log('⚠️ Keine passende Bestellung im localStorage gefunden für diesen Token');
        this.items = [];
        return;
      }

      const storageKey = `customer_order_${customerNumber}`;
      console.log(`🔍 Lade Daten aus localStorage Key: ${storageKey}`);
      
      const storedData = localStorage.getItem(storageKey);
      if (!storedData) {
        console.log(`⚠️ Keine Bestellung im localStorage gefunden für Key: ${storageKey}`);
        this.items = [];
        return;
      }

      const orderData = JSON.parse(storedData);
      console.log(`📦 Bestelldaten gefunden für Key: ${storageKey}`);

      // Setze Customer-Informationen
      if (orderData.customerNumber && !this.customer) {
        this.customer = { customer_number: orderData.customerNumber };
        console.log(`👤 Customer gesetzt: ${orderData.customerNumber}`);
      }

      let entries: any[] = [];
      if (Array.isArray(orderData.articles)) {
        entries = orderData.articles;
      } else if (orderData.items && typeof orderData.items === 'object') {
        entries = Object.values(orderData.items);
      }

      console.log(`📦 Rohe Einträge gefunden: ${entries.length}`);

      // WICHTIG: Nur Artikel mit Menge > 0 laden (nur die tatsächlich hinzugefügten)
      const validEntries = entries.filter((article: any) => {
        const quantity = article.tempQuantity || article.quantity || 0;
        const isValid = quantity > 0;
        if (!isValid) {
          console.log(`❌ Artikel ${article.article_text} hat Menge 0 - wird gefiltert`);
        }
        return isValid;
      });

      console.log(`✅ Gültige Einträge nach Filterung: ${validEntries.length}`);

      // Konvertiere tempQuantity -> quantity und stelle unit_price für Total sicher
      // WICHTIG: Alle Artikel müssen das gleiche Schema haben
      this.items = validEntries.map((article: any) => {
        // WICHTIG: tempQuantity hat Vorrang vor quantity
        const finalQuantity = article.tempQuantity !== undefined ? article.tempQuantity : (article.quantity || 0);
        
        console.log(`🔍 Artikel ${article.article_text}: tempQuantity=${article.tempQuantity}, quantity=${article.quantity}, finalQuantity=${finalQuantity}`);
        console.log(`🔍 Artikel ${article.article_text}: product_database_id=${article.product_database_id}, id=${article.id}`);
        console.log(`🔍 Artikel ${article.article_text}: Vollständiger Artikel:`, article);
        
        // Einheitliches Schema für alle Artikel
        return {
          // Basis-Identifikation (immer vorhanden)
          product_id: article.product_id || article.article_number || article.id,
          article_number: article.article_number || article.product_id || article.id,
          
          // Anzeige-Informationen
          article_text: article.article_text,
          main_image_url: article.main_image_url,
          
          // Preise (unit_price_net und sale_price)
          unit_price_net: article.unit_price_net || 0,
          sale_price: article.sale_price, // WICHTIG: sale_price wiederherstellen
          
          // Mengen (einheitlich)
          quantity: finalQuantity,
          tempQuantity: finalQuantity,
          
          // Zusätzliche Felder
          product_custom_field_1: article.product_custom_field_1,
          isCustom: article.isCustom || false,
          is_pfand: article.is_pfand || false,
          
          // WICHTIG: product_database_id für den id Key im Payload
          product_database_id: article.product_database_id,
          
          // WICHTIG: different_price auf unit_price_net setzen (wie in customer-orders)
          different_price: article.unit_price_net || 0
        };
      });
      
      this.total = this.calculateTotal();
      console.log(`📱 Artikel erfolgreich geladen: ${this.items.length} Artikel`);
      
    } catch (error) {
      console.error('❌ Fehler beim Laden aus localStorage:', error);
      this.items = []; // Bei Fehler auch leeres Array setzen
    }
  }

  // Kundennummer anhand des im localStorage gespeicherten Tokens ermitteln
  private extractCustomerNumberFromToken(): string | null {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('customer_order_')) {
          try {
            const val = localStorage.getItem(key);
            if (val) {
              const parsed = JSON.parse(val);
              if (parsed && parsed.token === this.token) {
                return parsed.customerNumber;
              }
            }
          } catch {}
        }
      }
    } catch (error) {
      console.error('❌ Fehler beim Extrahieren der Kundennummer aus Token:', error);
    }
    return null;
  }

  private saveToLocalStorage() {
    if (!this.token) return;
    
    try {
      const customerNumber = this.customer?.customer_number || this.customer?.customer_id;
      if (!customerNumber) return;
      
      const storageKey = `customer_order_${customerNumber}`;
      const storedRaw = localStorage.getItem(storageKey);
      let stored: any = storedRaw ? JSON.parse(storedRaw) : {};
      if (!stored || typeof stored !== 'object') stored = {};
      if (!stored.items || typeof stored.items !== 'object') stored.items = {};

      // Metadaten updaten
      stored.customerNumber = String(customerNumber);
      stored.token = this.token;

      // Nur Artikel mit Menge > 0 speichern
      const presentKeys = new Set<string>();
      for (const item of this.items) {
        const quantity = Number(item.quantity);
        const key = this.getCartItemKey(item);
        if (!key) continue;

        // Nur Artikel mit Menge > 0 speichern
        if (!quantity || quantity <= 0 || isNaN(quantity)) {
          continue;
        }

        presentKeys.add(key);
        console.log(`💾 [LOCALSTORAGE] Speichere Artikel ${key}:`, {
          product_id: item.product_id,
          article_number: item.article_number,
          article_text: item.article_text,
          unit_price_net: Number(item.unit_price_net || 0) || 0,
          main_image_url: item.main_image_url,
          product_custom_field_1: item.product_custom_field_1,
          product_database_id: item.product_database_id,
          isCustom: !!item.isCustom,
          tempQuantity: quantity
        });
        stored.items[key] = {
          product_id: item.product_id,
          article_number: item.article_number,
          article_text: item.article_text,
          unit_price_net: Number(item.unit_price_net || 0) || 0,
          sale_price: item.sale_price, // WICHTIG: sale_price auch speichern
          main_image_url: item.main_image_url,
          product_custom_field_1: item.product_custom_field_1,
          product_database_id: item.product_database_id,
          isCustom: !!item.isCustom,
          is_pfand: !!item.is_pfand, // WICHTIG: is_pfand Flag auch speichern
          tempQuantity: quantity,
          // WICHTIG: different_price auf unit_price_net setzen (wie in customer-orders)
          different_price: Number(item.unit_price_net || 0) || 0
        };
      }

      // Entferne veralteten Kollisions-Key für Custom-Artikel
      if (stored.items['Eigener Artikel']) {
        delete stored.items['Eigener Artikel'];
      }

      // Entferne alle Einträge, die nicht mehr vorhanden sind
      const keys = Object.keys(stored.items);
      for (const k of keys) {
        if (!presentKeys.has(k)) {
          delete stored.items[k];
        }
      }

      stored.timestamp = new Date().toISOString();

      localStorage.setItem(storageKey, JSON.stringify(stored));
      console.log('💾 Kompakte Bestellung gespeichert (Review)');
    } catch (error) {
      console.error('❌ Fehler beim Speichern in localStorage:', error);
    }
  }

  /** Netto-Einzelpreis wie in der Bestellung: different_price (Kundenpreis), sonst sale_price */
  unitPrice(item: any): number {
    if (!item) return 0;
    if (item.different_price !== undefined && item.different_price !== null && item.different_price !== '') {
      const parsedDifferentPrice = parseFloat(item.different_price);
      if (!isNaN(parsedDifferentPrice) && parsedDifferentPrice >= 0) {
        return parsedDifferentPrice;
      }
    }
    return parseFloat(item.sale_price) || 0;
  }

  /** Zugehöriger PFAND-Artikel (Verweis über product_custom_field_1) */
  private findPfandArticle(item: any, pfandArticles: any[] = this.pfandArticles): any | null {
    if (!item?.product_custom_field_1 || item.is_pfand) return null;
    return pfandArticles.find(pfand =>
      pfand.article_number === item.product_custom_field_1 ||
      pfand.product_id === item.product_custom_field_1
    ) || null;
  }

  /** Pfand zu einem Artikel – immer aus der aktuellen Menge berechnet, nie gespeichert */
  pfandFor(item: any): { article: any; quantity: number; unitPrice: number; total: number } | null {
    const pfandArticle = this.findPfandArticle(item);
    if (!pfandArticle) return null;
    const quantity = Number(item.quantity) || 0;
    const unitPrice = this.unitPrice(pfandArticle);
    return { article: pfandArticle, quantity, unitPrice, total: this.round2(quantity * unitPrice) };
  }

  get wareTotal(): number {
    return this.round2(this.items.reduce((sum, item) => sum + this.unitPrice(item) * (Number(item.quantity) || 0), 0));
  }

  get pfandTotal(): number {
    return this.round2(this.items.reduce((sum, item) => sum + (this.pfandFor(item)?.total || 0), 0));
  }

  private round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  /** Gesamtsumme netto inkl. Pfand (wird auch als total_price an das Backend geschickt) */
  private calculateTotal(): number {
    if (this.items.length === 0) return 0;
    return this.round2(this.wareTotal + this.pfandTotal);
  }

  // Neue Methode: Lösche alle localStorage-Einträge für diesen Kunden
  private clearAllLocalStorage() {
    try {
      const customerNumber = this.customer?.customer_number || this.customer?.customer_id;
      if (!customerNumber) return;
      
      // Lösche den Key: customer_order_<customer_number>
      const storageKey = `customer_order_${customerNumber}`;
      localStorage.removeItem(storageKey);
      
      // Zusätzlich: Lösche auch alle anderen Keys, die mit diesem Token verknüpft sind
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('customer_order_')) {
          try {
            const val = localStorage.getItem(key);
            if (val) {
              const parsed = JSON.parse(val);
              if (parsed && parsed.token === this.token) {
                localStorage.removeItem(key);
                console.log('🗑️ Zusätzlicher localStorage-Key gelöscht:', key);
              }
            }
          } catch {}
        }
      }
      
      console.log('🗑️ localStorage komplett geleert für Kunde:', customerNumber);
    } catch (error) {
      console.error('❌ Fehler beim Löschen der localStorage-Einträge:', error);
    }
  }

  // Synchronisiere Änderungen zurück in den Haupt-Warenkorb-Speicher der Public-Order-Seite
  private syncToMainLocalStorage(): void {
    // Nicht mehr nötig, da wir jetzt den gleichen Key verwenden
    // Die saveToLocalStorage() Methode speichert bereits in den richtigen Key
    console.log('🔄 Synchronisation nicht mehr nötig - verwende bereits den gleichen Key');
  }




  trackByItem = (index: number, item: any): string => {
    return this.getCartItemKey(item) || index.toString();
  };

  reduceQuantity(item: any) {
    if (item.quantity > 1) {
      item.quantity--;
      this.updateTotal(); // Nur den Total aktualisieren, nicht das komplette Array
      this.updateItemInLocalStorage(item); // Änderungen sofort in localStorage speichern
      this.cdr.detectChanges(); // Change Detection triggern
    }
  }

  increaseQuantity(item: any) {
    item.quantity++;
    this.updateTotal(); // Nur den Total aktualisieren, nicht das komplette Array
    this.updateItemInLocalStorage(item); // Änderungen sofort in localStorage speichern
    this.cdr.detectChanges(); // Change Detection triggern
  }

  removeItem(item: any) {
    // Bestätigungsabfrage vor dem Entfernen
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Artikel entfernen',
        message: `Möchten Sie "${item.article_text}" wirklich aus der Bestellung entfernen?`,
        isConfirmation: true,
        confirmLabel: 'Entfernen',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        const itemKey = this.getCartItemKey(item);
        // Artikel aus dem Array entfernen (über stabilen Key, auch bei mehreren Eigenen Artikeln)
        this.items = this.items.filter(i => this.getCartItemKey(i) !== itemKey);
        
        // Total nach dem Entfernen aktualisieren
        this.updateTotal();
        
        // WICHTIG: localStorage sofort bereinigen - entferne den gelöschten Artikel
        this.removeItemFromLocalStorage(item);
        
        // Change Detection triggern
        this.cdr.detectChanges();
      }
    });
  }

  private updateTotal() {
    // Gesamtpreis inkl. Pfand neu berechnen (dieselbe Rechnung wie Anzeige und Bestellung)
    this.total = this.calculateTotal();
    
    // Manuell Change Detection triggern für bessere Performance
    this.cdr.detectChanges();
  }

  goBack() {
    // Vor dem Zurück-Navigieren synchronisieren
    this.syncToMainLocalStorage();
    this.router.navigate([`/customer-order/${this.token}`]);
  }

  goToOnlineShop() {
    // Zurück zum Online-Shop (customer-order Seite)
    this.router.navigate([`/customer-order/${this.token}`]);
  }

    clearCart() {
    // Bestätigungsabfrage
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Warenkorb leeren',
        message: 'Sind Sie sicher, dass Sie den gesamten Warenkorb leeren möchten? Alle ausgewählten Artikel werden entfernt.',
        isConfirmation: true,
        confirmLabel: 'Leeren',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        // Alle Artikel entfernen
        this.items = [];
        this.total = 0;
        
        // Alle localStorage-Einträge für diesen Kunden löschen
        this.clearAllLocalStorage();
        
        // Haupt-Warenkorb auch leeren (Synchronisation)
        this.syncToMainLocalStorage();
        
        // Change Detection triggern
        this.cdr.detectChanges();
      }
    });
  }

  async submitOrder() {
    console.log('🚀 [PUBLIC-REVIEW] Bestellung wird abgesendet...');
    console.log('📋 [PUBLIC-REVIEW] Artikel vor PFAND-Logik:', this.items);
    
    // PFAND-Artikel laden – dieselben Daten wie für die Anzeige
    const pfandArticles = await this.loadPfandArticles();
    this.pfandArticles = pfandArticles || [];
    this.total = this.calculateTotal();
    
    console.log('📋 [PUBLIC-REVIEW] Artikel bleiben unverändert (keine visuelle PFAND-Anzeige)');
    console.log('💰 [PUBLIC-REVIEW] Gesamtpreis bleibt unverändert');
    
    // PFAND-Artikel für den Payload vorbereiten - als Map mit Referenz zum Hauptartikel
    const pfandItemsMap = new Map<string, any>();
    this.items.forEach((artikel) => {
      if (artikel.product_custom_field_1) {
        const realPfandArticle = this.findPfandArticle(artikel, pfandArticles);
        
        if (realPfandArticle) {
          // Pfandpreis wie in der Anzeige (different_price, sonst sale_price)
          const pfandFinalPrice = this.unitPrice(realPfandArticle);
          
          // Speichere PFAND mit Referenz zum Hauptartikel (article_number oder product_id)
          const parentKey = artikel.article_number || artikel.product_id;
          pfandItemsMap.set(parentKey, {
            article_number: realPfandArticle.article_number || realPfandArticle.product_id,
            quantity: artikel.quantity,
            sale_price: pfandFinalPrice,
            description: realPfandArticle.article_text, // ✅ PFAND: description Feld hinzugefügt
            article_text: realPfandArticle.article_text,
            unit_price_net: realPfandArticle.unit_price_net || 0,
            different_price: realPfandArticle.different_price || 0,
            id: realPfandArticle.id || realPfandArticle.product_id,
            total_price: (artikel.quantity * pfandFinalPrice),
            product_custom_field_1: realPfandArticle.product_custom_field_1,
            parent_article_number: parentKey // Referenz zum Hauptartikel
          });
        }
      }
    });
    
    console.log(`🔍 [REVIEW] PFAND-Artikel für Payload vorbereitet: ${pfandItemsMap.size}`);
    console.log(`🔍 [REVIEW] Normale Artikel: ${this.items.length}`);
    console.log(`🔍 [REVIEW] Gesamtartikel im Payload: ${this.items.length + pfandItemsMap.size}`);
    
    // Bestellung direkt von der Review-Seite abschicken
    this.isSubmitting = true;
    
    // Kombiniere Datum und Uhrzeit (nur bei Abholung)
    let finalDeliveryDate = this.selectedDate;
    if (this.selectedFulfillmentType === 'pickup' && this.selectedTime) {
      finalDeliveryDate = `${this.selectedDate}T${this.selectedTime}:00`;
      console.log('📅 [REVIEW] Datum mit Uhrzeit kombiniert:', finalDeliveryDate);
    }
    
    // Bestellung an den API-Endpoint senden - nur customer_number verfügbar
    const orderData = {
      // Nur die verfügbare customer_number senden
      customer_number: this.customer?.customer_number || this.customer?.customer_id,
      
      // Bestellungsdaten
      status: 'open',
      customer_notes: '',
      shipping_address: '',
      fulfillment_type: this.selectedFulfillmentType, // Verwende die ausgewählte Lieferart
      total_price: this.total,
      delivery_date: finalDeliveryDate // Verwende das ausgewählte Datum (mit Uhrzeit bei Abholung)
    };

    // Baue orderItems mit korrekter PFAND-Positionierung: PFAND direkt nach Hauptartikel
    const orderItemsWithCorrectPfandPositioning: any[] = [];
    
    this.items.forEach(item => {
      console.log(`🔍 [PAYLOAD] Normaler Artikel ${item.article_text}: product_database_id=${item.product_database_id}`);
      
      // Artikelpreis wie in der Anzeige (different_price, sonst sale_price)
      const finalPrice = this.unitPrice(item);
      
      console.log(`💰 [PAYLOAD] Normaler Artikel ${item.article_text}: different_price=${item.different_price}€, sale_price=${item.sale_price}€, final=${finalPrice}€`);
      
      // 1. Füge den Hauptartikel hinzu
      const mainArticle = {
        article_number: item.article_number || item.product_id,
        quantity: item.quantity,
        description: item.article_text,
        sale_price: finalPrice,
        article_text: item.article_text,
        unit_price_net: item.unit_price_net || 0,
        different_price: item.different_price || 0,
        id: item.product_database_id,
        total_price: (item.quantity * finalPrice),
        product_custom_field_1: item.product_custom_field_1
      };
      orderItemsWithCorrectPfandPositioning.push(mainArticle);
      
      // 2. Füge PFAND-Artikel direkt NACH dem Hauptartikel hinzu (falls vorhanden)
      const parentKey = item.article_number || item.product_id;
      const pfandForThisItem = pfandItemsMap.get(parentKey);
      
      if (pfandForThisItem) {
        console.log(`➕ [PAYLOAD] PFAND direkt nach ${item.article_text} hinzugefügt: ${pfandForThisItem.article_text}`);
        orderItemsWithCorrectPfandPositioning.push(pfandForThisItem);
      }
    });
    
    console.log(`📋 [PAYLOAD] Finale orderItems mit korrekter Positionierung: ${orderItemsWithCorrectPfandPositioning.length} Artikel`);

    const completeOrder = {
      token: this.token, // QR-Token: Backend leitet die Kundennummer daraus ab
      orderData: orderData,
      orderItems: orderItemsWithCorrectPfandPositioning
    };

    // 🔍 PAYLOAD LOGGING - Bestellung wird abgesendet
    console.log('🚀 [REVIEW] Bestellung wird abgesendet:');
    console.log('📋 [REVIEW] Order-Payload:', JSON.stringify({ orderData: completeOrder.orderData, orderItems: completeOrder.orderItems }, null, 2));
    console.log('💰 [REVIEW] Gesamtpreis:', this.total);
    console.log('📦 [REVIEW] Anzahl Artikel:', this.items.length);
    console.log('👤 [REVIEW] Kunde:', completeOrder.orderData.customer_number);
    console.log('📅 [REVIEW] Lieferdatum:', completeOrder.orderData.delivery_date, '(vom Benutzer gewählt)');
    console.log('📍 [REVIEW] Lieferart:', completeOrder.orderData.fulfillment_type === 'delivery' ? '🚚 Lieferung' : '🏪 Abholung', '(vom Benutzer gewählt)');
    console.log('🏠 [REVIEW] Lieferadresse:', orderData.shipping_address);
    console.log('📝 [REVIEW] Anmerkungen:', orderData.customer_notes);
    console.log('🌐 [REVIEW] Endpoint:', '${environment.apiUrl}/api/orders/without-auth');
    
    // Zusätzliches Logging für PFAND-Artikel
    const pfandItemsInPayload = orderItemsWithCorrectPfandPositioning.filter((item: any) => item.parent_article_number);
    console.log('🔍 [REVIEW] PFAND-Artikel im Payload:', pfandItemsInPayload.map((item: any) => ({
      name: item.article_text,
      quantity: item.quantity,
      unit_price_net: item.unit_price_net || 0,
      sale_price: item.sale_price || 'Nicht gesetzt',
      total_price: (item.quantity * (item.sale_price || item.unit_price_net || 0)),
      parent_article: item.parent_article_number
    })));
    
    // Logging für die korrekte Positionierung
    console.log('📋 [REVIEW] Artikel-Reihenfolge im Payload:');
    orderItemsWithCorrectPfandPositioning.forEach((item: any, index: number) => {
      const isPfand = !!item.parent_article_number;
      console.log(`  ${index + 1}. ${isPfand ? '→ PFAND: ' : ''}${item.article_text} (Menge: ${item.quantity})`);
    });
    
    fetch(`${environment.apiUrl}/api/orders/without-auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(completeOrder)
    })
    .then(async response => {
      let data: any = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      if (!response.ok) {
        const message =
          data?.message ||
          data?.error ||
          `Bestellung fehlgeschlagen (HTTP ${response.status})`;
        throw new Error(message);
      }

      return data;
    })
    .then(data => {
      console.log('✅ Bestellung erfolgreich abgesendet:', data);
      this.isSubmitting = false;
      
      // Artikel, Total und Lieferdetails vor dem Löschen des localStorage speichern
      this.savedItems = [...this.items];
      this.savedTotal = this.total;
      this.savedFulfillmentType = this.selectedFulfillmentType;
      this.savedDate = this.selectedDate;
      this.savedTime = this.selectedTime;
      console.log('💾 Artikel für PDF-Download gespeichert:', this.savedItems.length, 'Artikel');
      console.log('💾 Lieferdetails für PDF gespeichert:', this.savedFulfillmentType, this.savedDate, this.savedTime);
      
      // Bestellung als erfolgreich markieren
      this.orderSubmitted = true;
      
      // Alle localStorage-Einträge für diesen Kunden löschen
      this.clearAllLocalStorage();
      
      // Change Detection triggern
      this.cdr.detectChanges();
      
      // Keine automatische Weiterleitung mehr - Benutzer entscheidet selbst
    })
    .catch(error => {
      console.error('❌ Fehler beim Absenden der Bestellung:', error);
      this.isSubmitting = false;
      alert(error?.message
        ? `Fehler beim Absenden der Bestellung: ${error.message}`
        : 'Fehler beim Absenden der Bestellung. Bitte versuchen Sie es erneut.');
      this.cdr.detectChanges();
    });
  }

  confirmAndSubmitOrder() {
    // Validierung vor dem Bestätigen
    if (!this.isFormValid()) {
      const errorMessage = this.selectedFulfillmentType === 'pickup' 
        ? 'Bitte wählen Sie eine Lieferart, ein Datum und eine Uhrzeit aus.'
        : 'Bitte wählen Sie eine Lieferart und ein Datum aus.';
      alert(errorMessage);
      return;
    }
    
    const deliveryTypeText = this.selectedFulfillmentType === 'delivery' ? 'Lieferung' : 'Abholung';
    const selectedDateFormatted = new Date(this.selectedDate).toLocaleDateString('de-DE');
    
    // Message mit oder ohne Uhrzeit
    let message = `Sind Sie sicher, dass Sie die Bestellung absenden möchten?\n\n${deliveryTypeText} am ${selectedDateFormatted}`;
    if (this.selectedFulfillmentType === 'pickup' && this.selectedTime) {
      message += ` um ${this.selectedTime} Uhr`;
    }
    message += '\n\nAlle ausgewählten Artikel werden in Ihre Bestellung aufgenommen.';
    
    this.dialog.open(MyDialogComponent, {
      data: {
        title: 'Bestellung bestätigen',
        message: message,
        isConfirmation: true,
        confirmLabel: 'Bestellen',
        cancelLabel: 'Abbrechen'
      },
      maxWidth: '400px',
      minWidth: '300px',
    }).afterClosed().subscribe(result => {
      if (result) {
        this.submitOrder();
      }
    });
  }
  
  // Validierung: Lieferart und Datum müssen ausgefüllt sein, bei Abholung auch Uhrzeit
  isFormValid(): boolean {
    if (!this.selectedFulfillmentType || !this.selectedDate) {
      return false;
    }
    // Bei Abholung ist auch die Uhrzeit Pflicht
    if (this.selectedFulfillmentType === 'pickup' && !this.selectedTime) {
      return false;
    }
    return true;
  }
  
  // Mindestdatum: Heute
  getMinDate(): string {
    const today = new Date();
    return today.toISOString().split('T')[0];
  }
  
  // Event Handler für Lieferart-Änderung
  onFulfillmentTypeChange() {
    console.log('Lieferart geändert:', this.selectedFulfillmentType);
    // Uhrzeit zurücksetzen, wenn von Abholung zu Lieferung gewechselt wird
    if (this.selectedFulfillmentType === 'delivery') {
      this.selectedTime = '';
    }
    this.cdr.detectChanges();
  }
  
  // Event Handler für Datum-Änderung
  onDateChange() {
    console.log('Datum geändert:', this.selectedDate);
    this.cdr.detectChanges();
  }
  
  // Event Handler für Uhrzeit-Änderung
  onTimeChange() {
    console.log('Uhrzeit geändert:', this.selectedTime);
    this.cdr.detectChanges();
  }

  // Neue Methode: PFAND-Artikel automatisch zur Bestellung hinzufügen
  addPfandArticlesToOrder() {
    console.log('🔄 [REVIEW] Starte PFAND-Artikel Logik...');
    console.log('📋 [REVIEW] Aktuelle Artikel vor PFAND-Logik:', this.items);
    
    // Lade alle verfügbaren PFAND-Artikel vom api/products Endpoint
    this.loadPfandArticles().then(pfandArticles => {
      console.log('📦 [REVIEW] Verfügbare PFAND-Artikel geladen:', pfandArticles);
      
      // Entferne vorhandene PFAND-Artikel, um Duplikate zu vermeiden
      const baseItems = this.items.filter(i => !i.is_pfand);
      
      // Erstelle eine neue Liste für die finale Bestellung
      const finalItems: any[] = [];
      
      // Durchlaufe alle Basisartikel
      baseItems.forEach((artikel) => {
        // Füge den Hauptartikel hinzu
        finalItems.push(artikel);
        
        // Prüfe, ob der Artikel ein product_custom_field_1 hat (PFAND-Referenz)
        if (artikel.product_custom_field_1) {
          console.log(`🔍 [REVIEW] Artikel ${artikel.article_text} hat PFAND-Referenz: ${artikel.product_custom_field_1}`);
          
          // Suche nach dem echten PFAND-Artikel in den geladenen PFAND-Artikeln
          const realPfandArticle = pfandArticles.find(pfand => 
            pfand.article_number === artikel.product_custom_field_1 || 
            pfand.product_id === artikel.product_custom_field_1
          );
          
          if (realPfandArticle) {
            console.log(`✅ [REVIEW] PFAND-Artikel gefunden: ${realPfandArticle.article_text}`);
            
            // Erstelle einen PFAND-Artikel mit dem gleichen Schema wie in orderItems
            const pfandItem = {
              // Basis-Felder (wie im localStorage)
              product_id: realPfandArticle.article_number || realPfandArticle.product_id,
              article_number: realPfandArticle.article_number || realPfandArticle.product_id,
              article_text: realPfandArticle.article_text,
              unit_price_net: realPfandArticle.unit_price_net || 0,
              main_image_url: realPfandArticle.main_image_url,
              product_custom_field_1: realPfandArticle.product_custom_field_1,
              isCustom: false,
              is_pfand: true,
              
              // Menge und Referenz - WICHTIG: Gleiche Menge wie der Hauptartikel
              quantity: artikel.quantity,
              tempQuantity: artikel.quantity,
              parent_article_number: artikel.article_number || artikel.product_id,
              
              // Zusätzliche Felder für Kompatibilität
              sale_price: realPfandArticle.sale_price,
              
              // Alle Felder die in orderItems benötigt werden
              category: realPfandArticle.category,
              created_at: realPfandArticle.created_at,
              customer_id: artikel.customer_id,
              id: realPfandArticle.id || realPfandArticle.product_id,
              invoice_date: realPfandArticle.invoice_date,
              invoice_id: realPfandArticle.invoice_id,
              product_category: realPfandArticle.product_category,
              product_database_id: realPfandArticle.id || realPfandArticle.product_id,
              product_name: realPfandArticle.article_text,
              unit_price_gross: realPfandArticle.unit_price_gross || realPfandArticle.unit_price_net || 0,
              vat_percentage: realPfandArticle.vat_percentage,
              updated_at: realPfandArticle.updated_at
            };
            
            // Füge den PFAND-Artikel direkt nach dem Hauptartikel hinzu
            finalItems.push(pfandItem);
            console.log(`➕ [REVIEW] PFAND-Artikel hinzugefügt: ${pfandItem.article_text}, Menge: ${pfandItem.quantity}, Preis: ${pfandItem.unit_price_net}€`);
            console.log(`💰 [REVIEW] PFAND-Artikel sale_price: ${pfandItem.sale_price}€ (von API: ${realPfandArticle.sale_price}€)`);
          } else {
            console.log(`❌ [REVIEW] Kein PFAND-Artikel gefunden für Referenz: ${artikel.product_custom_field_1}`);
          }
        } else {
          console.log(`ℹ️ [REVIEW] Artikel ${artikel.article_text} hat keine PFAND-Referenz`);
        }
      });
      
      // Setze die finale Liste
      this.items = finalItems;
      
      console.log(`🎯 [REVIEW] PFAND-Logik abgeschlossen. ${finalItems.length - baseItems.length} PFAND-Artikel hinzugefügt.`);
      console.log(`📋 [REVIEW] Finale Artikel-Liste:`, this.items);
      
      // Aktualisiere den Gesamtpreis
      this.updateTotal();
      
      // Manuell Change Detection triggern
      this.cdr.detectChanges();
    });
  }

  // Neue Methode: PFAND-Artikel synchron hinzufügen
  async addPfandArticlesToOrderSync() {
    console.log('🔄 [REVIEW] Starte PFAND-Artikel Logik (Sync)...');
    console.log('📋 [REVIEW] Aktuelle Artikel vor PFAND-Logik:', this.items);
    
    try {
      // Lade alle verfügbaren PFAND-Artikel vom api/products Endpoint
      const pfandArticles = await this.loadPfandArticles();
      console.log('📦 [REVIEW] Verfügbare PFAND-Artikel geladen:', pfandArticles);
      
      // Entferne vorhandene PFAND-Artikel, um Duplikate zu vermeiden
      const baseItems = this.items.filter(i => !i.is_pfand);
      
      // Erstelle eine neue Liste für die finale Bestellung
      const finalItems: any[] = [];
      
      // Durchlaufe alle Basisartikel
      baseItems.forEach((artikel) => {
        // Füge den Hauptartikel hinzu
        finalItems.push(artikel);
        
        // Prüfe, ob der Artikel ein product_custom_field_1 hat (PFAND-Referenz)
        if (artikel.product_custom_field_1) {
          console.log(`🔍 [REVIEW] Artikel ${artikel.article_text} hat PFAND-Referenz: ${artikel.product_custom_field_1}`);
          
          // Suche nach dem echten PFAND-Artikel in den geladenen PFAND-Artikeln
          const realPfandArticle = pfandArticles.find(pfand => 
            pfand.article_number === artikel.product_custom_field_1 || 
            pfand.product_id === artikel.product_custom_field_1
          );
          
          if (realPfandArticle) {
            console.log(`✅ [REVIEW] PFAND-Artikel gefunden: ${realPfandArticle.article_text}`);
            
            // Erstelle einen PFAND-Artikel mit dem gleichen Schema wie in orderItems
            const pfandItem = {
              // Basis-Felder (wie im localStorage)
              product_id: realPfandArticle.article_number || realPfandArticle.product_id,
              article_number: realPfandArticle.article_number || realPfandArticle.product_id,
              article_text: realPfandArticle.article_text,
              unit_price_net: realPfandArticle.unit_price_net || 0,
              main_image_url: realPfandArticle.main_image_url,
              product_custom_field_1: realPfandArticle.product_custom_field_1,
              isCustom: false,
              is_pfand: true,
              
              // Menge und Referenz - WICHTIG: Gleiche Menge wie der Hauptartikel
              quantity: artikel.quantity,
              tempQuantity: artikel.quantity,
              parent_article_number: artikel.article_number || artikel.product_id,
              
              // Zusätzliche Felder für Kompatibilität
              sale_price: realPfandArticle.sale_price,
              
              // Alle Felder die in orderItems benötigt werden
              category: realPfandArticle.category,
              created_at: realPfandArticle.created_at,
              customer_id: artikel.customer_id,
              id: realPfandArticle.id || realPfandArticle.product_id,
              invoice_date: realPfandArticle.invoice_date,
              invoice_id: realPfandArticle.invoice_id,
              product_category: realPfandArticle.product_category,
              product_database_id: realPfandArticle.id || realPfandArticle.product_id,
              product_name: realPfandArticle.article_text,
              unit_price_gross: realPfandArticle.unit_price_gross || realPfandArticle.unit_price_net || 0,
              vat_percentage: realPfandArticle.vat_percentage,
              updated_at: realPfandArticle.updated_at
            };
            
            // Füge den PFAND-Artikel direkt nach dem Hauptartikel hinzu
            finalItems.push(pfandItem);
            console.log(`➕ [REVIEW] PFAND-Artikel hinzugefügt: ${pfandItem.article_text}, Menge: ${pfandItem.quantity}, Preis: ${pfandItem.unit_price_net}€`);
            console.log(`💰 [REVIEW] PFAND-Artikel sale_price: ${pfandItem.sale_price}€ (von API: ${realPfandArticle.sale_price}€)`);
          } else {
            console.log(`❌ [REVIEW] Kein PFAND-Artikel gefunden für Referenz: ${artikel.product_custom_field_1}`);
          }
        } else {
          console.log(`ℹ️ [REVIEW] Artikel ${artikel.article_text} hat keine PFAND-Referenz`);
        }
      });
      
      // Setze die finale Liste
      this.items = finalItems;
      
      console.log(`🎯 [REVIEW] PFAND-Logik abgeschlossen. ${finalItems.length - baseItems.length} PFAND-Artikel hinzugefügt.`);
      console.log(`📋 [REVIEW] Finale Artikel-Liste:`, this.items);
      
      // Aktualisiere den Gesamtpreis
      this.updateTotal();
      
      // Manuell Change Detection triggern
      this.cdr.detectChanges();
      
    } catch (error) {
      console.error('❌ [REVIEW] Fehler in der PFAND-Logik:', error);
      // Bei Fehler trotzdem fortfahren mit den ursprünglichen Artikeln
    }
  }

  // Neue Methode: Aktualisiere einen Artikel direkt im localStorage
  private updateItemInLocalStorage(item: any): void {
    try {
      const customerNumber = this.customer?.customer_number || this.customer?.customer_id;
      if (!customerNumber) return;
      
      const storageKey = `customer_order_${customerNumber}`;
      const storedRaw = localStorage.getItem(storageKey);
      if (!storedRaw) return;
      
      let stored = JSON.parse(storedRaw);
      if (!stored || !stored.items) return;
      
      // Aktualisiere den Artikel im localStorage
      const itemKey = this.getCartItemKey(item);
      if (stored.items[itemKey]) {
        stored.items[itemKey].tempQuantity = item.quantity;
        console.log(`🔄 Artikel ${itemKey} im localStorage aktualisiert - neue Menge: ${item.quantity}`);
        
        // Aktualisiere den localStorage
        localStorage.setItem(storageKey, JSON.stringify(stored));
      }
    } catch (error) {
      console.error('❌ Fehler beim Aktualisieren des Artikels im localStorage:', error);
    }
  }

  // Neue Methode: Entferne einen Artikel direkt aus dem localStorage
  private removeItemFromLocalStorage(item: any): void {
    try {
      const customerNumber = this.customer?.customer_number || this.customer?.customer_id;
      if (!customerNumber) return;
      
      const storageKey = `customer_order_${customerNumber}`;
      const storedRaw = localStorage.getItem(storageKey);
      if (!storedRaw) return;
      
      let stored = JSON.parse(storedRaw);
      if (!stored || !stored.items) return;
      
      // Entferne den Artikel aus dem localStorage
      const itemKey = this.getCartItemKey(item);
      if (stored.items[itemKey]) {
        delete stored.items[itemKey];
        console.log(`🗑️ Artikel ${itemKey} aus localStorage entfernt`);
        
        // Aktualisiere den localStorage
        localStorage.setItem(storageKey, JSON.stringify(stored));
      }
    } catch (error) {
      console.error('❌ Fehler beim Entfernen des Artikels aus localStorage:', error);
    }
  }

  // Neue Methode: Lade alle PFAND-Artikel vom api/products Endpoint
  private async loadPfandArticles(): Promise<any[]> {
    try {
      console.log('📡 [PUBLIC-PFAND-LOGIC] Lade PFAND-Artikel von api/products...');
      
      // Lade alle Produkte und filtere nach PFAND-Kategorie
      const response = await fetch(`${environment.apiUrl}/api/products`);
      const allProducts = await response.json();
      
      // Filtere nur PFAND-Artikel
      const pfandArticles = allProducts.filter((product: any) => product.category === 'PFAND');
      
      // Stelle sicher, dass sale_price für alle PFAND-Artikel verfügbar ist
      const pfandArticlesWithSalePrice = pfandArticles.map((pfand: any) => ({
        ...pfand,
        sale_price: pfand.sale_price
      }));
      
      console.log(`📦 [PUBLIC-PFAND-LOGIC] ${pfandArticlesWithSalePrice.length} PFAND-Artikel gefunden:`, pfandArticlesWithSalePrice);
      console.log(`💰 [PUBLIC-PFAND-LOGIC] PFAND-Artikel mit sale_price:`, pfandArticlesWithSalePrice.map((p: any) => ({
        article_text: p.article_text,
        sale_price: p.sale_price,
        unit_price_net: p.unit_price_net,
        raw_data: p
      })));
      
      return pfandArticlesWithSalePrice;
    } catch (error) {
      console.error('❌ [PUBLIC-PFAND-LOGIC] Fehler beim Laden der PFAND-Artikel:', error);
      return [];
    }
  }



  // PDF-Download-Funktion für die Bestellübersicht
  downloadOrderPDF() {
    // Verwende gespeicherte Artikel (falls vorhanden) oder aktuelle Artikel
    const itemsToUse = this.savedItems.length > 0 ? this.savedItems : this.items;
    const totalToUse = this.savedTotal > 0 ? this.savedTotal : this.total;
    const fulfillmentTypeToUse = this.savedFulfillmentType || this.selectedFulfillmentType;
    const dateToUse = this.savedDate || this.selectedDate;
    const timeToUse = this.savedTime || this.selectedTime;
    
    if (!itemsToUse || itemsToUse.length === 0) {
      alert('Keine Bestelldaten zum Herunterladen vorhanden.');
      return;
    }

    const doc = new jsPDF();
    
    // Titel
    doc.setFontSize(20);
    doc.setFont('helvetica', 'bold');
    doc.text('Bestellübersicht', 14, 20);

    // Bestellinformationen
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');

    // Datum und Uhrzeit (Bestelldatum)
    const currentDate = new Date();
    const orderDateFormatted = currentDate.toLocaleDateString('de-DE');
    const timeFormatted = currentDate.toLocaleTimeString('de-DE');

    doc.text('Bestelldatum: ' + orderDateFormatted, 14, 40);
    doc.text('Uhrzeit: ' + timeFormatted, 14, 50);
    
    // Kundendaten
    if (this.customer) {
      doc.text('Kunde: ' + (this.customer.last_name_company || this.customer.customer_number || 'Unbekannt'), 14, 60);
      doc.text('Kundennummer: ' + (this.customer.customer_number || this.customer.customer_id || 'Unbekannt'), 14, 70);
    }
    
    // Lieferdetails
    const fulfillmentTypeText = fulfillmentTypeToUse === 'delivery' ? 'Lieferung' : 'Abholung';
    const deliveryDateFormatted = dateToUse ? new Date(dateToUse).toLocaleDateString('de-DE') : 'Nicht angegeben';
    doc.text('Lieferart: ' + fulfillmentTypeText, 14, 80);
    
    let nextYPosition = 90;
    // Bei Abholung Datum und Uhrzeit anzeigen
    if (fulfillmentTypeToUse === 'pickup' && timeToUse) {
      doc.text('Abholdatum: ' + deliveryDateFormatted, 14, 90);
      doc.text('Abholzeit: ' + timeToUse + ' Uhr', 14, 100);
      nextYPosition = 110;
    } else {
      doc.text((fulfillmentTypeToUse === 'delivery' ? 'Lieferdatum: ' : 'Abholdatum: ') + deliveryDateFormatted, 14, 90);
      nextYPosition = 100;
    }

    // Trennlinie
    doc.line(14, nextYPosition + 5, 200, nextYPosition + 5);

    // Artikelüberschrift
    doc.setFontSize(14);
    doc.setFont('helvetica', 'bold');
    doc.text('Menge', 14, nextYPosition + 15);
    doc.text('Artikel', 40, nextYPosition + 15);
    doc.text('Artikelnr.', 120, nextYPosition + 15);

    // Artikel und Mengen
    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');

    let yPosition = nextYPosition + 25;
    const lineHeight = 10;
    const pageHeight = 297; // A4 in mm
    const bottomMargin = 20;
    
    // Funktion für Text-Umbruch
    const wrapText = (text: string, maxWidth: number): string[] => {
      if (!text) return [''];
      
      const words = text.split(' ');
      const lines: string[] = [];
      let currentLine = '';
      
      for (const word of words) {
        const testLine = currentLine ? currentLine + ' ' + word : word;
        const testWidth = doc.getTextWidth(testLine);
        
        if (testWidth > maxWidth && currentLine) {
          lines.push(currentLine);
          currentLine = word;
        } else {
          currentLine = testLine;
        }
      }
      
      if (currentLine) {
        lines.push(currentLine);
      }
      
      return lines;
    };

    itemsToUse.forEach((item, index) => {
      // Wenn yPosition zu weit unten ist, neue Seite
      if (yPosition + lineHeight > pageHeight - bottomMargin) {
        doc.addPage();
        doc.text('Bestellübersicht', 14, 20);
        doc.text('Bestelldatum: ' + orderDateFormatted, 14, 40);
        if (this.customer) {
          doc.text('Kunde: ' + (this.customer.last_name_company || this.customer.customer_number || 'Unbekannt'), 14, 50);
        }
        yPosition = 70;

        // Tabellenüberschrift auf neuer Seite wiederholen
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('Menge', 14, yPosition);
        doc.text('Artikel', 40, yPosition);
        doc.text('Artikelnr.', 120, yPosition);
        yPosition += 10;
        
        doc.setFontSize(12);
        doc.setFont('helvetica', 'normal');
      }

            // Artikeldaten
      doc.text(String(item.quantity), 14, yPosition);
      
      // Artikeltext mit Umbruch (max. 70mm Breite für Artikel-Spalte)
      const articleText = item.article_text || item.product_name || 'Unbekannt';
      const wrappedArticleText = wrapText(articleText, 70);
      
      // Erste Zeile des Artikeltexts
      doc.text(wrappedArticleText[0], 40, yPosition);
      
      // Artikelnummer (immer auf der gleichen Höhe wie die erste Zeile)
      doc.text(item.article_number || item.product_id || 'Unbekannt', 120, yPosition);
      
      // Zusätzliche Zeilen des Artikeltexts (falls vorhanden)
      for (let i = 1; i < wrappedArticleText.length; i++) {
        yPosition += lineHeight;
        
        // Prüfe, ob noch Platz auf der Seite ist
        if (yPosition + lineHeight > pageHeight - bottomMargin) {
          doc.addPage();
          doc.text('Bestellübersicht', 14, 20);
          doc.text('Bestelldatum: ' + orderDateFormatted, 14, 40);
          if (this.customer) {
            doc.text('Kunde: ' + (this.customer.last_name_company || this.customer.customer_number || 'Unbekannt'), 14, 50);
          }
          yPosition = 70;

          // Tabellenüberschrift auf neuer Seite wiederholen
          doc.setFontSize(14);
          doc.setFont('helvetica', 'bold');
          doc.text('Menge', 14, yPosition);
          doc.text('Artikel', 40, yPosition);
          doc.text('Artikelnr.', 120, yPosition);
          yPosition += 10;
          
          doc.setFontSize(12);
          doc.setFont('helvetica', 'normal');
        }
        
        // Zusätzliche Zeile des Artikeltexts
        doc.text(wrappedArticleText[i], 40, yPosition);
      }
      
      yPosition += lineHeight;
    });

    // Kein Gesamtpreis mehr in der PDF

    // PDF herunterladen
    const fileName = `Bestellung_${orderDateFormatted.replace(/\./g, '-')}_${this.customer?.customer_number || 'Kunde'}.pdf`;
    doc.save(fileName);
  }

  // Neue Methode: Detailliertes PFAND-Verknüpfungs-Logging
  private logPfandVerknuepfungen(items: any[], pfandArticles: any[]): void {
    console.log('\n🔍 [PUBLIC-REVIEW] === PFAND-VERKNÜPFUNGS-ANALYSE START ===');
    
    const baseItems = items.filter(i => !i.is_pfand);
    console.log(`📦 [PUBLIC-REVIEW] Analysiere ${baseItems.length} Basisartikel auf PFAND-Verknüpfungen...`);
    
    baseItems.forEach((artikel, index) => {
      console.log(`\n🔍 [PUBLIC-REVIEW] === PFAND-SUCHE FÜR ARTIKEL ${index + 1} ===`);
      console.log(`📦 Artikel: ${artikel.article_text}`);
      console.log(`🔢 Artikel-Nr.: ${artikel.article_number || artikel.product_id}`);
      console.log(`🔗 PFAND-Referenz: ${artikel.product_custom_field_1 || 'KEINE'}`);
      
      if (artikel.product_custom_field_1) {
        // Suche nach dem passenden PFAND-Artikel
        const realPfandArticle = pfandArticles.find(pfand => 
          pfand.article_number === artikel.product_custom_field_1 || 
          pfand.product_id === artikel.product_custom_field_1
        );
        
        if (realPfandArticle) {
          console.log(`✅ [REVIEW] PFAND-Artikel GEFUNDEN!`);
          console.log(`📋 PFAND-Name: ${realPfandArticle.article_text}`);
          console.log(`🔢 PFAND-Artikel-Nr.: ${realPfandArticle.article_number || realPfandArticle.product_id}`);
          console.log(`💰 PFAND-Preis (sale_price): ${realPfandArticle.sale_price || 'Nicht gesetzt'}€`);
          console.log(`💰 PFAND-Preis (unit_price_net): ${realPfandArticle.unit_price_net || 'Nicht gesetzt'}€`);
          console.log(`🔗 Verknüpfung erfolgreich: ${artikel.article_text} → ${realPfandArticle.article_text}`);
          console.log(`🔍 [REVIEW] === PFAND-SUCHE ERFOLGREICH ===`);
        } else {
          console.log(`❌ [REVIEW] PFAND-Artikel NICHT GEFUNDEN!`);
          console.log(`⚠️ Verknüpfung fehlgeschlagen für Referenz: ${artikel.product_custom_field_1}`);
          console.log(`🔍 Verfügbare PFAND-Artikel zur Fehlersuche:`, pfandArticles.map((p: any) => ({
            article_number: p.article_number,
            product_id: p.product_id,
            article_text: p.article_text
          })));
          console.log(`🔍 [REVIEW] === PFAND-SUCHE FEHLGESCHLAGEN ===`);
        }
      } else {
        console.log(`ℹ️ Keine PFAND-Referenz vorhanden`);
        console.log(`📋 Keine PFAND-Verknüpfung erforderlich`);
      }
    });
    
    console.log('\n🔍 [PUBLIC-REVIEW] === PFAND-VERKNÜPFUNGS-ANALYSE ENDE ===');
  }
}