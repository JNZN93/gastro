import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface SyncArticle {
  articleNumber: string | null;
  text?: string;
  price?: number | null;
  from?: number | null;
  to?: number | null;
  stockFrom?: number | null;
  stockTo?: number;
  reason?: string;
  ean?: string;
}

export interface SyncCustomer {
  number: string;
  text?: string;
  reason?: string;
  changes?: { field: string; from: string; to: string }[];
}

/** Bericht eines Kundenabgleichs */
export interface CustomerReport {
  newCustomers: number;
  updatedCustomers: number;
  unchangedCustomers: number;
  deactivatedCustomers: number;
  missingCustomers: number;
  customers?: { created: SyncCustomer[]; updated: SyncCustomer[]; missing: SyncCustomer[]; unreadable: SyncCustomer[] };
}

export interface SyncReport extends Partial<CustomerReport> {
  totalProcessed: number;
  newProducts: number;
  updatedProducts: number;
  unchangedProducts: number;
  deactivatedProducts: number;
  missingProducts?: number;
  priceChanges?: number;
  stockChanges?: number;
  countRequests?: number;
  eanConflicts: number;
  errors: number;
  preview?: boolean;
  approved?: boolean;
  wouldHold?: string[];
  details?: {
    created: SyncArticle[];
    priceChanges: SyncArticle[];
    stockChanges?: SyncArticle[];
    missing: SyncArticle[];
    unreadable: SyncArticle[];
    eanConflicts: SyncArticle[];
  };
}

export interface SyncRun {
  id: string;
  type: 'products' | 'customers';
  source: 'upload' | 'automatic';
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'needs_approval' | 'rejected';
  createdAt: string;
  message: string | null;
  result: SyncReport | null;
}

export interface SyncStatus {
  key: { hint: string; live: boolean; createdAt: string; lastUsedAt: string | null } | null;
  pendingRunId: string | null;
  runs: SyncRun[];
}

@Injectable({ providedIn: 'root' })
export class OrgamaxSyncService {
  private readonly url = `${environment.apiUrl}/api/orgamax-sync`;

  constructor(private http: HttpClient) {}

  private get options() {
    return { headers: new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` }) };
  }

  getStatus(): Observable<SyncStatus> {
    return this.http.get<SyncStatus>(this.url, this.options);
  }

  createKey(): Observable<{ key: string }> {
    return this.http.post<{ key: string }>(`${this.url}/key`, {}, this.options);
  }

  revokeKey(): Observable<unknown> {
    return this.http.delete(`${this.url}/key`, this.options);
  }

  setLive(live: boolean): Observable<unknown> {
    return this.http.put(`${this.url}/mode`, { live }, this.options);
  }

  approve(runId: string): Observable<SyncReport> {
    return this.http.post<SyncReport>(`${this.url}/runs/${runId}/approve`, {}, this.options);
  }

  reject(runId: string): Observable<unknown> {
    return this.http.post(`${this.url}/runs/${runId}/reject`, {}, this.options);
  }
}
