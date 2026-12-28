import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { RouterModule } from '@angular/router';
import { Observable } from 'rxjs';
import { OrgamaxSyncService, SyncRun, SyncStatus } from './orgamax-sync.service';

@Component({
  selector: 'app-orgamax-sync',
  imports: [CommonModule, MatIconModule, RouterModule],
  templateUrl: './orgamax-sync.component.html',
  styleUrl: './orgamax-sync.component.scss',
})
export class OrgamaxSyncComponent implements OnInit {
  status: SyncStatus | null = null;
  newKey: string | null = null;
  openRunId: string | null = null;
  busy = false;
  error = '';

  constructor(private sync: OrgamaxSyncService) {}

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.sync.getStatus().subscribe({
      next: (status) => {
        this.status = status;
        this.openRunId ??= status.pendingRunId;
      },
      error: (err) => this.showError(err),
    });
  }

  createKey(): void {
    if (this.status?.key && !confirm('Der bisherige Schlüssel wird sofort ungültig. Neuen Schlüssel erstellen?')) return;
    this.run(this.sync.createKey(), ({ key }) => (this.newKey = key));
  }

  revokeKey(): void {
    if (!confirm('Schlüssel sperren? Der automatische Abgleich kann dann nichts mehr senden.')) return;
    this.run(this.sync.revokeKey(), () => (this.newKey = null));
  }

  setLive(live: boolean): void {
    if (live && !confirm('Ab jetzt übernimmt der automatische Abgleich Änderungen in die App. Einschalten?')) return;
    this.run(this.sync.setLive(live));
  }

  approve(run: SyncRun): void {
    const missing = run.type === 'customers'
      ? `${run.result?.missingCustomers ?? 0} fehlende Kunden`
      : `${run.result?.missingProducts ?? 0} fehlende Artikel`;
    if (!confirm(`Änderungen übernehmen? ${missing} werden deaktiviert.`)) return;
    this.run(this.sync.approve(run.id));
  }

  reject(run: SyncRun): void {
    this.run(this.sync.reject(run.id));
  }

  toggle(run: SyncRun): void {
    this.openRunId = this.openRunId === run.id ? null : run.id;
  }

  statusLabel(run: SyncRun): string {
    if (run.status === 'completed') return run.result?.preview ? 'Probelauf' : 'Übernommen';
    return {
      pending: 'Wartet', processing: 'Läuft', failed: 'Fehlgeschlagen',
      needs_approval: 'Freigabe nötig', rejected: 'Verworfen',
    }[run.status];
  }

  private run<T>(request: Observable<T>, done?: (value: T) => void): void {
    this.busy = true;
    this.error = '';
    request.subscribe({
      next: (value) => {
        this.busy = false;
        done?.(value);
        this.load();
      },
      error: (err) => {
        this.busy = false;
        this.showError(err);
        this.load();
      },
    });
  }

  private showError(err: { error?: { error?: string } }): void {
    this.error = err?.error?.error || 'Das hat nicht geklappt. Bitte erneut versuchen.';
  }
}
